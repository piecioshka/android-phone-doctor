import { describe, expect, it } from 'vitest';
import { missingRoots } from './known-folders';

const ROOTS = ['Android/media/com.whatsapp', 'DCIM', 'Facebook Messenger'];

describe('missingRoots', () => {
  it('names the roots whose first folder is on no storage', () => {
    expect(missingRoots(ROOTS, { 1: ['DCIM', 'Android'] })).toEqual([
      'Facebook Messenger',
    ]);
  });

  it('looks at every storage', () => {
    expect(
      missingRoots(ROOTS, {
        1: ['DCIM'],
        2: ['Android', 'Facebook Messenger'],
      }),
    ).toEqual([]);
  });

  it('calls nothing missing before a storage was read', () => {
    expect(missingRoots(ROOTS, {})).toEqual([]);
  });
});
