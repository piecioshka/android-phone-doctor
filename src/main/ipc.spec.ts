import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import type { TimelineEvent } from '../shared/sessions';
import { importSystemLog, isHttpsUrl, type IpcDeps } from './ipc';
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
