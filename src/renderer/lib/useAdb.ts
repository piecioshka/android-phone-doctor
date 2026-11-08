import { useEffect, useState } from 'react';
import type { AdbState } from '../../shared/adb';

/** Live ADB state: the current value, then every change the main side sends. */
export function useAdb(): AdbState | null {
  const [state, setState] = useState<AdbState | null>(null);
  useEffect(() => {
    void window.phoneDoctor.getAdbState().then(setState);
    return window.phoneDoctor.onAdb(setState);
  }, []);
  return state;
}
