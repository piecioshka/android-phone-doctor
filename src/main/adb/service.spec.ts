import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { listCaptures } from './capture';
import { AdbService } from './service';

function fixture(name: string): string {
  return readFileSync(join(__dirname, '__fixtures__', name), 'utf8');
}

function scratch(): string {
  const root = join(process.cwd(), 'tmp', 'adb-spec');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, 'svc-'));
}

function answer(cmd: string): string {
  if (cmd === 'getprop') {
    return fixture('getprop.txt');
  }
  if (cmd === 'dumpsys battery') {
    return fixture('dumpsys-battery.txt');
  }
  if (cmd.startsWith('for f in')) {
    return fixture('battery-sysfs.txt');
  }
  if (cmd === 'dumpsys account') {
    return fixture('dumpsys-account.txt');
  }
  return cmd === 'dumpsys package packages'
    ? fixture('dumpsys-package.txt')
    : '';
}

function setup(
  state: { value: string },
  resolveAdb: () => string | null = () => '/fake/adb',
) {
  const shell = vi.fn((_serial: string, cmd: string) =>
    Promise.resolve({ output: answer(cmd), code: 0, timedOut: false }),
  );
  const devices = vi.fn(() =>
    Promise.resolve(
      state.value === 'none' ? [] : [{ serial: 'AB12', state: state.value }],
    ),
  );
  const capturesDir = join(scratch(), 'captures');
  let minute = 0;
  const service = new AdbService({
    resolveAdb,
    makeClient: () => ({ devices, shell }),
    install: () => Promise.resolve(null),
    capturesDir,
    now: () => new Date(2026, 10, 8, 10, (minute += 1), 0),
  });
  return { service, shell, capturesDir };
}

function fixedDevices(devices: { serial: string; state: string }[]) {
  const shell = vi.fn(() =>
    Promise.resolve({ output: '', code: 0, timedOut: false }),
  );
  const service = new AdbService({
    resolveAdb: () => '/fake/adb',
    makeClient: () => ({ devices: () => Promise.resolve(devices), shell }),
    install: () => Promise.resolve(null),
    capturesDir: join(scratch(), 'captures'),
  });
  return { service, shell };
}

function serialsUsed(
  shell: ReturnType<typeof fixedDevices>['shell'],
): unknown[] {
  return [...new Set(shell.mock.calls.map((call: unknown[]) => call[0]))];
}

describe('AdbService device choice', () => {
  it('prefers a real phone over an emulator listed first', async () => {
    const { service, shell } = fixedDevices([
      { serial: 'emulator-5554', state: 'device' },
      { serial: 'R58M', state: 'device' },
    ]);
    await service.tick();
    expect(serialsUsed(shell)).toEqual(['R58M']);
  });

  it('prefers the phone that is on USB when its serial is known', async () => {
    const { service, shell } = fixedDevices([
      { serial: 'OTHER', state: 'device' },
      { serial: 'R58M', state: 'device' },
    ]);
    service.setUsbSerial('R58M');
    await service.tick();
    expect(serialsUsed(shell)).toEqual(['R58M']);
  });

  it('still uses an emulator when it is the only device', async () => {
    const { service, shell } = fixedDevices([
      { serial: 'emulator-5554', state: 'device' },
    ]);
    await service.tick();
    expect(serialsUsed(shell)).toEqual(['emulator-5554']);
  });
});

describe('AdbService install', () => {
  function installing(install: () => Promise<string | null>) {
    return new AdbService({
      resolveAdb: () => null,
      makeClient: () => {
        throw new Error('should not be built');
      },
      install,
      capturesDir: join(scratch(), 'captures'),
    });
  }

  it('clears installing when the download fails by throwing', async () => {
    const service = installing(() => Promise.reject(new Error('hung')));
    await expect(service.install()).resolves.toBe(false);
    expect(service.state().installing).toBe(false);
  });

  it('runs one download for overlapping requests', async () => {
    const install = vi.fn(() => Promise.resolve(null));
    const service = installing(install);
    await Promise.all([service.install(), service.install()]);
    expect(install).toHaveBeenCalledTimes(1);
    await service.install();
    expect(install).toHaveBeenCalledTimes(2);
  });
});

describe('AdbService last known values', () => {
  it('keeps what it read after the phone vanishes, with the reading time', async () => {
    const state = { value: 'device' };
    const { service } = setup(state);
    await service.tick();
    state.value = 'none';
    await service.tick();

    const { lastKnown, props, battery, accounts } = service.state();
    expect([props, battery, accounts]).toEqual([null, null, null]);
    expect(lastKnown?.serial).toBe('AB12');
    expect(lastKnown?.props?.model).toBe('SM-A546B');
    expect(lastKnown?.battery?.level).toBe(87);
    expect(lastKnown?.accounts).toHaveLength(3);
    expect(lastKnown?.readAt).toBeGreaterThan(0);
  });

  it('keeps them when the phone dies halfway through a reading', async () => {
    const state = { value: 'device' };
    const { service, shell } = setup(state);
    await service.tick();
    state.value = 'none';
    await service.tick();

    state.value = 'device';
    shell.mockImplementation(() =>
      Promise.resolve({
        output: "error: device 'AB12' not found",
        code: 1,
        timedOut: false,
      }),
    );
    await service.tick();
    state.value = 'none';
    await service.tick();

    const { lastKnown } = service.state();
    expect(lastKnown?.battery?.level).toBe(87);
    expect(lastKnown?.props?.model).toBe('SM-A546B');
    expect(lastKnown?.accounts).toHaveLength(3);
  });

  it('keeps them when adb itself is gone', async () => {
    const path: { value: string | null } = { value: '/fake/adb' };
    const { service } = setup({ value: 'device' }, () => path.value);
    await service.tick();
    path.value = null;
    await service.tick();

    expect(service.state().availability).toBe('no-adb');
    expect(service.state().lastKnown?.serial).toBe('AB12');
  });

  it('never shows the values of another phone', async () => {
    const state = { value: 'device' };
    const { service } = setup(state);
    await service.tick();
    state.value = 'none';
    await service.tick();

    service.setUsbSerial('SOMEONE-ELSE');
    expect(service.state().lastKnown).toBeNull();

    service.setUsbSerial('AB12');
    expect(service.state().lastKnown?.serial).toBe('AB12');
  });

  it('lists every identifier it has seen for the report', async () => {
    const state = { value: 'device' };
    const { service } = setup(state);
    await service.tick();
    state.value = 'none';
    await service.tick();
    service.setUsbSerial('SOMEONE-ELSE');

    expect(service.knownIdentifiers()).toContain('AB12');
    expect(service.knownIdentifiers().length).toBeGreaterThan(1);
  });
});

describe('AdbService', () => {
  it('captures once per connection and loads the phone facts', async () => {
    const state = { value: 'device' };
    const { service } = setup(state);
    await service.tick();
    const loaded = service.state();
    expect(loaded.availability).toBe('ready');
    expect(loaded.captureStatus).toBe('done');
    expect(loaded.props).toEqual({
      manufacturer: 'samsung',
      model: 'SM-A546B',
      android: '15',
    });
    expect(loaded.battery?.level).toBe(87);
    expect(loaded.accounts).toHaveLength(3);
    expect(loaded.apps).toHaveLength(3);
  });

  it('does not capture twice on the same connection', async () => {
    const { service, shell, capturesDir } = setup({ value: 'device' });
    await service.tick();
    const calls = shell.mock.calls.length;

    await service.tick();
    expect(shell.mock.calls.length).toBe(calls);
    expect(listCaptures(capturesDir)).toHaveLength(1);
  });

  it('captures again after the phone vanishes and returns', async () => {
    const state = { value: 'device' };
    const { service, capturesDir } = setup(state);
    await service.tick();
    state.value = 'none';
    await service.tick();
    expect(service.state().availability).toBe('no-device');
    expect(service.state().props).toBeNull();
    state.value = 'device';
    await service.tick();
    expect(listCaptures(capturesDir)).toHaveLength(2);
  });

  it('shows unauthorized without capturing', async () => {
    const { service, shell } = setup({ value: 'unauthorized' });
    await service.tick();
    expect(service.state().availability).toBe('unauthorized');
    expect(shell).not.toHaveBeenCalled();
  });

  it('shows other states as they are', async () => {
    const { service } = setup({ value: 'offline' });
    await service.tick();
    expect(service.state()).toMatchObject({
      availability: 'other',
      deviceState: 'offline',
    });
  });

  it('reports no adb when none is installed', async () => {
    const service = new AdbService({
      resolveAdb: () => null,
      makeClient: () => {
        throw new Error('should not be built');
      },
      install: () => Promise.resolve(null),
      capturesDir: join(scratch(), 'captures'),
    });
    await service.tick();
    expect(service.state().availability).toBe('no-adb');
  });
});

/** Runs the service with a sample every second and no polling. */
async function sampling(
  service: AdbService,
  run: () => Promise<void>,
): Promise<void> {
  vi.useFakeTimers();
  try {
    service.start(1_000_000, 1000);
    await run();
  } finally {
    service.stop();
    vi.useRealTimers();
  }
}

describe('AdbService battery sampling', () => {
  it('skips a sample while the previous one still runs', async () => {
    const { service, shell } = setup({ value: 'device' });
    await service.tick();
    shell.mockClear();
    const batteryCalls = () =>
      shell.mock.calls.filter(([, cmd]) => cmd === 'dumpsys battery').length;
    let finish = (): void => undefined;
    shell.mockImplementationOnce(
      (_serial, cmd) =>
        new Promise((resolve) => {
          finish = () =>
            resolve({ output: answer(cmd), code: 0, timedOut: false });
        }),
    );

    await sampling(service, async () => {
      await vi.advanceTimersByTimeAsync(3000);
      expect(batteryCalls()).toBe(1);
      finish();
      await vi.advanceTimersByTimeAsync(1000);
      expect(batteryCalls()).toBe(2);
    });
  });

  it('samples again after a failed sample', async () => {
    const { service, shell } = setup({ value: 'device' });
    await service.tick();
    shell.mockClear();
    shell.mockImplementationOnce(() => Promise.reject(new Error('gone')));

    await sampling(service, async () => {
      await vi.advanceTimersByTimeAsync(2000);
      expect(shell).toHaveBeenCalledTimes(3);
    });
  });

  it('drops a sample of a phone swapped for another one meanwhile', async () => {
    const phone = { serial: 'OLD' };
    let finish = (): void => undefined;
    const shell = vi.fn((serial: string, cmd: string) => {
      const output = serial === 'OLD' ? answer(cmd) : '';
      return Promise.resolve({ output, code: 0, timedOut: false });
    });
    const service = new AdbService({
      resolveAdb: () => '/fake/adb',
      makeClient: () => ({
        devices: () =>
          Promise.resolve([{ serial: phone.serial, state: 'device' }]),
        shell,
      }),
      install: () => Promise.resolve(null),
      capturesDir: join(scratch(), 'captures'),
    });
    await service.tick();
    shell.mockImplementationOnce(
      (_serial, cmd) =>
        new Promise((resolve) => {
          finish = () =>
            resolve({ output: answer(cmd), code: 0, timedOut: false });
        }),
    );

    await sampling(service, async () => {
      await vi.advanceTimersByTimeAsync(1000);
      phone.serial = 'NEW';
      await service.tick();
      const before = service.state();
      finish();
      await vi.advanceTimersByTimeAsync(0);
      expect(before.lastKnown?.battery?.level).not.toBe(87);
      expect(service.state()).toEqual(before);
    });
  });
});
