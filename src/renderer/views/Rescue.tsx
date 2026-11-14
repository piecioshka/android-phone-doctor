import { useEffect, useState } from 'react';
import { isActiveStatus } from '../../shared/files';
import { DestinationRow } from '../components/DestinationRow';
import { JobProgress } from '../components/JobProgress';
import { SourceTag } from '../components/SourceTag';
import { useT } from '../i18n';
import type { PortSnapshot } from '../../shared/types';
import { useFilesContext } from '../lib/useFilesContext';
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
interface RescueProps {
  snapshot: PortSnapshot | null;
}

export function Rescue({ snapshot }: RescueProps) {
  const t = useT();
  const [info, reloadInfo] = useFilesContext(snapshot);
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
      {info === null ? null : (
        <DestinationRow
          label={t('files.destination')}
          destination={info.destination}
          onChanged={reloadInfo}
        />
      )}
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
