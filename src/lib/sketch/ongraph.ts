// Drawing on a graph: a stroke (or a loose line) drawn inside a 2D graph's plotting area is on
// it (`on`), and goes where the graph's values go as the graph is zoomed, panned, moved or
// resized, so a tangent drawn on a curve stays on it. What goes past the graph's edge is cut
// off where it's drawn (see SketchShapes), not here: zoomed back, it comes back.

import type { Id } from '../model';
import { bounds, scaled, type Box, type BoxShape, type Pt, type Shape } from './shapes';

/** A 2D graph as it's laid out: its plotting area, and the x and y it shows there. */
export type GraphView = { area: Box; x: [number, number]; y: [number, number] };

/** Where a graph's old plotting area is now, as the graph shows its values (null: not moved). */
export function graphMove(was: GraphView, now: GraphView): Box | null {
  const dx = now.x[1] - now.x[0], dy = now.y[1] - now.y[0];
  if (!(dx > 0) || !(dy > 0) || !(was.x[1] > was.x[0]) || !(was.y[1] > was.y[0])) return null;
  const X = (v: number) => now.area.x + ((v - now.x[0]) / dx) * now.area.w;
  const Y = (v: number) => now.area.y + ((now.y[1] - v) / dy) * now.area.h;
  const to = { x: X(was.x[0]), y: Y(was.y[1]), w: X(was.x[1]) - X(was.x[0]), h: Y(was.y[0]) - Y(was.y[1]) };
  const a = was.area;
  return Math.abs(to.x - a.x) + Math.abs(to.y - a.y) + Math.abs(to.w - a.w) + Math.abs(to.h - a.h) < 1e-6 ? null : to;
}

/** Can it be drawn on a graph? (a stroke, or a line not attached to anything) */
const onable = (s: Shape) => s.k === 'ink' || (s.k === 'line' && !s.a.to && !s.b.to);
const inside = (p: Pt, b: Box) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
const same = (a: Shape, b: Shape) => a === b || JSON.stringify(a) === JSON.stringify(b);
/** (what a graph's layout depends on) */
const layoutKey = (s: BoxShape) => JSON.stringify([s.x, s.y, s.w, s.h, s.label, s.params, s.hidden, s.tables, s.meets]);

/**
 * The shapes as they're to be written (`list`, from `before`): what's on a graph that changed
 * goes with it, and each of `drawn` (else each new shape) that was drawn or moved is on the
 * graph its middle is in, or on none. `view`: a graph's layout (null for a 3D one). Returns the
 * list and the shapes it moved.
 */
export function followGraphs(before: Shape[], list: Shape[], drawn: Set<Id> | null, view: (s: BoxShape) => GraphView | null): { list: Shape[]; moved: Id[] } {
  const plots = list.filter((s): s is BoxShape => s.k === 'plot');
  if (!plots.length) return { list, moved: [] };
  const was = new Map(before.map((s) => [s.id, s]));
  const go = new Map<Id, [Box, Box]>();
  for (const p of plots) {
    const o = was.get(p.id);
    if (!o || o.k !== 'plot' || layoutKey(o) === layoutKey(p) || !list.some((s) => s.on === p.id)) continue;
    const a = view(o), b = view(p), to = a && b && graphMove(a, b);
    if (a && to) go.set(p.id, [a.area, to]);
  }
  const moved = new Set<Id>();
  let out = list.map((s) => {
    const m = s.on ? go.get(s.on) : undefined, o = was.get(s.id);
    // (moved along with it already, as when both were dragged: not twice)
    if (!m || !o || !same(o, s)) return s;
    moved.add(s.id);
    return scaled(s, m[0], m[1]);
  });
  const fresh = drawn ?? new Set(list.filter((s) => !was.has(s.id)).map((s) => s.id));
  out = out.map((s) => {
    if (!fresh.has(s.id) || moved.has(s.id) || !onable(s)) return s;
    const o = was.get(s.id);
    if (o && same(o, s)) return s;
    const b = bounds(s), c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    // (the topmost graph there)
    let on: Id | undefined;
    for (const p of plots) {
      const v = view(p);
      if (v && inside(c, v.area)) on = p.id;
    }
    if (on === s.on) return s;
    const { on: _, ...rest } = s;
    return (on ? { ...rest, on } : rest) as Shape;
  });
  return { list: out, moved: [...moved] };
}
