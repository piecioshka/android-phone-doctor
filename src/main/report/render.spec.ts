import { describe, expect, it } from 'vitest';
import type { ReportData } from '../../shared/report';
import { renderReportHtml } from './render';

const EMAIL = 'someone@example.com';
const SERIAL = 'R58M12ABCDE';
const PROP_SERIAL = 'ZX1G22PROPSER';

function sample(overrides: Partial<ReportData> = {}): ReportData {
  return {
    generatedAt: Date.UTC(2026, 10, 8, 12, 0),
    verdict: {
      key: 'restart-loop',
      params: { sessions: 4, medianSeconds: 45 },
      certainty: 'possible',
    },
    eventCount: 12,
    sessions: [
      {
        startedAt: 1_000_000,
        endedAt: 1_045_000,
        durationMs: 45_000,
        endedBy: 'usb-down',
      },
      { startedAt: 2_000_000, endedAt: null, durationMs: null, endedBy: null },
    ],
    phone: {
      stateKind: 'usb',
      usbName: 'Phone',
      modeKey: 'mode.android',
      adbEnabled: true,
      mtpAvailable: true,
      usbSerial: SERIAL,
      adb: { manufacturer: 'samsung', model: 'SM-A536B', android: '14' },
    },
    ports: [
      {
        name: 'Port-USB-C@1',
        connected: true,
        usbActive: true,
        authorization: 'Authorized',
        accessoryProfile: 'Ask for New Accessories',
      },
    ],
    battery: {
      level: 51,
      voltageMv: 4120,
      temperatureC: 31.5,
      health: 2,
      status: 3,
      cycleCount: null,
    },
    accounts: [{ name: EMAIL, type: 'com.google' }],
    capture: {
      id: '2026-11-08-101500',
      findings: [
        {
          pattern: 'kernel-panic',
          key: 'finding.kernel-panic',
          line: `Kernel panic - not syncing, serial ${PROP_SERIAL}`,
          certainty: 'possible',
        },
      ],
    },
    identifiers: [SERIAL, EMAIL, PROP_SERIAL],
    lastKnownAt: { props: null, battery: null, accounts: null },
    ...overrides,
  };
}

describe('renderReportHtml', () => {
  it('hides every identifier unless asked to include them', () => {
    const html = renderReportHtml(sample(), {
      includeIdentifiers: false,
      lang: 'en',
    });
    expect(html).not.toContain(EMAIL);
    expect(html).not.toContain(SERIAL);
    expect(html).not.toContain(PROP_SERIAL);
    expect(html).toContain('Kernel panic');
  });

  it('includes identifiers when asked to', () => {
    const html = renderReportHtml(sample(), {
      includeIdentifiers: true,
      lang: 'en',
    });
    expect(html).toContain(EMAIL);
    expect(html).toContain(SERIAL);
    expect(html).toContain(PROP_SERIAL);
  });

  it('escapes values', () => {
    const html = renderReportHtml(
      sample({
        accounts: [{ name: '<script>alert(1)</script>', type: 'x&y' }],
      }),
      { includeIdentifiers: true, lang: 'en' },
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('x&amp;y');
  });

  it('never contains a filesystem path', () => {
    const html = renderReportHtml(
      sample({
        capture: {
          id: '2026-11-08-101500',
          findings: [
            {
              pattern: 'watchdog',
              key: 'finding.watchdog',
              line: 'saved to /Users/jan/Library/x.log',
              certainty: 'possible',
            },
          ],
        },
      }),
      { includeIdentifiers: true, lang: 'en' },
    );
    expect(html).not.toMatch(/\/Users\//);
    expect(html).not.toMatch(/\/home\//);
    const footer = /<footer[^>]*>(.*?)<\/footer>/s.exec(html)?.[1] ?? '';
    expect(footer).not.toBe('');
    expect(footer).not.toContain('/');
  });

  it('follows the language and keeps sources', () => {
    const html = renderReportHtml(sample(), {
      includeIdentifiers: false,
      lang: 'pl',
    });
    expect(html).toContain('lang="pl"');
    expect(html).toContain('Raport');
    expect(html).toContain('ADB');
    expect(html).toContain('ioreg');
  });

  it('says what is missing instead of inventing it', () => {
    const html = renderReportHtml(
      sample({ battery: null, accounts: null, capture: null }),
      { includeIdentifiers: false, lang: 'en' },
    );
    expect(html).toContain('requires ADB');
  });

  it('declares a content security policy without scripts', () => {
    const html = renderReportHtml(sample(), {
      includeIdentifiers: false,
      lang: 'en',
    });
    expect(html).toContain("default-src 'none'");
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/ style="/);
  });
});

describe('last known values', () => {
  const AT = new Date(2026, 10, 8, 9, 5).getTime();

  it('marks each section that shows an older reading', () => {
    const html = renderReportHtml(
      sample({ lastKnownAt: { props: AT, battery: AT, accounts: AT } }),
      { includeIdentifiers: false, lang: 'en' },
    );
    expect(html.match(/Last known, read 2026-11-08 09:05/g)).toHaveLength(3);
  });

  it('says nothing about live readings', () => {
    const html = renderReportHtml(sample(), {
      includeIdentifiers: false,
      lang: 'en',
    });
    expect(html).not.toContain('Last known');
  });
});
