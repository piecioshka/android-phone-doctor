import { describe, expect, it } from 'vitest';
import { noticeText } from './notice.mjs';

describe('noticeText', () => {
  it('names the versions it was given', () => {
    const text = noticeText({ libmtp: '9.9.9', libusb: '8.8.8' });
    expect(text).toContain('libmtp 9.9.9\n');
    expect(text).toContain('libusb 8.8.8\n');
    expect(text).toContain('see libmtp-COPYING.txt');
  });
});
