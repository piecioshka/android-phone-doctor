import { describe, expect, it } from 'vitest';
import { formatBytes, formatDateTime, formatDuration } from './format';

describe('formatDateTime', () => {
  it('formats local time as YYYY-MM-DD HH:mm', () => {
    const at = new Date(2026, 10, 8, 9, 5, 30).getTime();
    expect(formatDateTime(at)).toBe('2026-11-08 09:05');
  });
});

describe('formatDuration', () => {
  it('formats seconds', () => {
    expect(formatDuration(45_000)).toBe('45 s');
  });

  it('formats minutes and seconds', () => {
    expect(formatDuration(465_000)).toBe('7 min 45 s');
  });

  it('formats hours and minutes', () => {
    expect(formatDuration(3_900_000)).toBe('1 h 5 min');
  });
});

describe('formatBytes', () => {
  it('uses decimal gigabytes like the phone maker does', () => {
    expect(formatBytes(64_000_000_000)).toBe('64.0 GB');
    expect(formatBytes(500_000_000)).toBe('0.5 GB');
  });
});
