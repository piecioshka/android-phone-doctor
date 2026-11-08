import { ipcMain } from 'electron';
import type { AdbState, CaptureSummary } from '../shared/adb';
import { CHANNELS } from '../shared/api';
import type { FilesContext } from '../shared/files';
import { sanitizeRoots } from '../shared/roots';
import type { TimelineEvent } from '../shared/sessions';
import type { PortSnapshot } from '../shared/types';
import { computeVerdict } from '../shared/verdict';
import type { Browser } from './mtp/browse';
import type { CopyQueue } from './mtp/queue';
import type { RescueMode } from './rescue';
import { newLogEvents } from './timeline/merge';
import type { TimelineStore } from './timeline/store';

const LOG_IMPORT_MINUTES = 24 * 60;
const HISTORY_START_MS = 0;

export interface IpcDeps {
  store: TimelineStore;
  currentSnapshot: () => PortSnapshot;
  readLog: (sinceMinutes: number) => Promise<TimelineEvent[]>;
  openExternal: (url: string) => Promise<void>;
  now?: () => number;
}

export function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Reads the system log and stores only events the timeline lacks. */
export async function importSystemLog(deps: IpcDeps): Promise<number> {
  const logged = await deps.readLog(LOG_IMPORT_MINUTES);
  const existing = deps.store.recent(HISTORY_START_MS);
  const fresh = newLogEvents(existing, logged);
  for (const event of fresh) {
    deps.store.append(event);
  }
  return fresh.length;
}

export function registerIpc(deps: IpcDeps): void {
  const now = deps.now ?? Date.now;
  ipcMain.handle(CHANNELS.snapshot, () => deps.currentSnapshot());
  ipcMain.handle(CHANNELS.timeline, (_event, sinceMs: unknown) =>
    deps.store.recent(typeof sinceMs === 'number' ? sinceMs : HISTORY_START_MS),
  );
  ipcMain.handle(CHANNELS.verdict, () =>
    computeVerdict(
      deps.store.recent(HISTORY_START_MS),
      deps.currentSnapshot(),
      now(),
    ),
  );
  ipcMain.handle(CHANNELS.importSystemLog, () => importSystemLog(deps));
  ipcMain.handle(CHANNELS.openExternal, async (_event, url: unknown) => {
    if (isHttpsUrl(url)) {
      await deps.openExternal(url);
    }
  });
}

export interface FilesIpcDeps {
  browser: Pick<Browser, 'listStorages' | 'listChildren' | 'thumb'>;
  queue: Pick<CopyQueue, 'start' | 'cancel' | 'state'>;
  rescue: Pick<RescueMode, 'setEnabled' | 'isEnabled'>;
  context: () => FilesContext;
  /** Native folder picker; null when cancelled. */
  chooseDestination: () => Promise<string | null>;
  defaultDestination: () => string;
  /** The folder the user picked last, the only custom destination allowed. */
  chosenDestination: () => string | null;
}

function field(request: unknown, key: string): unknown {
  if (typeof request !== 'object' || request === null) {
    return undefined;
  }
  return Object.fromEntries(Object.entries(request))[key];
}

/** The picked folder if any, otherwise the default. Main is the only owner. */
export function resolveDestination(
  deps: Pick<FilesIpcDeps, 'chosenDestination' | 'defaultDestination'>,
): string {
  return deps.chosenDestination() ?? deps.defaultDestination();
}

/** Validates a renderer request and starts a copy. Move is never started. */
export function startCopyFromRequest(
  deps: FilesIpcDeps,
  request: unknown,
): boolean {
  const roots = sanitizeRoots(field(request, 'roots'));
  if (roots === null) {
    return false;
  }
  if (field(request, 'mode') !== 'copy') {
    return false;
  }
  deps.queue.start({ destination: resolveDestination(deps), roots });
  return true;
}

function wholeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
}

const BAD_ARGUMENT = {
  ok: false,
  reason: 'error',
  detail: 'invalid argument',
} as const;

export function registerFilesIpc(deps: FilesIpcDeps): void {
  ipcMain.handle(CHANNELS.filesContext, () => deps.context());
  ipcMain.handle(CHANNELS.storage, () => deps.browser.listStorages());
  ipcMain.handle(
    CHANNELS.children,
    (_event, storage: unknown, parent: unknown) => {
      const s = wholeNumber(storage);
      const p = wholeNumber(parent);
      return s === null || p === null
        ? BAD_ARGUMENT
        : deps.browser.listChildren(s, p);
    },
  );
  ipcMain.handle(CHANNELS.thumb, (_event, id: unknown) => {
    const n = wholeNumber(id);
    return n === null ? BAD_ARGUMENT : deps.browser.thumb(n);
  });
  ipcMain.handle(CHANNELS.chooseDestination, () => deps.chooseDestination());
  ipcMain.handle(CHANNELS.startCopy, (_event, request: unknown) =>
    startCopyFromRequest(deps, request),
  );
  ipcMain.handle(CHANNELS.cancelCopy, () => deps.queue.cancel());
  ipcMain.handle(CHANNELS.getJob, () => deps.queue.state());
  ipcMain.handle(CHANNELS.setRescue, (_event, enabled: unknown) => {
    deps.rescue.setEnabled(enabled === true);
    return deps.rescue.isEnabled();
  });
  ipcMain.handle(CHANNELS.getRescue, () => deps.rescue.isEnabled());
}

export interface AdbIpcDeps {
  state: () => AdbState;
  /** Runs the adb download. Only the explicit install request reaches it. */
  install: () => Promise<boolean>;
  captures: () => CaptureSummary[];
}

export function registerAdbIpc(deps: AdbIpcDeps): void {
  ipcMain.handle(CHANNELS.adbState, () => deps.state());
  ipcMain.handle(CHANNELS.adbInstall, () => deps.install());
  ipcMain.handle(CHANNELS.captures, () => deps.captures());
}
