import { describe, expect, it, vi } from 'vitest';
import type { TrashMove } from './app-locations';
import {
  appBundlePath,
  canUninstall,
  uninstall,
  uninstallTextsFrom,
  type UninstallContext,
  type UninstallOps,
} from './uninstall';

const NAME = 'Android Phone Doctor';
const BUNDLE = `/Applications/${NAME}.app`;
const USER_DATA = `/Users/me/Library/Application Support/${NAME}`;
const FOLDER = `/staging/${NAME} 2026-11-12`;

const installed: UninstallContext = {
  packaged: true,
  execPath: `${BUNDLE}/Contents/MacOS/${NAME}`,
  userData: USER_DATA,
  appName: NAME,
};

const TEXTS = {
  message: 'Uninstall?',
  detail: 'Everything goes to the Trash.',
  confirm: 'Uninstall',
  cancel: 'Cancel',
};

const BUNDLE_MOVE: TrashMove = {
  source: BUNDLE,
  destination: `${FOLDER}/Applications/${NAME}.app`,
};
const DATA_MOVE: TrashMove = {
  source: USER_DATA,
  destination: `${FOLDER}/Library/Application Support/${NAME}`,
};
const CACHE_MOVE: TrashMove = {
  source: '/Users/me/Library/Caches/com.piecioshka.phone-doctor',
  destination: `${FOLDER}/Library/Caches/com.piecioshka.phone-doctor`,
};

function fakeOps(overrides: Partial<UninstallOps> = {}): UninstallOps {
  return {
    confirm: vi.fn(() => Promise.resolve(true)),
    moves: vi.fn(() => [BUNDLE_MOVE, DATA_MOVE, CACHE_MOVE]),
    move: vi.fn(() => Promise.resolve()),
    finish: vi.fn(() => Promise.resolve()),
    removeAfterExit: vi.fn(),
    quit: vi.fn(),
    ...overrides,
  };
}

describe('appBundlePath', () => {
  it('finds the bundle from the executable', () => {
    expect(appBundlePath(installed.execPath)).toBe(BUNDLE);
  });

  it('is null outside a bundle', () => {
    expect(appBundlePath('/usr/local/bin/node')).toBeNull();
  });
});

describe('canUninstall', () => {
  it('allows an installed app', () => {
    expect(canUninstall(installed)).toBe(true);
  });

  it('refuses a development run', () => {
    expect(canUninstall({ ...installed, packaged: false })).toBe(false);
  });

  it('refuses a data folder that is not named after the app', () => {
    expect(canUninstall({ ...installed, userData: '/Users/me' })).toBe(false);
  });
});

describe('uninstallTextsFrom', () => {
  it('keeps only the four dialog texts', () => {
    expect(uninstallTextsFrom({ ...TEXTS, extra: 'ignored' })).toEqual(TEXTS);
  });

  it('refuses missing, empty, oversized and non-text values', () => {
    const bad = [
      null,
      'Uninstall?',
      {},
      { ...TEXTS, message: '' },
      { ...TEXTS, detail: 42 },
      { ...TEXTS, confirm: 'x'.repeat(1000) },
      { message: TEXTS.message, detail: TEXTS.detail, confirm: TEXTS.confirm },
    ];
    for (const request of bad) {
      expect(uninstallTextsFrom(request)).toBeNull();
    }
  });
});

describe('uninstall', () => {
  it('asks with the given texts before anything moves', async () => {
    const ops = fakeOps({ confirm: vi.fn(() => Promise.resolve(false)) });

    await expect(uninstall(installed, TEXTS, ops)).resolves.toBe('cancelled');

    expect(ops.confirm).toHaveBeenCalledWith(TEXTS);
    expect(ops.moves).not.toHaveBeenCalled();
    expect(ops.move).not.toHaveBeenCalled();
    expect(ops.quit).not.toHaveBeenCalled();
  });

  it('moves the app first, then the rest, trashes the folder and quits', async () => {
    const ops = fakeOps();

    await expect(uninstall(installed, TEXTS, ops)).resolves.toBe('done');

    expect(vi.mocked(ops.move).mock.calls).toEqual([
      [BUNDLE_MOVE],
      [DATA_MOVE],
      [CACHE_MOVE],
    ]);
    expect(ops.finish).toHaveBeenCalledOnce();
    expect(ops.removeAfterExit).toHaveBeenCalledWith(USER_DATA);
    expect(ops.quit).toHaveBeenCalledOnce();
  });

  it('touches nothing else and keeps running when the app cannot be moved', async () => {
    const ops = fakeOps({
      move: vi.fn(() => Promise.reject(new Error('denied'))),
    });

    await expect(uninstall(installed, TEXTS, ops)).resolves.toBe('failed');

    expect(ops.move).toHaveBeenCalledOnce();
    expect(ops.finish).not.toHaveBeenCalled();
    expect(ops.removeAfterExit).not.toHaveBeenCalled();
    expect(ops.quit).not.toHaveBeenCalled();
  });

  it('carries on when a location other than the app stays behind', async () => {
    const move = vi.fn((target: TrashMove) =>
      target === DATA_MOVE
        ? Promise.reject(new Error('busy'))
        : Promise.resolve(),
    );
    const ops = fakeOps({ move });

    await expect(uninstall(installed, TEXTS, ops)).resolves.toBe('done');

    expect(move).toHaveBeenCalledWith(CACHE_MOVE);
    expect(ops.finish).toHaveBeenCalledOnce();
    expect(ops.quit).toHaveBeenCalledOnce();
  });

  it('fails when there is nothing to move', async () => {
    const ops = fakeOps({ moves: vi.fn(() => []) });

    await expect(uninstall(installed, TEXTS, ops)).resolves.toBe('failed');

    expect(ops.quit).not.toHaveBeenCalled();
  });

  it('does nothing in a development run, without even asking', async () => {
    const ops = fakeOps();

    await expect(
      uninstall({ ...installed, packaged: false }, TEXTS, ops),
    ).resolves.toBe('refused');

    expect(ops.confirm).not.toHaveBeenCalled();
    expect(ops.move).not.toHaveBeenCalled();
  });

  it('refuses a request without dialog texts', async () => {
    const ops = fakeOps();

    await expect(uninstall(installed, undefined, ops)).resolves.toBe('refused');

    expect(ops.confirm).not.toHaveBeenCalled();
  });
});
