import { expect, test } from '@playwright/test';
import {
  CONTROLLER_ONLY,
  firstFrameOfDialog,
  launchWithSnapshot,
  openTab,
  USB_MTP,
  type Launched,
} from './helpers';

const TAB_NAMES = [
  'Overview',
  'Timeline',
  'Photos and files',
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

test('centers everything in the top bar vertically', async () => {
  const { page } = launched;
  for (const name of TAB_NAMES) {
    await page.getByRole('button', { name, exact: true }).click();
    const offsets = await page.evaluate(() => {
      const bar = document.querySelector('header.topbar');
      if (bar === null) {
        return [];
      }
      const frame = bar.getBoundingClientRect();
      const middle = frame.top + frame.height / 2;
      const selector =
        '.logo, .logo-icon, .topbar-version, .topbar-status, .topbar-status .dot, .topbar-actions > *';
      return [...bar.querySelectorAll(selector)]
        .map((element) => ({
          name: element.getAttribute('class') ?? element.tagName,
          box: element.getBoundingClientRect(),
        }))
        .filter(({ box }) => box.width > 0 && box.height > 0)
        .map(({ name: element, box }) => ({
          element,
          offset: Math.abs(box.top + box.height / 2 - middle),
        }));
    });
    expect(offsets.length).toBeGreaterThan(4);
    for (const { element, offset } of offsets) {
      expect(
        offset,
        `${element} is off the middle of the top bar on ${name}`,
      ).toBeLessThanOrEqual(1);
    }
  }
});

test('sidebar lists the nine tabs', async () => {
  const { page } = launched;
  for (const name of TAB_NAMES) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  }
});

test('sidebar tags the tabs that need ADB or MTP', async () => {
  const tags = launched.page.locator('.sidebar .tab-tag');
  await expect(tags).toHaveText(['MTP', 'ADB', 'ADB', 'ADB']);
  for (const name of ['Photos and files']) {
    await expect(
      launched.page
        .getByRole('button', { name, exact: true })
        .locator('.tab-tag'),
    ).toHaveCSS('color', 'rgb(90, 169, 255)');
  }
  for (const name of ['Battery', 'Logs and crashes', 'Account and apps']) {
    await expect(
      launched.page
        .getByRole('button', { name, exact: true })
        .locator('.tab-tag'),
    ).toHaveText('ADB');
  }
});

test('requires hints are dashed, ADB orange and MTP blue', async () => {
  const adb = launched.page.locator('.requires-adb').first();
  const mtp = launched.page.locator('.requires-mtp').first();
  await expect(adb).toHaveCSS('border-top-style', 'dashed');
  await expect(adb).toHaveCSS('color', 'rgb(245, 166, 35)');
  await expect(mtp).toHaveCSS('border-top-style', 'dashed');
  await expect(mtp).toHaveCSS('color', 'rgb(90, 169, 255)');
});

test('every ADB tag in Settings is orange', async () => {
  const { page } = launched;
  await openTab(page, 'Settings');
  const tags = page.locator('.source-adb');
  await expect(page.locator('.source-adb')).not.toHaveCount(0);
  for (const tag of await tags.all()) {
    await expect(tag).toHaveCSS('color', 'rgb(245, 166, 35)');
    await expect(tag).toHaveCSS('border-top-color', 'rgb(245, 166, 35)');
  }
});

test('ioreg and USB tags have their own colors', async () => {
  const { page } = launched;
  await openTab(page, 'Overview');
  await expect(page.locator('.source-ioreg').first()).toHaveCSS(
    'color',
    'rgb(180, 140, 255)',
  );
  await expect(page.locator('.source-usb').first()).toHaveCSS(
    'color',
    'rgb(255, 122, 182)',
  );
});

test('topbar shows the app icon before the name', async () => {
  const icon = launched.page.locator('h1 .logo-icon');
  await expect
    .poll(() =>
      icon.evaluate((el) => el instanceof HTMLImageElement && el.naturalWidth),
    )
    .toBeGreaterThan(0);
});

test('topbar shows the app version', async () => {
  await expect(launched.page.locator('.topbar-version')).toHaveText(
    /^v\d+\.\d+\.\d+$/,
  );
});

test('the app version sits right after the app name, on the left', async () => {
  const { page } = launched;
  const name = await page.locator('header.topbar .logo').boundingBox();
  const version = await page.locator('.topbar-version').boundingBox();
  const actions = await page.locator('.topbar-actions').boundingBox();
  const width = await page.evaluate(() => window.innerWidth);
  const gap = (version?.x ?? 0) - ((name?.x ?? 0) + (name?.width ?? 0));
  expect(gap).toBeGreaterThanOrEqual(4);
  expect(gap).toBeLessThanOrEqual(12);
  expect((version?.x ?? 0) + (version?.width ?? 0)).toBeLessThan(width / 2);
  expect(actions?.x ?? 0).toBeGreaterThan(width / 2);
});

test('a confirmation is dimmed from its first frame', async () => {
  const { page } = launched;
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.locator('.clear-history')).toBeVisible();
  expect(
    await firstFrameOfDialog(page, '.clear-history', 'dialog.confirm-dialog'),
  ).toEqual({ open: true, backdrop: 'rgba(0, 0, 0, 0.6)' });
});

test('Settings shows the version and the build commit with its date', async () => {
  const { page } = launched;
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.locator('.about-version')).toHaveText(/^v\d+\.\d+\.\d+$/);
  await expect(page.locator('.about-build')).toHaveText(
    /^[0-9a-f]{7} \(\d{4}-\d{2}-\d{2} \d{2}:\d{2}\)$/,
  );
});

test('uninstall is offered but disabled outside an installed app', async () => {
  await launched.page
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  const uninstall = launched.page.locator('.uninstall-app');
  await expect(uninstall).toHaveText('Uninstall…');
  await expect(uninstall).toBeDisabled();
  await expect(uninstall).toHaveCSS('color', 'rgb(255, 107, 120)');
  await expect(uninstall).toHaveCSS('border-color', 'rgb(255, 107, 120)');
  await expect(uninstall).toHaveCSS('opacity', '1');
  await launched.page
    .getByRole('button', { name: 'Overview', exact: true })
    .click();
});

test('uninstall is refused outside an installed app, even when called directly', async () => {
  const result = await launched.page.evaluate(() =>
    window.phoneDoctor.uninstall({
      message: 'Uninstall?',
      detail: 'Everything goes to the Trash.',
      confirm: 'Uninstall',
      cancel: 'Cancel',
    }),
  );
  expect(result).toBe('refused');
  await expect(launched.page.locator('header.topbar')).toBeVisible();
});

test('Settings ends with Data, Uninstall and About, in that order', async () => {
  const { page } = launched;
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const titles = await page.locator('.view .card .card-title').allInnerTexts();
  expect(titles.slice(-3)).toEqual(['Data', 'Uninstall', 'About']);
});

test('Open at login is off in a development run and never touches the login items', async () => {
  const { page, app } = launched;
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const checkbox = page.getByRole('checkbox', { name: 'Open at login' });
  await expect(checkbox).toBeDisabled();
  await expect(checkbox).not.toBeChecked();
  await expect(page.locator('.settings-general')).toContainText(
    'Available only in the app installed from a DMG.',
  );
  await app.evaluate(({ app: electronApp }) => {
    const calls: unknown[] = [];
    Object.assign(globalThis, { loginItemCalls: calls });
    electronApp.setLoginItemSettings = (settings) => {
      calls.push(settings);
    };
  });
  const state = await page.evaluate(() =>
    window.phoneDoctor.setOpenAtLogin(true),
  );
  expect(state).toBe(false);
  const calls = await app.evaluate(
    () =>
      (globalThis as unknown as { loginItemCalls: unknown[] }).loginItemCalls,
  );
  expect(calls).toEqual([]);
});

test('Data lists the isolated data folder with Show in Finder', async () => {
  const { page, dir } = launched;
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const rows = page.locator('.settings-data .location');
  await expect(rows).toHaveCount(1);
  await expect(rows.locator('.option-path')).toHaveAttribute(
    'title',
    /user-data$/,
  );
  await expect(rows.getByRole('button')).toHaveText('Show in Finder');
  const locations = await page.evaluate(() =>
    window.phoneDoctor.getLocations(),
  );
  expect(locations.map((location) => location.path)).toEqual([
    `${dir}/user-data`,
  ]);
});

test('Show in Finder refuses a path the app does not own', async () => {
  const { page, dir } = launched;
  const results = await page.evaluate(
    (own) =>
      Promise.all(
        ['/etc/passwd', '/Applications', `${own}/..`, own].map((path) =>
          window.phoneDoctor.revealLocation(path),
        ),
      ),
    `${dir}/user-data`,
  );
  expect(results).toEqual([false, false, false, true]);
});

test('topbar right side is language, theme, then GitHub', async () => {
  const { page } = launched;
  const labels = await page
    .locator('header.topbar .topbar-actions > *')
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-role')));
  expect(labels).toEqual(['language', 'theme', 'github']);
});

test('the app follows a dark system appearance', async () => {
  const { page } = launched;
  const look = await page.evaluate(() => ({
    background: getComputedStyle(document.body).backgroundColor,
    scheme: getComputedStyle(document.documentElement).colorScheme,
    theme: document.documentElement.dataset.theme,
  }));
  expect(look).toEqual({
    background: 'rgb(21, 23, 27)',
    scheme: 'dark',
    theme: 'dark',
  });
});

test('the app follows a light system appearance', async () => {
  const started = await launchWithSnapshot(USB_MTP, {
    colorScheme: 'light',
  });
  await expect(started.page.locator('html')).toHaveAttribute(
    'data-theme',
    'light',
  );
  await expect(started.page.locator('body')).toHaveCSS(
    'background-color',
    'rgb(255, 255, 255)',
  );
  await started.app.close();
});

test('Settings tells which phones were tested', async () => {
  const { page } = launched;
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.locator('main')).toContainText('only on Samsung');
});

test('the topbar icon toggles light and dark and remembers the choice', async () => {
  const { page } = launched;
  const toggle = page.locator('.topbar [data-role="theme"]');
  await expect(toggle).toHaveText('');
  await expect(toggle.locator('svg')).toHaveClass(/lucide-sun/);
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
  await expect(page.locator('body')).toHaveCSS(
    'background-color',
    'rgb(255, 255, 255)',
  );
  await expect(toggle.locator('svg')).toHaveClass(/lucide-moon/);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.locator('.topbar [data-role="theme"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('Settings switches the theme and follows the top bar icon', async () => {
  const { page } = launched;
  await openTab(page, 'Settings');
  const card = page.locator('.settings-theme');
  await expect(card.getByLabel('Dark')).toBeChecked();
  await card.getByLabel('Light').check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.locator('.topbar [data-role="theme"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(card.getByLabel('Dark')).toBeChecked();
  await expect(page.locator('main')).not.toContainText('Monokai');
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

test('D switches the theme, Cmd+D does not', async () => {
  const { page } = launched;
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.keyboard.press('d');
  await expect(html).toHaveAttribute('data-theme', 'light');
  await page.keyboard.press('Shift+D');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.keyboard.press('Meta+d');
  await expect(html).toHaveAttribute('data-theme', 'dark');
});

test('D leaves the theme alone in a text field and under the shortcut sheet', async () => {
  const { page } = launched;
  const html = page.locator('html');
  await page.evaluate(() => {
    const field = document.createElement('input');
    document.body.append(field);
    field.focus();
  });
  await page.keyboard.press('d');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.evaluate(() => {
    document.querySelector('body > input')?.remove();
  });
  await page.keyboard.press('?');
  const sheet = page.locator('dialog.shortcut-sheet');
  await expect(sheet).toContainText('Switch between light and dark');
  await page.keyboard.press('d');
  await expect(html).toHaveAttribute('data-theme', 'dark');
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

test('overview has no screen lock field', async () => {
  await expect(launched.page.locator('main')).not.toContainText('Screen lock');
});

test('overview shows the verdict and a requires ADB hint on Model', async () => {
  const { page } = launched;
  await expect(page.locator('.verdict-card')).toContainText('Possible');
  const model = page.locator('.field', { hasText: 'Model' });
  await expect(model).toContainText('requires ADB');
});

test.describe('Overview phone card', () => {
  async function overviewFor(vendorId: number): Promise<Launched> {
    const device = { ...USB_MTP.state.device, vendorId };
    const started = await launchWithSnapshot({
      ...USB_MTP,
      state: { ...USB_MTP.state, device },
    });
    await started.page.evaluate(() => {
      localStorage.setItem('phone-doctor:lang', 'en');
    });
    await started.page.reload();
    return started;
  }

  test('shows real storage from MTP and no warning on Samsung', async () => {
    const started = await overviewFor(0x04e8);
    const storage = started.page.locator('.field', { hasText: 'Storage' });
    await expect(storage).toContainText('20.0 GB free of 64.0 GB');
    await expect(storage.locator('.source-tag')).toHaveText('MTP');
    await expect(storage.locator('.source-tag')).toHaveCSS(
      'color',
      'rgb(90, 169, 255)',
    );
    const model = started.page.locator('.field', { hasText: 'Model' });
    await expect(model).toContainText('SM-A515F');
    await expect(model.locator('.source-tag')).toHaveText('MTP');
    await expect(started.page.locator('.tested-note')).toHaveCount(0);
    await started.app.close();
  });

  test('warns that only Samsung has been tested on other makes', async () => {
    const started = await overviewFor(0x2717);
    await expect(started.page.locator('.tested-note')).toContainText(
      'only on Samsung',
    );
    await started.app.close();
  });
});
