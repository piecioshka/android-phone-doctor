import { EventEmitter } from 'node:events';
import type { PortSnapshot } from '../../shared/types';
import { readRegistry } from './ioreg';
import { parseSnapshot, type RawRegistry } from './parse';

const DEFAULT_INTERVAL_MS = 500;

export interface PortMonitorOptions {
  read?: () => Promise<RawRegistry>;
  now?: () => number;
}

function fingerprint(snapshot: PortSnapshot): string {
  return JSON.stringify({ state: snapshot.state, ports: snapshot.ports });
}

/** Polls the I/O registry and emits `change` only when the observed state differs. */
export class PortMonitor extends EventEmitter {
  private readonly read: () => Promise<RawRegistry>;
  private readonly now: () => number;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private last: string | null = null;

  constructor(options: PortMonitorOptions = {}) {
    super();
    this.read = options.read ?? readRegistry;
    this.now = options.now ?? Date.now;
  }

  start(intervalMs = DEFAULT_INTERVAL_MS): void {
    if (this.running) {
      return;
    }
    this.running = true;
    void this.tick(intervalMs);
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private async tick(intervalMs: number): Promise<void> {
    await this.poll();
    if (this.running) {
      this.timer = setTimeout(() => void this.tick(intervalMs), intervalMs);
    }
  }

  private async poll(): Promise<void> {
    try {
      const snapshot = parseSnapshot(await this.read(), this.now());
      const current = fingerprint(snapshot);
      if (this.running && current !== this.last) {
        this.last = current;
        this.emit('change', snapshot);
      }
    } catch {
      // A failed read keeps the previous state and polling continues.
    }
  }
}
