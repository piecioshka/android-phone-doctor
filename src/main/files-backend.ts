import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, dialog, shell } from 'electron';
import { CHANNELS } from '../shared/api';
import { MOVE_ENABLED } from '../shared/features';
import {
  isActiveStatus,
  type CopyJobState,
  type DiskUsage,
  type FilesContext,
} from '../shared/files';
import { stableUsbMs, type TimelineEvent } from '../shared/sessions';
import type { PortSnapshot } from '../shared/types';
import { readDiskUsage } from './disk-usage';
import { registerFilesIpc } from './ipc';
import { Browser } from './mtp/browse';
import { deviceId } from './mtp/device-id';
import { createSpawn, resolveHelperPath, type HelperSpawn } from './mtp/helper';
import {
  findPhoneHolders,
  releasePhone,
  restoreSystemService,
  SYSTEM_SERVICE,
} from './mtp/holders';
import { moveAvailability } from './mtp/move-gate';
import { CopyQueue, DEFAULT_ROOTS, defaultDestination } from './mtp/queue';
import { PhoneModels } from './phone-models';
import { RescueMode } from './rescue';
import type { SettingsStore } from './settings';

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
  /** Lets launchd start ptpcamerad again; safe to call at any time. */
  restoreService: () => void;
}

/** Test hook: pretend these programs hold the phone, instead of asking the system. */
function fakeHolders(): string[] | null {
  const fake = process.env.PHONE_DOCTOR_FAKE_BUSY;
  return fake === undefined || fake === '' ? null : fake.split(',');
}

function busyFinder(): () => Promise<string[]> {
  const fake = fakeHolders();
  return fake === null ? findPhoneHolders : () => Promise.resolve(fake);
}

/** With the test hook launchd is never touched. */
function restorer(): () => void {
  return fakeHolders() === null ? restoreSystemService : () => undefined;
}

/** With the test hook nothing is stopped: the fake only answers. */
function releaser(): () => Promise<boolean> {
  const fake = fakeHolders();
  return fake === null
    ? () => releasePhone()
    : () => Promise.resolve(fake.includes(SYSTEM_SERVICE));
}

/** Null without a phone: the folder is named after the phone on USB. */
function destinationFor(snapshot: PortSnapshot): string | null {
  const { state } = snapshot;
  return state.kind === 'usb'
    ? defaultDestination(app.getPath('home'), deviceId(state.device))
    : null;
}

function broadcastJob(job: CopyJobState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(CHANNELS.jobChanged, job);
  }
}

/** One walk of the destination at a time, however often the window asks. */
function sharedRead(
  destination: () => string | null,
): () => Promise<DiskUsage> {
  let pending: Promise<DiskUsage> | null = null;
  return () => {
    pending ??= readDiskUsage(destination()).finally(() => {
      pending = null;
    });
    return pending;
  };
}

/** Takes the model out of the helper's events; nobody else needs to see it. */
function learningSpawn(
  spawn: HelperSpawn,
  onModel: (model: string) => void,
): HelperSpawn {
  return (args, handlers) =>
    spawn(args, {
      ...handlers,
      onEvent: (event) => {
        if (event.event === 'device') {
          onModel(event.model);
        } else {
          handlers.onEvent(event);
        }
      },
    });
}

function broadcastModel(model: string | null): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(CHANNELS.phoneModelChanged, model);
  }
}

function helperSpawn(onModel: (model: string) => void): HelperSpawn {
  const path = resolveHelperPath({
    env: process.env,
    packaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    root: app.getAppPath(),
  });
  return learningSpawn(createSpawn(path), onModel);
}

/** The helper spawn that remembers each phone's model, and the model to show now. */
function modelAwareSpawn(
  userData: string,
  currentSnapshot: () => PortSnapshot,
): { spawn: HelperSpawn; phoneModel: () => string | null } {
  const models = new PhoneModels(join(userData, 'phone-models.json'));
  const phoneModel = (): string | null => models.get(currentSnapshot().state);
  const spawn = helperSpawn((model) => {
    if (models.learn(currentSnapshot().state, model)) {
      broadcastModel(phoneModel());
    }
  });
  return { spawn, phoneModel };
}

async function pickFolder(): Promise<string | null> {
  const result = await dialog.showOpenDialog({
    properties: ['openDirectory', 'createDirectory'],
  });
  return result.canceled ? null : (result.filePaths[0] ?? null);
}

export function startFilesBackend(deps: FilesBackendDeps): FilesBackend {
  const userData = app.getPath('userData');
  const { spawn, phoneModel } = modelAwareSpawn(userData, deps.currentSnapshot);
  const findBusy = busyFinder();
  const restoreService = restorer();
  // A crash or kill after a release left the service disabled: undo it.
  restoreService();
  const queue = new CopyQueue({ spawn, appDataPath: userData, findBusy });
  queue.on('change', (job: CopyJobState) => {
    if (!isActiveStatus(job.status)) {
      restoreService();
    }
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
  const resolved = (): string | null =>
    chosen() ?? destinationFor(deps.currentSnapshot());
  const rescue = new RescueMode({
    start: (job) => queue.start(job),
    isCopying: () => queue.isCopying(),
    destination: resolved,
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
    currentSnapshot: deps.currentSnapshot,
    defaultDestination: () => destinationFor(deps.currentSnapshot()),
    chosenDestination: chosen,
    exists: existsSync,
    reveal: (path) => shell.showItemInFolder(path),
    releasePhone: releaser(),
    phoneModel,
    diskUsage: sharedRead(() =>
      queue.isCopying() ? queue.state().destination : resolved(),
    ),
  });
  return {
    handleSnapshot: (snapshot) => {
      queue.handleSnapshot(snapshot);
      rescue.handleSnapshot(snapshot);
    },
    queue,
    browser,
    restoreService,
  };
}
