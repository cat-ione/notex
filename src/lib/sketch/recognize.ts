// A stroke drawn roughly, as the shape it was meant to be: a line, a box, an ellipse or a
// diamond (when the pen is held still at its end, see Sketcher). Null: not one of them.

import { segDist, simplify, type Box, type Pt } from './shapes';

export type Recognized = { k: 'line'; a: Pt; b: Pt } | { k: 'rect' | 'ellipse' | 'diamond'; box: Box };

const pairs = (pts: number[]): Pt[] => {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < pts.length; i += 3) out.push({ x: pts[i], y: pts[i + 1] });
  return out;
};

export function recognize(pts: number[]): Recognized | null {
  const ps = pairs(pts);
  if (ps.length < 3) return null;
  let len = 0;
  for (let i = 1; i < ps.length; i++) len += Math.hypot(ps[i].x - ps[i - 1].x, ps[i].y - ps[i - 1].y);
  if (len < 16) return null;
  const a = ps[0], z = ps[ps.length - 1];
  const gap = Math.hypot(z.x - a.x, z.y - a.y);
  // nearly straight from end to end: a line
  const dev = Math.max(...ps.map((p) => segDist(p, a, z)));
  if (gap > 0.6 * len && dev < Math.max(4, 0.06 * gap)) return { k: 'line', a, b: z };
  // ends close together: a closed shape
  if (gap > 0.22 * len) return null;
  const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
  const box: Box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  if (box.w < 8 || box.h < 8) return null;
  const diag = Math.hypot(box.w, box.h);
  // its corners: the points a coarse simplification keeps (the ends are one corner, or none)
  const flat = ps.flatMap((p) => [p.x, p.y, 0.5]);
  const corners = pairs(simplify([...flat, a.x, a.y, 0.5], diag * 0.09)).slice(0, -1);
  const near = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y) < diag * 0.2;
  const boxCorners = [{ x: box.x, y: box.y }, { x: box.x + box.w, y: box.y }, { x: box.x + box.w, y: box.y + box.h }, { x: box.x, y: box.y + box.h }];
  const mids = [{ x: box.x + box.w / 2, y: box.y }, { x: box.x + box.w, y: box.y + box.h / 2 }, { x: box.x + box.w / 2, y: box.y + box.h }, { x: box.x, y: box.y + box.h / 2 }];
  // round: points stay about as far from the middle as an ellipse's outline is (a box's or a
  // diamond's are some 15–19% off it on average)
  const c = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  const off = ps.map((p) => Math.abs(Math.hypot((p.x - c.x) / (box.w / 2), (p.y - c.y) / (box.h / 2)) - 1));
  const round = off.reduce((s, v) => s + v, 0) / off.length;
  if (round < 0.1) return { k: 'ellipse', box };
  // (each of the four found: near a corner of the box, or near the middle of its sides)
  const hits = (targets: Pt[]) => targets.filter((t) => corners.some((c) => near(c, t))).length;
  if (corners.length >= 3 && corners.length <= 6) {
    if (hits(boxCorners) >= 3) return { k: 'rect', box };
    if (hits(mids) >= 3) return { k: 'diamond', box };
  }
  return round < 0.14 ? { k: 'ellipse', box } : null;
}

/**
 * How quick a scratch's passes are: each in this long at most, or (a long one, across a line
 * of text) at this speed at least, in pixels a millisecond. Half of them, so a pause at an end
 * doesn't count.
 */
export const SCRATCH_PASS_MS = 200;
export const SCRATCH_SPEED = 0.6;

/**
 * A stroke scratched back and forth (to scratch something out), as its passes: four or more
 * along one direction, each turning back over the last, whether in one place or zigzagging along
 * a line of text. Null: not a scratch (a line, a loop, a wave that moves on further than it goes
 * back). Each pass is its points, as in `pts` (x, y, pressure). Given when each point was drawn
 * (ms), the passes must be quick, as a scratch is: drawn slowly, it's a drawing that looks like one.
 */
export function scratchPasses(pts: number[], times?: number[]): number[][] | null {
  const ps = pairs(pts);
  if (ps.length < 8) return null;
  const len = [0];
  for (let i = 1; i < ps.length; i++) len.push(len[i - 1] + Math.hypot(ps[i].x - ps[i - 1].x, ps[i].y - ps[i - 1].y));
  const total = len[len.length - 1];
  if (!total) return null;
  // the way it goes back and forth: with how far it moves on taken out (a zigzag along a line moves
  // along it further than up and down, but it's the up and down that turns back), its steps' direction
  const a = ps[0], z = ps[ps.length - 1];
  const q = ps.map((p, i) => ({ x: p.x - ((z.x - a.x) * len[i]) / total, y: p.y - ((z.y - a.y) * len[i]) / total }));
  let xx = 0, yy = 0, xy = 0;
  for (let i = 1; i < q.length; i++) {
    const dx = q[i].x - q[i - 1].x, dy = q[i].y - q[i - 1].y;
    (xx += dx * dx), (yy += dy * dy), (xy += dx * dy);
  }
  const ang = 0.5 * Math.atan2(2 * xy, xx - yy), u = { x: Math.cos(ang), y: Math.sin(ang) };
  const along = q.map((p) => p.x * u.x + p.y * u.y), across = ps.map((p) => p.y * u.x - p.x * u.y);
  const extent = Math.max(...along) - Math.min(...along);
  if (extent < 8) return null;
  // where it turns back (once it's come back past a margin: a wobble isn't a turn)
  const margin = Math.max(3, extent * 0.2);
  const turns = [0];
  let dir = 0, far = 0;
  for (let i = 1; i < along.length; i++) {
    const s = along[i];
    if (dir === 0) {
      if (Math.abs(s - along[far]) > margin) (dir = Math.sign(s - along[far])), (far = i);
    } else if ((s - along[far]) * dir > 0) far = i;
    else if (Math.abs(s - along[far]) > margin) turns.push(far), (dir = -dir), (far = i);
  }
  turns.push(along.length - 1);
  const spans = turns.slice(1).map((t, i) => [turns[i], t]).filter(([a, b]) => Math.abs(along[b] - along[a]) > margin);
  if (spans.length < 4) return null;
  const mean = spans.reduce((n, [a, b]) => n + Math.abs(along[b] - along[a]), 0) / spans.length;
  // (how far it moves on with each pass, against how long a pass is)
  const drift = (Math.max(...across) - Math.min(...across)) / spans.length;
  if (drift > 1.5 * mean) return null;
  if (times && times.length === ps.length) {
    const quick = spans.filter(([a, b]) => {
      const ms = times[b] - times[a];
      return ms <= SCRATCH_PASS_MS || (len[b] - len[a]) / ms >= SCRATCH_SPEED;
    });
    if (quick.length * 2 < spans.length) return null;
  }
  return spans.map(([a, b]) => pts.slice(a * 3, b * 3 + 3));
}

/**
 * A recognized shape as a stroke's points (x, y, pressure): a straight line, a box's or a
 * diamond's corners round, an ellipse in short steps. (A highlighter's stroke straightened
 * stays a stroke, so it keeps a highlighter's look.)
 */
export function outline(r: Recognized): number[] {
  const at = (ps: Pt[]) => ps.flatMap((p) => [p.x, p.y, 0.5]);
  if (r.k === 'line') return at([r.a, r.b]);
  const { x, y, w, h } = r.box;
  if (r.k === 'rect') return at([{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }, { x, y }]);
  if (r.k === 'diamond') return at([{ x: x + w / 2, y }, { x: x + w, y: y + h / 2 }, { x: x + w / 2, y: y + h }, { x, y: y + h / 2 }, { x: x + w / 2, y }]);
  const n = 48;
  return at(Array.from({ length: n + 1 }, (_, i) => ({ x: x + w / 2 + (w / 2) * Math.cos((i / n) * 2 * Math.PI), y: y + h / 2 + (h / 2) * Math.sin((i / n) * 2 * Math.PI) })));
}
