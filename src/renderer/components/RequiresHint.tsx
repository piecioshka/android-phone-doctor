import { useT } from '../i18n';

export function RequiresHint({ need }: { need: 'adb' | 'mtp' }) {
  const t = useT();
  return (
    <span
      className="requires-hint"
      title={need === 'adb' ? t('requires.adbHow') : t('requires.mtpHow')}
    >
      {need === 'adb' ? t('requires.adb') : t('requires.mtp')}
    </span>
  );
}
