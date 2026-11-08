import { expect, test } from '@playwright/test';
import { CONTROLLER_ONLY, launchWithSnapshot, type Launched } from './helpers';

const TAB_NAMES = [
  'Overview',
  'Timeline',
  'Photos and files',
  'Rescue mode',
  'Battery',
  'Logs and crashes',
  'Account and apps',
  'Report',
  'Settings',
];

let launched: Launched;

test.beforeEach(async () => {
  launched = await launchWithSnapshot(CONTROLLER_ONLY);
  await launched.page.evaluate(() => {
    localStorage.setItem('phone-doctor:lang', 'en');
  });
  await launched.page.reload();
});

test.afterEach(async () => {
  await launched.app.close();
});

test('topbar is 40 px high on every view', async () => {
  const { page } = launched;
  for (const name of TAB_NAMES) {
    await page.getByRole('button', { name, exact: true }).click();
    const box = await page.locator('header.topbar').boundingBox();
    expect(box?.height).toBe(40);
    await expect(page.locator('h2')).toHaveCount(1);
  }
  await expect(page.locator('h1')).toHaveCount(1);
});

test('sidebar lists the nine tabs', async () => {
  const { page } = launched;
  for (const name of TAB_NAMES) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  }
});

test('topbar right side is language, theme, GitHub', async () => {
  const { page } = launched;
  const labels = await page
    .locator('header.topbar .topbar-actions > *')
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-role')));
  expect(labels).toEqual(['language', 'theme', 'github']);
});

test('question mark opens the shortcut sheet, Esc closes and restores focus', async () => {
  const { page } = launched;
  const tab = page.getByRole('button', { name: 'Timeline', exact: true });
  await tab.focus();
  await page.keyboard.press('?');
  await expect(page.locator('dialog.shortcut-sheet')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.shortcut-sheet')).toBeHidden();
  await expect(tab).toBeFocused();
});

test('Tab does not move focus', async () => {
  const { page } = launched;
  const tab = page.getByRole('button', { name: 'Overview', exact: true });
  await tab.focus();
  await page.keyboard.press('Tab');
  await expect(tab).toBeFocused();
});

function sidebarTest(width: number): void {
  test(`sidebar never scrolls horizontally at ${width} px`, async () => {
    const { app, page } = launched;
    await app.evaluate(({ BrowserWindow }, w) => {
      BrowserWindow.getAllWindows()[0]?.setSize(w, 700);
    }, width);
    await page.waitForFunction((w) => window.innerWidth === w, width);
    await page.evaluate(() => {
      const label = document.querySelector('.sidebar-label');
      if (label) {
        label.textContent = 'An extremely long tab name that must be cut off';
      }
    });
    const overflow = await page
      .locator('.sidebar')
      .evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

for (const width of [400, 1440]) {
  sidebarTest(width);
}

test('overview shows the verdict and a requires ADB hint on Model', async () => {
  const { page } = launched;
  await expect(page.locator('.verdict-card')).toContainText('Possible');
  const model = page.locator('.field', { hasText: 'Model' });
  await expect(model).toContainText('requires ADB');
});
