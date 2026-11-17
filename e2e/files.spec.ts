import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import {
  launchWithFakeHelper,
  NO_PHONE,
  openTab,
  setSnapshot,
  USB_MTP,
  type FakeHelperLaunch,
} from './helpers';

let launched: FakeHelperLaunch;

test.afterEach(async () => {
  await launched.app.close();
});

async function openFiles(
  mode: 'normal' | 'busy' | 'drop' | 'empty',
  holders = 'Image Capture',
): Promise<void> {
  launched = await launchWithFakeHelper(mode, {
    PHONE_DOCTOR_FAKE_BUSY: holders,
  });
  await openTab(launched.page, 'Photos and files');
}

test('the tree renders names as plain text', async () => {
  await openFiles('normal');
  const { page } = launched;
  const tree = page.getByRole('list', { name: 'Phone storage' });
  await expect(tree).toContainText('Internal storage');
  await expect(page.locator('.topbar-status')).toContainText(
    'Samsung SM-A515F phone connected over USB, file transfer on, USB debugging',
  );
  await expect(tree).toContainText('20.0 GB free of 64.0 GB');
  await expect(tree).toContainText('DCIM');
  await expect(tree).toContainText('notes.txt');
  await expect(page.locator('.actions')).toContainText('Selected folders: 2');
  await expect(page.locator('.folders-missing')).toHaveText(
    'Not on the phone: Android/media/com.whatsapp, Download, Facebook Messenger',
  );

  await page.getByRole('button', { name: 'DCIM', exact: true }).click();
  await page.getByRole('button', { name: 'Camera', exact: true }).click();
  await expect(tree).toContainText('<b>bold</b>.jpg');
  await expect(tree.locator('b')).toHaveCount(0);
});

test('a picture shows its thumbnail, a video does not', async () => {
  await openFiles('normal');
  const { page } = launched;
  await page.getByRole('button', { name: 'DCIM', exact: true }).click();
  await page.getByRole('button', { name: 'Camera', exact: true }).click();
  await expect(page.getByRole('button', { name: 'clip.mp4' })).toBeDisabled();
  await page.getByRole('button', { name: 'IMG_0002.jpg' }).click();
  const image = page.locator('img.preview-image');
  await expect(image).toBeVisible();
  expect(await image.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
});

test('Copy shows progress and ends done', async () => {
  await openFiles('normal');
  const { page } = launched;
  await page.getByRole('button', { name: 'Start copying' }).click();
  await expect(page.locator('.job-done')).toHaveText(/\d of 3 files/);
  await expect(page.locator('.job-status')).toHaveText('Done');
  await expect(page.locator('.job-done')).toHaveText('3 of 3 files');
  await expect(page.locator('.job-percent')).toHaveText('100%');
  await expect(page.locator('.job-status .dots')).toHaveCount(0);
  await expect(page.locator('.disk-copied')).toContainText('GB');
  await expect(page.locator('.disk-free')).toContainText(
    /Free disk space: \d+\.\d GB/,
  );
  const shown = await page.locator('.option-path').innerText();
  await expect(page.locator('.job-destination')).toHaveText(
    `Saved in: ${shown}`,
  );
});

test('folders without files end with a clear message', async () => {
  await openFiles('empty');
  const { page } = launched;
  await page.getByRole('button', { name: 'Start copying' }).click();
  await expect(page.locator('.job-status')).toHaveText('Done');
  await expect(page.locator('.job-empty')).toHaveText(
    'The chosen folders hold no files, so there was nothing to copy.',
  );
});

test('Start needs a phone on USB and no folder is made up', async () => {
  await openFiles('normal');
  const { page } = launched;
  setSnapshot(launched, { ...NO_PHONE, observedAt: 9 });
  await expect(page.locator('.topbar-status')).toContainText('No phone');
  await expect(
    page.getByRole('button', { name: 'Start copying' }),
  ).toBeDisabled();
  await expect(page.locator('.options')).toContainText(
    'Known once the phone is connected',
  );
  await expect(page.locator('main')).not.toContainText('unknown-phone');
});

test('Show in Finder reveals the destination folder', async () => {
  await openFiles('normal');
  const { app, page } = launched;
  await app.evaluate(({ shell }) => {
    Object.assign(globalThis, { revealed: [] });
    shell.showItemInFolder = (path) => {
      Reflect.get(globalThis, 'revealed').push(path);
    };
  });
  await page
    .locator('.options')
    .getByRole('button', { name: 'Show in Finder' })
    .click();
  await expect
    .poll(() => app.evaluate(() => Reflect.get(globalThis, 'revealed')))
    .toHaveLength(1);
  setSnapshot(launched, { ...NO_PHONE, observedAt: 9 });
  await expect(
    page.locator('.options').getByRole('button', { name: 'Show in Finder' }),
  ).toBeDisabled();
});

test('the verdict is green with a phone and gray without one', async () => {
  await openFiles('normal');
  const { page } = launched;
  await openTab(page, 'Overview');
  const card = page.locator('.verdict-card');
  await expect(card).toHaveClass(/verdict-observed/);
  setSnapshot(launched, { ...NO_PHONE, observedAt: 9 });
  await expect(card).toContainText('No phone is visible');
  await expect(card).toHaveClass(/verdict-idle/);
  await expect(card).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

test('Move is disabled and explains why', async () => {
  await openFiles('normal');
  const { page } = launched;
  const move = page.getByRole('radio', { name: /^Move/ });
  await expect(move).toBeDisabled();
  await expect(page.getByRole('radio', { name: /^Copy/ })).toBeChecked();
  await expect(page.locator('.move-reason')).toContainText(
    'never deletes anything from the phone',
  );
});

test('a busy phone names the program and the tab stays visible', async () => {
  await openFiles('busy');
  const { page } = launched;
  const problem = page.locator('.tree-pane .problem');
  await expect(problem).toContainText('Image Capture');
  await expect(problem).toContainText('may be holding the phone');
  await expect(page.locator('h2')).toHaveText('Photos and files');
  await expect(page.getByRole('button', { name: 'Overview' })).toBeVisible();

  await page.getByRole('button', { name: 'Start copying' }).click();
  await expect(page.locator('.job .problem')).toContainText('Image Capture');
  await expect(page.locator('.job-status')).toHaveText(
    'Waiting for the phone, another program may be holding it',
  );
  await expect(page.locator('h2')).toHaveText('Photos and files');
});

test('ptpcamerad holding the phone offers a release button', async () => {
  await openFiles('busy', 'ptpcamerad');
  const { page } = launched;
  const problem = page.locator('.tree-pane .problem');
  await expect(problem).toContainText('macOS camera service');
  await expect(problem).not.toContainText('Photos');
  const release = problem.getByRole('button', { name: 'Release the phone' });
  await release.click();
  await expect(page.locator('.tree-pane .problem')).toContainText(
    'macOS camera service',
  );
  await expect(page.locator('.problem-note')).toHaveCount(0);

  await page.getByRole('button', { name: 'Start copying' }).click();
  await expect(
    page.locator('.job .problem').getByRole('button', {
      name: 'Release the phone',
    }),
  ).toBeVisible();
});

test('a phone drop mid-copy waits, then continues without duplicates', async () => {
  await openFiles('drop');
  const { page, scratch } = launched;
  await page.getByRole('button', { name: 'Start copying' }).click();
  await expect(page.locator('.job-done')).toHaveText('2 of 4 files');

  setSnapshot(launched, NO_PHONE);
  await expect(page.locator('.topbar-status')).toContainText('No phone');
  writeFileSync(join(scratch, 'release'), '');
  await expect(page.locator('.job-status')).toHaveText(
    'Waiting for the phone to come back',
  );

  setSnapshot(launched, { ...USB_MTP, observedAt: 4 });
  await expect(page.locator('.job-status')).toHaveText('Done');
  await expect(page.locator('.job-done')).toHaveText('4 of 4 files');
});

test('the Photos and files view at 1150 px', async () => {
  await openFiles('normal');
  const { app, page } = launched;
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(1150, 800);
  });
  await page.waitForFunction(() => window.innerWidth === 1150);
  await page.getByRole('button', { name: 'DCIM', exact: true }).click();
  await page.getByRole('button', { name: 'Camera', exact: true }).click();
  await page.getByRole('button', { name: 'IMG_0002.jpg' }).click();
  await expect(page.locator('img.preview-image')).toBeVisible();
  mkdirSync(join(process.cwd(), 'tmp'), { recursive: true });
  await page.screenshot({
    path: join(process.cwd(), 'tmp', 'task7-files-1150.png'),
  });
});

test('the destination row has Show in Finder and Change', async () => {
  launched = await launchWithFakeHelper('normal');
  const { app, page } = launched;
  await openTab(page, 'Photos and files');
  const row = page.locator('.view .option-row');
  await expect(row).toContainText('Destination folder');
  await expect(row.locator('.option-path')).not.toBeEmpty();
  await expect(row.getByRole('button', { name: 'Change' })).toBeEnabled();
  await app.evaluate(({ shell }) => {
    Object.assign(globalThis, { revealed: [] });
    shell.showItemInFolder = (path) => {
      Reflect.get(globalThis, 'revealed').push(path);
    };
  });
  await row.getByRole('button', { name: 'Show in Finder' }).click();
  await expect
    .poll(() => app.evaluate(() => Reflect.get(globalThis, 'revealed')))
    .toHaveLength(1);
  setSnapshot(launched, { ...NO_PHONE, observedAt: 9 });
  await expect(row).toContainText('Known once the phone is connected');
  await expect(
    row.getByRole('button', { name: 'Show in Finder' }),
  ).toBeDisabled();
});

test('Rescue mode lives in Photos and files and starts the copy', async () => {
  await openFiles('normal');
  const { page } = launched;
  const toggle = page.getByRole('checkbox', {
    name: 'Copy photos as soon as the phone appears',
  });
  await expect(toggle).not.toBeChecked();
  // The switch is confirmed by the backend, so its state follows the click.
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(page.locator('.job-status')).toHaveText('Done');
  await expect(page.locator('.job-done')).toHaveText('3 of 3 files');
});
