import { useEffect, useState } from 'react';
import type { FilesContext } from '../../shared/files';
import type { PortSnapshot } from '../../shared/types';

/** Destination and copy options; refetched on every new snapshot and on reload. */
export function useFilesContext(
  snapshot: PortSnapshot | null = null,
): [FilesContext | null, () => void] {
  const [info, setInfo] = useState<FilesContext | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    void window.phoneDoctor.getFilesContext().then(setInfo);
  }, [snapshot?.observedAt, version]);
  return [info, () => setVersion((value) => value + 1)];
}
