import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseIoregOutput } from './ioreg';
import { parseSnapshot, type RawRegistry } from './parse';

const FIXTURES = join(__dirname, '__fixtures__');

function load(scenario: string): RawRegistry {
  const read = (name: string): unknown[] =>
    parseIoregOutput(
      readFileSync(join(FIXTURES, scenario, `${name}.plist`), 'utf8'),
    );
  return {
    ports: read('ports'),
    cc: read('cc'),
    usb2: read('usb2'),
    usb3: read('usb3'),
    devices: read('devices'),
  };
}

const EMPTY: RawRegistry = {
  ports: [],
  cc: [],
  usb2: [],
  usb3: [],
  devices: [],
};

describe('parseSnapshot', () => {
  it('reports none when nothing is plugged in', () => {
    const snapshot = parseSnapshot(load('idle'), 42);
    expect(snapshot.state).toEqual({ kind: 'none' });
    expect(snapshot.observedAt).toBe(42);
    expect(snapshot.ports.map((port) => port.name)).toEqual([
      'Port-USB-C@1',
      'Port-USB-C@2',
      'Port-USB-C@3',
    ]);
    expect(snapshot.ports.every((port) => !port.connected)).toBe(true);
  });

  it('reports controller-only for Samsung PD identity without USB data', () => {
    const snapshot = parseSnapshot(load('samsung-pd-only'), 1);
    expect(snapshot.state).toEqual({
      kind: 'controller-only',
      port: 'Port-USB-C@3',
      vendorId: 0x04e8,
      productId: 0x6860,
    });
  });

  it('reports unknown-device for a connected port with no PD identity', () => {
    const snapshot = parseSnapshot(load('anonymous'), 1);
    expect(snapshot.state).toEqual({
      kind: 'unknown-device',
      port: 'Port-USB-C@3',
    });
    expect(snapshot.ports[0]?.promptPending).toBe(true);
  });

  it('keeps a charger without data out of controller-only', () => {
    const snapshot = parseSnapshot(load('charger'), 1);
    expect(snapshot.state).toEqual({ kind: 'none' });
    expect(snapshot.ports[0]?.vendorId).toBe(0x05ac);
  });

  it('detects MTP and ADB interfaces on a Samsung phone', () => {
    const snapshot = parseSnapshot(load('samsung-usb'), 1);
    expect(snapshot.state.kind).toBe('usb');
    if (snapshot.state.kind !== 'usb') {
      return;
    }
    expect(snapshot.state.port).toBe('Port-USB-C@3');
    expect(snapshot.state.device).toMatchObject({
      vendorId: 0x04e8,
      productId: 0x6860,
      name: 'SM-S918B',
      modeKey: 'mode.samsungAndroid',
      adbEnabled: true,
      mtpAvailable: true,
    });
    expect(snapshot.state.device.interfaces).toHaveLength(2);
    expect(snapshot.ports[0]).toMatchObject({
      usbActive: true,
      authorization: 'Policy Authorized',
      accessoryProfile: 'Always Allow',
      vendorId: 0x04e8,
      cableVendorId: 0x05ac,
      connectionCount: 5,
    });
  });

  it('sets only adbEnabled when MTP is not offered', () => {
    const snapshot = parseSnapshot(load('samsung-usb-locked'), 1);
    expect(snapshot.state.kind).toBe('usb');
    if (snapshot.state.kind === 'usb') {
      expect(snapshot.state.device).toMatchObject({
        adbEnabled: true,
        mtpAvailable: false,
      });
    }
    expect(snapshot.ports[0]).toMatchObject({
      authorization: 'Unauthorized',
      accessoryProfile: 'Ask for New Accessories',
    });
  });

  it('treats a non-Samsung Android exposing MTP as a phone', () => {
    const snapshot = parseSnapshot(load('xiaomi-mtp'), 1);
    expect(snapshot.state.kind).toBe('usb');
    if (snapshot.state.kind === 'usb') {
      expect(snapshot.state.device.modeKey).toBe('mode.android');
      expect(snapshot.state.device.mtpAvailable).toBe(true);
    }
  });

  it('recognizes a recovery mode by VID/PID', () => {
    const snapshot = parseSnapshot(load('fastboot'), 1);
    expect(snapshot.state.kind).toBe('usb');
    if (snapshot.state.kind === 'usb') {
      expect(snapshot.state.device.modeKey).toBe('mode.fastboot');
    }
  });

  it('does not treat a USB hub or keyboard as a phone', () => {
    const snapshot = parseSnapshot(load('hub-keyboard'), 1);
    expect(snapshot.state).toEqual({ kind: 'none' });
  });

  it('does not throw on empty registries', () => {
    expect(parseSnapshot(EMPTY, 1)).toEqual({
      state: { kind: 'none' },
      ports: [],
      observedAt: 1,
    });
  });

  it('does not throw on truncated or field-less registries', () => {
    const snapshot = parseSnapshot(
      {
        ports: [{ PortDescription: 'Port-USB-C@9' }, {}, null, 7, 'x'],
        cc: [{ TransportDescription: 5, Metadata: 'bad' }, []],
        usb2: [{ TransportDescription: 'Port-USB-C@9/USB2' }],
        usb3: [null],
        devices: [
          { idVendor: 0x04e8 },
          { idVendor: 'x', IORegistryEntryChildren: 'bad' },
          { idVendor: 1, idProduct: 2, IORegistryEntryChildren: [null, {}] },
        ],
      },
      1,
    );
    expect(snapshot.state).toEqual({ kind: 'none' });
    expect(snapshot.ports).toEqual([
      {
        name: 'Port-USB-C@9',
        connected: false,
        vendorId: null,
        productId: null,
        cableVendorId: null,
        usbActive: false,
        authorization: null,
        accessoryProfile: null,
        promptPending: false,
        connectionCount: null,
      },
    ]);
  });
});
