import { basename, dirname } from 'node:path';
import type { UninstallResult, UninstallTexts } from '../shared/api';
import type { TrashMove } from './app-locations';

const BUNDLE_SUFFIX = '.app';
const MAX_TEXT_LENGTH = 1000;

export interface UninstallContext {
  packaged: boolean;
  execPath: string;
  userData: string;
  appName: string;
}

export interface UninstallOps {
  /** Native confirmation; true when the user agreed. */
  confirm: (texts: UninstallTexts) => Promise<boolean>;
  /** Existing locations to remove, the app bundle first. */
  moves: () => TrashMove[];
  /** Moves one location into the dated folder, or to the Trash on its own. */
  move: (move: TrashMove) => Promise<void>;
  /** Moves the dated folder to the Trash. */
  finish: () => Promise<void>;
  /** Deletes the folder once this process has exited. */
  removeAfterExit: (path: string) => void;
  quit: () => void;
}

/** `<App>.app/Contents/MacOS/<App>` gives `<App>.app`; null when not in a bundle. */
export function appBundlePath(execPath: string): string | null {
  const bundle = dirname(dirname(dirname(execPath)));
  return bundle.endsWith(BUNDLE_SUFFIX) ? bundle : null;
}

/**
 * Only an installed app can remove itself, and only when the data folder is
 * unmistakably its own, so a redirected path can never be deleted.
 */
export function canUninstall(context: UninstallContext): boolean {
  return (
    context.packaged &&
    appBundlePath(context.execPath) !== null &&
    basename(context.userData) === context.appName
  );
}

function isText(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length < MAX_TEXT_LENGTH
  );
}

/** The dialog texts come from the renderer, in the language it shows. */
export function uninstallTextsFrom(request: unknown): UninstallTexts | null {
  if (typeof request !== 'object' || request === null) {
    return null;
  }
  const { message, detail, confirm, cancel } = Object.fromEntries(
    Object.entries(request),
  );
  return isText(message) && isText(detail) && isText(confirm) && isText(cancel)
    ? { message, detail, confirm, cancel }
    : null;
}

/** The rest goes on a best effort: one stubborn cache must not stop the rest. */
async function moveRemaining(
  moves: TrashMove[],
  ops: UninstallOps,
): Promise<void> {
  for (const move of moves) {
    try {
      await ops.move(move);
    } catch {
      // Stays behind; the app itself is already on its way to the Trash.
    }
  }
}

/** False when the app itself stayed where it was; nothing else is moved then. */
async function moveEverything(ops: UninstallOps): Promise<boolean> {
  const [bundle, ...rest] = ops.moves();
  if (bundle === undefined) {
    return false;
  }
  try {
    await ops.move(bundle);
  } catch {
    return false;
  }
  await moveRemaining(rest, ops);
  await ops.finish();
  return true;
}

/**
 * Asks first, then gathers the app and everything it left on disk in one
 * dated folder in the Trash and quits. Nothing is touched when the app
 * itself could not be moved, so a failure leaves everything working.
 * Copied photos live outside these locations and are never touched.
 */
export async function uninstall(
  context: UninstallContext,
  request: unknown,
  ops: UninstallOps,
): Promise<UninstallResult> {
  const texts = uninstallTextsFrom(request);
  if (texts === null || !canUninstall(context)) {
    return 'refused';
  }
  if (!(await ops.confirm(texts))) {
    return 'cancelled';
  }
  if (!(await moveEverything(ops))) {
    return 'failed';
  }
  ops.removeAfterExit(context.userData);
  ops.quit();
  return 'done';
}
