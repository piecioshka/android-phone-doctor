import { describe, expect, it } from 'vitest';
import type { TimelineEvent } from '../../shared/sessions';
import { newLogEvents } from './merge';

function event(
  kind: TimelineEvent['kind'],
  at: number,
  source: TimelineEvent['source'] = 'system-log',
): TimelineEvent {
  return { at, kind, port: 'Port-USB-C@1', detail: null, source };
}

describe('newLogEvents', () => {
  it('drops log events already recorded within the tolerance', () => {
    const existing = [event('plug-in', 10_000, 'monitor')];
    const logged = [event('plug-in', 10_800), event('plug-out', 50_000)];
    expect(newLogEvents(existing, logged)).toEqual([event('plug-out', 50_000)]);
  });

  it('keeps events of a different kind at the same time', () => {
    const existing = [event('plug-in', 10_000, 'monitor')];
    expect(newLogEvents(existing, [event('usb-up', 10_000)])).toHaveLength(1);
  });

  it('is idempotent when the log is imported twice', () => {
    const logged = [event('plug-in', 10_000)];
    const first = newLogEvents([], logged);
    expect(newLogEvents(first, logged)).toEqual([]);
  });
});
