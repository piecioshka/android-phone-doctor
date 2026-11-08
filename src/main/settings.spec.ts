import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SettingsStore } from './settings';

function scratch(): string {
  const root = join(process.cwd(), 'tmp', 'settings-spec');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, 'run-'));
}

describe('SettingsStore', () => {
  it('starts with the defaults', () => {
    const store = new SettingsStore({ path: join(scratch(), 's.json') });
    expect(store.get()).toEqual({ destination: null, defaultAction: 'copy' });
  });

  it('falls back to the defaults when the file is corrupt', () => {
    const path = join(scratch(), 's.json');
    writeFileSync(path, '{not json');
    expect(new SettingsStore({ path }).get()).toEqual({
      destination: null,
      defaultAction: 'copy',
    });
  });

  it('ignores fields of the wrong type', () => {
    const path = join(scratch(), 's.json');
    writeFileSync(path, JSON.stringify({ destination: 5, defaultAction: 'x' }));
    expect(new SettingsStore({ path }).get()).toEqual({
      destination: null,
      defaultAction: 'copy',
    });
  });

  it('coerces move to copy while Move is disabled', () => {
    const path = join(scratch(), 's.json');
    writeFileSync(path, JSON.stringify({ defaultAction: 'move' }));
    expect(
      new SettingsStore({ path, moveEnabled: false }).get().defaultAction,
    ).toBe('copy');
    const store = new SettingsStore({ path, moveEnabled: false });
    store.update({ defaultAction: 'move' });
    expect(store.get().defaultAction).toBe('copy');
  });

  it('keeps move when Move is enabled', () => {
    const store = new SettingsStore({
      path: join(scratch(), 's.json'),
      moveEnabled: true,
    });
    store.update({ defaultAction: 'move' });
    expect(store.get().defaultAction).toBe('move');
  });

  it('persists the destination across restarts', () => {
    const dir = scratch();
    const path = join(dir, 's.json');
    const target = join(dir, 'photos');
    mkdirSync(target);
    new SettingsStore({ path }).update({ destination: target });
    expect(new SettingsStore({ path }).get().destination).toBe(target);
  });

  it('falls back to the default when the destination no longer exists', () => {
    const dir = scratch();
    const path = join(dir, 's.json');
    new SettingsStore({ path }).update({ destination: join(dir, 'gone') });
    expect(new SettingsStore({ path }).get().destination).toBeNull();
  });
});
