import { describe, expect, it } from 'vitest';
import { en } from './en';
import { pl } from './pl';

const EN_DASH = String.fromCodePoint(0x2013);
const EM_DASH = String.fromCodePoint(0x2014);

describe('translations', () => {
  it('has identical keys in pl and en', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(pl).sort());
  });

  it('never uses en or em dashes', () => {
    const values = [...Object.values(pl), ...Object.values(en)];
    const offenders = values.filter(
      (value) => value.includes(EN_DASH) || value.includes(EM_DASH),
    );
    expect(offenders).toEqual([]);
  });

  it('has no empty values', () => {
    const values = [...Object.values(pl), ...Object.values(en)];
    expect(values.filter((value) => value.trim() === '')).toEqual([]);
  });
});
