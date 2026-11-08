import type { BatterySample } from '../../shared/adb';

export const CHART_WIDTH = 480;
export const CHART_HEIGHT = 160;
export const PLOT = { left: 36, right: 472, top: 10, bottom: 146 } as const;
const MAX_LEVEL = 100;

export interface ChartPoint {
  x: number;
  y: number;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

export function levelToY(level: number): number {
  const clamped = Math.min(MAX_LEVEL, Math.max(0, level));
  const height = PLOT.bottom - PLOT.top;
  return round(PLOT.bottom - (clamped / MAX_LEVEL) * height);
}

/** Maps samples onto the plot: time to x, level (0 to 100) to y. */
export function buildChartPoints(samples: BatterySample[]): ChartPoint[] {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (first === undefined || last === undefined) {
    return [];
  }
  const span = last.at - first.at;
  const width = PLOT.right - PLOT.left;
  return samples.map((sample) => ({
    x: round(
      span === 0
        ? PLOT.right
        : PLOT.left + ((sample.at - first.at) / span) * width,
    ),
    y: levelToY(sample.level),
  }));
}

/** Value of an SVG `points` attribute. */
export function toPolyline(points: ChartPoint[]): string {
  return points.map((point) => `${point.x},${point.y}`).join(' ');
}
