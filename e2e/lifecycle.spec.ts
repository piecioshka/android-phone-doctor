import { expect, test } from '@playwright/test';
import { launchWithSnapshot, NO_PHONE } from './helpers';

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitUntil(check: () => boolean): Promise<boolean> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (check()) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return check();
}

test('end-to-end runs never show a window', async () => {
  const { app } = await launchWithSnapshot(NO_PHONE);
  const visible = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().some((win) => win.isVisible()),
  );
  await app.close();
  expect(visible).toBe(false);
});

test('closing the window keeps the app alive, quit ends it', async () => {
  const { app } = await launchWithSnapshot(NO_PHONE);
  const pid = app.process().pid;
  expect(pid).toBeDefined();
  if (pid === undefined) {
    return;
  }
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win?.once('close', () => {
      Reflect.set(globalThis, 'windowClosed', true);
    });
    win?.close();
  });
  await expect
    .poll(() => app.evaluate(() => Reflect.get(globalThis, 'windowClosed')))
    .toBe(true);
  // Closing only hides the window, so it still exists and the app keeps running.
  expect(
    await app.evaluate(
      ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
    ),
  ).toBe(1);
  expect(isAlive(pid)).toBe(true);

  await app.evaluate(({ app: electronApp }) => electronApp.quit());
  expect(await waitUntil(() => !isAlive(pid))).toBe(true);
});
