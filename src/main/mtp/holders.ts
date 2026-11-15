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

/** Process names that hold an MTP interface, from `ioreg -a -r -c IOUSBHostInterface`. */
export function parseMtpOwners(entries: unknown[]): string[] {
  const owners = new Set<string>();
  for (const entry of entries.map(record)) {
    const owner = entry.UsbExclusiveOwner;
    const name = ownerName(owner);
    if (name !== null && isMtpInterface(entry) && name !== HELPER_NAME) {
      owners.add(name);
    }
  }
  return [...owners];
}

/** Read-only: asks the I/O registry who claimed the phone's MTP interface. */
export async function readMtpOwners(): Promise<string[]> {
  try {
    const { stdout } = await run(
      'ioreg',
      ['-a', '-r', '-c', 'IOUSBHostInterface'],
      { timeout: TIMEOUT_MS, maxBuffer: MAX_BUFFER, encoding: 'utf8' },
    );
    return parseMtpOwners(parseIoregOutput(stdout));
  } catch {
    return [];
  }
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

export type StopSignal = 'TERM' | 'KILL';

export interface ReleaseDeps {
  owners: () => Promise<string[]>;
  /** Keeps launchd from starting ptpcamerad again on the next IPC call. */
  disable: () => Promise<void>;
  enable: () => void;
  stop: (signal: StopSignal) => Promise<void>;
  wait: (ms: number) => Promise<void>;
}

/** Time macOS gets to let go of the interface after a signal. */
const SETTLE_MS = 1000;
const SERVICE_LABEL = 'com.apple.ptpcamerad';

function serviceTarget(): string {
  return `gui/${String(process.getuid?.() ?? 0)}/${SERVICE_LABEL}`;
}

async function stopSystemService(signal: StopSignal): Promise<void> {
  await run('killall', [`-${signal}`, SYSTEM_SERVICE], {
    timeout: TIMEOUT_MS,
  });
}

/**
 * Lets launchd start ptpcamerad again. Synchronous, so it also runs while the
 * app quits. Enabling a service that is not disabled changes nothing.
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
  owners: readMtpOwners,
  disable: async () => {
    await run('launchctl', ['disable', serviceTarget()], {
      timeout: TIMEOUT_MS,
    });
  },
  enable: restoreSystemService,
  stop: stopSystemService,
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

async function stillHeld(deps: ReleaseDeps): Promise<boolean> {
  await deps.wait(SETTLE_MS);
  return (await deps.owners()).includes(SYSTEM_SERVICE);
}

async function sendAndCheck(
  deps: ReleaseDeps,
  signal: StopSignal,
): Promise<boolean> {
  try {
    await deps.stop(signal);
  } catch {
    // killall fails when the process is already gone; the registry decides.
  }
  return stillHeld(deps);
}

async function stopUntilFree(deps: ReleaseDeps): Promise<boolean> {
  if (!(await sendAndCheck(deps, 'TERM'))) {
    return true;
  }
  return !(await sendAndCheck(deps, 'KILL'));
}

/**
 * Stops ptpcamerad, only while it holds the phone. A plain kill is not enough:
 * icdd wakes it again at once and it grabs the phone back, so launchd is told
 * not to start it until `restoreSystemService`. True once the registry shows
 * it let go; on failure the service is enabled again right away.
 */
export async function releasePhone(
  deps: ReleaseDeps = SYSTEM_RELEASE,
): Promise<boolean> {
  const owners = await deps.owners();
  if (!owners.includes(SYSTEM_SERVICE)) {
    return false;
  }
  try {
    await deps.disable();
  } catch {
    // Still worth a try: the phone may be free long enough for the helper.
  }
  const freed = await stopUntilFree(deps);
  if (!freed) {
    deps.enable();
  }
  return freed;
}
