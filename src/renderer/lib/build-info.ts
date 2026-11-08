import { formatDateTime } from '../../shared/datetime';

const SECOND_MS = 1000;

/** `6839059 (2026-11-08 18:25)`; only the commit when its date is unknown. */
export function formatBuild(commit: string, timestampSeconds: number): string {
  return timestampSeconds > 0
    ? `${commit} (${formatDateTime(timestampSeconds * SECOND_MS)})`
    : commit;
}
