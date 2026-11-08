import type { PortSnapshot } from '../shared/types';

export interface RescueOptions {
  /** Starts a copy-only job. Rescue mode never moves anything. */
  start: (job: { destination: string; roots: string[] }) => void;
  isCopying: () => boolean;
  /** Where to copy for the phone on USB now, or null if unknown. */
  destination: () => string | null;
  roots: readonly string[];
}

/**
 * Copies photos as soon as the phone shows up with file transfer. It is off
 * at every app start and starts at most one job per switch-on.
 */
export class RescueMode {
  private enabled = false;
  private armed = false;

  constructor(private readonly options: RescueOptions) {}

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.armed = enabled;
  }

  handleSnapshot(snapshot: Pick<PortSnapshot, 'state'>): void {
    const { state } = snapshot;
    if (!this.armed || state.kind !== 'usb' || !state.device.mtpAvailable) {
      return;
    }
    const destination = this.options.destination();
    if (this.options.isCopying() || destination === null) {
      return;
    }
    this.armed = false;
    this.options.start({ destination, roots: [...this.options.roots] });
  }
}
