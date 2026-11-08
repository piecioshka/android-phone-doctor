export type TimelineEventKind =
  'plug-in' | 'plug-out' | 'usb-up' | 'usb-down' | 'mode-change';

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
}

const KINDS: readonly string[] = [
  'plug-in',
  'plug-out',
  'usb-up',
  'usb-down',
  'mode-change',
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

/** Pairs each usb-up with the next usb-down or plug-out. */
export function buildSessions(events: TimelineEvent[]): UsbSession[] {
  const sessions: UsbSession[] = [];
  let startedAt: number | null = null;
  for (const { kind, at } of sortEvents(events)) {
    if (kind === 'usb-up' && startedAt === null) {
      startedAt = at;
    } else if (
      (kind === 'usb-down' || kind === 'plug-out') &&
      startedAt !== null
    ) {
      sessions.push({ startedAt, endedAt: at, durationMs: at - startedAt });
      startedAt = null;
    }
  }
  if (startedAt !== null) {
    sessions.push({ startedAt, endedAt: null, durationMs: null });
  }
  return sessions;
}

/** Milliseconds of uninterrupted USB, 0 when USB is not up or no history. */
export function stableUsbMs(events: TimelineEvent[], now: number): number {
  const open = buildSessions(events).at(-1);
  if (open === undefined || open.endedAt !== null) {
    return 0;
  }
  return Math.max(0, now - open.startedAt);
}
