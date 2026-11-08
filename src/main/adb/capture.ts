import {
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { CaptureSummary } from '../../shared/adb';
import { explainLog, type LogFinding } from '../../shared/log-patterns';
import type { AdbClient } from './client';

export const COMMAND_TIMEOUT_MS = 30_000;
const READABLE_STATES = ['device', 'recovery'];
const MAX_ANALYZED_BYTES = 16 * 1024 * 1024;
const KEPT_CAPTURES = 20;

const BATTERY_SYSFS =
  'for f in /sys/class/power_supply/battery/*; do ' +
  '[ -f "$f" ] && echo "$f: $(cat "$f" 2>&1)"; done';

export interface CaptureStep {
  name: string;
  command: string;
}

/** Read-only, cheapest and most telling first: the phone may die any second. */
export const CAPTURE_STEPS: readonly CaptureStep[] = [
  {
    name: '01-boot-reason',
    command:
      "getprop | grep -iE 'boot.*reason|bootmode|ro.product.model|build.fingerprint'",
  },
  { name: '02-battery', command: 'dumpsys battery' },
  { name: '03-battery-sysfs', command: BATTERY_SYSFS },
  { name: '04-logcat-crash', command: 'logcat -d -b crash' },
  { name: '05-getprop', command: 'getprop' },
  { name: '06-storage', command: 'df -h' },
  { name: '07-thermal', command: 'dumpsys thermalservice' },
  {
    name: '08-pstore',
    command: 'ls -la /sys/fs/pstore; cat /sys/fs/pstore/* 2>&1',
  },
  { name: '09-last-kmsg', command: 'cat /proc/last_kmsg 2>&1' },
  { name: '10-kernel-log', command: 'logcat -d -b kernel; dmesg 2>&1' },
  { name: '11-logcat', command: 'logcat -d -b all' },
  { name: '12-dropbox', command: 'dumpsys dropbox --print' },
];

/** Files worth scanning for crash patterns; props and storage are not. */
const ANALYZED = [
  '04-logcat-crash',
  '07-thermal',
  '08-pstore',
  '09-last-kmsg',
  '10-kernel-log',
  '11-logcat',
  '12-dropbox',
];

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0');
}

/** Folder name `YYYY-MM-DD-HHmmss` in local time. */
export function captureDirName(date: Date): string {
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `${day}-${time}`;
}

export interface CaptureRun {
  client: Pick<AdbClient, 'devices' | 'shell'>;
  serial: string;
  /** `userData/captures`. */
  baseDir: string;
  now: Date;
  /** Called after each step with its output, for early use of the data. */
  onStep?: (name: string, output: string) => void;
  timeoutMs?: number;
}

export interface CaptureResult {
  dir: string;
  steps: number;
  /** False when the phone vanished or went unreadable before the last step. */
  complete: boolean;
}

async function stillReadable(
  client: CaptureRun['client'],
  serial: string,
): Promise<boolean> {
  const devices = await client.devices();
  const found = devices.find((device) => device.serial === serial);
  return found !== undefined && READABLE_STATES.includes(found.state);
}

/** Runs every step in order, saving each output to its own file. */
export async function runCapture(run: CaptureRun): Promise<CaptureResult> {
  const dir = join(run.baseDir, captureDirName(run.now));
  mkdirSync(dir, { recursive: true });
  let steps = 0;
  for (const step of CAPTURE_STEPS) {
    if (!(await stillReadable(run.client, run.serial))) {
      return { dir, steps, complete: false };
    }
    const result = await run.client.shell(
      run.serial,
      step.command,
      run.timeoutMs ?? COMMAND_TIMEOUT_MS,
    );
    writeFileSync(join(dir, `${step.name}.txt`), result.output);
    steps += 1;
    run.onStep?.(step.name, result.output);
  }
  return { dir, steps, complete: true };
}

function readCapped(path: string): string {
  const text = readFileSync(path, 'utf8');
  return text.length > MAX_ANALYZED_BYTES
    ? text.slice(0, MAX_ANALYZED_BYTES)
    : text;
}

function findingsFor(dir: string, files: string[]): LogFinding[] {
  const found = new Map<string, LogFinding>();
  for (const name of ANALYZED) {
    if (files.includes(`${name}.txt`)) {
      for (const finding of explainLog(readCapped(join(dir, `${name}.txt`)))) {
        found.set(finding.pattern, found.get(finding.pattern) ?? finding);
      }
    }
  }
  return [...found.values()];
}

function summarize(baseDir: string, id: string): CaptureSummary {
  const dir = join(baseDir, id);
  const files = readdirSync(dir).filter((name) => name.endsWith('.txt'));
  const bytes = files.reduce(
    (sum, name) => sum + statSync(join(dir, name)).size,
    0,
  );
  return { id, files: files.length, bytes, findings: findingsFor(dir, files) };
}

/** Newest captures first, with the crash patterns found in each. */
export function listCaptures(baseDir: string): CaptureSummary[] {
  try {
    return readdirSync(baseDir)
      .filter((name) => /^\d{4}-\d{2}-\d{2}-\d{6}/.test(name))
      .sort()
      .reverse()
      .slice(0, KEPT_CAPTURES)
      .map((id) => summarize(baseDir, id));
  } catch {
    return [];
  }
}
