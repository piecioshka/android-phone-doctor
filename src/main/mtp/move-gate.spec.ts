import { describe, expect, it } from 'vitest';
import { moveAvailability } from './move-gate';

describe('moveAvailability', () => {
  it('is never allowed while the feature is disabled', () => {
    const result = moveAvailability({ enabled: false, stableUsbMs: 9e9 });

    expect(result).toEqual({ allowed: false, reasonKey: 'move.disabled' });
  });

  it('needs at least 600000 ms of stable USB', () => {
    const short = moveAvailability({ enabled: true, stableUsbMs: 599_999 });
    const enough = moveAvailability({ enabled: true, stableUsbMs: 600_000 });

    expect(short).toEqual({ allowed: false, reasonKey: 'move.needsStableUsb' });
    expect(enough).toEqual({ allowed: true, reasonKey: null });
  });
});
