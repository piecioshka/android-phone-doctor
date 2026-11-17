import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { PhoneState } from '../shared/types';
import { deviceBase, deviceId } from './mtp/device-id';

/** The key a phone is remembered under, or null when the port tells too little. */
export function modelKey(state: PhoneState): string | null {
  if (state.kind === 'usb') {
    return deviceId(state.device);
  }
  if (state.kind === 'controller-only') {
    return deviceBase(state.vendorId, state.productId);
  }
  return null;
}

function readModels(path: string): Map<string, string> {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    const entries =
      typeof parsed === 'object' && parsed !== null
        ? Object.entries(parsed)
        : [];
    return new Map(
      entries.filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    );
  } catch {
    return new Map();
  }
}

/**
 * Model names the phones gave over MTP, kept on disk so that a phone is still
 * named when it comes back locked, switched off or without file transfer.
 */
export class PhoneModels {
  private readonly models: Map<string, string>;

  constructor(private readonly path: string) {
    this.models = readModels(path);
  }

  /** A port that sees no USB device knows only the maker and product ids. */
  get(state: PhoneState): string | null {
    const key = modelKey(state);
    if (key === null) {
      return null;
    }
    const exact = this.models.get(key);
    if (exact !== undefined) {
      return exact;
    }
    const alike = [...this.models].find(([known]) =>
      known.startsWith(`${key}-`),
    );
    return alike === undefined ? null : alike[1];
  }

  /** True when the model is new for this phone. */
  learn(state: PhoneState, model: string): boolean {
    const key = state.kind === 'usb' ? modelKey(state) : null;
    const name = model.trim();
    if (key === null || name === '' || this.models.get(key) === name) {
      return false;
    }
    this.models.set(key, name);
    this.save();
    return true;
  }

  private save(): void {
    try {
      mkdirSync(dirname(this.path), { recursive: true });
      writeFileSync(this.path, JSON.stringify(Object.fromEntries(this.models)));
    } catch {
      // The name is a convenience: without the file it is only forgotten at quit.
    }
  }
}
