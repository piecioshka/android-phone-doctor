import type { TransferMode } from './files';

/** What main stores. Language and theme live in the renderer. */
export interface Settings {
  /** The folder the user picked, or null for the per-phone default. */
  destination: string | null;
  defaultAction: TransferMode;
}
