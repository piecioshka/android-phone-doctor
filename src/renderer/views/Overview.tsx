import type { ReactNode } from 'react';
import type { AdbState, PhoneProps } from '../../shared/adb';
import { ANDROID_VENDORS } from '../../shared/vendors';
import type { TimelineEvent } from '../../shared/sessions';
import type { PhoneState, PortSnapshot } from '../../shared/types';
import type { Verdict } from '../../shared/verdict';
import { RequiresHint } from '../components/RequiresHint';
import { SourceTag, type Source } from '../components/SourceTag';
import {
  isTranslationKey,
  useT,
  type Translate,
  type TranslationKey,
} from '../i18n';
import { buildHourBar } from '../lib/hourbar';

interface OverviewProps {
  snapshot: PortSnapshot | null;
  verdict: Verdict | null;
  events: TimelineEvent[];
  now: number;
  adb: AdbState | null;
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

function VerdictCard({ verdict }: { verdict: Verdict | null }) {
  const t = useT();
  if (verdict === null) {
    return <div className="verdict-card" />;
  }
  const title: TranslationKey = `verdict.${verdict.key}.title`;
  const detail: TranslationKey = `verdict.${verdict.key}.detail`;
  return (
    <div className={`verdict-card verdict-${verdict.certainty}`}>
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
        {t('hourbar.up')} {t('hourbar.connected')} {t('hourbar.unplugged')}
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

function AdbValue(props: { value: string | null }) {
  return props.value === null ? (
    <RequiresHint need="adb" />
  ) : (
    <>{props.value}</>
  );
}

function modelText(props: PhoneProps | null): string | null {
  if (props === null || props.model === null) {
    return null;
  }
  return props.manufacturer === null
    ? props.model
    : `${props.manufacturer} ${props.model}`;
}

function PhoneCard({
  state,
  adb,
}: {
  state: PhoneState;
  adb: AdbState | null;
}) {
  const t = useT();
  const vendorId = vendorOf(state);
  const props = adb?.props ?? null;
  const vendor = vendorId === null ? undefined : ANDROID_VENDORS.get(vendorId);
  return (
    <section className="card">
      <h3 className="card-title">{t('card.phone')}</h3>
      <Field label={t('field.manufacturer')} source="usb">
        {vendor ?? t('value.unknown')}
      </Field>
      <Field label={t('field.model')} source={sourceIf(modelText(props))}>
        <AdbValue value={modelText(props)} />
      </Field>
      <Field label={t('field.android')} source={sourceIf(props?.android)}>
        <AdbValue value={props?.android ?? null} />
      </Field>
      <Field label={t('field.storage')}>
        <RequiresHint need="mtp" />
      </Field>
    </section>
  );
}

function sourceIf(value: string | null | undefined): Source | undefined {
  return value === null || value === undefined ? undefined : 'adb';
}

function googleCount(adb: AdbState | null): string | null {
  if (adb === null || adb.accounts === null) {
    return null;
  }
  const count = adb.accounts.filter((a) => a.type === 'com.google').length;
  return String(count);
}

function UserCard({ adb }: { adb: AdbState | null }) {
  const t = useT();
  return (
    <section className="card">
      <h3 className="card-title">{t('card.user')}</h3>
      <Field
        label={t('field.googleAccounts')}
        source={sourceIf(googleCount(adb))}
      >
        <AdbValue value={googleCount(adb)} />
      </Field>
      <Field label={t('field.screenLock')}>
        <RequiresHint need="mtp" />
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
}: OverviewProps) {
  const t = useT();
  return (
    <section className="view">
      <h2 className="view-title">{t('tab.overview')}</h2>
      <VerdictCard verdict={verdict} />
      {snapshot ? (
        <div className="card-grid">
          <ConnectionCard snapshot={snapshot} />
          <PhoneCard state={snapshot.state} adb={adb} />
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
