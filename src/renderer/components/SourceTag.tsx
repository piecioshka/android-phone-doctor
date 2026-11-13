import { useT, type TranslationKey } from '../i18n';

export type Source = 'ioreg' | 'log' | 'usb' | 'mtp' | 'adb';

export function SourceTag({ source }: { source: Source }) {
  const t = useT();
  const key: TranslationKey = `source.${source}`;
  return <span className={`source-tag source-${source}`}>{t(key)}</span>;
}
