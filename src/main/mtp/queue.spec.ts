import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHONE_NOT_RESPONDING } from '../../shared/files';
import type { PhoneState } from '../../shared/types';
import type { HelperEvent, HelperHandlers, HelperSpawn } from './helper';
import {
  CopyQueue,
  defaultDestination,
  DEFAULT_ROOTS,
  MAX_NO_PROGRESS_PASSES,
} from './queue';

const USB: PhoneState = {
  kind: 'usb',
  port: 'Port-USB-C@1',
  device: {
    vendorId: 1,
    productId: 2,
    name: 'Phone',
    modeKey: 'mtp',
    interfaces: [],
    adbEnabled: false,
    mtpAvailable: true,
  },
};
const CHARGING: PhoneState =
  USB.kind === 'usb'
    ? { ...USB, device: { ...USB.device, mtpAvailable: false } }
    : USB;
const NONE: PhoneState = { kind: 'none' };
const RETRY_MS = 2000;

interface Launch {
  args: string[];
  handlers: HelperHandlers;
  kill: ReturnType<typeof vi.fn>;
}

let appData: string;

beforeEach(() => {
  vi.useFakeTimers();
  appData = mkdtempSync(join(tmpdir(), 'phone-doctor-queue-'));
});

afterEach(() => {
  vi.useRealTimers();
  rmSync(appData, { recursive: true, force: true });
});

function scripted(): { spawn: HelperSpawn; launches: Launch[] } {
  const launches: Launch[] = [];
  const spawn: HelperSpawn = (args, handlers) => {
    const kill = vi.fn();
    launches.push({ args, handlers, kill });
    return { kill };
  };
  return { spawn, launches };
}

function makeQueue(spawn: HelperSpawn, busy: string[] = []): CopyQueue {
  return new CopyQueue({
    spawn,
    appDataPath: appData,
    findBusy: () => Promise.resolve(busy),
    retryMs: RETRY_MS,
  });
}

function begin(queue: CopyQueue): void {
  queue.handleSnapshot({ state: USB });
  queue.start({ destination: '/dest', roots: ['DCIM'] });
}

function last(launches: Launch[]): Launch {
  const launch = launches.at(-1);
  if (launch === undefined) {
    throw new Error('helper was not launched');
  }
  return launch;
}

async function exit(
  launches: Launch[],
  code: number | null,
  failure?: string,
): Promise<void> {
  last(launches).handlers.onExit(code, failure);
  await vi.advanceTimersByTimeAsync(0);
}

describe('defaults', () => {
  it('builds the default destination from the device id', () => {
    expect(defaultDestination('/Users/me', 'abc')).toBe(
      '/Users/me/Pictures/Android Phone Doctor/abc',
    );
    expect(DEFAULT_ROOTS).toEqual([
      'Android/media/com.whatsapp',
      'DCIM',
      'Download',
      'Facebook Messenger',
      'Pictures',
    ]);
  });
});

describe('CopyQueue exit codes', () => {
  it('runs one helper process and reports progress', () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);

    begin(queue);
    queue.start({ destination: '/other', roots: ['DCIM'] });
    last(launches).handlers.onEvent({ event: 'listed', total: 3 });
    last(launches).handlers.onEvent({
      event: 'copied',
      path: 'a.jpg',
      size: 1,
    });
    last(launches).handlers.onEvent({ event: 'skipped', path: 'b.jpg' });

    expect(launches).toHaveLength(1);
    expect(queue.state()).toMatchObject({
      status: 'running',
      total: 3,
      copied: 1,
      skipped: 1,
      current: 'a.jpg',
      destination: '/dest',
    });
  });

  it('waits for the phone on exit 4 and resumes on the next usb snapshot', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    queue.start({ destination: '/dest', roots: ['DCIM'] });

    await exit(launches, 4);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(queue.state().status).toBe('waiting-for-phone');
    expect(launches).toHaveLength(1);

    queue.handleSnapshot({ state: NONE });
    expect(launches).toHaveLength(1);
    queue.handleSnapshot({ state: USB });

    expect(launches).toHaveLength(2);
    expect(queue.state().status).toBe('running');
  });

  it('asks to unlock on exit 3 and retries every 2 seconds', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);

    await exit(launches, 3);
    expect(queue.state().status).toBe('needs-unlock');
    await vi.advanceTimersByTimeAsync(RETRY_MS - 1);
    expect(launches).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(launches).toHaveLength(2);

    await exit(launches, 3);
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(launches).toHaveLength(3);
  });

  it('reports the known holders on exit 7', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn, ['Image Capture', 'OpenMTP']);
    begin(queue);

    await exit(launches, 7);

    expect(queue.state()).toMatchObject({
      status: 'busy',
      detail: 'Image Capture, OpenMTP',
    });
  });

  it('stops on exit 6 and never retries', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);

    await exit(launches, 6);
    await vi.advanceTimersByTimeAsync(60_000);
    queue.handleSnapshot({ state: NONE });
    queue.handleSnapshot({ state: USB });

    expect(queue.state().status).toBe('destination-error');
    expect(launches).toHaveLength(1);
  });

  it('finishes only on exit 0', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);

    await exit(launches, 0);

    expect(queue.state().status).toBe('finished');
    expect(launches).toHaveLength(1);
  });

  it('never finishes on an unexpected exit', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);

    await exit(launches, 70);

    expect(queue.state().status).toBe('finished-with-errors');
    expect(queue.state().detail).toBe('helper exited with code 70');
  });

  it('retries exit 5 for at most 3 passes without progress', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);

    for (let pass = 1; pass < MAX_NO_PROGRESS_PASSES; pass += 1) {
      await exit(launches, 5);
      await vi.advanceTimersByTimeAsync(RETRY_MS);
      expect(queue.state().status).toBe('running');
      expect(launches).toHaveLength(pass + 1);
    }
    await exit(launches, 5);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(queue.state().status).toBe('finished-with-errors');
    expect(launches).toHaveLength(MAX_NO_PROGRESS_PASSES);
  });

  it('does not count a pass that copied something', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);

    for (let pass = 0; pass < 5; pass += 1) {
      last(launches).handlers.onEvent({
        event: 'copied',
        path: `${pass}.jpg`,
        size: 1,
      });
      await exit(launches, 5);
      await vi.advanceTimersByTimeAsync(RETRY_MS);
    }

    expect(queue.state().status).toBe('running');
    expect(launches).toHaveLength(6);
  });

  it('gives a real phone restart a fresh set of attempts', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);
    await exit(launches, 4);
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    await exit(launches, 4);
    await vi.advanceTimersByTimeAsync(RETRY_MS);

    queue.handleSnapshot({ state: NONE });
    queue.handleSnapshot({ state: USB });
    await exit(launches, 4);
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    await exit(launches, 4);
    await vi.advanceTimersByTimeAsync(RETRY_MS);

    expect(queue.state().status).toBe('running');
  });
});

describe('CopyQueue resilience', () => {
  it('does not launch on a charging-only snapshot and burns no pass', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    queue.start({ destination: '/dest', roots: ['DCIM'] });
    await exit(launches, 4);

    queue.handleSnapshot({ state: CHARGING });
    expect(launches).toHaveLength(1);
    expect(queue.state().status).toBe('waiting-for-phone');

    queue.handleSnapshot({ state: USB });
    expect(launches).toHaveLength(2);
    expect(queue.state().status).toBe('running');
  });

  it('keeps waiting through repeated charging-only passes of a restart', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    queue.start({ destination: '/dest', roots: ['DCIM'] });
    await exit(launches, 4);

    for (let i = 0; i < 5; i += 1) {
      queue.handleSnapshot({ state: NONE });
      queue.handleSnapshot({ state: CHARGING });
    }

    expect(launches).toHaveLength(1);
    expect(queue.state().status).toBe('waiting-for-phone');
  });

  it('launches the helper without the defer list when it cannot be written', () => {
    const blocker = join(appData, 'blocker');
    writeFileSync(blocker, 'a file, not a folder');
    const { spawn, launches } = scripted();
    const queue = new CopyQueue({
      spawn,
      appDataPath: blocker,
      findBusy: () => Promise.resolve([]),
      retryMs: RETRY_MS,
    });

    begin(queue);

    expect(launches).toHaveLength(1);
    expect(last(launches).args).toEqual(['copy', '/dest', 'DCIM']);
    expect(queue.state().status).toBe('running');
  });

  it('treats death by signal like exit 4 and resumes with the phone', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    queue.start({ destination: '/dest', roots: ['DCIM'] });

    await exit(launches, null);
    expect(queue.state().status).toBe('waiting-for-phone');
    queue.handleSnapshot({ state: USB });

    expect(launches).toHaveLength(2);
  });

  async function hang(launches: Launch[], code: number | null): Promise<void> {
    for (let pass = 0; pass < MAX_NO_PROGRESS_PASSES; pass += 1) {
      await exit(launches, code);
      await vi.advanceTimersByTimeAsync(RETRY_MS);
    }
  }

  it('waits with a reason when the phone hangs while it stays visible', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);

    await hang(launches, null);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(queue.state()).toMatchObject({
      status: 'waiting-for-phone',
      detail: PHONE_NOT_RESPONDING,
    });
    expect(queue.isCopying()).toBe(true);
    expect(launches).toHaveLength(MAX_NO_PROGRESS_PASSES);
  });

  it('does not relaunch a hung phone until it disappears and returns', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);
    await hang(launches, 4);

    queue.handleSnapshot({ state: USB });
    expect(launches).toHaveLength(MAX_NO_PROGRESS_PASSES);

    queue.handleSnapshot({ state: NONE });
    expect(queue.state()).toMatchObject({
      status: 'waiting-for-phone',
      detail: null,
    });
    queue.handleSnapshot({ state: USB });

    expect(launches).toHaveLength(MAX_NO_PROGRESS_PASSES + 1);
    expect(queue.state().status).toBe('running');
  });

  it('waits when some listed files were never tried', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);
    last(launches).handlers.onEvent({ event: 'listed', total: 10 });
    for (const path of ['a.jpg', 'b.jpg', 'c.jpg']) {
      last(launches).handlers.onEvent({ event: 'failed', path, reason: 'io' });
    }

    await hang(launches, 4);

    expect(queue.state().status).toBe('waiting-for-phone');
  });

  it('does not count a missing root as a tried file', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);
    const { handlers } = last(launches);
    handlers.onEvent({ event: 'listed', total: 2 });
    handlers.onEvent({ event: 'failed', path: 'DCIM', reason: 'not found' });
    handlers.onEvent({ event: 'failed', path: 'a.jpg', reason: 'io' });

    await hang(launches, 4);

    expect(queue.state().status).toBe('waiting-for-phone');
  });

  it('ends with errors once every listed file was tried and failed', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);
    last(launches).handlers.onEvent({ event: 'listed', total: 1 });
    last(launches).handlers.onEvent({
      event: 'failed',
      path: 'a.jpg',
      reason: 'io',
    });

    await hang(launches, 4);

    expect(queue.state().status).toBe('finished-with-errors');
  });

  it('forgets the hang when a new job starts', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);
    await hang(launches, 4);
    queue.cancel();

    begin(queue);
    await exit(launches, 2);
    expect(queue.state().status).toBe('waiting-for-phone');
    queue.handleSnapshot({ state: USB });

    expect(queue.state().status).toBe('running');
  });

  it('waits for the phone instead of reporting busy when it is not visible', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn, ['ptpcamerad']);
    queue.start({ destination: '/dest', roots: ['DCIM'] });

    await exit(launches, 7);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(queue.state()).toMatchObject({
      status: 'waiting-for-phone',
      detail: null,
    });
    expect(launches).toHaveLength(1);
    queue.handleSnapshot({ state: USB });
    expect(launches).toHaveLength(2);
  });

  it('reports a helper that cannot start and does not retry', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);

    await exit(launches, null, 'cannot start the helper: ENOENT');
    await vi.advanceTimersByTimeAsync(60_000);
    queue.handleSnapshot({ state: NONE });
    queue.handleSnapshot({ state: USB });

    expect(queue.state()).toMatchObject({
      status: 'finished-with-errors',
      detail: 'cannot start the helper: ENOENT',
    });
    expect(launches).toHaveLength(1);
  });

  it('does not count exit 2 toward the no-progress limit', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);

    for (let pass = 0; pass < MAX_NO_PROGRESS_PASSES + 2; pass += 1) {
      await exit(launches, 2);
      await vi.advanceTimersByTimeAsync(RETRY_MS);
    }

    expect(queue.state().status).toBe('running');
    expect(launches).toHaveLength(MAX_NO_PROGRESS_PASSES + 3);
  });
});

describe('CopyQueue events', () => {
  it('shows no row for a failed event with an empty path', () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);

    const incomplete: HelperEvent = {
      event: 'failed',
      path: '',
      reason: 'listing incomplete: x',
    };
    last(launches).handlers.onEvent(incomplete);
    last(launches).handlers.onEvent({
      event: 'failed',
      path: 'bad.jpg',
      reason: 'io',
    });

    expect(queue.state().failed).toEqual(['bad.jpg']);
    expect(queue.state().detail).toBe('listing incomplete: x');
  });

  it('forgets a failure once the file is copied later', () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);

    const handlers = last(launches).handlers;
    handlers.onEvent({ event: 'failed', path: 'a.jpg', reason: 'io' });
    handlers.onEvent({ event: 'copied', path: 'a.jpg', size: 1 });

    expect(queue.state().failed).toEqual([]);
  });
});

describe('CopyQueue cancel', () => {
  it('kills the helper with SIGTERM and does not relaunch', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);

    queue.cancel();
    last(launches).handlers.onExit(null);
    await vi.advanceTimersByTimeAsync(60_000);
    queue.handleSnapshot({ state: NONE });
    queue.handleSnapshot({ state: USB });

    expect(last(launches).kill).toHaveBeenCalledOnce();
    expect(queue.state().status).toBe('cancelled');
    expect(launches).toHaveLength(1);
  });

  it('cancels a pending retry', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    begin(queue);
    await exit(launches, 3);

    queue.cancel();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(launches).toHaveLength(1);
    expect(queue.state().status).toBe('cancelled');
  });
});

interface PhoneFile {
  path: string;
  bad: boolean;
}

/** A phone that fails bad files and, like the helper, gives up after 3 failures in a row. */
function fakePhone(files: PhoneFile[]): {
  spawn: HelperSpawn;
  copied: Set<string>;
  launches: number[];
} {
  const copied = new Set<string>();
  const launches: number[] = [];
  const spawn: HelperSpawn = (args, handlers) => {
    const list = args[args.indexOf('--defer-list') + 1] ?? '';
    const deferred = readFileSync(list, 'utf8').split('\n');
    const rank = (file: PhoneFile): number =>
      deferred.includes(file.path) ? 1 : 0;
    const ordered = [...files].sort((a, b) => rank(a) - rank(b));
    launches.push(1);
    setTimeout(() => {
      handlers.onEvent({ event: 'listed', total: ordered.length });
      runPass(ordered, copied, handlers);
    }, 0);
    return { kill: () => undefined };
  };
  return { spawn, copied, launches };
}

function runPass(
  ordered: PhoneFile[],
  copied: Set<string>,
  handlers: HelperHandlers,
): void {
  let failures = 0;
  let failedAny = false;
  for (const file of ordered) {
    if (file.bad) {
      failures += 1;
      failedAny = true;
      handlers.onEvent({ event: 'failed', path: file.path, reason: 'io' });
      if (failures === 3) {
        handlers.onExit(4);
        return;
      }
    } else if (copied.has(file.path)) {
      handlers.onEvent({ event: 'skipped', path: file.path });
    } else {
      failures = 0;
      copied.add(file.path);
      handlers.onEvent({ event: 'copied', path: file.path, size: 1 });
    }
  }
  handlers.onExit(failedAny ? 5 : 0);
}

describe('CopyQueue restart loop', () => {
  it('reaches a good file behind three unreadable ones on a later pass', async () => {
    const files = [
      { path: 'bad1.jpg', bad: true },
      { path: 'bad2.jpg', bad: true },
      { path: 'bad3.jpg', bad: true },
      { path: 'good.jpg', bad: false },
    ];
    const phone = fakePhone(files);
    const queue = makeQueue(phone.spawn);
    begin(queue);

    await vi.advanceTimersByTimeAsync(60_000);

    expect(phone.copied.has('good.jpg')).toBe(true);
    expect(queue.state().status).toBe('finished-with-errors');
    expect(queue.state().failed.sort()).toEqual([
      'bad1.jpg',
      'bad2.jpg',
      'bad3.jpg',
    ]);
    expect(queue.state().copied).toBe(1);
  });

  it('ends as finished-with-errors when every file is bad', async () => {
    const files = ['a', 'b', 'c', 'd'].map((name) => ({
      path: `${name}.jpg`,
      bad: true,
    }));
    const phone = fakePhone(files);
    const queue = makeQueue(phone.spawn);
    begin(queue);

    await vi.advanceTimersByTimeAsync(600_000);

    expect(queue.state().status).toBe('finished-with-errors');
    expect(phone.launches).toHaveLength(MAX_NO_PROGRESS_PASSES);
    expect(queue.state().copied).toBe(0);
  });
});

describe('CopyQueue.retryNow', () => {
  it('retries at once when the busy phone was released', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn, ['ptpcamerad']);
    begin(queue);
    await exit(launches, 7);
    expect(queue.state().status).toBe('busy');

    queue.retryNow();

    expect(queue.state().status).toBe('running');
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(launches).toHaveLength(2);
  });

  it('ignores a retry request unless the job waits for a busy phone', async () => {
    const { spawn, launches } = scripted();
    const queue = makeQueue(spawn);
    queue.retryNow();
    expect(launches).toHaveLength(0);

    begin(queue);
    queue.retryNow();
    expect(launches).toHaveLength(1);
  });
});
