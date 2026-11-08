import type { ReactNode } from 'react';
import {
  readingOf,
  type AdbState,
  type BatteryInfo,
  type BatterySample,
} from '../../shared/adb';
import type { PortSnapshot } from '../../shared/types';
import { AdbGate } from '../components/AdbGate';
import { LastKnownNote } from '../components/LastKnownNote';
import { SourceTag } from '../components/SourceTag';
import { isTranslationKey, useT, type Translate } from '../i18n';
import {
  buildChartPoints,
  CHART_HEIGHT,
  CHART_WIDTH,
  levelToY,
  PLOT,
  toPolyline,
} from '../lib/battery-chart';
import { formatDateTime } from '../lib/format';

const MV_PER_V = 1000;
const GRID_LEVELS = [0, 50, 100];

function Field(props: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <span className="field-label">{props.label}</span>
      <span className="field-value">{props.children}</span>
    </div>
  );
}

function coded(
  prefix: 'battery.health' | 'battery.status',
  code: number | null,
  t: Translate,
): string {
  const key = `${prefix}.${code}`;
  return code !== null && isTranslationKey(key) ? t(key) : t('value.unknown');
}

function orUnknown(value: string | null, t: Translate): string {
  return value ?? t('value.unknown');
}

function BatteryCard({
  battery,
  lastKnownAt,
}: {
  battery: BatteryInfo;
  lastKnownAt: number | null;
}) {
  const t = useT();
  const { level, voltageMv, temperatureC, cycleCount } = battery;
  return (
    <section className="card battery-card">
      <h3 className="card-title">
        {t('tab.battery')} <SourceTag source="adb" />{' '}
        <LastKnownNote at={lastKnownAt} />
      </h3>
      <Field label={t('battery.level')}>
        {orUnknown(level === null ? null : `${level}%`, t)}
      </Field>
      <Field label={t('battery.voltage')}>
        {orUnknown(
          voltageMv === null ? null : `${(voltageMv / MV_PER_V).toFixed(2)} V`,
          t,
        )}
      </Field>
      <Field label={t('battery.temperature')}>
        {orUnknown(
          temperatureC === null ? null : `${temperatureC.toFixed(1)} °C`,
          t,
        )}
      </Field>
      <Field label={t('battery.health')}>
        {coded('battery.health', battery.health, t)}
      </Field>
      <Field label={t('battery.status')}>
        {coded('battery.status', battery.status, t)}
      </Field>
      <Field label={t('battery.cycles')}>
        {cycleCount === null ? t('battery.noCycles') : cycleCount}
      </Field>
    </section>
  );
}

function LevelChart({ samples }: { samples: BatterySample[] }) {
  const t = useT();
  const points = buildChartPoints(samples);
  const last = points[points.length - 1];
  return (
    <svg
      className="battery-chart"
      viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
      role="img"
      aria-label={t('battery.chartLabel')}
    >
      {GRID_LEVELS.map((level) => (
        <g key={level}>
          <line
            className="chart-grid"
            x1={PLOT.left}
            x2={PLOT.right}
            y1={levelToY(level)}
            y2={levelToY(level)}
          />
          <text
            className="chart-label"
            x={PLOT.left - 6}
            y={levelToY(level) + 4}
          >
            {level}%
          </text>
        </g>
      ))}
      {points.length > 1 ? (
        <polyline className="chart-line" points={toPolyline(points)} />
      ) : null}
      {last ? (
        <circle className="chart-dot" cx={last.x} cy={last.y} r={3} />
      ) : null}
    </svg>
  );
}

function ChartCard({ samples }: { samples: BatterySample[] }) {
  const t = useT();
  const first = samples[0];
  const last = samples[samples.length - 1];
  return (
    <section className="card battery-chart-card">
      <h3 className="card-title">{t('battery.chart')}</h3>
      {first && last ? (
        <>
          <LevelChart samples={samples} />
          <p className="legend muted chart-range">
            {formatDateTime(first.at)} - {formatDateTime(last.at)}
          </p>
        </>
      ) : (
        <p className="muted">{t('battery.noSamples')}</p>
      )}
      <p className="legend muted">{t('battery.chartHint')}</p>
    </section>
  );
}

interface BatteryProps {
  adb: AdbState | null;
  snapshot: PortSnapshot | null;
}

export function Battery({ adb, snapshot }: BatteryProps) {
  const t = useT();
  const ready = adb?.availability === 'ready';
  const reading = adb === null ? null : readingOf(adb, 'battery');
  return (
    <section className="view">
      <h2 className="view-title">{t('tab.battery')}</h2>
      <AdbGate adb={adb} snapshot={snapshot} />
      {ready && reading === null ? (
        <p className="muted">{t('battery.waiting')}</p>
      ) : null}
      {reading === null ? null : (
        <div className="battery-layout">
          <BatteryCard
            battery={reading.value}
            lastKnownAt={reading.lastKnownAt}
          />
          <ChartCard samples={adb?.samples ?? []} />
        </div>
      )}
    </section>
  );
}
