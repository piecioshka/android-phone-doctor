import { tabKey, type TabId } from '../components/Sidebar';
import { useT } from '../i18n';

/** Empty view for tabs that later tasks fill in; shows no data. */
export function Placeholder({ tab }: { tab: TabId }) {
  const t = useT();
  return (
    <section className="view">
      <h2 className="view-title">{t(tabKey(tab))}</h2>
      <p className="muted">{t('placeholder.empty')}</p>
    </section>
  );
}
