import type { ReactNode } from 'react';
import {
  readingOf,
  type AccountInfo,
  type AdbState,
  type PhoneProps,
} from '../../shared/adb';
import type { StorageInfo } from '../../shared/files';
import { ANDROID_VENDORS, SAMSUNG_VENDOR_ID } from '../../shared/vendors';
import type { TimelineEvent } from '../../shared/sessions';
import type { PhoneState, PortSnapshot } from '../../shared/types';
import type { Verdict } from '../../shared/verdict';
import { LastKnownNote } from '../components/LastKnownNote';
import { RequiresHint } from '../components/RequiresHint';
import { SourceTag, type Source } from '../components/SourceTag';
import {
  isTranslationKey,
  useT,
  type Translate,
  type TranslationKey,
} from '../i18n';
import { buildHourBar } from '../lib/hourbar';
import { spaceText, useStorages } from '../lib/storage';

interface OverviewProps {
  snapshot: PortSnapshot | null;
  verdict: Verdict | null;
  events: TimelineEvent[];
  now: number;
  adb: AdbState | null;
  /** The model the phone gave over MTP, now or earlier. */
  model: string | null;
}

function Field(props: { label: string; children: ReactNode; source?: Source }) {
  return (
    <div className="field">
      <span className="field-label">{props.label}</span>
      <span className="field-value">
        {props.children}
        {props.source ? <SourceTag source={props.source} /> : null}
      </span>
    </div>
  );
}

function modeText(state: PhoneState, t: Translate): string {
  if (state.kind === 'none') {
    return t('mode.none');
  }
  if (state.kind === 'controller-only') {
    return t('mode.controllerOnly');
  }
  if (state.kind === 'unknown-device') {
    return t('mode.unknown');
  }
  const key = state.device.modeKey;
  return isTranslationKey(key) ? t(key) : t('mode.unknown');
}

function vendorOf(state: PhoneState): number | null {
  if (state.kind === 'usb') {
    return state.device.vendorId;
  }
  return state.kind === 'controller-only' ? state.vendorId : null;
}

function portNameOf(state: PhoneState): string | null {
  return state.kind === 'none' ? null : state.port;
}

function DebuggingValue({ state }: { state: PhoneState }) {
  const t = useT();
  if (state.kind !== 'usb') {
    return <>{t('value.unknown')}</>;
  }
  if (state.device.adbEnabled) {
    return <>{t('value.adbInterface')}</>;
  }
  return (
    <>
      {t('value.noAdbInterface')} <RequiresHint need="adb" compact />
    </>
  );
}

function lockText(snapshot: PortSnapshot, t: Translate): string {
  const name = portNameOf(snapshot.state);
  const port = snapshot.ports.find((item) => item.name === name);
  return port?.authorization ?? t('value.none');
}

/** Without a phone there is nothing to judge, so the card stays neutral. */
function verdictTone(verdict: Verdict): string {
  return verdict.key === 'no-phone' ? 'idle' : verdict.certainty;
}

function VerdictCard({ verdict }: { verdict: Verdict | null }) {
  const t = useT();
  if (verdict === null) {
    return <div className="verdict-card" />;
  }
  const title: TranslationKey = `verdict.${verdict.key}.title`;
  const detail: TranslationKey = `verdict.${verdict.key}.detail`;
  return (
    <div className={`verdict-card verdict-${verdictTone(verdict)}`}>
      <span className="verdict-badge">
        {t(`certainty.${verdict.certainty}`)}
      </span>
      <strong className="verdict-title">{t(title, verdict.params)}</strong>
      <span>{t(detail, verdict.params)}</span>
    </div>
  );
}

function HourBar({ events, now }: { events: TimelineEvent[]; now: number }) {
  const t = useT();
  return (
    <div>
      <svg
        className="hourbar"
        viewBox="0 0 100 1"
        preserveAspectRatio="none"
        role="img"
        aria-label={t('hourbar.label')}
      >
        {buildHourBar(events, now).map((segment) => (
          <rect
            key={segment.start}
            className={`hourbar-${segment.state}`}
            x={segment.start}
            y={0}
            width={segment.width}
            height={1}
          />
        ))}
      </svg>
      <p className="legend muted">
        <span className="legend-up">{t('hourbar.up')}</span>{' '}
        <span className="legend-connected">{t('hourbar.connected')}</span>{' '}
        <span>{t('hourbar.unplugged')}</span>
      </p>
    </div>
  );
}

function ConnectionCard({ snapshot }: { snapshot: PortSnapshot }) {
  const t = useT();
  const { state } = snapshot;
  return (
    <section className="card">
      <h3 className="card-title">{t('card.connection')}</h3>
      <Field label={t('field.port')} source="ioreg">
        {portNameOf(state) ?? t('value.none')}
      </Field>
      <Field label={t('field.mode')} source="usb">
        {modeText(state, t)}
      </Field>
      <Field label={t('field.debugging')} source="usb">
        <DebuggingValue state={state} />
      </Field>
      <Field label={t('field.macosLock')} source="ioreg">
        {lockText(snapshot, t)}
      </Field>
    </section>
  );
}

function AdbValue(props: { value: string | null; lastKnownAt: number | null }) {
  return props.value === null ? (
    <RequiresHint need="adb" />
  ) : (
    <>
      {props.value} <LastKnownNote at={props.lastKnownAt} />
    </>
  );
}

function StorageValue(props: { space: string | null; mtpReady: boolean }) {
  const t = useT();
  if (props.space !== null) {
    return <>{props.space}</>;
  }
  return props.mtpReady ? (
    <>{t('value.unknown')}</>
  ) : (
    <RequiresHint need="mtp" />
  );
}

function modelText(props: PhoneProps | undefined): string | null {
  if (props === undefined || props.model === null) {
    return null;
  }
  return props.manufacturer === null
    ? props.model
    : `${props.manufacturer} ${props.model}`;
}

/** ADB names maker and model; without it the model the phone gave over MTP stands in. */
function ModelField(props: {
  adbModel: string | null;
  mtpModel: string | null;
  lastKnownAt: number | null;
}) {
  const t = useT();
  if (props.adbModel === null && props.mtpModel !== null) {
    return (
      <Field label={t('field.model')} source="mtp">
        {props.mtpModel}
      </Field>
    );
  }
  return (
    <Field label={t('field.model')} source={sourceIf(props.adbModel)}>
      <AdbValue value={props.adbModel} lastKnownAt={props.lastKnownAt} />
    </Field>
  );
}

function PhoneCard({
  state,
  adb,
  storages,
  model,
}: {
  state: PhoneState;
  adb: AdbState | null;
  storages: StorageInfo[] | null;
  model: string | null;
}) {
  const t = useT();
  const vendorId = vendorOf(state);
  const reading = adb === null ? null : readingOf(adb, 'props');
  const props = reading?.value;
  const lastKnownAt = reading?.lastKnownAt ?? null;
  const vendor = vendorId === null ? undefined : ANDROID_VENDORS.get(vendorId);
  const space = spaceText(storages, t);
  const mtpReady = state.kind === 'usb' && state.device.mtpAvailable;
  return (
    <section className="card">
      <h3 className="card-title">{t('card.phone')}</h3>
      <Field label={t('field.manufacturer')} source="usb">
        {vendor ?? t('value.unknown')}
      </Field>
      <ModelField
        adbModel={modelText(props)}
        mtpModel={model}
        lastKnownAt={lastKnownAt}
      />
      <Field label={t('field.android')} source={sourceIf(props?.android)}>
        <AdbValue value={props?.android ?? null} lastKnownAt={lastKnownAt} />
      </Field>
      <Field
        label={t('field.storage')}
        source={space === null ? undefined : 'mtp'}
      >
        <StorageValue space={space} mtpReady={mtpReady} />
      </Field>
      {vendorId !== null && vendorId !== SAMSUNG_VENDOR_ID ? (
        <p className="tested-note muted">{t('tested.samsungOnly')}</p>
      ) : null}
    </section>
  );
}

function sourceIf(value: string | null | undefined): Source | undefined {
  return value === null || value === undefined ? undefined : 'adb';
}

function googleCount(accounts: AccountInfo[] | undefined): string | null {
  return accounts === undefined
    ? null
    : String(accounts.filter((a) => a.type === 'com.google').length);
}

function UserCard({ adb }: { adb: AdbState | null }) {
  const t = useT();
  const reading = adb === null ? null : readingOf(adb, 'accounts');
  const count = googleCount(reading?.value);
  return (
    <section className="card">
      <h3 className="card-title">{t('card.user')}</h3>
      <Field label={t('field.googleAccounts')} source={sourceIf(count)}>
        <AdbValue value={count} lastKnownAt={reading?.lastKnownAt ?? null} />
      </Field>
    </section>
  );
}

export function Overview({
  snapshot,
  verdict,
  events,
  now,
  adb,
  model,
}: OverviewProps) {
  const t = useT();
  const storages = useStorages(snapshot);
  return (
    <section className="view">
      <h2 className="view-title">{t('tab.overview')}</h2>
      <VerdictCard verdict={verdict} />
      {snapshot ? (
        <div className="card-grid">
          <ConnectionCard snapshot={snapshot} />
          <PhoneCard
            state={snapshot.state}
            adb={adb}
            storages={storages}
            model={model}
          />
          <UserCard adb={adb} />
        </div>
      ) : null}
      <section className="card">
        <h3 className="card-title">{t('card.lastHour')}</h3>
        <HourBar events={events} now={now} />
      </section>
      <p className="note muted">
        {t('requires.adbHow')} {t('requires.mtpHow')}
      </p>
    </section>
  );
}
