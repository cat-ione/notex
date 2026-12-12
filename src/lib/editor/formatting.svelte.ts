// Formatting a paragraph as a word processor does: its alignment (an image's or a table's
// place across the page), and the format menu (the toolbar's, and the right-click menu's)
// that lists it with the text's styles. Part of the Editor (see editor.svelte.ts).

import { MAX_INDENT, SPACINGS, TEXT_COLOURS, chars, type Char, type TextFont, type TextSize, isFigure, isListKind, isTextColour, itemAt, itemLines, type Align, type Block, type Id, type Item, spliceItems, setItem, charWith, itemList } from '../model';
import { MORE_COLOURS, MORE_HIGHLIGHTS } from '../textcolour';
import { firstStrong, itemDirs, type Dir } from '../bidi';
import { findTables } from '../tables';
import { OBJ, parseInline } from '../markdown';
import type { Editor } from '../editor.svelte';
import { MARKER, cmpPos, plainText, type DrawingAction } from './shared';

/** Kinds of block that line up their text: paragraphs and headings. */
const TEXTUAL = new Set(['p', 'h1', 'h2', 'h3']);
/** Kinds of block whose text can run right to left: paragraphs, headings and list items. */
const RUNS = new Set(['p', 'h1', 'h2', 'h3', 'li', 'ol']);

export class Formatting {
  constructor(private ed: Editor) {}

  /** The blocks a paragraph format applies to: each one the selection touches, else the caret's. */
  private targets(): number[] {
    const s = this.ed.selection;
    if (!s) return [this.ed.b];
    return Array.from({ length: s.e.b - s.s.b + 1 }, (_, k) => s.s.b + k);
  }

  /** Whether a block can be aligned so (an image or diagram can't be justified). */
  private alignable(blk: Block, a: Align): boolean {
    return TEXTUAL.has(blk.kind) || (isFigure(blk.kind) && a !== 'justify');
  }

  /** How a block is aligned: a paragraph at the left, an image in the middle, unless set. */
  alignOf(blk: Block): Align {
    return blk.align ?? (isFigure(blk.kind) ? 'center' : 'left');
  }

  /**
   * The paragraphs at the caret (or in the selection) aligned: their text at the left, in the
   * middle, at the right or justified; an image or a diagram placed so. In a table, the table.
   */
  align(a: Align) {
    if (this.ed.tables.tableRow()) return this.placeTable(a);
    const bs = this.targets().filter((b) => this.alignable(this.ed.doc.blocks[b], a));
    if (!bs.length) return this.ed.flash(a === 'justify' ? 'only text can be justified' : 'nothing here to align');
    this.ed.checkpoint();
    for (const b of bs) {
      const blk = this.ed.doc.blocks[b];
      // (the usual alignment isn't kept: a paragraph's left, an image's middle)
      const usual = isFigure(blk.kind) ? 'center' : 'left';
      if (a === usual) delete blk.align;
      else blk.align = a;
      this.ed.forgetBlock(blk);
    }
  }

  /** The table at the caret placed at the left, in the middle or at the right of the page. */
  placeTable(a: Align) {
    const row = this.ed.tables.tableRow();
    if (!row) return this.ed.flash('not in a table');
    if (a === 'justify') return this.ed.flash('a table can be placed left, centred or right');
    this.ed.checkpoint();
    const head = this.ed.doc.blocks[row.table];
    if (a === 'left') delete head.align;
    else head.align = a;
    this.ed.forgetBlock(head);
  }

  /**
   * The paragraphs at the caret (or in the selection) indented a step more or less; a list
   * item nested deeper or less deep, as Tab does.
   */
  indent(d: 1 | -1) {
    // (a list item as a whole: every line going on in it)
    const blocks = this.ed.doc.blocks;
    const bs = [...new Set(this.targets().flatMap((b) => itemLines(blocks, itemAt(blocks, b))))].sort((x, y) => x - y).filter((b) => {
      const k = blocks[b].kind;
      return k === 'p' || isListKind(k);
    });
    const moved = bs.filter((b) => {
      const n = this.ed.doc.blocks[b].indent ?? 0;
      return Math.max(0, Math.min(MAX_INDENT, n + d)) !== n;
    });
    if (!moved.length) return bs.length ? undefined : this.ed.flash('only paragraphs and lists indent');
    this.ed.checkpoint();
    for (const b of moved) {
      const blk = this.ed.doc.blocks[b];
      const n = (blk.indent ?? 0) + d;
      if (n) blk.indent = n;
      else delete blk.indent;
      if (isListKind(blk.kind)) this.ed.lists.takeListStyle(b);
      this.ed.forgetBlock(blk);
    }
  }

  /** The room above (or below) the paragraphs at the caret, the next step: ½, 1, 2 lines, then the usual. */
  space(where: 'before' | 'after') {
    const bs = this.targets();
    const now = this.ed.doc.blocks[bs[0]][where];
    const at = now === undefined ? -1 : SPACINGS.indexOf(now);
    const next = SPACINGS[at + 1];
    this.ed.checkpoint();
    for (const b of bs) {
      const blk = this.ed.doc.blocks[b];
      if (next === undefined) delete blk[where];
      else blk[where] = next;
      this.ed.forgetBlock(blk);
    }
  }

  /** How much room is above (or below) the caret's paragraph, in words. */
  spaceWords(where: 'before' | 'after'): string {
    const n = this.ed.blk[where];
    return n === undefined ? 'usual' : n === 0.5 ? '½ line' : `${n} line${n === 1 ? '' : 's'}`;
  }

  // ── the text's colour, and clearing its styles ──

  /** The selected text, each block's part of it: [block, from, to). */
  private selectedRuns(): [number, number, number][] {
    const s = this.ed.selection;
    if (!s) return [];
    const out: [number, number, number][] = [];
    for (let b = s.s.b; b <= s.e.b; b++) out.push([b, b === s.s.b ? s.s.o : 0, b === s.e.b ? s.e.o : this.ed.doc.blocks[b].items.length]);
    return out;
  }

  /** The selected text in a colour, an ink or #rrggbb (null: in the text's own again). */
  colour(k: string | null) {
    const runs = this.selectedRuns();
    if (!runs.length) return this.ed.flash('select the text to colour first');
    if (k !== null && !isTextColour(k)) return;
    this.ed.checkpoint();
    for (const [b, from, to] of runs) {
      const blk = this.ed.doc.blocks[b];
      for (let o = from; o < to; o++) {
        const it = blk.items[o];
        if (it.t === 'c' && it.k !== (k ?? undefined)) setItem(blk, o, charWith(it, { k: k ?? undefined }));
      }
      this.ed.forgetBlock(blk);
    }
  }

  /** The selected text in a typeface of its own (null: the text's again). */
  font(ff: TextFont | null) {
    const runs = this.selectedRuns();
    if (!runs.length) return this.ed.flash('select the text first');
    this.ed.checkpoint();
    for (const [b, from, to] of runs) {
      const blk = this.ed.doc.blocks[b];
      for (let o = from; o < to; o++) {
        const it = blk.items[o];
        if (it.t === 'c' && it.ff !== (ff ?? undefined)) setItem(blk, o, charWith(it, { ff: ff ?? undefined }));
      }
      this.ed.forgetBlock(blk);
    }
  }

  /**
   * The selected text in a size of its own (null: the text's again), or a size smaller or larger
   * than its first character's (`by`: -1 or 1; past the smallest or largest, as it is).
   */
  size(fz: TextSize | null | -1 | 1) {
    const runs = this.selectedRuns();
    if (!runs.length) return this.ed.flash('select the text first');
    const first = runs.flatMap(([b, from, to]) => this.ed.doc.blocks[b].items.slice(from, to)).find((it) => it.t === 'c') as Char | undefined;
    let next: TextSize | undefined = fz === null ? undefined : (fz as TextSize);
    if (fz === -1 || fz === 1) {
      // (the text's own size between small and large)
      const steps: (TextSize | undefined)[] = ['tiny', 'small', undefined, 'large', 'Large', 'huge'];
      next = steps[Math.max(0, Math.min(steps.length - 1, steps.indexOf(first?.fz) + fz))];
    }
    this.ed.checkpoint();
    for (const [b, from, to] of runs) {
      const blk = this.ed.doc.blocks[b];
      for (let o = from; o < to; o++) {
        const it = blk.items[o];
        if (it.t === 'c' && it.fz !== next) setItem(blk, o, charWith(it, { fz: next }));
      }
      this.ed.forgetBlock(blk);
    }
    this.ed.flash(next ? `${next === 'Large' ? 'larger still' : next} text` : 'text at its usual size');
  }

  /**
   * The selected text highlighted in a colour, an ink or #rrggbb (null: the usual highlight's):
   * ==…== put round it first if it isn't highlighted yet.
   */
  highlight(hk: string | null) {
    const runs = this.selectedRuns();
    if (!runs.length) return this.ed.flash('select the text to highlight first');
    if (hk !== null && !isTextColour(hk)) return;
    const lit = runs.every(([b, from, to]) => this.ed.doc.blocks[b].items.slice(from, to).every((it) => it.t !== 'c' || it.h || /\s/.test(it.ch)));
    if (lit) this.ed.checkpoint();
    else if (runs.length > 1) return this.ed.flash('select within one paragraph');
    // (the markers put round it, the same text selected: one undo step with its colour)
    else this.toggleStyle('h');
    for (const [b, from, to] of this.selectedRuns()) {
      const blk = this.ed.doc.blocks[b];
      for (let o = from; o < to; o++) {
        const it = blk.items[o];
        if (it.t === 'c' && it.hk !== (hk ?? undefined)) setItem(blk, o, charWith(it, { hk: hk ?? undefined }));
      }
      this.ed.forgetBlock(blk);
    }
  }

  /** The colour picker, for the text's colour or its highlight's, where it opened (window coordinates), and when. */
  picker = $state<{ mode: 'text' | 'highlight'; x: number; y: number; since: number } | null>(null);

  /** Open the colour picker at (x, y), or under the selection. */
  openPicker(mode: 'text' | 'highlight', at?: { x: number; y: number }) {
    if (!this.ed.selection) return this.ed.flash(`select the text to ${mode === 'text' ? 'colour' : 'highlight'} first`);
    if (!at) {
      const e = this.ed.selection.e, r = this.ed.stopRect(e.b, e.o);
      at = r ? { x: r.left, y: r.bottom + 4 } : { x: innerWidth / 2 - 120, y: innerHeight / 3 };
    }
    this.picker = { mode, ...at, since: performance.now() };
  }

  /** The colours the picker offers: none, the inks, the others, and those you chose yourself lately. */
  pickerColours(mode: 'text' | 'highlight'): (string | null)[] {
    const more: readonly string[] = mode === 'text' ? MORE_COLOURS : MORE_HIGHLIGHTS;
    const own = this.ed.globalConfig.recentColours.filter((c) => !more.includes(c));
    return [null, ...TEXT_COLOURS, ...more, ...own];
  }

  /** A colour chosen in the picker: the selection in it, and one of your own remembered (the last eight). */
  pick(c: string | null) {
    const p = this.picker;
    if (!p) return;
    this.picker = null;
    if (p.mode === 'text') this.colour(c);
    else this.highlight(c);
    const more: readonly string[] = p.mode === 'text' ? MORE_COLOURS : MORE_HIGHLIGHTS;
    if (c && c.startsWith('#') && !more.includes(c)) {
      const recent = this.ed.globalConfig.recentColours;
      this.ed.setConfig('recentColours', [c, ...recent.filter((x) => x !== c)].slice(0, 8));
    }
    this.ed.touch();
  }

  /**
   * The selected text's styles taken off: the markers of every style the selection reaches
   * into (bold… code), and its colour. A style that goes on past the selection goes all of it.
   */
  clear() {
    const runs = this.selectedRuns();
    if (!runs.length) return this.ed.flash('select the text to clear first');
    this.ed.checkpoint();
    const removed = new Map<number, number[]>();
    for (const [b, from, to] of runs) {
      const blk = this.ed.doc.blocks[b];
      const gone: number[] = [];
      for (const sp of parseInline(plainText(blk.items)).spans) {
        if (!sp.style || sp.end <= from || sp.start >= to) continue;
        for (let k = 0; k < sp.open; k++) gone.push(sp.start + k);
        for (let k = 1; k <= sp.close; k++) gone.push(sp.end - k);
      }
      for (let o = from; o < to; o++) {
        const it = blk.items[o];
        if (it.t === 'c' && (it.k || it.hk || it.ff || it.fz)) setItem(blk, o, charWith(it, { k: undefined, hk: undefined, ff: undefined, fz: undefined }));
      }
      const drop = new Set(gone);
      blk.items = itemList(blk.items.filter((_, o) => !drop.has(o)));
      removed.set(b, [...drop]);
      this.ed.forgetBlock(blk);
    }
    // (the same text selected, without its markers)
    const at = (p: { b: number; o: number }) => ({ b: p.b, o: p.o - (removed.get(p.b) ?? []).filter((o) => o < p.o).length });
    if (this.ed.anchor) this.ed.anchor = at(this.ed.anchor);
    this.ed.o = at({ b: this.ed.b, o: this.ed.o }).o;
  }

  /** How the caret's block (or table) is aligned now, for the menus. */
  get current(): Align {
    const row = this.ed.tables.tableRow();
    if (row) return this.ed.doc.blocks[row.table].align ?? 'left';
    return this.alignOf(this.ed.blk);
  }

  /**
   * How far each row of a table placed in the middle or at the right is moved across (by id).
   * A table's rows make a table of their own, which can't be placed as a box is: measured.
   */
  shift = $state<Record<Id, number>>({});

  /** Measure where placed tables go (each layout, before the rest: see PageLayout.layout). */
  placeTables() {
    const page = this.ed.page, blocks = this.ed.doc.blocks;
    const next: Record<Id, number> = {};
    if (page && blocks.some((b) => b.head && b.align)) {
      const css = getComputedStyle(page);
      const room = page.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      for (const [b, row] of findTables(blocks)) {
        const a = blocks[row.table].align;
        if (a !== 'center' && a !== 'right') continue;
        // (before the layout's frame: the header row found by its id)
        const id = blocks[row.table].id;
        const head = [...page.children].find((e) => (e as HTMLElement).dataset.bid === id) as HTMLElement | undefined;
        const w = head?.offsetWidth ?? 0;
        const x = Math.max(0, Math.round((room - w) * (a === 'center' ? 0.5 : 1)));
        if (x) next[blocks[b].id] = x;
      }
    }
    const same = Object.keys(next).length === Object.keys(this.shift).length && Object.entries(next).every(([k, v]) => this.shift[k] === v);
    if (!same) this.shift = next;
  }

  // ── the format menu ──

  /** What the format menu offers here: the text's styles, then the paragraph's alignment. */
  actions(): DrawingAction[] {
    const ed = this.ed, text = ed.mode === 'text';
    const run = (k: string) => () => ed.menus.runKey(k);
    const styles: [string, string, string][] = [
      ['bold', 'bold', 'C-b'],
      ['italic', 'italic', 'C-i'],
      ['textunderline', 'underline', 'C-u'],
      ['strikethrough', 'strike out', 'C-S-x'],
      ['texthighlight', 'highlight', 'C-S-h'],
      ['inlinecode', 'code', 'C-e'],
    ];
    const sel = !!ed.selection;
    const blk = ed.blk, inTable = !!ed.tables.tableRow(), figure = isFigure(blk.kind), cur = this.current;
    const aligns: [Align, string, string, string][] = inTable
      ? [['left', 'tableleft', 'table at the left', ''], ['center', 'tablecenter', 'table in the middle', ''], ['right', 'tableright', 'table at the right', '']]
      : figure
        ? [['left', 'flushleft', `${blk.kind === 'img' ? 'image' : 'diagram'} at the left`, ''], ['center', 'center', `${blk.kind === 'img' ? 'image' : 'diagram'} in the middle`, ''], ['right', 'flushright', `${blk.kind === 'img' ? 'image' : 'diagram'} at the right`, '']]
        : [['left', 'flushleft', 'align left', ''], ['center', 'center', 'centre', ''], ['right', 'flushright', 'align right', ''], ['justify', 'justify', 'justify', '']];
    const alignable = inTable || figure || TEXTUAL.has(blk.kind) || !!ed.selection;
    const indentable = blk.kind === 'p' || isListKind(blk.kind);
    return [
      ...styles.map(([name, desc, key]): DrawingAction => ({ name, desc, keys: [key], run: run(key), off: !text })),
      { name: 'superscript', desc: 'superscript', keys: ['\\superscript'], run: () => ed.formatting.toggleStyle('sup'), off: !text },
      { name: 'subscript', desc: 'subscript', keys: ['\\subscript'], run: () => ed.formatting.toggleStyle('sub'), off: !text },
      ...TEXT_COLOURS.map((k, i): DrawingAction => ({ name: `${k}text`, desc: `${k} text`, keys: [`\\${k}text`], run: () => this.colour(k), off: !sel, ...(i === 0 ? { sep: true as const } : {}) })),
      { name: 'nocolour', desc: 'no colour', keys: ['\\nocolour'], run: () => this.colour(null), off: !sel },
      { name: 'colours', desc: 'more colours…', keys: ['\\colours'], run: () => this.openPicker('text', ed.menus.menuAt), off: !sel },
      { name: 'highlightcolour', desc: 'highlight colour…', keys: ['\\highlightcolour'], run: () => this.openPicker('highlight', ed.menus.menuAt), off: !sel },
      ...([['seriftext', 'serif', 'serif'], ['sanstext', 'sans serif', 'sans'], ['monotext', 'monospace', 'mono']] as const).map(([name, desc, ff], i): DrawingAction => ({ name, desc, keys: [`\\${name}`], run: () => this.font(ff), off: !sel, ...(i === 0 ? { sep: true as const } : {}) })),
      { name: 'usualfont', desc: 'usual font', keys: ['\\usualfont'], run: () => this.font(null), off: !sel },
      { name: 'textsmaller', desc: 'smaller', keys: ['\\textsmaller'], run: () => this.size(-1), off: !sel },
      { name: 'textlarger', desc: 'larger', keys: ['\\textlarger'], run: () => this.size(1), off: !sel },
      { name: 'clearformatting', desc: 'clear formatting', keys: ['\\clearformatting'], run: () => this.clear(), off: !sel },
      ...aligns.map(([a, name, desc], i): DrawingAction => ({ name, desc, keys: [`\\${name}`], run: () => this.align(a), off: !alignable, on: alignable && cur === a, ...(i === 0 ? { sep: true as const } : {}) })),
      ...(blk.kind === 'img'
        ? ([['left', 'wrapleft', 'wrap text, image at the left'], ['right', 'wrapright', 'wrap text, image at the right'], [null, 'nowrap', 'image on its own line']] as const).map(
            ([side, name, desc], i): DrawingAction => ({ name, desc, keys: [`\\${name}`], run: () => ed.images.wrap(side), on: (blk.float ?? null) === side, ...(i === 0 ? { sep: true as const } : {}) }),
          )
        : []),
      // (in a list: its bullets' style, or its levels numbered together)
      ...(blk.kind === 'li' ? [{ name: 'bullets', desc: 'bullet style', keys: ['\\bullets'], run: () => ed.lists.nextBullet(), sep: true } as DrawingAction] : []),
      ...(blk.kind === 'ol' ? [{ name: 'numberlevels', desc: 'number levels together (1.1.)', keys: ['\\numberlevels'], run: () => ed.lists.numberLevels(), on: blk.marker === '1.1.', sep: true } as DrawingAction] : []),
      { name: 'indentmore', desc: 'indent', keys: ['Tab'], run: () => this.indent(1), off: !indentable, sep: true },
      { name: 'indentless', desc: 'indent less', keys: ['S-Tab'], run: () => this.indent(-1), off: !indentable || !blk.indent },
      { name: 'spacebefore', desc: `space before: ${this.spaceWords('before')}`, keys: ['\\spacebefore'], run: () => this.space('before') },
      { name: 'spaceafter', desc: `space after: ${this.spaceWords('after')}`, keys: ['\\spaceafter'], run: () => this.space('after') },
    ];
  }

  // ── which way text runs ──

  /** Each block's items' directions, worked out for the direction it runs (see bidi.ts). */
  private itemDirs = new WeakMap<readonly Item[], { base: Dir; dirs: Dir[] }>();

  /**
   * Which way block `b` runs: as the note says, or by its first letter (with none, as the
   * paragraph above, up to a few back). Code and tables always left to right.
   */
  dirOf(b: number): Dir {
    const blocks = this.ed.doc.blocks, blk = blocks[b];
    if (!blk || !RUNS.has(blk.kind)) return 'ltr';
    const set = this.ed.config.direction;
    if (set !== 'auto') return set;
    for (let k = b; k >= 0 && k > b - 40 && RUNS.has(blocks[k].kind); k--) {
      const d = firstStrong(blocks[k].items);
      if (d) return d;
    }
    return 'ltr';
  }

  /** Whether item `o` of block `b` runs right to left, so a caret before it is at its right. */
  rtlAt(b: number, o: number): boolean {
    const items = this.ed.noteEd.blockAt(b)?.items;
    if (!items || o >= items.length) return false;
    const base = this.dirOf(b);
    let c = this.itemDirs.get(items);
    if (c?.base !== base) this.itemDirs.set(items, (c = { base, dirs: itemDirs(items, base) }));
    return c.dirs[o] === 'rtl';
  }

  /** Where a caret before item `o` of block `b` is across the page, its box `r`: at its left, or its right if it runs right to left. */
  leadX(b: number, o: number, r: { left: number; right: number }): number {
    return this.rtlAt(b, o) ? r.right : r.left;
  }

  /** Where a caret after item `o` of block `b` is across the page, its box `r`. */
  trailX(b: number, o: number, r: { left: number; right: number }): number {
    return this.rtlAt(b, o) ? r.left : r.right;
  }

  /**
   * Ctrl+B / Ctrl+I / Ctrl+E: the markdown markers around the selection (taken off again
   * if they're already there), or a pair at the caret to type between.
   */
  toggleStyle(s: keyof typeof MARKER) {
    const m = MARKER[s], L = m.length;
    const sel = this.ed.selection;
    this.ed.checkpoint();
    if (!sel) {
      spliceItems(this.ed.blk, this.ed.o, 0, chars(m + m));
      this.ed.o += L;
      if (s === 'c') this.ed.tipLater('md-code', 'you can also type `code`');
      else if (s === 's' || s === 'h') this.ed.tipLater('md-strike', 'you can also type ~~struck~~ or ==highlighted==');
      else this.ed.tipLater('md-bold', 'you can also type **bold** or *italic*');
      return;
    }
    if (sel.s.b !== sel.e.b) return this.ed.flash('select within one paragraph');
    this.ed.learned(s === 'c' ? 'md-code' : s === 's' || s === 'h' ? 'md-strike' : 'md-bold');
    const blk = this.ed.noteEd.blockAt(sel.s.b), a = sel.s.o, z = sel.e.o;
    const at = (i: number) => (i >= 0 && i + L <= blk.items.length ? blk.items.slice(i, i + L).map((x) => (x.t === 'c' ? x.ch : OBJ)).join('') : '');
    const back = this.ed.anchor && cmpPos(this.ed.anchor, { b: this.ed.b, o: this.ed.o }) > 0;
    let na = a, nz = z;
    if (at(a - L) === m && at(z) === m) {
      spliceItems(blk, z, L);
      spliceItems(blk, a - L, L);
      (na = a - L), (nz = z - L);
    } else if (z - a >= 2 * L && at(a) === m && at(z - L) === m) {
      spliceItems(blk, z - L, L);
      spliceItems(blk, a, L);
      nz = z - 2 * L;
    } else {
      spliceItems(blk, z, 0, chars(m));
      spliceItems(blk, a, 0, chars(m));
      (na = a + L), (nz = z + L);
    }
    // the same text selected, the caret at the same end
    this.ed.anchor = { b: sel.s.b, o: back ? nz : na };
    this.ed.o = back ? na : nz;
  }
}
