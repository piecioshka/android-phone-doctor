import { EventEmitter } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_ROOTS,
  PHONE_NOT_RESPONDING,
  type CopyJobState,
  type JobStatus,
} from '../../shared/files';
import type { PhoneState, PortSnapshot } from '../../shared/types';
import type { HelperEvent, HelperProcess, HelperSpawn } from './helper';

export type { CopyJobState, JobStatus };

export interface CopyOptions {
  destination: string;
  roots: string[];
}

export interface CopyQueueOptions {
  spawn: HelperSpawn;
  /** Folder for the defer list, a file the helper reads before each pass. */
  appDataPath: string;
  findBusy: () => Promise<string[]>;
  retryMs?: number;
}

/** Consecutive passes without a copied file after which the job stops trying. */
export const MAX_NO_PROGRESS_PASSES = 3;
export { DEFAULT_ROOTS };
const DEFAULT_RETRY_MS = 2000;
const DEFER_LIST_NAME = 'defer-list.txt';

const ACTIVE: readonly JobStatus[] = [
  'waiting-for-phone',
  'needs-unlock',
  'busy',
  'running',
];

/** A charging-only phone is on USB but gives the helper nothing to open. */
function isMtpReady(state: PhoneState): boolean {
  return state.kind === 'usb' && state.device.mtpAvailable;
}

export function defaultDestination(home: string, deviceId: string): string {
  return join(home, 'Pictures', 'Android Phone Doctor', deviceId);
}

/**
 * Copies photos in repeated helper passes. The helper is one-shot, so every
 * lost phone, locked screen or busy port ends a pass and a new one is started
 * when the cause is gone. Only one helper process runs at a time.
 */
export class CopyQueue extends EventEmitter {
  private readonly spawn: HelperSpawn;
  private readonly appDataPath: string;
  private readonly findBusy: () => Promise<string[]>;
  private readonly retryMs: number;
  private job: CopyOptions = { destination: '', roots: [] };
  private status: JobStatus = 'cancelled';
  private total = 0;
  private current: string | null = null;
  private detail: string | null = null;
  private lastReason: string | null = null;
  private readonly copiedPaths = new Set<string>();
  private readonly skippedPaths = new Set<string>();
  private readonly failedPaths = new Set<string>();
  private child: HelperProcess | null = null;
  private timer: NodeJS.Timeout | null = null;
  private phoneVisible = false;
  private noProgressPasses = 0;
  /** The phone stopped answering; only its disappearance allows a new pass. */
  private stalled = false;
  private passCopied = 0;
  private pass = 0;
  private idle = true;

  constructor(options: CopyQueueOptions) {
    super();
    this.spawn = options.spawn;
    this.appDataPath = options.appDataPath;
    this.findBusy = options.findBusy;
    this.retryMs = options.retryMs ?? DEFAULT_RETRY_MS;
  }

  /** True while a job holds the phone, so browsing must be refused. */
  isCopying(): boolean {
    return !this.idle && ACTIVE.includes(this.status);
  }

  state(): CopyJobState {
    return {
      status: this.status,
      total: this.total,
      copied: this.copiedPaths.size,
      skipped: this.skippedPaths.size,
      failed: [...this.failedPaths],
      current: this.current,
      destination: this.job.destination,
      detail: this.detail,
    };
  }

  start(options: CopyOptions): void {
    if (this.isCopying()) {
      return;
    }
    this.job = options;
    this.idle = false;
    this.total = 0;
    this.current = null;
    this.detail = null;
    this.noProgressPasses = 0;
    this.stalled = false;
    this.copiedPaths.clear();
    this.skippedPaths.clear();
    this.failedPaths.clear();
    this.launch();
  }

  cancel(): void {
    if (!this.isCopying()) {
      return;
    }
    this.pass += 1;
    this.clearTimer();
    this.child?.kill();
    this.child = null;
    this.setStatus('cancelled');
  }

  /** Tries again at once while the job waits for a busy phone. */
  retryNow(): void {
    if (this.idle || this.status !== 'busy' || this.child !== null) {
      return;
    }
    this.clearTimer();
    this.launch();
  }

  /** Feed every port snapshot here: the phone coming back resumes the job. */
  handleSnapshot(snapshot: Pick<PortSnapshot, 'state'>): void {
    this.phoneVisible = isMtpReady(snapshot.state);
    if (!this.phoneVisible) {
      this.forgetStall();
    } else if (this.isWaitingToResume()) {
      this.launch();
    }
  }

  private isWaitingToResume(): boolean {
    return (
      this.isCopying() && this.status === 'waiting-for-phone' && !this.stalled
    );
  }

  /** A phone that went away has restarted or been unplugged: try it afresh. */
  private forgetStall(): void {
    this.noProgressPasses = 0;
    if (this.stalled) {
      this.stalled = false;
      this.detail = null;
      this.emit('change', this.state());
    }
  }

  private launch(): void {
    this.clearTimer();
    this.pass += 1;
    const pass = this.pass;
    this.passCopied = 0;
    this.setStatus('running');
    const { destination, roots } = this.job;
    const defer = this.writeDeferList()
      ? ['--defer-list', this.deferListPath()]
      : [];
    this.child = this.spawn(['copy', ...defer, destination, ...roots], {
      onEvent: (event) => this.onEvent(pass, event),
      onExit: (code, failure) => this.onExit(pass, code, failure),
    });
  }

  private deferListPath(): string {
    return join(this.appDataPath, DEFER_LIST_NAME);
  }

  /** Files that failed before go last, so they cannot starve the rest. */
  private writeDeferList(): boolean {
    try {
      mkdirSync(this.appDataPath, { recursive: true });
      const lines = [...this.failedPaths].map((path) => `${path}\n`);
      writeFileSync(this.deferListPath(), lines.join(''));
      return true;
    } catch {
      return false;
    }
  }

  private onEvent(pass: number, event: HelperEvent): void {
    if (pass !== this.pass) {
      return;
    }
    this.applyEvent(event);
    this.emit('change', this.state());
  }

  private applyEvent(event: HelperEvent): void {
    if (event.event === 'listed') {
      this.total = event.total;
    } else if (event.event === 'copied') {
      this.markCopied(event.path);
    } else if (event.event === 'skipped') {
      this.markSkipped(event.path);
    } else if (event.event === 'failed') {
      this.markFailed(event);
    }
  }

  private markCopied(path: string): void {
    this.copiedPaths.add(path);
    this.failedPaths.delete(path);
    this.current = path;
    this.passCopied += 1;
  }

  private markSkipped(path: string): void {
    if (!this.copiedPaths.has(path)) {
      this.skippedPaths.add(path);
    }
  }

  private markFailed(event: { path: string; reason: string }): void {
    this.lastReason = event.reason;
    if (event.path === '') {
      this.detail = event.reason;
    } else {
      this.failedPaths.add(event.path);
    }
  }

  private onExit(pass: number, code: number | null, failure?: string): void {
    if (pass !== this.pass) {
      return;
    }
    this.child = null;
    if (this.passCopied > 0) {
      this.noProgressPasses = 0;
    }
    if (failure === undefined) {
      void this.afterExit(code);
    } else {
      this.detail = failure;
      this.finish('finished-with-errors');
    }
  }

  private async afterExit(code: number | null): Promise<void> {
    const pass = this.pass;
    if (code === 7 && this.phoneVisible) {
      const holders = await this.findBusy();
      if (pass !== this.pass) {
        return;
      }
      this.detail = holders.length > 0 ? holders.join(', ') : null;
    }
    this.applyExit(code);
  }

  private applyExit(code: number | null): void {
    if (code === 0) {
      this.finish('finished');
    } else if (code === 3) {
      this.retryLater('needs-unlock');
    } else if (code === 7) {
      this.afterBusy();
    } else if (code === 2) {
      this.afterNoDevice();
    } else if (code === 4 || code === 5 || code === null) {
      this.afterIncompletePass(code);
    } else if (code === 6) {
      this.detail = this.lastReason;
      this.finish('destination-error');
    } else {
      this.detail = `helper exited with code ${String(code)}`;
      this.finish('finished-with-errors');
    }
  }

  /** Exit 7 says nothing about who holds the phone if it is not even offering MTP. */
  private afterBusy(): void {
    if (this.phoneVisible) {
      this.retryLater('busy');
    } else {
      this.detail = null;
      this.setStatus('waiting-for-phone');
    }
  }

  /** Exit 2: no phone to open. Not a failed attempt, so it is never counted. */
  private afterNoDevice(): void {
    if (this.phoneVisible) {
      this.retryLater('waiting-for-phone');
    } else {
      this.setStatus('waiting-for-phone');
    }
  }

  /** Exit 4, 5 and death by signal (a crash while the phone dropped): the pass ended early, with the phone gone or some files failed. */
  private afterIncompletePass(code: number | null): void {
    if (!this.phoneVisible) {
      this.setStatus('waiting-for-phone');
      return;
    }
    if (this.passCopied === 0) {
      this.noProgressPasses += 1;
    }
    if (this.noProgressPasses < MAX_NO_PROGRESS_PASSES) {
      this.retryLater('running');
    } else if (code === 5 || this.everyFileTried()) {
      this.finish('finished-with-errors');
    } else {
      this.stalled = true;
      this.detail = PHONE_NOT_RESPONDING;
      this.setStatus('waiting-for-phone');
    }
  }

  /** True when the failures are about the files, with nothing left to try. */
  private everyFileTried(): boolean {
    const failed = [...this.failedPaths].filter(
      (path) => !this.job.roots.includes(path),
    );
    const tried = new Set([
      ...this.copiedPaths,
      ...this.skippedPaths,
      ...failed,
    ]);
    return failed.length > 0 && this.total > 0 && tried.size >= this.total;
  }

  private retryLater(status: JobStatus): void {
    this.setStatus(status);
    this.clearTimer();
    this.timer = setTimeout(() => this.launch(), this.retryMs);
  }

  private finish(status: JobStatus): void {
    this.clearTimer();
    this.idle = true;
    this.setStatus(status);
  }

  private setStatus(status: JobStatus): void {
    this.status = status;
    this.emit('change', this.state());
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
