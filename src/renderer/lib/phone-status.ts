import type { AdbAvailability } from '../../shared/adb';
import type { CopyJobState } from '../../shared/files';
import type { PortSnapshot, UsbDevice } from '../../shared/types';
import { ANDROID_VENDORS } from '../../shared/vendors';
import type { Translate, TranslationKey } from '../i18n';

/** Maker and model, without saying the maker twice when the model starts with it. */
function withModel(maker: string | undefined, model: string | null): string {
  if (model === null) {
    return maker ?? '';
  }
  const repeats =
    maker === undefined || model.toLowerCase().startsWith(maker.toLowerCase());
  return repeats ? model : `${maker} ${model}`;
}

/** Maker and model when known, otherwise what the phone calls itself on USB. */
function phoneName(device: UsbDevice, model: string | null): string {
  const name = withModel(ANDROID_VENDORS.get(device.vendorId), model);
  return name === '' ? device.name : name;
}

/** A port without a USB connection still tells the maker, and so a known model. */
function controllerStatus(
  vendorId: number,
  model: string | null,
  t: Translate,
): string {
  const name = withModel(ANDROID_VENDORS.get(vendorId), model);
  return name === ''
    ? t('status.controller')
    : t('status.controllerNamed', { name });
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

/**
 * An ADB interface on USB means USB debugging is on. Developer options alone
 * change nothing on USB, so they cannot be seen from the Mac.
 */
function debuggingKey(
  device: UsbDevice,
  adb: AdbAvailability | null,
): TranslationKey {
  if (!device.adbEnabled) {
    return 'status.debuggingOff';
  }
  return adb === 'unauthorized'
    ? 'status.debuggingWaiting'
    : 'status.debuggingOn';
}

export interface PhoneStatusInput {
  snapshot: PortSnapshot | null;
  job: CopyJobState | null;
  /** The model the phone gave over MTP, now or earlier. */
  model: string | null;
  /** What adb says about the phone; null until the backend answered. */
  adb: AdbAvailability | null;
}

/** The one-line connection status shown in the top bar. */
export function phoneStatus(input: PhoneStatusInput, t: Translate): string {
  const { snapshot, job, model, adb } = input;
  const state = snapshot?.state ?? { kind: 'none' };
  if (state.kind === 'usb') {
    const phone = t('status.usb', { name: phoneName(state.device, model) });
    const transfer = t(transferKey(state.device, job));
    return `${phone}, ${transfer}, ${t(debuggingKey(state.device, adb))}`;
  }
  if (state.kind === 'controller-only') {
    return controllerStatus(state.vendorId, model, t);
  }
  return t(state.kind === 'unknown-device' ? 'status.unknown' : 'status.none');
}
