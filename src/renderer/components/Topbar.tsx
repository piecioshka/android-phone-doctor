import { Moon, Sun } from 'lucide-react';
import { useT, type Lang } from '../i18n';
import { GithubMark } from './GithubMark';
import type { Theme } from '../lib/prefs';

const FLAGS: Record<Lang, string> = { pl: '🇵🇱', en: '🇬🇧' };
const ICON_SIZE = 16;

interface TopbarProps {
  status: string;
  connected: boolean;
  lang: Lang;
  theme: Theme;
  onToggleLang: () => void;
  onToggleTheme: () => void;
  onOpenGithub: () => void;
}

export function Topbar(props: TopbarProps) {
  const t = useT();
  const ThemeIcon = props.theme === 'dark' ? Moon : Sun;
  return (
    <header className="topbar">
      <h1 className="logo">Phone Doctor</h1>
      <span className="topbar-status">
        <span className={props.connected ? 'dot dot-on' : 'dot'} />
        {props.status}
      </span>
      <div className="topbar-actions">
        <button
          type="button"
          className="icon-button"
          data-role="language"
          aria-label={t('topbar.language')}
          title={t('topbar.language')}
          onClick={props.onToggleLang}
        >
          {FLAGS[props.lang]}
        </button>
        <button
          type="button"
          className="icon-button"
          data-role="theme"
          aria-label={t('topbar.theme')}
          title={t('topbar.theme')}
          onClick={props.onToggleTheme}
        >
          <ThemeIcon size={ICON_SIZE} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-button"
          data-role="github"
          aria-label={t('topbar.github')}
          title={t('topbar.github')}
          onClick={props.onOpenGithub}
        >
          <GithubMark size={ICON_SIZE} />
        </button>
      </div>
    </header>
  );
}
