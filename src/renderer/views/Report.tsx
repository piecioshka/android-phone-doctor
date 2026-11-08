import { useState } from 'react';
import type { ExportReportResult } from '../../shared/report';
import { useLang, useT } from '../i18n';

type Outcome = ExportReportResult | null;

function Outcome({ outcome }: { outcome: Outcome }) {
  const t = useT();
  if (outcome === null) {
    return null;
  }
  if (outcome.ok) {
    return (
      <p className="muted report-result">
        {t('report.saved', { file: outcome.fileName })}
      </p>
    );
  }
  return (
    <p className="problem report-result">
      {outcome.reason === 'cancelled'
        ? t('report.cancelled')
        : t('report.failed')}
    </p>
  );
}

export function Report() {
  const t = useT();
  const lang = useLang();
  const [includeIdentifiers, setInclude] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const save = (): void => {
    setBusy(true);
    setOutcome(null);
    void window.phoneDoctor
      .exportReport({ includeIdentifiers, lang })
      .then(setOutcome)
      .finally(() => setBusy(false));
  };
  return (
    <section className="view">
      <h2 className="view-title">{t('tab.report')}</h2>
      <p>{t('report.intro')}</p>
      <label className="radio report-identifiers">
        <input
          type="checkbox"
          checked={includeIdentifiers}
          onChange={(event) => setInclude(event.target.checked)}
        />
        {t('report.includeIdentifiers')}
      </label>
      <p className="muted">{t('report.includeHelp')}</p>
      <div className="actions">
        <button
          type="button"
          className="button button-primary report-save"
          disabled={busy}
          onClick={save}
        >
          {busy ? t('report.saving') : t('report.save')}
        </button>
      </div>
      <Outcome outcome={outcome} />
    </section>
  );
}
