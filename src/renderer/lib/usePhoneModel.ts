import { useEffect, useState } from 'react';
import type { PortSnapshot } from '../../shared/types';

/** The model the phone on the port gave over MTP, now or earlier; null if never. */
export function usePhoneModel(snapshot: PortSnapshot | null): string | null {
  const [model, setModel] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void window.phoneDoctor.getPhoneModel().then((value) => {
      if (!cancelled) {
        setModel(value);
      }
    });
    const unsubscribe = window.phoneDoctor.onPhoneModel(setModel);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [snapshot?.observedAt]);
  return model;
}
