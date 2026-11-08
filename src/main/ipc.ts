import { ipcMain } from 'electron';
import { CHANNELS } from '../shared/api';
import type { TimelineEvent } from '../shared/sessions';
import type { PortSnapshot } from '../shared/types';
import { computeVerdict } from '../shared/verdict';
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
