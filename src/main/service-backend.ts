import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { app, dialog, shell } from 'electron';
import { clearCaptures } from './adb/capture';
import type { AdbService } from './adb/service';
import { registerReportIpc, registerSettingsIpc } from './ipc';
import { buildReportData } from './report/data';
import { exportPdf } from './report/export';
import type { SettingsStore } from './settings';
import type { PortSnapshot } from '../shared/types';
import { computeVerdict } from '../shared/verdict';
import type { TimelineStore } from './timeline/store';
import { canUninstall, uninstall, type UninstallContext } from './uninstall';

export interface ServiceBackendDeps {
  settings: SettingsStore;
  store: TimelineStore;
  adb: AdbService;
  currentSnapshot: () => PortSnapshot;
}

/**
 * Test hook: a fixed save path instead of the dialog. Ignored in a packaged
 * app, so a stray variable can never redirect a real export.
 */
function fakeSavePath(): string | null {
  const fake = process.env.PHONE_DOCTOR_FAKE_SAVE_PATH;
  return !app.isPackaged && fake !== undefined && fake !== '' ? fake : null;
}

async function pickSavePath(defaultName: string): Promise<string | null> {
  const fake = fakeSavePath();
  if (fake !== null) {
    return fake;
  }
  const result = await dialog.showSaveDialog({
    defaultPath: join(app.getPath('documents'), defaultName),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  return result.canceled ? null : (result.filePath ?? null);
}

const REMOVE_AFTER_EXIT =
  'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; rm -rf "$2"';

/** Runs outside the app, because Chromium writes to the folder until it exits. */
function removeAfterExit(path: string): void {
  spawn('/bin/sh', ['-c', REMOVE_AFTER_EXIT, 'sh', String(process.pid), path], {
    detached: true,
    stdio: 'ignore',
  }).unref();
}

function uninstallContext(): UninstallContext {
  return {
    packaged: app.isPackaged,
    execPath: process.execPath,
    userData: app.getPath('userData'),
    appName: app.getName(),
  };
}

/** Settings actions, history clearing and the service report. */
export function startServiceBackend(deps: ServiceBackendDeps): void {
  const capturesDir = join(app.getPath('userData'), 'captures');
  registerSettingsIpc({
    setDefaultAction: (action) => {
      deps.settings.update({ defaultAction: action });
    },
    clearHistory: () => deps.store.clear(),
    clearCaptures: () => clearCaptures(capturesDir),
    appVersion: () => app.getVersion(),
    canUninstall: () => canUninstall(uninstallContext()),
    uninstall: () =>
      uninstall(uninstallContext(), {
        trash: (path) => shell.trashItem(path),
        removeAfterExit,
        quit: () => app.quit(),
      }),
  });
  registerReportIpc({
    build: () => {
      const now = Date.now();
      const events = deps.store.recent(0);
      const snapshot = deps.currentSnapshot();
      return buildReportData({
        now,
        events,
        verdict: computeVerdict(events, snapshot, now),
        snapshot,
        adb: deps.adb.state(),
        knownIdentifiers: deps.adb.knownIdentifiers(),
        capturesDir,
      });
    },
    pickPath: pickSavePath,
    exportPdf,
  });
}
