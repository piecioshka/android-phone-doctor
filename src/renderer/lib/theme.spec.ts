import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isTheme, systemTheme, THEMES } from './theme';

describe('isTheme', () => {
  it('accepts only light and dark', () => {
    expect(isTheme('light')).toBe(true);
    expect(isTheme('dark')).toBe(true);
  });

  it('rejects anything else, so a stale theme falls back to the system', () => {
    expect(isTheme('monokai')).toBe(false);
    expect(isTheme(null)).toBe(false);
  });
});

describe('systemTheme', () => {
  it('follows the system appearance', () => {
    expect(systemTheme(true)).toBe('dark');
    expect(systemTheme(false)).toBe('light');
  });
});

describe('palette', () => {
  const palette = readFileSync(
    join(__dirname, '..', 'styles', 'palette.css'),
    'utf8',
  );

  it('has colors for the light theme and no other named theme', () => {
    expect(palette).toContain(`[data-theme='light']`);
    const named = [...palette.matchAll(/\[data-theme='([^']+)'\]/g)].map(
      (match) => match[1],
    );
    expect(named.every((name) => THEMES.some((theme) => theme === name))).toBe(
      true,
    );
  });
});
