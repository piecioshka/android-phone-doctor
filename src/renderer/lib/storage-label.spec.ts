import { describe, expect, it } from 'vitest';
import { translate, type Translate } from '../i18n';
import { storageLabel } from './storage-label';

const pl: Translate = (key, params) => translate('pl', key, params);
const en: Translate = (key, params) => translate('en', key, params);

describe('storageLabel', () => {
  it('translates the names Android reports for the built-in storage', () => {
    expect(storageLabel('Internal storage', pl)).toBe('Pamięć wewnętrzna');
    expect(storageLabel('Internal shared storage', pl)).toBe(
      'Pamięć wewnętrzna',
    );
    expect(storageLabel('Phone', pl)).toBe('Pamięć wewnętrzna');
  });

  it('translates the memory card', () => {
    expect(storageLabel('SD card', pl)).toBe('Karta SD');
    expect(storageLabel(' Card ', pl)).toBe('Karta SD');
  });

  it('keeps English names in English', () => {
    expect(storageLabel('Internal shared storage', en)).toBe(
      'Internal storage',
    );
  });

  it('leaves unknown names as the phone gave them', () => {
    expect(storageLabel('Samsung T7', pl)).toBe('Samsung T7');
    expect(storageLabel('constructor', pl)).toBe('constructor');
  });
});
