import { useEffect, useState } from 'react';
import { isActiveStatus } from '../../shared/files';
import { JobProgress } from '../components/JobProgress';
import { SourceTag } from '../components/SourceTag';
import { useT } from '../i18n';
import { hasJob, useJob } from '../lib/useJob';

function useRescue(): [boolean, (enabled: boolean) => void] {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    void window.phoneDoctor.getRescue().then(setEnabled);
  }, []);
  const change = (next: boolean): void => {
    void window.phoneDoctor.setRescue(next).then(setEnabled);
  };
  return [enabled, change];
}

/** Rescue mode: copy only, and always off after the app starts. */
export function Rescue() {
  const t = useT();
  const job = useJob();
  const [enabled, setEnabled] = useRescue();
  const running = job !== null && isActiveStatus(job.status);
  return (
    <section className="view">
      <h2 className="view-title">{t('tab.rescue')}</h2>
      <p className="muted">
        <SourceTag source="mtp" />
      </p>
      <p>{t('rescue.intro')}</p>
      <label className="radio rescue-toggle">
        <input
          type="checkbox"
          checked={enabled}
          disabled={running}
          onChange={(event) => setEnabled(event.target.checked)}
        />
        {t('rescue.toggle')}
      </label>
      <p className="muted rescue-state">
        {enabled ? t('rescue.armed') : t('rescue.off')}
      </p>
      <p className="muted">
        {t('rescue.copyOnly')}. {t('rescue.folders')}
      </p>
      {hasJob(job) ? <JobProgress job={job} /> : null}
    </section>
  );
}
