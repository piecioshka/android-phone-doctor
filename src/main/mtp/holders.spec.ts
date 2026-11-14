import { describe, expect, it, vi } from 'vitest';
import {
  findPhoneHolders,
  parseMtpOwners,
  releasePhone,
  SYSTEM_SERVICE,
} from './holders';

const PHONE_MTP = {
  IORegistryEntryName: 'MTP',
  bInterfaceClass: 6,
  'USB Product Name': 'SAMSUNG_Android',
  UsbExclusiveOwner: 'pid 1159, ptpcamerad',
};

describe('parseMtpOwners', () => {
  it('names the process that claimed the MTP interface', () => {
    expect(parseMtpOwners([PHONE_MTP])).toEqual(['ptpcamerad']);
  });

  it('recognizes a vendor-class interface by its MTP name', () => {
    const vendor = {
      IORegistryEntryName: 'IOUSBHostInterface',
      bInterfaceClass: 255,
      'USB Interface Name': 'MTP',
      UsbExclusiveOwner: 'pid 42, Android File Transfer Agent',
    };
    expect(parseMtpOwners([vendor])).toEqual(['Android File Transfer Agent']);
  });

  it('ignores cameras, hubs, kernel drivers and its own helper', () => {
    const entries = [
      { bInterfaceClass: 14, UsbExclusiveOwner: 'pid 554, UVCAssistant' },
      { bInterfaceClass: 9, UsbExclusiveOwner: 'AppleUSB20Hub' },
      { bInterfaceClass: 6, UsbExclusiveOwner: 'AppleUSBHostDriver' },
      { bInterfaceClass: 6, UsbExclusiveOwner: 'pid 9, phone-doctor-mtp' },
      { bInterfaceClass: 6 },
      null,
      'text',
    ];
    expect(parseMtpOwners(entries)).toEqual([]);
  });

  it('lists every owner once', () => {
    expect(parseMtpOwners([PHONE_MTP, PHONE_MTP])).toEqual(['ptpcamerad']);
  });
});

describe('findPhoneHolders', () => {
  it('trusts the registry and does not look at running apps', async () => {
    const running = vi.fn(() => Promise.resolve(['OpenMTP']));
    const holders = await findPhoneHolders({
      owners: () => Promise.resolve(['ptpcamerad']),
      running,
    });

    expect(holders).toEqual(['ptpcamerad']);
    expect(running).not.toHaveBeenCalled();
  });

  it('falls back to running apps when the registry names nobody', async () => {
    const holders = await findPhoneHolders({
      owners: () => Promise.resolve([]),
      running: () => Promise.resolve(['OpenMTP']),
    });

    expect(holders).toEqual(['OpenMTP']);
  });
});

describe('releasePhone', () => {
  it('stops ptpcamerad while it holds the phone', async () => {
    const stop = vi.fn(() => Promise.resolve());
    const released = await releasePhone({
      owners: () => Promise.resolve([SYSTEM_SERVICE]),
      stop,
    });

    expect(released).toBe(true);
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('stops nothing when ptpcamerad does not hold the phone', async () => {
    const stop = vi.fn(() => Promise.resolve());
    const released = await releasePhone({
      owners: () => Promise.resolve(['OpenMTP']),
      stop,
    });

    expect(released).toBe(false);
    expect(stop).not.toHaveBeenCalled();
  });

  it('reports a failed stop', async () => {
    const released = await releasePhone({
      owners: () => Promise.resolve([SYSTEM_SERVICE]),
      stop: () => Promise.reject(new Error('no process found')),
    });

    expect(released).toBe(false);
  });
});
