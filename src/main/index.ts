import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, shell } from 'electron';
import { CHANNELS } from '../shared/api';
import type { PortSnapshot } from '../shared/types';
import { registerIpc } from './ipc';
import { PortMonitor } from './port/monitor';
import { isPortSnapshot } from './port/snapshot-guard';
import { eventsForChange } from './timeline/changes';
import { TimelineStore } from './timeline/store';
import { readSystemLog } from './timeline/system-log';

const TOPBAR_HEIGHT = 40;
const TRAFFIC_LIGHT_SIZE = 14;
const TRAFFIC_LIGHT_X = 14;

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 400,
    minHeight: 480,
    title: 'Phone Doctor',
    titleBarStyle: 'hidden',
    trafficLightPosition: {
      x: TRAFFIC_LIGHT_X,
      y: (TOPBAR_HEIGHT - TRAFFIC_LIGHT_SIZE) / 2,
    },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'));
  }
  return win;
}

function loadFakeSnapshot(path: string): PortSnapshot {
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isPortSnapshot(parsed)) {
    throw new Error('PHONE_DOCTOR_FAKE_SNAPSHOT is not a port snapshot');
  }
  return parsed;
}

function broadcast(snapshot: PortSnapshot): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(CHANNELS.snapshotChanged, snapshot);
  }
}

function startBackend(): void {
  const userData = process.env.PHONE_DOCTOR_USER_DATA;
  if (userData) {
    app.setPath('userData', userData);
  }
  const fakePath = process.env.PHONE_DOCTOR_FAKE_SNAPSHOT;
  const store = new TimelineStore({
    path: join(app.getPath('userData'), 'timeline.jsonl'),
  });
  let current: PortSnapshot = fakePath
    ? loadFakeSnapshot(fakePath)
    : { state: { kind: 'none' }, ports: [], observedAt: Date.now() };
  registerIpc({
    store,
    currentSnapshot: () => current,
    readLog: (minutes) =>
      fakePath ? Promise.resolve([]) : readSystemLog(minutes),
    openExternal: (url) => shell.openExternal(url),
  });
  if (fakePath) {
    return;
  }
  const monitor = new PortMonitor();
  let previous: PortSnapshot | null = null;
  monitor.on('change', (next: PortSnapshot) => {
    for (const event of eventsForChange(previous, next, next.observedAt)) {
      store.append(event);
    }
    previous = next;
    current = next;
    broadcast(next);
  });
  monitor.start();
  app.on('before-quit', () => monitor.stop());
}

void app.whenReady().then(() => {
  startBackend();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  app.quit();
});
