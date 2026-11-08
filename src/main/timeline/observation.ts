import { observationEndEvent, sortEvents } from '../../shared/sessions';
import type { TimelineStore } from './store';

/**
 * Closes a USB session the app can no longer watch. At startup `at` is left
 * out and the last stored event is used, as nothing is known after it.
 */
export function endObservation(store: TimelineStore, at?: number): void {
  const events = store.recent(0);
  const moment = at ?? sortEvents(events).at(-1)?.at;
  const event =
    moment === undefined ? null : observationEndEvent(events, moment);
  if (event !== null) {
    store.append(event);
  }
}
