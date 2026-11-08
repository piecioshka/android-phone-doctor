export { formatDateTime, formatDuration } from '../../shared/datetime';

const GIGABYTE = 1_000_000_000;

/** Decimal gigabytes, the unit phone makers print on the box. */
export function formatBytes(bytes: number): string {
  return `${(bytes / GIGABYTE).toFixed(1)} GB`;
}
