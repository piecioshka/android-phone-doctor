import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HelperEvent, HelperSpawn } from './helper';
import { isImageName } from '../../shared/images';
import { Browser } from './browse';

let thumbDir: string;

beforeEach(() => {
  thumbDir = mkdtempSync(join(tmpdir(), 'phone-doctor-thumbs-'));
});

afterEach(() => {
  rmSync(thumbDir, { recursive: true, force: true });
});

interface Script {
  events: HelperEvent[];
  code: number | null;
  failure?: string;
  writeThumb?: boolean;
}

function scripted(script: Script) {
  const calls: string[][] = [];
  const spawn: HelperSpawn = (args, handlers) => {
    calls.push(args);
    queueMicrotask(() => {
      for (const event of script.events) {
        handlers.onEvent(event);
      }
      if (script.writeThumb === true && args[0] === 'thumb') {
        writeFileSync(args[2] ?? '', Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
      }
      handlers.onExit(script.code, script.failure);
    });
    return { kill: vi.fn() };
  };
  return { spawn, calls };
}

function browser(script: Script, copying = false) {
  const { spawn, calls } = scripted(script);
  const instance = new Browser({
    spawn,
    isCopying: () => copying,
    findBusy: () => Promise.resolve(['Image Capture']),
    thumbDir,
  });
  return { instance, calls };
}

const entryEvent = (id: number, name: string, folder = false): HelperEvent => ({
  event: 'entry',
  id,
  name,
  folder,
  size: 3,
  mtime: 1,
});

/** MTP's parent id for the top level; 0 would mean every object, recursively. */
const TOP_OF_STORAGE = 0xffffffff;

describe('isImageName', () => {
  it('knows image extensions case-insensitively', () => {
    expect(isImageName('IMG_1.JPG')).toBe(true);
    expect(isImageName('a.heic')).toBe(true);
    expect(isImageName('movie.mp4')).toBe(false);
    expect(isImageName('jpg')).toBe(false);
  });
});

describe('Browser', () => {
  it('lists storages', async () => {
    const { instance, calls } = browser({
      events: [
        {
          event: 'storage',
          id: 65537,
          description: 'Internal',
          capacity: 10,
          free: 4,
        },
      ],
      code: 0,
    });

    const result = await instance.listStorages();

    expect(calls).toEqual([['info']]);
    expect(result).toEqual({
      ok: true,
      value: [{ id: 65537, description: 'Internal', capacity: 10, free: 4 }],
    });
  });

  it('lists one level, folders first', async () => {
    const { instance, calls } = browser({
      events: [entryEvent(2, 'b.jpg'), entryEvent(3, 'DCIM', true)],
      code: 0,
    });

    const result = await instance.listChildren(65537, TOP_OF_STORAGE);

    expect(calls).toEqual([['children', '65537', '4294967295']]);
    expect(result).toMatchObject({
      ok: true,
      value: [{ name: 'DCIM', folder: true }, { name: 'b.jpg' }],
    });
  });

  it('maps exit 3 to needs-unlock and exit 2 to no-device', async () => {
    expect(
      await browser({ events: [], code: 3 }).instance.listStorages(),
    ).toEqual({ ok: false, reason: 'needs-unlock', detail: null });
    expect(
      await browser({ events: [], code: 2 }).instance.listStorages(),
    ).toEqual({ ok: false, reason: 'no-device', detail: null });
  });

  it('names the holding programs on exit 7', async () => {
    const result = await browser({
      events: [],
      code: 7,
    }).instance.listStorages();

    expect(result).toEqual({
      ok: false,
      reason: 'busy',
      detail: 'Image Capture',
    });
  });

  it('refuses to browse during a copy', async () => {
    const { instance, calls } = browser({ events: [], code: 0 }, true);

    const result = await instance.listStorages();

    expect(result).toEqual({ ok: false, reason: 'copying', detail: null });
    expect(calls).toEqual([]);
  });

  it('reports a helper that could not start', async () => {
    const result = await browser({
      events: [],
      code: null,
      failure: 'cannot start the helper: nope',
    }).instance.listStorages();

    expect(result).toEqual({
      ok: false,
      reason: 'error',
      detail: 'cannot start the helper: nope',
    });
  });

  it('serves thumbnails only for known image names, as a data URL', async () => {
    const { instance, calls } = browser({
      events: [
        entryEvent(5, 'a.jpg'),
        entryEvent(6, 'clip.mp4'),
        entryEvent(7, 'x.png'),
        { event: 'thumb', id: 5 },
      ],
      code: 0,
      writeThumb: true,
    });
    await instance.listChildren(1, 0);

    const video = await instance.thumb(6);
    const unknown = await instance.thumb(99);
    const image = await instance.thumb(5);

    expect(video.ok).toBe(false);
    expect(unknown.ok).toBe(false);
    expect(image).toEqual({
      ok: true,
      value: 'data:image/jpeg;base64,/9j/2Q==',
    });
    expect(calls.filter((call) => call[0] === 'thumb')).toHaveLength(1);
    expect(readdirSync(thumbDir)).toEqual([]);
  });
});

describe('Browser.dispose', () => {
  it('kills a helper that is still running', () => {
    const kill = vi.fn();
    const spawn: HelperSpawn = () => ({ kill });
    const instance = new Browser({
      spawn,
      isCopying: () => false,
      findBusy: () => Promise.resolve([]),
      thumbDir,
    });
    void instance.listStorages();
    return Promise.resolve().then(() => {
      instance.dispose();
      expect(kill).toHaveBeenCalledTimes(1);
    });
  });

  it('does not spawn a run that was queued behind a running one', async () => {
    const spawn = vi.fn<HelperSpawn>((_args, handlers) => ({
      kill: () => handlers.onExit(null),
    }));
    const instance = new Browser({
      spawn,
      isCopying: () => false,
      findBusy: () => Promise.resolve([]),
      thumbDir,
    });
    void instance.listStorages();
    const queued = instance.listChildren(1, 0);
    await Promise.resolve();
    expect(spawn).toHaveBeenCalledTimes(1);
    instance.dispose();
    const result = await queued;
    expect(result.ok).toBe(false);
    expect(spawn).toHaveBeenCalledTimes(1);
  });
});
