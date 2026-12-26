import { EventEmitter } from 'node:events';
import {
  EMPTY_ADB_STATE,
  type AdbDevice,
  type AdbState,
  type LastKnownAdb,
  type PhoneProps,
} from '../../shared/adb';
import { runCapture } from './capture';
import type { AdbClient } from './client';
import {
  parseAccounts,
  parseBattery,
  parseGetprop,
  parsePackages,
} from './parse';

const SHELL_TIMEOUT_MS = 30_000;
const PACKAGES_TIMEOUT_MS = 60_000;
const MAX_SAMPLES = 2880;
const EMULATOR = 'emulator-';
const BATTERY_SYSFS_COMMAND =
  'for f in /sys/class/power_supply/battery/*; do ' +
  '[ -f "$f" ] && echo "$f: $(cat "$f" 2>&1)"; done';

type Client = Pick<AdbClient, 'devices' | 'shell'>;

export interface ServiceDeps {
  resolveAdb: () => string | null;
  makeClient: (adbPath: string) => Client;
  /** Downloads adb after the user's consent; resolves with its path. */
  install: () => Promise<string | null>;
  capturesDir: string;
  now?: () => Date;
}

function propsFrom(text: string): PhoneProps {
  const props = parseGetprop(text);
  return {
    manufacturer: props['ro.product.manufacturer'] ?? null,
    model: props['ro.product.model'] ?? null,
    android: props['ro.build.version.release'] ?? null,
  };
}

/**
 * A phone that dies mid-read answers with an adb error, which parses to nothing.
 * Such a reading must never replace the values read earlier.
 */
function hasAnyValue(fields: object): boolean {
  return Object.values(fields).some((value) => value !== null);
}

/** The phone on USB if adb lists it, else a real phone before an emulator. */
function pickDevice(
  devices: AdbDevice[],
  usbSerial: string | null,
): AdbDevice | null {
  const onUsb = devices.find((device) => device.serial === usbSerial);
  if (onUsb !== undefined) {
    return onUsb;
  }
  const real = devices.filter((device) => !device.serial.startsWith(EMULATOR));
  const pool = real.length > 0 ? real : devices;
  return pool.find((device) => device.state === 'device') ?? pool[0] ?? null;
}

/**
 * Watches adb, captures once per connection, samples the battery and keeps
 * the facts the views show. Emits `change` with the new state.
 */
export class AdbService extends EventEmitter {
  private current: AdbState = EMPTY_ADB_STATE;
  private client: Client | null = null;
  private clientPath: string | null = null;
  private connectedSerial: string | null = null;
  private previousSerial: string | null = null;
  private usbSerial: string | null = null;
  private readonly known = new Map<string, LastKnownAdb>();
  private installation: Promise<boolean> | null = null;
  private busy = false;
  private sampling = false;
  private pendingDumpsys = '';
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly deps: ServiceDeps) {
    super();
  }

  state(): AdbState {
    return this.current;
  }

  start(pollMs: number, batteryMs: number): void {
    const poll = (): void => void this.tick();
    const sample = (): void => void this.sampleBattery();
    this.timers = [setInterval(poll, pollMs), setInterval(sample, batteryMs)];
    poll();
  }

  stop(): void {
    this.timers.forEach(clearInterval);
    this.timers = [];
  }

  /** The user agreed to the download; resolves with true when adb works. */
  install(): Promise<boolean> {
    this.installation ??= this.runInstall().finally(() => {
      this.installation = null;
    });
    return this.installation;
  }

  private async runInstall(): Promise<boolean> {
    this.update({ installing: true });
    let path: string | null = null;
    try {
      path = await this.deps.install();
    } catch {
      // A failed or hung download is reported like any other failure.
    }
    this.update({ installing: false });
    await this.tick();
    return path !== null;
  }

  /** The USB serial of the phone on the port, when it reports one. */
  setUsbSerial(serial: string | null): void {
    if (serial !== this.usbSerial) {
      this.usbSerial = serial;
      this.update({ lastKnown: this.lastKnown() });
    }
  }

  /** Every serial and account name read in this run, for the report's redaction. */
  knownIdentifiers(): string[] {
    return [...this.known.values()].flatMap((entry) => [
      entry.serial,
      ...(entry.accounts ?? []).map((account) => account.name),
    ]);
  }

  /** One polling round. Overlapping rounds are skipped. */
  async tick(): Promise<void> {
    if (this.busy) {
      return;
    }
    this.busy = true;
    try {
      await this.poll();
    } finally {
      this.busy = false;
    }
  }

  private update(patch: Partial<AdbState>): void {
    this.current = { ...this.current, ...patch };
    this.emit('change', this.current);
  }

  private clientFor(path: string): Client {
    if (this.client === null || this.clientPath !== path) {
      this.client = this.deps.makeClient(path);
      this.clientPath = path;
    }
    return this.client;
  }

  private async poll(): Promise<void> {
    const path = this.deps.resolveAdb();
    if (path === null) {
      this.forgetConnection();
      this.update({
        ...EMPTY_ADB_STATE,
        installing: this.current.installing,
        lastKnown: this.lastKnown(),
      });
      return;
    }
    const client = this.clientFor(path);
    const device = pickDevice(await client.devices(), this.usbSerial);
    if (device?.state !== 'device') {
      this.forgetConnection();
      this.update(this.withoutDevice(device));
      return;
    }
    if (this.connectedSerial !== device.serial) {
      this.connectedSerial = device.serial;
      this.update({ availability: 'ready', deviceState: device.state });
      await this.captureAndLoad(client, device.serial);
    }
  }

  private forgetConnection(): void {
    this.previousSerial = this.connectedSerial ?? this.previousSerial;
    this.connectedSerial = null;
  }

  /** The phone in question: connected now, on USB, or seen most recently. */
  private lastKnown(): LastKnownAdb | null {
    const serial =
      this.connectedSerial ?? this.usbSerial ?? this.previousSerial;
    return serial === null ? null : (this.known.get(serial) ?? null);
  }

  private remember(
    patch: Partial<Pick<LastKnownAdb, 'props' | 'battery' | 'accounts'>>,
  ): void {
    const serial = this.connectedSerial;
    if (serial !== null) {
      const empty = { props: null, battery: null, accounts: null };
      const readAt = (this.deps.now ?? (() => new Date()))().getTime();
      const previous = this.known.get(serial) ?? empty;
      this.known.set(serial, { ...previous, ...patch, serial, readAt });
    }
  }

  private withoutDevice(device: AdbDevice | null): Partial<AdbState> {
    const base = {
      ...EMPTY_ADB_STATE,
      samples: this.current.samples,
      installing: this.current.installing,
      lastKnown: this.lastKnown(),
    };
    if (device === null) {
      return { ...base, availability: 'no-device' };
    }
    const availability =
      device.state === 'unauthorized' ? 'unauthorized' : 'other';
    return { ...base, availability, deviceState: device.state };
  }

  private async captureAndLoad(client: Client, serial: string): Promise<void> {
    this.update({ captureStatus: 'running' });
    const result = await runCapture({
      client,
      serial,
      baseDir: this.deps.capturesDir,
      now: (this.deps.now ?? (() => new Date()))(),
      onStep: (name, output) => this.onCaptureStep(name, output),
    });
    this.update({ captureStatus: result.complete ? 'done' : 'partial' });
    if (result.complete) {
      await this.loadAccountsAndApps(client, serial);
    }
  }

  private onCaptureStep(name: string, output: string): void {
    if (name === '05-getprop') {
      const props = propsFrom(output);
      if (hasAnyValue(props)) {
        this.remember({ props });
        this.update({ props });
      }
    } else if (name === '02-battery') {
      this.pendingDumpsys = output;
    } else if (name === '03-battery-sysfs') {
      this.recordBattery(this.pendingDumpsys, output);
    }
  }

  private recordBattery(dumpsys: string, sysfs: string): void {
    const battery = parseBattery(dumpsys, sysfs);
    if (!hasAnyValue(battery)) {
      return;
    }
    this.remember({ battery });
    if (battery.level === null) {
      this.update({ battery });
      return;
    }
    const sample = { at: Date.now(), level: battery.level };
    const samples = [...this.current.samples, sample].slice(-MAX_SAMPLES);
    this.update({ battery, samples });
  }

  /** One battery reading. A slow adb must not pile readings up, so overlapping ones are skipped. */
  private async sampleBattery(): Promise<void> {
    const serial = this.connectedSerial;
    if (this.sampling || serial === null || this.client === null) {
      return;
    }
    this.sampling = true;
    try {
      const dumpsys = await this.client.shell(
        serial,
        'dumpsys battery',
        SHELL_TIMEOUT_MS,
      );
      const sysfs = await this.client.shell(
        serial,
        BATTERY_SYSFS_COMMAND,
        SHELL_TIMEOUT_MS,
      );
      // Another phone may be connected by now, and this reading is not its own.
      if (this.connectedSerial === serial) {
        this.recordBattery(dumpsys.output, sysfs.output);
      }
    } catch {
      // The phone went away; the next poll notices.
    } finally {
      this.sampling = false;
    }
  }

  private async loadAccountsAndApps(
    client: Client,
    serial: string,
  ): Promise<void> {
    try {
      const accounts = await client.shell(
        serial,
        'dumpsys account',
        SHELL_TIMEOUT_MS,
      );
      if (accounts.code !== 0) {
        return;
      }
      const parsed = parseAccounts(accounts.output);
      this.remember({ accounts: parsed });
      this.update({ accounts: parsed });
      const packages = await client.shell(
        serial,
        'dumpsys package packages',
        PACKAGES_TIMEOUT_MS,
      );
      this.update({ apps: parsePackages(packages.output) });
    } catch {
      // Left as null: the views say the data is not available.
    }
  }
}
