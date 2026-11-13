import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AdbState } from '../../shared/adb';
import type { AppLocation } from '../../shared/api';
import type { FilesContext, TransferMode } from '../../shared/files';
import type { PortInfo, PortSnapshot } from '../../shared/types';
import { InstallPrompt } from '../components/AdbGate';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { SourceTag } from '../components/SourceTag';
import {
  isTranslationKey,
  useT,
  type Lang,
  type TranslationKey,
} from '../i18n';
import { formatBuild } from '../lib/build-info';
import { isTheme, THEME_NAMES, THEMES, type Theme } from '../lib/theme';
import { useAppVersion } from '../lib/useAppVersion';

const ALWAYS_ALLOW = 'always allow';

interface SettingsProps {
  adb: AdbState | null;
  snapshot: PortSnapshot | null;
  lang: Lang;
  onLang: (lang: Lang) => void;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  /** Called after the stored history was deleted. */
  onHistoryCleared: () => void;
}

function useFilesContext(): [FilesContext | null, () => void] {
  const [info, setInfo] = useState<FilesContext | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    void window.phoneDoctor.getFilesContext().then(setInfo);
  }, [version]);
  return [info, () => setVersion((value) => value + 1)];
}

function Destination(props: { info: FilesContext; onChanged: () => void }) {
  const t = useT();
  const change = (): void => {
    void window.phoneDoctor.chooseDestination().then(props.onChanged);
  };
  return (
    <section className="card settings-destination">
      <h3 className="card-title">{t('settings.destination')}</h3>
      <div className="option-row">
        <span className="clip option-path" title={props.info.destination ?? ''}>
          {props.info.destination ?? t('files.destinationNeedsPhone')}
        </span>
        <button
          type="button"
          className="button"
          disabled={props.info.destination === null}
          onClick={() => void window.phoneDoctor.revealDestination()}
        >
          {t('files.showInFinder')}
        </button>
        <button type="button" className="button" onClick={change}>
          {t('files.change')}
        </button>
      </div>
    </section>
  );
}

function DefaultAction(props: { info: FilesContext; onChanged: () => void }) {
  const t = useT();
  const { move, defaultAction } = props.info;
  const reason = move.reasonKey;
  const pick = (action: TransferMode): void => {
    void window.phoneDoctor.setDefaultAction(action).then(props.onChanged);
  };
  return (
    <section className="card settings-action">
      <h3 className="card-title">{t('settings.defaultAction')}</h3>
      <label className="radio">
        <input
          type="radio"
          name="default-action"
          checked={defaultAction === 'copy'}
          onChange={() => pick('copy')}
        />
        {t('files.modeCopy')}
      </label>
      <label className="radio">
        <input
          type="radio"
          name="default-action"
          checked={defaultAction === 'move'}
          disabled={!move.allowed}
          onChange={() => pick('move')}
        />
        {t('files.modeMove')}
      </label>
      {reason !== null && isTranslationKey(reason) ? (
        <p className="muted move-reason">{t(reason)}</p>
      ) : null}
    </section>
  );
}

function AdbCard({ adb }: { adb: AdbState | null }) {
  const t = useT();
  if (adb === null) {
    return (
      <section className="card settings-adb">
        <h3 className="card-title">{t('settings.adb')}</h3>
        <p className="muted">{t('settings.adbLoading')}</p>
      </section>
    );
  }
  const key: TranslationKey = `settings.adbState.${adb.availability}`;
  return (
    <section className="card settings-adb">
      <h3 className="card-title">
        {t('settings.adb')} <SourceTag source="adb" />
      </h3>
      <div className="status-row">
        <p
          className={
            adb.availability === 'no-adb' ? 'adb-not-found' : undefined
          }
        >
          {t(key, { state: adb.deviceState ?? '' })}
        </p>
        {adb.availability === 'no-adb' ? null : (
          <span className="status-badge status-ok">
            <Check size={12} strokeWidth={2.5} aria-hidden />
            {t('settings.adbWorks')}
          </span>
        )}
      </div>
      {adb.availability === 'no-adb' ? (
        <InstallPrompt installing={adb.installing} showMessage={false} />
      ) : null}
    </section>
  );
}

function observedPorts(snapshot: PortSnapshot | null): PortInfo[] {
  return (snapshot?.ports ?? []).filter(
    (port) => port.accessoryProfile !== null || port.authorization !== null,
  );
}

function isAlwaysAllow(port: PortInfo): boolean {
  return port.accessoryProfile?.toLowerCase() === ALWAYS_ALLOW;
}

function AccessoryCard({ snapshot }: { snapshot: PortSnapshot | null }) {
  const t = useT();
  const ports = observedPorts(snapshot);
  return (
    <section className="card settings-accessory">
      <h3 className="card-title">
        {t('settings.accessory')} <SourceTag source="ioreg" />
      </h3>
      {ports.length === 0 ? (
        <p className="muted">{t('settings.accessoryNone')}</p>
      ) : null}
      {ports.map((port) => (
        <div key={port.name} className="field accessory-row">
          <span className="field-label">{port.name}</span>
          <span className="field-value">
            {t('settings.accessoryProfile', {
              profile: port.accessoryProfile ?? t('value.none'),
            })}
            {'. '}
            {t('settings.accessoryAuthorization', {
              state: port.authorization ?? t('value.none'),
            })}
          </span>
        </div>
      ))}
      {ports.some(isAlwaysAllow) ? (
        <p className="problem accessory-note">
          {t('settings.accessoryAlways')}
        </p>
      ) : null}
    </section>
  );
}

/** Every place on disk with files of the app, each revealed on demand. */
function Locations() {
  const t = useT();
  const [locations, setLocations] = useState<AppLocation[]>([]);
  useEffect(() => {
    void window.phoneDoctor.getLocations().then(setLocations);
  }, []);
  return (
    <ul className="locations">
      {locations.map((location) => (
        <li key={location.path} className="option-row location">
          <span className="clip option-path" title={location.display}>
            {location.display}
          </span>
          <button
            type="button"
            className="button show-in-finder"
            onClick={() =>
              void window.phoneDoctor.revealLocation(location.path)
            }
          >
            {t('settings.showInFinder')}
          </button>
        </li>
      ))}
    </ul>
  );
}

type Pending = 'history' | 'captures' | null;

function DataCard(props: { onHistoryCleared: () => void }) {
  const t = useT();
  const [pending, setPending] = useState<Pending>(null);
  const [done, setDone] = useState<TranslationKey | null>(null);
  const confirm = (): void => {
    const action = pending;
    setPending(null);
    if (action === 'history') {
      void window.phoneDoctor.clearHistory().then(() => {
        props.onHistoryCleared();
        setDone('settings.historyCleared');
      });
    } else if (action === 'captures') {
      void window.phoneDoctor
        .clearCaptures()
        .then(() => setDone('settings.capturesCleared'));
    }
  };
  const message =
    pending === 'captures'
      ? t('settings.confirmCaptures')
      : t('settings.confirmHistory');
  return (
    <section className="card settings-data">
      <h3 className="card-title">{t('settings.data')}</h3>
      <p className="muted data-help">{t('settings.dataHelp')}</p>
      <Locations />
      <div className="actions">
        <button
          type="button"
          className="button clear-history"
          onClick={() => setPending('history')}
        >
          {t('settings.clearHistory')}
        </button>
        <span className="muted">{t('settings.clearHistoryHelp')}</span>
      </div>
      <div className="actions">
        <button
          type="button"
          className="button clear-captures"
          onClick={() => setPending('captures')}
        >
          {t('settings.clearCaptures')}
        </button>
        <span className="muted">{t('settings.clearCapturesHelp')}</span>
      </div>
      {done === null ? null : <p className="muted clear-done">{t(done)}</p>}
      <ConfirmDialog
        open={pending !== null}
        message={message}
        confirmLabel={t('settings.confirmYes')}
        onConfirm={confirm}
        onCancel={() => setPending(null)}
      />
    </section>
  );
}

function Appearance(props: SettingsProps) {
  const t = useT();
  return (
    <section className="card settings-appearance">
      <h3 className="card-title">{t('settings.language')}</h3>
      <div className="actions">
        {(['pl', 'en'] as const).map((lang) => (
          <label key={lang} className="radio">
            <input
              type="radio"
              name="settings-lang"
              checked={props.lang === lang}
              onChange={() => props.onLang(lang)}
            />
            {t(lang === 'pl' ? 'settings.langPl' : 'settings.langEn')}
          </label>
        ))}
      </div>
    </section>
  );
}

function ThemeCard(props: SettingsProps) {
  const t = useT();
  const choose = (value: string): void => {
    if (isTheme(value)) {
      props.onTheme(value);
    }
  };
  return (
    <section className="card settings-theme">
      <h3 className="card-title">{t('settings.theme')}</h3>
      <select
        className="select theme-select"
        aria-label={t('settings.theme')}
        value={props.theme}
        onChange={(event) => choose(event.target.value)}
      >
        {THEMES.map((theme) => (
          <option key={theme} value={theme}>
            {theme === 'dark' ? t('settings.themeDark') : THEME_NAMES[theme]}
          </option>
        ))}
      </select>
    </section>
  );
}

function UninstallCard() {
  const t = useT();
  const [available, setAvailable] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void window.phoneDoctor.canUninstall().then(setAvailable);
  }, []);
  // The main process asks in a native dialog, in the language shown here.
  const start = (): void => {
    void window.phoneDoctor
      .uninstall({
        message: t('settings.confirmUninstall'),
        detail: t('settings.confirmUninstallDetail'),
        confirm: t('settings.uninstall'),
        cancel: t('settings.confirmNo'),
      })
      .then((result) => setFailed(result === 'failed'));
  };
  return (
    <section className="card settings-uninstall">
      <h3 className="card-title">{t('settings.uninstall')}</h3>
      <div className="actions">
        <button
          type="button"
          className="button uninstall-app"
          disabled={!available}
          onClick={start}
        >
          {t('settings.uninstallButton')}
        </button>
        <span className="muted">
          {t(
            available
              ? 'settings.uninstallHelp'
              : 'settings.uninstallUnavailable',
          )}
        </span>
      </div>
      {failed ? (
        <p className="problem">{t('settings.uninstallFailed')}</p>
      ) : null}
    </section>
  );
}

function AboutCard() {
  const t = useT();
  const version = useAppVersion();
  return (
    <section className="card settings-about">
      <h3 className="card-title">{t('settings.about')}</h3>
      <div className="field">
        <span className="field-label muted">{t('settings.version')}</span>
        <span className="field-value about-version">
          {version === '' ? '' : `v${version}`}
        </span>
      </div>
      <div className="field">
        <span className="field-label muted">{t('settings.build')}</span>
        <span className="field-value about-build">
          {formatBuild(__APP_COMMIT__, __APP_COMMIT_TIMESTAMP__)}
        </span>
      </div>
    </section>
  );
}

export function Settings(props: SettingsProps) {
  const t = useT();
  const [info, reload] = useFilesContext();
  return (
    <section className="view">
      <h2 className="view-title">{t('tab.settings')}</h2>
      {info === null ? null : (
        <>
          <Destination info={info} onChanged={reload} />
          <DefaultAction info={info} onChanged={reload} />
        </>
      )}
      <AdbCard adb={props.adb} />
      <AccessoryCard snapshot={props.snapshot} />
      <Appearance {...props} />
      <ThemeCard {...props} />
      <DataCard onHistoryCleared={props.onHistoryCleared} />
      <UninstallCard />
      <AboutCard />
      <p className="note muted">{t('tested.samsungOnly')}</p>
    </section>
  );
}
