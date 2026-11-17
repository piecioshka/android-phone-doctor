import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PhoneState } from '../shared/types';
import { PhoneModels } from './phone-models';

let folder: string;
let path: string;

function usb(serial: string, productId = 0x6860): PhoneState {
  return {
    kind: 'usb',
    port: null,
    device: {
      vendorId: 0x04e8,
      productId,
      name: 'SAMSUNG_Android',
      modeKey: 'mode.mtp',
      interfaces: [],
      adbEnabled: false,
      mtpAvailable: true,
      serial,
    },
  };
}

const CONTROLLER: PhoneState = {
  kind: 'controller-only',
  port: 'Port-USB-C@1',
  vendorId: 0x04e8,
  productId: 0x6860,
};

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'phone-doctor-models-'));
  path = join(folder, 'nested', 'phone-models.json');
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

describe('PhoneModels', () => {
  it('remembers the model of a phone across app starts', () => {
    const models = new PhoneModels(path);
    expect(models.get(usb('A'))).toBeNull();
    expect(models.learn(usb('A'), ' SM-A515F ')).toBe(true);
    expect(models.learn(usb('A'), 'SM-A515F')).toBe(false);
    expect(new PhoneModels(path).get(usb('A'))).toBe('SM-A515F');
  });

  it('keeps two phones of one make apart', () => {
    const models = new PhoneModels(path);
    models.learn(usb('A'), 'SM-A515F');
    expect(models.get(usb('B', 0x1234))).toBeNull();
  });

  it('names a phone the port sees without a USB connection', () => {
    const models = new PhoneModels(path);
    models.learn(usb('A'), 'SM-A515F');
    expect(models.get(CONTROLLER)).toBe('SM-A515F');
    expect(models.get({ kind: 'none' })).toBeNull();
  });

  it('learns nothing from an empty name or without a USB device', () => {
    const models = new PhoneModels(path);
    expect(models.learn(usb('A'), '  ')).toBe(false);
    expect(models.learn(CONTROLLER, 'SM-A515F')).toBe(false);
    expect(models.get(CONTROLLER)).toBeNull();
  });
});
