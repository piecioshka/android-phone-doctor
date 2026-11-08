import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ensureAdb, resolveAdb, type InstallOptions } from './install';

const TMP_ROOT = join(process.cwd(), 'tmp', 'adb-spec');

function scratch(): string {
  mkdirSync(TMP_ROOT, { recursive: true });
  return mkdtempSync(join(TMP_ROOT, 'run-'));
}

function options(overrides: Partial<InstallOptions> = {}): InstallOptions {
  const dir = scratch();
  return {
    env: { PATH: join(dir, 'empty-path') },
    userDataDir: join(dir, 'user-data'),
    download: vi.fn(() => Promise.resolve()),
    extract: vi.fn(() => Promise.resolve()),
    runVersion: vi.fn(() => Promise.resolve(true)),
    ...overrides,
  };
}

function fakeAdb(dir: string): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, 'adb');
  writeFileSync(path, '#!/bin/sh\n', { mode: 0o755 });
  return path;
}

describe('resolveAdb', () => {
  it('prefers PHONE_DOCTOR_ADB, then PATH, then the app folder', () => {
    const dir = scratch();
    const override = fakeAdb(join(dir, 'override'));
    const onPath = fakeAdb(join(dir, 'bin'));
    const userDataDir = join(dir, 'user-data');
    const own = fakeAdb(join(userDataDir, 'platform-tools'));
    const base = { userDataDir };
    expect(
      resolveAdb({
        ...base,
        env: { PHONE_DOCTOR_ADB: override, PATH: join(dir, 'bin') },
      }),
    ).toBe(override);
    expect(resolveAdb({ ...base, env: { PATH: join(dir, 'bin') } })).toBe(
      onPath,
    );
    expect(resolveAdb({ ...base, env: { PATH: join(dir, 'none') } })).toBe(own);
  });

  it('returns null when adb is nowhere', () => {
    const dir = scratch();
    expect(
      resolveAdb({ env: { PATH: '' }, userDataDir: join(dir, 'x') }),
    ).toBeNull();
  });
});

describe('ensureAdb', () => {
  it('returns null without consent and makes no network call', async () => {
    const opts = options();
    await expect(ensureAdb(false, opts)).resolves.toBeNull();
    expect(opts.download).not.toHaveBeenCalled();
    expect(opts.extract).not.toHaveBeenCalled();
  });

  it('does not download when adb already exists', async () => {
    const dir = scratch();
    const onPath = fakeAdb(join(dir, 'bin'));
    const opts = options({ env: { PATH: join(dir, 'bin') } });
    await expect(ensureAdb(true, opts)).resolves.toBe(onPath);
    expect(opts.download).not.toHaveBeenCalled();
  });

  it('downloads, extracts, verifies and moves into place after consent', async () => {
    const opts = options({
      extract: vi.fn((_zip: string, target: string) => {
        fakeAdb(join(target, 'platform-tools'));
        return Promise.resolve();
      }),
    });
    const result = await ensureAdb(true, opts);
    expect(result).toBe(join(opts.userDataDir, 'platform-tools', 'adb'));
    expect(existsSync(result ?? '')).toBe(true);
    expect(opts.download).toHaveBeenCalledTimes(1);
    expect(vi.mocked(opts.download).mock.calls[0]?.[0]).toBe(
      'https://dl.google.com/android/repository/platform-tools-latest-darwin.zip',
    );
    expect(readdirSync(opts.userDataDir)).toEqual(['platform-tools']);
  });

  it('rejects an adb that does not run and leaves nothing behind', async () => {
    const opts = options({
      extract: vi.fn((_zip: string, target: string) => {
        fakeAdb(join(target, 'platform-tools'));
        return Promise.resolve();
      }),
      runVersion: vi.fn(() => Promise.resolve(false)),
    });
    await expect(ensureAdb(true, opts)).resolves.toBeNull();
    expect(readdirSync(opts.userDataDir)).toEqual([]);
  });

  it('returns null when the download fails', async () => {
    const opts = options({
      download: vi.fn(() => Promise.reject(new Error('offline'))),
    });
    await expect(ensureAdb(true, opts)).resolves.toBeNull();
    expect(existsSync(join(opts.userDataDir, 'platform-tools'))).toBe(false);
  });
});
