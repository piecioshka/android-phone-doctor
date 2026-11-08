import { createContext, useContext } from 'react';
import { en } from './en';
import { pl, type TranslationKey } from './pl';

export type Lang = 'pl' | 'en';
export type { TranslationKey };

export const LANG_STORAGE_KEY = 'phone-doctor:lang';

const DICTIONARIES: Record<Lang, Record<TranslationKey, string>> = { pl, en };

export type Translate = (
  key: TranslationKey,
  params?: Record<string, string | number>,
) => string;

export function isLang(value: unknown): value is Lang {
  return value === 'pl' || value === 'en';
}

export function detectLang(language: string): Lang {
  return language.toLowerCase().startsWith('pl') ? 'pl' : 'en';
}

export function translate(
  lang: Lang,
  key: TranslationKey,
  params: Record<string, string | number> = {},
): string {
  const template = DICTIONARIES[lang][key];
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );
}

export const LangContext = createContext<Lang>('en');

export function useLang(): Lang {
  return useContext(LangContext);
}

export function useT(): Translate {
  const lang = useContext(LangContext);
  return (key, params) => translate(lang, key, params);
}

export function isTranslationKey(value: string): value is TranslationKey {
  return Object.hasOwn(pl, value);
}
