// Typing in text: each key in prose (characters, Enter, Backspace, the arrows), what's read
// from it as it's typed (pairs, `$` and `x^` turned into formulas, snippets, list markers)
// and taking such a substitution back. Part of the Editor (see editor.svelte.ts).

import type { Editor } from '../editor.svelte';
import { tick } from 'svelte';
import { OBJ, parseInline } from '../markdown';
import * as L from '../library';
import { findTables, isWall, rowGroup, tableGrid } from '../tables';
import * as C from '../config';
import * as M from '../math/edit';
import { MATH_OF, TEXT_OPS, mathStart } from '../math/automath';
import type { MCursor } from '../math/latex';
import { block, ch, chars, isFigure, isListKind, isRefItem, itemAt, MAX_INDENT, math, sym, type Char, type Id, type Item, type MathItem, type MRow, setItem, spliceItems, appendItems } from '../model';
import { CLOSERS, MD_PAIRS, NOTE_B, PAIRS, cmpPos, isSpace, plainText, textWithMath, type Pos } from './shared';

export class Typing {
  constructor(private ed: Editor) {}

  wordPos(dir: 1 | -1): Pos {
    let { b, o } = this.ed;
    const items = this.ed.noteEd.blockAt(b).items;
    // (a table cell's wall is no part of a word)
    const word = (it: Item | undefined) => !!it && it.t === 'c' && !isSpace(it) && !isWall(it);
    if (dir === 1) {
      if (o >= items.length) return b !== NOTE_B && b < this.ed.doc.blocks.length - 1 ? { b: b + 1, o: 0 } : { b, o };
      if (items[o].t === 'm' || isWall(items[o])) o++;
      else while (o < items.length && word(items[o])) o++;
      while (o < items.length && isSpace(items[o])) o++;
    } else {
      if (o === 0) return b > 0 ? { b: b - 1, o: this.ed.doc.blocks[b - 1].items.length } : { b, o };
      while (o > 0 && isSpace(items[o - 1])) o--;
      if (o > 0 && (items[o - 1].t === 'm' || isWall(items[o - 1]))) o--;
      else while (o > 0 && word(items[o - 1])) o--;
    }
    return { b, o };
  }

  /**
   * Home / End: the start or end of the line the caret is on, as the paragraph wraps on the
   * page; pressed again there, the start or end of the whole paragraph.
   */
  private lineEdge(dir: 1 | -1): number {
    const items = this.ed.blk.items, n = items.length, o = Math.min(this.ed.o, n);
    const whole = dir === 1 ? n : 0;
    if (!n) return 0;
    // (the line: the character after the caret's, or at the paragraph's end the one before)
    const here = this.ed.stopRect(this.ed.b, o < n ? o : o - 1);
    if (!here) return whole;
    const mid = (r: DOMRect) => r.top + r.height / 2;
    // (one on the same line: either's middle within the other's height, so a tall formula counts;
    // a hidden one, as markdown's ** away from the caret, goes with the line it's in)
    const on = (k: number) => {
      const r = this.ed.stopRect(this.ed.b, k);
      return !r || (mid(r) > here.top && mid(r) < here.bottom) || (mid(here) > r.top && mid(here) < r.bottom);
    };
    let k = o;
    if (dir === -1) {
      while (k > 0 && on(k - 1)) k--;
    } else {
      while (k < n && on(k)) k++;
      // (wrapped after a space: the caret before it, as after it would be the next line's start)
      if (k < n && k > o && isSpace(items[k - 1])) k--;
    }
    return k === o ? whole : k;
  }

  /** Position one visual line up/down, keeping a goal column. */
  private verticalPos(dir: 1 | -1): Pos {
    const nb = this.ed.doc.blocks.length;
    const edge = dir === 1 ? { b: nb - 1, o: this.ed.doc.blocks[nb - 1].items.length } : { b: 0, o: 0 };
    const cur = this.ed.stopRect(this.ed.b, Math.min(this.ed.o, this.ed.blk.items.length));
    if (!cur) return edge;
    if (this.ed.goalX === null) this.ed.goalX = this.ed.formatting.leadX(this.ed.b, this.ed.o, cur);
    const gx = this.ed.goalX;
    let line: { top: number; bottom: number } | null = null;
    let best: { b: number; o: number; d: number } | null = null;
    outer: for (let b = this.ed.b; b >= 0 && b < nb; b += dir) {
      const n = this.ed.doc.blocks[b].items.length + 1;
      const order = dir === 1 ? [...Array(n).keys()] : [...Array(n).keys()].reverse();
      for (const o of order) {
        if (b === this.ed.b && (dir === 1 ? o <= this.ed.o : o >= this.ed.o)) continue;
        const r = this.ed.stopRect(b, o);
        if (!r) continue;
        const mid = r.top + r.height / 2;
        if (!line) {
          if (dir === 1 ? mid > cur.bottom - 2 : mid < cur.top + 2) line = { top: r.top, bottom: r.bottom };
          else continue;
        }
        if (mid < line.top - 1 || mid > line.bottom + 1) {
          if (dir === 1 ? r.top > line.bottom : r.bottom < line.top) break outer;
          continue;
        }
        const d = Math.abs(this.ed.formatting.leadX(b, o, r) - gx);
        if (!best || d < best.d) best = { b, o, d };
      }
    }
    if (!best) return edge;
    // from a table's cell to the row above or below (past a merged cell's rows): the cell
    // there under the caret (the nearest place in that row could be the next cell's start, its
    // text shorter than the padding between)
    const from = this.ed.tables.tableRow(this.ed.b), to = this.ed.tables.tableRow(best.b);
    if (from && to && from.table === to.table && (best.b !== this.ed.b || this.ed.tables.cellAt(best.b, best.o) !== this.ed.tables.cellAt(this.ed.b, this.ed.o))) {
      const there = this.ed.tables.cellBeyond(this.ed.b, this.ed.o, dir, gx);
      if (there && !Array.isArray(there)) return there;
      if (!there) return { b: best.b, o: best.o };
      const [tb, tc] = there;
      const [s, e] = this.ed.tables.cellSpans(tb)![tc];
      if (e === s) return { b: tb, o: s };
      // each place in the cell, by its own characters (the place at its end: after its last
      // character, not the wall there); a cell over several lines: its line nearest where
      // the caret came from
      const stops: { o: number; r: { left: number; top: number; bottom: number } }[] = [];
      for (let o = s; o <= e; o++) {
        const r = this.ed.stopRect(tb, o < e ? o : e - 1);
        if (r) stops.push({ o, r: { left: o < e ? r.left : r.right, top: r.top, bottom: r.bottom } });
      }
      const edgeY = dir === 1 ? Math.min(...stops.map((x) => x.r.top)) : Math.max(...stops.map((x) => x.r.bottom));
      const onLine = stops.filter((x) => (dir === 1 ? x.r.top < edgeY + 2 : x.r.bottom > edgeY - 2));
      let pick: { o: number; d: number } | null = null;
      for (const { o, r } of onLine) {
        const d = Math.abs(r.left - gx);
        if (!pick || d < pick.d) pick = { o, d };
      }
      if (pick) return { b: tb, o: pick.o };
    }
    return { b: best.b, o: best.o };
  }

  textKey(k: string): boolean {
    const blk = this.ed.blk;
    // (in a paragraph running right to left, ← goes on through the text and → back)
    if (/^(C-)?(S-)?(Left|Right)$/.test(k) && this.ed.formatting.dirOf(this.ed.b) === 'rtl') k = k.endsWith('Left') ? k.slice(0, -4) + 'Right' : k.slice(0, -5) + 'Left';
    const shift = k.startsWith('S-') || k.startsWith('C-S-');
    const bare = k.replace(/^(C-)?S-/, '$1');
    if (bare !== 'Up' && bare !== 'Down' && bare !== 'PageUp' && bare !== 'PageDown') this.ed.goalX = null;

    switch (bare) {
      case 'Left': {
        const sel = this.ed.selection;
        if (sel && !shift) return this.ed.moveTo(sel.s, false), true;
        if (!shift && this.ed.o > 0 && blk.items[this.ed.o - 1].t === 'm' && !isRefItem(blk.items[this.ed.o - 1])) {
          this.ed.o--;
          this.ed.enterMath(true);
          return true;
        }
        const p = this.ed.o > 0 ? { b: this.ed.b, o: this.ed.o - 1 } : this.ed.b > 0 ? { b: this.ed.b - 1, o: this.ed.doc.blocks[this.ed.b - 1].items.length } : null;
        if (p) this.ed.moveTo(p, shift);
        return true;
      }
      case 'Right': {
        const sel = this.ed.selection;
        if (sel && !shift) return this.ed.moveTo(sel.e, false), true;
        if (!shift && blk.items[this.ed.o]?.t === 'm' && !isRefItem(blk.items[this.ed.o])) {
          this.ed.enterMath(false);
          return true;
        }
        const p = this.ed.o < blk.items.length ? { b: this.ed.b, o: this.ed.o + 1 } : this.ed.b !== NOTE_B && this.ed.b < this.ed.doc.blocks.length - 1 ? { b: this.ed.b + 1, o: 0 } : null;
        if (p) this.ed.moveTo(p, shift);
        return true;
      }
      case 'C-Left': this.ed.moveTo(this.wordPos(-1), shift); return true;
      case 'C-Right': this.ed.moveTo(this.wordPos(1), shift); return true;
      case 'Up': this.ed.moveTo(this.verticalPos(-1), shift); return true;
      case 'Down': this.ed.moveTo(this.verticalPos(1), shift); return true;
      case 'PageUp': case 'PageDown': {
        const start = { b: this.ed.b, o: this.ed.o };
        for (let i = 0; i < 12; i++) {
          const p = this.verticalPos(bare === 'PageUp' ? -1 : 1);
          this.ed.b = p.b;
          this.ed.o = p.o;
        }
        const end = { b: this.ed.b, o: this.ed.o };
        this.ed.b = start.b;
        this.ed.o = start.o;
        this.ed.moveTo(end, shift);
        return true;
      }
      case 'Home': this.ed.moveTo({ b: this.ed.b, o: this.lineEdge(-1) }, shift); return true;
      case 'End': this.ed.moveTo({ b: this.ed.b, o: this.lineEdge(1) }, shift); return true;
      case 'C-Home': this.ed.moveTo({ b: 0, o: 0 }, shift); return true;
      case 'C-End': {
        const l = this.ed.doc.blocks.length - 1;
        this.ed.moveTo({ b: l, o: this.ed.doc.blocks[l].items.length }, shift);
        return true;
      }
    }

    switch (k) {
      case 'Escape': this.ed.anchor = null; return true;
      case 'A-Up': case 'A-Down': this.moveBlocks(k === 'A-Up' ? -1 : 1); return true;
      case 'A-Left': case 'A-Right': {
        if (blk.kind === 'img') this.ed.clipboard.setImageWidth(this.ed.b, (blk.w ?? 400) * (k === 'A-Right' ? 1.1 : 1 / 1.1), true);
        // (a blank right beside the caret: longer or shorter)
        const at = [this.ed.o - 1, this.ed.o].find((o) => {
          const it = blk.items[o];
          return it?.t === 'm' && it.root.length === 1 && it.root[0].k === 'cmd' && it.root[0].name === 'blank';
        });
        const near = at === undefined ? undefined : (blk.items[at] as MathItem);
        if (near && at !== undefined && near.root[0].k === 'cmd') {
          this.ed.checkpoint('style');
          const node = { ...near.root[0] };
          M.resizeBlank(node, k === 'A-Right' ? 2 : -2);
          // (a new item, so it's drawn again)
          setItem(blk, at, { ...near, root: [node] });
          this.ed.forgetBlock(blk);
        }
        return true;
      }
      case 'C-a': this.ed.selectAll(); return true;
      case 'C-z': this.ed.undo(); return true;
      case 'C-y': case 'C-S-z': this.ed.redo(); return true;
      case 'C-k': this.ed.commands.openPalette('text'); return true;
      case 'C-m': this.ed.replaceSelection(); this.ed.insertMath(false); return true;
      case 'C-b': this.ed.formatting.toggleStyle('b'); return true;
      case 'C-i': this.ed.formatting.toggleStyle('i'); return true;
      case 'C-e': if (!this.ed.noteEd.note) this.ed.formatting.toggleStyle('c'); return true;
      case 'C-S-x': this.ed.formatting.toggleStyle('s'); return true;
      case 'C-u': this.ed.formatting.toggleStyle('u'); return true;
      case 'C-Enter': this.ed.lists.tickLines(); return true;
      case 'C-.': this.ed.sections.toggleFold(); return true;
      case 'A-p': this.ed.lists.togglePin(); return true;
      case 'A-Enter': this.ed.links.openAtCaret(); return true;
      case 'C-S-h': this.ed.formatting.toggleStyle('h'); return true;
      case 'Enter': case 'S-Enter': {
        this.ed.checkpoint();
        this.ed.deleteSelection();
        const b = this.ed.blk;
        if (b.kind === 'code' || b.kind === 'fence') return this.codeEnter(), true;
        if (this.ed.tables.tableEnter() || this.ed.tables.typedTable()) return true;
        const list = isListKind(b.kind);
        // Shift+Enter stays where it is: in a list, a line going on in the same item; in a box,
        // the next line, after an empty one too
        const stay = k === 'S-Enter';
        const head = this.ed.doc.blocks[itemAt(this.ed.doc.blocks, this.ed.b)];
        // Enter on an empty line of an item: the next item
        if (list && !stay && head !== b && !b.items.length) {
          this.ed.lists.likeItem(b, head);
          return true;
        }
        // Enter on an empty item: out a level, then out of the list
        if (list && !stay && !b.items.length) {
          if (b.indent) this.ed.lists.nestItem(this.ed.b, -1, false);
          else this.ed.lists.leaveList(this.ed.b);
          return true;
        }
        // an empty line in a box: out of the box (what's after it in the box, a box of its own)
        if (b.box && !stay && !b.items.length) {
          delete b.box;
          this.ed.lists.splitBoxAfter(this.ed.b);
          return true;
        }
        // at the end of a folded heading: it unfolds, the new line the first of its section
        if (b.fold && this.ed.o === b.items.length) delete b.fold;
        const at = this.ed.b + 1;
        const rest = spliceItems(b, this.ed.o, Infinity);
        const nb = block(rest);
        if (list) this.ed.lists.likeItem(nb, head);
        if (list && stay) (nb.more = true), delete nb.check;
        // (a box to tick goes on, unticked; ticked, it goes with its text)
        else if (list && head === b && b.check !== undefined) {
          const moved = !b.items.length && rest.length > 0;
          nb.check = moved ? b.check : false;
          if (moved) b.check = false;
        }
        if (b.box) nb.box = { ...b.box };
        this.ed.spliceBlocks(at, 0, nb);
        this.ed.b = at;
        this.ed.o = 0;
        return true;
      }
      case 'Backspace': case 'C-Backspace': {
        if (this.ed.selection) {
          this.ed.checkpoint();
          this.ed.deleteSelection();
          return true;
        }
        if (k === 'Backspace' && this.ed.config.typing.takeBack && this.takeBackNow()) return true;
        if (this.ed.o === 0 && this.imageEdge(-1)) return true;
        if (k === 'C-Backspace' && this.ed.o > 0) {
          const p = this.wordPos(-1);
          this.ed.checkpoint();
          spliceItems(blk, p.o, this.ed.o - p.o);
          this.ed.o = p.o;
          return true;
        }
        if (this.ed.o > 0) {
          const prev = blk.items[this.ed.o - 1];
          if (prev.t === 'm' && !isRefItem(prev)) {
            this.ed.o--;
            this.ed.enterMath(true);
            return true;
          }
          this.ed.checkpoint('type');
          // between an empty pair, both go
          const both = k === 'Backspace' && this.pairAround();
          spliceItems(blk, this.ed.o - 1, both ? 2 : 1);
          this.ed.o--;
        } else if (itemAt(this.ed.doc.blocks, this.ed.b) !== this.ed.b) {
          // a line going on in a list item: back onto the line above
          this.ed.checkpoint();
          this.ed.lists.joinAbove();
        } else if (blk.kind === 'li' && blk.check !== undefined) {
          // at the start of an item with a box to tick: the box goes first
          this.ed.checkpoint();
          delete blk.check;
        } else if (isListKind(blk.kind) && blk.indent) {
          // at the start of a nested item: out a level first
          this.ed.checkpoint();
          this.ed.lists.nestItem(this.ed.b, -1);
        } else if (isListKind(blk.kind)) {
          // (headings and code are their text: their line joins the one before, as any)
          this.ed.checkpoint();
          this.ed.lists.leaveList(this.ed.b);
        } else if (blk.box && this.ed.boxStarts(this.ed.b)) {
          // a box's first line: out of the box
          this.ed.checkpoint();
          delete blk.box;
        } else if (this.ed.b > 0) {
          this.ed.checkpoint();
          this.ed.lists.joinAbove();
        }
        return true;
      }
      case 'Delete': case 'C-Delete':
        if (this.ed.selection) {
          this.ed.checkpoint();
          this.ed.deleteSelection();
          return true;
        }
        if (this.ed.o < blk.items.length) {
          this.ed.checkpoint('type');
          const end = k === 'C-Delete' ? this.wordPos(1).o : this.ed.o + 1;
          spliceItems(blk, this.ed.o, Math.max(1, end - this.ed.o));
        } else if (this.imageEdge(1)) {
          // (an image's line isn't joined to the next)
        } else if (this.ed.b < this.ed.doc.blocks.length - 1) {
          this.ed.checkpoint();
          if (blk.fold) delete blk.fold;
          appendItems(blk, this.ed.doc.blocks[this.ed.b + 1].items);
          this.ed.spliceBlocks(this.ed.b + 1, 1);
        }
        return true;
      // nest / un-nest a list item (anywhere in it); in code, indent
      case 'Tab': case 'S-Tab':
        if (this.ed.tables.tableTab(k === 'Tab' ? 1 : -1)) return true;
        if (blk.kind === 'code') this.codeIndent(k === 'Tab' ? 1 : -1);
        // (a paragraph, or the paragraphs selected: indented as a whole)
        else if (blk.kind === 'p') this.ed.formatting.indent(k === 'Tab' ? 1 : -1);
        else if (isListKind(blk.kind)) {
          const d = Math.max(0, Math.min(MAX_INDENT, (blk.indent ?? 0) + (k === 'Tab' ? 1 : -1)));
          if (d !== (blk.indent ?? 0)) {
            this.ed.checkpoint();
            this.ed.lists.nestItem(itemAt(this.ed.doc.blocks, this.ed.b), k === 'Tab' ? 1 : -1);
          }
        }
        return true;
      // (in code, `$` and `\` are themselves)
      case '$':
        if (this.literal) break;
        this.ed.replaceSelection();
        {
          const back = this.lineNow('$');
          this.ed.insertMath(false);
          this.substituted(back);
        }
        return true;
      case '\\':
        if (this.literal) break;
        this.ed.commands.openPalette('text');
        return true;
    }
    // [@: the sources to cite, listed (when there are any)
    if (k === '@' && this.charAt(this.ed.o - 1) === '[' && !this.ed.selection && !this.literal && this.ed.config.suggestSources && this.ed.b !== NOTE_B && this.ed.cites.listed().length) {
      this.ed.checkpoint('type');
      spliceItems(this.ed.blk, this.ed.o, 0, [ch(k)]);
      this.ed.o++;
      this.ed.commands.openPalette('cite');
      return true;
    }
    // [[: the notes to link to, listed
    if (k === '[' && this.charAt(this.ed.o - 1) === '[' && !this.ed.selection && !this.literal && this.ed.config.suggestNotes && this.ed.config.allow.links && this.ed.b !== NOTE_B) {
      if (!this.pairKey(k)) {
        this.ed.checkpoint('type');
        spliceItems(this.ed.blk, this.ed.o, 0, [ch(k)]);
        this.ed.o++;
      }
      this.ed.commands.openNotes(false);
      return true;
    }
    if (this.islandLeft && k.length === 1 && TEXT_OPS.test(k) && !this.ed.selection && !this.literal && this.rejoinIsland(k)) return true;
    if (k.length === 1 && this.pairKey(k)) return true;
    if ((k === '^' || k === '_') && !this.ed.selection && this.ed.config.typing.autoMath && !this.literal && this.autoMath(k)) return true;
    if (k.length === 1) {
      const literal = this.literal;
      this.ed.checkpoint('type');
      this.ed.deleteSelection();
      // (typed on from coloured text: in its colour, as a word processor does)
      const c = ch(k), prev = this.ed.blk.items[this.ed.o - 1];
      if (prev?.t === 'c' && prev.k && !literal) c.k = prev.k;
      // (and its typeface and size, typed on in them)
      if (prev?.t === 'c' && prev.ff && !literal) c.ff = prev.ff;
      if (prev?.t === 'c' && prev.fz && !literal) c.fz = prev.fz;
      // (and inside a highlight, in its colour)
      if (prev?.t === 'c' && prev.hk && !literal) c.hk = prev.hk;
      spliceItems(this.ed.blk, this.ed.o, 0, [c]);
      this.ed.o++;
      if (this.ed.b !== NOTE_B) this.growAnchors(this.ed.blk.items, this.ed.o - 1);
      // a word typed is an undo step (not the whole run of typing since the last pause)
      if (k === ' ') this.ed.lastKind = '';
      if (literal) return true; // code is typed as it is
      // (![caption](address) closed: an image)
      if (k === ')' && this.ed.images.markdownAt(this.ed.b, this.ed.o)) return true;
      const back = this.lineNow();
      let made = k === ' ' && (this.ed.lists.markdownShortcut() || this.ed.lists.boxShortcut());
      made = this.textSnippet() || made;
      if (made) this.substituted(back);
      return true;
    }
    return false;
  }

  /**
   * Backspace at a line's start (d = -1) / Delete at its end (1), where an image is
   * involved: an image with no caption goes (Backspace in its caption); an empty line
   * next to an image goes; otherwise the caret steps over rather than joining the lines.
   * True when it was handled.
   */
  private imageEdge(d: -1 | 1): boolean {
    const blocks = this.ed.doc.blocks;
    const blk = this.ed.blk, other = blocks[this.ed.b + d];
    if (this.ed.b === NOTE_B) return false;
    if (isFigure(blk.kind)) {
      if (d < 0 && !blk.items.length) {
        this.ed.checkpoint();
        blocks.splice(this.ed.b, 1);
        if (!blocks.length) blocks.push(block());
        if (this.ed.b > 0) this.ed.b--, (this.ed.o = blocks[this.ed.b].items.length);
        else this.ed.o = 0;
        return true;
      }
      if (d > 0 || this.ed.b === 0) return true;
      this.ed.b--;
      this.ed.o = blocks[this.ed.b].items.length;
      return true;
    }
    if (!other || !isFigure(other.kind) || blk.kind !== 'p') return false;
    if (!blk.items.length) {
      this.ed.checkpoint();
      blocks.splice(this.ed.b, 1);
      if (d < 0) this.ed.b--, (this.ed.o = blocks[this.ed.b].items.length);
      else this.ed.o = 0;
      return true;
    }
    this.ed.b += d;
    this.ed.o = d < 0 ? blocks[this.ed.b].items.length : 0;
    return true;
  }

  /** The character at o in the caret's paragraph ('' past either end, OBJ for math). */
  charAt(o: number): string {
    const it = this.ed.blk.items[o];
    return !it ? '' : it.t === 'c' ? it.ch : OBJ;
  }

  /** The caret is between an empty pair it would have typed: `(|)`, `"|"`, `` `|` ``. */
  private pairAround(): boolean {
    const t = this.ed.config.typing, a = this.charAt(this.ed.o - 1), z = this.charAt(this.ed.o);
    return (t.pairBrackets && !!a && PAIRS[a] === z) || (t.pairMarkdown && a === '`' && z === '`');
  }

  /**
   * Brackets, quotes and markdown typed in pairs (config typing.pairBrackets /
   * pairMarkdown), as in Obsidian: an opening one types its closing one too when nothing
   * follows the caret but space or punctuation; a closing one steps over the same one
   * after the caret; typed over a selection within one paragraph, the pair goes around
   * it (still selected). True when handled.
   */
  private pairKey(k: string): boolean {
    const t = this.ed.config.typing;
    const close = t.pairBrackets ? PAIRS[k] : undefined;
    const md = t.pairMarkdown && MD_PAIRS.includes(k);
    if (!close && !md && !(t.pairBrackets && CLOSERS.includes(k))) return false;
    const sel = this.ed.selection;
    if (sel) {
      if ((!close && !md) || sel.s.b !== sel.e.b) return false;
      const blk = this.ed.noteEd.blockAt(sel.s.b), back = this.ed.anchor && cmpPos(this.ed.anchor, { b: this.ed.b, o: this.ed.o }) > 0;
      this.ed.checkpoint();
      spliceItems(blk, sel.e.o, 0, [ch(close ?? k)]);
      spliceItems(blk, sel.s.o, 0, [ch(k)]);
      this.ed.anchor = { b: sel.s.b, o: back ? sel.e.o + 1 : sel.s.o + 1 };
      this.ed.o = back ? sel.s.o + 1 : sel.e.o + 1;
      return true;
    }
    const prev = this.charAt(this.ed.o - 1), next = this.charAt(this.ed.o);
    const steps = (t.pairBrackets && CLOSERS.includes(k)) || (t.pairMarkdown && k === '`');
    if (steps && next === k) {
      this.ed.moveTo({ b: this.ed.b, o: this.ed.o + 1 }, false);
      // (stepping over the ) that closes ![caption](address): an image)
      if (k === ')') this.ed.images.markdownAt(this.ed.b, this.ed.o);
      return true;
    }
    // pairs only before space, the line's end, a closing bracket or punctuation; a quote
    // or backtick not straight after a word (or another of itself: ``` is typed as it is)
    const free = next === '' || /[\s)\]}.,;:!?]/.test(next);
    const quote = k === '"' || k === '`';
    const pair = close ?? (k === '`' ? '`' : undefined);
    if (!pair || !free || (quote && (prev === k || /[\p{L}\p{N}]/u.test(prev)))) return false;
    this.ed.checkpoint('type');
    spliceItems(this.ed.blk, this.ed.o, 0, [ch(k), ch(pair)]);
    this.ed.o++;
    if (this.ed.b !== NOTE_B) this.growAnchors(this.ed.blk.items, this.ed.o - 1);
    return true;
  }

  /** Typing in code (a code block, or between `backticks`): keys are the characters themselves. */
  get literal(): boolean {
    const blk = this.ed.blk;
    if (blk.kind === 'code' || blk.kind === 'fence') return true;
    const o = this.ed.o;
    return parseInline(plainText(blk.items)).spans.some((s) => blk.items[s.start]?.t === 'c' && (blk.items[s.start] as Char).ch === '`' && s.start + s.open <= o && o <= s.end - s.close);
  }

  /**
   * Enter in a code block: a new line, indented as this one. After an opening fence
   * nothing closes yet, the closing one comes too (the caret between).
   */
  private codeEnter() {
    const b = this.ed.blk, at = this.ed.b;
    let lead = 0;
    if (b.kind === 'code') while (lead < this.ed.o && b.items[lead].t === 'c' && (b.items[lead] as Char).ch === ' ') lead++;
    const rest = spliceItems(b, this.ed.o, Infinity);
    const blocks = this.ed.doc.blocks;
    blocks.splice(at + 1, 0, block([...chars(' '.repeat(lead)), ...rest]));
    if (b.kind === 'fence' && b.lang !== undefined) {
      let j = at + 2;
      while (blocks[j]?.kind === 'code') j++;
      const closed = blocks[j]?.kind === 'fence' && blocks[j].lang === undefined;
      if (!closed && this.ed.config.typing.pairMarkdown) blocks.splice(at + 2, 0, block(chars('```')));
    }
    this.ed.b++;
    this.ed.o = lead;
  }

  /** Tab / Shift+Tab in a code block: two spaces in at the caret, or every selected line in / out. */
  private codeIndent(d: 1 | -1) {
    const sel = this.ed.selection;
    if (d > 0 && !sel) {
      this.ed.checkpoint('type');
      spliceItems(this.ed.blk, this.ed.o, 0, chars('  '));
      this.ed.o += 2;
      return;
    }
    this.ed.checkpoint();
    const [first, last] = this.ed.lineRange;
    for (let b = first; b <= last; b++) {
      const blk = this.ed.doc.blocks[b];
      if (blk.kind !== 'code') continue;
      let n = 0;
      if (d > 0) spliceItems(blk, 0, 0, chars('  ')), (n = 2);
      else {
        while (n < 2 && blk.items[0]?.t === 'c' && (blk.items[0] as Char).ch === ' ') spliceItems(blk, 0, 1), n++;
        n = -n;
      }
      if (this.ed.b === b) this.ed.o = Math.max(0, this.ed.o + n);
      if (this.ed.anchor?.b === b) this.ed.anchor = { b, o: Math.max(0, this.ed.anchor.o + n) };
    }
  }

  /** A formula made by auto-math: space (, ; :) at its end goes straight back to text. */
  island: Id | null = null;

  /** The formula auto-math made that a space just left, and at which key: an operator next goes back into it. */
  private islandLeft: { id: Id; key: number } | null = null;

  /** Leaving the auto-math formula by a space: an operator typed next carries it on (x^2 + 1). */
  leftIsland(id: Id) {
    this.islandLeft = { id, key: this.keys };
  }

  /**
   * Auto-math: `^` / `_` typed right after a word in text (`x^2`, `a_n`, having forgotten
   * the `$`) turns the word into a formula and carries on in it, with the math before it
   * (`f(x) = x^2`, not `f(x) = ` left in the text font); after a bracket, the bracket's
   * group (`(x+1)^2`). One undo step.
   */
  private autoMath(k: '^' | '_'): boolean {
    const items = this.ed.blk.items;
    // (anything not a character, or not one UTF-16 unit, as a stand-in that's never math)
    const text = items.map((i) => (i.t === 'c' && i.ch.length === 1 ? i.ch : '￼')).join('');
    let s = this.ed.o;
    while (s > 0 && /[A-Za-z0-9]/.test(text[s - 1])) s--;
    if (s === this.ed.o) {
      if (text[s - 1] !== ')') return false;
      s = mathStart(text, s, M.isSubstitution, true);
      if (s === this.ed.o) return false;
    } else {
      // a word of its own (not the tail of something like `e.g` or a URL)...
      const before = items[s - 1];
      if (before && !(before.t === 'c' && /[\s([{"'“‘]/.test(before.ch))) return false;
      // ...that looks like math: x, ab, 10, x1, pi, theta (not snake_case or a file_name)
      const w = text.slice(s, this.ed.o);
      if (!(w.length <= 2 || /^\d+$/.test(w) || /^[A-Za-z]\d+$/.test(w) || /^[A-Za-z]+$/.test(w) && M.isSubstitution(w))) return false;
      s = mathStart(text, s, M.isSubstitution);
    }
    this.ed.checkpoint();
    const back = this.lineNow(k);
    const m = math([], false);
    const cur: MCursor = { path: [], off: 0 };
    for (const c of text.slice(s, this.ed.o)) this.typeAsMath(m.root, cur, c);
    M.typeChar(m.root, cur, k);
    spliceItems(this.ed.blk, s, this.ed.o - s, [m]);
    this.ed.o = s;
    this.ed.anchor = null;
    this.ed.mc = cur;
    this.ed.setMode('math');
    this.island = m.id;
    this.substituted(back);
    return true;
  }

  /** A character of text typed into a formula: a space as one, → ≤ ≠ as their symbols. */
  private typeAsMath(root: MRow, cur: MCursor, c: string) {
    if (c === ' ') M.space(root, cur);
    else if (MATH_OF[c]) M.insertNode(root, cur, sym(MATH_OF[c]));
    else M.typeChar(root, cur, c);
  }

  /**
   * An operator typed after the formula auto-math made and the space that left it: back into
   * the formula, so `x^2 + 1` is all math. Backspace right after leaves it in the text.
   */
  private rejoinIsland(k: string): boolean {
    const left = this.islandLeft;
    this.islandLeft = null;
    const items = this.ed.blk.items, f = items[this.ed.o - 2], sp = items[this.ed.o - 1];
    if (!left || this.keys - left.key > 1 || f?.t !== 'm' || f.id !== left.id || sp?.t !== 'c' || sp.ch !== ' ') return false;
    this.ed.checkpoint();
    const back = this.lineNow(k);
    // (a copy carries on, the same formula to what's drawn on it: Backspace puts back the one before)
    const g = structuredClone($state.snapshot(f)) as MathItem;
    const cur: MCursor = { path: [], off: g.root.length };
    this.typeAsMath(g.root, cur, k);
    spliceItems(this.ed.blk, this.ed.o - 2, 2, [g]);
    this.ed.o -= 2;
    this.ed.anchor = null;
    this.ed.mc = cur;
    this.ed.setMode('math');
    this.island = g.id;
    this.substituted(back);
    return true;
  }

  /**
   * A letter typed onto a word a drawing is on (before it, after it, or inside it, with no
   * space between) joins it: the shape or arrow end covers the longer word, not the old
   * edges. A space starts a new word, which drawings leave alone.
   */
  private growAnchors(items: Item[], o: number) {
    const c = items[o];
    if (c.t !== 'c' || isSpace(c)) return;
    const word = (it?: Item) => it?.t === 'c' && !isSpace(it);
    const prev = word(items[o - 1]) ? items[o - 1].id : null, next = word(items[o + 1]) ? items[o + 1].id : null;
    if (!prev && !next) return;
    const grow = (ids: Id[]): Id[] | null => {
      const pi = prev ? ids.indexOf(prev) : -1;
      if (pi >= 0) return [...ids.slice(0, pi + 1), c.id, ...ids.slice(pi + 1)];
      const ni = next ? ids.indexOf(next) : -1;
      return ni >= 0 ? [...ids.slice(0, ni), c.id, ...ids.slice(ni)] : null;
    };
    for (const m of this.ed.doc.marks) {
      const r = grow(m.at);
      if (r) m.at = r;
    }
    for (const a of this.ed.doc.arrows) {
      const f = grow(a.from), t = grow(a.to);
      if (f) a.from = f;
      if (t) a.to = t;
    }
  }

  /**
   * Alt+↑ / Alt+↓: move the paragraph (or the ones the selection touches) up / down past
   * its neighbour, the caret and selection with it; drawings on it come along (they're
   * on its words, not on places).
   */
  private moveBlocks(d: -1 | 1) {
    const s = this.ed.selection;
    let first = s ? s.s.b : this.ed.b, last = s ? s.e.b : this.ed.b;
    const blocks = this.ed.doc.blocks;
    const rows = findTables(blocks);
    // a table's extent [head, last row]
    const extent = (t: number) => {
      let e = t;
      while (rows.get(e + 1)?.table === t) e++;
      return [t, e] as const;
    };
    const inRange = [...Array(last - first + 1)].map((_, i) => rows.get(first + i)).filter((r) => !!r);
    // (rows a merge down joins move together, past the rows joined next to them)
    let past = 0;
    if (inRange.length) {
      const t = inRange[0]!.table;
      const body = inRange.length === last - first + 1 && inRange.every((r) => r!.role === 'body' && r!.table === t);
      const g = body ? tableGrid(blocks, t) : null;
      const [g0, g1] = g ? rowGroup(g, g.rows.indexOf(first), g.rows.indexOf(last)) : [0, 0];
      // body rows: within the body (rows joined to the header: the whole table)
      if (g && g0 > 0) {
        first = g.rows[g0];
        last = g.rows[g1];
        const to = d < 0 ? g0 - 1 : g1 + 1;
        if (to < 0 || to >= g.rows.length) return;
        const [n0, n1] = rowGroup(g, to);
        if (n0 === 0) return;
        past = n1 - n0 + 1;
      } else {
        // the header or separator: the whole table (and what else is selected) moves
        for (const r of inRange) {
          const [a, z] = extent(r!.table);
          first = Math.min(first, a);
          last = Math.max(last, z);
        }
      }
    }
    // a list item moves with the lines going on in it
    const itemRun = (b: number) => {
      let a = b, z = b;
      while (itemAt(blocks, a) !== a) a--;
      while (itemAt(blocks, z + 1) !== z + 1) z++;
      return [a, z] as const;
    };
    first = Math.min(first, itemRun(first)[0]);
    last = Math.max(last, itemRun(last)[1]);
    if (d < 0 ? first === 0 : last === blocks.length - 1) return;
    // past the next line (a list item: all its lines), or past a whole table
    const [from, to] = itemRun(d < 0 ? first - 1 : last + 1);
    let span = to - from + 1;
    const next = rows.get(d < 0 ? first - 1 : last + 1);
    if (past) span = past;
    else if (next && !(inRange.length && inRange.every((r) => r!.role === 'body'))) {
      const [a, z] = extent(next.table);
      span = z - a + 1;
    }
    this.ed.checkpoint();
    const moved = blocks.splice(first, last - first + 1);
    blocks.splice(first + d * span, 0, ...moved);
    this.ed.b += d * span;
    if (this.ed.anchor) this.ed.anchor = { b: this.ed.anchor.b + d * span, o: this.ed.anchor.o };
  }

  // ── taking back a substitution ──

  /**
   * A substitution just made (`xx` → ×, `a/` → a fraction, `->` → →, `- ` → a list item, `x^`
   * in a sentence → a formula…): Backspace or Ctrl+Z puts back just what was typed, until
   * something else is typed or the caret moves. `put` does that; `at` is where the caret was
   * left, `edits` how many edits there had been.
   */
  private takeBack: { put: () => void; at: string; edits: number; key: number } | null = null;

  /** Keys pressed so far: a take-back is for the key right after the substitution. */
  keys = 0;

  private caretKey(): string {
    return this.ed.mode === 'math' ? `m${this.ed.b}:${this.ed.o}:${JSON.stringify($state.snapshot(this.ed.mc.path))}:${this.ed.mc.off}` : `${this.ed.mode}${this.ed.b}:${this.ed.o}`;
  }

  /** A substitution was just made; `put` puts back what was typed. */
  substituted(put: () => void) {
    this.takeBack = { put, at: this.caretKey(), edits: this.ed.edits, key: this.keys };
  }

  /**
   * The substitution just made, taken back; false if there is none. (Backspace makes it an
   * undo step, so Ctrl+Z brings the substitution back; Ctrl+Z itself is that step.)
   */
  takeBackNow(step = true): boolean {
    const t = this.takeBack;
    this.takeBack = null;
    if (!t || t.edits !== this.ed.edits || this.keys - t.key > 1 || t.at !== this.caretKey()) return false;
    if (step) this.ed.checkpoint();
    else this.ed.changed(), this.ed.markDirty();
    t.put();
    this.ed.touch();
    return true;
  }

  /** What puts the caret's line back as it is now, the caret in it as text, `typed` typed at the caret. */
  lineNow(typed = ''): () => void {
    const blk = this.ed.blk, b = this.ed.b, o = this.ed.o;
    const was = { items: blk.items.slice(), kind: blk.kind, check: blk.check, box: blk.box, indent: blk.indent, marker: blk.marker, more: blk.more };
    return () => {
      spliceItems(blk, 0, blk.items.length, was.items);
      blk.kind = was.kind;
      for (const k of ['check', 'box', 'indent', 'marker', 'more'] as const) {
        if (was[k] === undefined) delete blk[k];
        else (blk as any)[k] = was[k];
      }
      this.ed.b = b;
      this.ed.o = o;
      this.ed.anchor = null;
      this.ed.setMode('text');
      if (typed) spliceItems(blk, o, 0, chars(typed)), (this.ed.o += typed.length);
    };
  }

  /** A text snippet at the caret expanded (`->` → →); true if one was. */
  private textSnippet(): boolean {
    const items = this.ed.blk.items;
    let s = '';
    let best: { k: number; rep: string } | null = null;
    const snippets = this.ed.config.snippets.text;
    for (let k = 1; k <= this.ed.o && k <= 16; k++) {
      const it = items[this.ed.o - k];
      if (it.t !== 'c') break;
      s = it.ch + s;
      if (snippets[s] !== undefined) best = { k, rep: snippets[s] };
    }
    if (!best) return false;
    const repl = textWithMath(best.rep);
    spliceItems(this.ed.blk, this.ed.o - best.k, best.k, repl);
    this.ed.o += repl.length - best.k;
    return true;
  }
}
