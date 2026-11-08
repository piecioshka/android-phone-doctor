import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { TimelineEvent } from '../../shared/sessions';
import { TimelineStore } from './store';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY;

function event(
  at: number,
  kind: TimelineEvent['kind'] = 'usb-up',
): TimelineEvent {
  return { at, kind, port: null, detail: null, source: 'monitor' };
}

describe('TimelineStore', () => {
  let file = '';

  beforeEach(() => {
    file = join(mkdtempSync(join(tmpdir(), 'phone-doctor-')), 'timeline.jsonl');
  });

  it('appends events and reads them back after reopening', () => {
    const store = new TimelineStore({ path: file, now: () => NOW });
    store.append(event(NOW - 2000));
    store.append(event(NOW - 1000, 'usb-down'));
    const reopened = new TimelineStore({ path: file, now: () => NOW });
    expect(reopened.recent(0).map((item) => item.kind)).toEqual([
      'usb-up',
      'usb-down',
    ]);
  });

  it('returns only events at or after the given time', () => {
    const store = new TimelineStore({ path: file, now: () => NOW });
    store.append(event(NOW - 3000));
    store.append(event(NOW - 1000));
    expect(store.recent(NOW - 2000)).toHaveLength(1);
  });

  it('tolerates a corrupt last line and keeps appending cleanly', () => {
    writeFileSync(
      file,
      `${JSON.stringify(event(NOW - 1000))}\n{"at": 12, "kin`,
    );
    const store = new TimelineStore({ path: file, now: () => NOW });
    expect(store.recent(0)).toHaveLength(1);
    store.append(event(NOW - 500));
    expect(store.recent(0)).toHaveLength(2);
    const lines = readFileSync(file, 'utf8').trim().split('\n');
    expect(lines.every((line) => line.startsWith('{"at"'))).toBe(true);
  });

  it('trims events older than 30 days', () => {
    writeFileSync(
      file,
      [event(NOW - 31 * DAY), event(NOW - 29 * DAY)]
        .map((item) => `${JSON.stringify(item)}\n`)
        .join(''),
    );
    const store = new TimelineStore({ path: file, now: () => NOW });
    expect(store.recent(0).map((item) => item.at)).toEqual([NOW - 29 * DAY]);
    expect(readFileSync(file, 'utf8').trim().split('\n')).toHaveLength(1);
  });

  it('clears everything', () => {
    const store = new TimelineStore({ path: file, now: () => NOW });
    store.append(event(NOW - 1000));
    store.clear();
    expect(store.recent(0)).toEqual([]);
  });

  it('starts empty when the file does not exist', () => {
    const store = new TimelineStore({ path: file, now: () => NOW });
    expect(store.recent(0)).toEqual([]);
  });
});
