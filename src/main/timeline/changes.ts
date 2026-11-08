import type { TimelineEvent } from '../../shared/sessions';
import type { PortSnapshot } from '../../shared/types';

function portOf(snapshot: PortSnapshot | null): string | null {
  if (snapshot === null || snapshot.state.kind === 'none') {
    return null;
  }
  return snapshot.state.port;
}

function modeOf(snapshot: PortSnapshot | null): string | null {
  return snapshot?.state.kind === 'usb' ? snapshot.state.device.modeKey : null;
}

function isPlugged(snapshot: PortSnapshot | null): boolean {
  return snapshot !== null && snapshot.state.kind !== 'none';
}

function isUsb(snapshot: PortSnapshot | null): boolean {
  return snapshot?.state.kind === 'usb';
}

type Kind = TimelineEvent['kind'];
interface Rule {
  kind: Kind;
  applies: (previous: PortSnapshot | null, next: PortSnapshot) => boolean;
  detail: (next: PortSnapshot) => string | null;
}

const NO_DETAIL = (): null => null;

/** In the order the changes happen when several occur at once. */
const RULES: readonly Rule[] = [
  {
    kind: 'plug-in',
    applies: (p, n) => !isPlugged(p) && isPlugged(n),
    detail: NO_DETAIL,
  },
  {
    kind: 'usb-up',
    applies: (p, n) => !isUsb(p) && isUsb(n),
    detail: modeOf,
  },
  {
    kind: 'usb-down',
    applies: (p, n) => isUsb(p) && !isUsb(n),
    detail: NO_DETAIL,
  },
  {
    kind: 'plug-out',
    applies: (p, n) => isPlugged(p) && !isPlugged(n),
    detail: NO_DETAIL,
  },
  {
    kind: 'mode-change',
    applies: (p, n) => isUsb(p) && isUsb(n) && modeOf(p) !== modeOf(n),
    detail: modeOf,
  },
];

/**
 * The first snapshot of a run: what is there was not plugged in just now, so
 * no plug-in or usb-up is claimed and no USB session starts.
 */
export function baselineEvents(
  first: PortSnapshot,
  at: number,
): TimelineEvent[] {
  if (!isPlugged(first)) {
    return [];
  }
  return [
    {
      at,
      kind: 'observation-start',
      port: portOf(first),
      detail: modeOf(first),
      source: 'monitor',
    },
  ];
}

/** Turns the difference between two snapshots into timeline events. */
export function eventsForChange(
  previous: PortSnapshot | null,
  next: PortSnapshot,
  at: number,
): TimelineEvent[] {
  const port = portOf(next) ?? portOf(previous);
  return RULES.filter((rule) => rule.applies(previous, next)).map((rule) => ({
    at,
    kind: rule.kind,
    port,
    detail: rule.detail(next),
    source: 'monitor',
  }));
}
