import { describe, expect, it } from 'vitest';
import type { PortInfo, PortSnapshot } from './types';
import type { TimelineEvent } from './sessions';
import { VERDICT_WINDOW_MS, computeVerdict } from './verdict';

const SECOND = 1000;

function port(overrides: Partial<PortInfo> = {}): PortInfo {
  return {
    name: 'Port-USB-C@1',
    connected: true,
    vendorId: null,
    productId: null,
    cableVendorId: null,
    usbActive: false,
    authorization: null,
    accessoryProfile: null,
    promptPending: false,
    connectionCount: null,
    ...overrides,
  };
}

function snapshot(
  state: PortSnapshot['state'],
  ports: PortInfo[] = [port()],
): PortSnapshot {
  return { state, ports, observedAt: 0 };
}

const NONE = snapshot({ kind: 'none' }, [port({ connected: false })]);
const USB = snapshot({
  kind: 'usb',
  port: 'Port-USB-C@1',
  device: {
    vendorId: 0x04e8,
    productId: 0x6860,
    name: 'Phone',
    modeKey: 'samsung-mtp',
    interfaces: [],
    adbEnabled: false,
    mtpAvailable: true,
  },
});

function event(kind: TimelineEvent['kind'], at: number): TimelineEvent {
  return { at, kind, port: 'Port-USB-C@1', detail: null, source: 'monitor' };
}

/** Builds up/down pairs, each session gap separated by 5 s. */
function sessionsOf(durationsSeconds: number[]): {
  events: TimelineEvent[];
  end: number;
} {
  const events: TimelineEvent[] = [];
  let clock = 0;
  for (const seconds of durationsSeconds) {
    events.push(event('usb-up', clock));
    clock += seconds * SECOND;
    events.push(event('usb-down', clock));
    clock += 5 * SECOND;
  }
  return { events, end: clock };
}

describe('computeVerdict restart loop', () => {
  it('flags 3 sessions shorter than 120 s', () => {
    const { events, end } = sessionsOf([30, 50, 80]);
    expect(computeVerdict(events, NONE, end).key).toBe('restart-loop');
  });

  it('flags 3 sessions within 30% of their median', () => {
    const { events, end } = sessionsOf([460, 465, 470]);
    const verdict = computeVerdict(events, NONE, end);
    expect(verdict.key).toBe('restart-loop');
    expect(verdict.certainty).toBe('possible');
  });

  it('does not flag 2 sessions', () => {
    const { events, end } = sessionsOf([30, 50]);
    expect(computeVerdict(events, NONE, end).key).not.toBe('restart-loop');
  });

  it('does not flag 3 sessions of 60, 600 and 6000 s', () => {
    const { events, end } = sessionsOf([60, 600, 6000]);
    expect(computeVerdict(events, NONE, end).key).not.toBe('restart-loop');
  });

  it('reports the loop even when the phone is on USB again', () => {
    const { events, end } = sessionsOf([20, 20, 20]);
    events.push(event('usb-up', end));
    expect(computeVerdict(events, USB, end + SECOND).key).toBe('restart-loop');
  });
});

describe('computeVerdict sessions that say nothing about the phone', () => {
  function unplugged(count: number): {
    events: TimelineEvent[];
    end: number;
  } {
    const events: TimelineEvent[] = [];
    let clock = 0;
    for (let index = 0; index < count; index += 1) {
      events.push(event('usb-up', clock));
      clock += 30 * SECOND;
      events.push(event('usb-down', clock), event('plug-out', clock));
      clock += 5 * SECOND;
    }
    return { events, end: clock };
  }

  it('does not call three unplugs a restart loop', () => {
    const { events, end } = unplugged(3);
    expect(computeVerdict(events, NONE, end).key).not.toBe('restart-loop');
  });

  it('still counts a drop with the plug-out well after it', () => {
    const { events, end } = sessionsOf([30, 30, 30]);
    events.push(event('plug-out', end + 10 * SECOND));
    expect(computeVerdict(events, NONE, end + 11 * SECOND).key).toBe(
      'restart-loop',
    );
  });

  it('does not count sessions closed by the end of observation', () => {
    const events: TimelineEvent[] = [];
    for (let index = 0; index < 3; index += 1) {
      const start = index * 60 * SECOND;
      events.push(
        event('usb-up', start),
        event('observation-end', start + 30 * SECOND),
      );
    }
    const verdict = computeVerdict(events, NONE, 200 * SECOND);
    expect(verdict.key).toBe('no-phone');
  });

  it('does not suggest a restart after the end of observation', () => {
    const events = [event('usb-up', 0), event('observation-end', SECOND)];
    expect(computeVerdict(events, NONE, 2 * SECOND).key).toBe('no-phone');
  });

  it('does not claim an uptime for a phone found at launch', () => {
    const events = [
      event('usb-up', 0),
      event('observation-end', SECOND),
      event('observation-start', 5 * SECOND),
    ];
    const verdict = computeVerdict(events, USB, 60 * SECOND);
    expect(verdict.key).toBe('usb-connected-unknown');
    expect(verdict.certainty).toBe('observed');
  });
});

describe('computeVerdict window and unplugging', () => {
  it('ignores a loop older than the window', () => {
    const { events, end } = sessionsOf([30, 30, 30]);
    const verdict = computeVerdict(events, NONE, end + VERDICT_WINDOW_MS);
    expect(verdict.key).toBe('no-phone');
  });

  it('still reports a loop inside the window', () => {
    const { events, end } = sessionsOf([30, 30, 30]);
    const verdict = computeVerdict(events, NONE, end + VERDICT_WINDOW_MS / 2);
    expect(verdict.key).toBe('restart-loop');
  });

  it('ignores old plug-outs and a stale USB loss', () => {
    const events = [
      event('plug-out', 1000),
      event('plug-out', 2000),
      event('plug-out', 3000),
      event('usb-up', 4000),
      event('usb-down', 5000),
    ];
    const verdict = computeVerdict(events, NONE, VERDICT_WINDOW_MS + 6000);
    expect(verdict.key).toBe('no-phone');
  });

  it('measures connected time from the full history', () => {
    const hours48 = 48 * 60 * 60 * 1000;
    const verdict = computeVerdict([event('usb-up', 0)], USB, hours48);
    expect(verdict.key).toBe('usb-connected');
    expect(verdict.params.stableSeconds).toBe(172_800);
  });

  it('treats a plug-out 1 s before usb-down as an unplug', () => {
    const events = [
      event('usb-up', 0),
      event('plug-out', 99 * SECOND),
      event('usb-down', 100 * SECOND),
    ];
    const verdict = computeVerdict(events, NONE, 110 * SECOND);
    expect(verdict.key).not.toBe('usb-lost-possible-restart');
  });

  it('keeps a possible restart when the plug-out was 10 s earlier', () => {
    const events = [
      event('usb-up', 0),
      event('plug-out', 100 * SECOND),
      event('plug-in', 103 * SECOND),
      event('usb-up', 104 * SECOND),
      event('usb-down', 110 * SECOND),
    ];
    const verdict = computeVerdict(events, NONE, 120 * SECOND);
    expect(verdict.key).toBe('usb-lost-possible-restart');
  });
});

describe('computeVerdict other cases', () => {
  it('names a USB loss without unplugging as a possible restart', () => {
    const events = [event('usb-up', 0), event('usb-down', 400 * SECOND)];
    const verdict = computeVerdict(events, NONE, 410 * SECOND);
    expect(verdict.key).toBe('usb-lost-possible-restart');
    expect(verdict.certainty).toBe('possible');
  });

  it('does not call a USB loss after plug-out a restart', () => {
    const events = [
      event('usb-up', 0),
      event('usb-down', 400 * SECOND),
      event('plug-out', 401 * SECOND),
    ];
    const verdict = computeVerdict(events, NONE, 410 * SECOND);
    expect(verdict.key).not.toBe('usb-lost-possible-restart');
  });

  it('keeps macOS as a possible cause for controller-only with Unauthorized', () => {
    const current = snapshot(
      {
        kind: 'controller-only',
        port: 'Port-USB-C@1',
        vendorId: 0x04e8,
        productId: 0x1234,
      },
      [
        port({
          authorization: 'Unauthorized',
          accessoryProfile: 'Ask for New Accessories',
        }),
      ],
    );
    const verdict = computeVerdict([], current, 1000);
    expect(verdict.key).toBe('controller-only-macos-possible');
    expect(verdict.certainty).toBe('possible');
  });

  it('maps an unknown device to silent-device', () => {
    const current = snapshot({ kind: 'unknown-device', port: 'Port-USB-C@1' });
    expect(computeVerdict([], current, 1000).key).toBe('silent-device');
  });

  it('observes nothing on the port when there is no history', () => {
    const verdict = computeVerdict([], NONE, 1000);
    expect(verdict.key).toBe('no-phone');
    expect(verdict.certainty).toBe('observed');
  });

  it('reports a healthy connection as observed', () => {
    const events = [event('usb-up', 0)];
    const verdict = computeVerdict(events, USB, 700 * SECOND);
    expect(verdict.key).toBe('usb-connected');
    expect(verdict.certainty).toBe('observed');
  });

  it('flags repeated plug-outs as a possible cable or socket problem', () => {
    const events = [
      event('plug-out', 1000),
      event('plug-out', 2000),
      event('plug-out', 3000),
    ];
    expect(computeVerdict(events, NONE, 4000).key).toBe('port-drops-possible');
  });

  it('never states a cause as observed', () => {
    const scenarios: Verdict[] = [];
    const loop = sessionsOf([30, 30, 30]);
    const cases: [TimelineEvent[], PortSnapshot, number][] = [
      [loop.events, NONE, loop.end],
      [[event('usb-up', 0), event('usb-down', 9000)], NONE, 10_000],
      [[], snapshot({ kind: 'unknown-device', port: 'p' }), 1000],
      [[], NONE, 1000],
      [[event('usb-up', 0)], USB, 1000],
    ];
    for (const [events, current, now] of cases) {
      scenarios.push(computeVerdict(events, current, now));
    }
    const observed = scenarios.filter((v) => v.certainty === 'observed');
    expect(observed.map((v) => v.key).sort()).toEqual([
      'no-phone',
      'usb-connected',
    ]);
  });
});

interface Verdict {
  key: string;
  certainty: string;
}
