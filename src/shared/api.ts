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
}
