import { describe, expect, it } from 'vitest';
import type { UsbDevice } from '../../shared/types';
import { deviceId } from './device-id';

function device(serial?: string): UsbDevice {
  return {
    vendorId: 0x04e8,
    productId: 0x6860,
    name: 'Phone',
    modeKey: 'mode.android',
    interfaces: [],
    adbEnabled: false,
    mtpAvailable: true,
    ...(serial === undefined ? {} : { serial }),
  };
}

describe('deviceId', () => {
  it('is vendor and product in hex without a serial', () => {
    expect(deviceId(device())).toBe('04e8-6860');
  });

  it('adds a short hash of the serial, never the serial itself', () => {
    const id = deviceId(device('R58M123ABC'));

    expect(id).toMatch(/^04e8-6860-[0-9a-f]{8}$/);
    expect(id).not.toContain('R58M123ABC');
    expect(deviceId(device('R58M123ABC'))).toBe(id);
    expect(deviceId(device('OTHER'))).not.toBe(id);
  });

  it('ignores an empty serial', () => {
    expect(deviceId(device(''))).toBe('04e8-6860');
  });
});
