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
  /** Owners as the registry reports them, one answer per call. */
  function deps(answers: string[][], stop = vi.fn(() => Promise.resolve())) {
    let call = 0;
    const owners = vi.fn(() => {
      const answer = answers[Math.min(call, answers.length - 1)] ?? [];
      call += 1;
      return Promise.resolve(answer);
    });
    return {
      owners,
      stop,
      disable: vi.fn(() => Promise.resolve()),
      enable: vi.fn(),
      wait: () => Promise.resolve(),
    };
  }

  it('disables the service before stopping it, and keeps it disabled', async () => {
    const release = deps([[SYSTEM_SERVICE], []]);
    release.stop.mockImplementation(() => {
      expect(release.disable).toHaveBeenCalled();
      return Promise.resolve();
    });

    expect(await releasePhone(release)).toBe(true);
    expect(release.stop.mock.calls).toEqual([['TERM']]);
    expect(release.enable).not.toHaveBeenCalled();
  });

  it('follows with SIGKILL when ptpcamerad shrugs off SIGTERM', async () => {
    const release = deps([[SYSTEM_SERVICE], [SYSTEM_SERVICE], []]);

    expect(await releasePhone(release)).toBe(true);
    expect(release.stop.mock.calls).toEqual([['TERM'], ['KILL']]);
  });

  it('reports failure while the registry still shows ptpcamerad', async () => {
    const release = deps([[SYSTEM_SERVICE]]);

    expect(await releasePhone(release)).toBe(false);
    expect(release.stop).toHaveBeenCalledTimes(2);
    expect(release.enable).toHaveBeenCalledTimes(1);
  });

  it('trusts the registry, not the exit code of killall', async () => {
    const stop = vi.fn(() => Promise.reject(new Error('no process found')));
    const release = deps([[SYSTEM_SERVICE], []], stop);

    expect(await releasePhone(release)).toBe(true);
  });

  it('stops nothing when ptpcamerad does not hold the phone', async () => {
    const release = deps([['OpenMTP']]);

    expect(await releasePhone(release)).toBe(false);
    expect(release.stop).not.toHaveBeenCalled();
    expect(release.disable).not.toHaveBeenCalled();
  });
});
