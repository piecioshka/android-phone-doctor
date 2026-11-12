import { useT, type Lang } from '../i18n';
import { useAppVersion } from '../lib/useAppVersion';
import { GithubMark } from './GithubMark';

const FLAGS: Record<Lang, string> = { pl: '🇵🇱', en: '🇬🇧' };
const ICON_SIZE = 16;

interface TopbarProps {
  status: string;
  connected: boolean;
  lang: Lang;
  onToggleLang: () => void;
  onOpenGithub: () => void;
}

export function Topbar(props: TopbarProps) {
  const t = useT();
  const version = useAppVersion();
  return (
    <header className="topbar">
      <h1 className="logo">
        <img
          className="logo-icon"
          src="./favicon.svg"
          alt=""
          draggable={false}
        />
        Android Phone Doctor
      </h1>
      {version === '' ? null : (
        <span className="topbar-version">v{version}</span>
      )}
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
