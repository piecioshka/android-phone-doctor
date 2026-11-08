import { describe, expect, it } from 'vitest';
import type { PhoneState, PortSnapshot, UsbDevice } from '../../shared/types';
import { baselineEvents, eventsForChange } from './changes';

function device(modeKey: string): UsbDevice {
  return {
    vendorId: 0x04e8,
    productId: 0x6860,
    name: 'Phone',
    modeKey,
    interfaces: [],
    adbEnabled: false,
    mtpAvailable: true,
  };
}

function snap(state: PhoneState): PortSnapshot {
  return { state, ports: [], observedAt: 1 };
}

const NONE = snap({ kind: 'none' });
const CONTROLLER = snap({
  kind: 'controller-only',
  port: 'Port-USB-C@1',
  vendorId: 1,
  productId: 2,
});
const USB = snap({
  kind: 'usb',
  port: 'Port-USB-C@1',
  device: device('mode.samsungAndroid'),
});

describe('eventsForChange', () => {
  it('emits nothing at the first snapshot of an empty bus', () => {
    expect(eventsForChange(null, NONE, 100)).toEqual([]);
  });

  it('emits plug-in when a device shows up', () => {
    const kinds = eventsForChange(NONE, CONTROLLER, 100).map(
      (item) => item.kind,
    );
    expect(kinds).toEqual(['plug-in']);
  });

  it('emits plug-in and usb-up when USB appears at once', () => {
    const kinds = eventsForChange(NONE, USB, 100).map((item) => item.kind);
    expect(kinds).toEqual(['plug-in', 'usb-up']);
  });

  it('emits usb-down when USB is lost but the port stays connected', () => {
    const kinds = eventsForChange(USB, CONTROLLER, 100).map(
      (item) => item.kind,
    );
    expect(kinds).toEqual(['usb-down']);
  });

  it('emits usb-down and plug-out when unplugged', () => {
    const kinds = eventsForChange(USB, NONE, 100).map((item) => item.kind);
    expect(kinds).toEqual(['usb-down', 'plug-out']);
  });

  it('emits mode-change between two USB modes', () => {
    const other = snap({
      kind: 'usb',
      port: 'Port-USB-C@1',
      device: device('mode.samsungDownload'),
    });
    const events = eventsForChange(USB, other, 100);
    expect(events.map((item) => item.kind)).toEqual(['mode-change']);
    expect(events[0]?.detail).toBe('mode.samsungDownload');
  });

  it('stamps events from the monitor at the given time', () => {
    expect(eventsForChange(NONE, CONTROLLER, 777)[0]).toMatchObject({
      at: 777,
      source: 'monitor',
      port: 'Port-USB-C@1',
    });
  });
});

describe('baselineEvents', () => {
  it('records no event when nothing is plugged in at launch', () => {
    expect(baselineEvents(NONE, 7)).toEqual([]);
  });

  it('notes a phone found at launch without claiming plug-in or usb-up', () => {
    const events = baselineEvents(USB, 7);
    expect(events.map((item) => item.kind)).toEqual(['observation-start']);
    expect(events[0]).toMatchObject({ at: 7, port: 'Port-USB-C@1' });
    expect(events[0]?.detail).not.toBeNull();
  });

  it('keeps the detail empty when the port has no USB', () => {
    expect(baselineEvents(CONTROLLER, 7)[0]?.detail).toBeNull();
  });
});
