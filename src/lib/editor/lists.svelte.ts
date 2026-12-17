// Lists, boxes to tick, and boxes (theorems, definitions, proofs, quotes): made by what's typed
// at a line's start (- , 1. , [ ] , > ), nested, left, joined, ticked. Part of the Editor (see
// editor.svelte.ts).

import type { Editor } from '../editor.svelte';
import { ANSWER_BOX, BULLETS, OWN_COUNT, chars, isFigure, isListKind, itemAt, itemLines, MAX_INDENT, uid, type Block, type BoxKind, spliceItems, appendItems } from '../model';
import { listCounts, parseMarker } from '../numbering';
import { BOX_WORDS } from './shared';
import { linesBlock } from '../markdown';

export class Lists {
  constructor(private ed: Editor) {}

  /**
   * A numbered item moved in or out: numbered as the list it's now in (back out of (i) (ii),
   * it's 2. again), found in the item before it at its depth; with none, it stays as it was.
   */
  takeListStyle(b: number) {
    const blk = this.ed.doc.blocks[b], d = blk.indent ?? 0;
    if (blk.kind !== 'ol' && blk.kind !== 'li') return;
    for (let k = b - 1; k >= 0; k--) {
      const prev = this.ed.doc.blocks[k], pd = prev.indent ?? 0;
      if (!isListKind(prev.kind) || pd < d) return;
      if (pd > d || prev.more) continue;
      // (a bullet's style too, from the bullet before it at its depth)
      if (blk.kind === 'li') {
        if (prev.kind === 'li' && prev.bullet) blk.bullet = prev.bullet;
        else delete blk.bullet;
        return;
      }
      if (prev.kind === 'ol' && prev.marker) blk.marker = prev.marker;
      else delete blk.marker;
      return;
    }
  }

  /** The items of the list the caret's item is in at its depth (those round it, as far as the list goes, none deeper). */
  private siblings(): number[] {
    const blocks = this.ed.doc.blocks, b = this.ed.b, d = blocks[b].indent ?? 0, out: number[] = [];
    const same = (k: number) => isListKind(blocks[k]?.kind) && (blocks[k].indent ?? 0) >= d;
    let a = b;
    while (a > 0 && same(a - 1)) a--;
    for (let k = a; k < blocks.length && same(k); k++) if ((blocks[k].indent ?? 0) === d && blocks[k].kind === blocks[b].kind) out.push(k);
    return out;
  }

  /** The caret's bulleted list (at its depth) marked with the next style of bullet: a dot, a circle, a square… then as its depth has it. */
  nextBullet() {
    if (this.ed.blk.kind !== 'li') return this.ed.flash('not in a bulleted list');
    const now = this.ed.blk.bullet, next = BULLETS[(now ? BULLETS.indexOf(now) : -1) + 1];
    this.ed.checkpoint();
    for (const k of this.siblings()) {
      const blk = this.ed.doc.blocks[k];
      if (next) blk.bullet = next;
      else delete blk.bullet;
      this.ed.forgetBlock(blk);
    }
    this.ed.flash(next ? `bullets: ${{ dot: '•', circle: '◦', square: '▪', dash: '–', star: '★', arrow: '➤' }[next]}` : 'bullets as their depth has them');
  }

  /**
   * The caret's numbered list numbered with its levels together, 1., 1.1., 1.1.1. (every numbered
   * item in it, at every depth), or each level on its own again.
   */
  numberLevels() {
    const blocks = this.ed.doc.blocks, b = this.ed.b;
    if (blocks[b].kind !== 'ol') return this.ed.flash('not in a numbered list');
    let a = b, z = b;
    while (a > 0 && isListKind(blocks[a - 1].kind)) a--;
    while (z + 1 < blocks.length && isListKind(blocks[z + 1].kind)) z++;
    const on = blocks[b].marker !== '1.1.';
    this.ed.checkpoint();
    for (let k = a; k <= z; k++) {
      const blk = blocks[k];
      if (blk.kind !== 'ol') continue;
      if (on) blk.marker = '1.1.';
      else if (blk.marker === '1.1.') delete blk.marker;
      this.ed.forgetBlock(blk);
    }
    this.ed.flash(on ? 'numbered 1., 1.1., 1.1.1.' : 'each level numbered on its own');
  }

  /** Line `blk` made an item like `item`: its kind, depth and style, and a box to tick (unticked) if it has one. */
  likeItem(blk: Block, item: Block) {
    blk.kind = item.kind;
    delete blk.more;
    if (item.indent) blk.indent = item.indent;
    if (item.marker) blk.marker = item.marker;
    else delete blk.marker;
    if (item.bullet) blk.bullet = item.bullet;
    else delete blk.bullet;
    if (item.kind === 'li' && item.check !== undefined) blk.check = false;
  }

  /** The list item at `b` nested a level more or less, with the lines going on in it. */
  nestItem(b: number, d: 1 | -1, style = true) {
    for (const l of itemLines(this.ed.doc.blocks, b)) {
      const blk = this.ed.doc.blocks[l], n = (blk.indent ?? 0) + d;
      if (n) blk.indent = n;
      else delete blk.indent;
      if (style) this.takeListStyle(l);
      this.ed.forgetBlock(blk);
    }
  }

  /** The list item at `b` a paragraph, and each line going on in it one too. */
  leaveList(b: number) {
    for (const l of itemLines(this.ed.doc.blocks, b)) {
      const blk = this.ed.doc.blocks[l];
      blk.kind = 'p';
      delete blk.check;
      delete blk.more;
      this.ed.forgetBlock(blk);
    }
  }

  /** The caret's line joined onto the end of the one above. */
  joinAbove() {
    this.ed.sections.unfoldTo(this.ed.b - 1);
    const prev = this.ed.doc.blocks[this.ed.b - 1];
    this.ed.o = prev.items.length;
    appendItems(prev, this.ed.blk.items);
    this.ed.spliceBlocks(this.ed.b, 1);
    this.ed.b--;
  }

  /** `- `, `1. `, `[ ] `, `> ` at a line's start: a list item, a box to tick, a quote; true if one was made. */
  markdownShortcut(): boolean {
    if (this.ed.noteEd.note || !this.ed.config.typing.listShortcuts) return false; // (a note is no heading or list)
    const blk = this.ed.blk;
    const typed = blk.items.slice(0, this.ed.o).map((i) => (i.t === 'c' ? i.ch : '\0')).join('');
    const listable = blk.kind === 'p' || isListKind(blk.kind);
    // spaces before a list's marker nest the item, as in markdown: a level for every two, as
    // deep as one under the item above at most
    const lead = /^ */.exec(typed)![0].length, text = typed.slice(lead);
    const above = this.ed.doc.blocks[this.ed.b - 1];
    const depth = lead ? Math.min(MAX_INDENT, Math.floor(lead / 2), above && isListKind(above.kind) ? (above.indent ?? 0) + 1 : 0) : (blk.indent ?? 0);
    const nest = () => {
      if (!lead) return;
      if (depth) blk.indent = depth;
      else delete blk.indent;
    };
    // (in a list item, `- ` / `1. ` switch its kind instead of being typed)
    if ((text === '- ' || text === '* ') && listable) {
      spliceItems(blk, 0, this.ed.o);
      blk.kind = 'li';
      delete blk.more;
      delete blk.check;
      delete blk.marker;
      nest();
      this.ed.o = 0;
      return true;
    }
    // `1. `, `a) `, `(i) `…: a numbered item in that style, the first of a list (1, a, i) or the
    // next after an item numbered so just above (`b) ` under `a)`); the number itself is counted
    const item = this.ed.doc.blocks[itemAt(this.ed.doc.blocks, this.ed.b - 1)];
    const prev = item?.kind === 'ol' && (item.indent ?? 0) === depth ? (item.marker ?? '1.') : undefined;
    const mk = listable && /^\S{2,5} $/.test(text) ? parseMarker(text.trim(), prev) : null;
    // (a number of its own, 5. or 3), starts a list there; letters and Roman numerals only from a, i)
    const digits = !!mk && (!mk.marker || mk.marker === '1)');
    if (mk && (mk.n === 1 || (prev && (mk.marker ?? '1.') === prev) || digits)) {
      spliceItems(blk, 0, this.ed.o);
      blk.kind = 'ol';
      delete blk.more;
      delete blk.check;
      delete blk.start;
      if (mk.marker) blk.marker = mk.marker;
      else delete blk.marker;
      nest();
      // (not the number it would have counting on: the count starts again from it)
      if (listCounts(this.ed.doc.blocks)[this.ed.b] !== mk.n) blk.start = mk.n;
      this.ed.o = 0;
      return true;
    }
    // `[ ] ` / `[x] ` (after `- `, or on a line of its own): a box to tick
    // (not with checklists off in this note: typed as it is)
    const task = /^(?:[-*] )?\[( |x|X)?\] $/.exec(text);
    if (task && this.ed.config.allow.checklists && (blk.kind === 'p' || blk.kind === 'li')) {
      spliceItems(blk, 0, this.ed.o);
      blk.kind = 'li';
      delete blk.more;
      blk.check = !!task[1]?.trim();
      nest();
      this.ed.o = 0;
      return true;
    }
    // `> `: a quote (joining one just above)
    if (typed === '> ' && (blk.kind === 'p' || isListKind(blk.kind)) && !blk.box) {
      spliceItems(blk, 0, this.ed.o);
      blk.box = above?.box?.k === 'quote' ? { ...above.box } : { k: 'quote', id: uid() };
      this.ed.o = 0;
      return true;
    }
    return false;
  }

  /**
   * `Theorem. `, `Proof. `, `Def: `… at a line's start: the line goes in that box, as `\theorem`
   * puts it there (config typing.boxShortcuts). Only on a line of text not in a box already, but
   * `Hint. ` and `Solution. ` on a line of a problem (or of its hint): its hint or solution starts
   * there, with the lines after it.
   */
  boxShortcut(): boolean {
    if (this.ed.noteEd.note || !this.ed.config.typing.boxShortcuts) return false;
    const blk = this.ed.blk, was = blk.box;
    if (blk.kind !== 'p' || blk.indent) return false;
    const typed = blk.items.slice(0, this.ed.o).map((i) => (i.t === 'c' ? i.ch : '\0')).join('');
    const k = BOX_WORDS[/^([A-Za-z]+)[.:] $/.exec(typed)?.[1].toLowerCase() ?? ''];
    if (!k || (was && !(ANSWER_BOX.has(k) && (OWN_COUNT.has(was.k) || ANSWER_BOX.has(was.k))))) return false;
    spliceItems(blk, 0, this.ed.o);
    this.ed.o = 0;
    // (a box of its own, even under another of its kind: Theorem. on the next line is the next theorem)
    blk.box = { k, id: uid() };
    const blocks = this.ed.doc.blocks;
    for (let i = this.ed.b + 1; was && blocks[i]?.box?.id === was.id; i++) (blocks[i].box = blk.box), this.ed.forgetBlock(blocks[i]);
    this.ed.learned('boxes');
    return true;
  }

  // ── boxes to tick ──

  /** Tick or untick a list item's box; on any other line, make it an item with a box to tick. */
  toggleCheck(b = this.ed.b) {
    const blk = this.ed.doc.blocks[itemAt(this.ed.doc.blocks, b)];
    if (!blk || isFigure(blk.kind) || blk.kind === 'tr' || blk.kind === 'code' || blk.kind === 'fence') return;
    this.ed.checkpoint();
    if (blk.kind === 'li' && blk.check !== undefined) blk.check = !blk.check;
    else if (blk.kind === 'p' || isListKind(blk.kind)) (blk.kind = 'li'), (blk.check = false);
    this.ed.forgetBlock(blk);
  }

  /** The paragraphs and list items lines `a`..`z` are in (a line going on in an item: that item). */
  private tickable(a: number, z: number): Block[] {
    const at = new Set<number>();
    for (let b = a; b <= z; b++) at.add(itemAt(this.ed.doc.blocks, b));
    return [...at].map((b) => this.ed.doc.blocks[b]).filter((x) => x.kind === 'p' || isListKind(x.kind));
  }

  /** Lines `a`..`z` (or the caret's): each a list item with a box to tick, or not any more. */
  /** The answer lines at block `b` made `n` of them (1 to 30), their text ([lines n]) saying so. */
  setLines(b: number, n: number) {
    const blk = this.ed.doc.blocks[b];
    if (!blk || !linesBlock(blk)) return;
    this.ed.checkpoint();
    spliceItems(blk, 0, Infinity);
    appendItems(blk, chars(`[lines ${Math.max(1, Math.min(30, n))}]`));
    this.ed.derive(b, b);
    this.ed.forgetBlock(blk);
    if (this.ed.b === b) this.ed.o = Math.min(this.ed.o, blk.items.length);
  }

  /** The numbered item the caret is in counted from 1 again; one already restarted counts on from the items above it. */
  restartNumbering() {
    const b = itemAt(this.ed.doc.blocks, this.ed.b), blk = this.ed.doc.blocks[b];
    if (blk?.kind !== 'ol') return this.ed.flash('not in a numbered list');
    this.ed.checkpoint();
    if (blk.start !== undefined) delete blk.start;
    else blk.start = 1;
    this.ed.forgetBlock(blk);
    this.ed.flash(blk.start ? 'numbered from 1 again' : 'counts on from the items above');
  }

  toggleTasks() {
    if (!this.ed.allowed('checklists')) return;
    const [a, z] = this.ed.lineRange;
    const blocks = this.tickable(a, z);
    if (!blocks.length) return this.ed.flash('no lines here to tick');
    this.ed.checkpoint();
    const off = blocks.every((x) => x.kind === 'li' && x.check !== undefined);
    for (const x of blocks) {
      if (off) delete x.check;
      else if (x.kind !== 'li' || x.check === undefined) (x.kind = 'li'), (x.check = false);
      this.ed.forgetBlock(x);
    }
  }

  /**
   * Ctrl+Enter: the lines at the caret (or selected) ticked, or unticked if they all are;
   * a line with no box to tick gets one first.
   */
  tickLines() {
    if (!this.ed.allowed('checklists')) return;
    const [a, z] = this.ed.lineRange;
    const blocks = this.tickable(a, z);
    if (!blocks.length) return;
    this.ed.checkpoint();
    const tasks = blocks.every((x) => x.kind === 'li' && x.check !== undefined);
    const all = tasks && blocks.every((x) => x.check);
    for (const x of blocks) {
      if (tasks) x.check = !all;
      else if (x.kind !== 'li' || x.check === undefined) (x.kind = 'li'), (x.check = false);
      this.ed.forgetBlock(x);
    }
  }

  // ── boxes: theorems, definitions, proofs, quotes ──

  /**
   * The lines at the caret (or selected) in a box of kind `k`: a new box, or the box they're
   * in becoming that kind; already one, they come out of it (what's after them in it stays
   * a box of its own).
   */
  setBox(k: BoxKind) {
    const [a, z] = this.ed.lineRange;
    const blocks = this.ed.doc.blocks;
    if (blocks.slice(a, z + 1).some((x) => x.kind === 'tr')) return this.ed.flash('a table can’t go in a box');
    this.ed.checkpoint();
    if (blocks.slice(a, z + 1).every((x) => x.box?.k === k)) {
      for (let i = a; i <= z; i++) delete blocks[i].box, this.ed.forgetBlock(blocks[i]);
      this.splitBoxAfter(z);
      return;
    }
    // (a line already in a box: that whole box changes kind, and takes in the rest)
    const id = blocks.slice(a, z + 1).find((x) => x.box)?.box?.id ?? uid();
    // (a pinned box stays pinned as another kind)
    const pin = blocks.some((x) => x.box?.id === id && x.box.pin) || undefined;
    for (let i = 0; i < blocks.length; i++)
      if ((i >= a && i <= z) || blocks[i].box?.id === id) (blocks[i].box = { k, id, ...(pin ? { pin } : {}) }), this.ed.forgetBlock(blocks[i]);
    this.ed.learned('boxes');
  }

  // ── a box pinned to the top of the screen ──

  /** Where the pinned box starts and ends (blocks), or null with none pinned. */
  get pinned(): [number, number] | null {
    const blocks = this.ed.doc.blocks;
    const a = blocks.findIndex((x) => x.box?.pin);
    if (a < 0) return null;
    const id = blocks[a].box!.id;
    let z = a;
    while (blocks[z + 1]?.box?.id === id) z++;
    return [a, z];
  }

  /**
   * The box at block `b` (the caret's) pinned to the top of the screen, to keep it in view while
   * writing under it; pinned already, unpinned. One box is pinned at a time. (Not in a box: the
   * pinned one unpinned, from wherever the caret is.)
   */
  togglePin(b = this.ed.b) {
    const blocks = this.ed.doc.blocks;
    const pinned = this.pinned;
    const box = blocks[b]?.box ?? (pinned ? blocks[pinned[0]].box : undefined);
    if (!box) return this.ed.flash('to pin a box, put the caret in it (a problem, a theorem…)');
    this.ed.checkpoint();
    const on = !box.pin;
    for (const x of blocks) {
      if (!x.box || (x.box.id !== box.id && !x.box.pin)) continue;
      const nb = { ...x.box };
      if (on && nb.id === box.id) nb.pin = true;
      else delete nb.pin;
      x.box = nb;
      this.ed.forgetBlock(x);
    }
    this.ed.flash(on ? 'pinned to the top of the screen' : 'unpinned');
  }

  /** The note scrolled back to the pinned box, near the top of the view (the caret left where it is). */
  goToPinned() {
    const p = this.pinned, page = this.ed.page, scroller = page?.parentElement;
    const el = p && page?.querySelector<HTMLElement>(`:scope > .block[data-bid="${this.ed.doc.blocks[p[0]].id}"]`);
    if (!el || !scroller) return;
    // (the caret, far away, not followed back into view)
    this.ed.pageLayout.stay();
    // (under the room the toolbar left at the top, if any)
    const top = scroller.getBoundingClientRect().top + (parseFloat(getComputedStyle(scroller).paddingTop) || 0);
    scroller.scrollBy({ top: el.getBoundingClientRect().top - top - 24 });
  }

  /** The blocks after `b` still in its box (now that `b` left it) become a box of their own. */
  splitBoxAfter(b: number) {
    const blocks = this.ed.doc.blocks;
    const old = blocks[b + 1]?.box;
    if (!old || blocks[b]?.box?.id === old.id) return;
    // (only if the box also goes on before `b`: else it's whole already)
    if (!blocks.slice(0, b).some((x) => x.box?.id === old.id)) return;
    const id = uid();
    for (let i = b + 1; blocks[i]?.box?.id === old.id; i++) (blocks[i].box = { k: old.k, id }), this.ed.forgetBlock(blocks[i]);
  }

}
