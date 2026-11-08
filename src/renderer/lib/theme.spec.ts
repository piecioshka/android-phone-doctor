import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isTheme, THEME_NAMES, THEMES } from './theme';

describe('isTheme', () => {
  it('accepts the known themes', () => {
    expect(isTheme('dark')).toBe(true);
    expect(isTheme('monokai')).toBe(true);
    expect(isTheme('tokyoNight')).toBe(true);
  });

  it('rejects anything else, so a stale value falls back to the default', () => {
    expect(isTheme('light')).toBe(false);
    expect(isTheme(null)).toBe(false);
  });
});

describe('THEMES', () => {
  const palette = readFileSync(
    join(__dirname, '..', 'styles', 'palette.css'),
    'utf8',
  );

  it('lists every named theme once, with the default first', () => {
    expect(THEMES[0]).toBe('dark');
    expect([...THEMES.slice(1)].sort()).toEqual(
      Object.keys(THEME_NAMES).sort(),
    );
    expect(new Set(THEMES).size).toBe(THEMES.length);
  });

  it('has colors for every theme', () => {
    const missing = THEMES.filter(
      (theme) => !palette.includes(`[data-theme='${theme}']`),
    );
    expect(missing).toEqual([]);
  });
});
