import type { AccountInfo, BatteryInfo, PhoneProps } from './adb';
import type { LogFinding } from './log-patterns';
import type { UsbSession } from './sessions';
import type { PhoneState } from './types';
import type { Verdict } from './verdict';

export type ReportLang = 'pl' | 'en';

export interface ReportPhone {
  stateKind: PhoneState['kind'];
  usbName: string | null;
  /** Translation key of the USB mode, or null when there is no USB device. */
  modeKey: string | null;
  adbEnabled: boolean | null;
  mtpAvailable: boolean | null;
  /** An identifier: hidden from the report unless the user includes it. */
  usbSerial: string | null;
  adb: PhoneProps | null;
}

export interface ReportPort {
  name: string;
  connected: boolean;
  usbActive: boolean;
  authorization: string | null;
  accessoryProfile: string | null;
}

export interface ReportCapture {
  id: string;
  findings: LogFinding[];
}

/** Everything the report may show. It holds no file paths. */
export interface ReportData {
  generatedAt: number;
  verdict: Verdict;
  eventCount: number;
  sessions: UsbSession[];
  phone: ReportPhone;
  ports: ReportPort[];
  battery: BatteryInfo | null;
  accounts: AccountInfo[] | null;
  capture: ReportCapture | null;
  /** Every identifier value (serials, account names); hidden by default. */
  identifiers: string[];
  /** When each older value was read; null while the value is live. */
  lastKnownAt: {
    props: number | null;
    battery: number | null;
    accounts: number | null;
  };
}

export interface ReportOptions {
  includeIdentifiers: boolean;
  lang: ReportLang;
}

export type ExportReportResult =
  { ok: true; fileName: string } | { ok: false; reason: 'cancelled' | 'error' };
