import { describe, expect, it } from 'vitest';
import type { CopyJobState } from '../../shared/files';
import type { PortSnapshot } from '../../shared/types';
import { translate, type Translate } from '../i18n';
import { phoneStatus } from './phone-status';

const pl: Translate = (key, params) => translate('pl', key, params);

function usb(
  vendorId: number,
  mtpAvailable: boolean,
  adbEnabled = false,
): PortSnapshot {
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
        adbEnabled,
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
    expect(
      phoneStatus(
        { snapshot: usb(0x04e8, true), job: null, model: null, adb: null },
        pl,
      ),
    ).toBe(
      'Telefon Samsung podłączony przez USB, przesyłanie plików włączone, debugowanie USB wyłączone',
    );
  });

  it('falls back to the name the phone reports', () => {
    expect(
      phoneStatus(
        { snapshot: usb(0xffff, true), job: null, model: null, adb: null },
        pl,
      ),
    ).toContain('Telefon Some_Android podłączony');
  });

  it('says that a charging-only phone has file transfer off', () => {
    expect(
      phoneStatus(
        { snapshot: usb(0x04e8, false), job: null, model: null, adb: null },
        pl,
      ),
    ).toContain('przesyłanie plików wyłączone');
  });

  it('says that the phone still has to allow file access', () => {
    expect(
      phoneStatus(
        {
          snapshot: usb(0x04e8, true),
          job: job('needs-unlock'),
          model: null,
          adb: null,
        },
        pl,
      ),
    ).toContain('czeka na zgodę na dostęp do plików');
    expect(
      phoneStatus(
        {
          snapshot: usb(0x04e8, true),
          job: job('running'),
          model: null,
          adb: null,
        },
        pl,
      ),
    ).toContain('przesyłanie plików włączone');
  });

  it('adds the model the phone gave over MTP', () => {
    expect(
      phoneStatus(
        {
          snapshot: usb(0x04e8, true),
          job: null,
          model: 'SM-A515F',
          adb: null,
        },
        pl,
      ),
    ).toBe(
      'Telefon Samsung SM-A515F podłączony przez USB, przesyłanie plików włączone, debugowanie USB wyłączone',
    );
    expect(
      phoneStatus(
        {
          snapshot: usb(0x18d1, true),
          job: null,
          model: 'Google Pixel 8',
          adb: null,
        },
        pl,
      ),
    ).toContain('Telefon Google Pixel 8 podłączony');
    expect(
      phoneStatus(
        {
          snapshot: usb(0xffff, true),
          job: null,
          model: 'Fairphone 5',
          adb: null,
        },
        pl,
      ),
    ).toContain('Telefon Fairphone 5 podłączony');
  });

  it('names the phone a port sees without a data connection', () => {
    const controller = controllerOnly(0x04e8);
    expect(
      phoneStatus(
        { snapshot: controller, job: null, model: 'SM-A515F', adb: null },
        pl,
      ),
    ).toBe('Port widzi telefon Samsung SM-A515F, bez połączenia danych');
    expect(
      phoneStatus(
        { snapshot: controller, job: null, model: null, adb: null },
        pl,
      ),
    ).toBe('Port widzi telefon Samsung, bez połączenia danych');
    const unknownMaker = controllerOnly(0xffff);
    expect(
      phoneStatus(
        { snapshot: unknownMaker, job: null, model: null, adb: null },
        pl,
      ),
    ).toBe('Port widzi urządzenie, bez połączenia danych');
  });

  it('says whether USB debugging is on and allowed', () => {
    const phone = usb(0x04e8, true, true);
    const status = (adb: 'ready' | 'unauthorized' | 'no-adb'): string =>
      phoneStatus({ snapshot: phone, job: null, model: null, adb }, pl);
    expect(status('ready')).toContain('debugowanie USB włączone');
    expect(status('no-adb')).toContain('debugowanie USB włączone');
    expect(status('unauthorized')).toContain(
      'debugowanie USB czeka na zgodę na telefonie',
    );
  });

  it('keeps the short texts without a phone on USB', () => {
    expect(
      phoneStatus({ snapshot: null, job: null, model: null, adb: null }, pl),
    ).toBe('Brak telefonu');
    expect(
      phoneStatus(
        {
          snapshot: {
            state: { kind: 'unknown-device', port: 'p' },
            ports: [],
            observedAt: 1,
          },
          job: null,
          model: null,
          adb: null,
        },
        pl,
      ),
    ).toBe('Nieznane urządzenie');
  });
});
