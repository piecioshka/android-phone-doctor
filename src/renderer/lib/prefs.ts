import { detectLang, isLang, LANG_STORAGE_KEY, type Lang } from '../i18n';
import { isTheme, systemTheme, THEME_STORAGE_KEY, type Theme } from './theme';

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable; the preference then lasts for this run only.
  }
}

export function loadTheme(): Theme {
  const stored = readStored(THEME_STORAGE_KEY);
  return isTheme(stored)
    ? stored
    : systemTheme(matchMedia('(prefers-color-scheme: dark)').matches);
}

export function saveTheme(theme: Theme): void {
  writeStored(THEME_STORAGE_KEY, theme);
}

export function loadLang(): Lang {
  const stored = readStored(LANG_STORAGE_KEY);
  return isLang(stored) ? stored : detectLang(navigator.language);
}

export function saveLang(lang: Lang): void {
  writeStored(LANG_STORAGE_KEY, lang);
}
