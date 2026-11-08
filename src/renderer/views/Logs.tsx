import { useEffect, useState } from 'react';
import type { AdbState, CaptureSummary } from '../../shared/adb';
import type { LogFinding } from '../../shared/log-patterns';
import type { PortSnapshot } from '../../shared/types';
import { AdbGate } from '../components/AdbGate';
import { SourceTag } from '../components/SourceTag';
import { useT } from '../i18n';

const KIB = 1024;
const MIB = KIB * KIB;
const MINUTE_END = 'YYYY-MM-DD HH:mm'.length;
const CAPTURE_STATUS_KEYS = {
  running: 'adb.capture.running',
  done: 'adb.capture.done',
  partial: 'adb.capture.partial',
} as const;

/** `2026-11-08-102030` shown as `2026-11-08 10:20`. */
export function captureLabel(id: string): string {
  const date = id.slice(0, 'YYYY-MM-DD'.length);
  const time = id.slice('YYYY-MM-DD-'.length);
  return `${date} ${time.slice(0, 2)}:${time.slice(2, 4)}`.slice(0, MINUTE_END);
}

function formatSize(bytes: number): string {
  return bytes >= MIB
    ? `${(bytes / MIB).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / KIB))} KB`;
}

function useCaptures(trigger: string): CaptureSummary[] {
  const [captures, setCaptures] = useState<CaptureSummary[]>([]);
  useEffect(() => {
    void window.phoneDoctor.listCaptures().then(setCaptures);
  }, [trigger]);
  return captures;
}

function Finding({ finding }: { finding: LogFinding }) {
  const t = useT();
  return (
    <li className="finding">
      <span className="verdict-badge">{t('certainty.possible')}</span>
      <p>{t(finding.key)}</p>
      <p className="muted finding-line">
        {t('logs.matchedLine')}:{' '}
        <code className="finding-code">{finding.line}</code>
      </p>
    </li>
  );
}

function BootReason({ capture }: { capture: CaptureSummary }) {
  const t = useT();
  return (
    <section className="card boot-reason">
      <h3 className="card-title">
        {t('logs.bootReason')} <SourceTag source="adb" />
      </h3>
      {capture.bootReason.length === 0 ? (
        <p className="muted">{t('logs.noBootReason')}</p>
      ) : (
        <ul className="finding-list">
          {capture.bootReason.map((entry) => (
            <li key={entry.name}>
              {entry.name}: <code className="finding-code">{entry.value}</code>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function FindingsPanel({ capture }: { capture: CaptureSummary }) {
  const t = useT();
  return (
    <section className="card findings">
      <h3 className="card-title">
        {t('logs.findings')}: {captureLabel(capture.id)}
      </h3>
      {capture.findings.length === 0 ? (
        <p className="muted">{t('logs.noFindings')}</p>
      ) : (
        <>
          <p className="muted">{t('logs.findingNote')}</p>
          <ul className="finding-list">
            {capture.findings.map((finding) => (
              <Finding key={finding.pattern} finding={finding} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function CaptureTable(props: {
  captures: CaptureSummary[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  const t = useT();
  return (
    <table className="data-table capture-table">
      <thead>
        <tr>
          <th>{t('col.capture')}</th>
          <th>{t('col.files')}</th>
          <th>{t('col.size')}</th>
          <th>{t('col.found')}</th>
        </tr>
      </thead>
      <tbody>
        {props.captures.map((capture) => (
          <tr
            key={capture.id}
            className={capture.id === props.selected ? 'row-selected' : ''}
          >
            <td>
              <button
                type="button"
                className="link-button"
                onClick={() => props.onSelect(capture.id)}
              >
                {captureLabel(capture.id)}
              </button>
            </td>
            <td>{capture.files}</td>
            <td>{formatSize(capture.bytes)}</td>
            <td>{capture.findings.length}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface LogsProps {
  adb: AdbState | null;
  snapshot: PortSnapshot | null;
}

export function Logs({ adb, snapshot }: LogsProps) {
  const t = useT();
  const captures = useCaptures(adb?.captureStatus ?? 'idle');
  const [picked, setPicked] = useState<string | null>(null);
  const selected = captures.find((c) => c.id === picked) ?? captures[0];
  const status = adb?.captureStatus ?? 'idle';
  return (
    <section className="view">
      <h2 className="view-title">{t('tab.logs')}</h2>
      <AdbGate adb={adb} snapshot={snapshot} />
      <p className="muted capture-status" role="status">
        {status === 'idle' ? null : (
          <>
            <SourceTag source="adb" /> {t(CAPTURE_STATUS_KEYS[status])}
          </>
        )}
      </p>
      <h3 className="section-title">{t('logs.captures')}</h3>
      {selected === undefined ? (
        <p className="muted">{t('logs.empty')}</p>
      ) : (
        <>
          <CaptureTable
            captures={captures}
            selected={selected.id}
            onSelect={setPicked}
          />
          <div className="actions">
            <button
              type="button"
              className="button show-capture"
              onClick={() => void window.phoneDoctor.showCapture(selected.id)}
            >
              {t('logs.showInFinder')}
            </button>
          </div>
          <BootReason capture={selected} />
          <FindingsPanel capture={selected} />
        </>
      )}
      <p className="note muted">{t('logs.local')}</p>
    </section>
  );
}
