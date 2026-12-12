// Typing a drawing's note, or a label in a diagram (a box's, a text's, what a graph plots): it's
// edited as a little block of its own (text and math), with an undo of its own, then put back on
// the drawing. Part of the Editor (see editor.svelte.ts).

import { measureLabel, noteItems, noteText, shapeItems, shapeText } from '../labels';
import * as M from '../math/edit';
import { labelled } from '../sketch/shapes';
import * as C from '../config';
import { type MCursor, type Step } from '../math/latex';
import { block, ch, math, type Arrow, type Block, type Mark, type Id, type Item, type MathItem, spliceItems, itemList } from '../model';
import type { Editor } from '../editor.svelte';
import { type Pos, type NoteSnap, NOTE_B } from './shared';

export class NoteTyping {
  constructor(private ed: Editor) {}

  // ── notes being typed ──

  /**
   * The note being typed, as a paragraph (letters and formulas) typed with the same text
   * and math code as the page: while it's open, the caret's block is NOTE_B, which stands
   * for it (see blockAt). It keeps its own undo history, and is saved as text with $…$
   * (noteText) when done. `shape`: it's a shape's label in a diagram (or on the note), which
   * may have more than one line; `plot`: what a graph plots, a formula a line.
   * `w0`: how wide the drawing's note was when typing began; as it's typed it grows to the right
   * from where its left edge was then, so what's typed doesn't move (see holdRow for a row's).
   */
  note = $state<{ id: Id; blk: Block; from: Pos; undo: NoteSnap[]; redo: NoteSnap[]; lastKind: string; lastTime: number; shape?: boolean; plot?: boolean; w0?: number } | null>(null);

  /** The block at index `b`: the page's, or (NOTE_B) the note being typed. */
  blockAt(b: number): Block {
    return b === NOTE_B && this.note ? this.note.blk : this.ed.doc.blocks[b];
  }

  /** The element of the note being typed. */
  noteRoot(): HTMLElement | null {
    // (a graph's: in its window, over the page)
    if (this.note && this.ed.graphEd.id === this.note.id) return document.querySelector<HTMLElement>('.graph-ed .noting');
    return this.ed.page?.querySelector<HTMLElement>(this.note?.shape ? '.lbl-edit .noting' : '.dlabel.noting') ?? null;
  }

  /** Start typing the selected drawing's note, the caret at character `at` of its text (or at the end). */
  editNote(at?: number) {
    const d = this.ed.mouse.drawing(this.ed.styling ?? '');
    if (!d) return;
    const { items, index } = noteItems(d.label);
    const shown = this.ed.page?.querySelector(`.dlabel[data-id="${d.id}"]`);
    const w0 = shown ? Math.ceil(shown.getBoundingClientRect().width) : 0;
    this.note = { id: d.id, blk: block(items), from: { b: this.ed.b, o: this.ed.o }, undo: [], redo: [], lastKind: '', lastTime: 0, w0 };
    this.ed.b = NOTE_B;
    this.ed.o = at === undefined ? items.length : index(at);
    this.ed.anchor = null;
    this.ed.msel = null;
    this.ed.typing.island = null;
    this.ed.tip('note-math', 'type $ in a note to add math');
    this.ed.setMode('text');
  }

  /**
   * Start typing a shape's label (the Sketcher's editLabel): typed as a note is, so its
   * formulas are typed as on the page. A graph's is a formula a line, the caret in the last
   * (`text`: what to type in, if not its label: a graph's, without its ranges).
   */
  editShape(id: Id, text?: string) {
    const s = this.ed.sketch.shapes().find((x) => x.id === id);
    if (!s || !labelled(s)) return;
    if (this.note) this.commitNote();
    const plot = s.k === 'plot';
    const items = shapeItems(text ?? s.label ?? '', plot);
    this.note = { id, blk: block(items), from: { b: this.ed.b, o: this.ed.o }, undo: [], redo: [], lastKind: '', lastTime: 0, shape: true, plot };
    this.ed.b = NOTE_B;
    this.ed.anchor = null;
    this.ed.msel = null;
    this.ed.typing.island = null;
    const last = items[items.length - 1];
    if (plot && last?.t === 'm') {
      this.ed.o = items.length - 1;
      this.ed.mc = { path: [], off: last.root.length };
      this.ed.setMode('math');
    } else {
      this.ed.o = items.length;
      this.ed.setMode('text');
    }
  }

  /** Keep the note being typed and go back to its drawing. */
  commitNote() {
    const n = this.note;
    if (!n) return;
    if (n.shape) return this.commitShape();
    const text = noteText(n.blk.items);
    this.endNote();
    const d = this.ed.mouse.drawing(n.id);
    if (d && d.label !== text) {
      this.ed.checkpoint();
      d.label = text;
      // (placed by hand: it stays where it grew to, its left edge where it was)
      if (d.note && n.w0 !== undefined) d.note = { ...d.note, dx: d.note.dx + (measureLabel(text).w - n.w0) / 2 };
    }
    if (n.blk.items.some((i) => i.t === 'm' && i.root.length)) this.ed.learned('note-math');
    this.dropBare(n.id);
  }

  /** A bare note (no shape) left saying nothing: nothing of it shows, so it goes. */
  private dropBare(id: Id) {
    const m = this.ed.doc.marks.find((x) => x.id === id);
    if (m?.kind === 'note' && !m.label && this.ed.styling === id) this.ed.drawings.endDrawing();
  }

  /** Keep the label being typed (a box grows to hold it), back to drawing. */
  private commitShape() {
    const n = this.note!;
    const graph = this.ed.graphEd;
    const inGraph = graph.id === n.id;
    const text = inGraph ? graph.label(n.blk.items) : shapeText(n.blk.items);
    // (a graph's curves' own colours, by function)
    const extra = inGraph ? { colors: graph.colorsFor(n.blk.items), looks: graph.looksFor(n.blk.items), hidden: graph.hiddenFor(n.blk.items), tables: graph.tablesFor() } : undefined;
    if (inGraph) graph.id = null;
    this.endNote();
    const sk = this.ed.sketch;
    const s = sk.shapes().find((x) => x.id === n.id);
    // (a box grows to hold what it says; a line's label sits on it as it is)
    if (s && labelled(s)) sk.setLabel(n.id, text, s.k === 'line' || s.k === 'plot' ? undefined : sk.labelSize(s, text), extra, inGraph);
    if (sk.editing === n.id) sk.editing = null;
    if (n.blk.items.some((i) => i.t === 'm' && i.root.length)) this.ed.learned('note-math');
  }

  /** The label being typed for a shape, as it would be saved (a graph shows what's typed as it's typed). */
  liveLabel(id: Id): string | null {
    const n = this.note;
    // (a graph in its window: drawn there as it's typed; the one in the note, under the window, as it was till it's done)
    if (!n?.shape || n.id !== id || this.ed.graphEd.id === id) return null;
    return shapeText(n.blk.items);
  }

  /** Drop what was typed in the note, back to its drawing. */
  private cancelNote() {
    const n = this.note;
    if (!n) return;
    this.endNote();
    this.dropBare(n.id);
  }

  private endNote() {
    const n = this.note!;
    this.note = null;
    this.ed.b = Math.min(n.from.b, this.ed.doc.blocks.length - 1);
    this.ed.o = Math.min(n.from.o, this.ed.doc.blocks[this.ed.b].items.length);
    this.ed.anchor = null;
    this.ed.msel = null;
    this.ed.typing.island = null;
    this.ed.mc = { path: [], off: 0 };
    this.ed.setMode(!n.shape ? 'style' : this.ed.sketch.active ? 'sketch' : 'text');
  }

  /**
   * Keys in the note being typed: the page's own text and math keys, except where a note
   * isn't a page: Enter keeps it, Esc (with nothing selected) drops it, ↑ ↓ go to its
   * ends, and nothing leads out of it into the page.
   */
  noteKey(k: string): boolean {
    const n = this.note!;
    if (n.shape) {
      const r = this.shapeKey(k);
      if (r !== null) return r;
    }
    if (this.ed.mode === 'math') return this.ed.mathEd.mathKey(k);
    const end = n.blk.items.length;
    const bare = k.replace(/^(C-)?S-/, '$1');
    switch (bare) {
      case 'Up': case 'PageUp': case 'C-Home': return this.ed.typing.textKey(k.replace(bare, 'Home'));
      case 'Down': case 'PageDown': case 'C-End': return this.ed.typing.textKey(k.replace(bare, 'End'));
    }
    switch (k) {
      case 'Enter': case 'S-Enter': this.commitNote(); return true;
      case 'Escape':
        if (this.ed.selection) this.ed.anchor = null;
        else this.cancelNote();
        return true;
      case 'C-a': this.ed.anchor = { b: NOTE_B, o: 0 }; this.ed.o = end; return true;
      case 'Backspace': case 'C-Backspace': if (this.ed.o === 0 && !this.ed.selection) return true; break;
      case 'Delete': case 'C-Delete': if (this.ed.o === end && !this.ed.selection) return true; break;
      // (the page's command palette, draw menu and paragraph moves are for the page)
      case 'C-k': case 'C-d': case 'A-Up': case 'A-Down': return true;
      case '\\': this.ed.checkpoint('type'); spliceItems(this.ed.blk, this.ed.o, 0, [ch('\\')]); this.ed.o++; return true;
    }
    return this.ed.typing.textKey(k);
  }

  /**
   * Keys a shape's label takes otherwise than a note (null: as in a note). Enter, Esc or Tab
   * is done (in a formula, Esc and Tab first leave it), shift+enter a new line (in a graph, a new
   * formula), ctrl+arrow is done and adds a box beside it, joined by an arrow, to type in next.
   */
  private shapeKey(k: string): boolean | null {
    const n = this.note!, ed = this.ed;
    const inMath = ed.mode === 'math';
    // (a graph in its window: rows of formulas)
    if (ed.graphEd.id === n.id) {
      const r = ed.graphEd.key(k);
      if (r !== null) return r;
    }
    switch (k) {
      case 'Enter': case 'Tab':
        // (in a formula, Tab goes to its next box; in a matrix, Enter to its next row)
        if (inMath && (k === 'Tab' || (ed.mathItem && M.gridAt(ed.mathItem.root, ed.mc)))) return null;
        this.commitNote();
        return true;
      case 'Escape':
        if (inMath || ed.selection) return null;
        this.commitNote();
        return true;
      case 'S-Enter': {
        if (inMath) ed.exitMath(true);
        ed.checkpoint('type');
        ed.deleteSelection();
        spliceItems(n.blk, ed.o, 0, [ch('\n')]);
        ed.o++;
        if (n.plot) {
          // (a graph's next line: a formula of its own)
          spliceItems(n.blk, ed.o, 0, [math([], false)]);
          ed.mc = { path: [], off: 0 };
          ed.setMode('math');
        }
        return true;
      }
      case 'C-Left': case 'C-Right': case 'C-Up': case 'C-Down':
        if (n.plot) return null;
        this.commitNote();
        ed.sketch.grow(k.slice(2) as 'Left' | 'Right' | 'Up' | 'Down');
        return true;
      case 'Up': case 'Down':
        // (in a formula, ↑ ↓ go between its parts)
        if (inMath) return null;
        return this.lineMove(k === 'Up' ? -1 : 1);
    }
    return null;
  }

  /** ↑ ↓ in a label of more than one line: the line above or below, as near where the caret is as it goes. */
  private lineMove(d: -1 | 1): boolean {
    const ed = this.ed, items = this.note!.blk.items;
    const nl = (o: number) => { const it = items[o]; return it?.t === 'c' && it.ch === '\n'; };
    let start = ed.o;
    while (start > 0 && !nl(start - 1)) start--;
    const col = ed.o - start;
    let to: number;
    if (d < 0) {
      if (start === 0) return ed.typing.textKey('Home');
      let a = start - 1;
      while (a > 0 && !nl(a - 1)) a--;
      to = Math.min(a + col, start - 1);
    } else {
      let end = ed.o;
      while (end < items.length && !nl(end)) end++;
      if (end >= items.length) return ed.typing.textKey('End');
      let z = end + 1;
      while (z < items.length && !nl(z)) z++;
      to = Math.min(end + 1 + col, z);
    }
    ed.anchor = null;
    ed.o = to;
    return true;
  }

  /** The note's undo history: checkpoints while a note is open land here, not on the page's. */
  noteCheckpoint(kind: string) {
    const n = this.note!;
    const now = Date.now();
    // (typing, and a graph's view moved in its window, a wheel turned notch after notch: one step a burst)
    if ((kind === 'type' || kind === 'view') && n.lastKind === kind && now - n.lastTime < 1000) {
      n.lastTime = now;
      return;
    }
    n.lastKind = kind;
    n.lastTime = now;
    n.undo.push(this.noteSnap());
    if (n.undo.length > 200) n.undo.shift();
    n.redo = [];
  }

  private noteSnap(): NoteSnap {
    const graph = this.ed.graphEd.id === this.note!.id ? this.ed.graphEd.state() : undefined;
    return { items: $state.snapshot(this.note!.blk.items) as Item[], o: this.ed.o, mode: this.ed.mode === 'math' ? 'math' : 'text', mc: $state.snapshot(this.ed.mc) as MCursor, anchor: this.ed.anchor && { ...this.ed.anchor }, ...(graph ? { graph } : {}) };
  }

  /** Step back (-1) or forward (1) through the note's history. */
  noteUndo(d: -1 | 1): void {
    const n = this.note!;
    const [from, to] = d < 0 ? [n.undo, n.redo] : [n.redo, n.undo];
    const s = from.pop();
    // (nothing typed yet in a shape's label, as in a box just drawn: out of the label, and the
    // drawing's last step undone, which takes the box back)
    if (!s && d < 0 && n.shape) {
      this.cancelNote();
      if (this.ed.sketch.editing === n.id) this.ed.sketch.editing = null;
      this.ed.undo();
      return;
    }
    if (!s) return this.ed.flash(d < 0 ? 'nothing to undo in this note' : 'nothing to redo in this note');
    to.push(this.noteSnap());
    n.blk.items = itemList(s.items);
    this.ed.o = s.o;
    this.ed.mc = s.mc;
    this.ed.anchor = s.anchor;
    this.ed.msel = null;
    n.lastKind = '';
    if (s.graph) this.ed.graphEd.restore(s.graph);
    this.ed.setMode(s.mode);
  }

  /**
   * A note's size as drawn: the one being typed is measured on the page (it's drawn with
   * the page's own formulas and caret); any other, from its text.
   */
  noteSize(d: Mark | Arrow, maxW = Infinity): { w: number; h: number } {
    if (this.note?.id === d.id) {
      const el = this.noteRoot();
      if (el) {
        const r = el.getBoundingClientRect();
        return { w: Math.ceil(r.width), h: Math.ceil(r.height) };
      }
    }
    return measureLabel(d.label, maxW);
  }

  /** Where in the note being typed a point is: like hitTest on the page. */
  noteHit(x: number, y: number): { pos: Pos; math?: { item: MathItem; id: Id | null; after: boolean } } | null {
    const root = this.noteRoot(), n = this.note;
    if (!root || !n) return null;
    const hit = document.elementsFromPoint(x, y).find((e) => root.contains(e));
    const mel = hit?.closest('.math');
    if (hit && mel && root.contains(mel)) {
      const r = this.ed.mouse.mathAt(mel, hit, x, y);
      if (r) return r;
    }
    const items = n.blk.items;
    let best = { o: items.length, d: Infinity };
    for (let o = 0; o <= items.length; o++) {
      const r = this.ed.stopRect(NOTE_B, o);
      if (!r) continue;
      const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      const d = dy * 1000 + Math.abs(r.left - x);
      if (d < best.d) best = { o, d };
      if (o < items.length) {
        const d2 = dy * 1000 + Math.abs(r.right - x);
        if (d2 < best.d) best = { o: o + 1, d: d2 };
      }
    }
    return { pos: { b: NOTE_B, o: best.o } };
  }

  /** How wide drawing `id`'s note was when typing it began (undefined: it isn't being typed): it grows to the right from there. */
  grownFrom(id: Id): number | undefined {
    return this.note?.id === id ? this.note.w0 : undefined;
  }

  /** The drawing whose note is being typed. */
  get typingLabel(): Id | null {
    return this.note?.id ?? null;
  }
}
