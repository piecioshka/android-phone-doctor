import type { Dirent } from 'node:fs';
import { access, readdir, stat, statfs } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { DiskUsage } from '../shared/files';

/** Empty file the helper leaves in every folder it fills from a phone storage. */
export const STORAGE_MARKER = '.phone-doctor-storage';
/** Earlier versions named the folder after the MTP storage id, eight hex digits. */
const LEGACY_STORAGE_FOLDER = /^[0-9a-f]{8}$/;

async function isStorageFolder(
  parent: string,
  entry: Dirent,
): Promise<boolean> {
  if (!entry.isDirectory()) {
    return false;
  }
  if (LEGACY_STORAGE_FOLDER.test(entry.name)) {
    return true;
  }
  try {
    await access(join(parent, entry.name, STORAGE_MARKER));
    return true;
  } catch {
    return false;
  }
}

async function fileBytes(path: string): Promise<number> {
  try {
    return (await stat(path)).size;
  } catch {
    return 0;
  }
}

/** Sum of the file sizes below a folder; a folder that cannot be read counts as empty. */
export async function folderBytes(folder: string): Promise<number> {
  let total = 0;
  try {
    const entries = await readdir(folder, { withFileTypes: true });
    for (const entry of entries) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        total += await folderBytes(path);
      } else if (entry.isFile()) {
        total += await fileBytes(path);
      }
    }
  } catch {
    return total;
  }
  return total;
}

/** Size of what was copied from the phone; other files in the destination do not count. */
export async function copiedBytes(destination: string): Promise<number> {
  try {
    const entries = await readdir(destination, { withFileTypes: true });
    const sizes = await Promise.all(
      entries.map(async (entry) =>
        (await isStorageFolder(destination, entry))
          ? folderBytes(join(destination, entry.name))
          : 0,
      ),
    );
    return sizes.reduce((sum, size) => sum + size, 0);
  } catch {
    return 0;
  }
}

/** Free space on the volume of a folder, asked of its closest existing parent. */
export async function freeBytes(folder: string): Promise<number | null> {
  try {
    const stats = await statfs(folder);
    return stats.bavail * stats.bsize;
  } catch {
    const parent = dirname(folder);
    return parent === folder ? null : freeBytes(parent);
  }
}

/** Both numbers are null while no destination is known. */
export async function readDiskUsage(
  destination: string | null,
): Promise<DiskUsage> {
  if (destination === null) {
    return { copiedBytes: null, freeBytes: null };
  }
  const [copied, free] = await Promise.all([
    copiedBytes(destination),
    freeBytes(destination),
  ]);
  return { copiedBytes: copied, freeBytes: free };
}
