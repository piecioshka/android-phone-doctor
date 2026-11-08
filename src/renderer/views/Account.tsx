import { useMemo, useState } from 'react';
import {
  readingOf,
  type AccountInfo,
  type AdbState,
  type AppInfo,
} from '../../shared/adb';
import type { PortSnapshot } from '../../shared/types';
import { AdbGate } from '../components/AdbGate';
import { LastKnownNote } from '../components/LastKnownNote';
import { SortIcon, type SortDirection } from '../components/SortIcon';
import { SourceTag } from '../components/SourceTag';
import { useT, type Translate, type TranslationKey } from '../i18n';

type SortKey = 'packageName' | 'versionName' | 'lastUpdate';
interface Sort {
  key: SortKey;
  direction: 'asc' | 'desc';
}

const COLUMNS: { key: SortKey; label: TranslationKey }[] = [
  { key: 'packageName', label: 'col.app' },
  { key: 'versionName', label: 'col.version' },
  { key: 'lastUpdate', label: 'col.updated' },
];

function accountType(type: string, t: Translate): string {
  if (type === 'com.google') {
    return t('account.type.google');
  }
  return type === 'com.osp.app.signin' ? t('account.type.samsung') : type;
}

function compare(a: AppInfo, b: AppInfo, key: SortKey): number {
  const left = a[key] ?? '';
  const right = b[key] ?? '';
  return left.localeCompare(right);
}

function sortApps(apps: AppInfo[], sort: Sort): AppInfo[] {
  const sign = sort.direction === 'asc' ? 1 : -1;
  return [...apps].sort((a, b) => sign * compare(a, b, sort.key));
}

function directionOf(sort: Sort, key: SortKey): SortDirection {
  return sort.key === key ? sort.direction : 'none';
}

function ariaSort(sort: Sort, key: SortKey) {
  if (sort.key !== key) {
    return 'none';
  }
  return sort.direction === 'asc' ? 'ascending' : 'descending';
}

function AccountList({ accounts }: { accounts: AccountInfo[] }) {
  const t = useT();
  if (accounts.length === 0) {
    return <p className="muted">{t('account.none')}</p>;
  }
  return (
    <table className="data-table account-table">
      <thead>
        <tr>
          <th>{t('col.accountType')}</th>
          <th>{t('col.account')}</th>
        </tr>
      </thead>
      <tbody>
        {accounts.map((account) => (
          <tr key={`${account.type}-${account.name}`}>
            <td>{accountType(account.type, t)}</td>
            <td className="cell-clip">{account.name}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function AppTable({ apps }: { apps: AppInfo[] }) {
  const t = useT();
  const [sort, setSort] = useState<Sort>({
    key: 'lastUpdate',
    direction: 'desc',
  });
  const [showSystem, setShowSystem] = useState(false);
  const rows = useMemo(
    () =>
      sortApps(
        apps.filter((app) => showSystem || app.system !== true),
        sort,
      ),
    [apps, showSystem, sort],
  );
  const toggle = (key: SortKey): void => {
    const direction =
      sort.key === key && sort.direction === 'desc' ? 'asc' : 'desc';
    setSort({ key, direction });
  };
  return (
    <>
      <label className="radio">
        <input
          type="checkbox"
          checked={showSystem}
          onChange={(event) => setShowSystem(event.target.checked)}
        />
        {t('account.showSystem')} ({rows.length})
      </label>
      <table className="data-table app-table">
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
          {rows.map((app) => (
            <tr key={app.packageName}>
              <td className="cell-clip">{app.packageName}</td>
              <td className="cell-clip">{app.versionName ?? ''}</td>
              <td>{app.lastUpdate ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function pendingKey(adb: AdbState): TranslationKey {
  return adb.captureStatus === 'running'
    ? 'account.loading'
    : 'account.unavailable';
}

/** Accounts read earlier, shown while the phone cannot be read over ADB. */
function EarlierAccounts({ adb }: { adb: AdbState | null }) {
  const t = useT();
  const accounts = adb === null ? null : readingOf(adb, 'accounts');
  return accounts === null ? null : (
    <>
      <h3 className="section-title">
        {t('account.accounts')} <SourceTag source="adb" />{' '}
        <LastKnownNote at={accounts.lastKnownAt} />
      </h3>
      <AccountList accounts={accounts.value} />
      <p className="note muted">{t('account.local')}</p>
    </>
  );
}

interface AccountProps {
  adb: AdbState | null;
  snapshot: PortSnapshot | null;
}

export function Account({ adb, snapshot }: AccountProps) {
  const t = useT();
  const ready = adb?.availability === 'ready';
  return (
    <section className="view">
      <h2 className="view-title">{t('tab.account')}</h2>
      <AdbGate adb={adb} snapshot={snapshot} />
      {ready ? null : <EarlierAccounts adb={adb} />}
      {ready ? (
        <>
          <h3 className="section-title">
            {t('account.accounts')} <SourceTag source="adb" />
          </h3>
          {adb.accounts === null ? (
            <p className="muted">{t(pendingKey(adb))}</p>
          ) : (
            <AccountList accounts={adb.accounts} />
          )}
          <h3 className="section-title">
            {t('account.apps')} <SourceTag source="adb" />
          </h3>
          {adb.apps === null ? (
            <p className="muted">{t(pendingKey(adb))}</p>
          ) : null}
          {adb.apps !== null && adb.apps.length === 0 ? (
            <p className="muted">{t('account.appsEmpty')}</p>
          ) : null}
          {adb.apps !== null && adb.apps.length > 0 ? (
            <AppTable apps={adb.apps} />
          ) : null}
          <p className="note muted">{t('account.local')}</p>
        </>
      ) : null}
    </section>
  );
}
