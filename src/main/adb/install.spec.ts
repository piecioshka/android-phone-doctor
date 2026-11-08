import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  downloadFile,
  ensureAdb,
  MAX_DOWNLOAD_BYTES,
  resolveAdb,
  wellKnownAdbPaths,
  type InstallOptions,
} from './install';

const TMP_ROOT = join(process.cwd(), 'tmp', 'adb-spec');
/** Keeps the Homebrew and Android Studio folders of this Mac out of the tests. */
const NO_WELL_KNOWN = { PHONE_DOCTOR_ADB_WELL_KNOWN: '' };

function scratch(): string {
  mkdirSync(TMP_ROOT, { recursive: true });
  return mkdtempSync(join(TMP_ROOT, 'run-'));
}

function options(overrides: Partial<InstallOptions> = {}): InstallOptions {
  const dir = scratch();
  return {
    env: { ...NO_WELL_KNOWN, PATH: join(dir, 'empty-path') },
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
    expect(
      resolveAdb({
        ...base,
        env: { ...NO_WELL_KNOWN, PATH: join(dir, 'bin') },
      }),
    ).toBe(onPath);
    expect(
      resolveAdb({
        ...base,
        env: { ...NO_WELL_KNOWN, PATH: join(dir, 'none') },
      }),
    ).toBe(own);
  });

  it('finds adb in the folders a Finder-launched app has no PATH for', () => {
    const dir = scratch();
    const brew = fakeAdb(join(dir, 'brew'));
    const userDataDir = join(dir, 'user-data');
    fakeAdb(join(userDataDir, 'platform-tools'));
    expect(
      resolveAdb({
        userDataDir,
        env: { PATH: '', PHONE_DOCTOR_ADB_WELL_KNOWN: brew },
      }),
    ).toBe(brew);
  });

  it('looks in Homebrew and the Android SDK by default, after PATH', () => {
    expect(wellKnownAdbPaths('/Users/me')).toEqual([
      '/opt/homebrew/bin/adb',
      '/usr/local/bin/adb',
      '/Users/me/Library/Android/sdk/platform-tools/adb',
    ]);
    expect(wellKnownAdbPaths(undefined)).toEqual([
      '/opt/homebrew/bin/adb',
      '/usr/local/bin/adb',
    ]);
  });

  it('returns null when adb is nowhere', () => {
    const dir = scratch();
    expect(
      resolveAdb({
        env: { ...NO_WELL_KNOWN, PATH: '' },
        userDataDir: join(dir, 'x'),
      }),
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
    const opts = options({ env: { ...NO_WELL_KNOWN, PATH: join(dir, 'bin') } });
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

describe('downloadFile', () => {
  function bodyOf(chunks: number[]): ReadableStream<Uint8Array> {
    return new ReadableStream({
      start(controller) {
        for (const size of chunks) {
          controller.enqueue(new Uint8Array(size));
        }
        controller.close();
      },
    });
  }

  it('saves the whole body', async () => {
    const target = join(scratch(), 'a.zip');
    const fetchFn = vi.fn(() => Promise.resolve(new Response(bodyOf([3, 4]))));

    await downloadFile('https://x.test/a', target, { fetchFn });

    expect(statSync(target).size).toBe(7);
  });

  it('refuses a body bigger than the cap and saves nothing', async () => {
    const target = join(scratch(), 'a.zip');
    const fetchFn = vi.fn(() => Promise.resolve(new Response(bodyOf([6, 6]))));

    await expect(
      downloadFile('https://x.test/a', target, { fetchFn, maxBytes: 10 }),
    ).rejects.toThrow('too large');
    expect(existsSync(target)).toBe(false);
  });

  it('refuses early when the declared length is over the cap', async () => {
    const target = join(scratch(), 'a.zip');
    const fetchFn = vi.fn(() =>
      Promise.resolve(
        new Response('x', { headers: { 'content-length': '11' } }),
      ),
    );

    await expect(
      downloadFile('https://x.test/a', target, { fetchFn, maxBytes: 10 }),
    ).rejects.toThrow('too large');
  });

  it('gives up on a download that hangs', async () => {
    const target = join(scratch(), 'a.zip');
    const fetchFn = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new Error('aborted')),
          );
        }),
    );

    await expect(
      downloadFile('https://x.test/a', target, { fetchFn, timeoutMs: 5 }),
    ).rejects.toThrow('aborted');
  });

  it('caps real downloads at 200 MB', () => {
    expect(MAX_DOWNLOAD_BYTES).toBe(200 * 1024 * 1024);
  });
});
