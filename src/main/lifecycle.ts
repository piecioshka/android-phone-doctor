import { join } from 'node:path';
import type { CopyJobState } from '../shared/files';
import type { PortSnapshot } from '../shared/types';

const TRAY_ICON = 'tray-iconTemplate.png';

/** Closing the window hides it; an explicit quit lets it close. */
export function decideOnWindowClose(quitting: boolean): 'hide' | 'close' {
  return quitting ? 'close' : 'hide';
}

export interface QuitTargets {
  queue: { cancel: () => void };
  browser: { dispose: () => void };
  blocker: { release: () => void };
  /** Lets launchd start ptpcamerad again if a release disabled it. */
  service: { restore: () => void };
}

/** Everything that must stop when the app quits, so no helper is orphaned. */
export function stopOnQuit(targets: QuitTargets): void {
  targets.queue.cancel();
  targets.browser.dispose();
  targets.blocker.release();
  targets.service.restore();
}

/** The Mac may sleep unless a copy is actively running. */
export function shouldBlockSleep(job: CopyJobState | null): boolean {
  return job?.status === 'running';
}

export type TrayStatus =
  | { kind: 'copying'; copied: number; total: number }
  | { kind: PortSnapshot['state']['kind'] };

export function trayStatus(
  portKind: PortSnapshot['state']['kind'],
  job: CopyJobState | null,
): TrayStatus {
  if (job !== null && shouldBlockSleep(job)) {
    return { kind: 'copying', copied: job.copied, total: job.total };
  }
  return { kind: portKind };
}

export interface TrayIconLocation {
  packaged: boolean;
  resourcesPath: string;
  root: string;
}

export function trayIconPath(location: TrayIconLocation): string {
  return location.packaged
    ? join(location.resourcesPath, TRAY_ICON)
    : join(location.root, 'build', TRAY_ICON);
}
