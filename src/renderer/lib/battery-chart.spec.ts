import { describe, expect, it } from 'vitest';
import { buildChartPoints, levelToY, PLOT, toPolyline } from './battery-chart';

describe('battery chart', () => {
  it('maps 100 percent to the top and 0 to the bottom', () => {
    expect(levelToY(100)).toBe(PLOT.top);
    expect(levelToY(0)).toBe(PLOT.bottom);
    expect(levelToY(150)).toBe(PLOT.top);
    expect(levelToY(-5)).toBe(PLOT.bottom);
  });

  it('spreads samples over the plot width in time order', () => {
    const points = buildChartPoints([
      { at: 1000, level: 100 },
      { at: 2000, level: 50 },
      { at: 3000, level: 0 },
    ]);
    expect(points.map((point) => point.x)).toEqual([
      PLOT.left,
      (PLOT.left + PLOT.right) / 2,
      PLOT.right,
    ]);
    expect(points[2]?.y).toBe(PLOT.bottom);
  });

  it('puts a lone sample at the right edge and handles no samples', () => {
    expect(buildChartPoints([{ at: 5, level: 40 }])).toHaveLength(1);
    expect(buildChartPoints([{ at: 5, level: 40 }])[0]?.x).toBe(PLOT.right);
    expect(buildChartPoints([])).toEqual([]);
  });

  it('serializes points for an SVG polyline', () => {
    expect(
      toPolyline([
        { x: 1, y: 2 },
        { x: 3, y: 4 },
      ]),
    ).toBe('1,2 3,4');
  });
});
