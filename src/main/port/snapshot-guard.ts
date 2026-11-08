import type { PortSnapshot } from '../../shared/types';

const STATE_KINDS: readonly string[] = [
  'none',
  'unknown-device',
  'controller-only',
  'usb',
];

/** Shallow structural check for snapshots read from a fixture file. */
export function isPortSnapshot(value: unknown): value is PortSnapshot {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { state, ports, observedAt } = Object.fromEntries(
    Object.entries(value),
  );
  if (typeof state !== 'object' || state === null) {
    return false;
  }
  const kind: unknown = Object.fromEntries(Object.entries(state)).kind;
  return (
    typeof kind === 'string' &&
    STATE_KINDS.includes(kind) &&
    Array.isArray(ports) &&
    typeof observedAt === 'number'
  );
}
