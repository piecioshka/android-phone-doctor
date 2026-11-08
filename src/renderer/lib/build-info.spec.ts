import { describe, expect, it } from 'vitest';
import { formatBuild } from './build-info';

describe('formatBuild', () => {
  it('shows the commit and its date', () => {
    const seconds = new Date(2026, 10, 8, 18, 25).getTime() / 1000;
    expect(formatBuild('6839059', seconds)).toBe('6839059 (2026-11-08 18:25)');
  });

  it('shows only the commit when the date is unknown', () => {
    expect(formatBuild('unknown', 0)).toBe('unknown');
  });
});
