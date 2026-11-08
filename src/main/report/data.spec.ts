import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EMPTY_ADB_STATE } from '../../shared/adb';
import { buildReportData, serialValues } from './data';

describe('serialValues', () => {
  it('collects serial-like properties and skips empty ones', () => {
    const text = [
      '[ro.serialno]: [R58M12ABCDE]',
      '[ro.boot.serialno]: [R58M12ABCDE]',
      '[ro.boot.em.did]: [ZZ]',
      '[ro.hardware.serial]: []',
      '[ro.product.model]: [SM-A536B]',
    ].join('\n');
    expect(serialValues(text)).toEqual(['R58M12ABCDE', 'R58M12ABCDE']);
  });
});

describe('buildReportData', () => {
  it('lists identifiers and keeps paths out of the data', () => {
    const root = join(process.cwd(), 'tmp', 'report-spec');
    mkdirSync(root, { recursive: true });
    const base = mkdtempSync(join(root, 'run-'));
    const dir = join(base, '2026-11-08-101500');
    mkdirSync(dir);
    writeFileSync(join(dir, '05-getprop.txt'), '[ro.serialno]: [SER123]\n');
    const data = buildReportData({
      now: 1,
      events: [],
      verdict: { key: 'no-phone', params: {}, certainty: 'observed' },
      snapshot: {
        state: {
          kind: 'usb',
          port: null,
          device: {
            vendorId: 1,
            productId: 2,
            name: 'Phone',
            modeKey: 'mode.android',
            interfaces: [],
            adbEnabled: true,
            mtpAvailable: true,
            serial: 'USBSER',
          },
        },
        ports: [],
        observedAt: 1,
      },
      adb: {
        ...EMPTY_ADB_STATE,
        accounts: [{ name: 'a@b.pl', type: 'com.google' }],
      },
      capturesDir: base,
    });
    expect(data.identifiers.sort()).toEqual(['SER123', 'USBSER', 'a@b.pl']);
    expect(data.capture?.id).toBe('2026-11-08-101500');
    expect(JSON.stringify(data)).not.toContain(base);
  });
});
