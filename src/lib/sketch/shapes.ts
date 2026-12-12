// Diagrams and sketches: the shapes, and the geometry to draw, hit, move and connect them.
//
// The same shapes live in a diagram block (in its own coordinates) and on top of a note
// (each pinned to the block under it, see Placed). Lines can end on a shape (`to`): that end
// follows the shape, meeting its outline on the side facing the other end.

import { uid, type Id } from '../model';

import type { Table } from './plot';
export type Pt = { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };

/** Stroke width, thin to bold. */
export type Width = 1 | 2 | 3;
export const WIDTHS: Width[] = [1, 2, 3];
/** The line's width in pixels (a pen stroke's at full pressure). */
export const strokePx = (w: Width | undefined) => [1.25, 2, 3.5][(w ?? 2) - 1];

/** How a shape's lines are drawn when not solid: dashed, or dotted. */
export type Dash = true | 'dot';
/**
 * How a 2D graph's axes are drawn (see plotGeometry): crossing where 0 is (no `style`), as a frame
 * round it, along its left and bottom edges, or none; `arrows` at their ends; `ticks`, fewer (below
 * 0) or more (above), -2 to 2; `minor`, small ticks between them; their numbers small, large or
 * none; `grid` false, no grid.
 */
export type AxesLook = { style?: 'frame' | 'edges' | 'none'; arrows?: true; ticks?: number; minor?: true; numbers?: 'small' | 'large' | 'none'; grid?: false };
export const AXES_STYLES = ['frame', 'edges', 'none'] as const;
/** A graph's curve's own line (see BoxShape's `looks`): its thickness, dashed or dotted. */
export type CurveLook = { width?: Width; dash?: Dash };
/** Solid, dashed, dotted, and round again (the - key and the dashes button). */
export const nextDash = (d: Dash | false | undefined): Dash | false => (!d ? true : d === true ? 'dot' : false);

type Base = {
  id: Id;
  /** An ink colour (see INKS); absent: the text colour. */
  color?: string;
  width?: Width;
  dash?: Dash;
  /** The graph it's drawn on: it follows the graph's values (see ongraph.ts). */
  on?: Id;
  /** The group it's in (ctrl+g): picked, moved and copied with the others in it. */
  group?: Id;
};
/**
 * A stroke of the pen: x, y and pressure (0–1) for each point. `pen`: drawn with a pen (its
 * width follows the pressure); `hl`: a highlighter's (wide, see-through).
 */
export type InkShape = Base & { k: 'ink'; pts: number[]; pen?: true; hl?: true };
/** A highlighter's width. */
export const HL_PX = 16;
/** A line's end: where it is, and the shape it's attached to (if any). */
/**
 * A line's end: where it is, or on another line (`to`, `t`: how far along it, 0 at its first
 * end and 1 at its other: it stays there as that line moves), or on a box (`to`) — at its spot on the box (`at`, as fractions
 * of its width and height: it goes where the box goes), or with no spot, where the line
 * meets the box's edge.
 */
export type End = Pt & { to?: Id; at?: Pt; t?: number };
export type Head = 'none' | 'end' | 'both';
/** What a line's end (or its middle, or its bends) can have: an arrowhead, a filled one, a bar across it, two bars, a dot, an open circle, a cross. */
export type EndMark = 'arrow' | 'triangle' | 'bar' | 'dbar' | 'dot' | 'circle' | 'cross';
export const END_MARKS: EndMark[] = ['arrow', 'triangle', 'bar', 'dbar', 'dot', 'circle', 'cross'];
/** How a line is drawn other than straight along it: a wave, a zigzag, a spring, or a ruler's ticks. */
export type LineForm = 'wave' | 'zigzag' | 'coil' | 'ruler';
export const LINE_FORMS: LineForm[] = ['wave', 'zigzag', 'coil', 'ruler'];
/** The next way to draw a line: straight, then each form in turn, then straight again. */
export const nextForm = (f: LineForm | undefined): LineForm | undefined => LINE_FORMS[(f ? LINE_FORMS.indexOf(f) : -1) + 1];
/**
 * A line, with an optional label at its middle. `head`: which ends have an arrowhead, unless
 * `tail` (at `a`) or `tip` (at `b`) says what that end has; `mid`: a mark at its middle,
 * pointing the way it goes; `bends`: one at each bend point. (See marksOf.) `form`: drawn as a
 * wave, a zigzag, a spring or a ruler along its path.
 */
export type LineShape = Base & { k: 'line'; a: End; b: End; head: Head; tail?: EndMark | 'none'; tip?: EndMark | 'none'; mid?: EndMark; bends?: EndMark; label?: string; via?: Pt[]; smooth?: true; form?: LineForm };
/** A line's marks: at its first end, its other end, its middle and its bends (null: none). */
export type Marks = { a: EndMark | null; b: EndMark | null; mid: EndMark | null; bends?: EndMark | null };
/** A box, ellipse or diamond (with a label inside), or a text (a label with no outline). */
/**
 * `plot`: a graph of the functions its label says (see plot.ts); `view`: how a 3D one is turned;
 * `colors`: each function's own ink colour, in the order the graph reads them ('' the text
 * colour; null or past the end: the graph's own colours, see curveColor); `opacity`: how much a
 * 3D one's surfaces hide what's behind them (1 solid; absent, see render3d's OPACITY); `hidden`:
 * the functions not drawn, as `colors` has them; `tables`: its tables of points (see plot.ts);
 * `contours`: a 3D one's surfaces with contour lines; `meets`: false, where they meet not drawn;
 * `looks`: each function's own line, thinner or thicker, dashed or dotted, as `colors` has them;
 * `axes`: how a 2D one's axes are drawn; `floor`: a 3D one's contour lines on its box's floor;
 * `colorScale`: its surfaces coloured by height; `flow`: its vector fields with trajectories, from
 * `starts` (x and y each), else from points spread over it.
 */
/**
 * `round`: a box with round corners; `turns`: how many times a spiral goes round; `sym`: the
 * sign a point is marked with.
 */
export type BoxKind = 'rect' | 'ellipse' | 'diamond' | 'polygon' | 'arc' | 'brace' | 'spiral' | 'point' | 'text' | 'plot';
export type BoxShape = Base & Box & { k: BoxKind; label?: string; fill?: boolean; view?: [number, number]; params?: Record<string, number>; colors?: (string | null)[]; looks?: (CurveLook | null)[]; axes?: AxesLook; floor?: true; colorScale?: true; flow?: true; starts?: [number, number][]; opacity?: number; hidden?: boolean[]; tables?: Table[]; contours?: boolean; meets?: boolean; rot?: number; sides?: number; pts?: Pt[]; from?: number; to?: number; pie?: true; round?: true; turns?: number; sym?: PointSym };
export type Shape = InkShape | LineShape | BoxShape;
export type ShapeKind = Shape['k'];

/** A shape on top of a note: pinned to a block (`at`), in coordinates from that block's top left. */
export type Placed = Shape & { at: Id };

export const BOX_KINDS: BoxKind[] = ['rect', 'ellipse', 'diamond', 'polygon', 'arc', 'brace', 'spiral', 'point', 'text', 'plot'];
export const isBox = (s: Shape): s is BoxShape => (BOX_KINDS as string[]).includes(s.k);

// ── making them ──

export const inkShape = (pts: number[], pen: boolean, style: Partial<Base> = {}): InkShape => ({ id: uid(), k: 'ink', pts, ...(pen ? { pen: true as const } : {}), ...style });
export const lineShape = (a: End, b: End, head: Head, style: Partial<Base> = {}): LineShape => ({ id: uid(), k: 'line', a, b, head, ...style });

/** What a line has at its ends and its middle (see LineShape). */
export function marksOf(s: LineShape): Marks {
  const at = (own: EndMark | 'none' | undefined, arrow: boolean) => (own === 'none' ? null : (own ?? (arrow ? 'arrow' : null)));
  return { a: at(s.tail, s.head === 'both'), b: at(s.tip, s.head !== 'none'), mid: s.mid ?? null, ...(s.bends ? { bends: s.bends } : {}) };
}

/** Line `s` with marks `m`: its arrowheads in `head` where that says it, the rest in `tail`, `tip` and `mid`. */
export function withMarks(s: LineShape, m: Marks): LineShape {
  const { tail: _t, tip: _p, mid: _m, bends: _b, ...rest } = s;
  const n: LineShape = { ...rest, head: m.b === 'arrow' ? (m.a === 'arrow' ? 'both' : 'end') : 'none' };
  const plain = marksOf(n);
  if (plain.a !== m.a) n.tail = m.a ?? 'none';
  if (plain.b !== m.b) n.tip = m.b ?? 'none';
  if (m.mid) n.mid = m.mid;
  if (m.bends) n.bends = m.bends;
  return n;
}

/**
 * A mark's lines (each a list of points, `closed` round to its first), its circle if it's a dot or
 * a circle, whether it's filled, and how far short of where it's put the line stops (so it doesn't
 * poke through an arrowhead's point, or into a circle). (The page draws it as SVG, LaTeX as TikZ.)
 */
export type MarkGeom = { lines: Pt[][]; closed: boolean; circle?: { c: Pt; r: number }; filled: boolean; back: number };

/**
 * Mark `kind` drawn at `at`, on a line coming from `from` (`w`: the line's width). In the middle
 * (`mid`), an arrowhead's point goes past `at` by half its length, so it's centred there, and two
 * bars sit either side of it.
 */
export function markGeom(kind: EndMark, from: Pt, at: Pt, w: number, mid = false): MarkGeom {
  const len = Math.hypot(at.x - from.x, at.y - from.y) || 1, ux = (at.x - from.x) / len, uy = (at.y - from.y) / len;
  if (kind === 'arrow' || kind === 'triangle') {
    const L = 7 + w * 2.2, W = kind === 'arrow' ? 0.42 : 0.36, c = Math.cos(W) * L, s = Math.sin(W) * L;
    const tx = at.x + (mid ? (ux * L) / 2 : 0), ty = at.y + (mid ? (uy * L) / 2 : 0);
    const p1 = { x: tx - ux * c - uy * s, y: ty - uy * c + ux * s }, p2 = { x: tx - ux * c + uy * s, y: ty - uy * c - ux * s };
    return kind === 'arrow' ? { lines: [[p1, { x: tx, y: ty }, p2]], closed: false, filled: false, back: w } : { lines: [[p1, { x: tx, y: ty }, p2]], closed: true, filled: true, back: c * 0.85 };
  }
  if (kind === 'bar' || kind === 'dbar') {
    const h = 4 + w * 1.5, gap = 3 + w;
    // (two bars: the second further back along the line, or either side of the middle)
    const offs = kind === 'bar' ? [0] : mid ? [gap / 2, -gap / 2] : [0, -gap];
    return { lines: offs.map((o) => [{ x: at.x + ux * o - uy * h, y: at.y + uy * o + ux * h }, { x: at.x + ux * o + uy * h, y: at.y + uy * o - ux * h }]), closed: false, filled: false, back: 0 };
  }
  if (kind === 'cross') {
    // (across the line at 45° either way)
    const h = 3 + w * 1.2, r = Math.SQRT1_2, a = { x: (ux - uy) * r * h, y: (uy + ux) * r * h }, b = { x: (ux + uy) * r * h, y: (uy - ux) * r * h };
    return { lines: [[{ x: at.x - a.x, y: at.y - a.y }, { x: at.x + a.x, y: at.y + a.y }], [{ x: at.x - b.x, y: at.y - b.y }, { x: at.x + b.x, y: at.y + b.y }]], closed: false, filled: false, back: 0 };
  }
  const r = kind === 'dot' ? 2 + w * 0.9 : 2.5 + w;
  return { lines: [], closed: false, circle: { c: at, r }, filled: kind === 'dot', back: kind === 'circle' && !mid ? r : 0 };
}

/** A circle as SVG path data. */
const circleD = (c: Pt, r: number) => `M${r1(c.x - r)},${r1(c.y)}a${r1(r)},${r1(r)} 0 1,0 ${r1(2 * r)},0a${r1(r)},${r1(r)} 0 1,0 ${r1(-2 * r)},0Z`;

/** Mark `kind` (see markGeom) as SVG path data: whether it's filled, and how far short of `at` the line stops. */
export function markPath(kind: EndMark, from: Pt, at: Pt, w: number, mid = false): { d: string; filled: boolean; back: number } {
  const g = markGeom(kind, from, at, w, mid);
  const d = g.lines.map((l) => 'M' + l.map((p) => `${r1(p.x)},${r1(p.y)}`).join('L') + (g.closed ? 'Z' : '')).join('') + (g.circle ? circleD(g.circle.c, g.circle.r) : '');
  return { d, filled: g.filled, back: g.back };
}

/** Where a line's marks at its bends go: each bend point, and the point on the line just before it (the way the line goes there). */
export function bendPlaces(s: LineShape, find: Lookup): { from: Pt; at: Pt }[] {
  if (!s.via?.length) return [];
  // (a smooth line's curve has 16 points to a stretch, each bend point one of them)
  const ps = lineCurve(s, find), per = s.smooth ? 16 : 1;
  return s.via.map((_, i) => ({ from: ps[(i + 1) * per - 1], at: ps[(i + 1) * per] })).filter((b) => b.from && b.at);
}
export const boxShape = (k: BoxKind, box: Box, style: Partial<Base> & { label?: string; fill?: boolean; view?: [number, number]; params?: Record<string, number> } = {}): BoxShape => ({ id: uid(), k, ...normBox(box), ...style });

/** A box with a positive width and height (dragged up or left, it's turned round). */
export function normBox(b: Box): Box {
  return { x: Math.min(b.x, b.x + b.w), y: Math.min(b.y, b.y + b.h), w: Math.abs(b.w), h: Math.abs(b.h) };
}
export const boxOf = (a: Pt, b: Pt): Box => normBox({ x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y });

/** A copy with fresh ids; lines attached among the copied shapes stay attached to the copies, and groups are groups of copies. */
export function cloneShapes<S extends Shape>(list: S[]): S[] {
  const ids = new Map(list.map((s) => [s.id, uid()]));
  const groups = new Map<Id, Id>();
  return list.map((s) => {
    const c = structuredClone(s) as S;
    c.id = ids.get(s.id)!;
    if (c.group) {
      if (!groups.has(c.group)) groups.set(c.group, uid());
      c.group = groups.get(c.group);
    }
    if (c.on && ids.has(c.on)) c.on = ids.get(c.on);
    else delete c.on;
    if (c.k === 'line') {
      for (const e of [c.a, c.b]) {
        if (e.to && ids.has(e.to)) e.to = ids.get(e.to);
        else delete e.to;
      }
    }
    return c;
  });
}

// ── where they are ──

const pairs = (pts: number[]) => {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < pts.length; i += 3) out.push({ x: pts[i], y: pts[i + 1] });
  return out;
};
export const inkPoints = (s: InkShape) => pairs(s.pts);

export const centre = (b: Box): Pt => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** The shapes by id, for attached lines to find their ends. */
export type Lookup = (id: Id) => Shape | undefined;
export const lookupIn = (list: Shape[]): Lookup => {
  const m = new Map(list.map((s) => [s.id, s]));
  return (id) => m.get(id);
};

/** How far outside its outline a line attached to a shape stops. */
const GAP = 3;

/** p turned by `deg` degrees round c (clockwise on the page, as y goes down). */
export function turn(p: Pt, c: Pt, deg: number): Pt {
  if (!deg) return p;
  const r = (deg * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r), dx = p.x - c.x, dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}
/** A point on the page in a turned box's own frame (where it would be were the box not turned), and back. */
const intoBox = (s: BoxShape, p: Pt) => (s.rot ? turn(p, centre(s), -s.rot) : p);
const outOfBox = (s: BoxShape, p: Pt) => (s.rot ? turn(p, centre(s), s.rot) : p);

/** Where a ray from a box's middle towards `to` leaves its outline (plus `gap`). */
export function outlinePoint(s: BoxShape, to: Pt, gap = GAP): Pt {
  const c = centre(s), q = intoBox(s, to);
  let dx = q.x - c.x, dy = q.y - c.y;
  if (!dx && !dy) dy = 1;
  const hw = s.w / 2 + gap, hh = s.h / 2 + gap;
  let t: number;
  if (s.k === 'ellipse' || s.k === 'arc' || s.k === 'spiral' || s.k === 'point') t = 1 / Math.sqrt((dx * dx) / (hw * hw) + (dy * dy) / (hh * hh));
  else if (s.k === 'diamond') t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  else if (s.k === 'polygon') {
    // (where the ray crosses the nearest side, then the gap further along it)
    const ps = polygonPoints(s);
    let best = Infinity;
    for (let i = 0; i < ps.length; i++) {
      const a = ps[i], b = ps[(i + 1) % ps.length], ex = b.x - a.x, ey = b.y - a.y, den = dx * ey - dy * ex;
      if (!den) continue;
      const along = ((a.x - c.x) * ey - (a.y - c.y) * ex) / den, u = ((a.x - c.x) * dy - (a.y - c.y) * dx) / den;
      if (along > 0 && u >= -1e-9 && u <= 1 + 1e-9) best = Math.min(best, along);
    }
    t = (best === Infinity ? 0 : best) + gap / Math.hypot(dx, dy);
  }
  else t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  return outOfBox(s, { x: c.x + dx * t, y: c.y + dy * t });
}

/** The corners of a box as they are on the page (turned with it). */
export const corners = (s: BoxShape): Pt[] => [
  { x: s.x, y: s.y }, { x: s.x + s.w, y: s.y }, { x: s.x + s.w, y: s.y + s.h }, { x: s.x, y: s.y + s.h },
].map((p) => outOfBox(s, p));

/**
 * A line's two ends, as drawn: an end attached to a shape meets its outline, facing the other
 * end (or the other shape's middle), or the bend point next to it.
 */
export function lineEnds(s: LineShape, find: Lookup, depth = 0): [Pt, Pt] {
  const ta = s.a.to ? find(s.a.to) : undefined, tb = s.b.to ? find(s.b.to) : undefined;
  const A = ta && isBox(ta) ? ta : undefined, B = tb && isBox(tb) ? tb : undefined;
  const first = s.via?.[0], last = s.via?.[s.via.length - 1];
  // (an end at its spot on a box: there, wherever the box is now)
  const spot = (box: BoxShape | undefined, e: End) => (box && e.at ? outOfBox(box, { x: box.x + e.at.x * box.w, y: box.y + e.at.y * box.h }) : null);
  // (an end on a line: at its place along it; lines on lines on lines... only so deep, so a loop of them ends)
  const along = (t: Shape | undefined, e: End) => (t?.k === 'line' && depth < 4 ? pathAt(lineCurve(t, find, depth + 1), e.t ?? 0.5) : null);
  const xa = spot(A, s.a) ?? along(ta, s.a), xb = spot(B, s.b) ?? along(tb, s.b);
  const pa = xa ?? (A ? outlinePoint(A, first ?? xb ?? (B ? centre(B) : { x: s.b.x, y: s.b.y })) : { x: s.a.x, y: s.a.y });
  const pb = xb ?? (B ? outlinePoint(B, last ?? xa ?? (A ? centre(A) : pa)) : { x: s.b.x, y: s.b.y });
  // (re-aim the first end at where the second really is)
  return [A && !B && !xa && !first ? outlinePoint(A, pb) : pa, pb];
}

/** A line's path as drawn: its first end, its bend points, its other end. */
export function linePath(s: LineShape, find: Lookup, depth = 0): Pt[] {
  const [a, b] = lineEnds(s, find, depth);
  return s.via?.length ? [a, ...s.via, b] : [a, b];
}

/**
 * The curve through points (Catmull-Rom, as cubic Béziers): each stretch's two control points,
 * set by the points either side, so it goes through every point without a corner.
 */
export function curveControls(ps: Pt[]): [Pt, Pt][] {
  const at = (i: number) => ps[Math.max(0, Math.min(ps.length - 1, i))];
  return ps.slice(1).map((q, i) => {
    const p0 = at(i - 1), p1 = ps[i], p3 = at(i + 2);
    return [{ x: p1.x + (q.x - p0.x) / 6, y: p1.y + (q.y - p0.y) / 6 }, { x: q.x - (p3.x - p1.x) / 6, y: q.y - (p3.y - p1.y) / 6 }];
  });
}

/** A line as drawn: its path, or for a smooth one, points close along the curve through it. */
export function lineCurve(s: LineShape, find: Lookup, depth = 0): Pt[] {
  const path = linePath(s, find, depth);
  if (!s.smooth || path.length < 3) return path;
  const out: Pt[] = [path[0]], n = 16;
  curveControls(path).forEach(([c1, c2], i) => {
    const a = path[i], b = path[i + 1];
    for (let k = 1; k <= n; k++) {
      const t = k / n, u = 1 - t;
      out.push({ x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x, y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y });
    }
  });
  return out;
}

/** A path with `a` cut off its start and `b` off its end, along it. */
export function trimPath(ps: Pt[], a: number, b: number): Pt[] {
  const cut = (list: Pt[], by: number) => {
    let i = 0;
    while (by > 0 && i < list.length - 2) {
      const d = Math.hypot(list[i + 1].x - list[i].x, list[i + 1].y - list[i].y);
      if (d > by) break;
      by -= d;
      i++;
    }
    const d = Math.hypot(list[i + 1].x - list[i].x, list[i + 1].y - list[i].y);
    return [d ? pointAlong([list[i], list[i + 1]], Math.min(1, by / d)) : list[i], ...list.slice(i + 1)];
  };
  if (ps.length < 2) return ps;
  const front = a > 0 ? cut(ps, a) : ps;
  return b > 0 ? cut(front.slice().reverse(), b).reverse() : front;
}

/**
 * The points a line's bends line up with: an end attached to a box (not at a spot on it) is the
 * box's middle, so a bend straight across from that meets the box square on; any other end is
 * where it's drawn. Then its bend points.
 */
export function lineRefs(s: LineShape, find: Lookup): Pt[] {
  const path = linePath(s, find);
  const ref = (e: End, p: Pt) => {
    const t = e.to && !e.at ? find(e.to) : undefined;
    return t && isBox(t) ? centre(t) : p;
  };
  return [ref(s.a, path[0]), ...(s.via ?? []), ref(s.b, path[path.length - 1])];
}

/** A line without its bend points. */
export function unbent(s: LineShape): LineShape {
  if (!s.via && !s.smooth) return s;
  const { via: _, smooth: __, ...rest } = s;
  return rest;
}

/**
 * The next way to bend a line (the b key): straight, then a square corner one way (across, then
 * up or down), then the other way, then straight again. A line bent some other way goes straight;
 * a level or upright one stays as it is (it has no corner to turn).
 */
export function nextBend(s: LineShape, find: Lookup): LineShape {
  const straight = unbent(s), r = lineRefs(straight, find), a = r[0], b = r[1];
  if (s.via?.length) return s.via.length === 1 && samePt(s.via[0], { x: b.x, y: a.y }) ? { ...straight, via: [{ x: a.x, y: b.y }] } : straight;
  if (Math.abs(a.x - b.x) < 1 || Math.abs(a.y - b.y) < 1) return s;
  return { ...straight, via: [{ x: b.x, y: a.y }] };
}

/**
 * A line smooth or not (shift+b): a bent one a curve through its bend points; a straight one
 * bowed out to the left of the way it goes, a quarter as far as it's long (a curved arrow); a
 * smooth one bent at corners again.
 */
export function nextCurve(s: LineShape, find: Lookup): LineShape {
  if (s.smooth) {
    const { smooth: _, ...rest } = s;
    return rest;
  }
  if (s.via?.length) return { ...s, smooth: true };
  const [a, b] = lineEnds(s, find), dx = b.x - a.x, dy = b.y - a.y;
  const r = (v: number) => Math.round(v * 10) / 10;
  return { ...s, via: [{ x: r((a.x + b.x) / 2 + dy / 4), y: r((a.y + b.y) / 2 - dx / 4) }], smooth: true };
}

/** A line without the bend points that are in line with the points either side of them (within `tol`), as when one is dragged back straight. */
export function straightened(s: LineShape, find: Lookup, tol: number): LineShape {
  if (!s.via?.length) return s;
  const path = linePath(s, find), keep: Pt[] = [];
  let prev = path[0];
  for (let i = 1; i < path.length - 1; i++) {
    if (segDist(path[i], prev, path[i + 1]) > tol) keep.push(s.via[i - 1]), (prev = path[i]);
  }
  if (keep.length === s.via.length) return s;
  return keep.length ? { ...s, via: keep } : unbent(s);
}

/** The point a fraction t of the way from a to b. */
export const pointAlong =([a, b]: [Pt, Pt], t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** The lengths along a path to each of its points. */
function runs(ps: Pt[]): number[] {
  const out = [0];
  for (let i = 1; i < ps.length; i++) out.push(out[i - 1] + Math.hypot(ps[i].x - ps[i - 1].x, ps[i].y - ps[i - 1].y));
  return out;
}

/** The point a fraction t of the way along a path, by length, and which of its segments it's on (from point `i`). */
export function pathPlace(ps: Pt[], t: number): { p: Pt; i: number } {
  const r = runs(ps), total = r[r.length - 1];
  if (ps.length < 2 || !total) return { p: { x: ps[0].x, y: ps[0].y }, i: 0 };
  const want = Math.max(0, Math.min(1, t)) * total;
  let i = 1;
  while (i < ps.length - 1 && r[i] < want) i++;
  const seg = r[i] - r[i - 1];
  return { p: pointAlong([ps[i - 1], ps[i]], seg ? (want - r[i - 1]) / seg : 0), i: i - 1 };
}
/** The point a fraction t of the way along a path (by length: for a straight line, as pointAlong). */
export const pathAt = (ps: Pt[], t: number): Pt => pathPlace(ps, t).p;

/** How far along a path (0 to 1, by length) the point on it nearest p is. */
export function pathT(ps: Pt[], p: Pt): number {
  const r = runs(ps), total = r[r.length - 1];
  if (!total) return 0;
  let best = Infinity, t = 0;
  for (let i = 1; i < ps.length; i++) {
    const f = segT(p, ps[i - 1], ps[i]), q = pointAlong([ps[i - 1], ps[i]], f), d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < best) (best = d), (t = (r[i - 1] + f * (r[i] - r[i - 1])) / total);
  }
  return t;
}

/** How long a path is. */
export const pathLength = (ps: Pt[]) => runs(ps)[ps.length - 1];

/** An end at p on box `b`: at its spot there (as fractions of the box). */
export const endOn = (p: Pt, b: Box & { id: Id; rot?: number }): End => {
  // (a spot on a turned box: where it is on the box as the box would be unturned, so it turns with it)
  const q = b.rot ? turn(p, centre(b), -b.rot) : p;
  return {
    x: Math.round(p.x), y: Math.round(p.y), to: b.id,
    at: { x: Math.round(((q.x - b.x) / (b.w || 1)) * 1000) / 1000, y: Math.round(((q.y - b.y) / (b.h || 1)) * 1000) / 1000 },
  };
};

/** Where a line's label goes: a box round its middle. */
export function lineLabelBox(s: LineShape, find: Lookup, w = 160, h = 26): Box {
  const m = pathAt(lineCurve(s, find), 0.5);
  return { x: m.x - w / 2, y: m.y - h / 2, w, h };
}

/**
 * What's drawn on the note, kept as it is: Svelte wraps plain arrays and all that's in them to
 * follow every change inside, a great deal of work for a page of handwriting, and leaves any
 * other kind of array alone. So a shape in it is never changed in place, only replaced (with
 * the whole list), and the same list can be shared by the note and its undo steps.
 */
export class InkList extends Array<Placed> {
  static get [Symbol.species]() {
    return Array;
  }
  static keep(list: Placed[] | undefined): InkList | undefined {
    if (!list?.length || list instanceof InkList) return list as InkList | undefined;
    const out = new InkList();
    for (const s of list) out.push(s);
    return out;
  }
}

/** A stroke moved from where it's kept to where it is on the page: the stroke, and by how much (its outline is drawn once, then only moved). */
const from = new WeakMap<Shape, { s: InkShape; dx: number; dy: number }>();
export const movedFrom = (s: Shape) => from.get(s);
export function movedInk<S extends Shape>(s: S, dx: number, dy: number): S {
  const m = moved(s, dx, dy);
  if (s.k === 'ink') from.set(m, { s, dx, dy });
  return m;
}

/** Whether a shape can have a label (typed with enter or a double-click). */
export const labelled = (s: Shape): s is BoxShape | LineShape => isBox(s) || s.k === 'line';

/** (the box round each stroke on the note, where it's kept) */
const boxes = new WeakMap<Shape, Box>();
/** The smallest box around a shape (an attached line's ends as drawn). */
export function bounds(s: Shape, find: Lookup = () => undefined): Box {
  if (isBox(s)) {
    // (an arc: round what's drawn of it, its middle too for a pie slice)
    if (s.k === 'arc') {
      const ps = [...arcPoints(s), ...(s.pie ? [centre(s)] : [])].map((p) => outOfBox(s, p));
      const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y), x = Math.min(...xs), y = Math.min(...ys);
      return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
    }
    if (!s.rot) return { x: s.x, y: s.y, w: s.w, h: s.h };
    // (turned: round its corners; an ellipse round its own outline, snugger)
    const r = (s.rot * Math.PI) / 180, c = centre(s), a = s.w / 2, b = s.h / 2;
    if (s.k === 'ellipse') {
      const hw = Math.hypot(a * Math.cos(r), b * Math.sin(r)), hh = Math.hypot(a * Math.sin(r), b * Math.cos(r));
      return { x: c.x - hw, y: c.y - hh, w: hw * 2, h: hh * 2 };
    }
    const ps = s.k === 'diamond' ? [{ x: c.x, y: s.y }, { x: s.x + s.w, y: c.y }, { x: c.x, y: s.y + s.h }, { x: s.x, y: c.y }].map((p) => outOfBox(s, p)) : s.k === 'polygon' ? polygonPoints(s).map((p) => outOfBox(s, p)) : corners(s);
    const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y), x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  const was = from.get(s);
  if (was) {
    let b = boxes.get(was.s);
    if (!b) boxes.set(was.s, (b = bounds(was.s)));
    return { ...b, x: b.x + was.dx, y: b.y + was.dy };
  }
  const ps = s.k === 'ink' ? inkPoints(s) : lineCurve(s, find);
  const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** The box around several shapes (null: none). */
export function boundsOf(list: Shape[], find: Lookup = lookupIn(list)): Box | null {
  if (!list.length) return null;
  const bs = list.map((s) => bounds(s, find));
  const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y));
  return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
}

/** How far along the segment a–b (0 to 1) the point nearest p is. */
function segT(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
  return l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
}

/** Distance from p to the segment a–b. */
export function segDist(p: Pt, a: Pt, b: Pt): number {
  const q = pointAlong([a, b], segT(p, a, b));
  return Math.hypot(p.x - q.x, p.y - q.y);
}

const polyDist = (p: Pt, ps: Pt[]) => (ps.length === 1 ? Math.hypot(p.x - ps[0].x, p.y - ps[0].y) : Math.min(...ps.slice(1).map((q, i) => segDist(p, ps[i], q))));

/** Whether p is inside a box shape's outline. */
function inside(s: BoxShape, p: Pt): boolean {
  p = intoBox(s, p);
  const c = centre(s), dx = Math.abs(p.x - c.x), dy = Math.abs(p.y - c.y), hw = s.w / 2, hh = s.h / 2;
  if (s.k === 'ellipse') return hw > 0 && hh > 0 && (dx * dx) / (hw * hw) + (dy * dy) / (hh * hh) <= 1;
  if (s.k === 'diamond') return hw > 0 && hh > 0 && dx / hw + dy / hh <= 1;
  if (s.k === 'polygon') return hw > 0 && hh > 0 && inPolygon(polygonPoints(s), p);
  return dx <= hw && dy <= hh;
}

/**
 * Whether p (within `tol`) is on a shape: a stroke or line near its path; a box, ellipse,
 * diamond or text anywhere inside (easier to pick up than its outline alone).
 */
export function hits(s: Shape, p: Pt, tol: number, find: Lookup = () => undefined): boolean {
  const w = s.k === 'ink' && s.hl ? HL_PX / 2 : strokePx(s.width) / 2;
  if (s.k === 'ink') return polyDist(p, inkPoints(s)) <= tol + w;
  if (s.k === 'line') return polyDist(p, lineCurve(s, find)) <= tol + w;
  if (s.k === 'arc') {
    const q = intoBox(s, p), c = centre(s);
    if (polyDist(q, [...(s.pie ? [c] : []), ...arcPoints(s), ...(s.pie ? [c] : [])]) <= tol + w) return true;
    // (a pie slice: anywhere inside it too)
    const a = arcAngleAt(s, p), [from] = arcAngles(s), along = (((a - from) % 360) + 360) % 360;
    return !!s.pie && inside({ ...s, k: 'ellipse' }, p) && along <= arcSpan(s);
  }
  if (inside(s, p)) return true;
  // just outside: near the outline
  const grown = { ...s, x: s.x - tol, y: s.y - tol, w: s.w + 2 * tol, h: s.h + 2 * tol };
  return inside(grown, p);
}

/** Whether p is within `tol` of a shape's lines (a box's outline, not its inside), or `inner` inside a box. */
export function nearOutline(s: Shape, p: Pt, tol: number, find: Lookup = () => undefined, inner = tol): boolean {
  if (s.k === 'ink' || s.k === 'line' || s.k === 'arc') return hits(s, p, tol, find);
  const grown = { ...s, x: s.x - tol, y: s.y - tol, w: s.w + 2 * tol, h: s.h + 2 * tol };
  const shrunk = { ...s, x: s.x + inner, y: s.y + inner, w: s.w - 2 * inner, h: s.h - 2 * inner };
  return inside(grown, p) && !(shrunk.w > 0 && shrunk.h > 0 && inside(shrunk, p));
}

/** The topmost shape at p (the last drawn), or null. */
export function shapeAt(list: Shape[], p: Pt, tol: number, find: Lookup = lookupIn(list)): Shape | null {
  for (let i = list.length - 1; i >= 0; i--) if (hits(list[i], p, tol, find)) return list[i];
  return null;
}

/** The ids, with every shape in a group with one of them (in the order they're drawn). */
export function grouped(list: Shape[], ids: Iterable<Id>): Id[] {
  const set = new Set(ids);
  const groups = new Set(list.filter((s) => set.has(s.id) && s.group).map((s) => s.group));
  return list.filter((s) => set.has(s.id) || (s.group && groups.has(s.group))).map((s) => s.id);
}

/** The ids, without the shapes whose group isn't all among them: a box drawn round part of a group doesn't pick it. */
export function wholeGroups(list: Shape[], ids: Iterable<Id>): Id[] {
  const set = new Set(ids), by = new Map(list.map((s) => [s.id, s]));
  return [...set].filter((id) => {
    const g = by.get(id)?.group;
    return !g || list.every((x) => x.group !== g || set.has(x.id));
  });
}

/** Where two segments cross, and how far along each (null: they don't). */
function segCross(a: Pt, b: Pt, c: Pt, d: Pt): { p: Pt; t: number; u: number } | null {
  const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y, den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den, u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { p: { x: a.x + t * rx, y: a.y + t * ry }, t, u } : null;
}

/** A shape's lines as a path on the page: a line's or a stroke's; a box's outline all round (a text's and a graph's: none). */
function outlineOf(s: Shape, find: Lookup): Pt[] {
  if (s.k === 'line') return lineCurve(s, find);
  if (s.k === 'ink') return inkPoints(s);
  if (s.k === 'text' || s.k === 'plot') return [];
  if (s.k === 'arc') return [...(s.pie ? [centre(s)] : []), ...arcPoints(s), ...(s.pie ? [centre(s)] : [])].map((p) => outOfBox(s, p));
  const c = centre(s);
  const ps =
    s.k === 'ellipse' ? arcPoints({ ...s, from: 0, to: 360 }, 72)
    : s.k === 'diamond' ? [{ x: c.x, y: s.y }, { x: s.x + s.w, y: c.y }, { x: c.x, y: s.y + s.h }, { x: s.x, y: c.y }]
    : s.k === 'polygon' ? polygonPoints(s)
    : [{ x: s.x, y: s.y }, { x: s.x + s.w, y: s.y }, { x: s.x + s.w, y: s.y + s.h }, { x: s.x, y: s.y + s.h }];
  return [...ps, ps[0]].map((p) => outOfBox(s, p));
}

/**
 * Where the lines and outlines of shapes cross one another, each point once. Not where two only
 * meet at their ends (a joint, or a line ending on another), where nothing crosses.
 */
export function crossings(list: Shape[], find: Lookup): Pt[] {
  const paths = list.map((s) => outlineOf(s, find)), out: Pt[] = [];
  const end = (path: Pt[], i: number, f: number) => (i === 0 && f < 1e-6) || (i === path.length - 2 && f > 1 - 1e-6);
  for (let m = 0; m < paths.length; m++)
    for (let n = m + 1; n < paths.length; n++) {
      const P = paths[m], Q = paths[n];
      for (let i = 0; i + 1 < P.length; i++)
        for (let j = 0; j + 1 < Q.length; j++) {
          const x = segCross(P[i], P[i + 1], Q[j], Q[j + 1]);
          if (!x || (end(P, i, x.t) && end(Q, j, x.u)) || ((end(P, i, x.t) || end(Q, j, x.u)) && list[m].k === 'line' && list[n].k === 'line')) continue;
          if (!out.some((q) => Math.hypot(q.x - x.p.x, q.y - x.p.y) < 1)) out.push(x.p);
        }
    }
  return out;
}

/** Whether a box lies wholly inside another. */
export const within = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

/** The shapes wholly inside a box (a selection rectangle). */
export const shapesIn = (list: Shape[], r: Box, find: Lookup = lookupIn(list)) => list.filter((s) => within(bounds(s, find), r));

/** Whether p is inside a closed loop (its last point joined to its first). */
export function inPolygon(poly: Pt[], p: Pt): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Whether a shape may reach the box round `ps`, or within `by` of it: a stroke nowhere near is passed over without looking at each of its points (a page of handwriting has a great many). */
function reaches(ps: Pt[], by: number): (s: Shape) => boolean {
  const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
  const l = Math.min(...xs) - by - HL_PX, r = Math.max(...xs) + by + HL_PX, t = Math.min(...ys) - by - HL_PX, u = Math.max(...ys) + by + HL_PX;
  return (s) => {
    if (s.k !== 'ink') return true;
    const b = bounds(s);
    return b.x <= r && b.x + b.w >= l && b.y <= u && b.y + b.h >= t;
  };
}

/**
 * The shapes a lasso goes round: most of each one's points inside the loop (a stroke's
 * points, a line's ends and middle, a box's sides' middles and its own), so a loose loop will do.
 */
export function shapesInLasso(list: Shape[], poly: Pt[], find: Lookup = lookupIn(list)): Shape[] {
  if (poly.length < 3) return [];
  const points = (s: Shape): Pt[] => {
    if (s.k === 'ink') return inkPoints(s);
    if (s.k === 'line') {
      const ps = linePath(s, find);
      return [...ps, pathAt(lineCurve(s, find), 0.5)];
    }
    const b = bounds(s, find);
    // (the middles of its sides, not its corners: a snug loop round a box misses those)
    const c = centre(b);
    return [{ x: c.x, y: b.y }, { x: b.x + b.w, y: c.y }, { x: c.x, y: b.y + b.h }, { x: b.x, y: c.y }, c];
  };
  const near = reaches(poly, 0);
  return list.filter((s) => {
    if (!near(s)) return false;
    const ps = points(s);
    return ps.length > 0 && ps.filter((p) => inPolygon(poly, p)).length >= Math.ceil(ps.length * 0.75);
  });
}

/** The shapes a stroke of the eraser from a to b goes over (within `tol`). */
export function erased(list: Shape[], a: Pt, b: Pt, tol: number, find: Lookup = lookupIn(list)): Shape[] {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1, tol)));
  const steps = Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }));
  const near = reaches([a, b], tol);
  return list.filter((s) => {
    // (a graph isn't erased, only deleted: what's drawn on it is erased over it)
    if (s.k === 'plot' || !near(s)) return false;
    // (a box is erased by going over its outline or label, not by passing through an empty inside)
    if (isBox(s) && s.k !== 'text' && !s.fill && !s.label) {
      const ring = (p: Pt) => hits(s, p, tol, find) && !hits({ ...s, x: s.x + tol, y: s.y + tol, w: s.w - 2 * tol, h: s.h - 2 * tol }, p, 0, find);
      return steps.some(ring);
    }
    return steps.some((p) => hits(s, p, tol, find));
  });
}

/**
 * The shapes a scratch covers (given as its passes, each its points as in an ink stroke): a
 * third or more of each one along its length, where covered is inside the V between two passes
 * in a row, or within `tol` of the scratch. (Not a graph: only deleting takes that.)
 */
export function scratched(list: Shape[], passes: number[][], tol: number, find: Lookup = lookupIn(list)): Shape[] {
  const vs = passes.slice(1).map((p, i) => [...pairs(passes[i]), ...pairs(p)]);
  const path = passes.flatMap((p) => pairs(p));
  const covered = (p: Pt) => vs.some((v) => inPolygon(v, p)) || polyDist(p, path) <= tol;
  // (points along it every few pixels, so a short stroke counts as much as a long one)
  const along = (ps: Pt[]): Pt[] =>
    ps.length < 2 ? ps : ps.slice(1).flatMap((b, i) => {
      const a = ps[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 3));
      return Array.from({ length: n }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }));
    }).concat(ps[ps.length - 1]);
  const near = reaches(path, tol);
  return list.filter((s) => {
    if (s.k === 'plot' || !near(s)) return false;
    let ps: Pt[];
    if (s.k === 'ink') ps = along(inkPoints(s));
    else if (s.k === 'line') ps = along(lineCurve(s, find));
    else {
      const b = bounds(s, find);
      ps = along([{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }, { x: b.x, y: b.y }]);
    }
    return ps.length > 0 && ps.filter(covered).length >= ps.length / 3;
  });
}

// ── changing them ──

/** A shape moved by (dx, dy). An attached end stays attached (it follows its shape). */
export function moved<S extends Shape>(s: S, dx: number, dy: number): S {
  if (s.k === 'ink') return { ...s, pts: s.pts.map((v, i) => (i % 3 === 0 ? v + dx : i % 3 === 1 ? v + dy : v)) };
  if (s.k === 'line') return { ...s, a: { ...s.a, x: s.a.x + dx, y: s.a.y + dy }, b: { ...s.b, x: s.b.x + dx, y: s.b.y + dy }, ...(s.via ? { via: s.via.map((p) => ({ x: p.x + dx, y: p.y + dy })) } : {}) };
  return { ...s, x: (s as BoxShape).x + dx, y: (s as BoxShape).y + dy };
}

/**
 * A shape turned by `deg` degrees round c (clockwise on the page): a stroke's or line's points
 * turned; a box, ellipse, diamond or text moved round c and turned that much more itself; a graph
 * only moved round (it stays upright, its axes level).
 */
export function rotated<S extends Shape>(s: S, c: Pt, deg: number): S {
  const t = (p: Pt) => {
    const q = turn(p, c, deg);
    return { x: Math.round(q.x * 100) / 100, y: Math.round(q.y * 100) / 100 };
  };
  if (s.k === 'ink') {
    const pts = s.pts.slice();
    for (let i = 0; i + 1 < pts.length; i += 3) {
      const q = t({ x: pts[i], y: pts[i + 1] });
      pts[i] = q.x;
      pts[i + 1] = q.y;
    }
    return { ...s, pts };
  }
  if (s.k === 'line') return { ...s, a: { ...s.a, ...t(s.a) }, b: { ...s.b, ...t(s.b) }, ...(s.via ? { via: s.via.map(t) } : {}) };
  const b = s as BoxShape, m = t(centre(b));
  const out = { ...b, x: m.x - b.w / 2, y: m.y - b.h / 2 };
  if (b.k === 'plot') return out as S;
  // (kept between -180 and 180, and none at all when it's come back upright)
  const rot = Math.round((((((b.rot ?? 0) + deg) % 360) + 540) % 360 - 180) * 100) / 100;
  if (rot && rot !== -180) out.rot = rot;
  else if (rot === -180) out.rot = 180;
  else delete out.rot;
  return out as S;
}

/** A shape fitted from one box into another (resizing a selection). */
export function scaled<S extends Shape>(s: S, from: Box, to: Box): S {
  const sx = from.w ? to.w / from.w : 1, sy = from.h ? to.h / from.h : 1;
  const X = (x: number) => to.x + (x - from.x) * sx, Y = (y: number) => to.y + (y - from.y) * sy;
  if (s.k === 'ink') return { ...s, pts: s.pts.map((v, i) => (i % 3 === 0 ? X(v) : i % 3 === 1 ? Y(v) : v)) };
  if (s.k === 'line') return { ...s, a: { ...s.a, x: X(s.a.x), y: Y(s.a.y) }, b: { ...s.b, x: X(s.b.x), y: Y(s.b.y) }, ...(s.via ? { via: s.via.map((p) => ({ x: X(p.x), y: Y(p.y) })) } : {}) };
  const b = s as BoxShape;
  return { ...s, ...normBox({ x: X(b.x), y: Y(b.y), w: b.w * sx, h: b.h * sy }) };
}

/** Lines attached to any of `ids` let go of them, keeping their ends where they are drawn. */
export function detach(list: Shape[], ids: Set<Id>, find: Lookup = lookupIn(list)): Shape[] {
  return list.map((s) => {
    if (s.k !== 'line' || !((s.a.to && ids.has(s.a.to)) || (s.b.to && ids.has(s.b.to)))) return s;
    const [pa, pb] = lineEnds(s, find);
    const a: End = s.a.to && ids.has(s.a.to) ? pa : s.a, b: End = s.b.to && ids.has(s.b.to) ? pb : s.b;
    return { ...s, a: { ...a }, b: { ...b } };
  });
}

/** The box shape (not a line) an end dropped at p would attach to: the topmost one at p, if any. */
export function attachTarget(list: Shape[], p: Pt, tol: number, not?: Id): BoxShape | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const s = list[i];
    // (a graph only near its frame: a line drawn on it is on its values, see ongraph.ts, not stuck to its box)
    const r = Math.max(tol, 6);
    if (s.k === 'plot' && p.x > s.x + r && p.x < s.x + s.w - r && p.y > s.y + r && p.y < s.y + s.h - r) continue;
    if (isBox(s) && s.id !== not && hits(s, p, tol)) return s;
  }
  return null;
}

// ── snapping and joints ──
//
// Lines whose ends are at the same point are joined there (a joint): dragging that point moves
// all their ends, and moving one of the lines takes the others' ends along. Nothing records the
// joint but the ends being in the same place, which snapping makes exact.

/** Two points the same (two ends at a joint). */
export const samePt = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 0.05 && Math.abs(a.y - b.y) < 0.05;

/** One end of a line. */
export type EndRef = { id: Id; end: 'a' | 'b' };

/** The line ends drawn at p (a joint), but those of the lines in `not`. */
export function endsAt(list: Shape[], p: Pt, not: Set<Id> = new Set(), find: Lookup = lookupIn(list)): EndRef[] {
  const out: EndRef[] = [];
  for (const s of list) {
    if (s.k !== 'line' || not.has(s.id)) continue;
    const [a, b] = lineEnds(s, find);
    if (samePt(a, p)) out.push({ id: s.id, end: 'a' });
    if (samePt(b, p)) out.push({ id: s.id, end: 'b' });
  }
  return out;
}

/** Whether a line rests on any of `ids` (an end on one of them, or on a line that does). */
function restsOn(s: Shape, ids: Set<Id>, find: Lookup, depth = 0): boolean {
  if (s.k !== 'line' || depth > 4) return false;
  return [s.a.to, s.b.to].some((to) => !!to && (ids.has(to) || restsOn(find(to) ?? s, ids, find, depth + 1)));
}

/**
 * Where a line's end put at p snaps to (within `tol`): another line's end (they're joined there),
 * else a place along a line (it stays on it as that line moves). null: no line near. `not`: the
 * lines not to snap to (the line itself, and the others at its joint).
 */
export function snapEnd(list: Shape[], p: Pt, tol: number, not: Set<Id>, find: Lookup = lookupIn(list)): { p: Pt; end: End } | null {
  // (not onto a line that rests on these: it would rest on itself)
  const lines = list.filter((s): s is LineShape => s.k === 'line' && !not.has(s.id) && !restsOn(s, not, find));
  let best: Pt | null = null, d = tol;
  for (const s of lines) {
    for (const q of lineEnds(s, find)) {
      const dq = Math.hypot(q.x - p.x, q.y - p.y);
      if (dq <= d) (d = dq), (best = q);
    }
  }
  if (best) return { p: best, end: { x: best.x, y: best.y } };
  let on: { id: Id; t: number; q: Pt } | null = null;
  d = tol;
  for (const s of lines) {
    const path = lineCurve(s, find), t = Math.round(pathT(path, p) * 1000) / 1000, q = pathAt(path, t);
    const dq = Math.hypot(q.x - p.x, q.y - p.y);
    if (dq <= d) (d = dq), (on = { id: s.id, t, q });
  }
  return on && { p: on.q, end: { x: Math.round(on.q.x * 10) / 10, y: Math.round(on.q.y * 10) / 10, to: on.id, t: on.t } };
}

/** The points of a shape that snap to others': a line's ends, a box's corners, the middles of its sides, its middle. */
function snapPoints(s: Shape, find: Lookup, own = false): Pt[] {
  if (s.k === 'line') {
    // (moving a line: only its free ends go where it goes)
    const [a, b] = lineEnds(s, find);
    return own ? [s.a.to ? null : a, s.b.to ? null : b].filter((p): p is Pt => !!p) : [a, b];
  }
  if (!isBox(s)) return [];
  const c = centre(s);
  // (an arc: its ends and its middle)
  if (s.k === 'arc') return [...arcEnds(s), c];
  return [
    { x: s.x, y: s.y }, { x: s.x + s.w, y: s.y }, { x: s.x, y: s.y + s.h }, { x: s.x + s.w, y: s.y + s.h },
    { x: c.x, y: s.y }, { x: c.x, y: s.y + s.h }, { x: s.x, y: c.y }, { x: s.x + s.w, y: c.y }, c,
  ].map((p) => outOfBox(s, p));
}

/**
 * Shapes being moved by d: the move that puts one of their points on one of the others' (the
 * nearest, within `tol`), and that point; d as it is when none is near. (A point already where
 * one of the moved shapes' points was, at a joint, doesn't count: it would hold the move back.)
 */
export function snapMove(moving: Shape[], others: Shape[], d: Pt, tol: number, find: Lookup): { d: Pt; at: Pt | null } {
  const mine = moving.flatMap((s) => snapPoints(s, find, true));
  const theirs = others.flatMap((s) => snapPoints(s, find)).filter((q) => !mine.some((p) => samePt(p, q)));
  let best: { d: Pt; at: Pt } | null = null, dist = tol;
  for (const p of mine) {
    for (const q of theirs) {
      const dq = Math.hypot(p.x + d.x - q.x, p.y + d.y - q.y);
      if (dq <= dist) (dist = dq), (best = { d: { x: q.x - p.x, y: q.y - p.y }, at: q });
    }
  }
  return best ?? { d, at: null };
}

/**
 * After some lines moved (`ids`, from `before` to `after`): the free ends of the other lines that
 * were joined to a moved line's free end go where it went, so the drawing stays joined. The list
 * with them moved, and which lines those were.
 */
export function keepJoined(before: Shape[], after: Shape[], ids: Set<Id>): [Shape[], Set<Id>] {
  const fb = lookupIn(before), fa = lookupIn(after);
  // each moved free end: where it was, and where it is now
  const went: [Pt, Pt][] = [];
  for (const s of before) {
    const n = fa(s.id);
    if (!ids.has(s.id) || s.k !== 'line' || n?.k !== 'line') continue;
    const was = lineEnds(s, fb), now = lineEnds(n, fa);
    if (!s.a.to && !n.a.to) went.push([was[0], now[0]]);
    if (!s.b.to && !n.b.to) went.push([was[1], now[1]]);
  }
  const changed = new Set<Id>();
  if (!went.length) return [after, changed];
  const out = after.map((s) => {
    if (s.k !== 'line' || ids.has(s.id)) return s;
    const o = fb(s.id);
    if (o?.k !== 'line') return s;
    const [pa, pb] = lineEnds(o, fb);
    const follow = (e: End, p: Pt): End => {
      const w = e.to ? undefined : went.find(([from]) => samePt(from, p));
      return w ? { x: w[1].x, y: w[1].y } : e;
    };
    const a = follow(s.a, pa), b = follow(s.b, pb);
    if (a === s.a && b === s.b) return s;
    changed.add(s.id);
    return { ...s, a, b };
  });
  return [out, changed];
}

// ── strokes ──

/** Fewer points along a stroke, none further than `tol` from where it was (Douglas–Peucker; pressure kept). */
export function simplify(pts: number[], tol = 0.35): number[] {
  const n = pts.length / 3;
  if (n <= 2) return pts.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const P = (i: number): Pt => ({ x: pts[i * 3], y: pts[i * 3 + 1] });
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let far = -1, d = tol;
    for (let i = a + 1; i < b; i++) {
      const di = segDist(P(i), P(a), P(b));
      // (pressure changes matter too, for a pen's width)
      const dp = Math.abs(pts[i * 3 + 2] - (pts[a * 3 + 2] + pts[b * 3 + 2]) / 2) * 4;
      if (Math.max(di, dp) > d) (d = Math.max(di, dp)), (far = i);
    }
    if (far > 0) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]);
  return out;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** A smooth path through points (quadratic curves through the midpoints), for stroking. */
export function smoothPath(ps: Pt[]): string {
  if (!ps.length) return '';
  if (ps.length === 1) return `M${r1(ps[0].x)},${r1(ps[0].y)}l0.01,0`;
  if (ps.length === 2) return `M${r1(ps[0].x)},${r1(ps[0].y)}L${r1(ps[1].x)},${r1(ps[1].y)}`;
  let d = `M${r1(ps[0].x)},${r1(ps[0].y)}`;
  for (let i = 1; i < ps.length - 1; i++) {
    const m = { x: (ps[i].x + ps[i + 1].x) / 2, y: (ps[i].y + ps[i + 1].y) / 2 };
    d += `Q${r1(ps[i].x)},${r1(ps[i].y)} ${r1(m.x)},${r1(m.y)}`;
  }
  const z = ps[ps.length - 1];
  return d + `L${r1(z.x)},${r1(z.y)}`;
}

/**
 * The outline of a pen stroke whose width follows the pressure, to fill: each side offset
 * along the normal by its radius there, round at both ends.
 */
export function penOutline(pts: number[], width: number): string {
  const ps = pairs(pts);
  const n = ps.length;
  if (!n) return '';
  // radius from pressure (a light touch still shows), smoothed so it doesn't flicker
  let rs = Array.from({ length: n }, (_, i) => (width / 2) * (0.35 + 0.9 * Math.min(1, pts[i * 3 + 2] || 0.5)));
  rs = rs.map((r, i) => (rs[Math.max(0, i - 1)] + 2 * r + rs[Math.min(n - 1, i + 1)]) / 4);
  if (n === 1) {
    const { x, y } = ps[0], r = rs[0];
    return `M${r1(x - r)},${r1(y)}a${r1(r)},${r1(r)} 0 1,0 ${r1(2 * r)},0a${r1(r)},${r1(r)} 0 1,0 ${r1(-2 * r)},0Z`;
  }
  const left: Pt[] = [], right: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = ps[Math.max(0, i - 1)], b = ps[Math.min(n - 1, i + 1)];
    let tx = b.x - a.x, ty = b.y - a.y;
    const l = Math.hypot(tx, ty) || 1;
    (tx /= l), (ty /= l);
    left.push({ x: ps[i].x - ty * rs[i], y: ps[i].y + tx * rs[i] });
    right.push({ x: ps[i].x + ty * rs[i], y: ps[i].y - tx * rs[i] });
  }
  const side = (qs: Pt[]) => {
    let d = '';
    for (let i = 1; i < qs.length - 1; i++) d += `Q${r1(qs[i].x)},${r1(qs[i].y)} ${r1((qs[i].x + qs[i + 1].x) / 2)},${r1((qs[i].y + qs[i + 1].y) / 2)}`;
    return d + `L${r1(qs[qs.length - 1].x)},${r1(qs[qs.length - 1].y)}`;
  };
  const back = right.reverse();
  const re = rs[n - 1], rb = rs[0];
  return (
    `M${r1(left[0].x)},${r1(left[0].y)}` +
    side(left) +
    `A${r1(re)},${r1(re)} 0 0,0 ${r1(back[0].x)},${r1(back[0].y)}` +
    side(back) +
    `A${r1(rb)},${r1(rb)} 0 0,0 ${r1(left[0].x)},${r1(left[0].y)}Z`
  );
}

/** How many sides a regular polygon has (a triangle, unless set: 3 to 12). */
export const sidesOf = (s: { sides?: number }) => Math.max(3, Math.min(12, Math.round(s.sides ?? 3)));

/** A regular polygon's corners, a corner at the top, stretched to fill its box (so a triangle's base is the box's bottom). */
export function polygonPoints(s: Box & { sides?: number; pts?: Pt[] }): Pt[] {
  // (corners of its own, a free polygon's: each where it is in the box, 0 to 1 across and down)
  if (s.pts && s.pts.length >= 3) return s.pts.map((p) => ({ x: s.x + p.x * s.w, y: s.y + p.y * s.h }));
  const n = sidesOf(s);
  const u = Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
    return { x: Math.cos(a), y: Math.sin(a) };
  });
  const xs = u.map((p) => p.x), ys = u.map((p) => p.y), x0 = Math.min(...xs), y0 = Math.min(...ys), sx = Math.max(...xs) - x0, sy = Math.max(...ys) - y0;
  return u.map((p) => ({ x: s.x + ((p.x - x0) / sx) * s.w, y: s.y + ((p.y - y0) / sy) * s.h }));
}
export const polygonPath = (s: Box & { sides?: number; pts?: Pt[] }) => 'M' + polygonPoints(s).map((p) => `${r1(p.x)},${r1(p.y)}`).join('L') + 'Z';

/** An arc's angles in degrees, anticlockwise from the right as in maths: where it starts and where it ends (a quarter to start with). */
export const arcAngles = (s: { from?: number; to?: number }): [number, number] => [s.from ?? 0, s.to ?? 90];
/** How far round an arc goes, in degrees (more than 0, up to a whole turn). */
const arcSpan = (s: { from?: number; to?: number }) => {
  const [a, b] = arcAngles(s), d = (((b - a) % 360) + 360) % 360;
  return d || 360;
};
/** The point at an angle on the ellipse filling a box (unturned). */
const onEllipse = (s: Box, deg: number): Pt => {
  const t = (deg * Math.PI) / 180;
  return { x: s.x + s.w / 2 + (s.w / 2) * Math.cos(t), y: s.y + s.h / 2 - (s.h / 2) * Math.sin(t) };
};
/** Points along an arc of the ellipse filling its box, from its first angle round to its second (unturned). */
export function arcPoints(s: Box & { from?: number; to?: number }, n = 48): Pt[] {
  const a = arcAngles(s)[0], span = arcSpan(s);
  return Array.from({ length: n + 1 }, (_, i) => onEllipse(s, a + (span * i) / n));
}
/** An arc's outline (a pie slice's: to its middle and back). */
export function arcPath(s: Box & { from?: number; to?: number; pie?: boolean }): string {
  const [a] = arcAngles(s), span = arcSpan(s), p = onEllipse(s, a), q = onEllipse(s, a + span), c = centre(s);
  // (a whole turn: as points, since an arc can't end where it starts)
  const curve = span >= 359.9 ? 'M' + arcPoints(s, 96).map((v) => `${r1(v.x)},${r1(v.y)}`).join('L') : `M${r1(p.x)},${r1(p.y)}A${r1(s.w / 2)},${r1(s.h / 2)} 0 ${span > 180 ? 1 : 0} 0 ${r1(q.x)},${r1(q.y)}`;
  return s.pie ? `${curve}L${r1(c.x)},${r1(c.y)}Z` : curve;
}
/** An arc's two ends on the page (turned with it). */
export const arcEnds = (s: BoxShape): [Pt, Pt] => {
  const [a] = arcAngles(s);
  return [outOfBox(s, onEllipse(s, a)), outOfBox(s, onEllipse(s, a + arcSpan(s)))];
};
/** The angle (degrees, 0 to 360) at which a point on the page is from an arc's middle, as its angles are measured. */
export function arcAngleAt(s: BoxShape, p: Pt): number {
  const q = intoBox(s, p), c = centre(s);
  const deg = (Math.atan2(-(q.y - c.y) / (s.h / 2 || 1), (q.x - c.x) / (s.w / 2 || 1)) * 180) / Math.PI;
  return (deg + 360) % 360;
}

/** Whether a brace lies across (its point down, under what it groups) or up and down (its point to the right). */
export const braceAcross = (b: Box) => b.w >= b.h;
/**
 * A curly brace filling its box: its ends at one side, its point in the middle of the other
 * (down when it lies across, to the right when up and down; turn it for the other ways), as
 * cubic curves: `c` puts each point where it's wanted.
 */
export function bracePath(s: Box, c: (x: number, y: number) => string = (x, y) => `${r1(x)},${r1(y)}`): string {
  const across = braceAcross(s);
  // (along: where on its length; out: how far out from its ends' side, 0 to 1)
  const at = (along: number, out: number) => (across ? c(s.x + along, s.y + out * s.h) : c(s.x + out * s.w, s.y + along));
  const L = across ? s.w : s.h, r = Math.min(across ? s.h : s.w, L / 4), m = L / 2;
  return [
    `M${at(0, 0)}`, `C${at(0, 0.5)} ${at(0, 0.5)} ${at(r, 0.5)}`, `L${at(m - r, 0.5)}`, `C${at(m, 0.5)} ${at(m, 0.5)} ${at(m, 1)}`,
    `C${at(m, 0.5)} ${at(m, 0.5)} ${at(m + r, 0.5)}`, `L${at(L - r, 0.5)}`, `C${at(L, 0.5)} ${at(L, 0.5)} ${at(L, 0)}`,
  ].join('');
}
/** Where a brace's label goes: under it when it lies across, at its right when it stands up. */
export const braceLabelBox = (s: Box): Box => (braceAcross(s) ? { x: s.x, y: s.y + s.h, w: s.w, h: 40 } : { x: s.x + s.w, y: s.y, w: 240, h: s.h });

/**
 * A polygon with its corners at `corners` on the page (its own, no longer regular): its box made
 * the box round them (turned with it, as it is), each corner kept as where it is in the box.
 */
export function withCorners(s: BoxShape, corners: Pt[]): BoxShape {
  const q = corners.map((p) => intoBox(s, p)), xs = q.map((p) => p.x), ys = q.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(1, Math.max(...xs) - x), h = Math.max(1, Math.max(...ys) - y);
  const r = (v: number) => Math.round(v * 1000) / 1000;
  const { sides: _, ...rest } = s;
  const box = { ...rest, x, y, w, h, pts: q.map((p) => ({ x: r((p.x - x) / w), y: r((p.y - y) / h) })) };
  // (turned: its middle has moved, so the box is put back where its corners are on the page)
  if (!s.rot) return box;
  const was = outOfBox(s, centre(box)), now = centre(box);
  return { ...box, x: box.x + was.x - now.x, y: box.y + was.y - now.y };
}
/** A polygon's corners on the page (turned with it). */
export const polygonCorners = (s: BoxShape): Pt[] => polygonPoints(s).map((p) => outOfBox(s, p));

/** A diamond's outline. */
export const diamondPath = (b: Box) => `M${r1(b.x + b.w / 2)},${r1(b.y)}L${r1(b.x + b.w)},${r1(b.y + b.h / 2)}L${r1(b.x + b.w / 2)},${r1(b.y + b.h)}L${r1(b.x)},${r1(b.y + b.h / 2)}Z`;

// ── round corners, spirals, points, and lines drawn as waves, springs and rulers ──

/** How round a box's corners are: a little, or with round corners, round enough to make a flat one a pill. */
export const cornerRadius = (s: Box & { round?: true }) => (s.round ? Math.max(0, Math.min(12, s.w / 2, s.h / 2)) : 4);

/** How many times a spiral goes round (3, unless set: 1 to 12). */
export const turnsOf = (s: { turns?: number }) => Math.max(1, Math.min(12, Math.round(s.turns ?? 3)));
/** A spiral filling its box (unturned): from its middle out to the middle of its right side, going round clockwise. */
export function spiralPoints(s: Box & { turns?: number }, perTurn = 48): Pt[] {
  const n = turnsOf(s), c = centre(s), steps = n * perTurn;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps, a = t * n * 2 * Math.PI;
    return { x: c.x + (s.w / 2) * t * Math.cos(a), y: c.y + (s.h / 2) * t * Math.sin(a) };
  });
}
export const spiralPath = (s: Box & { turns?: number }) => 'M' + spiralPoints(s).map((p) => `${r1(p.x)},${r1(p.y)}`).join('L');

/** The signs a point can be marked with. */
export type PointSym = 'cross' | 'plus' | 'dot' | 'circle' | 'square' | 'triangle' | 'diamond' | 'star';
export const POINT_SYMS: PointSym[] = ['cross', 'plus', 'dot', 'circle', 'square', 'triangle', 'diamond', 'star'];
/** A new point's size. */
export const POINT_SIZE = 10;
/** A point's sign filling its box (unturned), drawn as a mark is (see MarkGeom); filled if the point is, a dot and a star always. */
export function pointGeom(s: Box & { sym?: PointSym; fill?: boolean }): MarkGeom {
  const c = centre(s), hw = s.w / 2, hh = s.h / 2, at = (x: number, y: number): Pt => ({ x: c.x + x * hw, y: c.y + y * hh });
  const shape = (lines: Pt[][], closed: boolean, filled = false): MarkGeom => ({ lines, closed, filled, back: 0 });
  switch (s.sym ?? 'cross') {
    case 'cross': return shape([[at(-1, -1), at(1, 1)], [at(-1, 1), at(1, -1)]], false);
    case 'plus': return shape([[at(-1, 0), at(1, 0)], [at(0, -1), at(0, 1)]], false);
    case 'dot': return { lines: [], closed: false, circle: { c, r: Math.min(hw, hh) * 0.7 }, filled: true, back: 0 };
    case 'circle': return { lines: [], closed: false, circle: { c, r: Math.min(hw, hh) }, filled: !!s.fill, back: 0 };
    case 'square': return shape([[at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)]], true, !!s.fill);
    case 'triangle': return shape([[at(0, -1), at(1, 0.8), at(-1, 0.8)]], true, !!s.fill);
    case 'diamond': return shape([[at(0, -1), at(1, 0), at(0, 1), at(-1, 0)]], true, !!s.fill);
    case 'star': {
      // (five points, every other corner nearer the middle)
      const ps = Array.from({ length: 10 }, (_, i) => {
        const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.45 : 1;
        return at(r * Math.cos(a), r * Math.sin(a) + 0.1);
      });
      return shape([ps], true, true);
    }
  }
}
/** A point's sign as SVG path data. */
export function pointPath(s: Box & { sym?: PointSym; fill?: boolean }): { d: string; filled: boolean } {
  const g = pointGeom(s);
  return { d: g.lines.map((l) => 'M' + l.map((p) => `${r1(p.x)},${r1(p.y)}`).join('L') + (g.closed ? 'Z' : '')).join('') + (g.circle ? circleD(g.circle.c, g.circle.r) : ''), filled: g.filled };
}
/** Where a point's label goes: at its right. */
export const pointLabelBox = (s: Box): Box => ({ x: s.x + s.w + 3, y: s.y + s.h / 2 - 13, w: 160, h: 26 });

/** A path walked along: its length, and the point `d` along it, with the way it goes there (a unit vector). */
function walker(ps: Pt[]) {
  const r = runs(ps), total = r[r.length - 1];
  return {
    total,
    at(d: number): { p: Pt; u: Pt } {
      let i = 1;
      while (i < ps.length - 1 && r[i] < d) i++;
      const a = ps[i - 1], b = ps[i], seg = r[i] - r[i - 1] || 1, t = (d - r[i - 1]) / seg;
      return { p: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, u: { x: (b.x - a.x) / seg, y: (b.y - a.y) / seg } };
    },
  };
}

/** A wave's, zigzag's or spring's size on a line `w` wide: how far out it goes, how long each wave or turn is, and the straight part at each end (room for a mark). */
export const formSize = (w: number) => ({ amp: 3 + w * 1.2, len: 14 + w * 3, ends: 10 + w * 2 });

/** A path drawn as a wave, a zigzag or a spring (`w`: the line's width): the points to draw through, straight at each end. */
export function formPoints(ps: Pt[], form: Exclude<LineForm, 'ruler'>, w: number): Pt[] {
  if (ps.length < 2) return ps;
  const W = walker(ps), { amp, len, ends } = formSize(w), run = W.total - 2 * ends;
  if (run < len / 2) return ps;
  // (a whole number of waves or turns, stretched to fit)
  const count = Math.max(1, Math.round(run / len)), L = run / count;
  const put = (along: number, across: number): Pt => {
    const { p, u } = W.at(ends + along);
    return { x: p.x - u.y * across, y: p.y + u.x * across };
  };
  const out: Pt[] = [ps[0], put(0, 0)];
  if (form === 'zigzag') for (let k = 0; k < count; k++) out.push(put((k + 0.25) * L, amp), put((k + 0.75) * L, -amp), put((k + 1) * L, 0));
  else if (form === 'wave') for (let i = 1; i <= count * 16; i++) out.push(put((i / 16) * L, amp * Math.sin((i / 16) * 2 * Math.PI)));
  else {
    // (a spring as it looks from the side: a loop to each turn, where it goes back on itself)
    const c = L / (2 * Math.PI), d = c * 2.4;
    for (let i = 1; i <= count * 24; i++) {
      const th = (i / 24) * 2 * Math.PI;
      out.push(put(c * th + d * (Math.cos(th) - 1), amp * 1.4 * Math.sin(th)));
    }
  }
  out.push(ps[ps.length - 1]);
  return out;
}

/** How far apart a ruler's ticks are (every fifth longer, and numbered). */
export const RULER_STEP = 8;
/** A ruler along a path: its ticks (on the line's right as it goes), every fifth longer and numbered 0, 1, 2… (`n`, written at `at`). */
export function rulerTicks(ps: Pt[]): { a: Pt; b: Pt; n?: number; at?: Pt }[] {
  if (ps.length < 2) return [];
  const W = walker(ps), out: { a: Pt; b: Pt; n?: number; at?: Pt }[] = [];
  for (let k = 0; k * RULER_STEP <= W.total + 0.01; k++) {
    const { p, u } = W.at(k * RULER_STEP), major = k % 5 === 0, h = major ? 8 : 4, n = { x: -u.y, y: u.x };
    out.push({ a: p, b: { x: p.x + n.x * h, y: p.y + n.y * h }, ...(major ? { n: k / 5, at: { x: p.x + n.x * (h + 7), y: p.y + n.y * (h + 7) } } : {}) });
  }
  return out;
}
