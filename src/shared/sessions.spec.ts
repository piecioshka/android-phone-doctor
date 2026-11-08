import { describe, expect, it } from 'vitest';
import { buildSessions, stableUsbMs, type TimelineEvent } from './sessions';

function event(kind: TimelineEvent['kind'], at: number): TimelineEvent {
  return { at, kind, port: 'Port-USB-C@1', detail: null, source: 'monitor' };
}

describe('buildSessions', () => {
  it('pairs usb-up with the next usb-down', () => {
    const sessions = buildSessions([
      event('usb-up', 1000),
      event('usb-down', 5000),
    ]);
    expect(sessions).toEqual([
      { startedAt: 1000, endedAt: 5000, durationMs: 4000 },
    ]);
  });

  it('ends a session on plug-out', () => {
    const sessions = buildSessions([
      event('usb-up', 1000),
      event('plug-out', 3000),
    ]);
    expect(sessions[0]?.durationMs).toBe(2000);
  });

  it('leaves the last session open and ignores stray usb-down', () => {
    const sessions = buildSessions([
      event('usb-down', 500),
      event('usb-up', 1000),
      event('usb-up', 1200),
    ]);
    expect(sessions).toEqual([
      { startedAt: 1000, endedAt: null, durationMs: null },
    ]);
  });

  it('sorts events by time', () => {
    const sessions = buildSessions([
      event('usb-down', 5000),
      event('usb-up', 1000),
    ]);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.durationMs).toBe(4000);
  });
});

describe('stableUsbMs', () => {
  it('is 0 without history', () => {
    expect(stableUsbMs([], 10_000)).toBe(0);
  });

  it('counts time since the last usb-up', () => {
    expect(stableUsbMs([event('usb-up', 1000)], 61_000)).toBe(60_000);
  });

  it('keeps counting from the first usb-up of a duplicated run', () => {
    const events = [event('usb-up', 1000), event('usb-up', 2000)];
    expect(stableUsbMs(events, 11_000)).toBe(10_000);
  });

  it('is reset by usb-down', () => {
    const events = [event('usb-up', 1000), event('usb-down', 2000)];
    expect(stableUsbMs(events, 900_000)).toBe(0);
  });

  it('is reset by plug-out', () => {
    const events = [event('usb-up', 1000), event('plug-out', 2000)];
    expect(stableUsbMs(events, 900_000)).toBe(0);
  });

  it('restarts after a new usb-up', () => {
    const events = [
      event('usb-up', 1000),
      event('usb-down', 2000),
      event('usb-up', 3000),
    ];
    expect(stableUsbMs(events, 8000)).toBe(5000);
  });
});
