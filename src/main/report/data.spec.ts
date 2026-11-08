import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EMPTY_ADB_STATE,
  type AdbState,
  type LastKnownAdb,
} from '../../shared/adb';
import type { PortSnapshot } from '../../shared/types';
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
  const NO_PHONE: PortSnapshot = {
    state: { kind: 'none' },
    ports: [],
    observedAt: 1,
  };
  const LAST_KNOWN: LastKnownAdb = {
    serial: 'ADBSER',
    props: { manufacturer: 'samsung', model: 'SM-A536B', android: '14' },
    battery: {
      level: 40,
      voltageMv: null,
      temperatureC: null,
      health: null,
      status: null,
      cycleCount: null,
    },
    accounts: [{ name: 'old@b.pl', type: 'com.google' }],
    readAt: 12_345,
  };

  function reportFor(adb: AdbState, knownIdentifiers: string[] = []) {
    return buildReportData({
      now: 1,
      events: [],
      verdict: { key: 'no-phone', params: {}, certainty: 'observed' },
      snapshot: NO_PHONE,
      adb,
      capturesDir: join(process.cwd(), 'tmp', 'report-spec', 'no-such-dir'),
      knownIdentifiers,
    });
  }

  it('falls back to last known values and says when they were read', () => {
    const data = reportFor({ ...EMPTY_ADB_STATE, lastKnown: LAST_KNOWN });

    expect(data.phone.adb?.model).toBe('SM-A536B');
    expect(data.battery?.level).toBe(40);
    expect(data.accounts).toHaveLength(1);
    expect(data.lastKnownAt).toEqual({
      props: 12_345,
      battery: 12_345,
      accounts: 12_345,
    });
  });

  it('redacts identifiers from the last known data and earlier phones', () => {
    const data = reportFor({ ...EMPTY_ADB_STATE, lastKnown: LAST_KNOWN }, [
      'FORMER',
    ]);

    expect(data.identifiers).toEqual(
      expect.arrayContaining(['old@b.pl', 'ADBSER', 'FORMER']),
    );
  });

  it('marks nothing as last known when the values are live', () => {
    const data = reportFor({
      ...EMPTY_ADB_STATE,
      props: LAST_KNOWN.props,
      lastKnown: LAST_KNOWN,
    });

    expect(data.lastKnownAt.props).toBeNull();
  });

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
      knownIdentifiers: [],
    });
    expect(data.identifiers.sort()).toEqual(['SER123', 'USBSER', 'a@b.pl']);
    expect(data.capture?.id).toBe('2026-11-08-101500');
    expect(JSON.stringify(data)).not.toContain(base);
  });
});
