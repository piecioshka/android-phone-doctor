import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { pl } from '../i18n/pl';
import { translate, type Translate } from '../i18n';
import { busyMessage } from './busy-message';

const t: Translate = (key, params) => translate('en', key, params);

describe('busyMessage', () => {
  it('never states that a running program holds the phone', () => {
    const text = busyMessage('Image Capture', t);
    expect(text).toContain('may be holding the phone');
    expect(text).toContain('Image Capture');
  });

  it('explains that ptpcamerad cannot simply be closed', () => {
    const text = busyMessage('ptpcamerad', t);
    expect(text).toContain('macOS system service');
    expect(text).toContain('Image Capture and Photos');
    expect(text).toContain('reconnect the cable');
    expect(text).not.toContain('Close them');
  });

  it('keeps naming the others next to ptpcamerad', () => {
    const text = busyMessage('ptpcamerad, OpenMTP', t);
    expect(text).toContain('OpenMTP');
    expect(text).toContain('macOS system service');
  });

  it('words the unknown case as a possibility too', () => {
    expect(busyMessage(null, t)).toContain('may be');
  });

  it('is hedged in Polish as well', () => {
    expect(pl['error.busy']).toContain('mogą');
    expect(en['job.status.busy']).toContain('may');
  });
});
