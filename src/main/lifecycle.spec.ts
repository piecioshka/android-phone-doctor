import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CopyJobState, JobStatus } from '../shared/files';
import { REPO_NAME, REPO_URL } from '../shared/repo';
import {
  decideOnWindowClose,
  stopOnQuit,
  shouldBlockSleep,
  trayIconPath,
  trayStatus,
} from './lifecycle';

function job(status: JobStatus, copied = 0, total = 0): CopyJobState {
  return {
    status,
    total,
    copied,
    skipped: 0,
    failed: [],
    current: null,
    destination: '/dest',
    detail: null,
  };
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return sourceFiles(path);
    }
    return /\.(ts|tsx)$/.test(name) && !name.endsWith('.spec.ts') ? [path] : [];
  });
}

describe('decideOnWindowClose', () => {
  it('hides the window so monitoring and copying continue', () => {
    expect(decideOnWindowClose(false)).toBe('hide');
  });

  it('lets the window close once the app is quitting', () => {
    expect(decideOnWindowClose(true)).toBe('close');
  });
});

describe('stopOnQuit', () => {
  it('cancels the copy, stops helpers, releases the blocker and restores ptpcamerad', () => {
    const calls: string[] = [];
    stopOnQuit({
      queue: { cancel: () => calls.push('queue') },
      browser: { dispose: () => calls.push('browser') },
      blocker: { release: () => calls.push('blocker') },
      service: { restore: () => calls.push('service') },
    });
    expect(calls).toEqual(['queue', 'browser', 'blocker', 'service']);
  });
});

describe('shouldBlockSleep', () => {
  it('blocks sleep only while a copy is running', () => {
    expect(shouldBlockSleep(job('running'))).toBe(true);
    const others: JobStatus[] = [
      'waiting-for-phone',
      'needs-unlock',
      'busy',
      'finished',
      'finished-with-errors',
      'destination-error',
      'cancelled',
    ];
    for (const status of others) {
      expect(shouldBlockSleep(job(status))).toBe(false);
    }
  });

  it('does not block sleep without a job', () => {
    expect(shouldBlockSleep(null)).toBe(false);
  });
});

describe('trayStatus', () => {
  it('shows copy progress while copying', () => {
    expect(trayStatus('usb', job('running', 3, 10))).toEqual({
      kind: 'copying',
      copied: 3,
      total: 10,
    });
  });

  it('falls back to the port state otherwise', () => {
    expect(trayStatus('usb', job('finished'))).toEqual({ kind: 'usb' });
    expect(trayStatus('none', null)).toEqual({ kind: 'none' });
  });
});

describe('trayIconPath', () => {
  it('resolves from the project in development', () => {
    expect(
      trayIconPath({ packaged: false, resourcesPath: '/r', root: '/app' }),
    ).toBe('/app/build/tray-iconTemplate.png');
  });

  it('resolves from resources when packaged', () => {
    expect(
      trayIconPath({ packaged: true, resourcesPath: '/r', root: '/app' }),
    ).toBe('/r/tray-iconTemplate.png');
  });
});

describe('background operation', () => {
  it('registers a login item only through the Open at login option', () => {
    const callers = sourceFiles('src').filter((path) =>
      readFileSync(path, 'utf8').includes('setLoginItemSettings'),
    );
    expect(callers.map((path) => path.split('/').pop())).toEqual([
      'login-item.ts',
    ]);
  });
});

describe('repository constant', () => {
  it('builds the URL from the repository name', () => {
    expect(REPO_URL).toBe(`https://github.com/piecioshka/${REPO_NAME}`);
  });

  it('is the only place that spells out the repository name', () => {
    const offenders = sourceFiles('src').filter(
      (path) =>
        !path.endsWith('shared/repo.ts') &&
        readFileSync(path, 'utf8').includes('android-phone-doctor'),
    );
    expect(offenders).toEqual([]);
  });
});
