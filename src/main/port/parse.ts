import type {
  PhoneState,
  PortInfo,
  PortSnapshot,
  UsbDevice,
  UsbInterface,
} from '../../shared/types';
import { isAndroidVendor, isKnownPhoneMode, modeKeyFor } from './modes';

export type RawEntry = Readonly<Record<string, unknown>>;

/** Entries of each registry class, as returned by `ioreg -a -r -l -c <class>`. */
export interface RawRegistry {
  ports: readonly unknown[];
  cc: readonly unknown[];
  usb2: readonly unknown[];
  usb3: readonly unknown[];
  devices: readonly unknown[];
}

const CABLE_ENTRY_NAME = "SOP'";
const CLASS_IMAGING = 0x06;
const CLASS_VENDOR_SPECIFIC = 0xff;
const ADB_SUB_CLASS = 0x42;

export function isEntry(value: unknown): value is RawEntry {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function entries(values: readonly unknown[]): RawEntry[] {
  return Array.isArray(values) ? values.filter(isEntry) : [];
}

function text(entry: RawEntry | undefined, key: string): string | null {
  const value = entry?.[key];
  return typeof value === 'string' ? value : null;
}

function num(entry: RawEntry | undefined, key: string): number | null {
  const value = entry?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function flag(entry: RawEntry | undefined, key: string): boolean {
  return entry?.[key] === true;
}

function childrenOf(entry: RawEntry): RawEntry[] {
  const children = entry.IORegistryEntryChildren;
  return Array.isArray(children) ? children.filter(isEntry) : [];
}

function walk(roots: readonly RawEntry[]): RawEntry[] {
  return roots.flatMap((entry) => [entry, ...walk(childrenOf(entry))]);
}

function portOf(transport: RawEntry): string | null {
  const description = text(transport, 'TransportDescription');
  return description === null ? null : (description.split('/')[0] ?? null);
}

function indexByPort(transports: readonly unknown[]): Map<string, RawEntry> {
  const index = new Map<string, RawEntry>();
  for (const transport of entries(transports)) {
    const name = portOf(transport);
    if (name !== null) {
      index.set(name, transport);
    }
  }
  return index;
}

function metadataOf(entry: RawEntry | undefined): RawEntry | undefined {
  const metadata = entry?.Metadata;
  return isEntry(metadata) ? metadata : undefined;
}

function cableVendorOf(cc: RawEntry | undefined): number | null {
  if (!cc) {
    return null;
  }
  const cable = walk(childrenOf(cc)).find(
    (child) => text(child, 'IORegistryEntryName') === CABLE_ENTRY_NAME,
  );
  const metadata = metadataOf(cable);
  return num(metadata, 'Vendor ID');
}

function firstText(
  key: string,
  ...sources: (RawEntry | undefined)[]
): string | null {
  for (const source of sources) {
    const value = text(source, key);
    if (value !== null) {
      return value;
    }
  }
  return null;
}

interface PortSources {
  cc: Map<string, RawEntry>;
  usb2: Map<string, RawEntry>;
  usb3: Map<string, RawEntry>;
}

function buildPort(hpm: RawEntry, sources: PortSources): PortInfo | null {
  const name = text(hpm, 'PortDescription');
  if (name === null) {
    return null;
  }
  const cc = sources.cc.get(name);
  const usb2 = sources.usb2.get(name);
  const usb3 = sources.usb3.get(name);
  const metadata = metadataOf(cc);
  return {
    name,
    connected: flag(hpm, 'ConnectionActive'),
    vendorId: num(metadata, 'Vendor ID (SOP)'),
    productId: num(metadata, 'Product ID (SOP)'),
    cableVendorId: cableVendorOf(cc),
    usbActive: flag(usb2, 'Active') || flag(usb3, 'Active'),
    authorization: firstText('AuthorizationStatusDescription', usb2, usb3),
    accessoryProfile: firstText('TRM_ProfileDescription', usb2, usb3),
    promptPending: flag(hpm, 'UserAuthorizationPending'),
    connectionCount: num(hpm, 'ConnectionCount'),
  };
}

function parsePorts(raw: RawRegistry): PortInfo[] {
  const sources: PortSources = {
    cc: indexByPort(raw.cc),
    usb2: indexByPort(raw.usb2),
    usb3: indexByPort(raw.usb3),
  };
  return entries(raw.ports)
    .map((hpm) => buildPort(hpm, sources))
    .filter((port): port is PortInfo => port !== null);
}

function parseInterface(entry: RawEntry): UsbInterface | null {
  const interfaceClass = num(entry, 'bInterfaceClass');
  if (interfaceClass === null) {
    return null;
  }
  return {
    interfaceClass,
    subClass: num(entry, 'bInterfaceSubClass') ?? 0,
    protocol: num(entry, 'bInterfaceProtocol') ?? 0,
    name: firstText('kUSBString', entry) ?? '',
  };
}

function isMtp(item: UsbInterface): boolean {
  return item.interfaceClass === CLASS_IMAGING && item.subClass === 0x01;
}

function isAdb(item: UsbInterface): boolean {
  return (
    item.interfaceClass === CLASS_VENDOR_SPECIFIC &&
    item.subClass === ADB_SUB_CLASS &&
    item.protocol === 0x01
  );
}

function parseDevice(entry: RawEntry): UsbDevice | null {
  const vendorId = num(entry, 'idVendor');
  const productId = num(entry, 'idProduct');
  if (vendorId === null || productId === null) {
    return null;
  }
  const interfaces = childrenOf(entry)
    .map(parseInterface)
    .filter((item): item is UsbInterface => item !== null);
  const serial = firstText('USB Serial Number', entry);
  return {
    vendorId,
    productId,
    ...(serial === null ? {} : { serial }),
    name:
      firstText('USB Product Name', entry) ??
      firstText('kUSBProductString', entry) ??
      '',
    modeKey: modeKeyFor(vendorId, productId),
    interfaces,
    adbEnabled: interfaces.some(isAdb),
    mtpAvailable: interfaces.some(isMtp),
  };
}

function parseDevices(raw: RawRegistry): UsbDevice[] {
  return walk(entries(raw.devices))
    .map(parseDevice)
    .filter((device): device is UsbDevice => device !== null);
}

/** A phone exposes MTP, PTP or ADB, or sits in a known recovery mode. */
export function isPhone(device: UsbDevice): boolean {
  return (
    device.mtpAvailable ||
    device.adbEnabled ||
    isKnownPhoneMode(device.vendorId, device.productId)
  );
}

function stateOfPorts(ports: readonly PortInfo[]): PhoneState {
  const idle = ports.filter((port) => port.connected && !port.usbActive);
  for (const port of idle) {
    if (
      port.vendorId !== null &&
      port.productId !== null &&
      isAndroidVendor(port.vendorId)
    ) {
      return {
        kind: 'controller-only',
        port: port.name,
        vendorId: port.vendorId,
        productId: port.productId,
      };
    }
  }
  const anonymous = idle.find((port) => port.vendorId === null);
  return anonymous
    ? { kind: 'unknown-device', port: anonymous.name }
    : { kind: 'none' };
}

function classify(
  ports: readonly PortInfo[],
  devices: readonly UsbDevice[],
): PhoneState {
  const device = devices.find(isPhone);
  if (device) {
    const active = ports.find((port) => port.connected && port.usbActive);
    return { kind: 'usb', port: active?.name ?? null, device };
  }
  return stateOfPorts(ports);
}

/** Never throws: missing or malformed parts of the registry are skipped. */
export function parseSnapshot(
  raw: RawRegistry,
  observedAt: number,
): PortSnapshot {
  const ports = parsePorts(raw);
  return { state: classify(ports, parseDevices(raw)), ports, observedAt };
}
