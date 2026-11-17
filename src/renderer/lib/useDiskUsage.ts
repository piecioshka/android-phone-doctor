import { useEffect, useState } from 'react';
import type { DiskUsage } from '../../shared/files';

const REFRESH_MS = 2000;

/**
 * Space used by the copied files and space left on the disk. Read again
 * whenever `refreshKey` changes, and every two seconds while a copy runs.
 */
export function useDiskUsage(
  active: boolean,
  refreshKey: string,
): DiskUsage | null {
  const [usage, setUsage] = useState<DiskUsage | null>(null);
  useEffect(() => {
    let cancelled = false;
    const read = (): void => {
      void window.phoneDoctor.getDiskUsage().then((value) => {
        if (!cancelled) {
          setUsage(value);
        }
      });
    };
    read();
    const timer = active ? setInterval(read, REFRESH_MS) : null;
    return () => {
      cancelled = true;
      if (timer !== null) {
        clearInterval(timer);
      }
    };
  }, [active, refreshKey]);
  return usage;
}
