export type LogPattern =
  'kernel-panic' | 'thermal-shutdown' | 'watchdog' | 'low-battery-shutdown';

/** A known pattern found in a log. It is a possible cause, never a proof. */
export interface LogFinding {
  pattern: LogPattern;
  /** Translation key of the explanation. */
  key: `finding.${LogPattern}`;
  /** The first log line that matched, trimmed. */
  line: string;
  certainty: 'possible';
}

const MAX_LINE_LENGTH = 300;

const PATTERNS: readonly { pattern: LogPattern; regex: RegExp }[] = [
  { pattern: 'kernel-panic', regex: /kernel panic/i },
  { pattern: 'thermal-shutdown', regex: /thermal[ _-]?shutdown/i },
  {
    pattern: 'watchdog',
    regex:
      /WATCHDOG KILLING SYSTEM PROCESS|Watchdog: \*\*\* WATCHDOG|BUG: soft lockup|watchdog: BUG/i,
  },
  {
    pattern: 'low-battery-shutdown',
    regex: /low[ _-]?battery[ _-]?shutdown|shutdown.*(low|critical).*battery/i,
  },
];

/** Looks for known crash and shutdown patterns; one finding per pattern. */
export function explainLog(
  text: string,
  exclude: readonly LogPattern[] = [],
): LogFinding[] {
  const lines = text.split(/\r?\n/);
  const findings: LogFinding[] = [];
  const active = PATTERNS.filter((entry) => !exclude.includes(entry.pattern));
  for (const { pattern, regex } of active) {
    const line = lines.find((candidate) => regex.test(candidate));
    if (line !== undefined) {
      findings.push({
        pattern,
        key: `finding.${pattern}`,
        line: line.trim().slice(0, MAX_LINE_LENGTH),
        certainty: 'possible',
      });
    }
  }
  return findings;
}
