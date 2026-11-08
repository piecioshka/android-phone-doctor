import { join } from 'node:path';
import type { CopyJobState } from '../shared/files';
import type { PortSnapshot } from '../shared/types';

const TRAY_ICON = 'tray-iconTemplate.png';

/** Closing the window never ends the app; only the tray's Quit does. */
export function decideOnWindowClose(): 'hide' {
  return 'hide';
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
