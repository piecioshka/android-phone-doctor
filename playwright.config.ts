import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: 'list',
  timeout: 30_000,
  // The adb tests start about 25 processes in a row, which takes over 5 s on a busy machine.
  expect: { timeout: 20_000 },
});
