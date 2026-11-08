import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import type { TimelineEvent } from '../shared/sessions';
import {
  exportReportFlow,
  importSystemLog,
  isHttpsUrl,
  startCopyFromRequest,
  type FilesIpcDeps,
  type IpcDeps,
  type ReportIpcDeps,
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

  it('copies into the default destination when none was picked', () => {
    const { files, start } = filesDeps();

    const ok = startCopyFromRequest(files, {
      roots: ['DCIM', 'DCIM/Camera'],
      mode: 'copy',
    });

    expect(ok).toBe(true);
    expect(start).toHaveBeenCalledWith({
      destination: '/home/Pictures/Phone Doctor/x',
      roots: ['DCIM'],
    });
  });

  it('copies into the picked destination, ignoring any path in the request', () => {
    const { files, start } = filesDeps('/Volumes/Disk/photos');

    startCopyFromRequest(files, {
      roots: ['DCIM'],
      mode: 'copy',
      destination: '/etc',
    });

    expect(start).toHaveBeenCalledWith({
      destination: '/Volumes/Disk/photos',
      roots: ['DCIM'],
    });
  });

  it('refuses Move and malformed requests', () => {
    const { files, start } = filesDeps();

    expect(startCopyFromRequest(files, { roots: ['DCIM'], mode: 'move' })).toBe(
      false,
    );
    expect(startCopyFromRequest(files, null)).toBe(false);
    expect(startCopyFromRequest(files, { roots: ['../x'], mode: 'copy' })).toBe(
      false,
    );
    expect(start).not.toHaveBeenCalled();
  });
});

describe('exportReportFlow', () => {
  const request = { includeIdentifiers: false, lang: 'en' };

  function reportDeps(path: string | null) {
    const exportPdf = vi.fn(() => Promise.resolve());
    const pickPath = vi.fn(() => Promise.resolve(path));
    const rd: ReportIpcDeps = {
      build: () => ({
        generatedAt: 0,
        verdict: { key: 'no-phone', params: {}, certainty: 'observed' },
        eventCount: 0,
        sessions: [],
        phone: {
          stateKind: 'none',
          usbName: null,
          modeKey: null,
          adbEnabled: null,
          mtpAvailable: null,
          usbSerial: null,
          adb: null,
        },
        ports: [],
        battery: null,
        accounts: null,
        capture: null,
        identifiers: [],
      }),
      pickPath,
      exportPdf,
      now: () => new Date(2026, 10, 8, 12, 0),
    };
    return { rd, exportPdf, pickPath };
  }

  it('suggests the dated file name and returns only the file name', async () => {
    const { rd, exportPdf, pickPath } = reportDeps('/Users/jan/x/out.pdf');
    const result = await exportReportFlow(rd, request);
    expect(pickPath).toHaveBeenCalledWith('phone-doctor-report-2026-11-08.pdf');
    expect(exportPdf).toHaveBeenCalledOnce();
    expect(result).toEqual({ ok: true, fileName: 'out.pdf' });
  });

  it('writes nothing when the dialog is cancelled', async () => {
    const { rd, exportPdf } = reportDeps(null);
    expect(await exportReportFlow(rd, request)).toEqual({
      ok: false,
      reason: 'cancelled',
    });
    expect(exportPdf).not.toHaveBeenCalled();
  });

  it('refuses a malformed request', async () => {
    const { rd, pickPath } = reportDeps('/x.pdf');
    const bad = { includeIdentifiers: 'yes', lang: 'de' };
    expect(await exportReportFlow(rd, bad)).toEqual({
      ok: false,
      reason: 'error',
    });
    expect(pickPath).not.toHaveBeenCalled();
  });

  it('reports a failed write', async () => {
    const { rd } = reportDeps('/x.pdf');
    rd.exportPdf = () => Promise.reject(new Error('disk full'));
    expect(await exportReportFlow(rd, request)).toEqual({
      ok: false,
      reason: 'error',
    });
  });
});
