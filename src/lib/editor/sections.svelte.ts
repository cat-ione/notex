// A note's sections: folding a heading's section out of sight (and the rest of a box, or a list
// item's lines and the items under it), and the outline at the page's side (headings and
// numbered boxes). Part of the Editor (see editor.svelte.ts).

import { OBJ, headingText } from '../markdown';
import { BOX_NAME, NUMBERED_BOX, isListKind, itemAt, type Block, type BoxKind } from '../model';
import type { Editor } from '../editor.svelte';
import { plainText } from './shared';

export class Sections {
  constructor(private ed: Editor) {}

  showOutline = $state(false);

  toggleOutline() {
    this.showOutline = !this.showOutline;
    try {
      localStorage.setItem('notex.outline', this.showOutline ? '1' : '');
    } catch {}
  }

  /** What the outline lists: headings (by level) and numbered boxes (theorems…), with where they are. */
  outline = $derived.by(() => {
    const out: { b: number; level: number; text: string; box?: BoxKind; folded: boolean }[] = [];
    const labels = this.ed.labels;
    this.ed.doc.blocks.forEach((blk, b) => {
      const L = this.level(blk);
      if (L) {
        const words = headingText(blk.items);
        const n = this.ed.headingNums.get(blk.id);
        out.push({ b, level: L, text: (n ? n + ' ' : '') + (words || '(empty heading)'), folded: !!blk.fold });
      }
      else if (blk.box && NUMBERED_BOX.has(blk.box.k) && this.ed.boxStarts(b)) {
        const words = plainText(blk.items).replace(new RegExp(OBJ, 'g'), '…').trim();
        out.push({ b, level: 4, text: `${labels.get(blk.box.id) ?? BOX_NAME[blk.box.k]}${words ? ' · ' + words.slice(0, 40) : ''}`, box: blk.box.k, folded: false });
      }
    });
    return out;
  });

  /** Go to block `b` (from the outline): unfolded, the caret at its start, in view. */
  goToBlock(b: number) {
    if (!this.ed.doc.blocks[b]) return;
    this.unfoldTo(b);
    if (this.ed.mode !== 'text') {
      this.ed.palette = null;
      this.ed.menus.closeMenu();
      if (this.ed.mode === 'sketch') this.ed.sketch.exit();
      this.ed.setMode('text');
    }
    this.ed.anchor = null;
    this.ed.b = b;
    this.ed.o = 0;
    this.ed.touch();
  }

  // ── folding: a heading's section out of sight, a box's rest, a list item's lines and items ──

  /** Heading level of a block (0: not a heading). */
  level = (blk: Block | undefined) => (blk?.kind === 'h1' ? 1 : blk?.kind === 'h2' ? 2 : blk?.kind === 'h3' ? 3 : 0);

  /** The end (exclusive) of heading `h`'s section: the next heading as high or higher. */
  sectionEnd(h: number): number {
    const blocks = this.ed.doc.blocks, L = this.level(blocks[h]);
    let e = h + 1;
    while (e < blocks.length && !(this.level(blocks[e]) && this.level(blocks[e]) <= L)) e++;
    return e;
  }

  /**
   * The end (exclusive) of what folds under block `h`: a heading's section; the rest of a box it
   * starts; a list item's other lines and the items under it (deeper in). h + 1: nothing.
   */
  foldEnd(h: number): number {
    const blocks = this.ed.doc.blocks, blk = blocks[h];
    if (!blk) return h + 1;
    if (this.level(blk)) return this.sectionEnd(h);
    let e = h + 1;
    if (blk.box && blocks[h - 1]?.box?.id !== blk.box.id) {
      while (e < blocks.length && blocks[e].box?.id === blk.box.id) e++;
    } else if (isListKind(blk.kind) && itemAt(blocks, h) === h) {
      const d = blk.indent ?? 0;
      while (e < blocks.length && isListKind(blocks[e].kind) && ((blocks[e].indent ?? 0) > d || itemAt(blocks, e) === h)) e++;
    }
    return e;
  }

  /** What ctrl+. folds from block `b`: it, when lines fold under it; else the box it's in; else its section's heading (-1: none). */
  foldTarget(b: number): number {
    if (this.foldEnd(b) > b + 1) return b;
    const blocks = this.ed.doc.blocks, box = blocks[b]?.box;
    if (box) {
      let s = b;
      while (s > 0 && blocks[s - 1].box?.id === box.id) s--;
      if (this.foldEnd(s) > s + 1) return s;
    }
    return this.headingOf(b);
  }

  /** Which blocks are folded out of sight (in a folded heading's section, box or list item). */
  folded = $derived.by(() => {
    const blocks = this.ed.doc.blocks;
    const out = new Array<boolean>(blocks.length).fill(false);
    for (let h = 0; h < blocks.length; h++) {
      if (!blocks[h].fold) continue;
      const e = this.foldEnd(h);
      for (let i = h + 1; i < e; i++) out[i] = true;
      h = e - 1;
    }
    return out;
  });

  /** How many lines heading `h` has folded away. */
  foldedCount = (h: number) => (this.ed.doc.blocks[h]?.fold ? this.foldEnd(h) - h - 1 : 0);

  /** Fold or unfold block `h` (what the caret is in by default: see foldTarget). */
  toggleFold(h = this.foldTarget(this.ed.b)) {
    const blk = this.ed.doc.blocks[h];
    if (h < 0 || !blk) return this.ed.flash('to fold, put the caret in a section, a box or a list item with more under it');
    if (!blk.fold && this.foldEnd(h) === h + 1) return this.ed.flash(this.level(blk) ? 'nothing under this heading to fold' : 'nothing here to fold');
    this.ed.checkpoint();
    if (blk.fold) delete blk.fold;
    else blk.fold = true;
    this.ed.forgetBlock(blk);
    // (the caret, if it was in what's folded, goes to the heading)
    if (blk.fold && this.ed.b > h && this.ed.b < this.foldEnd(h)) (this.ed.b = h), (this.ed.o = blk.items.length), (this.ed.anchor = null);
  }

  /** Every heading folded (or, when all are, unfolded). */
  foldAll(on: boolean) {
    this.ed.checkpoint();
    this.ed.doc.blocks.forEach((blk, h) => {
      if (!this.level(blk) || !!blk.fold === on || (on && this.sectionEnd(h) === h + 1)) return;
      if (on) blk.fold = true;
      else delete blk.fold;
      this.ed.forgetBlock(blk);
    });
    if (on && this.folded[this.ed.b]) {
      const h = this.headingOf(this.ed.b);
      (this.ed.b = h), (this.ed.o = this.ed.doc.blocks[h].items.length), (this.ed.anchor = null);
    }
  }

  /** The heading whose section block `b` is in (-1: none above it). */
  headingOf(b: number): number {
    for (let h = b; h >= 0; h--) if (this.level(this.ed.doc.blocks[h])) return h;
    return -1;
  }

  /** Unfold whatever hides block `b` (a hint or solution hidden in study mode too). */
  unfoldTo(b: number) {
    this.ed.study.showAt(b);
    for (let h = b - 1; h >= 0 && this.folded[b]; h--) {
      const blk = this.ed.doc.blocks[h];
      if (blk.fold && this.foldEnd(h) > b) delete blk.fold, this.ed.forgetBlock(blk);
    }
  }

  /** After an action: the caret never rests in what's folded (it went past it, or into it: open it). */
  keepOutOfFolds(from: number) {
    if (!this.folded[this.ed.b]) return;
    let h = this.ed.b;
    while (h > 0 && (this.folded[h] || !this.ed.doc.blocks[h].fold)) h--;
    const e = this.foldEnd(h);
    // moving down from the heading: past its section; moving up into it: to the heading
    if (from <= h && e < this.ed.doc.blocks.length) (this.ed.b = e), (this.ed.o = 0);
    else if (from >= e) (this.ed.b = h), (this.ed.o = this.ed.doc.blocks[h].items.length);
    else this.unfoldTo(this.ed.b);
  }
}
