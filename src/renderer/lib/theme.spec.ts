import { describe, expect, it } from 'vitest';
import { isTheme } from './theme';

describe('isTheme', () => {
  it('accepts the known themes', () => {
    expect(isTheme('dark')).toBe(true);
    expect(isTheme('monokai')).toBe(true);
  });

  it('rejects anything else, so a stale value falls back to the default', () => {
    expect(isTheme('light')).toBe(false);
    expect(isTheme(null)).toBe(false);
  });
});
