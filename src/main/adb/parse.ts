import type {
  AccountInfo,
  AdbDevice,
  AppInfo,
  BatteryInfo,
} from '../../shared/adb';

const TENTHS = 10;
const MICROVOLTS_PER_MILLIVOLT = 1000;
const MINUTE_PREFIX_LENGTH = 'YYYY-MM-DD HH:mm'.length;

/** Reads `[key]: [value]` lines; anything else is ignored. */
export function parseGetprop(text: string): Record<string, string> {
  const props: Record<string, string> = {};
  for (const match of text.matchAll(/^\[([^\]\n]+)\]: \[(.*)\]\s*$/gm)) {
    const [, key, value] = match;
    if (key !== undefined && value !== undefined) {
      props[key] = value;
    }
  }
  return props;
}

/** Lines after the `List of devices attached` header: serial and state. */
export function parseDevices(text: string): AdbDevice[] {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith('List of devices'));
  if (start === -1) {
    return [];
  }
  const devices: AdbDevice[] = [];
  for (const line of lines.slice(start + 1)) {
    const [serial, state] = line.trim().split(/\s+/);
    if (serial !== undefined && state !== undefined) {
      devices.push({ serial, state });
    }
  }
  return devices;
}

function integerAfter(text: string, pattern: RegExp): number | null {
  const found = pattern.exec(text)?.[1];
  return found === undefined ? null : Number(found);
}

/** First numeric `name: value` in a sysfs dump, whatever the directory. */
function sysfsNumber(sysfs: string, names: string[]): number | null {
  for (const name of names) {
    const pattern = new RegExp(`/${name}:\\s*(-?\\d+)\\s*$`, 'm');
    const value = integerAfter(sysfs, pattern);
    if (value !== null) {
      return value;
    }
  }
  return null;
}

function dumpsysNumber(dumpsys: string, name: string): number | null {
  return integerAfter(
    dumpsys,
    new RegExp(`^\\s*${name}:\\s*(-?\\d+)\\s*$`, 'm'),
  );
}

function firstNumber(...values: (number | null)[]): number | null {
  return values.find((value) => value !== null) ?? null;
}

function tenthsToDegrees(value: number | null): number | null {
  return value === null ? null : value / TENTHS;
}

function microToMilli(value: number | null): number | null {
  return value === null ? null : Math.round(value / MICROVOLTS_PER_MILLIVOLT);
}

/**
 * Battery facts from `dumpsys battery` (millivolts, tenths of a degree) and
 * the sysfs dump (microvolts). Missing or odd fields become null.
 */
export function parseBattery(dumpsys: string, sysfs: string): BatteryInfo {
  return {
    level: firstNumber(
      dumpsysNumber(dumpsys, 'level'),
      sysfsNumber(sysfs, ['capacity']),
    ),
    voltageMv: firstNumber(
      dumpsysNumber(dumpsys, 'voltage'),
      microToMilli(sysfsNumber(sysfs, ['voltage_now'])),
    ),
    temperatureC: tenthsToDegrees(
      firstNumber(
        dumpsysNumber(dumpsys, 'temperature'),
        sysfsNumber(sysfs, ['temp']),
      ),
    ),
    health: dumpsysNumber(dumpsys, 'health'),
    status: dumpsysNumber(dumpsys, 'status'),
    cycleCount: sysfsNumber(sysfs, ['cycle_count', 'battery_cycle']),
  };
}

/** Accounts from `dumpsys account`, without duplicates. */
export function parseAccounts(text: string): AccountInfo[] {
  const seen = new Set<string>();
  const accounts: AccountInfo[] = [];
  const pattern = /Account \{name=([^,}]*), type=([^},\s]*)\}/g;
  for (const [, name, type] of text.matchAll(pattern)) {
    const key = `${type}\u0000${name}`;
    if (name !== undefined && type !== undefined && !seen.has(key)) {
      seen.add(key);
      accounts.push({ name, type });
    }
  }
  return accounts;
}

function packageFromBlock(name: string, block: string[]): AppInfo {
  const body = block.join('\n');
  const flags = /^\s*flags=\[(.*)\]/m.exec(body)?.[1];
  const updated = /^\s*lastUpdateTime=(\S+ \S+)/m.exec(body)?.[1];
  return {
    packageName: name,
    versionName: /^\s*versionName=(\S+)/m.exec(body)?.[1] ?? null,
    lastUpdate: updated?.slice(0, MINUTE_PREFIX_LENGTH) ?? null,
    system: flags === undefined ? null : /\bSYSTEM\b/.test(flags),
  };
}

function parseDumpsysPackages(lines: string[]): AppInfo[] {
  const apps = new Map<string, AppInfo>();
  let name: string | null = null;
  let block: string[] = [];
  const flush = (): void => {
    if (name !== null && !apps.has(name)) {
      apps.set(name, packageFromBlock(name, block));
    }
  };
  for (const line of lines) {
    const header = /^\s*Package \[([^\]]+)\]/.exec(line);
    if (header !== null || /^\S/.test(line)) {
      flush();
      name = header?.[1] ?? null;
      block = [];
    } else {
      block.push(line);
    }
  }
  flush();
  return [...apps.values()];
}

function parsePmList(lines: string[]): AppInfo[] {
  const apps: AppInfo[] = [];
  for (const line of lines) {
    const name = /^package:.*=(\S+)\s*$/.exec(line)?.[1];
    if (name !== undefined) {
      apps.push({
        packageName: name,
        versionName: null,
        lastUpdate: null,
        system: null,
      });
    }
  }
  return apps;
}

/** Apps from `dumpsys package packages`, or from `pm list packages -f`. */
export function parsePackages(text: string): AppInfo[] {
  const lines = text.split(/\r?\n/);
  const detailed = parseDumpsysPackages(lines);
  return detailed.length > 0 ? detailed : parsePmList(lines);
}
