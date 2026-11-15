import { readFileSync, watchFile } from 'node:fs';
import { join } from 'node:path';
import {
  app,
  BrowserWindow,
  nativeTheme,
  powerSaveBlocker,
  shell,
} from 'electron';
import { CHANNELS } from '../shared/api';
import type { CopyJobState } from '../shared/files';
import type { PortSnapshot } from '../shared/types';
import { startAdbBackend } from './adb-backend';
import type { AdbService } from './adb/service';
import { startFilesBackend, type FilesBackend } from './files-backend';
import { registerIpc } from './ipc';
import {
  decideOnWindowClose,
  shouldBlockSleep,
  stopOnQuit,
  trayStatus,
} from './lifecycle';
import { PortMonitor } from './port/monitor';
import { isPortSnapshot } from './port/snapshot-guard';
import { startServiceBackend } from './service-backend';
import { SettingsStore } from './settings';
import { createTray, type TrayHandle } from './tray';
import { baselineEvents, eventsForChange } from './timeline/changes';
import { endObservation } from './timeline/observation';
import { TimelineStore } from './timeline/store';
import { readSystemLog } from './timeline/system-log';

let quitting = false;
let mainWindow: BrowserWindow | null = null;

const TOPBAR_HEIGHT = 40;
const TRAFFIC_LIGHT_SIZE = 14;
const TRAFFIC_LIGHT_X = 14;
const WINDOW_BACKGROUND = '#15171b';
/** Test hook: end-to-end runs must never open a window on the developer's screen. */
const HEADLESS = process.env.PHONE_DOCTOR_HEADLESS === '1';

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    show: !HEADLESS,
    width: 1100,
    height: 760,
    minWidth: 400,
    minHeight: 480,
    title: 'Android Phone Doctor',
    backgroundColor: WINDOW_BACKGROUND,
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
      backgroundThrottling: !HEADLESS,
    },
  });
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'));
  }
  win.on('close', (event) => {
    if (decideOnWindowClose(quitting) === 'hide') {
      event.preventDefault();
      win.hide();
    }
  });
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

const FAKE_POLL_MS = 50;

/** Test hook: rewriting the fake snapshot file simulates the phone changing. */
function watchFakeSnapshot(
  path: string,
  onChange: (snapshot: PortSnapshot) => void,
): void {
  watchFile(path, { interval: FAKE_POLL_MS }, () => {
    try {
      onChange(loadFakeSnapshot(path));
    } catch {
      // A half-written file is picked up on the next change.
    }
  });
}

function startMonitor(
  store: TimelineStore,
  onChange: (snapshot: PortSnapshot) => void,
): void {
  const monitor = new PortMonitor();
  let previous: PortSnapshot | null = null;
  monitor.on('change', (next: PortSnapshot) => {
    const events =
      previous === null
        ? baselineEvents(next, next.observedAt)
        : eventsForChange(previous, next, next.observedAt);
    for (const event of events) {
      store.append(event);
    }
    previous = next;
    onChange(next);
  });
  monitor.start();
  app.on('before-quit', () => {
    monitor.stop();
    endObservation(store, Date.now());
  });
}

interface Services {
  files: FilesBackend;
  adb: AdbService;
}

function usbSerialOf(snapshot: PortSnapshot): string | null {
  const { state } = snapshot;
  return state.kind === 'usb' ? (state.device.serial ?? null) : null;
}

function startServices(
  store: TimelineStore,
  currentSnapshot: () => PortSnapshot,
  onJobChange: (job: CopyJobState) => void,
): Services {
  const settings = new SettingsStore({
    path: join(app.getPath('userData'), 'settings.json'),
  });
  const files = startFilesBackend({
    settings,
    currentSnapshot,
    history: () => store.recent(0),
    onJobChange,
  });
  files.handleSnapshot(currentSnapshot());
  const adb = startAdbBackend();
  adb.setUsbSerial(usbSerialOf(currentSnapshot()));
  startServiceBackend({ settings, store, adb, currentSnapshot });
  return { files, adb };
}

function showWindow(): void {
  if (mainWindow === null || mainWindow.isDestroyed()) {
    mainWindow = createWindow();
  }
  mainWindow.show();
  mainWindow.focus();
}

interface Lifecycle {
  onJob: (job: CopyJobState) => void;
  onSnapshot: (snapshot: PortSnapshot) => void;
  release: () => void;
}

function makeTray(): TrayHandle {
  if (HEADLESS) {
    return { setStatus: () => undefined };
  }
  return createTray({
    onOpen: showWindow,
    onQuit: () => {
      quitting = true;
      app.quit();
    },
  });
}

/** Keeps the Mac awake only while a copy runs, and mirrors state in the tray. */
function createLifecycle(): Lifecycle {
  const tray = makeTray();
  let job: CopyJobState | null = null;
  let kind: PortSnapshot['state']['kind'] = 'none';
  let blockerId: number | null = null;
  const refresh = (): void => {
    tray.setStatus(trayStatus(kind, job));
    const block = shouldBlockSleep(job);
    if (block && blockerId === null) {
      blockerId = powerSaveBlocker.start('prevent-app-suspension');
    } else if (!block && blockerId !== null) {
      powerSaveBlocker.stop(blockerId);
      blockerId = null;
    }
  };
  return {
    onJob: (next) => {
      job = next;
      refresh();
    },
    onSnapshot: (snapshot) => {
      kind = snapshot.state.kind;
      refresh();
    },
    release: () => {
      if (blockerId !== null) {
        powerSaveBlocker.stop(blockerId);
        blockerId = null;
      }
    },
  };
}

function applyUserDataOverride(): void {
  const userData = process.env.PHONE_DOCTOR_USER_DATA;
  if (userData) {
    app.setPath('userData', userData);
  }
}

function startBackend(): void {
  applyUserDataOverride();
  const fakePath = process.env.PHONE_DOCTOR_FAKE_SNAPSHOT;
  const store = new TimelineStore({
    path: join(app.getPath('userData'), 'timeline.jsonl'),
  });
  endObservation(store);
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
  const lifecycle = createLifecycle();
  lifecycle.onSnapshot(current);
  const { files, adb } = startServices(store, () => current, lifecycle.onJob);
  app.on('before-quit', () =>
    stopOnQuit({
      queue: files.queue,
      browser: files.browser,
      blocker: { release: lifecycle.release },
      service: { restore: files.restoreService },
    }),
  );
  const applySnapshot = (next: PortSnapshot): void => {
    current = next;
    lifecycle.onSnapshot(next);
    files.handleSnapshot(next);
    adb.setUsbSerial(usbSerialOf(next));
    broadcast(next);
  };
  if (fakePath) {
    watchFakeSnapshot(fakePath, applySnapshot);
  } else {
    startMonitor(store, applySnapshot);
  }
}

void app.whenReady().then(() => {
  nativeTheme.themeSource = 'system';
  if (HEADLESS) {
    app.dock?.hide();
  }
  startBackend();
  mainWindow = createWindow();
  app.on('activate', showWindow);
});

// The window hides on close; the app lives on in the menu bar until any
// explicit quit (tray, app menu, Cmd+Q, logout) sets `quitting`.
app.on('before-quit', () => {
  quitting = true;
});

app.on('window-all-closed', () => {
  // Stay in the menu bar; an explicit quit ends the app.
});
