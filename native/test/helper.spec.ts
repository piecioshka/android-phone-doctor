import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const NATIVE = fileURLToPath(new URL('..', import.meta.url));
const BUILD = join(NATIVE, 'build');
const HELPER = join(BUILD, 'phone-doctor-mtp-fake');
const STORAGE = 'Internal "shared" storage';
const CAMERA = `${STORAGE}/DCIM/Camera`;
const PICTURES = `${STORAGE}/Pictures`;
const MARKER = '.phone-doctor-storage';
const LEGACY_STORAGE = '00010001';
const FAST_STALL = { PHONE_DOCTOR_STALL_SECONDS: '1' };

interface HelperEvent {
  event: string;
  [key: string]: unknown;
}

interface Run {
  status: number | null;
  stdout: string;
  stderr: string;
  events: HelperEvent[];
}

let destination: string;

function run(args: string[], env: Record<string, string> = {}): Run {
  const result = spawnSync(HELPER, args, {
    env: { PATH: process.env.PATH, ...env },
    encoding: 'utf8',
    timeout: 20000,
  });
  const lines = result.stdout.split('\n').filter((line) => line !== '');
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    events: lines.map((line): HelperEvent => JSON.parse(line)),
  };
}

function copy(env: Record<string, string> = {}): Run {
  return run(['copy', destination, 'DCIM', 'Pictures'], env);
}

function named(result: Run, name: string): HelperEvent[] {
  return result.events.filter((event) => event.event === name);
}

function first(result: Run, name: string): HelperEvent {
  const [match] = named(result, name);
  if (match === undefined) {
    throw new Error(`no ${name} event in: ${result.stdout}`);
  }
  return match;
}

function allFiles(directory: string): string[] {
  const entries = readdirSync(directory, { recursive: true, encoding: 'utf8' });
  return entries.filter(
    (entry) =>
      !entry.endsWith(MARKER) && statSync(join(directory, entry)).isFile(),
  );
}

function partFiles(): string[] {
  return allFiles(destination).filter((file) => file.endsWith('.part'));
}

function seedFile(relative: string, content: string): string {
  const path = join(destination, relative);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, content);
  return path;
}

beforeAll(() => {
  execFileSync('make', ['-C', NATIVE, 'build/phone-doctor-mtp-fake'], {
    stdio: 'pipe',
  });
});

beforeEach(() => {
  destination = mkdtempSync(join(BUILD, 'test-destination-'));
});

afterEach(() => {
  chmodSync(destination, 0o755);
  rmSync(destination, { recursive: true, force: true });
});

describe('copy order and selection', () => {
  it('copies photos before videos and newest first', () => {
    const result = copy();

    expect(result.status).toBe(0);
    expect(result.events[0]).toEqual({ event: 'listed', total: 4 });
    expect(named(result, 'copied')).toEqual([
      {
        event: 'copied',
        index: 1,
        total: 4,
        path: `${CAMERA}/new.jpg`,
        size: 4,
      },
      {
        event: 'copied',
        index: 2,
        total: 4,
        path: `${PICTURES}/shot.png`,
        size: 6,
      },
      {
        event: 'copied',
        index: 3,
        total: 4,
        path: `${CAMERA}/old.jpg`,
        size: 3,
      },
      {
        event: 'copied',
        index: 4,
        total: 4,
        path: `${CAMERA}/newest.mp4`,
        size: 7,
      },
    ]);
    expect(result.events.at(-1)).toEqual({
      event: 'finished',
      copied: 4,
      skipped: 0,
      failed: 0,
    });
  });

  it('keeps the modification time of the phone file', () => {
    copy();

    const info = statSync(join(destination, CAMERA, 'new.jpg'));
    expect(info.mtimeMs).toBe(3000000);
  });

  it('skips hidden folders and unsafe names and stays in the given roots', () => {
    copy();

    expect(allFiles(destination).sort()).toEqual([
      `${CAMERA}/new.jpg`,
      `${CAMERA}/newest.mp4`,
      `${CAMERA}/old.jpg`,
      `${PICTURES}/shot.png`,
    ]);
  });

  it('copies only the requested root', () => {
    const result = run(['copy', destination, 'Pictures']);

    expect(result.status).toBe(0);
    expect(allFiles(destination)).toEqual([`${PICTURES}/shot.png`]);
  });

  it('keeps library chatter off the JSON stream', () => {
    const result = copy();

    expect(result.stdout).not.toContain('Device 0');
    expect(result.stderr).toContain('Device 0');
  });
});

describe('copy storage folders', () => {
  it('names the folder after the storage and marks it as its own', () => {
    const result = copy();

    expect(result.status).toBe(0);
    expect(readdirSync(destination)).toEqual([STORAGE]);
    expect(existsSync(join(destination, STORAGE, MARKER))).toBe(true);
  });

  it('takes over a folder named after the storage id and skips its files', () => {
    copy();
    const copiedBefore = allFiles(destination);
    rmSync(join(destination, STORAGE, MARKER));
    execFileSync('mv', [
      join(destination, STORAGE),
      join(destination, LEGACY_STORAGE),
    ]);

    const result = copy();

    expect(result.status).toBe(0);
    expect(named(result, 'copied')).toEqual([]);
    expect(named(result, 'skipped')).toHaveLength(copiedBefore.length);
    expect(readdirSync(destination)).toEqual([STORAGE]);
    expect(allFiles(destination)).toEqual(copiedBefore);
    expect(existsSync(join(destination, STORAGE, MARKER))).toBe(true);
  });

  it('leaves both folders alone when the new one already exists', () => {
    seedFile(`${LEGACY_STORAGE}/DCIM/old.jpg`, 'old');
    seedFile(`${STORAGE}/DCIM/kept.jpg`, 'kept');

    const result = copy();

    expect(result.status).toBe(0);
    expect(
      readFileSync(
        join(destination, LEGACY_STORAGE, 'DCIM', 'old.jpg'),
        'utf8',
      ),
    ).toBe('old');
    expect(
      readFileSync(join(destination, STORAGE, 'DCIM', 'kept.jpg'), 'utf8'),
    ).toBe('kept');
  });
});

describe('copy storage folder mark', () => {
  it('marks a folder taken over even when no requested folder is found', () => {
    seedFile(`${LEGACY_STORAGE}/DCIM/old.jpg`, 'old');

    run(['copy', destination, 'Missing']);

    expect(readdirSync(destination)).toEqual([STORAGE]);
    expect(existsSync(join(destination, STORAGE, MARKER))).toBe(true);
  });
});

describe('copy across restarts', () => {
  it('exits 4 when the phone dies, without finished or .part files', () => {
    const result = copy({ FAKE_DIE_AFTER: '2' });

    expect(result.status).toBe(4);
    expect(named(result, 'copied')).toHaveLength(2);
    expect(named(result, 'failed')).toEqual([]);
    expect(named(result, 'finished')).toEqual([]);
    expect(partFiles()).toEqual([]);
  });

  it('skips finished files on the second run', () => {
    copy({ FAKE_DIE_AFTER: '2' });

    const result = copy();

    expect(result.status).toBe(0);
    expect(named(result, 'skipped')).toEqual([
      { event: 'skipped', path: `${CAMERA}/new.jpg` },
      { event: 'skipped', path: `${PICTURES}/shot.png` },
    ]);
    expect(result.events.at(-1)).toEqual({
      event: 'finished',
      copied: 2,
      skipped: 2,
      failed: 0,
    });
  });

  it('exits 4 when the phone dies during listing', () => {
    const result = copy({ FAKE_DIE_DURING_LIST: '1' });

    expect(result.status).toBe(4);
    expect(named(result, 'finished')).toEqual([]);
  });
});

describe('copy watchdog', () => {
  it('finishes a transfer that progresses for longer than the stall period', () => {
    const result = copy({ FAKE_SLOW_ID: '31', ...FAST_STALL });

    expect(result.status).toBe(0);
    expect(readFileSync(join(destination, CAMERA, 'new.jpg'), 'utf8')).toBe(
      'xxxx',
    );
  });

  it('exits 4 and removes the .part when progress stops', () => {
    const result = copy({ FAKE_HANG_ID: '31', ...FAST_STALL });

    expect(result.status).toBe(4);
    expect(named(result, 'finished')).toEqual([]);
    expect(partFiles()).toEqual([]);
  });
});

describe('copy on a dead session', () => {
  let attemptLog: string;

  function attempts(): string[] {
    return readFileSync(attemptLog, 'utf8').trim().split('\n');
  }

  beforeEach(() => {
    attemptLog = join(destination, 'attempts.log');
  });

  it('exits 4 after three failures in a row with USB still present', () => {
    const result = copy({ FAKE_ALL_FAIL: '1', FAKE_ATTEMPT_LOG: attemptLog });

    expect(result.status).toBe(4);
    expect(named(result, 'finished')).toEqual([]);
    expect(attempts()).toHaveLength(3);
    expect(partFiles()).toEqual([]);
  });

  it('starts counting again after a successful transfer', () => {
    const result = copy({
      FAKE_FAIL_ID: '31,20,32',
      FAKE_ATTEMPT_LOG: attemptLog,
    });

    expect(result.status).toBe(5);
    expect(attempts()).toHaveLength(4);
    expect(result.events.at(-1)).toMatchObject({ copied: 1, failed: 3 });
  });
});

describe('copy defer list', () => {
  function deferList(lines: string[]): string {
    const path = join(destination, '..', `defer-${process.pid}.txt`);
    writeFileSync(path, `${lines.join('\n')}\n`);
    return path;
  }

  it('copies listed paths after every other item, keeping their order', () => {
    const list = deferList([`${CAMERA}/new.jpg`, `${PICTURES}/shot.png`]);
    const result = run([
      'copy',
      '--defer-list',
      list,
      destination,
      'DCIM',
      'Pictures',
    ]);
    rmSync(list);

    expect(result.status).toBe(0);
    expect(named(result, 'copied').map((event) => event.path)).toEqual([
      `${CAMERA}/old.jpg`,
      `${CAMERA}/newest.mp4`,
      `${CAMERA}/new.jpg`,
      `${PICTURES}/shot.png`,
    ]);
  });

  it('ignores a list file that does not exist', () => {
    const result = run([
      'copy',
      '--defer-list',
      join(destination, 'missing.txt'),
      destination,
      'DCIM',
      'Pictures',
    ]);

    expect(result.status).toBe(0);
    expect(named(result, 'copied')[0]?.path).toBe(`${CAMERA}/new.jpg`);
  });
});

describe('copy roots', () => {
  it('accepts a nested folder and keeps the phone path', () => {
    const result = run(['copy', destination, 'DCIM/Camera']);

    expect(result.status).toBe(0);
    expect(allFiles(destination).sort()).toEqual([
      `${CAMERA}/new.jpg`,
      `${CAMERA}/newest.mp4`,
      `${CAMERA}/old.jpg`,
    ]);
  });

  it('names a folder the phone lacks without failing, and copies the others', () => {
    const result = run(['copy', destination, 'Nope/Deeper', 'Pictures']);

    expect(result.status).toBe(0);
    expect(allFiles(destination)).toEqual([`${PICTURES}/shot.png`]);
    expect(named(result, 'missing')).toEqual([
      { event: 'missing', path: 'Nope/Deeper' },
    ]);
    expect(named(result, 'failed')).toEqual([]);
    expect(result.events.at(-1)).toMatchObject({ copied: 1, failed: 0 });
  });

  it('applies the name safety rules to every segment', () => {
    for (const root of ['DCIM/.thumbnails', 'DCIM/../Android', '..']) {
      const result = run(['copy', destination, root, 'Pictures']);

      expect(first(result, 'failed').path).toBe(root);
    }
    expect(allFiles(destination)).toEqual([`${PICTURES}/shot.png`]);
  });

  it('does not accept a file as a folder on the way', () => {
    const result = run(['copy', destination, 'Pictures/shot.png', 'DCIM']);

    expect(first(result, 'missing').path).toBe('Pictures/shot.png');
  });

  it('has nothing to copy when no root exists on an unlocked phone', () => {
    const result = run(['copy', destination, 'Nope']);

    expect(result.status).toBe(0);
    expect(first(result, 'listed').total).toBe(0);
    expect(first(result, 'finished').failed).toBe(0);
  });
});

describe('copy version conflicts', () => {
  it('writes a different size next to the original', () => {
    const original = seedFile(`${CAMERA}/new.jpg`, 'original bytes');

    const result = copy();

    expect(result.status).toBe(0);
    expect(readFileSync(original, 'utf8')).toBe('original bytes');
    const version = join(destination, CAMERA, 'new-version-3000.jpg');
    expect(readFileSync(version, 'utf8')).toBe('xxxx');
    expect(first(result, 'copied').path).toBe(`${CAMERA}/new-version-3000.jpg`);
  });

  it('skips an already saved version on the next run', () => {
    seedFile(`${CAMERA}/new.jpg`, 'original bytes');
    copy();

    const result = copy();

    expect(result.status).toBe(0);
    expect(named(result, 'copied')).toEqual([]);
    expect(named(result, 'skipped')).toContainEqual({
      event: 'skipped',
      path: `${CAMERA}/new-version-3000.jpg`,
    });
  });

  it('never overwrites an existing version of another size', () => {
    seedFile(`${CAMERA}/new.jpg`, 'original bytes');
    const version = seedFile(`${CAMERA}/new-version-3000.jpg`, 'older version');

    const result = copy();

    expect(result.status).toBe(5);
    expect(readFileSync(version, 'utf8')).toBe('older version');
    expect(first(result, 'failed').path).toBe(`${CAMERA}/new-version-3000.jpg`);
  });
});

describe('copy with nothing to show', () => {
  it('exits 3 without finished when no files are visible', () => {
    const result = copy({ FAKE_EMPTY: '1' });

    expect(result.status).toBe(3);
    expect(result.events).toEqual([]);
  });

  it('finishes with nothing to copy when the chosen folders hold no files', () => {
    const result = copy({ FAKE_NO_FILES: '1' });

    expect(result.status).toBe(0);
    expect(result.events).toEqual([
      { event: 'listed', total: 0 },
      { event: 'finished', copied: 0, skipped: 0, failed: 0 },
    ]);
  });

  it('finishes with nothing to copy when the chosen folder is absent', () => {
    const result = run(['copy', destination, 'NoSuchFolder'], {
      FAKE_NO_FILES: '1',
    });

    expect(result.status).toBe(0);
    expect(first(result, 'listed').total).toBe(0);
  });

  it('does not call a listing cut short nothing to copy', () => {
    const result = copy({ FAKE_NO_FILES: '1', FAKE_LIST_ERROR: '1' });

    expect(result.status).not.toBe(0);
    expect(named(result, 'finished')[0]?.failed).toBe(1);
  });

  it('exits 3 without finished when there is no storage', () => {
    const result = copy({ FAKE_NO_STORAGE: '1' });

    expect(result.status).toBe(3);
    expect(result.events).toEqual([]);
  });

  it('exits 2 when no phone is attached', () => {
    expect(copy({ FAKE_NO_DEVICE: '1' }).status).toBe(2);
    expect(run(['info'], { FAKE_NO_DEVICE: '1' }).status).toBe(2);
  });

  it('exits 7 with the library report when the phone is busy', () => {
    const result = copy({ FAKE_BUSY: '1' });

    expect(result.status).toBe(7);
    expect(result.events).toHaveLength(1);
    expect(first(result, 'busy').detail).toContain('device is busy');
  });

  it('exits 7 with a fixed detail when the library says nothing', () => {
    const result = run(['info'], { FAKE_BUSY: 'silent' });

    expect(result.status).toBe(7);
    expect(result.events).toEqual([
      { event: 'busy', detail: 'unable to open the MTP device' },
    ]);
  });
});

describe('copy with an incomplete listing or failed files', () => {
  it('exits 5 when libmtp reports an error during listing', () => {
    const result = copy({ FAKE_LIST_ERROR: '1' });

    expect(result.status).toBe(5);
    expect(named(result, 'failed')).toEqual([
      {
        event: 'failed',
        path: '',
        reason: 'listing incomplete: listing cut short',
      },
    ]);
    expect(result.events.at(-1)).toMatchObject({ copied: 4, failed: 1 });
  });

  it('exits 5 when a folder tree is too deep to list', () => {
    expect(copy({ FAKE_DEEP: '1' }).status).toBe(5);
  });

  it('ignores errors left on the stack before listing', () => {
    expect(copy({ FAKE_STALE_ERROR: '1' }).status).toBe(0);
  });

  it('exits 5 and carries on when one file fails', () => {
    const result = copy({ FAKE_FAIL_ID: '31' });

    expect(result.status).toBe(5);
    expect(first(result, 'failed').path).toBe(`${CAMERA}/new.jpg`);
    expect(named(result, 'copied')).toHaveLength(3);
    expect(partFiles()).toEqual([]);
  });

  it('rejects a transfer that delivered too few bytes', () => {
    const result = copy({ FAKE_SHORT_ID: '31' });

    expect(result.status).toBe(5);
    expect(existsSync(join(destination, CAMERA, 'new.jpg'))).toBe(false);
    expect(partFiles()).toEqual([]);
  });
});

describe('copy with an impossible file name', () => {
  it('fails that one file and carries on', () => {
    const result = copy({ FAKE_LONG_NAME: '1' });

    expect(result.status).toBe(5);
    expect(first(result, 'failed').reason).toBe('File name too long');
    expect(named(result, 'copied')).toHaveLength(4);
  });
});

describe('copy with a bad destination', () => {
  it('exits 6 at once when the destination cannot be created', () => {
    chmodSync(destination, 0o555);

    const result = copy();

    expect(result.status).toBe(6);
    expect(result.events.map((event) => event.event)).toEqual([
      'listed',
      'failed',
    ]);
    expect(first(result, 'failed').path).toBe(`${CAMERA}/new.jpg`);
  });

  it('exits 6 when only the final folder is read-only', () => {
    const camera = join(destination, CAMERA);
    mkdirSync(camera, { recursive: true });
    chmodSync(camera, 0o555);

    const result = copy();

    chmodSync(camera, 0o755);
    expect(result.status).toBe(6);
    expect(first(result, 'failed').reason).toBe('Permission denied');
  });

  it('exits 6 at once when the disk is full, leaving no .part', () => {
    const result = copy({ FAKE_DISK_FULL: '1' });

    expect(result.status).toBe(6);
    expect(named(result, 'copied')).toEqual([]);
    expect(named(result, 'finished')).toEqual([]);
    expect(first(result, 'failed').reason).toBe('No space left on device');
    expect(partFiles()).toEqual([]);
  });

  it('prefers the destination error over a phone failure', () => {
    seedFile(`${CAMERA}/new.jpg`, 'xxxx');
    const camera = join(destination, CAMERA);
    chmodSync(camera, 0o555);

    const result = copy({ FAKE_DIE_AFTER: '1' });

    chmodSync(camera, 0o755);
    expect(result.status).toBe(6);
    expect(first(result, 'failed').path).toBe(`${CAMERA}/old.jpg`);
  });

  it('exits 6 when a failed file cannot fit on the disk', () => {
    const result = copy({ FAKE_HUGE: '1' });

    expect(result.status).toBe(6);
    expect(first(result, 'failed').reason).toBe('No space left on device');
    expect(partFiles()).toEqual([]);
  });
});

describe('JSON output', () => {
  it('escapes quotes, backslashes and controls and keeps UTF-8', () => {
    const result = copy({ FAKE_ODD_NAMES: '1' });
    const paths = named(result, 'copied').map((event) => event.path);

    expect(result.status).toBe(0);
    expect(paths).toContain(`${PICTURES}/we"ird\\name.jpg`);
    expect(paths).toContain(`${PICTURES}/tab\there.jpg`);
    expect(paths).toContain(`${PICTURES}/zażółć.jpg`);
    expect(result.stdout).toContain('we\\"ird\\\\name.jpg');
    expect(result.stdout).toContain('tab\\u0009here.jpg');
    expect(result.stdout).toContain('zażółć.jpg');
  });

  it('escapes storage descriptions', () => {
    const result = run(['info']);

    expect(result.status).toBe(0);
    expect(result.events).toEqual([
      {
        event: 'storage',
        id: 65537,
        description: 'Internal "shared" storage',
        capacity: 128000000000,
        free: 42000000000,
      },
    ]);
  });
});

describe('device model', () => {
  it('says the model first, even when the phone is locked', () => {
    const result = run(['info'], {
      FAKE_MODEL: 'SM-A515F',
      FAKE_NO_STORAGE: '1',
    });

    expect(result.status).toBe(3);
    expect(result.events).toEqual([{ event: 'device', model: 'SM-A515F' }]);
  });

  it('says nothing when the phone gives no model', () => {
    expect(named(run(['info']), 'device')).toEqual([]);
    expect(named(run(['info'], { FAKE_MODEL: '' }), 'device')).toEqual([]);
  });
});

describe('info, children and thumb', () => {
  it('exits 3 from info when no storage is visible', () => {
    expect(run(['info'], { FAKE_NO_STORAGE: '1' }).status).toBe(3);
  });

  it('lists the children of a folder', () => {
    const result = run(['children', '65537', '10']);

    expect(result.status).toBe(0);
    expect(result.events).toContainEqual({
      event: 'entry',
      id: 31,
      name: 'new.jpg',
      folder: false,
      size: 4,
      mtime: 3000,
    });
    expect(result.events).toHaveLength(3);
  });

  it('marks folders and accepts the root parent', () => {
    const result = run(['children', '65537', '4294967295']);

    expect(result.events).toContainEqual({
      event: 'entry',
      id: 1,
      name: 'DCIM',
      folder: true,
      size: 0,
      mtime: 0,
    });
  });

  it('treats parent 0 like a phone that answers with everything or nothing', () => {
    const result = run(['children', '65537', '0']);

    expect(result.status).toBe(5);
    expect(named(result, 'entry')).toEqual([]);
  });

  it('exits 5 when listing children reports an error', () => {
    const result = run(['children', '65537', '10'], { FAKE_LIST_ERROR: '1' });

    expect(result.status).toBe(5);
  });

  it('writes a thumbnail', () => {
    const out = join(destination, 'thumbs', 'a.jpg');

    const result = run(['thumb', '31', out]);

    expect(result.status).toBe(0);
    expect(result.events).toEqual([{ event: 'thumb', id: 31 }]);
    expect(readFileSync(out, 'utf8')).toBe('thumb');
    expect(partFiles()).toEqual([]);
  });

  it('exits 5 when the phone has no thumbnail', () => {
    const out = join(destination, 'a.jpg');

    const result = run(['thumb', '31', out], { FAKE_NO_THUMB: '1' });

    expect(result.status).toBe(5);
    expect(existsSync(out)).toBe(false);
  });

  it('exits 6 when a thumbnail cannot be stored', () => {
    chmodSync(destination, 0o555);

    const result = run(['thumb', '31', join(destination, 'a.jpg')]);

    expect(result.status).toBe(6);
  });

  it('exits 64 on bad arguments', () => {
    expect(run([]).status).toBe(64);
    expect(run(['nonsense']).status).toBe(64);
    expect(run(['copy', destination]).status).toBe(64);
    expect(run(['thumb', 'abc', 'out']).status).toBe(64);
  });
});

describe('delete', () => {
  let log: string;

  function deleted(): string {
    return existsSync(log) ? readFileSync(log, 'utf8') : '';
  }

  function remove(...args: string[]): Run {
    return run(['delete', ...args], { FAKE_DELETE_LOG: log });
  }

  beforeEach(() => {
    log = join(destination, 'deleted.log');
  });

  it('deletes when size, name and mtime all match', () => {
    const result = remove('31', '4', 'new.jpg', '3000');

    expect(result.status).toBe(0);
    expect(result.events).toEqual([{ event: 'deleted', id: 31 }]);
    expect(deleted()).toBe('31\n');
  });

  it('refuses when the phone reports a different size', () => {
    const result = remove('31', '5', 'new.jpg', '3000');

    expect(result.status).toBe(5);
    expect(result.events[0]).toMatchObject({ event: 'failed', path: '31' });
    expect(deleted()).toBe('');
  });

  it('refuses when the phone reports a different name', () => {
    const result = remove('31', '4', 'other.jpg', '3000');

    expect(result.status).toBe(5);
    expect(result.events[0]).toMatchObject({ event: 'failed', path: '31' });
    expect(deleted()).toBe('');
  });

  it('refuses when the phone reports a different mtime', () => {
    const result = remove('31', '4', 'new.jpg', '3001');

    expect(result.status).toBe(5);
    expect(result.events[0]).toMatchObject({ event: 'failed', path: '31' });
    expect(deleted()).toBe('');
  });

  it('refuses when the object cannot be found', () => {
    const result = remove('777', '4', 'new.jpg', '3000');

    expect(result.status).toBe(5);
    expect(result.events[0]).toMatchObject({ event: 'failed', path: '777' });
    expect(deleted()).toBe('');
  });

  it('refuses to delete a folder even when everything matches', () => {
    const result = remove('10', '0', 'Camera', '0');

    expect(result.status).toBe(5);
    expect(deleted()).toBe('');
  });

  it('refuses malformed or missing arguments', () => {
    expect(remove('31', '4x', 'new.jpg', '3000').status).toBe(64);
    expect(remove('31', '4', 'new.jpg', 'soon').status).toBe(64);
    expect(remove('31', '4').status).toBe(64);
    expect(deleted()).toBe('');
  });
});
