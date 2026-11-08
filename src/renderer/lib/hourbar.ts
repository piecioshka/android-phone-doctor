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

function nextState(state: BarState, event: TimelineEvent): BarState {
  const { kind } = event;
  if (kind === 'observation-start') {
    return event.detail === null ? 'connected' : 'up';
  }
  if (kind === 'observation-end') {
    return 'unplugged';
  }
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
  for (const event of sortEvents(events)) {
    if (event.at > windowStart) {
      close(Math.min(event.at, now));
    }
    state = nextState(state, event);
  }
  close(now);
  return segments;
}
