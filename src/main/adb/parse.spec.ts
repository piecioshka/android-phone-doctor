import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  parseAccounts,
  parseBattery,
  parseDevices,
  parseGetprop,
  parsePackages,
} from './parse';

function fixture(name: string): string {
  return readFileSync(join(__dirname, '__fixtures__', name), 'utf8');
}

describe('parseGetprop', () => {
  it('reads bracketed pairs and ignores broken lines', () => {
    const props = parseGetprop(fixture('getprop.txt'));
    expect(props['ro.product.model']).toBe('SM-A546B');
    expect(props['sys.boot.reason']).toBe('reboot,thermal');
    expect(props['empty.value']).toBe('');
    expect(Object.keys(props)).toHaveLength(6);
  });

  it('returns an empty record for garbage', () => {
    expect(parseGetprop('')).toEqual({});
    expect(parseGetprop('error: closed')).toEqual({});
  });
});

describe('parseDevices', () => {
  it('skips daemon noise and keeps serial and state', () => {
    expect(parseDevices(fixture('devices.txt'))).toEqual([
      { serial: 'R58M12345AB', state: 'device' },
      { serial: 'emulator-5554', state: 'unauthorized' },
    ]);
  });

  it('returns nothing without a header', () => {
    expect(parseDevices('')).toEqual([]);
  });
});

describe('parseBattery', () => {
  it('reads every field from dumpsys and sysfs', () => {
    const info = parseBattery(
      fixture('dumpsys-battery.txt'),
      fixture('battery-sysfs.txt'),
    );
    expect(info).toEqual({
      level: 87,
      voltageMv: 4123,
      temperatureC: 31.2,
      health: 2,
      status: 2,
      cycleCount: 412,
    });
  });

  it('returns null for each missing field and never throws', () => {
    expect(parseBattery('', '')).toEqual({
      level: null,
      voltageMv: null,
      temperatureC: null,
      health: null,
      status: null,
      cycleCount: null,
    });
    expect(parseBattery('level: abc\nvoltage:', 'garbage')).toMatchObject({
      level: null,
      voltageMv: null,
    });
  });

  it('falls back to sysfs, converting microvolts to millivolts', () => {
    const info = parseBattery('', fixture('battery-sysfs.txt'));
    expect(info.voltageMv).toBe(4123);
    expect(info.level).toBe(87);
    expect(info.temperatureC).toBe(31.2);
  });

  it('accepts battery_cycle as the cycle count', () => {
    const info = parseBattery(
      '',
      '/sys/class/power_supply/battery/battery_cycle: 77',
    );
    expect(info.cycleCount).toBe(77);
  });

  it('does not mistake the max charging voltage for the voltage', () => {
    const info = parseBattery('  Max charging voltage: 5000000\n', '');
    expect(info.voltageMv).toBeNull();
  });
});

describe('parseAccounts', () => {
  it('extracts google and samsung accounts without duplicates', () => {
    const accounts = parseAccounts(fixture('dumpsys-account.txt'));
    expect(accounts).toEqual([
      { name: 'someone@example.com', type: 'com.google' },
      { name: 'someone@example.com', type: 'com.osp.app.signin' },
      { name: 'backup@example.com', type: 'com.google' },
    ]);
  });

  it('returns an empty list for unrelated text', () => {
    expect(parseAccounts('Accounts: 0')).toEqual([]);
  });
});

describe('parsePackages', () => {
  it('reads version, update time and the system flag', () => {
    const apps = parsePackages(fixture('dumpsys-package.txt'));
    expect(apps).toEqual([
      {
        packageName: 'com.example.notes',
        versionName: '2.4.1',
        lastUpdate: '2026-11-07 21:30',
        system: false,
      },
      {
        packageName: 'com.android.settings',
        versionName: '15',
        lastUpdate: '2026-10-01 08:00',
        system: true,
      },
      {
        packageName: 'com.example.noversion',
        versionName: null,
        lastUpdate: null,
        system: null,
      },
    ]);
  });

  it('understands the simple pm list packages format', () => {
    const apps = parsePackages(
      'package:/data/app/~~x/com.foo-1/base.apk=com.foo\npackage:/system/app/Bar/Bar.apk=com.bar\n',
    );
    expect(apps.map((app) => app.packageName)).toEqual(['com.foo', 'com.bar']);
    expect(apps[0]).toMatchObject({ versionName: null, lastUpdate: null });
  });

  it('returns an empty list for garbage', () => {
    expect(parsePackages('')).toEqual([]);
  });
});
