import { useT } from '../i18n';
import { formatDateTime } from '../lib/format';

/** Marks a value as an earlier reading. Renders nothing for live values. */
export function LastKnownNote({ at }: { at: number | null }) {
  const t = useT();
  return at === null ? null : (
    <span className="last-known muted">
      {t('adb.lastKnown', { date: formatDateTime(at) })}
    </span>
  );
}
