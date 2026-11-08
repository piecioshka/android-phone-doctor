import { sortEvents, type TimelineEvent } from '../../shared/sessions';

export type BarState = 'up' | 'connected' | 'unplugged';

export interface BarSegment {
  state: BarState;
  /** Offset from the left edge, percent of the bar. */
  start: number;
  /** Width, percent of the bar. */
  width: number;
}

const HOUR_MS = 60 * 60 * 1000;
const PERCENT = 100;

function nextState(state: BarState, kind: TimelineEvent['kind']): BarState {
  if (kind === 'usb-up') {
    return 'up';
  }
  if (kind === 'usb-down') {
    return state === 'unplugged' ? state : 'connected';
  }
  if (kind === 'plug-in') {
    return state === 'unplugged' ? 'connected' : state;
  }
  return kind === 'plug-out' ? 'unplugged' : state;
}

function percentOf(ms: number): number {
  return Math.round((ms / HOUR_MS) * PERCENT * 100) / 100;
}

/** State of the phone connection over the last hour, as bar segments. */
export function buildHourBar(
  events: TimelineEvent[],
  now: number,
): BarSegment[] {
  const windowStart = now - HOUR_MS;
  let state: BarState = 'unplugged';
  let cursor = windowStart;
  const segments: BarSegment[] = [];
  const close = (until: number): void => {
    if (until > cursor) {
      segments.push({
        state,
        start: percentOf(cursor - windowStart),
        width: percentOf(until - cursor),
      });
      cursor = until;
    }
  };
  for (const { kind, at } of sortEvents(events)) {
    if (at > windowStart) {
      close(Math.min(at, now));
    }
    state = nextState(state, kind);
  }
  close(now);
  return segments;
}
