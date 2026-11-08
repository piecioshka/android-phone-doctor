export type TimelineEventKind =
  | 'plug-in'
  | 'plug-out'
  | 'usb-up'
  | 'usb-down'
  | 'mode-change'
  /** The app started and found the port in this state; not a change. */
  | 'observation-start'
  /** The app stopped watching; says nothing about the phone. */
  | 'observation-end';

export interface TimelineEvent {
  at: number;
  kind: TimelineEventKind;
  port: string | null;
  detail: string | null;
  source: 'monitor' | 'system-log';
}

export interface UsbSession {
  startedAt: number;
  endedAt: number | null;
  durationMs: number | null;
  /** The event that closed the session; null while it is open. */
  endedBy: TimelineEventKind | null;
}

const KINDS: readonly string[] = [
  'plug-in',
  'plug-out',
  'usb-up',
  'usb-down',
  'mode-change',
  'observation-start',
  'observation-end',
];

const SESSION_ENDS: readonly TimelineEventKind[] = [
  'usb-down',
  'plug-out',
  'observation-end',
];

function isNullableString(value: unknown): boolean {
  return value === null || typeof value === 'string';
}

export function isTimelineEvent(value: unknown): value is TimelineEvent {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { at, kind, port, detail, source } = Object.fromEntries(
    Object.entries(value),
  );
  return (
    typeof at === 'number' &&
    Number.isFinite(at) &&
    typeof kind === 'string' &&
    KINDS.includes(kind) &&
    isNullableString(port) &&
    isNullableString(detail) &&
    (source === 'monitor' || source === 'system-log')
  );
}

export function sortEvents(events: TimelineEvent[]): TimelineEvent[] {
  return [...events].sort((a, b) => a.at - b.at);
}

/** Pairs each usb-up with the next event that ends the session. */
export function buildSessions(events: TimelineEvent[]): UsbSession[] {
  const sessions: UsbSession[] = [];
  let startedAt: number | null = null;
  for (const { kind, at } of sortEvents(events)) {
    if (kind === 'usb-up' && startedAt === null) {
      startedAt = at;
    } else if (SESSION_ENDS.includes(kind) && startedAt !== null) {
      sessions.push({
        startedAt,
        endedAt: at,
        durationMs: at - startedAt,
        endedBy: kind,
      });
      startedAt = null;
    }
  }
  if (startedAt !== null) {
    sessions.push({
      startedAt,
      endedAt: null,
      durationMs: null,
      endedBy: null,
    });
  }
  return sessions;
}

/** The event that closes a session left open, or null when none is open. */
export function observationEndEvent(
  events: TimelineEvent[],
  at: number,
): TimelineEvent | null {
  const last = buildSessions(events).at(-1);
  if (last === undefined || last.endedAt !== null) {
    return null;
  }
  return {
    at,
    kind: 'observation-end',
    port: null,
    detail: null,
    source: 'monitor',
  };
}

/** Milliseconds of uninterrupted USB, 0 when USB is not up or no history. */
export function stableUsbMs(events: TimelineEvent[], now: number): number {
  const open = buildSessions(events).at(-1);
  if (open === undefined || open.endedAt !== null) {
    return 0;
  }
  return Math.max(0, now - open.startedAt);
}
