import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createSpawn, parseHelperEvent, resolveHelperPath } from './helper';

describe('createSpawn', () => {
  it('reports a missing binary once, as a failure', async () => {
    const onExit = vi.fn();
    const spawn = createSpawn(join('/nonexistent', 'phone-doctor-mtp'));

    spawn(['info'], { onEvent: vi.fn(), onExit });
    await vi.waitFor(() => expect(onExit).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledWith(
      null,
      expect.stringContaining('cannot start the helper'),
    );
  });

  it('reports a normal exit code once', async () => {
    const onExit = vi.fn();
    const spawn = createSpawn('/usr/bin/false');

    spawn([], { onEvent: vi.fn(), onExit });
    await vi.waitFor(() => expect(onExit).toHaveBeenCalled());

    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledWith(1, undefined);
  });
});

describe('resolveHelperPath', () => {
  const base = { packaged: false, resourcesPath: '/res', root: '/app' };

  it('prefers the environment override', () => {
    const env = { PHONE_DOCTOR_HELPER: '/x/helper' };
    expect(resolveHelperPath({ ...base, env, packaged: true })).toBe(
      '/x/helper',
    );
  });

  it('uses resources when packaged and release-native in development', () => {
    expect(resolveHelperPath({ ...base, env: {}, packaged: true })).toBe(
      '/res/native/phone-doctor-mtp',
    );
    expect(resolveHelperPath({ ...base, env: {} })).toBe(
      '/app/release-native/phone-doctor-mtp',
    );
  });
});

describe('parseHelperEvent browsing events', () => {
  it('parses storage, entry and thumb events', () => {
    expect(
      parseHelperEvent(
        '{"event":"storage","id":65537,"description":"Internal","capacity":10,"free":4}',
      ),
    ).toEqual({
      event: 'storage',
      id: 65537,
      description: 'Internal',
      capacity: 10,
      free: 4,
    });
    expect(
      parseHelperEvent(
        '{"event":"entry","id":7,"name":"DCIM","folder":true,"size":0,"mtime":5}',
      ),
    ).toEqual({
      event: 'entry',
      id: 7,
      name: 'DCIM',
      folder: true,
      size: 0,
      mtime: 5,
    });
    expect(parseHelperEvent('{"event":"thumb","id":7}')).toEqual({
      event: 'thumb',
      id: 7,
    });
  });
});
