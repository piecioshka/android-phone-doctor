/** Move needs ten minutes of uninterrupted USB before it may delete anything. */
export const MIN_STABLE_USB_MS = 600_000;

export interface MoveAvailabilityInput {
  enabled: boolean;
  stableUsbMs: number;
}

export interface MoveAvailability {
  allowed: boolean;
  reasonKey: string | null;
}

export function moveAvailability(
  input: MoveAvailabilityInput,
): MoveAvailability {
  if (!input.enabled) {
    return { allowed: false, reasonKey: 'move.disabled' };
  }
  if (input.stableUsbMs < MIN_STABLE_USB_MS) {
    return { allowed: false, reasonKey: 'move.needsStableUsb' };
  }
  return { allowed: true, reasonKey: null };
}
