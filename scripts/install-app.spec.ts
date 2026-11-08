import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installApp, swapApp } from './install-app.mjs';

interface FakeOptions {
  steps: string[];
  buildFails?: boolean;
}

function fakeOps({ steps, buildFails = false }: FakeOptions) {
  return {
    build: async () => {
      steps.push('build');
      if (buildFails) {
        throw new Error('build failed');
      }
    },
    quit: async () => {
      steps.push('quit');
    },
    copyNew: async () => {
      steps.push('copy-new');
    },
    swap: async () => {
      steps.push('swap');
    },
  };
}

describe('installApp', () => {
  it('never touches the installed app when the build fails', async () => {
    const steps: string[] = [];
    await expect(
      installApp(fakeOps({ steps, buildFails: true })),
    ).rejects.toThrow();
    expect(steps).toEqual(['build']);
  });

  it('quits, then swaps the app in', async () => {
    const steps: string[] = [];
    await installApp(fakeOps({ steps }));
    expect(steps).toEqual(['build', 'quit', 'copy-new', 'swap']);
  });
});

describe('swapApp', () => {
  let dir = '';
  const exists = (path: string) =>
    access(path).then(
      () => true,
      () => false,
    );

  async function makeApp(path: string, marker: string) {
    await mkdir(path, { recursive: true });
    await writeFile(join(path, 'marker'), marker);
  }

  beforeEach(async () => {
    await mkdir('tmp', { recursive: true });
    dir = await mkdtemp(join('tmp', 'swap-test-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('leaves only the new app on success', async () => {
    const paths = {
      target: join(dir, 'App.app'),
      staging: join(dir, '.App.new.app'),
      old: join(dir, '.App.old.app'),
    };
    await makeApp(paths.target, 'old');
    await makeApp(paths.staging, 'new');
    await makeApp(paths.old, 'stale');
    await swapApp(paths, { rename, rm, exists });
    expect(await readFile(join(paths.target, 'marker'), 'utf8')).toBe('new');
    expect(await exists(paths.staging)).toBe(false);
    expect(await exists(paths.old)).toBe(false);
  });

  it('restores the old app when renaming the staged app fails', async () => {
    const paths = {
      target: join(dir, 'App.app'),
      staging: join(dir, '.App.new.app'),
      old: join(dir, '.App.old.app'),
    };
    await makeApp(paths.target, 'old');
    await makeApp(paths.staging, 'new');
    const failingRename = async (from: string, to: string) => {
      if (from === paths.staging) {
        throw new Error('rename failed');
      }
      await rename(from, to);
    };
    await expect(
      swapApp(paths, { rename: failingRename, rm, exists }),
    ).rejects.toThrow('rename failed');
    expect(await readFile(join(paths.target, 'marker'), 'utf8')).toBe('old');
    expect(await exists(paths.old)).toBe(false);
  });
});
