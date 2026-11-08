import { useEffect, useState } from 'react';
import type { CopyJobState } from '../../shared/files';

/** The current copy job; null until the first answer from the backend. */
export function useJob(): CopyJobState | null {
  const [job, setJob] = useState<CopyJobState | null>(null);
  useEffect(() => {
    void window.phoneDoctor.getJob().then(setJob);
    return window.phoneDoctor.onJob(setJob);
  }, []);
  return job;
}

/** A job that was never started has no destination. */
export function hasJob(job: CopyJobState | null): job is CopyJobState {
  return job !== null && job.destination !== '';
}
