export type Theme = 'light' | 'dark';

export const THEMES: readonly Theme[] = ['light', 'dark'];
export const THEME_STORAGE_KEY = 'phone-doctor:theme';

export function isTheme(value: string | null): value is Theme {
  return THEMES.some((theme) => theme === value);
}

/** Without a stored choice the app follows the system appearance. */
export function systemTheme(prefersDark: boolean): Theme {
  return prefersDark ? 'dark' : 'light';
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}
