import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { MOVE_ENABLED } from '../shared/features';
import type { Settings } from '../shared/settings';

const DEFAULTS: Settings = { destination: null, defaultAction: 'copy' };

export interface SettingsStoreOptions {
  path: string;
  /** Overridable for tests; the real value is the feature flag. */
  moveEnabled?: boolean;
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function readJson(path: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    return typeof parsed === 'object' && parsed !== null
      ? Object.fromEntries(Object.entries(parsed))
      : {};
  } catch {
    return {};
  }
}

/** Main-side settings: the copy destination and the default action. */
export class SettingsStore {
  private readonly path: string;
  private readonly moveEnabled: boolean;
  private stored: Settings;

  constructor(options: SettingsStoreOptions) {
    this.path = options.path;
    this.moveEnabled = options.moveEnabled ?? MOVE_ENABLED;
    this.stored = this.parse(readJson(this.path));
  }

  /** A destination that vanished falls back to the default. */
  get(): Settings {
    const { destination } = this.stored;
    return {
      ...this.stored,
      destination:
        destination !== null && isDirectory(destination) ? destination : null,
    };
  }

  update(patch: Partial<Settings>): Settings {
    this.stored = this.parse({ ...this.stored, ...patch });
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify(this.stored));
    return this.get();
  }

  private parse(raw: Record<string, unknown>): Settings {
    const { destination, defaultAction } = raw;
    return {
      destination:
        typeof destination === 'string' && destination !== ''
          ? destination
          : DEFAULTS.destination,
      defaultAction:
        defaultAction === 'move' && this.moveEnabled ? 'move' : 'copy',
    };
  }
}
