import { isAbsolute, join, relative } from 'node:path';
import type { AppLocation } from '../shared/api';

export const BUNDLE_ID = 'com.piecioshka.phone-doctor';
export const APP_NAME = 'Android Phone Doctor';

const DAY_LENGTH = 2;

export interface LocationContext {
  home: string;
  /** Null in a development run, which has no bundle of its own. */
  bundle: string | null;
  userData: string;
  /** A data folder moved elsewhere (tests): system locations are not ours. */
  isolated: boolean;
}

/**
 * Everything the app leaves on disk. With an isolated data folder the system
 * locations belong to the real install and stay out of the list. Copied
 * photos are the user's files and are never part of it.
 */
export function uninstallTargets(context: LocationContext): string[] {
  const own = [context.bundle, context.userData].filter(
    (target) => target !== null,
  );
  if (context.isolated) {
    return own;
  }
  const library = join(context.home, 'Library');
  return [
    ...own,
    join(library, 'Preferences', `${BUNDLE_ID}.plist`),
    join(library, 'Caches', BUNDLE_ID),
    join(library, 'HTTPStorages', BUNDLE_ID),
    join(library, 'Logs', APP_NAME),
    join(library, 'Saved Application State', `${BUNDLE_ID}.savedState`),
  ];
}

/** A path for people to read: inside the home folder it starts with `~`. */
export function displayPath(target: string, home: string): string {
  if (target === home) {
    return '~';
  }
  return target.startsWith(`${home}/`)
    ? `~${target.slice(home.length)}`
    : target;
}

/** The places that hold files of the app right now, missing ones left out. */
export function appLocations(
  context: LocationContext,
  exists: (path: string) => boolean,
): AppLocation[] {
  return uninstallTargets(context)
    .filter((target) => exists(target))
    .map((target) => ({
      path: target,
      display: displayPath(target, context.home),
    }));
}

function pad(value: number): string {
  return String(value).padStart(DAY_LENGTH, '0');
}

/** The single folder an uninstall leaves in the Trash, dated in local time. */
export function trashFolderName(date: Date): string {
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${APP_NAME} ${day}`;
}

export interface TrashMove {
  source: string;
  destination: string;
}

/**
 * Where each target goes inside the trash folder. Paths keep their place
 * relative to the home folder (or to the disk root outside it), so two
 * folders with the same name never collide.
 */
export function trashLayout(
  targets: string[],
  home: string,
  folder: string,
): TrashMove[] {
  return targets.map((source) => {
    const fromHome = relative(home, source);
    const inside = !fromHome.startsWith('..') && !isAbsolute(fromHome);
    return {
      source,
      destination: join(folder, inside ? fromHome : relative('/', source)),
    };
  });
}
