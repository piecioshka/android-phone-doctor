import { execFile } from 'node:child_process';
import type { TimelineEvent } from '../../shared/sessions';

const PREDICATE = 'process == "kernel" AND eventMessage CONTAINS "setActive"';
const TIMEOUT_MS = 60_000;
const MAX_BUFFER = 256 * 1024 * 1024;

const LINE =
  /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)\.(\d+) .*?(IOPortTransportStateUSB2|IOPortTransportState)::setActive\(\): \[([^:\]]+): (USB2|CC)\] active: (YES|NO)/;

export type LogRunner = (args: string[]) => Promise<string>;

function toLocalMs(parts: string[]): number {
  const [year, month, day, hour, minute, second] = parts.map(Number);
  const millis = Math.floor(Number(`0.${parts[6]}`) * 1000);
  return new Date(
    year ?? 0,
    (month ?? 1) - 1,
    day,
    hour,
    minute,
    second,
    millis,
  ).getTime();
}

function usb2Kind(
  port: string,
  up: boolean,
  active: Set<string>,
): TimelineEvent['kind'] | null {
  if (up) {
    active.add(port);
    return 'usb-up';
  }
  return active.delete(port) ? 'usb-down' : null;
}

function eventOf(
  match: RegExpMatchArray,
  active: Set<string>,
): TimelineEvent | null {
  const [, , , , , , , , func, port = '', transport = '', flag] = match;
  const up = flag === 'YES';
  const source: TimelineEvent['source'] = 'system-log';
  const base = {
    at: toLocalMs(match.slice(1, 8)),
    port,
    detail: transport,
    source,
  };
  if (transport === 'CC' && func === 'IOPortTransportState') {
    return { ...base, kind: up ? 'plug-in' : 'plug-out' };
  }
  if (transport !== 'USB2' || func !== 'IOPortTransportStateUSB2') {
    return null;
  }
  const kind = usb2Kind(port, up, active);
  return kind === null ? null : { ...base, kind };
}

/** Parses `log show --style compact` output into timeline events. */
export function parseSystemLog(text: string): TimelineEvent[] {
  const active = new Set<string>();
  const events: TimelineEvent[] = [];
  for (const line of text.split('\n')) {
    const match = LINE.exec(line);
    const event = match === null ? null : eventOf(match, active);
    if (event !== null) {
      events.push(event);
    }
  }
  return events;
}

function runLog(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'log',
      args,
      { timeout: TIMEOUT_MS, maxBuffer: MAX_BUFFER },
      (error, stdout) => (error === null ? resolve(stdout) : reject(error)),
    );
  });
}

export async function readSystemLog(
  sinceMinutes: number,
  run: LogRunner = runLog,
): Promise<TimelineEvent[]> {
  try {
    const text = await run([
      'show',
      '--style',
      'compact',
      '--last',
      `${Math.max(1, Math.ceil(sinceMinutes))}m`,
      '--predicate',
      PREDICATE,
    ]);
    return parseSystemLog(text);
  } catch {
    return [];
  }
}
