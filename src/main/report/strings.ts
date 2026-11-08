import { en } from '../../renderer/i18n/en';
import { pl, type TranslationKey } from '../../renderer/i18n/pl';
import type { ReportLang } from '../../shared/report';

export type ReportT = (
  key: TranslationKey,
  params?: Record<string, string | number>,
) => string;

/** Dictionary data only; no React from the renderer is pulled in. */
export function makeT(lang: ReportLang): ReportT {
  const dictionary: Record<TranslationKey, string> = lang === 'pl' ? pl : en;
  return (key, params = {}) =>
    dictionary[key].replace(/\{(\w+)\}/g, (whole, name: string) =>
      name in params ? String(params[name]) : whole,
    );
}

export function isKey(value: string): value is TranslationKey {
  return Object.hasOwn(pl, value);
}
