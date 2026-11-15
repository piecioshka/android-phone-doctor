import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { parseIoregOutput } from '../port/ioreg';
import { HELPER_NAME } from './helper';

const run = promisify(execFile);
const TIMEOUT_MS = 10_000;
const MAX_BUFFER = 16 * 1024 * 1024;

/** The macOS camera service that claims MTP phones on its own. */
export const SYSTEM_SERVICE = 'ptpcamerad';

/** Apps that may hold the phone, reported only when the registry names nobody. */
export const KNOWN_HOLDERS: readonly string[] = [
  'Image Capture',
  'Android File Transfer',
  'OpenMTP',
  'Smart Switch',
];

/** USB class of still image devices, which MTP phones use. */
const STILL_IMAGE_CLASS = 6;
const OWNER_PATTERN = /^pid \d+, (.+)$/;

function record(entry: unknown): Record<string, unknown> {
  return typeof entry === 'object' && entry !== null
    ? Object.fromEntries(Object.entries(entry))
    : {};
}

function isMtpInterface(entry: Record<string, unknown>): boolean {
  if (entry.bInterfaceClass === STILL_IMAGE_CLASS) {
    return true;
  }
  const names = [entry.IORegistryEntryName, entry['USB Interface Name']];
  return names.some((name) => typeof name === 'string' && name.includes('MTP'));
}

/** `pid 1159, ptpcamerad` gives the name; kernel drivers have no pid. */
function ownerName(owner: unknown): string | null {
  const match = typeof owner === 'string' ? OWNER_PATTERN.exec(owner) : null;
  return match?.[1] ?? null;
}

/** Every process that claimed an MTP interface, the app's own helper too. */
export function parseMtpClaims(entries: unknown[]): string[] {
  const owners = new Set<string>();
  for (const entry of entries.map(record)) {
    const name = ownerName(entry.UsbExclusiveOwner);
    if (name !== null && isMtpInterface(entry)) {
      owners.add(name);
    }
  }
  return [...owners];
}

/** Other processes that hold an MTP interface, from `ioreg -a -r -c IOUSBHostInterface`. */
export function parseMtpOwners(entries: unknown[]): string[] {
  return parseMtpClaims(entries).filter((name) => name !== HELPER_NAME);
}

/** Read-only: asks the I/O registry who claimed the phone's MTP interface. */
export async function readMtpClaims(): Promise<string[]> {
  try {
    const { stdout } = await run(
      'ioreg',
      ['-a', '-r', '-c', 'IOUSBHostInterface'],
      { timeout: TIMEOUT_MS, maxBuffer: MAX_BUFFER, encoding: 'utf8' },
    );
    return parseMtpClaims(parseIoregOutput(stdout));
  } catch {
    return [];
  }
}

export async function readMtpOwners(): Promise<string[]> {
  return (await readMtpClaims()).filter((name) => name !== HELPER_NAME);
}

function isRunning(name: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile('pgrep', ['-x', name], (error) => resolve(error === null));
  });
}

async function runningKnownHolders(): Promise<string[]> {
  const found = await Promise.all(
    KNOWN_HOLDERS.map(async (name) => ((await isRunning(name)) ? name : null)),
  );
  return found.filter((name): name is string => name !== null);
}

export interface HolderSources {
  owners: () => Promise<string[]>;
  running: () => Promise<string[]>;
}

const SYSTEM_SOURCES: HolderSources = {
  owners: readMtpOwners,
  running: runningKnownHolders,
};

/**
 * The process that claimed the phone, as the registry reports it. Only when it
 * names nobody, the known apps that run right now. Never stops anything.
 */
export async function findPhoneHolders(
  sources: HolderSources = SYSTEM_SOURCES,
): Promise<string[]> {
  const owners = await sources.owners();
  return owners.length > 0 ? owners : sources.running();
}

export interface ReleaseDeps {
  /** Every claim on the MTP interface, the app's helper included. */
  claims: () => Promise<string[]>;
  kill: () => Promise<void>;
  wait: (ms: number) => Promise<void>;
  now: () => number;
}

/** How often the registry is checked while ptpcamerad is kept away. */
const POLL_MS = 150;
/** How long the first kill may take to free the phone. */
const FREE_WITHIN_MS = 5000;
/**
 * How long ptpcamerad is kept away after that. launchd holds back a service
 * that died within 10 s of its start, so a few quick kills keep it down long
 * enough for the helper to claim the phone.
 */
const GUARD_MS = 30_000;
const SERVICE_LABEL = 'com.apple.ptpcamerad';

function serviceTarget(): string {
  return `gui/${String(process.getuid?.() ?? 0)}/${SERVICE_LABEL}`;
}

/**
 * Clears a launchd disable left by an earlier version of the release, which
 * did not stop launchd anyway. Synchronous, so it also runs while the app
 * quits. Enabling a service that is not disabled changes nothing.
 */
export function restoreSystemService(): void {
  try {
    execFileSync('launchctl', ['enable', serviceTarget()], {
      timeout: TIMEOUT_MS,
    });
  } catch {
    // Nothing else can be done; the next start of the app tries again.
  }
}

const SYSTEM_RELEASE: ReleaseDeps = {
  claims: readMtpClaims,
  kill: async () => {
    await run('killall', ['-KILL', SYSTEM_SERVICE], { timeout: TIMEOUT_MS });
  },
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now(),
};

async function killQuietly(deps: ReleaseDeps): Promise<void> {
  try {
    await deps.kill();
  } catch {
    // killall fails when the process is already gone; the registry decides.
  }
}

/**
 * Kills ptpcamerad whenever it holds the phone, until `untilMs`. Ends early
 * once the helper holds the phone, or, with `untilFree`, as soon as
 * ptpcamerad does not. Resolves with whether the phone ended up free of it.
 */
async function keepAway(
  deps: ReleaseDeps,
  untilMs: number,
  untilFree: boolean,
): Promise<boolean> {
  let free = false;
  while (deps.now() < untilMs) {
    const claims = await deps.claims();
    if (claims.includes(HELPER_NAME)) {
      return true;
    }
    free = !claims.includes(SYSTEM_SERVICE);
    if (free && untilFree) {
      return true;
    }
    if (!free) {
      await killQuietly(deps);
    }
    await deps.wait(POLL_MS);
  }
  return free;
}

/**
 * Kills ptpcamerad, only while it holds the phone. icdd wakes it again at
 * once, so it keeps being killed in the background until the helper holds
 * the phone or the guard runs out. True once the phone was free of it.
 */
export async function releasePhone(
  deps: ReleaseDeps = SYSTEM_RELEASE,
): Promise<boolean> {
  const claims = await deps.claims();
  if (!claims.includes(SYSTEM_SERVICE)) {
    return false;
  }
  const freed = await keepAway(deps, deps.now() + FREE_WITHIN_MS, true);
  if (freed) {
    void keepAway(deps, deps.now() + GUARD_MS, false);
  }
  return freed;
}
