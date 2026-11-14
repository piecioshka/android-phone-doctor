import { useEffect, useState, type ReactNode } from 'react';
import type { AdbState } from '../shared/adb';
import { REPO_URL } from '../shared/repo';
import type { PortSnapshot } from '../shared/types';
import { ShortcutSheet } from './components/ShortcutSheet';
import { Sidebar, type TabId } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { LangContext, translate, type Lang, type TranslationKey } from './i18n';
import { loadLang, loadTheme, saveLang, saveTheme } from './lib/prefs';
import { applyTheme, type Theme } from './lib/theme';
import { useAdb } from './lib/useAdb';
import { useBackend, type Backend } from './lib/useBackend';
import { Account } from './views/Account';
import { Battery } from './views/Battery';
import { Files } from './views/Files';
import { Logs } from './views/Logs';
import { Overview } from './views/Overview';
import { Report } from './views/Report';
import { Rescue } from './views/Rescue';
import { Settings } from './views/Settings';
import { Timeline } from './views/Timeline';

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

function useDocumentLanguage(lang: Lang): void {
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
}

interface MainViewProps {
  tab: TabId;
  backend: Backend;
  adb: AdbState | null;
  lang: Lang;
  onLang: (lang: Lang) => void;
  theme: Theme;
  onTheme: (theme: Theme) => void;
}

function MainView(props: MainViewProps) {
  const { backend, adb, lang } = props;
  const { snapshot } = backend;
  const views: Record<TabId, () => ReactNode> = {
    overview: () => (
      <Overview
        snapshot={snapshot}
        verdict={backend.verdict}
        events={backend.events}
        now={Date.now()}
        adb={adb}
      />
    ),
    timeline: () => (
      <Timeline events={backend.events} refresh={backend.refresh} />
    ),
    files: () => <Files snapshot={snapshot} />,
    rescue: () => <Rescue snapshot={snapshot} />,
    battery: () => <Battery adb={adb} snapshot={snapshot} />,
    logs: () => <Logs adb={adb} snapshot={snapshot} />,
    account: () => <Account adb={adb} snapshot={snapshot} />,
    report: () => <Report />,
    settings: () => (
      <Settings
        adb={adb}
        snapshot={snapshot}
        lang={lang}
        onLang={props.onLang}
        theme={props.theme}
        onTheme={props.onTheme}
        onHistoryCleared={backend.refresh}
      />
    ),
  };
  return views[props.tab]();
}

export function App() {
  const [lang, setLang] = useState<Lang>(loadLang);
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [tab, setTab] = useState<TabId>('overview');
  const [sheetOpen, setSheetOpen] = useState(false);
  const backend = useBackend();
  const adb = useAdb();
  useGlobalKeys(() => setSheetOpen(true));
  useDocumentLanguage(lang);
  const chooseLang = (next: Lang): void => {
    saveLang(next);
    setLang(next);
  };
  const chooseTheme = (next: Theme): void => {
    saveTheme(next);
    applyTheme(next);
    setTheme(next);
  };
  const toggleLang = (): void => chooseLang(lang === 'pl' ? 'en' : 'pl');
  const toggleTheme = (): void =>
    chooseTheme(theme === 'dark' ? 'light' : 'dark');
  return (
    <LangContext.Provider value={lang}>
      <div className="app">
        <Topbar
          status={translate(lang, statusKey(backend.snapshot))}
          connected={backend.snapshot?.state.kind === 'usb'}
          lang={lang}
          onToggleLang={toggleLang}
          theme={theme}
          onToggleTheme={toggleTheme}
          onOpenGithub={() => void window.phoneDoctor.openExternal(REPO_URL)}
        />
        <div className="body">
          <Sidebar active={tab} onSelect={setTab} />
          <main className="main">
            <MainView
              tab={tab}
              backend={backend}
              adb={adb}
              lang={lang}
              onLang={chooseLang}
              theme={theme}
              onTheme={chooseTheme}
            />
          </main>
        </div>
        <ShortcutSheet open={sheetOpen} onClose={() => setSheetOpen(false)} />
      </div>
    </LangContext.Provider>
  );
}
