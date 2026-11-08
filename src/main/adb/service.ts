import { EventEmitter } from 'node:events';
import {
  EMPTY_ADB_STATE,
  type AdbDevice,
  type AdbState,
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

function pickDevice(devices: AdbDevice[]): AdbDevice | null {
  return (
    devices.find((device) => device.state === 'device') ?? devices[0] ?? null
  );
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
  private busy = false;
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
  async install(): Promise<boolean> {
    this.update({ installing: true });
    const path = await this.deps.install();
    this.update({ installing: false });
    await this.tick();
    return path !== null;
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
      this.connectedSerial = null;
      this.update({ ...EMPTY_ADB_STATE, installing: this.current.installing });
      return;
    }
    const client = this.clientFor(path);
    const device = pickDevice(await client.devices());
    if (device?.state !== 'device') {
      this.connectedSerial = null;
      this.update(this.withoutDevice(device));
      return;
    }
    if (this.connectedSerial !== device.serial) {
      this.connectedSerial = device.serial;
      this.update({ availability: 'ready', deviceState: device.state });
      await this.captureAndLoad(client, device.serial);
    }
  }

  private withoutDevice(device: AdbDevice | null): Partial<AdbState> {
    const base = {
      ...EMPTY_ADB_STATE,
      samples: this.current.samples,
      installing: this.current.installing,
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
      this.update({ props: propsFrom(output) });
    } else if (name === '02-battery') {
      this.pendingDumpsys = output;
    } else if (name === '03-battery-sysfs') {
      this.recordBattery(this.pendingDumpsys, output);
    }
  }

  private recordBattery(dumpsys: string, sysfs: string): void {
    const battery = parseBattery(dumpsys, sysfs);
    if (battery.level === null) {
      this.update({ battery });
      return;
    }
    const sample = { at: Date.now(), level: battery.level };
    const samples = [...this.current.samples, sample].slice(-MAX_SAMPLES);
    this.update({ battery, samples });
  }

  private async sampleBattery(): Promise<void> {
    const serial = this.connectedSerial;
    if (serial === null || this.client === null) {
      return;
    }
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
      this.recordBattery(dumpsys.output, sysfs.output);
    } catch {
      // The phone went away; the next poll notices.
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
      this.update({ accounts: parseAccounts(accounts.output) });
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
