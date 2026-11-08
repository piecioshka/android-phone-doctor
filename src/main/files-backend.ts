import { join } from 'node:path';
import { app, BrowserWindow, dialog } from 'electron';
import { CHANNELS } from '../shared/api';
import { MOVE_ENABLED } from '../shared/features';
import type { CopyJobState, FilesContext } from '../shared/files';
import { stableUsbMs, type TimelineEvent } from '../shared/sessions';
import type { PortSnapshot } from '../shared/types';
import { registerFilesIpc } from './ipc';
import { Browser } from './mtp/browse';
import { deviceId } from './mtp/device-id';
import {
  createSpawn,
  findBusyProcesses,
  resolveHelperPath,
} from './mtp/helper';
import { moveAvailability } from './mtp/move-gate';
import { CopyQueue, DEFAULT_ROOTS, defaultDestination } from './mtp/queue';
import { RescueMode } from './rescue';
import type { SettingsStore } from './settings';

const UNKNOWN_DEVICE_ID = 'unknown-phone';

export interface FilesBackendDeps {
  settings: SettingsStore;
  currentSnapshot: () => PortSnapshot;
  history: () => TimelineEvent[];
  /** Called with every copy job update. */
  onJobChange?: (job: CopyJobState) => void;
}

export interface FilesBackend {
  /** Feed every port snapshot here, and once at startup. */
  handleSnapshot: (snapshot: PortSnapshot) => void;
  /** Exposed so quitting can stop their helper processes. */
  queue: Pick<CopyQueue, 'cancel'>;
  browser: Pick<Browser, 'dispose'>;
}

/** Test hook: pretend these programs hold the phone, instead of asking pgrep. */
function busyFinder(): () => Promise<string[]> {
  const fake = process.env.PHONE_DOCTOR_FAKE_BUSY;
  if (fake === undefined || fake === '') {
    return findBusyProcesses;
  }
  return () => Promise.resolve(fake.split(','));
}

function destinationFor(snapshot: PortSnapshot): string {
  const { state } = snapshot;
  const id = state.kind === 'usb' ? deviceId(state.device) : UNKNOWN_DEVICE_ID;
  return defaultDestination(app.getPath('home'), id);
}

function broadcastJob(job: CopyJobState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(CHANNELS.jobChanged, job);
  }
}

async function pickFolder(): Promise<string | null> {
  const result = await dialog.showOpenDialog({
    properties: ['openDirectory', 'createDirectory'],
  });
  return result.canceled ? null : (result.filePaths[0] ?? null);
}

export function startFilesBackend(deps: FilesBackendDeps): FilesBackend {
  const userData = app.getPath('userData');
  const spawn = createSpawn(
    resolveHelperPath({
      env: process.env,
      packaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      root: app.getAppPath(),
    }),
  );
  const findBusy = busyFinder();
  const queue = new CopyQueue({ spawn, appDataPath: userData, findBusy });
  queue.on('change', (job: CopyJobState) => {
    broadcastJob(job);
    deps.onJobChange?.(job);
  });
  const browser = new Browser({
    spawn,
    findBusy,
    isCopying: () => queue.isCopying(),
    thumbDir: join(userData, 'thumbs'),
  });
  const chosen = (): string | null => deps.settings.get().destination;
  const resolved = (): string =>
    chosen() ?? destinationFor(deps.currentSnapshot());
  const rescue = new RescueMode({
    start: (job) => queue.start(job),
    isCopying: () => queue.isCopying(),
    destination: () => {
      const snapshot = deps.currentSnapshot();
      return snapshot.state.kind === 'usb' ? resolved() : null;
    },
    roots: DEFAULT_ROOTS,
  });
  const context = (): FilesContext => ({
    destination: resolved(),
    move: moveAvailability({
      enabled: MOVE_ENABLED,
      stableUsbMs: stableUsbMs(deps.history(), Date.now()),
    }),
    defaultAction: deps.settings.get().defaultAction,
  });
  registerFilesIpc({
    browser,
    queue,
    rescue,
    context,
    chooseDestination: async () => {
      const folder = await pickFolder();
      if (folder !== null) {
        deps.settings.update({ destination: folder });
      }
      return folder;
    },
    defaultDestination: () => destinationFor(deps.currentSnapshot()),
    chosenDestination: chosen,
  });
  return {
    handleSnapshot: (snapshot) => {
      queue.handleSnapshot(snapshot);
      rescue.handleSnapshot(snapshot);
    },
    queue,
    browser,
  };
}
