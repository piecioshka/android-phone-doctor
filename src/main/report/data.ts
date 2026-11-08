import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readingOf, type AdbState } from '../../shared/adb';
import type {
  ReportCapture,
  ReportData,
  ReportPhone,
} from '../../shared/report';
import { buildSessions, type TimelineEvent } from '../../shared/sessions';
import type { PortSnapshot } from '../../shared/types';
import type { Verdict } from '../../shared/verdict';
import { listCaptures } from '../adb/capture';
import { parseGetprop } from '../adb/parse';

export interface ReportInput {
  now: number;
  events: TimelineEvent[];
  verdict: Verdict;
  snapshot: PortSnapshot;
  adb: AdbState;
  /** `userData/captures`; read only, never shown in the report. */
  capturesDir: string;
  /** Serials and account names of every phone read in this run. */
  knownIdentifiers: string[];
}

/** Values of every serial-like property in a saved `getprop` dump. */
export function serialValues(getpropText: string): string[] {
  return Object.entries(parseGetprop(getpropText))
    .filter(([key, value]) => /serial/i.test(key) && value !== '')
    .map(([, value]) => value);
}

function readSerials(capturesDir: string, id: string): string[] {
  try {
    return serialValues(
      readFileSync(join(capturesDir, id, '05-getprop.txt'), 'utf8'),
    );
  } catch {
    return [];
  }
}

function phoneOf(input: ReportInput): ReportPhone {
  const { state } = input.snapshot;
  const device = state.kind === 'usb' ? state.device : null;
  return {
    stateKind: state.kind,
    usbName: device?.name ?? null,
    modeKey: device?.modeKey ?? null,
    adbEnabled: device?.adbEnabled ?? null,
    mtpAvailable: device?.mtpAvailable ?? null,
    usbSerial: device?.serial ?? null,
    adb: readingOf(input.adb, 'props')?.value ?? null,
  };
}

function latestCapture(
  capturesDir: string,
): { capture: ReportCapture; serials: string[] } | null {
  const latest = listCaptures(capturesDir)[0];
  if (latest === undefined) {
    return null;
  }
  return {
    capture: { id: latest.id, findings: latest.findings },
    serials: readSerials(capturesDir, latest.id),
  };
}

export function buildReportData(input: ReportInput): ReportData {
  const latest = latestCapture(input.capturesDir);
  const phone = phoneOf(input);
  const props = readingOf(input.adb, 'props');
  const battery = readingOf(input.adb, 'battery');
  const accounts = readingOf(input.adb, 'accounts');
  const identifiers = [
    phone.usbSerial,
    input.adb.lastKnown?.serial ?? null,
    ...input.knownIdentifiers,
    ...(accounts?.value ?? []).map((account) => account.name),
    ...(latest?.serials ?? []),
  ].filter((value): value is string => value !== null && value !== '');
  return {
    generatedAt: input.now,
    verdict: input.verdict,
    eventCount: input.events.length,
    sessions: buildSessions(input.events),
    phone,
    ports: input.snapshot.ports.map((port) => ({
      name: port.name,
      connected: port.connected,
      usbActive: port.usbActive,
      authorization: port.authorization,
      accessoryProfile: port.accessoryProfile,
    })),
    battery: battery?.value ?? null,
    accounts: accounts?.value ?? null,
    capture: latest?.capture ?? null,
    identifiers,
    lastKnownAt: {
      props: props?.lastKnownAt ?? null,
      battery: battery?.lastKnownAt ?? null,
      accounts: accounts?.lastKnownAt ?? null,
    },
  };
}
