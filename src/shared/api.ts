import type { AdbState, CaptureSummary } from './adb';
import type {
  BrowseResult,
  CopyJobState,
  FileEntry,
  FilesContext,
  StartCopyRequest,
  StorageInfo,
  TransferMode,
} from './files';
import type { ExportReportResult, ReportLang } from './report';
import type { TimelineEvent } from './sessions';
import type { Verdict } from './verdict';
import type { PortSnapshot } from './types';

/** IPC channel names shared by main and preload. */
export const CHANNELS = {
  snapshot: 'phone-doctor:snapshot',
  snapshotChanged: 'phone-doctor:snapshot-changed',
  timeline: 'phone-doctor:timeline',
  verdict: 'phone-doctor:verdict',
  importSystemLog: 'phone-doctor:import-system-log',
  openExternal: 'phone-doctor:open-external',
  filesContext: 'phone-doctor:files-context',
  storage: 'phone-doctor:storage',
  children: 'phone-doctor:children',
  thumb: 'phone-doctor:thumb',
  chooseDestination: 'phone-doctor:choose-destination',
  startCopy: 'phone-doctor:start-copy',
  cancelCopy: 'phone-doctor:cancel-copy',
  getJob: 'phone-doctor:get-job',
  jobChanged: 'phone-doctor:job-changed',
  setRescue: 'phone-doctor:set-rescue',
  getRescue: 'phone-doctor:get-rescue',
  adbState: 'phone-doctor:adb-state',
  adbChanged: 'phone-doctor:adb-changed',
  adbInstall: 'phone-doctor:adb-install',
  captures: 'phone-doctor:captures',
  showCapture: 'phone-doctor:show-capture',
  setDefaultAction: 'phone-doctor:set-default-action',
  clearHistory: 'phone-doctor:clear-history',
  clearCaptures: 'phone-doctor:clear-captures',
  appVersion: 'phone-doctor:app-version',
  canUninstall: 'phone-doctor:can-uninstall',
  uninstall: 'phone-doctor:uninstall',
  exportReport: 'phone-doctor:export-report',
} as const;

/** The API the preload script exposes as `window.phoneDoctor`. */
export interface PhoneDoctorApi {
  getSnapshot(): Promise<PortSnapshot>;
  /** Events at or after `sinceMs` (epoch milliseconds). */
  getTimeline(sinceMs: number): Promise<TimelineEvent[]>;
  getVerdict(): Promise<Verdict>;
  /** Imports earlier port events from the macOS log; resolves with the count added. */
  importSystemLog(): Promise<number>;
  /** Opens an https URL in the system browser. */
  openExternal(url: string): Promise<void>;
  /** Subscribes to snapshot changes; returns the unsubscribe function. */
  onSnapshot(callback: (snapshot: PortSnapshot) => void): () => void;
  /** Default destination, Move availability and default copy roots. */
  getFilesContext(): Promise<FilesContext>;
  getStorage(): Promise<BrowseResult<StorageInfo[]>>;
  /** One folder level; parent 0xffffffff is the top of the storage. */
  listChildren(
    storage: number,
    parent: number,
  ): Promise<BrowseResult<FileEntry[]>>;
  /** The phone's thumbnail as a data URL, only for known image names. */
  getThumb(id: number): Promise<BrowseResult<string>>;
  /** Native folder picker; null when cancelled. */
  chooseDestination(): Promise<string | null>;
  /** Resolves with false when the request was refused. */
  startCopy(request: StartCopyRequest): Promise<boolean>;
  cancelCopy(): Promise<void>;
  getJob(): Promise<CopyJobState>;
  onJob(callback: (job: CopyJobState) => void): () => void;
  setRescue(enabled: boolean): Promise<boolean>;
  getRescue(): Promise<boolean>;
  getAdbState(): Promise<AdbState>;
  /** Called only after the user agreed to the download; true when adb works. */
  installAdb(): Promise<boolean>;
  /** Saved ADB captures, newest first, with the crash patterns found. */
  listCaptures(): Promise<CaptureSummary[]>;
  /** Reveals a saved capture in Finder; false for an id the app does not know. */
  showCapture(id: string): Promise<boolean>;
  /** Stores the action the Files view starts in; Move is refused while off. */
  setDefaultAction(action: TransferMode): Promise<void>;
  /** Deletes the stored timeline. */
  clearHistory(): Promise<void>;
  /** Deletes the saved ADB capture folders. */
  clearCaptures(): Promise<void>;
  getAppVersion(): Promise<string>;
  canUninstall(): Promise<boolean>;
  /** False when the app could not be moved to the Trash. */
  uninstall(): Promise<boolean>;
  /** Asks where to save, then writes the PDF; resolves with the file name. */
  exportReport(request: {
    includeIdentifiers: boolean;
    lang: ReportLang;
  }): Promise<ExportReportResult>;
  onAdb(callback: (state: AdbState) => void): () => void;
}
