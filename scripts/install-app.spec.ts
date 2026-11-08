import { describe, expect, it } from 'vitest';
import { installApp } from './install-app.mjs';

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
