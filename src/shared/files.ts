/**
 * Folders copied unless the user picks others. A phone rarely has all of
 * them: the ones it lacks are passed over without an error.
 */
export const DEFAULT_ROOTS: readonly string[] = [
  'Android/media/com.whatsapp',
  'DCIM',
  'Download',
  'Facebook Messenger',
  'Pictures',
];

/** `detail` of a job waiting because the phone stopped answering over USB. */
export const PHONE_NOT_RESPONDING = 'phone-not-responding';

export type JobStatus =
  | 'waiting-for-phone'
  | 'needs-unlock'
  | 'busy'
  | 'running'
  | 'finished'
  | 'finished-with-errors'
  | 'destination-error'
  | 'cancelled';

export interface CopyJobState {
  status: JobStatus;
  total: number;
  copied: number;
  skipped: number;
  failed: string[];
  current: string | null;
  destination: string;
  /** Process names for `busy`, `PHONE_NOT_RESPONDING`, or a short reason. */
  detail: string | null;
}

/** Disk numbers for the destination folder; null while it is not known. */
export interface DiskUsage {
  /** Bytes taken by everything copied from the phone so far. */
  copiedBytes: number | null;
  /** Bytes still free on the volume of the destination. */
  freeBytes: number | null;
}

export interface StorageInfo {
  id: number;
  description: string;
  capacity: number;
  free: number;
}

export interface FileEntry {
  id: number;
  name: string;
  folder: boolean;
  size: number;
  mtime: number;
}

export type BrowseFailure =
  'busy' | 'needs-unlock' | 'no-device' | 'copying' | 'error';

export type BrowseResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: BrowseFailure; detail: string | null };

export type TransferMode = 'copy' | 'move';

export interface StartCopyRequest {
  /** Folder paths from the top of a storage, such as `DCIM/Camera`. */
  roots: string[];
  mode: TransferMode;
}

export interface MoveState {
  allowed: boolean;
  reasonKey: string | null;
}

export interface FilesContext {
  /** Null until a phone is on USB, unless the user picked a folder. */
  destination: string | null;
  move: MoveState;
  /** Mode the Files view starts in; always copy while Move is off. */
  defaultAction: TransferMode;
}

const ACTIVE_STATUSES: readonly JobStatus[] = [
  'waiting-for-phone',
  'needs-unlock',
  'busy',
  'running',
];

/** True while the job still holds the phone or waits to get it back. */
export function isActiveStatus(status: JobStatus): boolean {
  return ACTIVE_STATUSES.includes(status);
}
