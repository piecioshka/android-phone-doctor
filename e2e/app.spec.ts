import { expect, test } from '@playwright/test';
import { CONTROLLER_ONLY, launchWithSnapshot } from './helpers';

test('window opens with the app name', async () => {
  const { app, page } = await launchWithSnapshot(CONTROLLER_ONLY);
  await expect(page.locator('h1')).toHaveText('Android Phone Doctor');
  await app.close();
});
