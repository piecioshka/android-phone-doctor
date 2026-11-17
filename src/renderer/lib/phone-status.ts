import type { CopyJobState } from '../../shared/files';
import type { PortSnapshot, UsbDevice } from '../../shared/types';
import { ANDROID_VENDORS } from '../../shared/vendors';
import type { Translate, TranslationKey } from '../i18n';

/** The maker when the vendor id is known, otherwise what the phone calls itself. */
function phoneName(device: UsbDevice): string {
  return ANDROID_VENDORS.get(device.vendorId) ?? device.name;
}

/**
 * An MTP interface only says the phone offers file transfer. A copy that waits
 * for the unlock is the one sign that the phone has not allowed it yet.
 */
function transferKey(
  device: UsbDevice,
  job: CopyJobState | null,
): TranslationKey {
  if (!device.mtpAvailable) {
    return 'status.transferOff';
  }
  return job?.status === 'needs-unlock'
    ? 'status.transferWaiting'
    : 'status.transferOn';
}

/** The one-line connection status shown in the top bar. */
export function phoneStatus(
  snapshot: PortSnapshot | null,
  job: CopyJobState | null,
  t: Translate,
): string {
  const state = snapshot?.state ?? { kind: 'none' };
  if (state.kind === 'usb') {
    const phone = t('status.usb', { name: phoneName(state.device) });
    return `${phone}, ${t(transferKey(state.device, job))}`;
  }
  if (state.kind === 'controller-only') {
    return t('status.controller');
  }
  return t(state.kind === 'unknown-device' ? 'status.unknown' : 'status.none');
}
