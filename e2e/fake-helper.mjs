#!/usr/bin/env node
// A stand-in for the native MTP helper. It speaks the real protocol (one JSON
// event per line on fd 1, library chatter only on stderr, the documented exit
// codes) and never touches a phone or a real folder.
//
// FAKE_HELPER_MODE: normal | busy | drop | empty
// FAKE_HELPER_DIR:  scratch folder for the `drop` mode (runs counter, release flag)
import { existsSync, readFileSync, writeFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';

const EXIT_BUSY = 7;
const EXIT_LOST = 4;
const EXIT_SOME_FAILED = 5;
const TOP_OF_STORAGE = 0xffffffff;
const STEP_MS = 250;
const POLL_MS = 25;
const PIXEL_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const mode = process.env.FAKE_HELPER_MODE ?? 'normal';
const dir = process.env.FAKE_HELPER_DIR ?? '';
const [command, ...args] = process.argv.slice(2);

console.error('libmtp banner that must never reach the protocol');

function emit(event) {
  writeSync(1, `${JSON.stringify(event)}\n`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const TREE = new Map([
  [
    TOP_OF_STORAGE,
    [
      { id: 10, name: 'DCIM', folder: true },
      { id: 11, name: 'Pictures', folder: true },
      { id: 12, name: 'notes.txt', folder: false },
    ],
  ],
  [
    10,
    [
      { id: 13, name: 'Camera', folder: true },
      { id: 14, name: 'IMG_0001.jpg', folder: false },
    ],
  ],
  [
    13,
    [
      { id: 15, name: 'IMG_0002.jpg', folder: false },
      { id: 16, name: 'clip.mp4', folder: false },
      { id: 17, name: '<b>bold</b>.jpg', folder: false },
    ],
  ],
]);

function info() {
  emit({ event: 'device', model: 'SM-A515F' });
  emit({
    event: 'storage',
    id: 65537,
    description: 'Internal storage',
    capacity: 64_000_000_000,
    free: 20_000_000_000,
  });
  return 0;
}

function children() {
  // In MTP, parent 0 asks for every object recursively; a real phone would flood us.
  if (Number(args[1]) === 0) {
    emit({ event: 'failed', path: '0', reason: 'parent 0 is recursive' });
    return EXIT_SOME_FAILED;
  }
  for (const entry of TREE.get(Number(args[1])) ?? []) {
    emit({ ...entry, event: 'entry', size: 1024, mtime: 1_700_000_000 });
  }
  return 0;
}

function thumb() {
  writeFileSync(args[1], Buffer.from(PIXEL_PNG, 'base64'));
  emit({ event: 'thumb', id: Number(args[0]) });
  return 0;
}

const FILES = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'].map((n) => `DCIM/${n}`);

async function copyNormal() {
  const files = FILES.slice(0, 3);
  emit({ event: 'listed', total: files.length });
  for (const path of files) {
    await sleep(STEP_MS);
    emit({ event: 'copied', path, size: 1024 });
  }
  emit({ event: 'finished', copied: files.length, skipped: 0, failed: 0 });
  return 0;
}

function nextRun() {
  const file = join(dir, 'runs');
  const runs = existsSync(file) ? Number(readFileSync(file, 'utf8')) : 0;
  writeFileSync(file, String(runs + 1));
  return runs + 1;
}

async function copyDrop() {
  const run = nextRun();
  emit({ event: 'listed', total: FILES.length });
  if (run === 1) {
    emit({ event: 'copied', path: FILES[0], size: 1024 });
    emit({ event: 'copied', path: FILES[1], size: 1024 });
    while (!existsSync(join(dir, 'release'))) {
      await sleep(POLL_MS);
    }
    return EXIT_LOST;
  }
  emit({ event: 'skipped', path: FILES[0] });
  emit({ event: 'skipped', path: FILES[1] });
  emit({ event: 'copied', path: FILES[2], size: 1024 });
  emit({ event: 'copied', path: FILES[3], size: 1024 });
  emit({ event: 'finished', copied: 2, skipped: 2, failed: 0 });
  return 0;
}

function copyEmpty() {
  emit({ event: 'listed', total: 0 });
  emit({ event: 'finished', copied: 0, skipped: 0, failed: 0 });
  return 0;
}

const COPIES = { drop: copyDrop, empty: copyEmpty };

async function run() {
  if (mode === 'busy') {
    emit({ event: 'failed', path: '', reason: 'the device is busy' });
    return EXIT_BUSY;
  }
  if (command === 'info') {
    return info();
  }
  if (command === 'children') {
    return children();
  }
  if (command === 'thumb') {
    return thumb();
  }
  if (command === 'copy') {
    return (COPIES[mode] ?? copyNormal)();
  }
  return 64;
}

process.exit(await run());
