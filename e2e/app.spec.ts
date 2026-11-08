import { _electron as electron, expect, test } from '@playwright/test';

function cleanEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== 'ELECTRON_RUN_AS_NODE') {
      env[key] = value;
    }
  }
  return env;
}

test('window opens with the app name', async () => {
  const app = await electron.launch({ args: ['.'], env: cleanEnv() });
  const page = await app.firstWindow();
  await expect(page.locator('h1')).toHaveText('Phone Doctor');
  await app.close();
});
