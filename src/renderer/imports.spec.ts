import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return sourceFiles(path);
    }
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

describe('renderer isolation', () => {
  it('never imports from src/main', () => {
    const offenders = sourceFiles(__dirname).filter((file) =>
      /from\s+['"][^'"]*\/main\//.test(readFileSync(file, 'utf8')),
    );
    expect(offenders.map((file) => file.replace(__dirname, ''))).toEqual([]);
  });
});
