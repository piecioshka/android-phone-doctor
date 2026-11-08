import type { TimelineEvent } from '../../shared/sessions';

const SAME_EVENT_TOLERANCE_MS = 2000;

function isDuplicate(
  known: TimelineEvent[],
  candidate: TimelineEvent,
): boolean {
  return known.some(
    (item) =>
      item.kind === candidate.kind &&
      item.port === candidate.port &&
      Math.abs(item.at - candidate.at) <= SAME_EVENT_TOLERANCE_MS,
  );
}

/** System log events that the timeline does not already contain. */
export function newLogEvents(
  existing: TimelineEvent[],
  logged: TimelineEvent[],
): TimelineEvent[] {
  const fresh: TimelineEvent[] = [];
  for (const candidate of logged) {
    if (!isDuplicate([...existing, ...fresh], candidate)) {
      fresh.push(candidate);
    }
  }
  return fresh;
}
