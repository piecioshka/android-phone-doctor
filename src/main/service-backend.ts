import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  shell,
  type MessageBoxOptions,
} from 'electron';
import type { AppLocation, UninstallTexts } from '../shared/api';
import { clearCaptures } from './adb/capture';
import {
  appLocations,
  trashFolderName,
  trashLayout,
  uninstallTargets,
  type LocationContext,
  type TrashMove,
} from './app-locations';
import type { AdbService } from './adb/service';
import { registerReportIpc, registerSettingsIpc } from './ipc';
import { buildReportData } from './report/data';
import { exportPdf } from './report/export';
import { canOpenAtLogin, isOpenAtLogin, setOpenAtLogin } from './login-item';
import type { SettingsStore } from './settings';
import type { PortSnapshot } from '../shared/types';
import { computeVerdict } from '../shared/verdict';
import type { TimelineStore } from './timeline/store';
import {
  appBundlePath,
  canUninstall,
  uninstall,
  type UninstallContext,
  type UninstallOps,
} from './uninstall';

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

/** Test hook: end-to-end runs must never open a Finder window. */
const HEADLESS = process.env.PHONE_DOCTOR_HEADLESS === '1';

function locationContext(): LocationContext {
  return {
    home: homedir(),
    // A development run uses Electron's own bundle, which is not the app's.
    bundle: app.isPackaged ? appBundlePath(process.execPath) : null,
    userData: app.getPath('userData'),
    isolated: Boolean(process.env.PHONE_DOCTOR_USER_DATA),
  };
}

/** Folders and files of the app that exist on this Mac, for the settings. */
function locations(): AppLocation[] {
  return appLocations(locationContext(), existsSync);
}

function revealLocation(path: string): void {
  if (!HEADLESS) {
    shell.showItemInFolder(path);
  }
}

async function confirmUninstall(texts: UninstallTexts): Promise<boolean> {
  const options: MessageBoxOptions = {
    type: 'warning',
    message: texts.message,
    detail: texts.detail,
    buttons: [texts.confirm, texts.cancel],
    defaultId: 1,
    cancelId: 1,
  };
  const parent = BrowserWindow.getFocusedWindow();
  const { response } = await (parent === null
    ? dialog.showMessageBox(options)
    : dialog.showMessageBox(parent, options));
  return response === 0;
}

/**
 * A target on another volume cannot be renamed into the dated folder and
 * goes to the Trash on its own.
 */
async function moveToTrashFolder(move: TrashMove): Promise<void> {
  try {
    await mkdir(dirname(move.destination), { recursive: true });
    await rename(move.source, move.destination);
  } catch {
    await shell.trashItem(move.source);
  }
}

/**
 * Gathers the locations in one dated folder and moves that folder to the
 * Trash, so the Trash shows a single item.
 */
function uninstallOps(): UninstallOps {
  let staging: string | null = null;
  let folder: string | null = null;
  return {
    confirm: confirmUninstall,
    moves: () => {
      staging = join(
        app.getPath('temp'),
        `phone-doctor-uninstall-${Date.now()}`,
      );
      folder = join(staging, trashFolderName(new Date()));
      const targets = uninstallTargets(locationContext()).filter(existsSync);
      return trashLayout(targets, homedir(), folder);
    },
    move: moveToTrashFolder,
    finish: async () => {
      if (staging === null || folder === null) {
        return;
      }
      try {
        if (existsSync(folder)) {
          await shell.trashItem(folder);
        }
        await rm(staging, { recursive: true, force: true });
      } catch {
        // The folder stays in the temporary directory, which macOS empties.
      }
    },
    removeAfterExit,
    quit: () => {
      // The login item would otherwise point at an app that is gone.
      setOpenAtLogin(false);
      app.quit();
    },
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
    locations,
    reveal: revealLocation,
    canUninstall: () => canUninstall(uninstallContext()),
    canOpenAtLogin,
    openAtLogin: isOpenAtLogin,
    setOpenAtLogin,
    uninstall: (request) =>
      uninstall(uninstallContext(), request, uninstallOps()),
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
