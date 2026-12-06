import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { launchWithSnapshot, openTab, USB_MTP, type Launched } from './helpers';

const TMP_ROOT = join(process.cwd(), 'tmp', 'e2e');
const EMAIL = 'someone@example.com';

let launched: Launched;

test.afterEach(async () => {
  await launched.app.close();
});

function runFolder(prefix: string): string {
  mkdirSync(TMP_ROOT, { recursive: true });
  return mkdtempSync(join(TMP_ROOT, prefix));
}

function fakeAdbEnv(dir: string): Record<string, string> {
  writeFileSync(join(dir, 'state'), 'device');
  const wrapper = join(dir, 'adb');
  writeFileSync(
    wrapper,
    `#!/bin/sh\nexec "${process.execPath}" "${join(process.cwd(), 'e2e', 'fake-adb.mjs')}" "$@"\n`,
  );
  chmodSync(wrapper, 0o755);
  return {
    PHONE_DOCTOR_ADB: wrapper,
    FAKE_ADB_DIR: dir,
    PHONE_DOCTOR_ADB_POLL_MS: '150',
    PHONE_DOCTOR_BATTERY_MS: '250',
  };
}

function pdfText(file: string): string {
  return execFileSync('pdftotext', [file, '-'], { encoding: 'utf8' });
}

async function saveReport(includeIdentifiers: boolean): Promise<string> {
  const dir = runFolder('report-');
  const out = join(dir, 'report.pdf');
  launched = await launchWithSnapshot(USB_MTP, {
    env: {
      ...fakeAdbEnv(dir),
      PHONE_DOCTOR_FAKE_SAVE_PATH: out,
    },
  });
  const { page } = launched;
  // Wait until the accounts were read, so the report has something to hide.
  // Accounts come only after the whole capture (19 fake adb calls, each a
  // fresh node process), which takes longer than 5 s on a busy machine.
  await openTab(page, 'Account and apps');
  await expect(page.locator('.account-table')).toContainText(EMAIL, {
    timeout: 20_000,
  });
  await page.getByRole('button', { name: 'Report', exact: true }).click();
  if (includeIdentifiers) {
    await page
      .getByLabel('Include the serial number and account addresses')
      .check();
  }
  await page.locator('.report-save').click();
  await expect(page.locator('.report-result')).toContainText(
    'Saved the file report.pdf',
  );
  return out;
}

test('Report saves a PDF with the identifiers hidden by default', async () => {
  const out = await saveReport(false);
  expect(existsSync(out)).toBe(true);
  expect(readFileSync(out).subarray(0, 5).toString()).toBe('%PDF-');
  const pages = execFileSync('pdfinfo', [out], { encoding: 'utf8' });
  expect(Number(/Pages:\s+(\d+)/.exec(pages)?.[1])).toBeGreaterThanOrEqual(1);
  const text = pdfText(out);
  expect(text).toContain('Service report');
  expect(text).not.toContain(EMAIL);
  expect(text).not.toContain(homedir());
  expect(text).not.toContain(process.cwd());
  expect(text).not.toMatch(/\/Users\//);
});

test('Report includes account addresses when asked to', async () => {
  const out = await saveReport(true);
  expect(pdfText(out)).toContain(EMAIL);
  expect(pdfText(out)).not.toContain(homedir());
});

test('Settings shows adb state and the accessory note, without a default action', async () => {
  const dir = runFolder('settings-');
  const snapshot = {
    ...USB_MTP,
    ports: [
      {
        name: 'Port-USB-C@1',
        connected: true,
        vendorId: 1,
        productId: 2,
        cableVendorId: null,
        usbActive: true,
        authorization: 'Authorized',
        accessoryProfile: 'Always Allow',
        promptPending: false,
        connectionCount: 1,
      },
    ],
  };
  launched = await launchWithSnapshot(snapshot, { env: fakeAdbEnv(dir) });
  const { page } = launched;
  await openTab(page, 'Settings');
  await expect(page.locator('.settings-adb')).toContainText(
    'adb works and reads the phone.',
  );
  await expect(page.locator('.settings-adb .status-ok')).toHaveText('Works');
  await expect(page.locator('.settings-adb .status-ok')).toHaveCSS(
    'color',
    'rgb(43, 184, 159)',
  );
  await expect(page.locator('.settings-accessory')).toContainText(
    'Always Allow',
  );
  await expect(page.locator('.accessory-note')).toContainText(
    'Ask for New Accessories',
  );
  await expect(page.locator('.settings-action')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('Move is turned off');
  await expect(
    page.locator('.settings-destination .option-path'),
  ).toContainText('Android Phone Doctor');
  expect(await page.locator('main').innerText()).not.toContain(EMAIL);
});

function seedTimeline(userData: string): void {
  mkdirSync(userData, { recursive: true });
  const event = {
    at: Date.now() - 60_000,
    kind: 'plug-in',
    port: 'Port-USB-C@1',
    detail: null,
    source: 'monitor',
  };
  writeFileSync(join(userData, 'timeline.jsonl'), `${JSON.stringify(event)}\n`);
}

async function cancelWithEscape(page: Page): Promise<void> {
  await page.locator('.clear-history').click();
  await expect(page.locator('.confirm-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.confirm-dialog')).toBeHidden();
  await expect(page.locator('.clear-done')).toHaveCount(0);
}

test('Clear history asks first and then empties the timeline', async () => {
  const userData = join(runFolder('history-'), 'user-data');
  seedTimeline(userData);
  launched = await launchWithSnapshot(USB_MTP, {
    env: { PHONE_DOCTOR_USER_DATA: userData },
  });
  const { page } = launched;
  await openTab(page, 'Timeline');
  await expect(page.getByText('Plugged in').first()).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await cancelWithEscape(page);
  await page.locator('.clear-history').click();
  await page.locator('.confirm-yes').click();
  await expect(page.locator('.clear-done')).toContainText('History cleared.');
  await page.getByRole('button', { name: 'Timeline', exact: true }).click();
  await expect(page.getByText('No events in the last 30 days.')).toBeVisible();
});
