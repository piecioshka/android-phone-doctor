import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import type { TimelineEvent } from '../shared/sessions';
import type { PortSnapshot } from '../shared/types';
import {
  exportReportFlow,
  importSystemLog,
  isHttpsUrl,
  nearestExisting,
  releasePhoneFromRequest,
  revealDestinationFromRequest,
  revealLocationFromRequest,
  setRescueFromRequest,
  showCaptureFromRequest,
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
    expect(
      isHttpsUrl('https://github.com/piecioshka/android-phone-doctor'),
    ).toBe(true);
    expect(isHttpsUrl('http://example.com')).toBe(false);
    expect(isHttpsUrl('file:///etc/passwd')).toBe(false);
    expect(isHttpsUrl('nope')).toBe(false);
    expect(isHttpsUrl(42)).toBe(false);
  });
});

const PHONE: PortSnapshot = {
  state: {
    kind: 'usb',
    port: 'Port-USB-C@1',
    device: {
      vendorId: 1,
      productId: 2,
      name: 'Phone',
      modeKey: 'mode.android',
      interfaces: [],
      adbEnabled: false,
      mtpAvailable: true,
    },
  },
  ports: [],
  observedAt: 1,
};
const NO_PHONE: PortSnapshot = {
  state: { kind: 'none' },
  ports: [],
  observedAt: 1,
};

describe('startCopyFromRequest', () => {
  function filesDeps(
    chosen: string | null = null,
    snapshot: PortSnapshot = PHONE,
  ) {
    const start = vi.fn();
    const handleSnapshot = vi.fn();
    const setEnabled = vi.fn();
    const files: FilesIpcDeps = {
      browser: {
        listStorages: vi.fn(),
        listChildren: vi.fn(),
        thumb: vi.fn(),
      },
      queue: { start, cancel: vi.fn(), state: vi.fn(), retryNow: vi.fn() },
      rescue: { setEnabled, isEnabled: () => true, handleSnapshot },
      context: vi.fn(),
      chooseDestination: vi.fn(),
      diskUsage: vi.fn(),
      phoneModel: vi.fn(),
      currentSnapshot: () => snapshot,
      defaultDestination: () =>
        snapshot.state.kind === 'usb'
          ? '/home/Pictures/Android Phone Doctor/x'
          : null,
      chosenDestination: () => chosen,
      exists: vi.fn(() => true),
      reveal: vi.fn(),
      releasePhone: vi.fn(() => Promise.resolve(false)),
    };
    return { files, start, handleSnapshot, setEnabled };
  }

  it('refuses to start without a phone on USB, even with a picked folder', () => {
    for (const chosen of [null, '/Volumes/Disk/photos']) {
      const { files, start } = filesDeps(chosen, NO_PHONE);

      const ok = startCopyFromRequest(files, { roots: ['DCIM'], mode: 'copy' });

      expect(ok).toBe(false);
      expect(start).not.toHaveBeenCalled();
    }
  });

  it('checks the phone already on USB as soon as rescue is enabled', () => {
    const { files, handleSnapshot, setEnabled } = filesDeps();

    expect(setRescueFromRequest(files, true)).toBe(true);

    expect(setEnabled).toHaveBeenCalledWith(true);
    expect(handleSnapshot).toHaveBeenCalledWith(PHONE);
  });

  it('does not look for a phone when rescue is switched off', () => {
    const { files, handleSnapshot, setEnabled } = filesDeps();

    setRescueFromRequest(files, false);

    expect(setEnabled).toHaveBeenCalledWith(false);
    expect(handleSnapshot).not.toHaveBeenCalled();
  });

  it('copies into the default destination when none was picked', () => {
    const { files, start } = filesDeps();

    const ok = startCopyFromRequest(files, {
      roots: ['DCIM', 'DCIM/Camera'],
      mode: 'copy',
    });

    expect(ok).toBe(true);
    expect(start).toHaveBeenCalledWith({
      destination: '/home/Pictures/Android Phone Doctor/x',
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

describe('releasePhoneFromRequest', () => {
  it('retries the waiting copy at once after a release', async () => {
    const retryNow = vi.fn();
    const ok = await releasePhoneFromRequest({
      releasePhone: () => Promise.resolve(true),
      queue: { start: vi.fn(), cancel: vi.fn(), state: vi.fn(), retryNow },
    });

    expect(ok).toBe(true);
    expect(retryNow).toHaveBeenCalledTimes(1);
  });

  it('leaves the copy alone when nothing was released', async () => {
    const retryNow = vi.fn();
    const ok = await releasePhoneFromRequest({
      releasePhone: () => Promise.resolve(false),
      queue: { start: vi.fn(), cancel: vi.fn(), state: vi.fn(), retryNow },
    });

    expect(ok).toBe(false);
    expect(retryNow).not.toHaveBeenCalled();
  });
});

describe('revealDestinationFromRequest', () => {
  function destinationDeps(chosen: string | null, fallback: string | null) {
    return {
      chosenDestination: () => chosen,
      defaultDestination: () => fallback,
      exists: (path: string) => path === '/Users/me/Pictures',
      reveal: vi.fn(),
    };
  }

  it('reveals the picked folder before the default one', () => {
    const known = destinationDeps('/Users/me/Pictures', '/Users/me/Pictures/x');

    expect(revealDestinationFromRequest(known)).toBe(true);
    expect(known.reveal).toHaveBeenCalledWith('/Users/me/Pictures');
  });

  it('reveals the closest existing parent of a folder not made yet', () => {
    const known = destinationDeps(
      null,
      '/Users/me/Pictures/Android Phone Doctor/x',
    );

    expect(revealDestinationFromRequest(known)).toBe(true);
    expect(known.reveal).toHaveBeenCalledWith('/Users/me/Pictures');
  });

  it('reveals nothing while the destination is unknown', () => {
    const known = destinationDeps(null, null);

    expect(revealDestinationFromRequest(known)).toBe(false);
    expect(known.reveal).not.toHaveBeenCalled();
  });
});

describe('nearestExisting', () => {
  it('stops at the root when nothing exists', () => {
    expect(nearestExisting('/a/b', () => false)).toBe('/');
  });
});

describe('showCaptureFromRequest', () => {
  const summary = {
    id: '2026-11-08-101500',
    files: 1,
    bytes: 1,
    findings: [],
    bootReason: [],
  };

  it('reveals a capture the app knows by id', () => {
    const reveal = vi.fn();

    const ok = showCaptureFromRequest(
      { captures: () => [summary], reveal },
      summary.id,
    );

    expect(ok).toBe(true);
    expect(reveal).toHaveBeenCalledWith(summary.id);
  });

  it('refuses anything else, paths included', () => {
    const reveal = vi.fn();
    const known = { captures: () => [summary], reveal };

    for (const id of ['/etc', '../..', '2026-11-08-101501', 42, null]) {
      expect(showCaptureFromRequest(known, id)).toBe(false);
    }
    expect(reveal).not.toHaveBeenCalled();
  });
});

describe('revealLocationFromRequest', () => {
  const location = {
    path: '/Users/me/Library/Application Support/Android Phone Doctor',
    display: '~/Library/Application Support/Android Phone Doctor',
  };

  it('reveals a location from the list of the app', () => {
    const reveal = vi.fn();

    const ok = revealLocationFromRequest(
      { locations: () => [location], reveal },
      location.path,
    );

    expect(ok).toBe(true);
    expect(reveal).toHaveBeenCalledWith(location.path);
  });

  it('refuses every other path', () => {
    const reveal = vi.fn();
    const known = { locations: () => [location], reveal };
    const foreign = [
      '/etc/passwd',
      '/Users/me',
      `${location.path}/..`,
      location.display,
      '',
      42,
      null,
      undefined,
    ];

    for (const path of foreign) {
      expect(revealLocationFromRequest(known, path)).toBe(false);
    }
    expect(reveal).not.toHaveBeenCalled();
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
        lastKnownAt: { props: null, battery: null, accounts: null },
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
    expect(pickPath).toHaveBeenCalledWith(
      'android-phone-doctor-report-2026-11-08.pdf',
    );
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
