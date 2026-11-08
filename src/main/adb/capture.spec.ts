import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  analyzeCapture,
  CAPTURE_STEPS,
  captureDirName,
  clearCaptures,
  listCaptures,
  pruneCaptures,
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
    expect(readdirSync(result.dir)).toHaveLength(13);
    expect(existsSync(join(result.dir, 'findings.json'))).toBe(true);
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
  it('lists newest first with the findings stored by the analysis', async () => {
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
    await analyzeCapture(older);
    await analyzeCapture(newer);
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

  it('does not read the step files to list findings', async () => {
    const baseDir = scratch();
    const dir = join(baseDir, '2026-11-08-100000');
    mkdirSync(dir);
    writeFileSync(join(dir, '10-kernel-log.txt'), 'Kernel panic - not syncing');
    await analyzeCapture(dir);
    rmSync(join(dir, '10-kernel-log.txt'));
    expect(listCaptures(baseDir)[0]?.findings).toHaveLength(1);
  });

  it('returns an empty list when the folder does not exist', () => {
    expect(listCaptures(join(scratch(), 'missing'))).toEqual([]);
  });
});

describe('analyzeCapture', () => {
  it('analyzes only the tail of a file over the cap', async () => {
    const dir = scratch();
    const filler = 'x'.repeat(200);
    writeFileSync(
      join(dir, '10-kernel-log.txt'),
      `Kernel panic head\n${filler}\n`,
    );
    expect(await analyzeCapture(dir, 100)).toEqual([]);
    writeFileSync(
      join(dir, '10-kernel-log.txt'),
      `${filler}\nKernel panic tail\n`,
    );
    const findings = await analyzeCapture(dir, 100);
    expect(findings.map((finding) => finding.line)).toEqual([
      'Kernel panic tail',
    ]);
  });

  it('counts a plain Watchdog tag in the logcat as nothing', async () => {
    const dir = scratch();
    writeFileSync(join(dir, '11-logcat.txt'), 'BUG: soft lockup');
    expect(await analyzeCapture(dir)).toEqual([]);
    writeFileSync(join(dir, '12-dropbox.txt'), 'BUG: soft lockup');
    expect(await analyzeCapture(dir)).toHaveLength(1);
  });
});

describe('pruneCaptures', () => {
  it('keeps the 20 newest captures and leaves other folders alone', async () => {
    const baseDir = scratch();
    for (let day = 1; day <= 22; day += 1) {
      mkdirSync(join(baseDir, `2026-10-${pad2(day)}-120000`));
    }
    mkdirSync(join(baseDir, 'notes'));
    mkdirSync(join(baseDir, '2026-10-01-120000-keep'));
    await pruneCaptures(baseDir);
    const names = readdirSync(baseDir).sort();
    expect(names).toContain('notes');
    expect(names).toContain('2026-10-01-120000-keep');
    const captures = names.filter((name) =>
      /^\d{4}-\d{2}-\d{2}-\d{6}$/.test(name),
    );
    expect(captures).toHaveLength(20);
    expect(captures[0]).toBe('2026-10-03-120000');
    expect(captures[19]).toBe('2026-10-22-120000');
  });

  it('runs after a capture', async () => {
    const baseDir = scratch();
    for (let day = 1; day <= 20; day += 1) {
      mkdirSync(join(baseDir, `2026-09-${pad2(day)}-120000`));
    }
    await runCapture({
      client: fakeClient(['device']),
      serial: 'AB12',
      baseDir,
      now: new Date(2026, 10, 8, 10, 0, 0),
    });
    const names = readdirSync(baseDir);
    expect(names).toHaveLength(20);
    expect(names).toContain('2026-11-08-100000');
    expect(names).not.toContain('2026-09-01-120000');
  });
});

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

describe('clearCaptures', () => {
  it('removes only folders named like captures', async () => {
    const base = scratch();
    mkdirSync(join(base, '2026-11-01-101010'));
    writeFileSync(join(base, '2026-11-01-101010', 'x.txt'), 'x');
    mkdirSync(join(base, '2026-11-02-101010'));
    mkdirSync(join(base, 'keep-me'));
    writeFileSync(join(base, 'notes.txt'), 'n');
    await clearCaptures(base);
    expect(readdirSync(base).sort()).toEqual(['keep-me', 'notes.txt']);
  });

  it('does nothing when the folder does not exist', async () => {
    await expect(
      clearCaptures(join(scratch(), 'missing')),
    ).resolves.toBeUndefined();
  });
});

describe('boot reason in the capture list', () => {
  it('reports only the boot reason properties the phone gave', () => {
    const base = join(process.cwd(), 'tmp', 'adb-spec');
    mkdirSync(base, { recursive: true });
    const root = mkdtempSync(join(base, 'boot-'));
    const dir = join(root, '2026-11-08-101500');
    mkdirSync(dir);
    writeFileSync(
      join(dir, '01-boot-reason.txt'),
      [
        '[ro.boot.bootreason]: [reboot,longkey]',
        '[sys.boot.reason]: []',
        '[ro.bootmode]: [normal]',
        '[ro.product.model]: [SM-A536B]',
      ].join('\n'),
    );

    expect(listCaptures(root)[0]?.bootReason).toEqual([
      { name: 'ro.boot.bootreason', value: 'reboot,longkey' },
      { name: 'ro.bootmode', value: 'normal' },
    ]);
  });
});
