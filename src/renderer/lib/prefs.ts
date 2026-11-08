import { detectLang, isLang, LANG_STORAGE_KEY, type Lang } from '../i18n';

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

export function loadLang(): Lang {
  const stored = readStored(LANG_STORAGE_KEY);
  return isLang(stored) ? stored : detectLang(navigator.language);
}

export function saveLang(lang: Lang): void {
  writeStored(LANG_STORAGE_KEY, lang);
}
