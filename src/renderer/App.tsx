import { useEffect, useState } from 'react';
import type { PortSnapshot } from '../shared/types';
import { ShortcutSheet } from './components/ShortcutSheet';
import { Sidebar, type TabId } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { LangContext, translate, type Lang, type TranslationKey } from './i18n';
import {
  loadLang,
  loadTheme,
  saveLang,
  saveTheme,
  type Theme,
} from './lib/prefs';
import { useBackend } from './lib/useBackend';
import { Files } from './views/Files';
import { Overview } from './views/Overview';
import { Placeholder } from './views/Placeholder';
import { Rescue } from './views/Rescue';
import { Timeline } from './views/Timeline';

const REPO_URL = 'https://github.com/piecioshka/help-android';
const IMPLEMENTED: readonly TabId[] = [
  'overview',
  'timeline',
  'files',
  'rescue',
];
const TEXT_INPUTS = ['INPUT', 'TEXTAREA', 'SELECT'];

function statusKey(snapshot: PortSnapshot | null): TranslationKey {
  const kind = snapshot?.state.kind ?? 'none';
  if (kind === 'usb') {
    return 'status.usb';
  }
  if (kind === 'controller-only') {
    return 'status.controller';
  }
  return kind === 'unknown-device' ? 'status.unknown' : 'status.none';
}

function useGlobalKeys(openSheet: () => void): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Tab') {
        event.preventDefault();
        return;
      }
      const target = event.target;
      const typing =
        target instanceof HTMLElement && TEXT_INPUTS.includes(target.tagName);
      if (event.key === '?' && !typing) {
        openSheet();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [openSheet]);
}

function useAppearance(lang: Lang, theme: Theme): void {
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.lang = lang;
  }, [theme, lang]);
}

export function App() {
  const [lang, setLang] = useState<Lang>(loadLang);
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [tab, setTab] = useState<TabId>('overview');
  const [sheetOpen, setSheetOpen] = useState(false);
  const backend = useBackend();
  useGlobalKeys(() => setSheetOpen(true));
  useAppearance(lang, theme);
  const toggleLang = (): void => {
    const next: Lang = lang === 'pl' ? 'en' : 'pl';
    saveLang(next);
    setLang(next);
  };
  const toggleTheme = (): void => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    saveTheme(next);
    setTheme(next);
  };
  return (
    <LangContext.Provider value={lang}>
      <div className="app">
        <Topbar
          status={translate(lang, statusKey(backend.snapshot))}
          connected={backend.snapshot?.state.kind === 'usb'}
          lang={lang}
          theme={theme}
          onToggleLang={toggleLang}
          onToggleTheme={toggleTheme}
          onOpenGithub={() => void window.phoneDoctor.openExternal(REPO_URL)}
        />
        <div className="body">
          <Sidebar active={tab} onSelect={setTab} />
          <main className="main">
            {tab === 'overview' ? (
              <Overview
                snapshot={backend.snapshot}
                verdict={backend.verdict}
                events={backend.events}
                now={Date.now()}
              />
            ) : null}
            {tab === 'timeline' ? (
              <Timeline events={backend.events} refresh={backend.refresh} />
            ) : null}
            {tab === 'files' ? <Files snapshot={backend.snapshot} /> : null}
            {tab === 'rescue' ? <Rescue /> : null}
            {IMPLEMENTED.includes(tab) ? null : <Placeholder tab={tab} />}
          </main>
        </div>
        <ShortcutSheet open={sheetOpen} onClose={() => setSheetOpen(false)} />
      </div>
    </LangContext.Provider>
  );
}
