import { describe, expect, it, vi } from 'vitest';
import {
  appBundlePath,
  canUninstall,
  uninstall,
  type UninstallContext,
} from './uninstall';

const NAME = 'Android Phone Doctor';
const BUNDLE = `/Applications/${NAME}.app`;
const USER_DATA = `/Users/me/Library/Application Support/${NAME}`;

const installed: UninstallContext = {
  packaged: true,
  execPath: `${BUNDLE}/Contents/MacOS/${NAME}`,
  userData: USER_DATA,
  appName: NAME,
};

function fakeOps(trash = vi.fn(() => Promise.resolve())) {
  return { trash, removeAfterExit: vi.fn(), quit: vi.fn() };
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

describe('uninstall', () => {
  it('trashes the app, schedules the data removal and quits', async () => {
    const ops = fakeOps();
    await expect(uninstall(installed, ops)).resolves.toBe(true);
    expect(ops.trash).toHaveBeenCalledWith(BUNDLE);
    expect(ops.removeAfterExit).toHaveBeenCalledWith(USER_DATA);
    expect(ops.quit).toHaveBeenCalledOnce();
  });

  it('keeps data and keeps running when the app cannot be trashed', async () => {
    const ops = fakeOps(vi.fn(() => Promise.reject(new Error('denied'))));
    await expect(uninstall(installed, ops)).resolves.toBe(false);
    expect(ops.removeAfterExit).not.toHaveBeenCalled();
    expect(ops.quit).not.toHaveBeenCalled();
  });

  it('does nothing in a development run', async () => {
    const ops = fakeOps();
    await expect(
      uninstall({ ...installed, packaged: false }, ops),
    ).resolves.toBe(false);
    expect(ops.trash).not.toHaveBeenCalled();
  });
});
