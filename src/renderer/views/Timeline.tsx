import { useEffect, useMemo, useState } from 'react';
import { buildSessions, type TimelineEvent } from '../../shared/sessions';
import { SortIcon, type SortDirection } from '../components/SortIcon';
import { SourceTag } from '../components/SourceTag';
import {
  isTranslationKey,
  useT,
  type Translate,
  type TranslationKey,
} from '../i18n';
import { formatDateTime, formatDuration } from '../lib/format';

type SortKey = 'at' | 'kind' | 'port' | 'detail' | 'source';
interface Sort {
  key: SortKey;
  direction: 'asc' | 'desc';
}

const COLUMNS: { key: SortKey; label: TranslationKey }[] = [
  { key: 'at', label: 'col.time' },
  { key: 'kind', label: 'col.event' },
  { key: 'port', label: 'col.port' },
  { key: 'detail', label: 'col.detail' },
  { key: 'source', label: 'col.source' },
];

interface TimelineProps {
  events: TimelineEvent[];
  refresh: () => void;
}

function compare(a: TimelineEvent, b: TimelineEvent, key: SortKey): number {
  if (key === 'at') {
    return a.at - b.at;
  }
  return String(a[key] ?? '').localeCompare(String(b[key] ?? ''));
}

function sortRows(events: TimelineEvent[], sort: Sort): TimelineEvent[] {
  const sign = sort.direction === 'asc' ? 1 : -1;
  return [...events].sort((a, b) => sign * compare(a, b, sort.key));
}

function detailText(detail: string | null, t: Translate): string {
  if (detail === null) {
    return '';
  }
  return isTranslationKey(detail) ? t(detail) : detail;
}

function directionOf(sort: Sort, key: SortKey): SortDirection {
  return sort.key === key ? sort.direction : 'none';
}

function ariaSort(
  sort: Sort,
  key: SortKey,
): 'ascending' | 'descending' | 'none' {
  if (sort.key !== key) {
    return 'none';
  }
  return sort.direction === 'asc' ? 'ascending' : 'descending';
}

/** Imports the system log once on open and reports how many events it added. */
function useLogImport(refresh: () => void): {
  busy: boolean;
  added: number | null;
} {
  const [busy, setBusy] = useState(true);
  const [added, setAdded] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    void window.phoneDoctor
      .importSystemLog()
      .then((count) => {
        if (!cancelled) {
          setAdded(count);
          refresh();
        }
      })
      .finally(() => {
        if (!cancelled) {
          setBusy(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [refresh]);
  return { busy, added };
}

function EventsTable({ events }: { events: TimelineEvent[] }) {
  const t = useT();
  const [sort, setSort] = useState<Sort>({ key: 'at', direction: 'desc' });
  const rows = useMemo(() => sortRows(events, sort), [events, sort]);
  const toggle = (key: SortKey): void => {
    const direction =
      sort.key === key && sort.direction === 'desc' ? 'asc' : 'desc';
    setSort({ key, direction });
  };
  return (
    <table className="data-table">
      <thead>
        <tr>
          {COLUMNS.map((column) => (
            <th key={column.key} aria-sort={ariaSort(sort, column.key)}>
              <button
                type="button"
                className="sort-button"
                title={t('sort.by', { column: t(column.label) })}
                onClick={() => toggle(column.key)}
              >
                <SortIcon direction={directionOf(sort, column.key)} />
                {t(column.label)}
              </button>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={`${row.at}-${row.kind}-${row.source}-${row.port}`}>
            <td>{formatDateTime(row.at)}</td>
            <td>{t(`event.${row.kind}`)}</td>
            <td className="cell-clip">{row.port ?? ''}</td>
            <td className="cell-clip">{detailText(row.detail, t)}</td>
            <td>
              <SourceTag source={row.source === 'monitor' ? 'ioreg' : 'log'} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SessionsTable({ events }: { events: TimelineEvent[] }) {
  const t = useT();
  const sessions = buildSessions(events).reverse();
  if (sessions.length === 0) {
    return <p className="muted">{t('timeline.sessionsEmpty')}</p>;
  }
  return (
    <table className="data-table">
      <thead>
        <tr>
          <th>{t('col.start')}</th>
          <th>{t('col.end')}</th>
          <th>{t('col.duration')}</th>
        </tr>
      </thead>
      <tbody>
        {sessions.map((s) => (
          <tr key={s.startedAt}>
            <td>{formatDateTime(s.startedAt)}</td>
            <td>
              {s.endedAt === null
                ? t('timeline.inProgress')
                : formatDateTime(s.endedAt)}
            </td>
            <td>{s.durationMs === null ? '' : formatDuration(s.durationMs)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Timeline({ events, refresh }: TimelineProps) {
  const t = useT();
  const { busy, added } = useLogImport(refresh);
  return (
    <section className="view">
      <h2 className="view-title">{t('tab.timeline')}</h2>
      <p className="muted import-status" role="status">
        {busy ? t('timeline.importing') : null}
        {!busy && added !== null
          ? t('timeline.imported', { count: added })
          : null}
      </p>
      <h3 className="section-title">{t('timeline.sessions')}</h3>
      <SessionsTable events={events} />
      <h3 className="section-title">{t('timeline.events')}</h3>
      {events.length === 0 ? (
        <p className="muted">{t('timeline.empty')}</p>
      ) : (
        <EventsTable events={events} />
      )}
    </section>
  );
}
