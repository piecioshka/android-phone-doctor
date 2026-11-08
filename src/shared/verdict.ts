import {
  buildSessions,
  sortEvents,
  type TimelineEvent,
  type UsbSession,
} from './sessions';
import type { PortSnapshot } from './types';

/** One key per verdict; the view maps keys to translated text. */
export type VerdictKey =
  | 'restart-loop'
  | 'usb-lost-possible-restart'
  | 'port-drops-possible'
  | 'controller-only-macos-possible'
  | 'controller-only'
  | 'silent-device'
  | 'no-phone'
  | 'usb-connected'
  | 'usb-connected-unknown';

export interface Verdict {
  key: VerdictKey;
  params: Record<string, number>;
  certainty: 'observed' | 'possible';
}

const LOOP_MIN_SESSIONS = 3;
const SHORT_SESSION_MS = 120_000;
const MEDIAN_TOLERANCE = 0.3;
const PLUG_OUT_DROPS = 3;
export const VERDICT_WINDOW_MS = 24 * 60 * 60 * 1000;
export const UNPLUG_TOLERANCE_MS = 2000;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const low = sorted[middle - 1] ?? 0;
  const high = sorted[middle] ?? 0;
  return sorted.length % 2 === 0 ? (low + high) / 2 : high;
}

function wasUnplugged(session: UsbSession, events: TimelineEvent[]): boolean {
  return events.some(
    (item) =>
      item.kind === 'plug-out' &&
      session.endedAt !== null &&
      Math.abs(item.at - session.endedAt) <= UNPLUG_TOLERANCE_MS,
  );
}

/** Lengths of the sessions that ended because USB itself went away. */
function droppedSessionLengths(events: TimelineEvent[]): number[] {
  return buildSessions(events)
    .filter((s) => s.endedBy !== 'observation-end' && !wasUnplugged(s, events))
    .flatMap((s) => (s.durationMs === null ? [] : [s.durationMs]));
}

function detectLoop(events: TimelineEvent[]): Verdict | null {
  const durations = droppedSessionLengths(events);
  const mid = median(durations);
  const short = durations.filter((d) => d < SHORT_SESSION_MS);
  const similar = durations.filter(
    (d) => Math.abs(d - mid) <= mid * MEDIAN_TOLERANCE,
  );
  const matched = short.length >= similar.length ? short : similar;
  if (matched.length < LOOP_MIN_SESSIONS) {
    return null;
  }
  return {
    key: 'restart-loop',
    params: {
      sessions: matched.length,
      medianSeconds: Math.round(median(matched) / 1000),
    },
    certainty: 'possible',
  };
}

function lastUsbLossAt(events: TimelineEvent[]): number | null {
  const last = sortEvents(events)
    .filter((item) => ['usb-up', 'usb-down', 'plug-out'].includes(item.kind))
    .at(-1);
  if (last?.kind !== 'usb-down') {
    return null;
  }
  const unplugged = events.some(
    (item) =>
      item.kind === 'plug-out' &&
      Math.abs(item.at - last.at) <= UNPLUG_TOLERANCE_MS,
  );
  return unplugged ? null : last.at;
}

function verdictForState(current: PortSnapshot): Verdict {
  const { state } = current;
  if (state.kind === 'unknown-device') {
    return { key: 'silent-device', params: {}, certainty: 'possible' };
  }
  if (state.kind === 'controller-only') {
    const port = current.ports.find((p) => p.name === state.port);
    const macos =
      port?.authorization === 'Unauthorized' || port?.promptPending === true;
    return {
      key: macos ? 'controller-only-macos-possible' : 'controller-only',
      params: {},
      certainty: 'possible',
    };
  }
  return { key: 'no-phone', params: {}, certainty: 'observed' };
}

function verdictForUsb(events: TimelineEvent[], now: number): Verdict {
  const up = buildSessions(events).at(-1);
  if (up === undefined || up.endedAt !== null) {
    return { key: 'usb-connected-unknown', params: {}, certainty: 'observed' };
  }
  return {
    key: 'usb-connected',
    params: {
      stableSeconds: Math.round(Math.max(0, now - up.startedAt) / 1000),
    },
    certainty: 'observed',
  };
}

export function computeVerdict(
  allEvents: TimelineEvent[],
  current: PortSnapshot,
  now: number,
): Verdict {
  const events = allEvents.filter((item) => item.at >= now - VERDICT_WINDOW_MS);
  const loop = detectLoop(events);
  if (loop !== null) {
    return loop;
  }
  if (current.state.kind === 'usb') {
    return verdictForUsb(allEvents, now);
  }
  const lostAt = lastUsbLossAt(events);
  if (lostAt !== null) {
    return {
      key: 'usb-lost-possible-restart',
      params: { secondsAgo: Math.round(Math.max(0, now - lostAt) / 1000) },
      certainty: 'possible',
    };
  }
  const drops = events.filter((item) => item.kind === 'plug-out').length;
  if (drops >= PLUG_OUT_DROPS) {
    return {
      key: 'port-drops-possible',
      params: { drops },
      certainty: 'possible',
    };
  }
  return verdictForState(current);
}
