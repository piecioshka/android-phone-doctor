import { basename, dirname } from 'node:path';

const BUNDLE_SUFFIX = '.app';

export interface UninstallContext {
  packaged: boolean;
  execPath: string;
  userData: string;
  appName: string;
}

export interface UninstallOps {
  trash: (path: string) => Promise<void>;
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

/**
 * Moves the app to the Trash, then deletes its data after quitting. Data is
 * kept when the app could not be moved, so a failure leaves everything working.
 * Copied photos live outside the data folder and are never touched.
 */
export async function uninstall(
  context: UninstallContext,
  ops: UninstallOps,
): Promise<boolean> {
  const bundle = appBundlePath(context.execPath);
  if (bundle === null || !canUninstall(context)) {
    return false;
  }
  try {
    await ops.trash(bundle);
  } catch {
    return false;
  }
  ops.removeAfterExit(context.userData);
  ops.quit();
  return true;
}
