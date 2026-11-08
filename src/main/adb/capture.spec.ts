import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  CAPTURE_STEPS,
  captureDirName,
  listCaptures,
  runCapture,
} from './capture';

function scratch(): string {
  const root = join(process.cwd(), 'tmp', 'adb-spec');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, 'cap-'));
}

function fakeClient(states: string[]) {
  let call = 0;
  return {
    devices: vi.fn(() => {
      const state = states[Math.min(call, states.length - 1)] ?? 'device';
      call += 1;
      return Promise.resolve([{ serial: 'AB12', state }]);
    }),
    shell: vi.fn((_serial: string, cmd: string) =>
      Promise.resolve({ output: `out: ${cmd}`, code: 0, timedOut: false }),
    ),
  };
}

describe('captureDirName', () => {
  it('formats local time as YYYY-MM-DD-HHmmss', () => {
    expect(captureDirName(new Date(2026, 10, 8, 9, 5, 7))).toBe(
      '2026-11-08-090507',
    );
  });
});

describe('runCapture', () => {
  it('keeps the prototype order and file names', () => {
    expect(CAPTURE_STEPS.map((step) => step.name)).toEqual([
      '01-boot-reason',
      '02-battery',
      '03-battery-sysfs',
      '04-logcat-crash',
      '05-getprop',
      '06-storage',
      '07-thermal',
      '08-pstore',
      '09-last-kmsg',
      '10-kernel-log',
      '11-logcat',
      '12-dropbox',
    ]);
  });

  it('runs read-only commands only', () => {
    const forbidden =
      /\b(rm|reboot|setprop|am |pm (install|uninstall)|svc|input)\b/;
    for (const step of CAPTURE_STEPS) {
      expect(step.command).not.toMatch(forbidden);
    }
  });

  it('saves one file per step in a dated folder', async () => {
    const baseDir = scratch();
    const client = fakeClient(['device']);
    const onStep = vi.fn();
    const result = await runCapture({
      client,
      serial: 'AB12',
      baseDir,
      now: new Date(2026, 10, 8, 10, 0, 0),
      onStep,
    });
    expect(result.complete).toBe(true);
    expect(result.dir).toBe(join(baseDir, '2026-11-08-100000'));
    expect(readdirSync(result.dir)).toHaveLength(12);
    expect(readFileSync(join(result.dir, '02-battery.txt'), 'utf8')).toBe(
      'out: dumpsys battery',
    );
    expect(onStep).toHaveBeenCalledTimes(12);
    expect(client.shell.mock.calls[0]?.[1]).toBe(CAPTURE_STEPS[0]?.command);
  });

  it('stops when the phone disappears and reports it partial', async () => {
    const baseDir = scratch();
    const client = fakeClient(['device', 'device', 'unauthorized']);
    const result = await runCapture({
      client,
      serial: 'AB12',
      baseDir,
      now: new Date(2026, 10, 8, 10, 0, 1),
    });
    expect(result.complete).toBe(false);
    expect(result.steps).toBe(2);
    expect(existsSync(join(result.dir, '03-battery-sysfs.txt'))).toBe(false);
  });
});

describe('listCaptures', () => {
  it('lists newest first with findings from the logs', () => {
    const baseDir = scratch();
    const older = join(baseDir, '2026-11-07-100000');
    const newer = join(baseDir, '2026-11-08-100000');
    mkdirSync(older);
    mkdirSync(newer);
    writeFileSync(join(older, '11-logcat.txt'), 'nothing here');
    writeFileSync(
      join(newer, '10-kernel-log.txt'),
      'Kernel panic - not syncing',
    );
    writeFileSync(join(newer, '05-getprop.txt'), '[persist.x.watchdog]: [1]');
    const captures = listCaptures(baseDir);
    expect(captures.map((capture) => capture.id)).toEqual([
      '2026-11-08-100000',
      '2026-11-07-100000',
    ]);
    expect(captures[0]?.findings.map((finding) => finding.pattern)).toEqual([
      'kernel-panic',
    ]);
    expect(captures[1]?.findings).toEqual([]);
  });

  it('returns an empty list when the folder does not exist', () => {
    expect(listCaptures(join(scratch(), 'missing'))).toEqual([]);
  });
});
