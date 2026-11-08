import type { TransferMode } from '../../shared/files';
import { detectLang, isLang, LANG_STORAGE_KEY, type Lang } from '../i18n';

export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'phone-doctor:theme';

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

export function loadTheme(): Theme {
  const stored = readStored(THEME_STORAGE_KEY);
  if (stored === 'light' || stored === 'dark') {
    return stored;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export function saveLang(lang: Lang): void {
  writeStored(LANG_STORAGE_KEY, lang);
}

export function saveTheme(theme: Theme): void {
  writeStored(THEME_STORAGE_KEY, theme);
}

export const MODE_STORAGE_KEY = 'phone-doctor:transfer-mode';

/** Copy is the default; Move is only offered when the backend allows it. */
export function loadTransferMode(): TransferMode {
  return readStored(MODE_STORAGE_KEY) === 'move' ? 'move' : 'copy';
}

export function saveTransferMode(mode: TransferMode): void {
  writeStored(MODE_STORAGE_KEY, mode);
}
