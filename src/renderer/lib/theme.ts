export type Theme = 'dark' | 'monokai';

export const THEMES: readonly Theme[] = ['dark', 'monokai'];
export const DEFAULT_THEME: Theme = 'dark';
export const THEME_STORAGE_KEY = 'phone-doctor:theme';

export function isTheme(value: string | null): value is Theme {
  return THEMES.some((theme) => theme === value);
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}
