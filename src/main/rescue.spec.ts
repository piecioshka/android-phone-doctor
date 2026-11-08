import { describe, expect, it, vi } from 'vitest';
import type { PhoneState } from '../shared/types';
import { RescueMode } from './rescue';

function usb(mtpAvailable: boolean): { state: PhoneState } {
  return {
    state: {
      kind: 'usb',
      port: 'Port-USB-C@1',
      device: {
        vendorId: 1,
        productId: 2,
        name: 'Phone',
        modeKey: 'mode.android',
        interfaces: [],
        adbEnabled: false,
        mtpAvailable,
      },
    },
  };
}

function setup(copying = false) {
  const start = vi.fn();
  const rescue = new RescueMode({
    start,
    isCopying: () => copying,
    destination: () => '/dest',
    roots: ['DCIM', 'Pictures'],
  });
  return { rescue, start };
}

describe('RescueMode', () => {
  it('is off at app start and never starts a job', () => {
    const { rescue, start } = setup();

    rescue.handleSnapshot(usb(true));

    expect(rescue.isEnabled()).toBe(false);
    expect(start).not.toHaveBeenCalled();
  });

  it('starts one copy-only job on the next snapshot with MTP', () => {
    const { rescue, start } = setup();
    rescue.setEnabled(true);

    rescue.handleSnapshot(usb(false));
    rescue.handleSnapshot({ state: { kind: 'none' } });
    expect(start).not.toHaveBeenCalled();

    rescue.handleSnapshot(usb(true));
    expect(start).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledWith({
      destination: '/dest',
      roots: ['DCIM', 'Pictures'],
    });
  });

  it('starts right after being enabled when fed the current snapshot', () => {
    const { rescue, start } = setup();

    rescue.setEnabled(true);
    rescue.handleSnapshot(usb(true));

    expect(start).toHaveBeenCalledTimes(1);
  });

  it('never starts twice for one job', () => {
    const { rescue, start } = setup();
    rescue.setEnabled(true);

    rescue.handleSnapshot(usb(true));
    rescue.handleSnapshot(usb(true));
    rescue.handleSnapshot(usb(true));

    expect(start).toHaveBeenCalledTimes(1);
  });

  it('arms again after being turned off and on', () => {
    const { rescue, start } = setup();
    rescue.setEnabled(true);
    rescue.handleSnapshot(usb(true));

    rescue.setEnabled(false);
    rescue.handleSnapshot(usb(true));
    rescue.setEnabled(true);
    rescue.handleSnapshot(usb(true));

    expect(start).toHaveBeenCalledTimes(2);
  });

  it('waits while another job holds the phone', () => {
    const { rescue, start } = setup(true);
    rescue.setEnabled(true);

    rescue.handleSnapshot(usb(true));

    expect(start).not.toHaveBeenCalled();
  });

  it('starts nothing without a destination', () => {
    const start = vi.fn();
    const rescue = new RescueMode({
      start,
      isCopying: () => false,
      destination: () => null,
      roots: ['DCIM'],
    });
    rescue.setEnabled(true);

    rescue.handleSnapshot(usb(true));

    expect(start).not.toHaveBeenCalled();
  });
});
