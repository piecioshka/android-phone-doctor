import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { AdbState } from '../../shared/adb';
import type { PortSnapshot } from '../../shared/types';
import { useT } from '../i18n';
import { RequiresHint } from './RequiresHint';

const BREW_COMMAND = 'brew install --cask android-platform-tools';
const MANUAL_FOLDER = '~/Library/Android/sdk/platform-tools';
const PLATFORM_TOOLS_PAGE =
  'https://developer.android.com/tools/releases/platform-tools';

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

function InstallWay(props: {
  title: string;
  help: string;
  children?: ReactNode;
}) {
  return (
    <div className="install-way">
      <h4 className="install-way-title">{props.title}</h4>
      <p className="muted">{props.help}</p>
      {props.children}
    </div>
  );
}

/** The consent-gated download: nothing is fetched until this button is used. */
function InAppDownload({ installing }: { installing: boolean }) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  const install = (): void => {
    setFailed(false);
    void window.phoneDoctor.installAdb().then((ok) => setFailed(!ok));
  };
  return (
    <InstallWay title={t('adb.install.app')} help={t('adb.downloadInfo')}>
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
    </InstallWay>
  );
}

function InstallGuide({ installing }: { installing: boolean }) {
  const t = useT();
  const openPage = (): void => {
    void window.phoneDoctor.openExternal(PLATFORM_TOOLS_PAGE);
  };
  return (
    <div className="install-guide">
      <InAppDownload installing={installing} />
      <InstallWay
        title={t('adb.install.brew')}
        help={t('adb.install.brewHelp')}
      >
        <code className="install-command">{BREW_COMMAND}</code>
      </InstallWay>
      <InstallWay
        title={t('adb.install.manual')}
        help={t('adb.install.manualHelp')}
      >
        <code className="install-command">{MANUAL_FOLDER}</code>
        <button type="button" className="button" onClick={openPage}>
          {t('adb.install.openPage')}
        </button>
      </InstallWay>
      <InstallWay
        title={t('adb.install.studio')}
        help={t('adb.install.studioHelp')}
      />
      <p className="muted">{t('adb.install.detected')}</p>
    </div>
  );
}

function InstallDialog(props: { installing: boolean; onClose: () => void }) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  // Before the first paint, so the dialog and its dim appear in the same frame.
  useLayoutEffect(() => {
    const el = dialog.current;
    if (el && !el.open) {
      opener.current = document.activeElement;
      el.showModal();
    }
  }, []);
  const handleClose = (): void => {
    props.onClose();
    if (opener.current instanceof HTMLElement) {
      opener.current.focus();
    }
  };
  return (
    <dialog
      ref={dialog}
      className="install-dialog"
      aria-labelledby="install-title"
      onClose={handleClose}
    >
      <h3 id="install-title" className="dialog-title">
        {t('adb.install.title')}
      </h3>
      <InstallGuide installing={props.installing} />
      <div className="install-dialog-actions">
        <button
          type="button"
          className="button"
          onClick={() => dialog.current?.close()}
        >
          {t('dialog.close')}
        </button>
      </div>
    </dialog>
  );
}

/** Says adb is missing and offers the ways to get it; shared by every view. */
export function InstallPrompt({
  installing,
  showMessage = true,
}: {
  installing: boolean;
  showMessage?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className="install-prompt">
      {showMessage ? <p className="adb-not-found">{t('adb.missing')}</p> : null}
      <button
        type="button"
        className="button button-primary install-help"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {t(installing ? 'adb.installing' : 'adb.install.show')}
      </button>
      {open ? (
        <InstallDialog installing={installing} onClose={() => setOpen(false)} />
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
      <div className="adb-gate-main">
        <RequiresHint need="adb" />
        <Message adb={adb} />
      </div>
      {showSteps ? <AdbSteps /> : null}
    </section>
  );
}
