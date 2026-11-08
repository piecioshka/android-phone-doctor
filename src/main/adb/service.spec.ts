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

function setup(state: { value: string }) {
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
    resolveAdb: () => '/fake/adb',
    makeClient: () => ({ devices, shell }),
    install: () => Promise.resolve(null),
    capturesDir,
    now: () => new Date(2026, 10, 8, 10, (minute += 1), 0),
  });
  return { service, shell, capturesDir };
}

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
