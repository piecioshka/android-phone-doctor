import { describe, expect, it, vi } from 'vitest';
import { HELPER_NAME } from './helper';
import {
  findPhoneHolders,
  parseMtpClaims,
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

  it('keeps the helper among the claims', () => {
    const own = {
      bInterfaceClass: 6,
      UsbExclusiveOwner: 'pid 9, phone-doctor-mtp',
    };
    expect(parseMtpClaims([own])).toEqual(['phone-doctor-mtp']);
    expect(parseMtpOwners([own])).toEqual([]);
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
  /** Claims as the registry reports them, one answer per check; time moves with waits. */
  function deps(answers: string[][]) {
    let call = 0;
    let clock = 0;
    const claims = vi.fn(() => {
      const answer = answers[Math.min(call, answers.length - 1)] ?? [];
      call += 1;
      return Promise.resolve(answer);
    });
    const kill = vi.fn(() => Promise.resolve());
    const wait = (ms: number): Promise<void> => {
      clock += ms;
      return Promise.resolve();
    };
    return { claims, kill, wait, now: () => clock };
  }

  async function settle(): Promise<void> {
    for (let i = 0; i < 400; i += 1) {
      await Promise.resolve();
    }
  }

  it('kills ptpcamerad and reports the phone free', async () => {
    const release = deps([[SYSTEM_SERVICE], [SYSTEM_SERVICE], []]);

    expect(await releasePhone(release)).toBe(true);
    expect(release.kill).toHaveBeenCalledTimes(1);
  });

  it('keeps killing ptpcamerad when it comes back, until the helper has the phone', async () => {
    const release = deps([
      [SYSTEM_SERVICE],
      [SYSTEM_SERVICE],
      [],
      [SYSTEM_SERVICE],
      [],
      [HELPER_NAME],
    ]);

    expect(await releasePhone(release)).toBe(true);
    await settle();

    expect(release.kill).toHaveBeenCalledTimes(2);
    const checks = release.claims.mock.calls.length;
    await settle();
    expect(release.claims.mock.calls.length).toBe(checks);
  });

  it('gives up when ptpcamerad never lets go', async () => {
    const release = deps([[SYSTEM_SERVICE]]);

    expect(await releasePhone(release)).toBe(false);
    expect(release.kill.mock.calls.length).toBeGreaterThan(1);
  });

  it('trusts the registry, not the exit code of killall', async () => {
    const release = deps([[SYSTEM_SERVICE], [SYSTEM_SERVICE], []]);
    release.kill.mockImplementation(() =>
      Promise.reject(new Error('no process found')),
    );

    expect(await releasePhone(release)).toBe(true);
  });

  it('kills nothing when ptpcamerad does not hold the phone', async () => {
    const release = deps([['OpenMTP']]);

    expect(await releasePhone(release)).toBe(false);
    expect(release.kill).not.toHaveBeenCalled();
  });
});
