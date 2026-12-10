// Geometry for marks: shapes drawn around / under a run of text or math.
//
// Every mark is a single SVG path so it can be "drawn in" with the same
// stroke animation as arrows.

import { union, type Rect } from './geom';
import { isFigure, type Block, type Id, type Item, type MarkKind } from './model';

export const MARK_KINDS: MarkKind[] = ['box', 'circle', 'underline', 'highlight', 'brace', 'leftbrace', 'rightbrace', 'strike', 'note'];
/** Braces standing beside what they cover (often several lines), their note at the tip. */
export const sideBrace = (kind: MarkKind) => kind === 'leftbrace' || kind === 'rightbrace';

export type MarkGeo = {
  d: string;
  filled: boolean;
  /**
   * Where the note goes (`x` its middle); `maxW` wraps it, `left` draws it from its left edge
   * (the note being typed, which grows from there): both set by layout.
   */
  label: { x: number; y: number; below: boolean; maxW?: number; left?: number };
  /** For enclosing shapes, the outline arrows should touch. */
  outline?: { r: Rect; round: boolean };
  /** Extent of the drawn ink (without the label). */
  bounds: Rect;
  /** A brace beside its lines: the pieces it's in (`bounds`: the one with the note), and the items whose lines make room for the note. */
  parts?: Rect[];
  room?: { first: string; last: string };
  /** A line from the shape to its note, when the note had to move away (set by layout). */
  leader?: string;
};

const f = (n: number) => Math.round(n * 10) / 10;

/** Geometry for a mark over `lines` (one rect per visual line the target spans). */
export function markGeo(kind: MarkKind, lines: Rect[]): MarkGeo | null {
  if (!lines.length) return null;
  if (kind === 'underline' || kind === 'strike' || kind === 'highlight' || kind === 'note') {
    // Line-based marks follow the text across line wraps.
    const parts = lines.map((r) => shape(kind, r));
    return { d: parts.map((p) => p.d).join(' '), filled: parts[0].filled, label: parts[parts.length - 1].label, bounds: union(parts.map((p) => p.bounds))! };
  }
  return shape(kind, union(lines)!);
}

function shape(kind: MarkKind, r: Rect): MarkGeo {
  const g = path(kind, r);
  const bounds =
    g.outline?.r ??
    (kind === 'underline' ? { x: r.x, y: r.y + r.h + 1, w: r.w, h: 2 }
      : kind === 'rightbrace' ? { x: r.x + r.w + SIDE_GAP, y: r.y, w: sideDepth(r.h), h: r.h }
      : kind === 'leftbrace' ? { x: r.x - SIDE_GAP - sideDepth(r.h), y: r.y, w: sideDepth(r.h), h: r.h }
      : kind === 'brace' ? { x: r.x, y: r.y + r.h + 3, w: r.w, h: Math.min(8, Math.max(5, r.w / 10)) }
      : r);
  return { ...g, bounds };
}

function path(kind: MarkKind, r: Rect): Omit<MarkGeo, 'bounds'> {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const below = { x: cx, y: r.y + r.h + 16, below: true };
  const above = { x: cx, y: r.y - 8, below: false };
  switch (kind) {
    case 'box': {
      const p = 3, x = r.x - p, y = r.y - p, w = r.w + 2 * p, h = r.h + 2 * p, c = 4;
      return {
        d: `M${f(x + c)},${f(y)} H${f(x + w - c)} Q${f(x + w)},${f(y)} ${f(x + w)},${f(y + c)} V${f(y + h - c)} Q${f(x + w)},${f(y + h)} ${f(x + w - c)},${f(y + h)} H${f(x + c)} Q${f(x)},${f(y + h)} ${f(x)},${f(y + h - c)} V${f(y + c)} Q${f(x)},${f(y)} ${f(x + c)},${f(y)} Z`,
        filled: false,
        label: { ...above, y: y - 6 },
        outline: { r: { x, y, w, h }, round: false },
      };
    }
    case 'circle': {
      // Smallest-ish ellipse through the padded rect's corners.
      // Neighbouring symbols are closer than neighbouring lines, so reach out
      // only a little sideways and more up and down (capped: a hand-drawn
      // circle may clip a corner of the ink box, which is rarely inked).
      // (A tall, narrow one, a matrix's column, has the room sideways it'd have up and down,
      // or the ellipse grazes the corners of its first and last entries.)
      const tall = r.h > 2.5 * r.w;
      const hw = r.w / 2 + (tall ? 3 : 1.5), hh = r.h / 2 + 1.5;
      const rx = hw + (tall ? Math.max(4, Math.min(10, hh * 0.15)) : Math.max(3.5, Math.min(10, hw * 0.2)));
      const ry = Math.min(hh / Math.sqrt(1 - (hw * hw) / (rx * rx)), hh * 1.45 + 3);
      return {
        d: `M${f(cx - rx)},${f(cy)} A${f(rx)},${f(ry)} 0 1 1 ${f(cx + rx)},${f(cy)} A${f(rx)},${f(ry)} 0 1 1 ${f(cx - rx)},${f(cy)}`,
        filled: false,
        label: { ...above, y: cy - ry - 6 },
        outline: { r: { x: cx - rx, y: cy - ry, w: 2 * rx, h: 2 * ry }, round: true },
      };
    }
    case 'underline': {
      const y = r.y + r.h + 2;
      return { d: `M${f(r.x)},${f(y)} H${f(r.x + r.w)}`, filled: false, label: { ...below, y: y + 14 } };
    }
    case 'strike':
      return { d: `M${f(r.x - 2)},${f(cy)} H${f(r.x + r.w + 2)}`, filled: false, label: above };
    case 'note': {
      // No shape: what it's on, outlined only while it's hovered or selected (see MarkLayer);
      // its note right under it.
      const x = r.x - 1, y = r.y - 1, w = r.w + 2, h = r.h + 2;
      return { d: `M${f(x)},${f(y)} H${f(x + w)} V${f(y + h)} H${f(x)} Z`, filled: false, label: { ...below, y: r.y + r.h + 14 } };
    }
    case 'highlight': {
      const x = r.x - 2, y = r.y, w = r.w + 4, h = r.h;
      return { d: `M${f(x)},${f(y)} H${f(x + w)} V${f(y + h)} H${f(x)} Z`, filled: true, label: above };
    }
    case 'brace': {
      // Horizontal curly brace under the target, tip pointing down.
      const y = r.y + r.h + 3, d = Math.min(8, Math.max(5, r.w / 10)), x0 = r.x, x1 = r.x + r.w, m = cx;
      return {
        d: `M${f(x0)},${f(y)} Q${f(x0)},${f(y + d / 2)} ${f(x0 + d)},${f(y + d / 2)} H${f(m - d)} Q${f(m)},${f(y + d / 2)} ${f(m)},${f(y + d)} Q${f(m)},${f(y + d / 2)} ${f(m + d)},${f(y + d / 2)} H${f(x1 - d)} Q${f(x1)},${f(y + d / 2)} ${f(x1)},${f(y)}`,
        filled: false,
        label: { ...below, y: y + d + 13 },
      };
    }
    case 'leftbrace':
    case 'rightbrace': {
      // The same brace upright, its tip pointing away from the target.
      const s = kind === 'leftbrace' ? -1 : 1, d = sideDepth(r.h), c = Math.min(d, r.h / 4);
      const x = (s < 0 ? r.x : r.x + r.w) + s * SIDE_GAP, mx = x + (s * d) / 2, tip = x + s * d, y0 = r.y, y1 = r.y + r.h;
      return {
        d: `M${f(x)},${f(y0)} Q${f(mx)},${f(y0)} ${f(mx)},${f(y0 + c)} V${f(cy - c)} Q${f(mx)},${f(cy)} ${f(tip)},${f(cy)} Q${f(mx)},${f(cy)} ${f(mx)},${f(cy + c)} V${f(y1 - c)} Q${f(mx)},${f(y1)} ${f(x)},${f(y1)}`,
        filled: false,
        // (where a note starts being typed; layout puts it beside the tip by its width)
        label: { x: tip + s * 8, y: cy + 5, below: true },
      };
    }
  }
}

/** Between the target and a brace beside it, and how far the brace reaches out. */
const SIDE_GAP = 4;
const sideDepth = (h: number) => Math.min(10, Math.max(6, h / 10));
/** Notes beside a brace wrap at this width, and go under it when there's less room than the other. */
const SIDE_NOTE = 200, SIDE_ROOM = 64;

/**
 * Where a brace beside `t` goes: right next to it, or past whatever else is on its lines
 * (the rest of a sentence, a longer line). `r` is the target stretched out to there, to draw
 * the brace for. Its note (`size`: how big it is, wrapped) sits at the tip, or under the
 * brace's end when there's no room between the tip and the edge (`lo`, `hi`). There it keeps
 * off what's `drawn` only: the text under it moves to make room for it, and a note moving for
 * the text too would chase it down the page.
 */
export function besideBrace(
  kind: MarkKind, t: Rect,
  o: { obstacles: Rect[]; drawn?: Rect[]; lo: number; hi: number; size?: (maxW: number) => { w: number; h: number } },
): { r: Rect; note?: { box: Rect; maxW?: number } } {
  // worked out as a right brace; a left one is its mirror image
  const left = kind === 'leftbrace';
  const flip = (q: Rect): Rect => (left ? { ...q, x: -q.x - q.w } : q);
  const T = flip(t), drawn = (o.drawn ?? []).map(flip), all = [...o.obstacles.map(flip), ...drawn], limit = left ? -o.lo : o.hi, start = left ? -o.hi : o.lo;
  const lines = all.filter((q) => q.y < t.y + t.h - 2 && q.y + q.h > t.y + 2).sort((a, b) => a.x - b.x);
  const reach = SIDE_GAP + sideDepth(t.h);
  const clear = (x: number) => {
    for (const q of lines) if (q.x < x + reach + 2 && q.x + q.w > x + 0.5) x = q.x + q.w;
    return x;
  };
  const hits = (b: Rect, qs = all) => qs.filter((q) => q.x < b.x + b.w && b.x < q.x + q.w && q.y < b.y + b.h - 1 && b.y + 1 < q.y + q.h);
  const at = (x: number): Rect => flip({ ...T, w: x - T.x });
  const near = clear(T.x + T.w);
  if (!o.size) return { r: at(near) };
  const one = o.size(Infinity).w;
  const wrapped = (w: number, maxW: number) => (one > maxW ? Math.ceil(w) + 1 : undefined);
  // (each try goes past something in the way, so there are no more tries than obstacles)
  for (let x = near, k = 0; k <= all.length; k++) {
    const nx = x + reach + 3, room = limit - nx, maxW = Math.min(SIDE_NOTE, room);
    if (room < Math.min(one, SIDE_ROOM)) break;
    const s = o.size(maxW);
    if (s.w > room) break; // (a word too long for it)
    const box = { x: nx, y: t.y + t.h / 2 - s.h / 2, w: s.w, h: s.h };
    const hit = hits(box);
    if (!hit.length) return { r: at(x), note: { box: flip(box), maxW: wrapped(s.w, maxW) } };
    x = clear(Math.max(x, ...hit.map((q) => q.x + q.w)));
  }
  const maxW = Math.min(SIDE_NOTE, Math.max(SIDE_ROOM, limit - start)), s = o.size(maxW);
  const box = { x: Math.min(near + reach, limit) - s.w, y: t.y + t.h + 4, w: s.w, h: s.h };
  for (let k = 0, hit = hits(box, drawn); hit.length && k <= drawn.length; k++, hit = hits(box, drawn)) box.y = Math.max(...hit.map((q) => q.y + q.h)) + 2;
  return { r: at(near), note: { box: flip(box), maxW: wrapped(s.w, maxW) } };
}

/** Colours a drawing can take; '' is the theme's arrow colour. */
export const INKS = ['', 'red', 'green', 'blue', 'purple'] as const;
export type Ink = (typeof INKS)[number];
export const inkVar = (c: string | undefined) => (c && (INKS as readonly string[]).includes(c) ? `var(--ink-${c})` : 'var(--arrow)');

/**
 * A whole line as a brace beside it keeps it: its block, so what's typed on it is braced too,
 * and the first and last things on it, so the brace goes where they go when the line is split
 * or joined to another. (A blank line: nothing.)
 */
export function lineIds(blk: Block): Id[] {
  if (isFigure(blk.kind)) return [blk.id];
  const on = (i: Item) => !(i.t === 'c' && (i.cell || /\s/.test(i.ch)));
  const first = blk.items.find(on), last = blk.items.findLast(on);
  return !first || !last ? [] : first === last ? [blk.id, first.id] : [blk.id, first.id, last.id];
}

/**
 * What a brace beside text is on, brought up to date with the lines as they are now (before
 * each edit): the ends of each whole line, the other half of a line that was split, and a line
 * on its own again after it was joined to another. `idsIn`: every id in a block.
 */
export function followLines(at: Id[], blocks: Block[], idsIn: (b: Block) => Set<Id>): Id[] {
  const has = new Set(at);
  const lines = blocks.map((blk) => lineIds(blk));
  const whole = lines.map((l, b) => l.length > 0 && (has.has(blocks[b].id) || (l.length > 1 && has.has(l[1]) && has.has(l[l.length - 1]))));
  if (!whole.includes(true)) return at;
  lines.forEach((l, b) => l.length > 1 && !whole[b] && whole[b - 1] && has.has(l[l.length - 1]) && (whole[b] = true));
  for (let b = lines.length - 2; b >= 0; b--) if (lines[b].length > 1 && !whole[b] && whole[b + 1] && has.has(lines[b][1])) whole[b] = true;
  // (a line cleared to be typed again is still braced; one left blank by enter at its start isn't)
  const moved = (b: number) => !!blocks[b] && whole[b] && !has.has(blocks[b].id);
  const kept = blocks.flatMap((blk, b) => (whole[b] ? lines[b] : !lines[b].length && has.has(blk.id) && !moved(b + 1) && !moved(b - 1) ? [blk.id] : []));
  const on = new Set(kept), sets = blocks.filter((_, b) => whole[b]).map(idsIn);
  // (and what's on part of a line, joined to one that isn't braced)
  const rest = at.filter((id) => !on.has(id) && !sets.some((s) => s.has(id)));
  const part = rest.length ? blocks.filter((_, b) => !whole[b] && lines[b].length).map(idsIn) : [];
  const next = [...kept, ...rest.filter((id) => part.some((s) => s.has(id)))];
  return next.length === at.length && next.every((id, i) => id === at[i]) ? at : next;
}

/**
 * Spread boxes along a row so they don't overlap, keeping each as close to its
 * wanted centre as possible: overlapping boxes merge into a cluster centred on
 * the average of what its members want (the classic label-spreading method).
 * Returns the new centres and the clusters (indices) that ended up touching.
 */
export function spread(items: { x: number; w: number; wt?: number }[], gap = 8): { x: number[]; groups: number[][] } {
  type C = { idx: number[]; start: number; width: number };
  const order = items.map((_, i) => i).sort((a, b) => items[a].x - items[b].x);
  // weighted average: a box with a larger weight `wt` moves less
  const place = (idx: number[]): C => {
    let off = 0, sum = 0, ws = 0;
    for (const i of idx) {
      const w = items[i].wt ?? 1;
      sum += w * (items[i].x - (off + items[i].w / 2));
      ws += w;
      off += items[i].w + gap;
    }
    return { idx, start: sum / ws, width: off - gap };
  };
  const cs: C[] = [];
  for (const i of order) {
    cs.push(place([i]));
    while (cs.length > 1) {
      const [a, b] = cs.slice(-2);
      if (a.start + a.width + gap <= b.start) break;
      cs.splice(-2, 2, place([...a.idx, ...b.idx]));
    }
  }
  const x = new Array<number>(items.length);
  for (const c of cs) {
    let off = c.start;
    for (const i of c.idx) {
      x[i] = off + items[i].w / 2;
      off += items[i].w + gap;
    }
  }
  return { x, groups: cs.map((c) => c.idx) };
}
