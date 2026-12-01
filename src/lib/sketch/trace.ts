// Tracing a 2D graph, as a graphing calculator does: the point on a curve nearest the pointer, with
// its coordinates (exactly on a curve y = …, its value at the pointer's x; any other, where its
// drawn line passes), and the marked points (crossings, turns) nearest it.

import { coord, type PlotGeom, type PlotSpec } from './plot';

/** A path's lines (M … L …), as points. */
export function pathPoints(d: string): number[][][] {
  const lines: number[][][] = [];
  for (const part of d.split('M')) {
    if (!part) continue;
    const pts = part.replace(/Z$/, '').split('L').map((q) => q.split(',').map(Number)).filter((q) => q.length === 2 && q.every(Number.isFinite));
    if (pts.length > 1) lines.push(pts);
  }
  return lines;
}

/** The nearest point to `p` on a segment from `a` to `b`, and how far it is. */
function onSegment(p: number[], a: number[], b: number[]): { q: number[]; d: number } {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  const q = [a[0] + dx * t, a[1] + dy * t];
  return { q, d: Math.hypot(p[0] - q[0], p[1] - q[1]) };
}

/** A point traced: where it is (box coordinates and the graph's), its function, and as said. */
export type Traced = { x: number; y: number; vx: number; vy: number; i: number; label: string };

/** Box coordinates to the graph's, in the plotting area. */
export function toData(g: Pick<PlotGeom, 'area' | 'ranges'>, sx: number, sy: number): [number, number] {
  const { area, ranges } = g;
  return [ranges.x[0] + ((sx - area.x) / area.w) * (ranges.x[1] - ranges.x[0]), ranges.y[1] - ((sy - area.y) / area.h) * (ranges.y[1] - ranges.y[0])];
}

/** A point as a mark says it: (x, y). */
export const pointLabel = (x: number, y: number) => `(${coord(x)}, ${coord(y)})`;

/**
 * The point on a curve nearest box point `p`, within `reach` (null: none so near). Not a vector
 * field's arrows, nor a hidden curve's (it isn't drawn).
 */
export function traceAt(spec: PlotSpec, g: PlotGeom, p: number[], reach = 14, lines?: Map<string, number[][][]>): Traced | null {
  let best: { q: number[]; d: number; i: number } | null = null;
  for (const c of g.curves) {
    const fn = spec.fns[c.i];
    if (!fn || fn.field || fn.hidden) continue;
    let ls = lines?.get(c.d);
    if (!ls) (ls = pathPoints(c.d)), lines?.set(c.d, ls);
    for (const line of ls)
      for (let k = 1; k < line.length; k++) {
        const s = onSegment(p, line[k - 1], line[k]);
        if (s.d <= reach && (!best || s.d < best.d)) best = { ...s, i: c.i };
      }
  }
  if (!best) return null;
  let [vx, vy] = toData(g, best.q[0], best.q[1]);
  const fn = spec.fns[best.i];
  // (a curve y = …: exactly on it, at the pointer's x)
  if (fn.solve === 'y' && fn.f && !fn.region && !fn.curve) {
    const x = toData(g, p[0], p[1])[0], y = fn.f(x);
    if (Number.isFinite(y)) {
      const s = g.at(x, y);
      if (Math.hypot(s.x - p[0], s.y - p[1]) <= reach * 1.5) (vx = x), (vy = y), (best.q = [s.x, s.y]);
    }
  }
  return { x: best.q[0], y: best.q[1], vx, vy, i: best.i, label: pointLabel(vx, vy) };
}

/** The marked point (crossing, turn) nearest box point `p`, within `reach`. */
export function markAt(g: PlotGeom, p: number[], reach = 10): PlotGeom['marks'][number] | null {
  let best: PlotGeom['marks'][number] | null = null, bd = reach;
  for (const m of g.marks) {
    const d = Math.hypot(m.x - p[0], m.y - p[1]);
    if (d <= bd) (bd = d), (best = m);
  }
  return best;
}
