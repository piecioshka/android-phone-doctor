import { describe, expect, it } from 'vitest';
import { explainLog } from './log-patterns';

describe('explainLog', () => {
  it('matches the known patterns and keeps the matched line', () => {
    const text = [
      '<6>[ 12.3] some noise',
      '<0>[ 99.9] Kernel panic - not syncing: Fatal exception',
      'E thermal_core: thermal shutdown triggered by cpu0',
      'I watchdog: BUG: soft lockup - CPU#3 stuck',
      'W ShutdownThread: low battery shutdown, level 0',
    ].join('\n');
    const findings = explainLog(text);
    expect(findings.map((finding) => finding.pattern)).toEqual([
      'kernel-panic',
      'thermal-shutdown',
      'watchdog',
      'low-battery-shutdown',
    ]);
    expect(findings[0]?.line).toContain('Kernel panic');
    for (const finding of findings) {
      expect(finding.certainty).toBe('possible');
      expect(finding.key).toBe(`finding.${finding.pattern}`);
    }
  });

  it('reports each pattern once, with the first line', () => {
    const findings = explainLog('BUG: soft lockup one\nBUG: soft lockup two');
    expect(findings).toHaveLength(1);
    expect(findings[0]?.line).toBe('BUG: soft lockup one');
  });

  it('ignores a plain Watchdog tag in a healthy log', () => {
    expect(
      explainLog(
        '11-08 10:00:00.000  1000  1234 I Watchdog: Checking heartbeat',
      ),
    ).toEqual([]);
  });

  it.each([
    'E Watchdog: *** WATCHDOG KILLING SYSTEM PROCESS: Blocked in handler',
    'I Watchdog: *** WATCHDOG KILLING SYSTEM PROCESS',
    '<3>[ 50.1] BUG: soft lockup - CPU#1 stuck for 22s',
    '<3>[ 50.1] watchdog: BUG: soft lockup - CPU#0 stuck',
  ])('finds the real watchdog signal: %s', (line) => {
    expect(explainLog(line).map((finding) => finding.pattern)).toEqual([
      'watchdog',
    ]);
  });

  it('can leave a pattern out', () => {
    expect(explainLog('BUG: soft lockup', ['watchdog'])).toEqual([]);
  });

  it('finds nothing in clean logs', () => {
    expect(explainLog('all good\nbattery ok')).toEqual([]);
    expect(explainLog('')).toEqual([]);
  });
});
