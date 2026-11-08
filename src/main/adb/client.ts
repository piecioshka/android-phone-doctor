import { execFile } from 'node:child_process';
import type { AdbDevice } from '../../shared/adb';
import { parseDevices } from './parse';

const DEVICES_TIMEOUT_MS = 10_000;
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;
/** Serials come from `adb devices`; this is a second guard before use. */
const SERIAL_PATTERN = /^[A-Za-z0-9._:-]+$/;

export interface ExecResult {
  /** Standard output followed by standard error. */
  output: string;
  /** Exit code; null when the process was killed or never started. */
  code: number | null;
  timedOut: boolean;
}

/** Runs `file` with `args` (no shell) and never rejects. */
export type ExecFn = (
  file: string,
  args: string[],
  timeoutMs: number,
) => Promise<ExecResult>;

function toText(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  return Buffer.isBuffer(value) ? value.toString('utf8') : '';
}

export const execAdb: ExecFn = (file, args, timeoutMs) =>
  new Promise((resolve) => {
    execFile(
      file,
      args,
      { timeout: timeoutMs, maxBuffer: MAX_OUTPUT_BYTES, encoding: 'buffer' },
      (error, stdout, stderr) => {
        const output = toText(stdout) + toText(stderr);
        if (error === null) {
          resolve({ output, code: 0, timedOut: false });
          return;
        }
        const code = typeof error.code === 'number' ? error.code : null;
        resolve({ output, code, timedOut: error.killed === true });
      },
    );
  });

export function isValidSerial(serial: string): boolean {
  return SERIAL_PATTERN.test(serial);
}

/** Thin wrapper over the adb binary. Only read-only commands are used. */
export class AdbClient {
  constructor(
    private readonly adbPath: string,
    private readonly exec: ExecFn = execAdb,
  ) {}

  async devices(): Promise<AdbDevice[]> {
    const result = await this.exec(
      this.adbPath,
      ['devices'],
      DEVICES_TIMEOUT_MS,
    );
    return parseDevices(result.output).filter((device) =>
      isValidSerial(device.serial),
    );
  }

  /** `adb -s <serial> shell <cmd>`; `cmd` is one argument for the phone. */
  shell(serial: string, cmd: string, timeoutMs: number): Promise<ExecResult> {
    if (!isValidSerial(serial)) {
      return Promise.reject(new Error('invalid adb serial'));
    }
    return this.exec(this.adbPath, ['-s', serial, 'shell', cmd], timeoutMs);
  }
}
