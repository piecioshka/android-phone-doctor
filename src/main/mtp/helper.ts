import { execFile, spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

export const HELPER_NAME = 'phone-doctor-mtp';

/** Programs known to hold the phone's MTP interface. They are only reported. */
export const KNOWN_HOLDERS: readonly string[] = [
  'ptpcamerad',
  'Image Capture',
  'Android File Transfer',
  'OpenMTP',
  'Smart Switch',
];

export type HelperEvent =
  | { event: 'listed'; total: number }
  | { event: 'copied'; path: string; size: number }
  | { event: 'skipped'; path: string }
  | { event: 'failed'; path: string; reason: string }
  | { event: 'finished'; copied: number; skipped: number; failed: number }
  | {
      event: 'storage';
      id: number;
      description: string;
      capacity: number;
      free: number;
    }
  | {
      event: 'entry';
      id: number;
      name: string;
      folder: boolean;
      size: number;
      mtime: number;
    }
  | { event: 'thumb'; id: number };

export interface HelperHandlers {
  onEvent: (event: HelperEvent) => void;
  /** `failure` is set when the helper could not start; `code` null is death by signal. */
  onExit: (code: number | null, failure?: string) => void;
}

export interface HelperProcess {
  kill: () => void;
}

/** Starts the helper with `args` and reports its JSON events and exit code. */
export type HelperSpawn = (
  args: string[],
  handlers: HelperHandlers,
) => HelperProcess;

export interface ResolveHelperInput {
  env: Record<string, string | undefined>;
  packaged: boolean;
  resourcesPath: string;
  root: string;
}

/** Test override first, then the packaged resources, then the dev build. */
export function resolveHelperPath(input: ResolveHelperInput): string {
  const override = input.env.PHONE_DOCTOR_HELPER;
  if (override !== undefined && override !== '') {
    return override;
  }
  if (input.packaged) {
    return join(input.resourcesPath, 'native', HELPER_NAME);
  }
  return join(input.root, 'release-native', HELPER_NAME);
}

function readNumber(source: Record<string, unknown>, key: string): number {
  const value = source[key];
  return typeof value === 'number' ? value : 0;
}

function readText(source: Record<string, unknown>, key: string): string {
  const value = source[key];
  return typeof value === 'string' ? value : '';
}

function readFlag(source: Record<string, unknown>, key: string): boolean {
  return source[key] === true;
}

type Source = Record<string, unknown>;

const BUILDERS = new Map<string, (source: Source) => HelperEvent>([
  ['listed', (s) => ({ event: 'listed', total: readNumber(s, 'total') })],
  [
    'copied',
    (s) => ({
      event: 'copied',
      path: readText(s, 'path'),
      size: readNumber(s, 'size'),
    }),
  ],
  ['skipped', (s) => ({ event: 'skipped', path: readText(s, 'path') })],
  [
    'failed',
    (s) => ({
      event: 'failed',
      path: readText(s, 'path'),
      reason: readText(s, 'reason'),
    }),
  ],
  [
    'storage',
    (s) => ({
      event: 'storage',
      id: readNumber(s, 'id'),
      description: readText(s, 'description'),
      capacity: readNumber(s, 'capacity'),
      free: readNumber(s, 'free'),
    }),
  ],
  [
    'entry',
    (s) => ({
      event: 'entry',
      id: readNumber(s, 'id'),
      name: readText(s, 'name'),
      folder: readFlag(s, 'folder'),
      size: readNumber(s, 'size'),
      mtime: readNumber(s, 'mtime'),
    }),
  ],
  ['thumb', (s) => ({ event: 'thumb', id: readNumber(s, 'id') })],
  [
    'finished',
    (s) => ({
      event: 'finished',
      copied: readNumber(s, 'copied'),
      skipped: readNumber(s, 'skipped'),
      failed: readNumber(s, 'failed'),
    }),
  ],
]);

/** Parses one protocol line, or returns null for anything not understood. */
export function parseHelperEvent(line: string): HelperEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const source = Object.fromEntries(Object.entries(value));
  const build = BUILDERS.get(String(source.event));
  return build === undefined ? null : build(source);
}

/**
 * Runs the real helper. The protocol arrives on its stdout (the helper moves
 * library chatter to stderr), so stderr is only drained.
 */
export function createSpawn(helperPath: string): HelperSpawn {
  return (args, handlers) => {
    const child = spawn(helperPath, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    createInterface({ input: child.stdout }).on('line', (line) => {
      const event = parseHelperEvent(line);
      if (event !== null) {
        handlers.onEvent(event);
      }
    });
    child.stderr.resume();
    let exited = false;
    const exitOnce = (code: number | null, failure?: string): void => {
      if (!exited) {
        exited = true;
        handlers.onExit(code, failure);
      }
    };
    child.on('error', (error) =>
      exitOnce(null, `cannot start the helper: ${error.message}`),
    );
    child.on('close', (code) => exitOnce(code));
    return { kill: () => void child.kill('SIGTERM') };
  };
}

function isRunning(name: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile('pgrep', ['-x', name], (error) => resolve(error === null));
  });
}

/** Names of the known programs that run right now. Never stops them. */
export async function findBusyProcesses(): Promise<string[]> {
  const found = await Promise.all(
    KNOWN_HOLDERS.map(async (name) => ((await isRunning(name)) ? name : null)),
  );
  return found.filter((name): name is string => name !== null);
}
