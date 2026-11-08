import { useEffect, useState } from 'react';
import type { StorageInfo } from '../../shared/files';
import type { PortSnapshot } from '../../shared/types';
import type { Translate } from '../i18n';
import { formatBytes } from './format';

function mtpReadyAt(snapshot: PortSnapshot | null): number | null {
  const state = snapshot?.state;
  return state?.kind === 'usb' && state.device.mtpAvailable
    ? (snapshot?.observedAt ?? null)
    : null;
}

/** The phone's storages, read once per USB state; null until known. */
export function useStorages(
  snapshot: PortSnapshot | null,
): StorageInfo[] | null {
  const [storages, setStorages] = useState<StorageInfo[] | null>(null);
  const readyAt = mtpReadyAt(snapshot);
  useEffect(() => {
    if (readyAt === null) {
      setStorages(null);
      return undefined;
    }
    let cancelled = false;
    void window.phoneDoctor.getStorage().then((result) => {
      if (!cancelled && result.ok) {
        setStorages(result.value);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [readyAt]);
  return storages;
}

/** Free and total space across storages, or null when the phone gave none. */
export function spaceText(
  storages: StorageInfo[] | null,
  t: Translate,
): string | null {
  const known = (storages ?? []).filter((storage) => storage.capacity > 0);
  if (known.length === 0) {
    return null;
  }
  const free = known.reduce((sum, storage) => sum + storage.free, 0);
  const total = known.reduce((sum, storage) => sum + storage.capacity, 0);
  return t('storage.space', {
    free: formatBytes(free),
    total: formatBytes(total),
  });
}
