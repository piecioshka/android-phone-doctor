import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type {
  BrowseFailure,
  BrowseResult,
  FileEntry,
  StorageInfo,
} from '../../shared/files';
import { isImageName } from '../../shared/images';
import type { HelperEvent, HelperProcess, HelperSpawn } from './helper';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

export interface BrowserOptions {
  spawn: HelperSpawn;
  /** True while a copy job holds the phone. */
  isCopying: () => boolean;
  findBusy: () => Promise<string[]>;
  thumbDir: string;
}

interface Run {
  events: HelperEvent[];
  code: number | null;
  failure: string | undefined;
}

function fail<T>(
  reason: BrowseFailure,
  detail: string | null = null,
): BrowseResult<T> {
  return { ok: false, reason, detail };
}

function storagesOf(events: HelperEvent[]): StorageInfo[] {
  const storages: StorageInfo[] = [];
  for (const event of events) {
    if (event.event === 'storage') {
      const { id, description, capacity, free } = event;
      storages.push({ id, description, capacity, free });
    }
  }
  return storages;
}

/** Folders first, then by name. */
function entriesOf(events: HelperEvent[]): FileEntry[] {
  const entries: FileEntry[] = [];
  for (const event of events) {
    if (event.event === 'entry') {
      const { id, name, folder, size, mtime } = event;
      entries.push({ id, name, folder, size, mtime });
    }
  }
  return entries.sort(
    (a, b) =>
      Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name),
  );
}

function mimeOf(data: Buffer): string {
  return data.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)
    ? 'image/png'
    : 'image/jpeg';
}

/**
 * Read-only browsing through one-shot helper runs. Runs are serialized (the
 * phone allows one MTP session) and refused while a copy job is active.
 */
export class Browser {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly names = new Map<number, string>();
  private readonly running = new Set<HelperProcess>();
  private disposed = false;

  constructor(private readonly options: BrowserOptions) {}

  listStorages(): Promise<BrowseResult<StorageInfo[]>> {
    return this.run(['info'], storagesOf);
  }

  listChildren(
    storage: number,
    parent: number,
  ): Promise<BrowseResult<FileEntry[]>> {
    return this.run(['children', String(storage), String(parent)], (events) => {
      const entries = entriesOf(events);
      for (const entry of entries) {
        this.names.set(entry.id, entry.name);
      }
      return entries;
    });
  }

  /** A data URL for the phone's own thumbnail; only for known image names. */
  async thumb(id: number): Promise<BrowseResult<string>> {
    const name = this.names.get(id);
    if (name === undefined || !isImageName(name)) {
      return fail('error', 'not an image');
    }
    mkdirSync(this.options.thumbDir, { recursive: true });
    const out = join(this.options.thumbDir, `${id}-${Date.now()}.thumb`);
    const result = await this.run(['thumb', String(id), out], (events) =>
      events.some((event) => event.event === 'thumb'),
    );
    try {
      if (!result.ok) {
        return result;
      }
      if (!result.value) {
        return fail('error', 'no thumbnail');
      }
      const data = readFileSync(out);
      return {
        ok: true,
        value: `data:${mimeOf(data)};base64,${data.toString('base64')}`,
      };
    } catch {
      return fail('error', 'no thumbnail');
    } finally {
      rmSync(out, { force: true });
    }
  }

  private run<T>(
    args: string[],
    build: (events: HelperEvent[]) => T,
  ): Promise<BrowseResult<T>> {
    const next = this.queue.then(() => this.execute(args, build));
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async execute<T>(
    args: string[],
    build: (events: HelperEvent[]) => T,
  ): Promise<BrowseResult<T>> {
    if (this.disposed) {
      return fail('error', 'the app is quitting');
    }
    if (this.options.isCopying()) {
      return fail('copying');
    }
    const run = await this.spawnOnce(args);
    if (run.failure !== undefined) {
      return fail('error', run.failure);
    }
    if (run.code === 0) {
      return { ok: true, value: build(run.events) };
    }
    return this.failureFor(run.code);
  }

  private async failureFor(code: number | null): Promise<BrowseResult<never>> {
    if (code === 3) {
      return fail('needs-unlock');
    }
    if (code === 2) {
      return fail('no-device');
    }
    if (code === 7) {
      const holders = await this.options.findBusy();
      return fail('busy', holders.length > 0 ? holders.join(', ') : null);
    }
    return fail('error', `helper exited with code ${String(code)}`);
  }

  /** Stops any browsing helper that is still running (used on quit). */
  dispose(): void {
    this.disposed = true;
    for (const child of this.running) {
      child.kill();
    }
    this.running.clear();
  }

  private spawnOnce(args: string[]): Promise<Run> {
    return new Promise((resolve) => {
      const events: HelperEvent[] = [];
      let exited = false;
      let child: HelperProcess | null = null;
      child = this.options.spawn(args, {
        onEvent: (event) => events.push(event),
        onExit: (code, failure) => {
          exited = true;
          if (child !== null) {
            this.running.delete(child);
          }
          resolve({ events, code, failure });
        },
      });
      if (!exited) {
        this.running.add(child);
      }
    });
  }
}
