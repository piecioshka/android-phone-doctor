import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  copiedBytes,
  freeBytes,
  readDiskUsage,
  STORAGE_MARKER,
} from './disk-usage';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'phone-doctor-usage-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('disk usage', () => {
  it('adds up the files below the storage folders only', async () => {
    mkdirSync(join(root, '00010001', 'DCIM', 'Camera'), { recursive: true });
    mkdirSync(join(root, 'SD card'), { recursive: true });
    writeFileSync(join(root, 'SD card', STORAGE_MARKER), '');
    mkdirSync(join(root, 'Other'), { recursive: true });
    writeFileSync(join(root, '00010001', 'DCIM', 'Camera', 'a.jpg'), '12345');
    writeFileSync(join(root, '00010001', 'DCIM', 'b.jpg'), '123');
    writeFileSync(join(root, 'SD card', 'c.jpg'), '12');
    writeFileSync(join(root, 'Other', 'd.jpg'), '1234567');
    writeFileSync(join(root, 'report.pdf'), '123456789');
    expect(await copiedBytes(root)).toBe(10);
  });

  it('counts a destination that does not exist yet as empty', async () => {
    expect(await copiedBytes(join(root, 'missing'))).toBe(0);
  });

  it('reads the free space from the closest existing parent', async () => {
    const free = await freeBytes(join(root, 'not', 'made', 'yet'));
    expect(free).toBeGreaterThan(0);
  });

  it('knows nothing without a destination', async () => {
    expect(await readDiskUsage(null)).toEqual({
      copiedBytes: null,
      freeBytes: null,
    });
  });
});
