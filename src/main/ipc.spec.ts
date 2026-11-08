import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import type { TimelineEvent } from '../shared/sessions';
import {
  importSystemLog,
  isHttpsUrl,
  startCopyFromRequest,
  type FilesIpcDeps,
  type IpcDeps,
} from './ipc';
import { TimelineStore } from './timeline/store';

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }));

function logEvent(at: number): TimelineEvent {
  return {
    at,
    kind: 'plug-in',
    port: 'Port-USB-C@1',
    detail: 'CC',
    source: 'system-log',
  };
}

function deps(logged: TimelineEvent[]): IpcDeps {
  const dir = mkdtempSync(join(tmpdir(), 'phone-doctor-ipc-'));
  return {
    store: new TimelineStore({ path: join(dir, 'timeline.jsonl') }),
    currentSnapshot: () => ({
      state: { kind: 'none' },
      ports: [],
      observedAt: 0,
    }),
    readLog: () => Promise.resolve(logged),
    openExternal: () => Promise.resolve(),
  };
}

describe('importSystemLog', () => {
  it('adds events once, even when imported again', async () => {
    const at = Date.now() - 60_000;
    const ipc = deps([logEvent(at)]);
    expect(await importSystemLog(ipc)).toBe(1);
    expect(await importSystemLog(ipc)).toBe(0);
    expect(ipc.store.recent(0)).toHaveLength(1);
  });
});

describe('isHttpsUrl', () => {
  it('accepts only https URLs', () => {
    expect(isHttpsUrl('https://github.com/piecioshka/help-android')).toBe(true);
    expect(isHttpsUrl('http://example.com')).toBe(false);
    expect(isHttpsUrl('file:///etc/passwd')).toBe(false);
    expect(isHttpsUrl('nope')).toBe(false);
    expect(isHttpsUrl(42)).toBe(false);
  });
});

describe('startCopyFromRequest', () => {
  function filesDeps(chosen: string | null = null) {
    const start = vi.fn();
    const files: FilesIpcDeps = {
      browser: {
        listStorages: vi.fn(),
        listChildren: vi.fn(),
        thumb: vi.fn(),
      },
      queue: { start, cancel: vi.fn(), state: vi.fn() },
      rescue: { setEnabled: vi.fn(), isEnabled: vi.fn() },
      context: vi.fn(),
      chooseDestination: vi.fn(),
      defaultDestination: () => '/home/Pictures/Phone Doctor/x',
      chosenDestination: () => chosen,
    };
    return { files, start };
  }

  it('copies into the default destination', () => {
    const { files, start } = filesDeps();

    const ok = startCopyFromRequest(files, {
      roots: ['DCIM', 'DCIM/Camera'],
      mode: 'copy',
      destination: null,
    });

    expect(ok).toBe(true);
    expect(start).toHaveBeenCalledWith({
      destination: '/home/Pictures/Phone Doctor/x',
      roots: ['DCIM'],
    });
  });

  it('accepts only the destination the user picked', () => {
    const picked = filesDeps('/Volumes/Disk/photos');
    const other = filesDeps('/Volumes/Disk/photos');
    const request = { roots: ['DCIM'], mode: 'copy' };

    expect(
      startCopyFromRequest(picked.files, {
        ...request,
        destination: '/Volumes/Disk/photos',
      }),
    ).toBe(true);
    expect(
      startCopyFromRequest(other.files, { ...request, destination: '/etc' }),
    ).toBe(false);
    expect(other.start).not.toHaveBeenCalled();
  });

  it('refuses Move and malformed requests', () => {
    const { files, start } = filesDeps();

    expect(
      startCopyFromRequest(files, {
        roots: ['DCIM'],
        mode: 'move',
        destination: null,
      }),
    ).toBe(false);
    expect(startCopyFromRequest(files, null)).toBe(false);
    expect(
      startCopyFromRequest(files, {
        roots: ['../x'],
        mode: 'copy',
        destination: null,
      }),
    ).toBe(false);
    expect(start).not.toHaveBeenCalled();
  });
});
