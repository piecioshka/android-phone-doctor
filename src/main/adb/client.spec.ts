import { describe, expect, it, vi } from 'vitest';
import { AdbClient, type ExecFn } from './client';

const OK = { output: '', code: 0, timedOut: false };

describe('AdbClient', () => {
  it('runs shell commands as separate arguments, no Mac-side shell', async () => {
    const exec = vi.fn<ExecFn>(() => Promise.resolve(OK));
    const client = new AdbClient('/opt/adb', exec);
    await client.shell('R58M12345AB', 'dumpsys battery; echo "x"', 5000);
    expect(exec).toHaveBeenCalledWith(
      '/opt/adb',
      ['-s', 'R58M12345AB', 'shell', 'dumpsys battery; echo "x"'],
      5000,
    );
  });

  it('refuses a serial that adb did not print', async () => {
    const exec = vi.fn<ExecFn>(() => Promise.resolve(OK));
    const client = new AdbClient('/opt/adb', exec);
    await expect(client.shell('x; rm -rf /', 'ls', 1000)).rejects.toThrow();
    await expect(client.shell('', 'ls', 1000)).rejects.toThrow();
    expect(exec).not.toHaveBeenCalled();
  });

  it('lists devices and drops odd serials', async () => {
    const exec = vi.fn<ExecFn>(() =>
      Promise.resolve({
        ...OK,
        output: 'List of devices attached\nAB12\tdevice\nbad;serial\tdevice\n',
      }),
    );
    const client = new AdbClient('/opt/adb', exec);
    await expect(client.devices()).resolves.toEqual([
      { serial: 'AB12', state: 'device' },
    ]);
  });
});
