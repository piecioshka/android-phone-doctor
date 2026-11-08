// A fake adb for tests. Answers from saved sample output, never touches a phone.
// FAKE_ADB_DIR holds: `state` (device, unauthorized, offline, none), `counter`
// (battery level steps) and `commands.log` (every shell command received).
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = process.env.FAKE_ADB_DIR ?? '';
const here = fileURLToPath(new URL('.', import.meta.url));
const fixtures = join(here, '..', 'src', 'main', 'adb', '__fixtures__');
const SERIAL = 'R58M12345AB';

function fixture(name) {
  return readFileSync(join(fixtures, name), 'utf8');
}

function currentState() {
  const path = join(dir, 'state');
  return existsSync(path) ? readFileSync(path, 'utf8').trim() : 'device';
}

function batteryText() {
  const path = join(dir, 'counter');
  const step = existsSync(path) ? Number(readFileSync(path, 'utf8')) : 0;
  writeFileSync(path, String(step + 1));
  const level = Math.max(5, 87 - step * 3);
  return fixture('dumpsys-battery.txt').replace('level: 87', `level: ${level}`);
}

const KERNEL_LOG = [
  '<6>[    1.0] some noise',
  '<0>[   99.9] Kernel panic - not syncing: Fatal exception',
  '',
].join('\n');

function shell(cmd) {
  appendFileSync(join(dir, 'commands.log'), `${cmd}\n`);
  if (cmd === 'getprop') {
    return fixture('getprop.txt');
  }
  if (cmd === 'dumpsys battery') {
    return batteryText();
  }
  if (cmd.startsWith('for f in')) {
    return fixture('battery-sysfs.txt');
  }
  if (cmd === 'dumpsys account') {
    return fixture('dumpsys-account.txt');
  }
  if (cmd === 'dumpsys package packages') {
    return fixture('dumpsys-package.txt');
  }
  if (cmd.startsWith('getprop |')) {
    return '[ro.boot.bootreason]: [reboot,longkey]\n';
  }
  return cmd.startsWith('logcat -d -b kernel') ? KERNEL_LOG : '';
}

function main(args) {
  if (args[0] === 'version') {
    return 'Android Debug Bridge version 1.0.41\n';
  }
  const state = currentState();
  if (args[0] === 'devices') {
    const rows = state === 'none' ? '' : `${SERIAL}\t${state}\n`;
    return `List of devices attached\n${rows}\n`;
  }
  if (args[0] === '-s' && args[2] === 'shell') {
    return state === 'device'
      ? shell(args[3] ?? '')
      : 'error: device unauthorized\n';
  }
  return '';
}

process.stdout.write(main(process.argv.slice(2)));
