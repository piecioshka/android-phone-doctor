import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import { isTimelineEvent, type TimelineEvent } from '../../shared/sessions';

const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export interface TimelineStoreOptions {
  path: string;
  now?: () => number;
}

function parseLine(line: string): TimelineEvent[] {
  try {
    const parsed: unknown = JSON.parse(line);
    return isTimelineEvent(parsed) ? [parsed] : [];
  } catch {
    return [];
  }
}

/** JSON-lines timeline of the last 30 days. */
export class TimelineStore {
  private readonly path: string;
  private readonly now: () => number;

  constructor(options: TimelineStoreOptions) {
    this.path = options.path;
    this.now = options.now ?? Date.now;
    mkdirSync(dirname(this.path), { recursive: true });
    this.trim();
  }

  append(event: TimelineEvent): void {
    appendFileSync(this.path, `${JSON.stringify(event)}\n`);
  }

  /** Events with `at` at or after `sinceMs` (epoch milliseconds). */
  recent(sinceMs: number): TimelineEvent[] {
    return this.readAll().filter((event) => event.at >= sinceMs);
  }

  clear(): void {
    writeFileSync(this.path, '');
  }

  private readAll(): TimelineEvent[] {
    try {
      return readFileSync(this.path, 'utf8').split('\n').flatMap(parseLine);
    } catch {
      return [];
    }
  }

  /** Drops old and corrupt lines; leaves a file that ends with a newline. */
  private trim(): void {
    const cutoff = this.now() - RETENTION_MS;
    const kept = this.readAll().filter((event) => event.at >= cutoff);
    writeFileSync(
      this.path,
      kept.map((item) => `${JSON.stringify(item)}\n`).join(''),
    );
  }
}
