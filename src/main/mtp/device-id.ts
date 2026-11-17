import { createHash } from 'node:crypto';
import type { UsbDevice } from '../../shared/types';

const SERIAL_HASH_CHARS = 8;

function hex4(value: number): string {
  return value.toString(16).padStart(4, '0');
}

/**
 * Stable and filesystem-safe name for one phone. The serial only enters as a
 * short hash, so the folder name does not reveal it.
 */
/** What every phone of one make and product shares: the two USB ids. */
export function deviceBase(vendorId: number, productId: number): string {
  return `${hex4(vendorId)}-${hex4(productId)}`;
}

export function deviceId(device: UsbDevice): string {
  const base = deviceBase(device.vendorId, device.productId);
  if (device.serial === undefined || device.serial === '') {
    return base;
  }
  const hash = createHash('sha256').update(device.serial).digest('hex');
  return `${base}-${hash.slice(0, SERIAL_HASH_CHARS)}`;
}
