import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { noticeText } from './notice.mjs';

const OUTPUT = 'release-native';
const HELPER = 'phone-doctor-mtp';
const LIBMTP = 'libmtp.9.dylib';
const LIBUSB = 'libusb-1.0.0.dylib';
const NOTICE = join('build', 'licenses', 'NOTICE.txt');

function capture(command, args) {
  return execFileSync(command, args, { encoding: 'utf8' }).trim();
}

function libraryPath(pkg, file) {
  return join(capture('pkg-config', ['--variable=libdir', pkg]), file);
}

function moduleVersion(pkg) {
  return capture('pkg-config', ['--modversion', pkg]);
}

function writeNotice() {
  const libmtp = moduleVersion('libmtp');
  const libusb = moduleVersion('libusb-1.0');
  writeFileSync(NOTICE, noticeText({ libmtp, libusb }));
}

function linkedPaths(binary) {
  return capture('otool', ['-L', binary])
    .split('\n')
    .slice(1)
    .map((line) => line.trim().split(' ')[0]);
}

function installNameTool(args) {
  execFileSync('install_name_tool', args);
}

// Points every link to a bundled library at the copy sitting next to `binary`.
function relink(binary, bundled) {
  for (const linked of linkedPaths(binary)) {
    if (bundled.includes(basename(linked))) {
      const local = `@loader_path/${basename(linked)}`;
      installNameTool(['-change', linked, local, binary]);
    }
  }
}

function assertSelfContained(binary) {
  const leaked = linkedPaths(binary).filter(
    (linked) =>
      !linked.startsWith('/usr/lib/') &&
      !linked.startsWith('/System/') &&
      !linked.startsWith('@loader_path/'),
  );
  if (leaked.length > 0) {
    throw new Error(`${binary} still links ${leaked.join(', ')}`);
  }
}

function adHocSign(binary) {
  execFileSync('codesign', ['--force', '--sign', '-', binary]);
}

function main() {
  execFileSync('make', ['-C', 'native'], { stdio: 'inherit' });
  rmSync(OUTPUT, { recursive: true, force: true });
  mkdirSync(OUTPUT);
  writeNotice();

  const bundled = [LIBMTP, LIBUSB];
  const sources = [
    libraryPath('libmtp', LIBMTP),
    libraryPath('libusb-1.0', LIBUSB),
  ];
  const libraries = sources.map((source) => {
    const copy = join(OUTPUT, basename(source));
    copyFileSync(source, copy);
    chmodSync(copy, 0o755);
    return copy;
  });
  const helper = join(OUTPUT, HELPER);
  copyFileSync(join('native', 'build', HELPER), helper);

  for (const library of libraries) {
    installNameTool(['-id', `@loader_path/${basename(library)}`, library]);
    relink(library, bundled);
  }
  relink(helper, bundled);

  // Libraries first, then the helper that loads them.
  for (const binary of [...libraries, helper]) {
    assertSelfContained(binary);
    adHocSign(binary);
  }
}

main();
