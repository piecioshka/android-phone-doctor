const SECOND_MS = 1000;
const MINUTE_S = 60;
const HOUR_S = 3600;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Local time as `YYYY-MM-DD HH:mm`, the only date format the UI uses. */
export function formatDateTime(epochMs: number): string {
  const d = new Date(epochMs);
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `${date} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Compact duration such as `45 s`, `7 min 45 s` or `1 h 5 min`. */
export function formatDuration(ms: number): string {
  const total = Math.round(ms / SECOND_MS);
  if (total < MINUTE_S) {
    return `${total} s`;
  }
  if (total < HOUR_S) {
    return `${Math.floor(total / MINUTE_S)} min ${total % MINUTE_S} s`;
  }
  const minutes = Math.floor((total % HOUR_S) / MINUTE_S);
  return `${Math.floor(total / HOUR_S)} h ${minutes} min`;
}
