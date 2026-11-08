/** Splits a phone path into clean segments, or null if it is unsafe. */
function segmentsOf(path: string): string[] | null {
  if (path.includes('\0')) {
    return null;
  }
  const segments = path.split('/').filter((part) => part !== '');
  if (segments.length === 0 || segments.includes('..')) {
    return null;
  }
  return segments;
}

function covers(parent: string, child: string): boolean {
  return child === parent || child.startsWith(`${parent}/`);
}

/** Keeps only the outermost folders, so no file is copied twice. */
export function normalizeRoots(roots: readonly string[]): string[] {
  const unique = [...new Set(roots)];
  return unique.filter(
    (root) => !unique.some((other) => other !== root && covers(other, root)),
  );
}

/** Validates roots that came over IPC; null means reject the request. */
export function sanitizeRoots(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0) {
    return null;
  }
  const cleaned: string[] = [];
  for (const item of value) {
    const segments = typeof item === 'string' ? segmentsOf(item) : null;
    if (segments === null) {
      return null;
    }
    cleaned.push(segments.join('/'));
  }
  return normalizeRoots(cleaned);
}
