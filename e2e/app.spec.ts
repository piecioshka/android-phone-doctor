import { _electron as electron, expect, test } from '@playwright/test';
import { cleanEnv } from './helpers';

test('window opens with the app name', async () => {
  const app = await electron.launch({ args: ['.'], env: cleanEnv() });
  const page = await app.firstWindow();
  await expect(page.locator('h1')).toHaveText('Android Phone Doctor');
  await app.close();
});
