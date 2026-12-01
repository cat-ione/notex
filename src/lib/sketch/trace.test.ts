import { describe, expect, it } from 'vitest';
import { parsePlot, plotGeometry } from './plot';
import { markAt, pathPoints, traceAt } from './trace';

const box = { x: 0, y: 0, w: 400, h: 300 };

describe('tracing a graph', () => {
  it('reads a path into its lines', () => {
    expect(pathPoints('M0,0L1,1L2,0M5,5L6,6')).toEqual([[[0, 0], [1, 1], [2, 0]], [[5, 5], [6, 6]]]);
  });
  it('finds the point on a curve y = … at the pointer’s x, exactly, with its coordinates', () => {
    const spec = parsePlot('y = x^2\nx: -2..2\ny: -1..4');
    const g = plotGeometry(spec, box);
    const at = g.at(1, 1);
    const t = traceAt(spec, g, [at.x + 0.5, at.y - 3])!;
    expect(t.i).toBe(0);
    expect(t.vy).toBeCloseTo(t.vx * t.vx, 6);
    expect(t.label).toMatch(/^\(1(\.\d+)?, 1(\.\d+)?\)$/);
  });
  it('finds none far from every curve, and none on a hidden one', () => {
    const spec = parsePlot('y = 0\nx: -2..2\ny: -2..2');
    const g = plotGeometry(spec, box);
    const far = g.at(0, 1.5);
    expect(traceAt(spec, g, [far.x, far.y])).toBeNull();
    const hidden = parsePlot('y = 0\nx: -2..2\ny: -2..2', { hidden: [true] });
    const on = g.at(0, 0);
    expect(traceAt(hidden, plotGeometry(hidden, box), [on.x, on.y])).toBeNull();
  });
  it('traces a circle (traced where it holds) along its drawn line', () => {
    const spec = parsePlot('x^2 + y^2 = 1\nx: -2..2\ny: -2..2');
    const g = plotGeometry(spec, box);
    const p = g.at(1, 0);
    const t = traceAt(spec, g, [p.x + 3, p.y])!;
    expect(Math.hypot(t.vx, t.vy)).toBeCloseTo(1, 1);
  });
  it('finds the marked point nearest the pointer', () => {
    const spec = parsePlot('y = x^2 - 1\nx: -2..2\ny: -2..3');
    const g = plotGeometry(spec, box);
    const turn = g.at(0, -1);
    expect(markAt(g, [turn.x + 2, turn.y + 2])?.label).toBe('(0, −1)');
  });
});
