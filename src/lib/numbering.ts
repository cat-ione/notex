// The numbers a note shows, counted from its blocks: headings (2.1), display formulas (3) and
// numbered boxes (Theorem 2), through the note or within its # headings (NoteSettings). The
// page, the outline, the exports and the LaTeX import all count here, so they agree.

import { OBJ, unnumberedOf } from './markdown';
import { BOX_NAME, NUMBERED_BOX, type Block, type Id } from './model';

const textOf = (blk: Block) => blk.items.map((it) => (it.t === 'c' ? it.ch : OBJ)).join('');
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

/**
 * What each numbered thing is called, by id: a numbered display formula's `(3)`, a numbered
 * box's `Theorem 2` (formulas count on their own, boxes together). `within`: each # heading
 * starts both counts again and comes first, (2.5) and Theorem 2.3 (before the first, plain).
 */
export function numberLabels(blocks: Block[], within = false): Map<Id, string> {
  const out = new Map<Id, string>();
  let eq = 0, bx = 0, h = 0;
  for (let b = 0; b < blocks.length; b++) {
    const blk = blocks[b], box = blk.box;
    if (within && startsSection(blk)) (h++), (eq = bx = 0);
    const pre = h ? `${h}.` : '';
    if (box && NUMBERED_BOX.has(box.k) && blocks[b - 1]?.box?.id !== box.id) out.set(box.id, `${BOX_NAME[box.k]} ${pre}${++bx}`);
    // (a display formula is a line of its own)
    const m = blk.items[0];
    if (m?.t === 'm' && m.display && m.num) out.set(m.id, `(${pre}${++eq})`);
  }
  return out;
}
