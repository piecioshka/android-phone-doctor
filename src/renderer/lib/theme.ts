export type Theme =
  | 'dark'
  | 'catppuccinMocha'
  | 'darcula'
  | 'dracula'
  | 'ember'
  | 'forest'
  | 'graphite'
  | 'gruvboxDark'
  | 'midnight'
  | 'monokaiPro'
  | 'monokaiProOctagon'
  | 'monokaiProRistretto'
  | 'monokaiProSpectrum'
  | 'monokaiProMachine'
  | 'monokaiProLight'
  | 'monokaiProLightSun'
  | 'monokai'
  | 'nord'
  | 'oneDark'
  | 'plum'
  | 'solarizedDark'
  | 'tokyoNight';

/** Proper names, the same in every language; only `dark` is translated. */
export const THEME_NAMES: Record<Exclude<Theme, 'dark'>, string> = {
  catppuccinMocha: 'Catppuccin Mocha',
  darcula: 'Darcula',
  dracula: 'Dracula',
  ember: 'Ember',
  forest: 'Forest',
  graphite: 'Graphite',
  gruvboxDark: 'Gruvbox Dark',
  midnight: 'Midnight',
  monokaiPro: 'Monokai Pro',
  monokaiProOctagon: 'Monokai Pro (Filter Octagon)',
  monokaiProRistretto: 'Monokai Pro (Filter Ristretto)',
  monokaiProSpectrum: 'Monokai Pro (Filter Spectrum)',
  monokaiProMachine: 'Monokai Pro (Filter Machine)',
  monokaiProLight: 'Monokai Pro Light',
  monokaiProLightSun: 'Monokai Pro Light (Filter Sun)',
  monokai: 'Monokai Classic',
  nord: 'Nord',
  oneDark: 'One Dark',
  plum: 'Plum',
  solarizedDark: 'Solarized Dark',
  tokyoNight: 'Tokyo Night',
};

export const THEMES: readonly Theme[] = [
  'dark',
  'catppuccinMocha',
  'darcula',
  'dracula',
  'ember',
  'forest',
  'graphite',
  'gruvboxDark',
  'midnight',
  'monokaiPro',
  'monokaiProOctagon',
  'monokaiProRistretto',
  'monokaiProSpectrum',
  'monokaiProMachine',
  'monokaiProLight',
  'monokaiProLightSun',
  'monokai',
  'nord',
  'oneDark',
  'plum',
  'solarizedDark',
  'tokyoNight',
];
export const DEFAULT_THEME: Theme = 'dark';
export const THEME_STORAGE_KEY = 'phone-doctor:theme';

export function isTheme(value: string | null): value is Theme {
  return THEMES.some((theme) => theme === value);
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}
