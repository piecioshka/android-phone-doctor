import { useCallback, useState } from 'react';

type TopLevel = Readonly<Record<number, readonly string[]>>;

/**
 * The selected roots whose first folder is on no storage. Nothing is missing
 * while no storage has been read: the phone may simply not be there yet.
 */
export function missingRoots(
  roots: readonly string[],
  topLevel: TopLevel,
): string[] {
  const storages = Object.values(topLevel);
  if (storages.length === 0) {
    return [];
  }
  const known = new Set(storages.flat());
  return roots.filter((root) => !known.has(root.split('/')[0] ?? ''));
}

export interface KnownFolders {
  report: (storage: number, folders: string[]) => void;
  missingOf: (roots: readonly string[]) => string[];
}

/** Collects the top folders the tree reports, one list per storage. */
export function useKnownFolders(): KnownFolders {
  const [topLevel, setTopLevel] = useState<TopLevel>({});
  const report = useCallback((storage: number, folders: string[]) => {
    setTopLevel((current) => ({ ...current, [storage]: folders }));
  }, []);
  const missingOf = (roots: readonly string[]): string[] =>
    missingRoots(roots, topLevel);
  return { report, missingOf };
}
