import { useT } from '../i18n';

export function RequiresHint({
  need,
  compact = false,
}: {
  need: 'adb' | 'mtp';
  compact?: boolean;
}) {
  const t = useT();
  const full = need === 'adb' ? t('requires.adb') : t('requires.mtp');
  const label = compact ? t('requires.adbShort') : full;
  return (
    <span
      className={`requires-hint requires-${need}`}
      title={need === 'adb' ? t('requires.adbHow') : t('requires.mtpHow')}
    >
      {label}
    </span>
  );
}
