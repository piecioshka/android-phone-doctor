import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  firstFrameOfDialog,
  launchWithSnapshot,
  openTab,
  USB_MTP,
  type Launched,
} from './helpers';

const TMP_ROOT = join(process.cwd(), 'tmp', 'e2e');
const EMAIL = 'someone@example.com';

function field(page: Page, label: string) {
  return page.locator('.field').filter({
    has: page.locator('.field-label', { hasText: new RegExp(`^${label}$`) }),
  });
}

let launched: Launched;
let adbDir: string;

test.afterEach(async () => {
  await launched.app.close();
});

/** A per-run `adb` wrapper that runs the fake, plus its bookkeeping folder. */
function prepareFakeAdb(state: string): Record<string, string> {
  mkdirSync(TMP_ROOT, { recursive: true });
  adbDir = mkdtempSync(join(TMP_ROOT, 'adb-'));
  writeFileSync(join(adbDir, 'state'), state);
  const script = join(process.cwd(), 'e2e', 'fake-adb.mjs');
  const wrapper = join(adbDir, 'adb');
  writeFileSync(
    wrapper,
    `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`,
  );
  chmodSync(wrapper, 0o755);
  return {
    PHONE_DOCTOR_ADB: wrapper,
    FAKE_ADB_DIR: adbDir,
    PHONE_DOCTOR_ADB_POLL_MS: '150',
    PHONE_DOCTOR_BATTERY_MS: '250',
  };
}

async function openWithFakeAdb(state: string, tab: string): Promise<void> {
  const env = prepareFakeAdb(state);
  launched = await launchWithSnapshot(USB_MTP, { env });
  await openTab(launched.page, tab);
}

test('Battery shows readings and a growing chart', async () => {
  await openWithFakeAdb('device', 'Battery');
  const { page } = launched;
  const card = page.locator('.battery-card');
  await expect(card).toContainText(/\d+%/);
  await expect(card).toContainText('4.12 V');
  await expect(card).toContainText('31.2 °C');
  await expect(card).toContainText('good');
  await expect(card).toContainText('charging');
  await expect(card).toContainText('412');
  await expect(card.locator('.source-tag')).toHaveText('ADB');
  await expect(page.locator('polyline.chart-line')).toBeVisible();
  await expect(page.locator('.chart-range')).toHaveText(
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} - \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/,
  );
});

test('the Battery view at 1150 px', async () => {
  await openWithFakeAdb('device', 'Battery');
  const { app, page } = launched;
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(1150, 800);
  });
  await page.waitForFunction(() => window.innerWidth === 1150);
  await expect(page.locator('polyline.chart-line')).toBeVisible();
  await page.screenshot({
    path: join(process.cwd(), 'tmp', 'task8-battery-1150.png'),
  });
});

test('a capture is saved once and Logs explains the kernel panic', async () => {
  await openWithFakeAdb('device', 'Logs and crashes');
  const { page, dir } = launched;
  await expect(page.locator('.finding')).toContainText('kernel panic');
  await expect(page.locator('.finding .verdict-badge')).toHaveText('Possible');
  await expect(page.locator('.finding .finding-code')).toContainText(
    'Kernel panic',
  );
  const captures = join(dir, 'user-data', 'captures');
  const folders = readdirSync(captures);
  expect(folders).toHaveLength(1);
  expect(folders[0]).toMatch(/^\d{4}-\d{2}-\d{2}-\d{6}$/);
  expect(readdirSync(join(captures, folders[0] ?? ''))).toHaveLength(13);
  await page.waitForTimeout(800);
  expect(readdirSync(captures)).toHaveLength(1);
});

test('Logs shows the boot reason as reported and offers Finder', async () => {
  await openWithFakeAdb('device', 'Logs and crashes');
  const { app, page } = launched;
  await expect(page.locator('.boot-reason')).toContainText(
    'as reported by the phone',
  );
  await expect(page.locator('.boot-reason')).toContainText('reboot,longkey');
  await app.evaluate(({ shell }) => {
    Object.assign(globalThis, { revealed: [] });
    shell.showItemInFolder = (path) => {
      Reflect.get(globalThis, 'revealed').push(path);
    };
  });
  await page.getByRole('button', { name: 'Show in Finder' }).click();
  await expect
    .poll(() => app.evaluate(() => Reflect.get(globalThis, 'revealed')))
    .toEqual([expect.stringMatching(/captures\/\d{4}-\d{2}-\d{2}-\d{6}$/)]);
});

test('values read earlier stay visible and are marked as last known', async () => {
  await openWithFakeAdb('device', 'Overview');
  const { page } = launched;
  await expect(field(page, 'Model')).toContainText('SM-A546B');
  const battery = page.getByRole('button', { name: 'Battery', exact: true });
  const overview = page.getByRole('button', { name: 'Overview', exact: true });
  // The battery is read on its own schedule, so wait for it before going offline.
  await battery.click();
  await expect(page.locator('.battery-card')).toContainText('4.12 V');
  writeFileSync(join(adbDir, 'state'), 'none');
  const stamp = /Last known, read \d{4}-\d{2}-\d{2} \d{2}:\d{2}/;
  await expect(page.locator('.battery-card')).toContainText(stamp);
  await expect(page.locator('.battery-card')).toContainText('4.12 V');
  await overview.click();
  await expect(field(page, 'Model')).toContainText(stamp);
  await expect(field(page, 'Model')).toContainText('SM-A546B');
});

test('only read-only commands reach the phone', async () => {
  await openWithFakeAdb('device', 'Logs and crashes');
  await expect(launched.page.locator('.finding')).toBeVisible();
  const log = readFileSync(join(adbDir, 'commands.log'), 'utf8');
  const commands = log.split('\n').filter(Boolean);
  expect(commands.length).toBeGreaterThan(12);
  for (const command of commands) {
    expect(command).not.toMatch(
      /\b(rm|reboot|setprop|install|uninstall|input)\b/,
    );
  }
});

test('accounts show only in the Account view', async () => {
  await openWithFakeAdb('device', 'Account and apps');
  const { page } = launched;
  await expect(page.locator('.account-table')).toContainText(EMAIL);
  await expect(page.locator('.account-table')).toContainText('Samsung account');
  await expect(page.locator('.app-table')).toContainText('com.example.notes');
  await expect(page.locator('.app-table')).not.toContainText(
    'com.android.settings',
  );
  await page.getByLabel(/Show system apps/).check();
  await expect(page.locator('.app-table')).toContainText(
    'com.android.settings',
  );

  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await expect(field(page, 'Model')).toContainText('samsung SM-A546B');
  await expect(field(page, 'Android')).toContainText('15');
  await expect(field(page, 'Google accounts')).toContainText('2');
  expect(await page.locator('body').innerText()).not.toContain(EMAIL);
});

test('an unauthorized phone shows the prompt instruction, then data', async () => {
  await openWithFakeAdb('unauthorized', 'Battery');
  const { page } = launched;
  await expect(page.locator('.adb-gate')).toContainText('Allow USB debugging');
  writeFileSync(join(adbDir, 'state'), 'device');
  await expect(page.locator('.battery-card')).toContainText('Voltage');
  await expect(page.locator('.adb-gate')).toHaveCount(0);
});

async function launchWithoutAdb(): Promise<Page> {
  mkdirSync(TMP_ROOT, { recursive: true });
  const empty = mkdtempSync(join(TMP_ROOT, 'nopath-'));
  launched = await launchWithSnapshot(USB_MTP, {
    env: {
      PHONE_DOCTOR_ADB: '',
      PHONE_DOCTOR_ADB_WELL_KNOWN: '',
      PATH: empty,
    },
  });
  await openTab(launched.page, 'Battery');
  return launched.page;
}

test('every view that needs adb offers the same install help', async () => {
  const page = await launchWithoutAdb();
  const howTo = page.getByRole('button', { name: 'How to install adb' });
  await expect(howTo).toBeVisible();
  for (const tab of ['Logs and crashes', 'Account and apps', 'Settings']) {
    await page.getByRole('button', { name: tab, exact: true }).click();
    await expect(howTo).toBeVisible();
  }
});

test('install help opens in a modal with every way, nothing downloads', async () => {
  const page = await launchWithoutAdb();
  const dialog = page.locator('dialog.install-dialog');
  const howTo = page.getByRole('button', { name: 'How to install adb' });
  await expect(dialog).toHaveCount(0);
  await howTo.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.install-way')).toHaveCount(4);
  await expect(dialog).toContainText(
    'brew install --cask android-platform-tools',
  );
  await expect(dialog).toContainText('Android Studio');
  await expect(
    dialog.getByRole('button', { name: 'Download adb from Google' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(howTo).toBeFocused();
  expect(
    readdirSync(join(launched.dir, 'user-data')).includes('platform-tools'),
  ).toBe(false);
});

test('install help is dimmed from its first frame', async () => {
  const page = await launchWithoutAdb();
  await expect(page.locator('.install-help')).toBeVisible();
  expect(
    await firstFrameOfDialog(page, '.install-help', 'dialog.install-dialog'),
  ).toEqual({ open: true, backdrop: 'rgba(0, 0, 0, 0.6)' });
});

test('install help closes with its button and fits a narrow window', async () => {
  const page = await launchWithoutAdb();
  await launched.app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(400, 600);
  });
  await page.getByRole('button', { name: 'How to install adb' }).click();
  const dialog = page.locator('dialog.install-dialog');
  await expect
    .poll(() => dialog.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBe(0);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test('without adb the steps for USB debugging appear', async () => {
  const page = await launchWithoutAdb();
  await expect(page.locator('.adb-not-found')).toHaveCSS(
    'border-top-style',
    'dashed',
  );
  await expect(page.locator('.adb-steps')).toContainText('Build number');
  await expect(page.locator('.adb-steps')).toContainText(
    'Software information',
  );
});
