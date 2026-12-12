// The numbers a note shows, counted from its blocks: headings (2.1), display formulas (3) and
// numbered boxes (Theorem 2), through the note or within its # headings (NoteSettings). The
// page, the outline, the exports and the LaTeX import all count here, so they agree.

import { itemsText, tableCaptionOf, unnumberedOf } from './markdown';
import { BOX_NAME, NUMBERED_BOX, OWN_COUNT, itemAt, type Block, type Id, type ListMarker, type MathItem, type NoteSettings } from './model';

const textOf = (blk: Block) => itemsText(blk.items);
const LEVEL: Record<string, number> = { h1: 0, h2: 1, h3: 2 };

/** A heading with `{-}` at its end: not numbered, and not a section that numbers count within. */
export const unnumbered = (blk: Block) => blk.kind in LEVEL && unnumberedOf(textOf(blk)) > 0;

/** A # heading that starts a section (one with `{-}` doesn't, as \section* doesn't in LaTeX). */
const startsSection = (blk: Block) => blk.kind === 'h1' && !unnumbered(blk);

/**
 * Each numbered heading's number, by block id: 2, 2.1, 2.1.3. A heading with `{-}` isn't
 * counted; one deeper than any above it leaves out the levels it skipped (a ## first is 1).
 */
export function headingNumbers(blocks: Block[]): Map<Id, string> {
  const out = new Map<Id, string>();
  const n = [0, 0, 0];
  for (const blk of blocks) {
    const l = LEVEL[blk.kind];
    if (l === undefined || unnumbered(blk)) continue;
    n[l]++;
    n.fill(0, l + 1);
    // (no 0. for a level not yet begun)
    const first = n.findIndex((x) => x > 0);
    out.set(blk.id, n.slice(first, l + 1).join('.'));
  }
  return out;
}

/** A paragraph `Table: …` right above or below a table: its caption. */
export const isTableCaption = (blocks: Block[], b: number) =>
  blocks[b]?.kind === 'p' && (blocks[b - 1]?.kind === 'tr' || blocks[b + 1]?.kind === 'tr') && tableCaptionOf(textOf(blocks[b])) > 0;

/** How a problem's or an exercise's own number is given: `(4.12)` at its first line's start. */
export const GIVEN = /^\s*\((\d+(?:\.\d+)*[a-z]?)\)\s*/;
/** The number a box's first line gives it (a problem's or an exercise's), if any. */
export const givenNumber = (blk: Block) => (blk.box && OWN_COUNT.has(blk.box.k) ? GIVEN.exec(textOf(blk))?.[1] : undefined);

/**
 * What each numbered thing is called, by id: a numbered display formula's `(3)`, a numbered
 * box's `Theorem 2` (formulas count on their own, boxes together, but problems and exercises
 * each by themselves). `within`: each # heading starts the counts again and comes first, (2.5)
 * and Theorem 2.3 (before the first, plain). A problem given its number, (4.12), is Problem
 * 4.12, and a whole number given is counted on from: the next is Problem 5. With `figures`,
 * pictures and diagrams with a caption are `Figure 1` and tables' captions `Table 1` (through
 * the note, by their block's id); with `sections`, numbered headings are `Section 2.1`.
 */
/** How many numbers a display formula numbered row by row takes: one for each row of the aligned block it is (1: it isn't one, or has one row). */
export function numberedRows(m: MathItem): number {
  const n = m.rows && m.root.length === 1 && m.root[0].k === 'cmd' && m.root[0].name === 'aligned' ? m.root[0] : null;
  return n ? Math.max(1, Math.ceil(n.slots.length / (n.cols || 1))) : 1;
}

/** Each row's number, without its brackets, for a formula numbered row by row (undefined: it isn't). */
export function rowTags(m: MathItem, labels: Map<Id, string>): string[] | undefined {
  const k = m.display && m.num && !m.tag ? numberedRows(m) : 1;
  return k > 1 ? Array.from({ length: k }, (_, r) => (labels.get(r ? `${m.id}:${r}` : m.id) ?? '').replace(/^\((.*)\)$/, '$1')) : undefined;
}

export function numberLabels(blocks: Block[], within = false, more: { figures?: boolean; sections?: boolean; prefix?: string; suffix?: string } = {}): Map<Id, string> {
  const out = new Map<Id, string>();
  let eq = 0, bx = 0, h = 0, own: Record<string, number> = {}, fig = 0, tab = 0;
  if (more.sections) for (const [id, n] of headingNumbers(blocks)) out.set(id, `Section ${n}`);
  for (let b = 0; b < blocks.length; b++) {
    const blk = blocks[b], box = blk.box;
    if (more.figures && (blk.kind === 'img' || blk.kind === 'diagram') && blk.items.length) out.set(blk.id, `Figure ${++fig}`);
    else if (more.figures && blk.kind === 'p' && isTableCaption(blocks, b)) out.set(blk.id, `Table ${++tab}`);
    if (within && startsSection(blk)) (h++), (eq = bx = 0), (own = {});
    const pre = h ? `${h}.` : '';
    if (box && NUMBERED_BOX.has(box.k) && blocks[b - 1]?.box?.id !== box.id) {
      const given = givenNumber(blk);
      if (given && /^\d+$/.test(given)) own[box.k] = +given;
      // (a counted one with what goes before and after it: A.2, 3′; one given as typed)
      const n = given ?? (more.prefix ?? '') + (OWN_COUNT.has(box.k) ? pre + (own[box.k] = (own[box.k] ?? 0) + 1) : pre + ++bx) + (more.suffix ?? '');
      out.set(box.id, `${BOX_NAME[box.k]} ${n}`);
    }
    // (a display formula is a line of its own; one with a tag of its own is called that, and counts for nothing)
    const m = blk.items[0];
    if (m?.t === 'm' && m.display && m.tag) out.set(m.id, `(${m.tag})`);
    else if (m?.t === 'm' && m.display && m.num) {
      // (numbered row by row: each row after the first by the formula's id and its row, id:1, id:2…)
      out.set(m.id, `(${pre}${++eq})`);
      for (let r = 1; r < numberedRows(m); r++) out.set(`${m.id}:${r}`, `(${pre}${++eq})`);
    }
  }
  return out;
}

// ── numbered list items: 1. 2., a) b), (i) (ii)… ──

/** A number in small roman numerals: 4 → iv. */
export function roman(n: number): string {
  if (n <= 0 || !Number.isFinite(n)) return String(n);
  const R: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let out = '';
  for (const [v, s] of R) while (n >= v) (out += s), (n -= v);
  return out;
}

const alpha = (n: number) => {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(97 + ((n - 1) % 26)) + s;
  return s;
};

/** The `n`th item's number in a style: 3 as `3.`, `c)`, `(iii)`. */
export function listLabel(n: number, marker?: ListMarker): string {
  const m = marker ?? '1.';
  return m.replace(/[1ai]/, m.includes('a') ? alpha(n) : m.includes('i') ? roman(n) : String(n));
}

/**
 * Each block's list number as shown (`3.`, `b)`, `(ii)`), undefined if it has none: each item
 * counts on from the one before at its depth; a bullet there, another style, or anything that
 * isn't a list starts again (going back out keeps the outer count).
 */
export function listLabels(blocks: Block[]): (string | undefined)[] {
  // (numbered 1.1.: with the numbers of the items it's in, each the last at its depth)
  const path: number[] = [];
  return listCounts(blocks).map((n, b) => {
    const blk = blocks[b], d = blk.indent ?? 0;
    if (blk.kind !== 'li' && blk.kind !== 'ol') path.length = 0;
    else if (itemAt(blocks, b) === b) (path.length = d + 1), (path[d] = n);
    if (!n) return undefined;
    return blk.marker === '1.1.' ? `${path.filter((v) => v > 0).join('.')}.` : listLabel(n, blk.marker);
  });
}

/** Each numbered item's number (0 for anything else), counting on in a list of one style, or from an item's own start. */
export function listCounts(blocks: Block[]): number[] {
  const out: number[] = [];
  const count: number[] = [], style: (ListMarker | '1.' | '')[] = [];
  for (let b = 0; b < blocks.length; b++) {
    const blk = blocks[b];
    if (blk.kind !== 'li' && blk.kind !== 'ol') {
      count.length = style.length = 0;
      out.push(0);
      continue;
    }
    // (a line going on in an item: no number, and the count goes on after it)
    if (itemAt(blocks, b) !== b) {
      count.length = style.length = (blk.indent ?? 0) + 1;
      out.push(0);
      continue;
    }
    const d = blk.indent ?? 0, s = blk.kind === 'ol' ? (blk.marker ?? '1.') : '';
    count.length = style.length = d + 1;
    count[d] = s && blk.start !== undefined ? blk.start : s && style[d] === s ? count[d] + 1 : s ? 1 : 0;
    style[d] = s;
    out.push(s ? count[d] : 0);
  }
  return out;
}

/**
 * A list item's marker as typed or written: `a)`, `(ii)`, `3.` → its style and number (null:
 * not one). i, v, x, l make Roman numerals (to 89), but a single v, x or l (or an i after h) only
 * after an item numbered that way (`after`).
 */
export function parseMarker(s: string, after?: ListMarker | '1.'): { marker?: ListMarker; n: number } | null {
  const m = /^(\()?(\d{1,3}|[a-z]+)([.)])$/.exec(s);
  if (!m || (m[1] && m[3] !== ')')) return null;
  const [, open, t, close] = m;
  if (/^\d/.test(t)) return open ? null : { marker: close === ')' ? '1)' : undefined, n: +t };
  const style = (k: 'a' | 'i') => `${open ? '(' : ''}${k}${close}` as ListMarker;
  const romanAfter = !!after && after.includes('i');
  const value = romanValue(t);
  const isRoman = value > 0 && roman(value) === t && (t === 'i' ? !(after?.includes('a')) : t.length > 1 || romanAfter);
  if (isRoman) return { marker: style('i'), n: value };
  return t.length === 1 ? { marker: style('a'), n: t.charCodeAt(0) - 96 } : null;
}
function romanValue(t: string): number {
  if (!/^[ivxl]+$/.test(t)) return 0;
  const v: Record<string, number> = { i: 1, v: 5, x: 10, l: 50 };
  let n = 0;
  for (let k = 0; k < t.length; k++) n += v[t[k]] < (v[t[k + 1]] ?? 0) ? -v[t[k]] : v[t[k]];
  return n;
}

/** How a note is numbered: formulas and boxes within its # headings, and its headings numbered. */
export type Numbering = { within: boolean; headings: boolean };
/** A note's numbering as its own settings say (where the editor isn't there to add the global ones). */
export const numberingOf = (s?: NoteSettings): Numbering => ({ within: s?.numbering === 'heading', headings: !!s?.headings });
