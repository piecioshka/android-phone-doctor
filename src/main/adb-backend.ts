import { join } from 'node:path';
import { app, BrowserWindow, shell } from 'electron';
import { CHANNELS } from '../shared/api';
import type { AdbState } from '../shared/adb';
import { AdbClient } from './adb/client';
import { listCaptures } from './adb/capture';
import { defaultInstallOptions, ensureAdb, resolveAdb } from './adb/install';
import { AdbService } from './adb/service';
import { registerAdbIpc } from './ipc';

const DEFAULT_POLL_MS = 2000;
const DEFAULT_BATTERY_MS = 30_000;

function broadcast(state: AdbState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(CHANNELS.adbChanged, state);
  }
}

/** Test hook: shorter intervals through the environment. */
function interval(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function startAdbBackend(): AdbService {
  const userData = app.getPath('userData');
  const options = defaultInstallOptions(userData);
  const capturesDir = join(userData, 'captures');
  const service = new AdbService({
    resolveAdb: () => resolveAdb(options),
    makeClient: (path) => new AdbClient(path),
    install: () => ensureAdb(true, options),
    capturesDir,
  });
  service.on('change', broadcast);
  registerAdbIpc({
    state: () => service.state(),
    install: () => service.install(),
    captures: () => listCaptures(capturesDir),
    reveal: (id) => shell.showItemInFolder(join(capturesDir, id)),
  });
  service.start(
    interval('PHONE_DOCTOR_ADB_POLL_MS', DEFAULT_POLL_MS),
    interval('PHONE_DOCTOR_BATTERY_MS', DEFAULT_BATTERY_MS),
  );
  app.on('before-quit', () => service.stop());
  return service;
}
