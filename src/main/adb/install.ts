import { execFile } from 'node:child_process';
import {
  accessSync,
  constants,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { delimiter, join } from 'node:path';

export const PLATFORM_TOOLS_URL =
  'https://dl.google.com/android/repository/platform-tools-latest-darwin.zip';
const FOLDER = 'platform-tools';
const VERSION_TIMEOUT_MS = 10_000;
const DITTO = '/usr/bin/ditto';

export interface InstallOptions {
  env: Record<string, string | undefined>;
  userDataDir: string;
  /** Saves `url` to `destination`. The only code that touches the network. */
  download: (url: string, destination: string) => Promise<void>;
  /** Unpacks `zip` into the existing folder `target`. */
  extract: (zip: string, target: string) => Promise<void>;
  /** True when `adb version` runs. */
  runVersion: (adbPath: string) => Promise<boolean>;
}

type LookupOptions = Pick<InstallOptions, 'env' | 'userDataDir'>;

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function ownAdb(userDataDir: string): string {
  return join(userDataDir, FOLDER, 'adb');
}

/** PHONE_DOCTOR_ADB, then `adb` on PATH, then the copy in the app folder. */
export function resolveAdb(options: LookupOptions): string | null {
  const override = options.env.PHONE_DOCTOR_ADB;
  const pathDirs = (options.env.PATH ?? '').split(delimiter).filter(Boolean);
  const candidates = [
    ...(override ? [override] : []),
    ...pathDirs.map((dir) => join(dir, 'adb')),
    ownAdb(options.userDataDir),
  ];
  return candidates.find(isExecutable) ?? null;
}

async function downloadFile(url: string, destination: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`download failed: ${response.status}`);
  }
  writeFileSync(destination, Buffer.from(await response.arrayBuffer()));
}

function run(file: string, args: string[], timeout: number): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(file, args, { timeout }, (error) => resolve(error === null));
  });
}

export function defaultInstallOptions(userDataDir: string): InstallOptions {
  return {
    env: process.env,
    userDataDir,
    download: downloadFile,
    extract: (zip, target) =>
      run(DITTO, ['-x', '-k', zip, target], VERSION_TIMEOUT_MS * 12).then(
        (ok) => {
          if (!ok) {
            throw new Error('unzip failed');
          }
        },
      ),
    runVersion: (adbPath) => run(adbPath, ['version'], VERSION_TIMEOUT_MS),
  };
}

/** Downloads into a work folder, verifies, then renames into place. */
async function install(options: InstallOptions): Promise<string | null> {
  mkdirSync(options.userDataDir, { recursive: true });
  const work = mkdtempSync(join(options.userDataDir, 'adb-install-'));
  try {
    const zip = join(work, 'platform-tools.zip');
    await options.download(PLATFORM_TOOLS_URL, zip);
    await options.extract(zip, work);
    const candidate = join(work, FOLDER, 'adb');
    if (!(await options.runVersion(candidate))) {
      return null;
    }
    const target = join(options.userDataDir, FOLDER);
    rmSync(target, { recursive: true, force: true });
    renameSync(join(work, FOLDER), target);
    return ownAdb(options.userDataDir);
  } catch {
    return null;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/**
 * Path to a working adb. Downloads only when `consent` is true and nothing
 * is installed; without consent no network call happens.
 */
export async function ensureAdb(
  consent: boolean,
  options: InstallOptions,
): Promise<string | null> {
  const existing = resolveAdb(options);
  if (existing !== null || !consent) {
    return existing;
  }
  return install(options);
}
