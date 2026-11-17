import { describe, expect, it } from 'vitest';
import type { CopyJobState } from '../../shared/files';
import type { PortSnapshot } from '../../shared/types';
import { translate, type Translate } from '../i18n';
import { phoneStatus } from './phone-status';

const pl: Translate = (key, params) => translate('pl', key, params);

function usb(vendorId: number, mtpAvailable: boolean): PortSnapshot {
  return {
    state: {
      kind: 'usb',
      port: null,
      device: {
        vendorId,
        productId: 1,
        name: 'Some_Android',
        modeKey: 'mode.mtp',
        interfaces: [],
        adbEnabled: false,
        mtpAvailable,
      },
    },
    ports: [],
    observedAt: 1,
  };
}

function controllerOnly(vendorId: number): PortSnapshot {
  return {
    state: { kind: 'controller-only', port: 'p', vendorId, productId: 1 },
    ports: [],
    observedAt: 1,
  };
}

function job(status: CopyJobState['status']): CopyJobState {
  return {
    status,
    total: 0,
    copied: 0,
    skipped: 0,
    failed: [],
    current: null,
    destination: '/tmp/x',
    detail: null,
  };
}

describe('phoneStatus', () => {
  it('names the maker and says that file transfer is on', () => {
    expect(phoneStatus(usb(0x04e8, true), null, null, pl)).toBe(
      'Telefon Samsung podłączony przez USB, przesyłanie plików włączone',
    );
  });

  it('falls back to the name the phone reports', () => {
    expect(phoneStatus(usb(0xffff, true), null, null, pl)).toContain(
      'Telefon Some_Android podłączony',
    );
  });

  it('says that a charging-only phone has file transfer off', () => {
    expect(phoneStatus(usb(0x04e8, false), null, null, pl)).toContain(
      'przesyłanie plików wyłączone',
    );
  });

  it('says that the phone still has to allow file access', () => {
    expect(
      phoneStatus(usb(0x04e8, true), job('needs-unlock'), null, pl),
    ).toContain('czeka na zgodę na dostęp do plików');
    expect(phoneStatus(usb(0x04e8, true), job('running'), null, pl)).toContain(
      'przesyłanie plików włączone',
    );
  });

  it('adds the model the phone gave over MTP', () => {
    expect(phoneStatus(usb(0x04e8, true), null, 'SM-A515F', pl)).toBe(
      'Telefon Samsung SM-A515F podłączony przez USB, przesyłanie plików włączone',
    );
    expect(
      phoneStatus(usb(0x18d1, true), null, 'Google Pixel 8', pl),
    ).toContain('Telefon Google Pixel 8 podłączony');
    expect(phoneStatus(usb(0xffff, true), null, 'Fairphone 5', pl)).toContain(
      'Telefon Fairphone 5 podłączony',
    );
  });

  it('names the phone a port sees without a data connection', () => {
    const controller = controllerOnly(0x04e8);
    expect(phoneStatus(controller, null, 'SM-A515F', pl)).toBe(
      'Port widzi telefon Samsung SM-A515F, bez połączenia danych',
    );
    expect(phoneStatus(controller, null, null, pl)).toBe(
      'Port widzi telefon Samsung, bez połączenia danych',
    );
    const unknownMaker = controllerOnly(0xffff);
    expect(phoneStatus(unknownMaker, null, null, pl)).toBe(
      'Port widzi urządzenie, bez połączenia danych',
    );
  });

  it('keeps the short texts without a phone on USB', () => {
    expect(phoneStatus(null, null, null, pl)).toBe('Brak telefonu');
    expect(
      phoneStatus(
        {
          state: { kind: 'unknown-device', port: 'p' },
          ports: [],
          observedAt: 1,
        },
        null,
        null,
        pl,
      ),
    ).toBe('Nieznane urządzenie');
  });
});
