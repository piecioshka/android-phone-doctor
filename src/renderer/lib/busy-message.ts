import type { Translate } from '../i18n';

const SYSTEM_SERVICE = 'ptpcamerad';

/** True when the macOS camera service is among the holders, so it can be released. */
export function holdsSystemService(detail: string | null): boolean {
  return detail !== null && detail.split(', ').includes(SYSTEM_SERVICE);
}

/** A running program is only a suspect: `pgrep` cannot tell who holds the phone. */
export function busyMessage(detail: string | null, t: Translate): string {
  if (detail === null) {
    return t('error.busyUnknown');
  }
  const names = detail.split(', ');
  const others = names.filter((name) => name !== SYSTEM_SERVICE);
  const parts: string[] = [];
  if (others.length > 0) {
    parts.push(t('error.busy', { names: others.join(', ') }));
  }
  if (others.length < names.length) {
    parts.push(t('error.busySystemService'));
  }
  return parts.join(' ');
}
