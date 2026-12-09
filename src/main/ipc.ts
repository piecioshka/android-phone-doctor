import { dirname } from 'node:path';
import { ipcMain } from 'electron';
import type { AdbState, CaptureSummary } from '../shared/adb';
import {
  CHANNELS,
  type AppLocation,
  type UninstallResult,
} from '../shared/api';
import type { DiskUsage, FilesContext } from '../shared/files';
import type {
  ExportReportResult,
  ReportData,
  ReportLang,
  ReportOptions,
} from '../shared/report';
import { sanitizeRoots } from '../shared/roots';
import type { TimelineEvent } from '../shared/sessions';
import type { PortSnapshot } from '../shared/types';
import { computeVerdict } from '../shared/verdict';
import type { Browser } from './mtp/browse';
import { renderReportHtml, reportFileName } from './report/render';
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
  queue: Pick<CopyQueue, 'start' | 'cancel' | 'state' | 'retryNow'>;
  rescue: Pick<RescueMode, 'setEnabled' | 'isEnabled' | 'handleSnapshot'>;
  context: () => FilesContext;
  /** Native folder picker; null when cancelled. */
  chooseDestination: () => Promise<string | null>;
  currentSnapshot: () => PortSnapshot;
  /** Null without a phone on USB: a folder is named after the phone. */
  defaultDestination: () => string | null;
  /** The folder the user picked last, the only custom destination allowed. */
  chosenDestination: () => string | null;
  exists: (path: string) => boolean;
  reveal: (path: string) => void;
  /** Stops ptpcamerad only while it holds the phone; true when it did. */
  releasePhone: () => Promise<boolean>;
  /** Size of the copied files and free space, for the destination in use. */
  diskUsage: () => Promise<DiskUsage>;
  /** The remembered model of the phone on the port, if it ever gave one. */
  phoneModel: () => string | null;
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
): string | null {
  return deps.chosenDestination() ?? deps.defaultDestination();
}

/** The folder itself, or its closest parent while no copy has made it yet. */
export function nearestExisting(
  path: string,
  exists: (candidate: string) => boolean,
): string {
  let current = path;
  while (!exists(current) && dirname(current) !== current) {
    current = dirname(current);
  }
  return current;
}

/** Reveals the destination main resolves itself; the renderer sends no path. */
export function revealDestinationFromRequest(
  deps: Pick<
    FilesIpcDeps,
    'chosenDestination' | 'defaultDestination' | 'exists' | 'reveal'
  >,
): boolean {
  const destination = resolveDestination(deps);
  if (destination === null) {
    return false;
  }
  deps.reveal(nearestExisting(destination, deps.exists));
  return true;
}

/** Applies the switch and looks at once for a phone that is already there. */
export function setRescueFromRequest(
  deps: Pick<FilesIpcDeps, 'rescue' | 'currentSnapshot'>,
  enabled: unknown,
): boolean {
  deps.rescue.setEnabled(enabled === true);
  if (enabled === true) {
    deps.rescue.handleSnapshot(deps.currentSnapshot());
  }
  return deps.rescue.isEnabled();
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
  const destination = resolveDestination(deps);
  if (deps.currentSnapshot().state.kind !== 'usb' || destination === null) {
    return false;
  }
  deps.queue.start({ destination, roots });
  return true;
}

/** A waiting copy tries again at once instead of after its retry delay. */
export async function releasePhoneFromRequest(
  deps: Pick<FilesIpcDeps, 'releasePhone' | 'queue'>,
): Promise<boolean> {
  const released = await deps.releasePhone();
  if (released) {
    deps.queue.retryNow();
  }
  return released;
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
  ipcMain.handle(CHANNELS.revealDestination, () =>
    revealDestinationFromRequest(deps),
  );
  ipcMain.handle(CHANNELS.startCopy, (_event, request: unknown) =>
    startCopyFromRequest(deps, request),
  );
  ipcMain.handle(CHANNELS.cancelCopy, () => deps.queue.cancel());
  ipcMain.handle(CHANNELS.releasePhone, () => releasePhoneFromRequest(deps));
  ipcMain.handle(CHANNELS.getJob, () => deps.queue.state());
  ipcMain.handle(CHANNELS.setRescue, (_event, enabled: unknown) =>
    setRescueFromRequest(deps, enabled),
  );
  ipcMain.handle(CHANNELS.getRescue, () => deps.rescue.isEnabled());
  ipcMain.handle(CHANNELS.diskUsage, () => deps.diskUsage());
  ipcMain.handle(CHANNELS.phoneModel, () => deps.phoneModel());
}

export interface AdbIpcDeps {
  state: () => AdbState;
  /** Runs the adb download. Only the explicit install request reaches it. */
  install: () => Promise<boolean>;
  captures: () => CaptureSummary[];
  /** Reveals a capture folder, identified only by its id. */
  reveal: (id: string) => void;
}

/** Only an id from the capture list is accepted, never a path. */
export function showCaptureFromRequest(
  deps: Pick<AdbIpcDeps, 'captures' | 'reveal'>,
  id: unknown,
): boolean {
  const known = deps.captures().find((capture) => capture.id === id);
  if (known === undefined) {
    return false;
  }
  deps.reveal(known.id);
  return true;
}

export function registerAdbIpc(deps: AdbIpcDeps): void {
  ipcMain.handle(CHANNELS.adbState, () => deps.state());
  ipcMain.handle(CHANNELS.adbInstall, () => deps.install());
  ipcMain.handle(CHANNELS.captures, () => deps.captures());
  ipcMain.handle(CHANNELS.showCapture, (_event, id: unknown) =>
    showCaptureFromRequest(deps, id),
  );
}

export interface SettingsIpcDeps {
  setDefaultAction: (action: 'copy' | 'move') => void;
  clearHistory: () => void;
  clearCaptures: () => Promise<void>;
  appVersion: () => string;
  /** Every place on disk that holds files of the app right now. */
  locations: () => AppLocation[];
  reveal: (path: string) => void;
  canUninstall: () => boolean;
  canOpenAtLogin: () => boolean;
  openAtLogin: () => boolean;
  /** Gets the value from the renderer, unchecked. */
  setOpenAtLogin: (enabled: unknown) => boolean;
  /** Gets the dialog texts from the renderer, unchecked. */
  uninstall: (request: unknown) => Promise<UninstallResult>;
}

/** Only a path from the app's own list is revealed, never any other. */
export function revealLocationFromRequest(
  deps: Pick<SettingsIpcDeps, 'locations' | 'reveal'>,
  path: unknown,
): boolean {
  const known = deps.locations().find((location) => location.path === path);
  if (known === undefined) {
    return false;
  }
  deps.reveal(known.path);
  return true;
}

export function registerSettingsIpc(deps: SettingsIpcDeps): void {
  ipcMain.handle(CHANNELS.setDefaultAction, (_event, action: unknown) => {
    if (action === 'copy' || action === 'move') {
      deps.setDefaultAction(action);
    }
  });
  ipcMain.handle(CHANNELS.clearHistory, () => deps.clearHistory());
  ipcMain.handle(CHANNELS.clearCaptures, () => deps.clearCaptures());
  ipcMain.handle(CHANNELS.appVersion, () => deps.appVersion());
  ipcMain.handle(CHANNELS.canUninstall, () => deps.canUninstall());
  ipcMain.handle(CHANNELS.canOpenAtLogin, () => deps.canOpenAtLogin());
  ipcMain.handle(CHANNELS.openAtLogin, () => deps.openAtLogin());
  ipcMain.handle(CHANNELS.setOpenAtLogin, (_event, enabled: unknown) =>
    deps.setOpenAtLogin(enabled),
  );
  ipcMain.handle(CHANNELS.locations, () => deps.locations());
  ipcMain.handle(CHANNELS.revealLocation, (_event, path: unknown) =>
    revealLocationFromRequest(deps, path),
  );
  ipcMain.handle(CHANNELS.uninstall, (_event, request: unknown) =>
    deps.uninstall(request),
  );
}

export interface ReportIpcDeps {
  build: () => ReportData;
  /** Asks the user where to save; null when cancelled. */
  pickPath: (defaultName: string) => Promise<string | null>;
  exportPdf: (html: string, path: string) => Promise<void>;
  now?: () => Date;
}

function isReportLang(value: unknown): value is ReportLang {
  return value === 'pl' || value === 'en';
}

/** Validates a renderer request into options, or null when it is malformed. */
export function reportOptionsFrom(request: unknown): ReportOptions | null {
  const include = field(request, 'includeIdentifiers');
  const lang = field(request, 'lang');
  if (typeof include !== 'boolean' || !isReportLang(lang)) {
    return null;
  }
  return { includeIdentifiers: include, lang };
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** Builds the report, asks where to save it and writes the PDF. */
export async function exportReportFlow(
  deps: ReportIpcDeps,
  request: unknown,
): Promise<ExportReportResult> {
  const options = reportOptionsFrom(request);
  if (options === null) {
    return { ok: false, reason: 'error' };
  }
  const html = renderReportHtml(deps.build(), options);
  const path = await deps.pickPath(
    reportFileName((deps.now ?? (() => new Date()))()),
  );
  if (path === null) {
    return { ok: false, reason: 'cancelled' };
  }
  try {
    await deps.exportPdf(html, path);
  } catch {
    return { ok: false, reason: 'error' };
  }
  return { ok: true, fileName: baseName(path) };
}

export function registerReportIpc(deps: ReportIpcDeps): void {
  ipcMain.handle(CHANNELS.exportReport, (_event, request: unknown) =>
    exportReportFlow(deps, request),
  );
}
