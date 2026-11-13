import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  _electron as electron,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

const TMP_ROOT = join(process.cwd(), 'tmp', 'e2e');
const FAKE_HELPER = join(process.cwd(), 'e2e', 'fake-helper.mjs');

/** The environment for the app, with a helper that can never reach a phone. */
export function cleanEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== 'ELECTRON_RUN_AS_NODE') {
      env[key] = value;
    }
  }
  return {
    ...env,
    PHONE_DOCTOR_HELPER: FAKE_HELPER,
    PHONE_DOCTOR_HEADLESS: '1',
  };
}

export const CONTROLLER_ONLY = {
  state: {
    kind: 'controller-only',
    port: 'Port-USB-C@1',
    vendorId: 0x04e8,
    productId: 0x6860,
  },
  ports: [
    {
      name: 'Port-USB-C@1',
      connected: true,
      vendorId: 0x04e8,
      productId: 0x6860,
      cableVendorId: null,
      usbActive: false,
      authorization: null,
      accessoryProfile: null,
      promptPending: false,
      connectionCount: 1,
    },
  ],
  observedAt: 1,
};

export const USB_MTP = {
  state: {
    kind: 'usb',
    port: 'Port-USB-C@1',
    device: {
      vendorId: 0x04e8,
      productId: 0x6860,
      name: 'Phone',
      modeKey: 'mode.android',
      interfaces: [],
      adbEnabled: false,
      mtpAvailable: true,
    },
  },
  ports: [],
  observedAt: 2,
};

export const NO_PHONE = {
  state: { kind: 'none' },
  ports: [],
  observedAt: 3,
};

export interface Launched {
  app: ElectronApplication;
  page: Page;
  /** Per-run scratch folder. */
  dir: string;
  snapshotFile: string;
}

export interface FakeHelperLaunch extends Launched {
  /** Folder the fake helper uses for its own bookkeeping. */
  scratch: string;
}

export interface LaunchOptions {
  /** Extra environment for the app, such as the fake helper settings. */
  env?: Record<string, string>;
  /** The system appearance the app sees; dark unless a test says otherwise. */
  colorScheme?: 'light' | 'dark';
}

/** Launches the built app against a fixture snapshot, never real hardware. */
export async function launchWithSnapshot(
  snapshot: object,
  options: LaunchOptions = {},
): Promise<Launched> {
  mkdirSync(TMP_ROOT, { recursive: true });
  const dir = mkdtempSync(join(TMP_ROOT, 'run-'));
  const snapshotFile = join(dir, 'snapshot.json');
  writeFileSync(snapshotFile, JSON.stringify(snapshot));
  const app = await electron.launch({
    args: ['.'],
    colorScheme: options.colorScheme ?? 'dark',
    env: {
      ...cleanEnv(),
      PHONE_DOCTOR_FAKE_SNAPSHOT: snapshotFile,
      PHONE_DOCTOR_USER_DATA: join(dir, 'user-data'),
      ...options.env,
    },
  });
  const page = await app.firstWindow();
  return { app, page, dir, snapshotFile };
}

/** Writes a new snapshot; the app notices the change and treats it as live. */
export function setSnapshot(launched: Launched, snapshot: object): void {
  writeFileSync(launched.snapshotFile, JSON.stringify(snapshot));
}

/** Launches with the fake helper in the given mode. */
export async function launchWithFakeHelper(
  mode: 'normal' | 'busy' | 'drop' | 'empty',
  extra: Record<string, string> = {},
): Promise<FakeHelperLaunch> {
  mkdirSync(TMP_ROOT, { recursive: true });
  const scratch = mkdtempSync(join(TMP_ROOT, 'helper-'));
  const launched = await launchWithSnapshot(USB_MTP, {
    env: {
      FAKE_HELPER_MODE: mode,
      FAKE_HELPER_DIR: scratch,
      ...extra,
    },
  });
  return { ...launched, scratch };
}

/** Clicks and reports the dialog state on the very next frame. */
export function firstFrameOfDialog(
  page: Page,
  button: string,
  dialog: string,
): Promise<{ open: boolean; backdrop: string }> {
  return page.evaluate(
    async ([buttonSelector, dialogSelector]) => {
      document.querySelector<HTMLElement>(buttonSelector ?? '')?.click();
      await new Promise(requestAnimationFrame);
      const el = document.querySelector<HTMLDialogElement>(
        dialogSelector ?? '',
      );
      return {
        open: el?.open === true,
        backdrop: el ? getComputedStyle(el, '::backdrop').backgroundColor : '',
      };
    },
    [button, dialog],
  );
}

/** Switches to English and opens a tab by its English name. */
export async function openTab(page: Page, name: string): Promise<void> {
  await page.evaluate(() => {
    localStorage.setItem('phone-doctor:lang', 'en');
  });
  await page.reload();
  await page.getByRole('button', { name, exact: true }).click();
}
