import { readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdir, open, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { BootReasonEntry, CaptureSummary } from '../../shared/adb';
import {
  explainLog,
  type LogFinding,
  type LogPattern,
} from '../../shared/log-patterns';
import type { AdbClient } from './client';
import { parseGetprop } from './parse';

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

/**
 * Files worth scanning for crash patterns; props and storage are not. The
 * watchdog signals only count in the kernel, crash and dropbox files.
 */
const ANALYZED: readonly { name: string; exclude: readonly LogPattern[] }[] = [
  { name: '04-logcat-crash', exclude: [] },
  { name: '07-thermal', exclude: ['watchdog'] },
  { name: '08-pstore', exclude: [] },
  { name: '09-last-kmsg', exclude: [] },
  { name: '10-kernel-log', exclude: [] },
  { name: '11-logcat', exclude: ['watchdog'] },
  { name: '12-dropbox', exclude: [] },
];

export const FINDINGS_FILE = 'findings.json';
const CAPTURE_DIR_PATTERN = /^\d{4}-\d{2}-\d{2}-\d{6}$/;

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
  await mkdir(dir, { recursive: true });
  let steps = 0;
  for (const step of CAPTURE_STEPS) {
    if (!(await stillReadable(run.client, run.serial))) {
      await finishCapture(run.baseDir, dir);
      return { dir, steps, complete: false };
    }
    const result = await run.client.shell(
      run.serial,
      step.command,
      run.timeoutMs ?? COMMAND_TIMEOUT_MS,
    );
    await writeFile(join(dir, `${step.name}.txt`), result.output);
    steps += 1;
    run.onStep?.(step.name, result.output);
  }
  await finishCapture(run.baseDir, dir);
  return { dir, steps, complete: true };
}

/** The last `maxBytes` bytes of a file, or null when it does not exist. */
async function readTail(
  path: string,
  maxBytes: number,
): Promise<string | null> {
  let handle;
  try {
    handle = await open(path, 'r');
  } catch {
    return null;
  }
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, maxBytes);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, size - length);
    return buffer.toString('utf8');
  } finally {
    await handle.close();
  }
}

/** Scans the step files once and stores the findings next to them. */
export async function analyzeCapture(
  dir: string,
  maxBytes = MAX_ANALYZED_BYTES,
): Promise<LogFinding[]> {
  const found = new Map<string, LogFinding>();
  for (const { name, exclude } of ANALYZED) {
    const text = await readTail(join(dir, `${name}.txt`), maxBytes);
    for (const finding of text === null ? [] : explainLog(text, exclude)) {
      found.set(finding.pattern, found.get(finding.pattern) ?? finding);
    }
  }
  const findings = [...found.values()];
  await writeFile(join(dir, FINDINGS_FILE), JSON.stringify(findings));
  return findings;
}

/** Deletes the oldest capture folders beyond `keep`; nothing else is touched. */
export async function pruneCaptures(
  baseDir: string,
  keep = KEPT_CAPTURES,
): Promise<void> {
  const entries = await readdir(baseDir, { withFileTypes: true });
  const old = entries
    .filter(
      (entry) => entry.isDirectory() && CAPTURE_DIR_PATTERN.test(entry.name),
    )
    .map((entry) => entry.name)
    .sort()
    .reverse()
    .slice(keep);
  for (const name of old) {
    await rm(join(baseDir, name), { recursive: true, force: true });
  }
}

/** Deletes every capture folder; other files in the folder stay. */
export async function clearCaptures(baseDir: string): Promise<void> {
  try {
    await pruneCaptures(baseDir, 0);
  } catch {
    // No captures folder yet: nothing to clear.
  }
}

async function finishCapture(baseDir: string, dir: string): Promise<void> {
  try {
    await analyzeCapture(dir);
    await pruneCaptures(baseDir);
  } catch {
    // Analysis and cleanup are best effort; the saved files stay.
  }
}

function readFindings(dir: string): LogFinding[] {
  try {
    const parsed: unknown = JSON.parse(
      readFileSync(join(dir, FINDINGS_FILE), 'utf8'),
    );
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const BOOT_REASON_FILE = '01-boot-reason.txt';
const BOOT_REASON_NAME = /boot.*reason|bootmode/i;

function readBootReason(dir: string): BootReasonEntry[] {
  try {
    const text = readFileSync(join(dir, BOOT_REASON_FILE), 'utf8');
    return Object.entries(parseGetprop(text))
      .filter(([name, value]) => BOOT_REASON_NAME.test(name) && value !== '')
      .map(([name, value]) => ({ name, value }));
  } catch {
    return [];
  }
}

function summarize(baseDir: string, id: string): CaptureSummary {
  const dir = join(baseDir, id);
  const files = readdirSync(dir).filter((name) => name.endsWith('.txt'));
  const bytes = files.reduce(
    (sum, name) => sum + statSync(join(dir, name)).size,
    0,
  );
  return {
    id,
    files: files.length,
    bytes,
    findings: readFindings(dir),
    bootReason: readBootReason(dir),
  };
}

/** Newest captures first, with the findings stored when each was taken. */
export function listCaptures(baseDir: string): CaptureSummary[] {
  try {
    return readdirSync(baseDir)
      .filter((name) => CAPTURE_DIR_PATTERN.test(name))
      .sort()
      .reverse()
      .slice(0, KEPT_CAPTURES)
      .map((id) => summarize(baseDir, id));
  } catch {
    return [];
  }
}
