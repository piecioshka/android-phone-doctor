import { useEffect, useState } from 'react';
import {
  PHONE_NOT_RESPONDING,
  type CopyJobState,
  type JobStatus,
} from '../../shared/files';
import { useT, type TranslationKey } from '../i18n';
import { HelperError, type ProblemKind } from './HelperError';

const PROBLEMS: Partial<Record<JobStatus, ProblemKind>> = {
  busy: 'busy',
  'needs-unlock': 'needs-unlock',
  'destination-error': 'destination',
  'finished-with-errors': 'error',
};

function statusKey(status: JobStatus): TranslationKey {
  return `job.status.${status}`;
}

/** A generic ending needs a reason to count as a problem. */
function problemOf(job: CopyJobState): ProblemKind | undefined {
  if (job.status === 'waiting-for-phone') {
    return job.detail === PHONE_NOT_RESPONDING ? 'not-responding' : undefined;
  }
  const kind = PROBLEMS[job.status];
  return kind === 'error' && job.detail === null ? undefined : kind;
}

/** Whole percent of the files dealt with; 100 only when every file is. */
export function percentDone(done: number, total: number): number {
  return total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : 0;
}

const MAX_DOTS = 3;
const DOT_STEP_MS = 500;

/** Plain dots after the status while files are copied: one, two, three, one again. */
function Dots() {
  const [count, setCount] = useState(1);
  useEffect(() => {
    const timer = setInterval(
      () => setCount((current) => (current % MAX_DOTS) + 1),
      DOT_STEP_MS,
    );
    return () => clearInterval(timer);
  }, []);
  return (
    <span className="dots" aria-hidden="true">
      {'.'.repeat(count)}
    </span>
  );
}

export function JobProgress({ job }: { job: CopyJobState }) {
  const t = useT();
  const problem = problemOf(job);
  const done = job.copied + job.skipped;
  return (
    <section className="job" aria-label={t('job.title')}>
      <h3 className="section-title">{t('job.title')}</h3>
      <p className="job-status" data-status={job.status}>
        {t(statusKey(job.status))}
        {job.status === 'running' ? <Dots /> : null}
      </p>
      <div className="job-bar-row">
        <div className="job-bar-wrap">
          <progress
            className="job-bar"
            max={Math.max(job.total, 1)}
            value={Math.min(done, Math.max(job.total, 1))}
            aria-label={t('job.title')}
          />
          <span className="job-bar-ticks" aria-hidden="true" />
        </div>
        <span className="job-percent">{percentDone(done, job.total)}%</span>
      </div>
      <p className="job-counts">
        <span className="job-done">
          {t('job.progress', { done, total: job.total })}
        </span>
        {job.skipped > 0 ? (
          <span>{t('job.skipped', { count: job.skipped })}</span>
        ) : null}
        {job.failed.length > 0 ? (
          <span>{t('job.failed', { count: job.failed.length })}</span>
        ) : null}
      </p>
      {job.status === 'finished' && job.total === 0 ? (
        <p className="job-empty">{t('job.nothingToCopy')}</p>
      ) : null}
      {job.current === null ? null : (
        <p className="job-current clip" title={job.current}>
          {t('job.current')}: {job.current}
        </p>
      )}
      <p className="job-destination clip" title={job.destination}>
        {t('job.destination')}: {job.destination}
      </p>
      {problem === undefined ? null : (
        <HelperError kind={problem} detail={job.detail} />
      )}
    </section>
  );
}
