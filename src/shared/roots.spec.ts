import { describe, expect, it } from 'vitest';
import { normalizeRoots, sanitizeRoots } from './roots';

describe('normalizeRoots', () => {
  it('keeps only the parent when a folder and its child are both selected', () => {
    expect(normalizeRoots(['DCIM/Camera', 'DCIM', 'Pictures'])).toEqual([
      'DCIM',
      'Pictures',
    ]);
  });

  it('does not treat a name prefix as a parent', () => {
    expect(normalizeRoots(['DCIM', 'DCIM2'])).toEqual(['DCIM', 'DCIM2']);
  });

  it('drops duplicates', () => {
    expect(normalizeRoots(['A/B', 'A/B'])).toEqual(['A/B']);
  });
});

describe('sanitizeRoots', () => {
  it('cleans slashes and normalizes overlapping roots', () => {
    expect(sanitizeRoots(['/DCIM/', 'DCIM//Camera'])).toEqual(['DCIM']);
  });

  it('rejects traversal, empty lists and non-strings', () => {
    expect(sanitizeRoots(['DCIM/../x'])).toBeNull();
    expect(sanitizeRoots([])).toBeNull();
    expect(sanitizeRoots(['DCIM', 3])).toBeNull();
    expect(sanitizeRoots('DCIM')).toBeNull();
    expect(sanitizeRoots([''])).toBeNull();
    expect(sanitizeRoots(['a\0b'])).toBeNull();
  });
});
