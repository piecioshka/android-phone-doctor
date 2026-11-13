import { useT, type TranslationKey } from '../i18n';

export type TabId =
  | 'overview'
  | 'timeline'
  | 'files'
  | 'rescue'
  | 'battery'
  | 'logs'
  | 'account'
  | 'report'
  | 'settings';

export const TABS: readonly TabId[] = [
  'overview',
  'timeline',
  'files',
  'rescue',
  'battery',
  'logs',
  'account',
  'report',
  'settings',
];

/** The transport a tab's content comes over, when it needs one. */
const TAB_NEEDS: Partial<Record<TabId, 'adb' | 'mtp'>> = {
  files: 'mtp',
  rescue: 'mtp',
  battery: 'adb',
  logs: 'adb',
  account: 'adb',
};

export function tabKey(tab: TabId): TranslationKey {
  return `tab.${tab}`;
}

interface SidebarProps {
  active: TabId;
  onSelect: (tab: TabId) => void;
}

export function Sidebar({ active, onSelect }: SidebarProps) {
  const t = useT();
  const needTitle = (need: 'adb' | 'mtp' | undefined): string | undefined =>
    need === undefined ? undefined : t(`requires.${need}`);
  return (
    <nav className="sidebar" aria-label={t('sidebar.label')}>
      {TABS.map((tab) => (
        <button
          key={tab}
          type="button"
          className={tab === active ? 'tab tab-active' : 'tab'}
          aria-current={tab === active ? 'page' : undefined}
          title={needTitle(TAB_NEEDS[tab])}
          onClick={() => onSelect(tab)}
        >
          <span className="sidebar-label">{t(tabKey(tab))}</span>
          {TAB_NEEDS[tab] === undefined ? null : (
            <span
              className={`tab-tag source-${TAB_NEEDS[tab]}`}
              aria-hidden="true"
            >
              {t(`source.${TAB_NEEDS[tab]}`)}
            </span>
          )}
        </button>
      ))}
    </nav>
  );
}
