import { execFile } from 'node:child_process';
import { rename, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);

const APP_NAME = 'Phone Doctor';
const TARGET = `/Applications/${APP_NAME}.app`;
const STAGING = `/Applications/.${APP_NAME}.new.app`;
const BUILT = 'release/mac-arm64/Phone Doctor.app';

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
      await rm(TARGET, { recursive: true, force: true });
      await rename(STAGING, TARGET);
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
