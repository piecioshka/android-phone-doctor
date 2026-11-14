import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { pl } from '../i18n/pl';
import { translate, type Translate } from '../i18n';
import { busyMessage, holdsSystemService } from './busy-message';

const t: Translate = (key, params) => translate('en', key, params);

describe('busyMessage', () => {
  it('never states that a running program holds the phone', () => {
    const text = busyMessage('Image Capture', t);
    expect(text).toContain('may be holding the phone');
    expect(text).toContain('Image Capture');
  });

  it('points to the release button for ptpcamerad, not to closing apps', () => {
    const text = busyMessage('ptpcamerad', t);
    expect(text).toContain('macOS camera service');
    expect(text).toContain('Release the phone');
    expect(text).not.toContain('Close them');
    expect(text).not.toContain('Photos');
  });

  it('keeps naming the others next to ptpcamerad', () => {
    const text = busyMessage('ptpcamerad, OpenMTP', t);
    expect(text).toContain('OpenMTP');
    expect(text).toContain('macOS camera service');
  });

  it('offers the release only when ptpcamerad is among the holders', () => {
    expect(holdsSystemService('ptpcamerad')).toBe(true);
    expect(holdsSystemService('OpenMTP, ptpcamerad')).toBe(true);
    expect(holdsSystemService('Image Capture')).toBe(false);
    expect(holdsSystemService(null)).toBe(false);
  });

  it('words the unknown case as a possibility too', () => {
    expect(busyMessage(null, t)).toContain('may be');
  });

  it('is hedged in Polish as well', () => {
    expect(pl['error.busy']).toContain('mogą');
    expect(en['job.status.busy']).toContain('may');
  });
});
