import { ANDROID_VENDORS } from '../../shared/vendors';

export interface UsbMode {
  vendorId: number;
  productId: number;
  modeKey: string;
}

/** Known phone modes, including recovery and emergency modes. */
export const USB_MODES: readonly UsbMode[] = [
  { vendorId: 0x04e8, productId: 0x6860, modeKey: 'mode.samsungAndroid' },
  { vendorId: 0x04e8, productId: 0x685d, modeKey: 'mode.samsungDownload' },
  { vendorId: 0x04e8, productId: 0x1234, modeKey: 'mode.exynosEmergency' },
  { vendorId: 0x05c6, productId: 0x9008, modeKey: 'mode.qualcommEdl' },
  { vendorId: 0x0e8d, productId: 0x0003, modeKey: 'mode.mediatekBrom' },
  { vendorId: 0x0e8d, productId: 0x2000, modeKey: 'mode.mediatekPreloader' },
  { vendorId: 0x18d1, productId: 0xd00d, modeKey: 'mode.fastboot' },
];

export const MODE_KEY_ANDROID = 'mode.android';
export const MODE_KEY_UNKNOWN = 'mode.unknown';

function findMode(vendorId: number, productId: number): UsbMode | undefined {
  return USB_MODES.find(
    (mode) => mode.vendorId === vendorId && mode.productId === productId,
  );
}

export function isKnownPhoneMode(vendorId: number, productId: number): boolean {
  return findMode(vendorId, productId) !== undefined;
}

export function isAndroidVendor(vendorId: number | null): boolean {
  return vendorId !== null && ANDROID_VENDORS.has(vendorId);
}

export function modeKeyFor(vendorId: number, productId: number): string {
  const mode = findMode(vendorId, productId);
  if (mode) {
    return mode.modeKey;
  }
  return ANDROID_VENDORS.has(vendorId) ? MODE_KEY_ANDROID : MODE_KEY_UNKNOWN;
}
