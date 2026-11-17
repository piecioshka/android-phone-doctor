import type { Translate, TranslationKey } from '../i18n';

/** Names Android phones report for their storages, lowercased. */
const KNOWN_NAMES: Record<string, TranslationKey> = {
  'internal storage': 'storage.internal',
  'internal shared storage': 'storage.internal',
  phone: 'storage.internal',
  'sd card': 'storage.sdCard',
  card: 'storage.sdCard',
};

/** The storage name in the app's language; unknown names stay as the phone gave them. */
export function storageLabel(description: string, t: Translate): string {
  const name = description.trim().toLowerCase();
  const key = Object.hasOwn(KNOWN_NAMES, name) ? KNOWN_NAMES[name] : undefined;
  return key === undefined ? description : t(key);
}
