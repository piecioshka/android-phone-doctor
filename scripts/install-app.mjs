import { execFile } from 'node:child_process';
import { access, rename, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);

const APP_NAME = 'Android Phone Doctor';
const TARGET = `/Applications/${APP_NAME}.app`;
const STAGING = `/Applications/.${APP_NAME}.new.app`;
const OLD = `/Applications/.${APP_NAME}.old.app`;
const BUILT = 'release/mac-arm64/Android Phone Doctor.app';

/**
 * Builds, quits the running app, copies the new one next to the old one and
 * swaps them. A failed build never touches the installed app.
 * @param {{ build: () => Promise<void>, quit: () => Promise<void>, copyNew: () => Promise<void>, swap: () => Promise<void> }} ops
 */
export async function installApp(ops) {
  await ops.build();
  await ops.quit();
  await ops.copyNew();
  await ops.swap();
}

/**
 * Replaces `target` with `staging` without ever leaving the user without an
 * app: the old app is renamed aside first and restored if the swap fails.
 * @param {{ target: string, staging: string, old: string }} paths
 * @param {{ rename: (from: string, to: string) => Promise<void>, rm: (path: string, options: object) => Promise<void>, exists: (path: string) => Promise<boolean> }} fs
 */
export async function swapApp({ target, staging, old }, fs) {
  await fs.rm(old, { recursive: true, force: true });
  const hadOld = await fs.exists(target);
  if (hadOld) {
    await fs.rename(target, old);
  }
  try {
    await fs.rename(staging, target);
  } catch (error) {
    if (hadOld) {
      await fs.rename(old, target);
    }
    throw error;
  }
  await fs.rm(old, { recursive: true, force: true });
}

const realFs = {
  rename,
  rm,
  exists: (path) =>
    access(path).then(
      () => true,
      () => false,
    ),
};

export function realOps() {
  return {
    build: async () => {
      await run('npm', ['run', 'package'], { maxBuffer: 64 * 1024 * 1024 });
    },
    quit: async () => {
      try {
        await run('osascript', ['-e', `quit app "${APP_NAME}"`]);
      } catch {
        // The app is not running.
      }
    },
    copyNew: async () => {
      await rm(STAGING, { recursive: true, force: true });
      await run('ditto', [BUILT, STAGING]);
    },
    swap: async () => {
      await swapApp({ target: TARGET, staging: STAGING, old: OLD }, realFs);
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  installApp(realOps()).then(
    () => console.log(`Installed ${TARGET}`),
    (error) => {
      console.error(error);
      process.exitCode = 1;
    },
  );
}
