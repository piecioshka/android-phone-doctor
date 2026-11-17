import { isActiveStatus, type CopyJobState } from '../../shared/files';
import { useT } from '../i18n';
import { formatBytes } from '../lib/format';
import { useDiskUsage } from '../lib/useDiskUsage';

/** Below this much free space a copy is likely to stop half way. */
const LOW_SPACE_BYTES = 2_000_000_000;

interface DiskUsageNoteProps {
  /** While it runs the numbers are read every two seconds. */
  job: CopyJobState | null;
  destination: string | null;
}

/** How much the copied files take on this Mac and how much disk space is left. */
export function DiskUsageNote({ job, destination }: DiskUsageNoteProps) {
  const t = useT();
  const status = job?.status ?? null;
  const usage = useDiskUsage(
    status !== null && isActiveStatus(status),
    `${String(status)}|${String(destination)}`,
  );
  if (usage === null || usage.freeBytes === null) {
    return null;
  }
  const low = usage.freeBytes < LOW_SPACE_BYTES;
  return (
    <p className="disk-usage">
      {usage.copiedBytes === null ? null : (
        <span className="disk-copied">
          {t('disk.copied', { size: formatBytes(usage.copiedBytes) })}
        </span>
      )}
      <span className={low ? 'disk-free disk-low' : 'disk-free'}>
        {t('disk.free', { size: formatBytes(usage.freeBytes) })}
      </span>
      {low ? <span className="disk-low">{t('disk.low')}</span> : null}
    </p>
  );
}
