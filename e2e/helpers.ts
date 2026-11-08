import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  _electron as electron,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

const TMP_ROOT = join(process.cwd(), 'tmp', 'e2e');

export function cleanEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== 'ELECTRON_RUN_AS_NODE') {
      env[key] = value;
    }
  }
  return env;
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

export interface Launched {
  app: ElectronApplication;
  page: Page;
}

/** Launches the built app against a fixture snapshot, never real hardware. */
export async function launchWithSnapshot(snapshot: object): Promise<Launched> {
  mkdirSync(TMP_ROOT, { recursive: true });
  const dir = mkdtempSync(join(TMP_ROOT, 'run-'));
  const file = join(dir, 'snapshot.json');
  writeFileSync(file, JSON.stringify(snapshot));
  const app = await electron.launch({
    args: ['.'],
    env: {
      ...cleanEnv(),
      PHONE_DOCTOR_FAKE_SNAPSHOT: file,
      PHONE_DOCTOR_USER_DATA: join(dir, 'user-data'),
    },
  });
  const page = await app.firstWindow();
  return { app, page };
}
