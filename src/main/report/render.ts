import { createHash } from 'node:crypto';
import { formatDateTime, formatDuration } from '../../shared/datetime';
import type { BatteryInfo } from '../../shared/adb';
import type {
  ReportData,
  ReportOptions,
  ReportPort,
} from '../../shared/report';
import { isKey, makeT, type ReportT } from './strings';
import { REPO_NAME } from '../../shared/repo';

const HIDDEN = '***';
const PATH_PATTERN = /\/(?:Users|home|private\/var|var\/folders)\/[^\s"'<>]*/g;
const PATH_PLACEHOLDER = '[path]';

const STYLE = `
body { font: 11pt/1.45 -apple-system, "Helvetica Neue", Arial, sans-serif; color: #111; margin: 0; }
h1 { font-size: 20pt; margin: 0 0 4pt; }
h2 { font-size: 13pt; margin: 18pt 0 6pt; border-bottom: 1px solid #bbb; padding-bottom: 2pt; break-after: avoid; }
table { border-collapse: collapse; width: 100%; break-inside: avoid; }
th, td { text-align: left; padding: 3pt 6pt 3pt 0; vertical-align: top; border-bottom: 1px solid #e2e2e2; overflow-wrap: anywhere; }
th { font-weight: 600; width: 38%; }
.source { color: #555; font-size: 9pt; margin-left: 4pt; }
.muted { color: #555; }
.badge { border: 1px solid #555; border-radius: 3pt; padding: 0 4pt; font-size: 9pt; }
footer { margin-top: 24pt; padding-top: 6pt; border-top: 1px solid #bbb; color: #555; font-size: 9pt; }
`;

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Turns every text into safe HTML: identifiers and paths removed first. */
function makeSafe(data: ReportData, options: ReportOptions) {
  const secrets = options.includeIdentifiers
    ? []
    : [...data.identifiers].sort((a, b) => b.length - a.length);
  return (text: string): string => {
    const redacted = secrets.reduce(
      (acc, secret) => acc.replaceAll(secret, HIDDEN),
      text,
    );
    return escapeHtml(redacted.replace(PATH_PATTERN, PATH_PLACEHOLDER));
  };
}

type Safe = (text: string) => string;

interface Ctx {
  t: ReportT;
  safe: Safe;
  data: ReportData;
  options: ReportOptions;
}

function source(ctx: Ctx, name: 'ioreg' | 'usb' | 'adb' | 'log'): string {
  return `<span class="source">${ctx.safe(ctx.t(`source.${name}`))}</span>`;
}

function row(
  ctx: Ctx,
  label: string,
  value: string | null,
  from: 'ioreg' | 'usb' | 'adb' | 'log',
): string {
  const missing =
    from === 'adb' ? ctx.t('requires.adb') : ctx.t('value.unknown');
  const shown =
    value === null
      ? `<span class="muted">${ctx.safe(missing)}</span>`
      : ctx.safe(value);
  return `<tr><th>${ctx.safe(label)}</th><td>${shown}${source(ctx, from)}</td></tr>`;
}

function lastKnownNote(ctx: Ctx, at: number | null): string {
  if (at === null) {
    return '';
  }
  const text = ctx.t('adb.lastKnown', { date: formatDateTime(at) });
  return `<p class="muted">${ctx.safe(text)}</p>`;
}

function table(rows: string[]): string {
  return `<table>${rows.join('')}</table>`;
}

function symptoms(ctx: Ctx): string {
  const { verdict } = ctx.data;
  const title = ctx.t(`verdict.${verdict.key}.title`, verdict.params);
  const detail = ctx.t(`verdict.${verdict.key}.detail`, verdict.params);
  return (
    `<h2>${ctx.safe(ctx.t('report.symptoms'))}</h2>` +
    `<p><span class="badge">${ctx.safe(ctx.t(`certainty.${verdict.certainty}`))}</span> ` +
    `<strong>${ctx.safe(title)}</strong></p><p>${ctx.safe(detail)}</p>`
  );
}

function sessionRows(ctx: Ctx): string {
  const { t, safe } = ctx;
  return ctx.data.sessions
    .map((s) => {
      const end =
        s.endedAt === null
          ? t('timeline.inProgress')
          : formatDateTime(s.endedAt);
      const length =
        s.durationMs === null
          ? t('timeline.inProgress')
          : formatDuration(s.durationMs);
      return `<tr><td>${safe(formatDateTime(s.startedAt))}</td><td>${safe(end)}</td><td>${safe(length)}</td></tr>`;
    })
    .join('');
}

function timeline(ctx: Ctx): string {
  const { t, safe, data } = ctx;
  const head = `<h2>${safe(t('report.timeline'))}${source(ctx, 'ioreg')}</h2>`;
  const summary = `<p>${safe(
    t('report.timelineSummary', {
      events: data.eventCount,
      sessions: data.sessions.length,
    }),
  )}</p>`;
  if (data.sessions.length === 0) {
    return head + summary;
  }
  const header = `<tr><th>${safe(t('col.start'))}</th><th>${safe(t('col.end'))}</th><th>${safe(t('col.duration'))}</th></tr>`;
  return `${head}${summary}<table>${header}${sessionRows(ctx)}</table>`;
}

function yesNo(ctx: Ctx, value: boolean | null): string | null {
  if (value === null) {
    return null;
  }
  return ctx.t(value ? 'report.yes' : 'report.no');
}

function phoneRows(ctx: Ctx): string[] {
  const { t, data, options } = ctx;
  const { phone } = data;
  const mode =
    phone.modeKey !== null && isKey(phone.modeKey) ? t(phone.modeKey) : null;
  const hidden = phone.usbSerial === null ? null : t('report.hidden');
  const serial = options.includeIdentifiers ? phone.usbSerial : hidden;
  return [
    row(ctx, t('field.model'), phone.usbName, 'usb'),
    row(ctx, t('field.mode'), mode, 'usb'),
    row(ctx, t('report.usbSerial'), serial, 'usb'),
    row(ctx, t('field.debugging'), yesNo(ctx, phone.adbEnabled), 'usb'),
    row(ctx, t('field.manufacturer'), phone.adb?.manufacturer ?? null, 'adb'),
    row(ctx, t('field.model'), phone.adb?.model ?? null, 'adb'),
    row(ctx, t('field.android'), phone.adb?.android ?? null, 'adb'),
  ];
}

function portTable(ctx: Ctx, port: ReportPort): string {
  const { t } = ctx;
  return table([
    row(ctx, t('field.port'), port.name, 'ioreg'),
    row(ctx, t('report.connected'), yesNo(ctx, port.connected), 'ioreg'),
    row(ctx, t('report.usbActive'), yesNo(ctx, port.usbActive), 'ioreg'),
    row(
      ctx,
      t('field.macosLock'),
      port.authorization ?? t('value.none'),
      'ioreg',
    ),
    row(
      ctx,
      t('report.accessoryProfile'),
      port.accessoryProfile ?? t('value.none'),
      'ioreg',
    ),
  ]);
}

function phoneAndPorts(ctx: Ctx): string {
  const { safe, t, data } = ctx;
  const ports = data.ports.map((port) => portTable(ctx, port)).join('');
  const note = lastKnownNote(ctx, data.lastKnownAt.props);
  return `<h2>${safe(t('report.phone'))}</h2>${note}${table(phoneRows(ctx))}${ports}`;
}

function coded(
  ctx: Ctx,
  prefix: 'battery.health' | 'battery.status',
  code: number | null,
): string | null {
  const key = `${prefix}.${code}`;
  return code !== null && isKey(key) ? ctx.t(key) : null;
}

function batteryRows(ctx: Ctx, battery: BatteryInfo): string[] {
  const { t } = ctx;
  const { level, voltageMv, temperatureC } = battery;
  return [
    row(ctx, t('battery.level'), level === null ? null : `${level}%`, 'adb'),
    row(
      ctx,
      t('battery.voltage'),
      voltageMv === null ? null : `${(voltageMv / 1000).toFixed(2)} V`,
      'adb',
    ),
    row(
      ctx,
      t('battery.temperature'),
      temperatureC === null ? null : `${temperatureC.toFixed(1)} °C`,
      'adb',
    ),
    row(
      ctx,
      t('battery.health'),
      coded(ctx, 'battery.health', battery.health),
      'adb',
    ),
    row(
      ctx,
      t('battery.status'),
      coded(ctx, 'battery.status', battery.status),
      'adb',
    ),
    row(
      ctx,
      t('battery.cycles'),
      battery.cycleCount === null
        ? t('battery.noCycles')
        : String(battery.cycleCount),
      'adb',
    ),
  ];
}

function batterySection(ctx: Ctx): string {
  const { battery } = ctx.data;
  const note = lastKnownNote(ctx, ctx.data.lastKnownAt.battery);
  const head = `<h2>${ctx.safe(ctx.t('tab.battery'))}</h2>${note}`;
  return battery === null
    ? `${head}<p class="muted">${ctx.safe(ctx.t('requires.adb'))}</p>`
    : head + table(batteryRows(ctx, battery));
}

function accountsSection(ctx: Ctx): string {
  const { t, safe, data, options } = ctx;
  const note = lastKnownNote(ctx, data.lastKnownAt.accounts);
  const head = `<h2>${safe(t('account.accounts'))}${source(ctx, 'adb')}</h2>${note}`;
  if (data.accounts === null) {
    return `${head}<p class="muted">${safe(t('requires.adb'))}</p>`;
  }
  if (!options.includeIdentifiers) {
    return `${head}<p>${safe(t('report.accountsHidden', { count: data.accounts.length }))}</p>`;
  }
  const rows = data.accounts.map(
    (a) => `<tr><th>${safe(a.type)}</th><td>${safe(a.name)}</td></tr>`,
  );
  return head + table(rows);
}

function findingsSection(ctx: Ctx): string {
  const { t, safe, data } = ctx;
  const head = `<h2>${safe(t('report.findings'))}${source(ctx, 'adb')}</h2>`;
  if (data.capture === null) {
    return `${head}<p class="muted">${safe(t('report.noCapture'))}</p>`;
  }
  const items = data.capture.findings.map(
    (f) =>
      `<li>${safe(t(f.key))} <span class="muted">${safe(t('logs.matchedLine'))}: ${safe(f.line)}</span></li>`,
  );
  const body =
    items.length === 0
      ? `<p>${safe(t('logs.noFindings'))}</p>`
      : `<ul>${items.join('')}</ul>`;
  return `${head}<p class="muted">${safe(data.capture.id)}</p>${body}<p class="muted">${safe(t('logs.findingNote'))}</p>`;
}

/** The report as one self-contained HTML page: no scripts, no remote content. */
export function renderReportHtml(
  data: ReportData,
  options: ReportOptions,
): string {
  const ctx: Ctx = {
    t: makeT(options.lang),
    safe: makeSafe(data, options),
    data,
    options,
  };
  const hash = createHash('sha256').update(STYLE).digest('base64');
  const csp = `default-src 'none'; style-src 'sha256-${hash}'`;
  const date = formatDateTime(data.generatedAt);
  const body = [
    `<h1>${ctx.safe(ctx.t('report.title'))}</h1>`,
    `<p class="muted">${ctx.safe(ctx.t('report.generated', { date }))}</p>`,
    symptoms(ctx),
    timeline(ctx),
    phoneAndPorts(ctx),
    batterySection(ctx),
    accountsSection(ctx),
    findingsSection(ctx),
    `<footer>${ctx.safe(ctx.t('report.footer', { date }))}</footer>`,
  ].join('\n');
  return (
    `<!doctype html>\n<html lang="${options.lang}"><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="${csp}">` +
    `<title>${ctx.safe(ctx.t('report.title'))}</title><style>${STYLE}</style></head>` +
    `<body>\n${body}\n</body></html>\n`
  );
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** `<repository name>-report-YYYY-MM-DD.pdf` in local time. */
export function reportFileName(date: Date): string {
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${REPO_NAME}-report-${day}.pdf`;
}
