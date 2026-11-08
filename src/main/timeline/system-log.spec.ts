import { describe, expect, it, vi } from 'vitest';
import { parseSystemLog, readSystemLog, type LogRunner } from './system-log';

const SAMPLE = [
  'Timestamp                       Ty Process[PID:TID]',
  '2026-11-08 13:52:43.377 Df kernel[0:2e2] (IOAccessoryManager) IOPortTransportState::setActive(): [Port-USB-C@1: CC] active: NO (transportType: 1 [CC])',
  '2026-11-08 13:52:43.896 Df kernel[0:2e2] (IOAccessoryManager) IOPortTransportState::setActive(): [Port-USB-C@1: CC] active: YES (transportType: 1 [CC])',
  '2026-11-08 13:53:05.958 Df kernel[0:7758ee] (IOAccessoryManager) IOPortTransportStateUSB3::setActive(): [Port-USB-C@1: USB3] active: NO',
  '2026-11-08 14:22:49.789 Df kernel[0:71c] (IOAccessoryManager) IOPortTransportStateUSB2::setActive(): [Port-USB-C@1: USB2] active: YES',
  '2026-11-08 14:22:49.790 Df kernel[0:71c] (IOAccessoryManager) IOPortTransportState::setActive(): [Port-USB-C@1: USB2] active: YES (transportType: 2 [USB2])',
  '2026-11-08 14:30:34.928 Df kernel[0:7b345d] (IOAccessoryManager) IOPortTransportStateUSB2::setActive(): [Port-USB-C@1: USB2] active: NO',
  'this is garbage',
  '',
].join('\n');

function localMs(text: string): number {
  return new Date(text).getTime();
}

describe('parseSystemLog', () => {
  const events = parseSystemLog(SAMPLE);

  it('maps CC lines from the generic function to plug-in and plug-out', () => {
    const cc = events.filter((item) => item.detail === 'CC');
    expect(cc.map((item) => item.kind)).toEqual(['plug-out', 'plug-in']);
    expect(cc[0]?.port).toBe('Port-USB-C@1');
    expect(cc[0]?.source).toBe('system-log');
  });

  it('maps USB2 lines to usb-up and usb-down without double counting', () => {
    const usb = events.filter((item) => item.detail === 'USB2');
    expect(usb.map((item) => item.kind)).toEqual(['usb-up', 'usb-down']);
  });

  it('ignores USB3 lines and garbage', () => {
    expect(events).toHaveLength(4);
  });

  it('reads the timestamp as local time', () => {
    expect(events[1]?.at).toBe(localMs('2026-11-08T13:52:43.896'));
  });

  it('ignores a USB2 active: NO without a preceding YES', () => {
    const text =
      '2026-11-08 10:00:00.000 Df kernel[0:1] (IOAccessoryManager) IOPortTransportStateUSB2::setActive(): [Port-USB-C@1: USB2] active: NO';
    expect(parseSystemLog(text)).toEqual([]);
  });

  it('tracks the preceding YES per port', () => {
    const text = [
      '2026-11-08 10:00:00.000 Df kernel[0:1] (IOAccessoryManager) IOPortTransportStateUSB2::setActive(): [Port-USB-C@1: USB2] active: YES',
      '2026-11-08 10:00:01.000 Df kernel[0:1] (IOAccessoryManager) IOPortTransportStateUSB2::setActive(): [Port-USB-C@2: USB2] active: NO',
    ].join('\n');
    expect(parseSystemLog(text).map((item) => item.kind)).toEqual(['usb-up']);
  });
});

describe('readSystemLog', () => {
  it('runs log show with the kernel setActive predicate', async () => {
    const run = vi.fn<LogRunner>(async () => SAMPLE);
    const events = await readSystemLog(30, run);
    expect(events).toHaveLength(4);
    const args: string[] = run.mock.calls.at(0)?.at(0) ?? [];
    expect(args).toContain('--style');
    expect(args).toContain('compact');
    expect(args).toContain('30m');
    expect(args).toContain(
      'process == "kernel" AND eventMessage CONTAINS "setActive"',
    );
  });

  it('returns [] when the command fails', async () => {
    const run = vi.fn<LogRunner>(async () => {
      throw new Error('timeout');
    });
    expect(await readSystemLog(30, run)).toEqual([]);
  });
});
