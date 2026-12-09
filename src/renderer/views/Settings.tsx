import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AdbState } from '../../shared/adb';
import type { AppLocation } from '../../shared/api';
import type { FilesContext } from '../../shared/files';
import type { PortInfo, PortSnapshot } from '../../shared/types';
import { InstallPrompt } from '../components/AdbGate';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { DestinationRow } from '../components/DestinationRow';
import { SourceTag } from '../components/SourceTag';
import { useT, type Lang, type TranslationKey } from '../i18n';
import { formatBuild } from '../lib/build-info';
import { THEMES, type Theme } from '../lib/theme';
import { useAppVersion } from '../lib/useAppVersion';
import { useFilesContext } from '../lib/useFilesContext';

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

function Destination(props: { info: FilesContext; onChanged: () => void }) {
  const t = useT();
  return (
    <section className="card settings-destination">
      <h3 className="card-title">{t('settings.destination')}</h3>
      <DestinationRow
        destination={props.info.destination}
        onChanged={props.onChanged}
      />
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

/** The same choice as the icon in the top bar. */
function ThemeCard(props: SettingsProps) {
  const t = useT();
  return (
    <section className="card settings-theme">
      <h3 className="card-title">{t('settings.theme')}</h3>
      <div className="actions">
        {THEMES.map((theme) => (
          <label key={theme} className="radio">
            <input
              type="radio"
              name="settings-theme"
              checked={props.theme === theme}
              onChange={() => props.onTheme(theme)}
            />
            {t(
              theme === 'light' ? 'settings.themeLight' : 'settings.themeDark',
            )}
          </label>
        ))}
      </div>
    </section>
  );
}

interface OpenAtLogin {
  available: boolean;
  enabled: boolean;
  change: (next: boolean) => void;
}

function useOpenAtLogin(): OpenAtLogin {
  const [available, setAvailable] = useState(false);
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    const read = (): void => {
      void window.phoneDoctor.canOpenAtLogin().then(setAvailable);
      void window.phoneDoctor.getOpenAtLogin().then(setEnabled);
    };
    read();
    // The option can also change in System Settings > General > Login Items.
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, []);
  // Shows what the system accepted, not what was clicked.
  const change = (next: boolean): void => {
    void window.phoneDoctor.setOpenAtLogin(next).then(setEnabled);
  };
  return { available, enabled, change };
}

function GeneralCard() {
  const t = useT();
  const { available, enabled, change } = useOpenAtLogin();
  return (
    <section className="card settings-general">
      <h3 className="card-title">{t('settings.general')}</h3>
      <label className="radio open-at-login">
        <input
          type="checkbox"
          checked={enabled}
          disabled={!available}
          onChange={(event) => change(event.target.checked)}
        />
        {t('settings.openAtLogin')}
      </label>
      <p className="muted">
        {t(
          available
            ? 'settings.openAtLoginHelp'
            : 'settings.openAtLoginUnavailable',
        )}
      </p>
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
      {info === null ? null : <Destination info={info} onChanged={reload} />}
      <AdbCard adb={props.adb} />
      <AccessoryCard snapshot={props.snapshot} />
      <Appearance {...props} />
      <ThemeCard {...props} />
      <GeneralCard />
      <DataCard onHistoryCleared={props.onHistoryCleared} />
      <UninstallCard />
      <AboutCard />
      <p className="note muted">{t('tested.samsungOnly')}</p>
    </section>
  );
}
