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

export function tabKey(tab: TabId): TranslationKey {
  return `tab.${tab}`;
}

interface SidebarProps {
  active: TabId;
  onSelect: (tab: TabId) => void;
}

export function Sidebar({ active, onSelect }: SidebarProps) {
  const t = useT();
  return (
    <nav className="sidebar" aria-label={t('sidebar.label')}>
      {TABS.map((tab) => (
        <button
          key={tab}
          type="button"
          className={tab === active ? 'tab tab-active' : 'tab'}
          aria-current={tab === active ? 'page' : undefined}
          onClick={() => onSelect(tab)}
        >
          <span className="sidebar-label">{t(tabKey(tab))}</span>
        </button>
      ))}
    </nav>
  );
}
