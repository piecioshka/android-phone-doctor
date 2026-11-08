import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stableUsbMs, type TimelineEvent } from '../../shared/sessions';
import { endObservation } from './observation';
import { TimelineStore } from './store';

function storeWith(events: TimelineEvent[]): TimelineStore {
  const root = join(process.cwd(), 'tmp', 'observation-spec');
  mkdirSync(root, { recursive: true });
  const store = new TimelineStore({
    path: join(mkdtempSync(join(root, 'run-')), 'timeline.jsonl'),
  });
  events.forEach((item) => store.append(item));
  return store;
}

function event(kind: TimelineEvent['kind'], at: number): TimelineEvent {
  return { at, kind, port: 'p', detail: null, source: 'monitor' };
}

describe('endObservation', () => {
  const NOW = Date.now();

  it('closes an open session at the last stored event on startup', () => {
    const store = storeWith([event('usb-up', NOW - 5000)]);

    endObservation(store);

    expect(store.recent(0).at(-1)).toMatchObject({
      kind: 'observation-end',
      at: NOW - 5000,
    });
    expect(stableUsbMs(store.recent(0), NOW)).toBe(0);
  });

  it('uses the given time at quit', () => {
    const store = storeWith([event('usb-up', NOW - 5000)]);

    endObservation(store, NOW);

    expect(store.recent(0).at(-1)?.at).toBe(NOW);
  });

  it('adds nothing when no session is open', () => {
    const store = storeWith([
      event('usb-up', NOW - 5000),
      event('usb-down', NOW - 4000),
    ]);

    endObservation(store);

    expect(store.recent(0)).toHaveLength(2);
  });
});
