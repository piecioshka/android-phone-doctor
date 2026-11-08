import { describe, expect, it } from 'vitest';
import type { TimelineEvent } from '../../shared/sessions';
import { buildHourBar } from './hourbar';

const NOW = 10_000_000;
const MINUTE = 60_000;

function event(kind: TimelineEvent['kind'], at: number): TimelineEvent {
  return { at, kind, port: 'Port-USB-C@1', detail: null, source: 'monitor' };
}

describe('buildHourBar', () => {
  it('is all unplugged without events', () => {
    expect(buildHourBar([], NOW)).toEqual([
      { state: 'unplugged', start: 0, width: 100 },
    ]);
  });

  it('starts from the state left by earlier events', () => {
    const events = [
      event('plug-in', NOW - 90 * MINUTE),
      event('usb-up', NOW - 90 * MINUTE),
    ];
    expect(buildHourBar(events, NOW)).toEqual([
      { state: 'up', start: 0, width: 100 },
    ]);
  });

  it('splits the hour at each state change', () => {
    const events = [
      event('plug-in', NOW - 90 * MINUTE),
      event('usb-up', NOW - 90 * MINUTE),
      event('usb-down', NOW - 30 * MINUTE),
    ];
    expect(buildHourBar(events, NOW)).toEqual([
      { state: 'up', start: 0, width: 50 },
      { state: 'connected', start: 50, width: 50 },
    ]);
  });

  it('shows unplugged after plug-out', () => {
    const events = [
      event('plug-in', NOW - 90 * MINUTE),
      event('usb-up', NOW - 90 * MINUTE),
      event('usb-down', NOW - 15 * MINUTE),
      event('plug-out', NOW - 15 * MINUTE),
    ];
    const bar = buildHourBar(events, NOW);
    expect(bar.at(-1)).toEqual({ state: 'unplugged', start: 75, width: 25 });
  });
});
