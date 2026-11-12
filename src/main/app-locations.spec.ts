import { describe, expect, it } from 'vitest';
import {
  appLocations,
  displayPath,
  trashFolderName,
  trashLayout,
  uninstallTargets,
  type LocationContext,
} from './app-locations';

const HOME = '/Users/me';
const NAME = 'Android Phone Doctor';
const BUNDLE = `/Applications/${NAME}.app`;
const USER_DATA = `${HOME}/Library/Application Support/${NAME}`;
const PREFERENCES = `${HOME}/Library/Preferences/com.piecioshka.phone-doctor.plist`;
const CACHES = `${HOME}/Library/Caches/com.piecioshka.phone-doctor`;

const installed: LocationContext = {
  home: HOME,
  bundle: BUNDLE,
  userData: USER_DATA,
  isolated: false,
};

describe('uninstallTargets', () => {
  it('lists the app first, then its data and what macOS keeps for it', () => {
    expect(uninstallTargets(installed)).toEqual([
      BUNDLE,
      USER_DATA,
      PREFERENCES,
      CACHES,
      `${HOME}/Library/HTTPStorages/com.piecioshka.phone-doctor`,
      `${HOME}/Library/Logs/${NAME}`,
      `${HOME}/Library/Saved Application State/com.piecioshka.phone-doctor.savedState`,
    ]);
  });

  it('has no bundle in a development run', () => {
    const targets = uninstallTargets({ ...installed, bundle: null });

    expect(targets[0]).toBe(USER_DATA);
    expect(targets).not.toContain(BUNDLE);
  });

  it('leaves the system locations alone with an isolated data folder', () => {
    const isolated: LocationContext = {
      home: HOME,
      bundle: null,
      userData: '/repo/tmp/e2e/run-1/user-data',
      isolated: true,
    };

    expect(uninstallTargets(isolated)).toEqual([isolated.userData]);
  });
});

describe('displayPath', () => {
  it('shortens the home folder to a tilde', () => {
    expect(displayPath(USER_DATA, HOME)).toBe(
      `~/Library/Application Support/${NAME}`,
    );
    expect(displayPath(HOME, HOME)).toBe('~');
  });

  it('keeps paths outside the home folder, lookalikes included', () => {
    expect(displayPath(BUNDLE, HOME)).toBe(BUNDLE);
    expect(displayPath('/Users/merlin/file', HOME)).toBe('/Users/merlin/file');
  });
});

describe('appLocations', () => {
  it('lists only what exists, with a path to show', () => {
    const existing = new Set([BUNDLE, USER_DATA, PREFERENCES]);

    expect(appLocations(installed, (path) => existing.has(path))).toEqual([
      { path: BUNDLE, display: BUNDLE },
      {
        path: USER_DATA,
        display: `~/Library/Application Support/${NAME}`,
      },
      {
        path: PREFERENCES,
        display: '~/Library/Preferences/com.piecioshka.phone-doctor.plist',
      },
    ]);
  });

  it('is empty when nothing exists', () => {
    expect(appLocations(installed, () => false)).toEqual([]);
  });
});

describe('trashFolderName', () => {
  it('is the app name with the local ISO date', () => {
    const MARCH = 2;
    const date = new Date(2026, MARCH, 5, 23, 59);

    expect(trashFolderName(date)).toBe(`${NAME} 2026-03-05`);
  });
});

describe('trashLayout', () => {
  const FOLDER = `/staging/${NAME} 2026-11-12`;

  it('keeps each path relative to the home folder or the disk root', () => {
    expect(trashLayout([BUNDLE, USER_DATA, CACHES], HOME, FOLDER)).toEqual([
      { source: BUNDLE, destination: `${FOLDER}/Applications/${NAME}.app` },
      {
        source: USER_DATA,
        destination: `${FOLDER}/Library/Application Support/${NAME}`,
      },
      {
        source: CACHES,
        destination: `${FOLDER}/Library/Caches/com.piecioshka.phone-doctor`,
      },
    ]);
  });

  it('never gives two locations the same destination', () => {
    const moves = trashLayout(uninstallTargets(installed), HOME, FOLDER);
    const destinations = new Set(moves.map((move) => move.destination));

    expect(destinations.size).toBe(moves.length);
  });
});
