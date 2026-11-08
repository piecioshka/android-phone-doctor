import type { LogFinding } from './log-patterns';

/** Every field is null when the phone did not report it. */
export interface BatteryInfo {
  level: number | null;
  voltageMv: number | null;
  temperatureC: number | null;
  /** Android BatteryManager health code, 1 unknown to 7 cold. */
  health: number | null;
  /** Android BatteryManager status code, 1 unknown to 5 full. */
  status: number | null;
  cycleCount: number | null;
}

export interface BatterySample {
  /** Epoch milliseconds on the Mac. */
  at: number;
  level: number;
}

export interface AccountInfo {
  name: string;
  type: string;
}

export interface AppInfo {
  packageName: string;
  versionName: string | null;
  /** `YYYY-MM-DD HH:mm` in the phone's clock, or null. */
  lastUpdate: string | null;
  system: boolean | null;
}

export interface PhoneProps {
  manufacturer: string | null;
  model: string | null;
  android: string | null;
}

export interface AdbDevice {
  serial: string;
  state: string;
}

export type AdbAvailability =
  /** No adb binary yet; the user can allow the download. */
  | 'no-adb'
  | 'no-device'
  | 'unauthorized'
  | 'ready'
  /** adb sees the device in a state such as offline or recovery. */
  | 'other';

export type CaptureStatus = 'idle' | 'running' | 'done' | 'partial';

/** What adb last reported for one phone. Kept in memory only. */
export interface LastKnownAdb {
  serial: string;
  props: PhoneProps | null;
  battery: BatteryInfo | null;
  accounts: AccountInfo[] | null;
  /** Epoch milliseconds of the most recent reading. */
  readAt: number;
}

export interface AdbState {
  availability: AdbAvailability;
  /** The raw state adb reported, shown as it is. */
  deviceState: string | null;
  installing: boolean;
  props: PhoneProps | null;
  battery: BatteryInfo | null;
  samples: BatterySample[];
  accounts: AccountInfo[] | null;
  apps: AppInfo[] | null;
  captureStatus: CaptureStatus;
  /** Values read earlier from the phone now in question, if any. */
  lastKnown: LastKnownAdb | null;
}

export const EMPTY_ADB_STATE: AdbState = {
  availability: 'no-adb',
  deviceState: null,
  installing: false,
  props: null,
  battery: null,
  samples: [],
  accounts: null,
  apps: null,
  captureStatus: 'idle',
  lastKnown: null,
};

type Readings = Pick<AdbState, 'props' | 'battery' | 'accounts'>;

export interface Reading<T> {
  value: T;
  /** Null for a live value, otherwise when the older value was read. */
  lastKnownAt: number | null;
}

/** The live value when there is one, else the last known one with its time. */
export function readingOf<K extends keyof Readings>(
  state: AdbState,
  key: K,
): Reading<NonNullable<Readings[K]>> | null {
  const current: Readings = state;
  const live = current[key];
  if (live !== null) {
    return { value: live, lastKnownAt: null };
  }
  const earlier: Readings | null = state.lastKnown;
  const older = earlier === null ? null : earlier[key];
  return older === null
    ? null
    : { value: older, lastKnownAt: state.lastKnown?.readAt ?? null };
}

export interface BootReasonEntry {
  name: string;
  value: string;
}

export interface CaptureSummary {
  /** Folder name, `YYYY-MM-DD-HHmmss`. */
  id: string;
  files: number;
  bytes: number;
  findings: LogFinding[];
  /** Boot reason properties exactly as the phone reported them. */
  bootReason: BootReasonEntry[];
}
