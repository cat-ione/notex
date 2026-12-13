// Tables changed as a word processor changes them: columns and rows added and taken away, cells
// merged and split, lines drawn round cells and cells shaded, each change keeping every merge
// a whole rectangle (see tableGrid). Places are counted in the grid: row `i` is the table's
// `i`th row (its header 0), column `c` its `c`th.

import { type Block, type CellLook, type Edge, type Item, chars, spliceItems } from './model';
import { cellRegion, cellSpans, emptyRow, MIN_COLUMN, tableGrid, wall, type Grid } from './tables';

/** Rows i0…i1 and columns c0…c1 of a table. */
export type Rect = { i0: number; i1: number; c0: number; c1: number };

/** Which of the cells' lines: as Word's borders button has them. */
export type Sides = 'all' | 'outside' | 'inside' | 'insideh' | 'insidev' | 'top' | 'bottom' | 'left' | 'right' | 'none';
export const SIDES: Sides[] = ['all', 'outside', 'inside', 'insideh', 'insidev', 'top', 'bottom', 'left', 'right', 'none'];

const isOwner = (g: Grid, i: number, c: number) => g.owner[i]?.[c]?.[0] === i && g.owner[i]?.[c]?.[1] === c;

/** Cell `c` of `blk` with `set` in its own look (a key set undefined: as usual again). */
export function setLook(blk: Block, c: number, set: Partial<CellLook>) {
  const cells = [...(blk.cells ?? [])];
  while (cells.length <= c) cells.push(null);
  const next: CellLook = { ...(cells[c] ?? {}), ...set };
  for (const k of Object.keys(next) as (keyof CellLook)[]) if (next[k] === undefined) delete next[k];
  cells[c] = Object.keys(next).length ? next : null;
  while (cells.length && !cells[cells.length - 1]) cells.pop();
  if (cells.length) blk.cells = cells;
  else delete blk.cells;
}

/** A cell's text taken out of it. */
function takeText(blk: Block, c: number): Item[] {
  const [s, e] = cellSpans(blk.items)[c] ?? [0, 0];
  return e > s ? spliceItems(blk, s, e - s) : [];
}

/** Text put in a cell, at its start or end (a space between it and what's there). */
function putText(blk: Block, c: number, text: Item[], atStart = false) {
  if (!text.some((it) => it.t !== 'c' || it.ch.trim())) return;
  const [s, e] = cellSpans(blk.items)[c] ?? [0, 0];
  const join = e > s ? chars(' ') : [];
  spliceItems(blk, atStart ? s : e, 0, atStart ? [...text, ...join] : [...join, ...text]);
}

/** `xs` with `n` empty places at `at` (none: still none). */
function widen<T>(xs: (T | null)[] | undefined, at: number, n: number): (T | null)[] | undefined {
  if (!xs) return xs;
  const out = [...xs.slice(0, at), ...Array<null>(n).fill(null), ...xs.slice(at)];
  return out;
}

/** The rectangle `r` made larger until no merge sticks out of it. */
export function expandRect(g: Grid, r: Rect): Rect {
  let { i0, i1, c0, c1 } = r;
  for (let again = true; again; ) {
    again = false;
    for (let i = i0; i <= i1; i++)
      for (let c = c0; c <= c1; c++) {
        const [oi, oc] = g.owner[i]?.[c] ?? [i, c];
        const m = cellRegion(g, oi, oc);
        if (m.i0 < i0 || m.i1 > i1 || m.c0 < c0 || m.c1 > c1) {
          (i0 = Math.min(i0, m.i0)), (i1 = Math.max(i1, m.i1)), (c0 = Math.min(c0, m.c0)), (c1 = Math.max(c1, m.c1));
          again = true;
        }
      }
  }
  return { i0, i1, c0, c1 };
}

/** `n` empty columns put in before column `at` (`at` past the last: at the end); a merge across that place grows over them. */
export function addColumns(blocks: Block[], head: number, at: number, n: number) {
  const g = tableGrid(blocks, head);
  g.rows.forEach((b, i) => {
    for (let c = 0; c < g.cols; c++) {
      if (!isOwner(g, i, c)) continue;
      const m = cellRegion(g, i, c);
      if (m.c0 < at && m.c1 >= at) setLook(blocks[b], c, { span: m.c1 - m.c0 + n });
    }
  });
  for (const b of g.rows) {
    const blk = blocks[b], spans = cellSpans(blk.items);
    // (walls just after the one before cell `at`: the cells between them are the new ones)
    spliceItems(blk, at < spans.length ? spans[at][0] : blk.items.length, 0, Array.from({ length: n }, () => wall()));
    if (blk.cells) {
      blk.cells = widen(blk.cells, at, n)!;
      while (blk.cells.length && !blk.cells[blk.cells.length - 1]) blk.cells.pop();
    }
  }
  const h = blocks[head];
  h.aligns = widen(h.aligns ?? Array<null>(g.cols).fill(null), at, n);
  // (columns given widths: each new one as wide as the one beside it, as in a word processor)
  if (h.widths) {
    const w = h.widths[at - 1] ?? h.widths[at] ?? null;
    h.widths = widen(h.widths, at, n)!.map((x, k) => (k >= at && k < at + n ? w : x));
  }
}

/**
 * Column `c` taken away (false: it's the only one). A merge starting in it starts in the next
 * column instead, its text with it; one across it is a column narrower.
 */
export function removeColumn(blocks: Block[], head: number, c: number): boolean {
  const g = tableGrid(blocks, head);
  if (g.cols <= 1) return false;
  g.rows.forEach((b, i) => {
    const [oi, oc] = g.owner[i][c];
    if (oi !== i) return;
    const m = cellRegion(g, oi, oc);
    if (oc === c && m.c1 > c) {
      const look = blocks[b].cells?.[c] ?? {};
      putText(blocks[b], c + 1, takeText(blocks[b], c), true);
      setLook(blocks[b], c + 1, { ...look, span: m.c1 - c - 1 || undefined });
    } else if (oc < c) setLook(blocks[b], oc, { span: m.c1 - m.c0 - 1 || undefined });
  });
  for (const b of g.rows) {
    const blk = blocks[b], [s, e] = cellSpans(blk.items)[c];
    // (the cell and the wall before it)
    spliceItems(blk, s - 1, e - s + 1);
    if (blk.cells) blk.cells = blk.cells.filter((_, k) => k !== c);
    if (blk.cells && !blk.cells.some(Boolean)) delete blk.cells;
  }
  const h = blocks[head];
  h.aligns = (h.aligns ?? []).filter((_, k) => k !== c);
  if (h.widths) h.widths = h.widths.filter((_, k) => k !== c);
  if (h.widths && !h.widths.some(Boolean)) delete h.widths;
  return true;
}

/** `n` empty rows put in before row `at` (never above the header); a merge across that place grows over them. */
export function addRows(blocks: Block[], head: number, at: number, n: number) {
  const g = tableGrid(blocks, head);
  at = Math.max(1, Math.min(at, g.rows.length));
  g.rows.forEach((b, i) => {
    for (let c = 0; c < g.cols; c++) {
      if (!isOwner(g, i, c)) continue;
      const m = cellRegion(g, i, c);
      if (m.i0 < at && m.i1 >= at) setLook(blocks[b], c, { down: m.i1 - m.i0 + n });
    }
  });
  const pos = at < g.rows.length ? g.rows[at] : g.rows[g.rows.length - 1] + 1;
  blocks.splice(pos, 0, ...Array.from({ length: n }, () => emptyRow(g.cols)));
}

/**
 * Row `i` taken away (false: the header, which stays). A merge starting in it starts in the
 * next row instead, its text with it; one across it is a row shorter.
 */
export function removeRow(blocks: Block[], head: number, i: number): boolean {
  const g = tableGrid(blocks, head);
  if (i < 1 || i >= g.rows.length) return false;
  for (let c = 0; c < g.cols; c++) {
    const [oi, oc] = g.owner[i][c];
    if (oc !== c) continue;
    const m = cellRegion(g, oi, oc);
    if (oi === i && m.i1 > i) {
      const from = blocks[g.rows[i]], to = blocks[g.rows[i + 1]];
      const look = from.cells?.[c] ?? {};
      putText(to, c, takeText(from, c), true);
      setLook(to, c, { ...look, down: m.i1 - i - 1 || undefined });
    } else if (oi < i) setLook(blocks[g.rows[oi]], oc, { down: m.i1 - m.i0 - 1 || undefined });
  }
  blocks.splice(g.rows[i], 1);
  return true;
}

/** Sizes of `parts` groups of `count` as even as can be (the larger first). */
function groups(count: number, parts: number): number[] {
  return Array.from({ length: parts }, (_, k) => Math.floor(count / parts) + (k < count % parts ? 1 : 0));
}

/**
 * The cell at row `i`, column `c` split into `cols` × `rows` cells, as a word processor does:
 * past the places it takes, new columns (and rows) come in, the cells beside it growing over
 * them; its text stays in the first. Returns the places the cells it was split into take.
 */
export function splitCell(blocks: Block[], head: number, i: number, c: number, cols: number, rows: number): Rect {
  let g = tableGrid(blocks, head);
  let { i0, i1, c0, c1 } = cellRegion(g, ...((g.owner[i]?.[c] ?? [i, c]) as [number, number]));
  const own = blocks[g.rows[i0]].cells?.[c0] ?? {};
  if (cols > c1 - c0 + 1) {
    const n = cols - (c1 - c0 + 1), w = blocks[head].widths?.[c1];
    const beside = new Set<string>();
    for (let k = 0; k < g.rows.length; k++) if (k < i0 || k > i1) beside.add(g.owner[k][c1].join(','));
    addColumns(blocks, head, c1 + 1, n);
    for (const o of beside) {
      const [oi, oc] = o.split(',').map(Number), m = cellRegion(g, oi, oc);
      if (m.c1 === c1) setLook(blocks[g.rows[oi]], oc, { span: m.c1 - m.c0 + n });
    }
    // (its column's width, shared)
    if (w) for (let k = c1; k <= c1 + n; k++) blocks[head].widths![k] = Math.max(MIN_COLUMN, Math.round(w / (n + 1)));
    c1 += n;
  }
  if (rows > i1 - i0 + 1) {
    const n = rows - (i1 - i0 + 1);
    g = tableGrid(blocks, head);
    const beside = new Set<string>();
    for (let k = 0; k < g.cols; k++) if (k < c0 || k > c1) beside.add(g.owner[i1][k].join(','));
    addRows(blocks, head, i1 + 1, n);
    for (const o of beside) {
      const [oi, oc] = o.split(',').map(Number), m = cellRegion(g, oi, oc);
      if (m.i1 === i1) setLook(blocks[g.rows[oi]], oc, { down: m.i1 - m.i0 + n });
    }
    i1 += n;
  }
  g = tableGrid(blocks, head);
  setLook(blocks[g.rows[i0]], c0, { span: undefined, down: undefined });
  let ra = i0;
  for (const h of groups(i1 - i0 + 1, rows)) {
    let ca = c0;
    for (const w of groups(c1 - c0 + 1, cols)) {
      // (each cell it's split into keeps where its text sits and its shading, and the lines
      // round the cell those on its edge)
      const look: Partial<CellLook> = {
        span: w > 1 ? w - 1 : undefined, down: h > 1 ? h - 1 : undefined, v: own.v, bg: own.bg,
        t: ra === i0 ? own.t : undefined, b: ra + h - 1 === i1 ? own.b : undefined, l: ca === c0 ? own.l : undefined, r: ca + w - 1 === c1 ? own.r : undefined,
      };
      setLook(blocks[g.rows[ra]], ca, look);
      ca += w;
    }
    ra += h;
  }
  return { i0, i1, c0, c1 };
}

/**
 * The cells in `r` merged into one (`r` grown to take in whole merges), their text in the first,
 * which keeps its look but for its lines at the right and under it: those of the cells there.
 * Returns what it took.
 */
export function mergeCells(blocks: Block[], head: number, r: Rect): Rect {
  const g = tableGrid(blocks, head);
  r = expandRect(g, r);
  const first = blocks[g.rows[r.i0]];
  const look = (i: number, c: number) => blocks[g.rows[i]].cells?.[c] ?? {};
  const edges = { r: look(r.i0, r.c1).r, b: look(r.i1, r.c0).b };
  const moved: Item[] = [];
  for (let i = r.i0; i <= r.i1; i++)
    for (let c = r.c0; c <= r.c1; c++) {
      if (i === r.i0 && c === r.c0) continue;
      const blk = blocks[g.rows[i]], text = takeText(blk, c);
      if (text.some((it) => it.t !== 'c' || it.ch.trim())) moved.push(...chars(' '), ...text);
      // (a place the merge takes in: nothing of its own)
      setLook(blk, c, { span: undefined, down: undefined, v: undefined, bg: undefined, t: undefined, r: undefined, b: undefined, l: undefined });
    }
  const [, end] = cellSpans(first.items)[r.c0];
  if (moved.length && end === cellSpans(first.items)[r.c0][0]) moved.shift();
  spliceItems(first, end, 0, moved);
  setLook(first, r.c0, { span: r.c1 > r.c0 ? r.c1 - r.c0 : undefined, down: r.i1 > r.i0 ? r.i1 - r.i0 : undefined, ...edges });
  return r;
}

const OPPOSITE = { t: 'b', b: 't', l: 'r', r: 'l' } as const;
type Side = keyof typeof OPPOSITE;

/**
 * Lines drawn round the cells in `r` (grown to take in whole merges): `which` of them (none: all
 * of them, taken away), in `style` (thin: as lines usually are). Each line is kept on both cells
 * it lies between. Returns the style the lines now have.
 */
export function setEdges(blocks: Block[], head: number, r: Rect, which: Sides, style: Edge): Edge {
  const g = tableGrid(blocks, head);
  r = expandRect(g, r);
  if (which === 'none') style = 'none';
  const want: { i: number; c: number; side: Side }[] = [];
  for (let i = r.i0; i <= r.i1; i++)
    for (let c = r.c0; c <= r.c1; c++) {
      if (!isOwner(g, i, c)) continue;
      const m = cellRegion(g, i, c);
      const outer = { t: m.i0 === r.i0, b: m.i1 === r.i1, l: m.c0 === r.c0, r: m.c1 === r.c1 };
      for (const side of ['t', 'r', 'b', 'l'] as Side[]) {
        const across = side === 't' || side === 'b';
        const on =
          which === 'all' || which === 'none' ? true
          : which === 'outside' ? outer[side]
          : which === 'inside' ? !outer[side]
          : which === 'insideh' ? !outer[side] && across
          : which === 'insidev' ? !outer[side] && !across
          : outer[side] && side === which[0];
        if (on) want.push({ i, c, side });
      }
    }
  const to = style, value = to === 'thin' ? undefined : to;
  for (const { i, c, side } of want) {
    setLook(blocks[g.rows[i]], c, { [side]: value });
    // (and the cells on the other side of the line)
    const m = cellRegion(g, i, c), seen = new Set<string>();
    const across: [number, number][] =
      side === 't' ? range(m.c0, m.c1).map((k) => [m.i0 - 1, k])
      : side === 'b' ? range(m.c0, m.c1).map((k) => [m.i1 + 1, k])
      : side === 'l' ? range(m.i0, m.i1).map((k) => [k, m.c0 - 1])
      : range(m.i0, m.i1).map((k) => [k, m.c1 + 1]);
    for (const [ai, ac] of across) {
      const o = g.owner[ai]?.[ac];
      if (!o || seen.has(o.join(','))) continue;
      seen.add(o.join(','));
      setLook(blocks[g.rows[o[0]]], o[1], { [OPPOSITE[side]]: value });
    }
  }
  return to;
}

const range = (a: number, z: number) => Array.from({ length: z - a + 1 }, (_, k) => a + k);

/** The cells in `r` shaded `bg` (a colour as #rrggbb; undefined: not shaded). */
export function shadeCells(blocks: Block[], head: number, r: Rect, bg: string | undefined) {
  const g = tableGrid(blocks, head);
  r = expandRect(g, r);
  for (let i = r.i0; i <= r.i1; i++) for (let c = r.c0; c <= r.c1; c++) if (isOwner(g, i, c)) setLook(blocks[g.rows[i]], c, { bg });
}
