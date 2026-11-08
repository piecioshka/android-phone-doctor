import { useState } from 'react';
import type { AdbState } from '../../shared/adb';
import type { PortSnapshot } from '../../shared/types';
import { useT } from '../i18n';
import { RequiresHint } from './RequiresHint';

const STEP_KEYS = [
  'adb.steps.1',
  'adb.steps.2',
  'adb.steps.3',
  'adb.steps.4',
] as const;

/** Numbered steps for turning on USB debugging, Samsung path included. */
export function AdbSteps() {
  const t = useT();
  return (
    <div className="adb-steps">
      <h3 className="section-title">{t('adb.steps.title')}</h3>
      <ol>
        {STEP_KEYS.map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ol>
    </div>
  );
}

function phoneHasAdb(snapshot: PortSnapshot | null): boolean {
  const state = snapshot?.state;
  return state?.kind === 'usb' && state.device.adbEnabled;
}

/** The consent-gated adb download, shared by every view that offers it. */
export function InstallPrompt({ installing }: { installing: boolean }) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  const install = (): void => {
    setFailed(false);
    void window.phoneDoctor.installAdb().then((ok) => setFailed(!ok));
  };
  return (
    <div className="install-prompt">
      <p>{t('adb.missing')}</p>
      <p className="muted">{t('adb.downloadInfo')}</p>
      <button
        type="button"
        className="button button-primary install-button"
        disabled={installing}
        onClick={install}
      >
        {installing ? t('adb.installing') : t('adb.download')}
      </button>
      {failed && !installing ? (
        <p className="problem install-failed">{t('adb.installFailed')}</p>
      ) : null}
    </div>
  );
}

function Message({ adb }: { adb: AdbState }) {
  const t = useT();
  if (adb.availability === 'no-adb') {
    return <InstallPrompt installing={adb.installing} />;
  }
  if (adb.availability === 'unauthorized') {
    return <p className="problem">{t('adb.unauthorized')}</p>;
  }
  if (adb.availability === 'other') {
    return (
      <p className="problem">
        {t('adb.otherState', { state: adb.deviceState ?? '' })}
      </p>
    );
  }
  return <p className="muted">{t('adb.noDevice')}</p>;
}

interface AdbGateProps {
  adb: AdbState | null;
  snapshot: PortSnapshot | null;
}

/**
 * Explains why ADB data is missing and what to do. Renders nothing once the
 * phone is readable, so views can put it above their content.
 */
export function AdbGate({ adb, snapshot }: AdbGateProps) {
  if (adb === null || adb.availability === 'ready') {
    return null;
  }
  const showSteps =
    adb.availability !== 'other' &&
    adb.availability !== 'unauthorized' &&
    !phoneHasAdb(snapshot);
  return (
    <section className="card adb-gate">
      <p>
        <RequiresHint need="adb" />
      </p>
      <Message adb={adb} />
      {showSteps ? <AdbSteps /> : null}
    </section>
  );
}
