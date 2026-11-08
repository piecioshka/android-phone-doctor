import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PortSnapshot } from '../../shared/types';
import { PortMonitor } from './monitor';
import type { RawRegistry } from './parse';

const EMPTY: RawRegistry = {
  ports: [],
  cc: [],
  usb2: [],
  usb3: [],
  devices: [],
};
const CONNECTED: RawRegistry = {
  ...EMPTY,
  ports: [{ PortDescription: 'Port-USB-C@1', ConnectionActive: true }],
};

describe('PortMonitor', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('emits once for repeated identical reads', async () => {
    const read = vi.fn(async () => EMPTY);
    let clock = 0;
    const monitor = new PortMonitor({ read, now: () => (clock += 1) });
    const changes: PortSnapshot[] = [];
    monitor.on('change', (snapshot: PortSnapshot) => changes.push(snapshot));
    monitor.start(100);
    await vi.advanceTimersByTimeAsync(450);
    monitor.stop();
    expect(read.mock.calls.length).toBeGreaterThan(3);
    expect(changes).toHaveLength(1);
  });

  it('emits again when the read changes', async () => {
    const reads = [EMPTY, EMPTY, CONNECTED, CONNECTED];
    const read = vi.fn(async () => reads.shift() ?? CONNECTED);
    const monitor = new PortMonitor({ read });
    const changes: PortSnapshot[] = [];
    monitor.on('change', (snapshot: PortSnapshot) => changes.push(snapshot));
    monitor.start(100);
    await vi.advanceTimersByTimeAsync(450);
    monitor.stop();
    expect(changes.map((item) => item.state.kind)).toEqual([
      'none',
      'unknown-device',
    ]);
  });

  it('emits nothing for a failing read and keeps polling', async () => {
    let calls = 0;
    const read = vi.fn(async () => {
      calls += 1;
      if (calls < 3) {
        throw new Error('ioreg timed out');
      }
      return EMPTY;
    });
    const monitor = new PortMonitor({ read });
    const changes: PortSnapshot[] = [];
    monitor.on('change', (snapshot: PortSnapshot) => changes.push(snapshot));
    monitor.start(100);
    await vi.advanceTimersByTimeAsync(150);
    expect(changes).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(200);
    monitor.stop();
    expect(calls).toBeGreaterThanOrEqual(3);
    expect(changes).toHaveLength(1);
  });

  it('stops polling after stop()', async () => {
    const read = vi.fn(async () => EMPTY);
    const monitor = new PortMonitor({ read });
    monitor.start(100);
    await vi.advanceTimersByTimeAsync(10);
    monitor.stop();
    const callsAtStop = read.mock.calls.length;
    await vi.advanceTimersByTimeAsync(500);
    expect(read.mock.calls.length).toBe(callsAtStop);
  });
});
