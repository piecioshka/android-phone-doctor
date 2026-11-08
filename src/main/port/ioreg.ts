import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parse } from 'plist';
import type { RawRegistry } from './parse';

const run = promisify(execFile);
const TIMEOUT_MS = 10_000;
const MAX_BUFFER = 64 * 1024 * 1024;

/** Parses `ioreg -a` output; an empty output means no matching entries. */
export function parseIoregOutput(output: string): unknown[] {
  if (output.trim() === '') {
    return [];
  }
  const value: unknown = parse(output);
  return Array.isArray(value) ? value : [];
}

async function query(className: string, depth?: number): Promise<unknown[]> {
  const args = ['-a', '-r', '-l', '-c', className];
  if (depth !== undefined) {
    args.push('-d', String(depth));
  }
  const { stdout } = await run('ioreg', args, {
    timeout: TIMEOUT_MS,
    maxBuffer: MAX_BUFFER,
    encoding: 'utf8',
  });
  return parseIoregOutput(stdout);
}

/** Read-only: only queries the I/O registry, never talks to the phone. */
export async function readRegistry(): Promise<RawRegistry> {
  const [ports, cc, usb2, usb3, devices] = await Promise.all([
    query('AppleHPMInterfaceType10', 1),
    query('IOPortTransportStateCC', 2),
    query('IOPortTransportStateUSB2', 1),
    query('IOPortTransportStateUSB3', 1),
    query('IOUSBHostDevice'),
  ]);
  return { ports, cc, usb2, usb3, devices };
}
