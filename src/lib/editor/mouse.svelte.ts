// The mouse on the page: a click puts the caret (twice a word, three times the paragraph), a
// drag selects (in a formula, its parts), and the drawings' gestures: a note dragged, a shape
// dragged onto another word, an arrow's ends and bend, alt+drag drawing; the wheel over a
// drawing; what's under the pointer. Part of the Editor (see editor.svelte.ts).

import { innerHeight, innerWidth } from 'svelte/reactivity/window';
import type { Editor } from '../editor.svelte';
import { type Loc, type CellsLoc, NOTE_B, type Pos, cmpPos, findNode, groups, isSpace, round } from './shared';
import { type Arrow, type Id, type Item, type MCmd, type MSym, type Mark, type MarkKind, type MathItem, type NoteAt, isRefItem } from '../model';
import { CMDS } from '../math/defs';
import { INKS, sideBrace } from '../marks';
import * as M from '../math/edit';
import { type MCursor, type Step, slotPath } from '../math/latex';
import { type Rect, fromDOM, relTo, sharedRange, union } from '../geom';
import { attachAt, curveThrough } from '../arrows';
import { blockElements, cellRegion, isWall, MIN_COLUMN } from '../tables';
import { labelOffsetAt } from '../labels';
import type { Pt } from '../sketch/shapes';
import { dragHeld } from '../keymap';

export class PointerInput {
  constructor(private ed: Editor) {}


  /** Caret position nearest to a viewport point, or a math target if the point is on math. */
  /** The text or formula element at a point, looking through drawings (their click targets catch the pointer). */
  private under(x: number, y: number): Element | undefined {
    return document.elementsFromPoint(x, y).find((e) => !e.closest('svg.marks, svg.arrows, .dlabel'));
  }

  /**
   * The id of the piece of text or formula at a point, to draw on: the innermost one whose box
   * holds it (a matrix's column is laid over its lower entries, which it would hide).
   */
  private idAt(x: number, y: number): Id | undefined {
    const el = this.under(x, y)?.closest<HTMLElement>('[data-nx]');
    if (!el) return undefined;
    let best = el, area = Infinity;
    for (const d of el.querySelectorAll<HTMLElement>('[data-nx]')) {
      const r = d.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom && r.width * r.height < area) (best = d), (area = r.width * r.height);
    }
    return best.dataset.nx;
  }

  hitTest(x: number, y: number): { pos: Pos; math?: { item: MathItem; id: Id | null; after: boolean } } | null {
    if (!this.ed.page) return null;
    const hit = this.under(x, y);
    const mel = hit?.closest('.math');
    if (hit && mel && this.ed.page.contains(mel)) {
      const r = this.mathAt(mel, hit, x, y);
      if (r) return r;
    }
    // (in a blank's box, on its open line: nothing of it is under the point there, but it's the blank)
    for (const m of this.ed.page.querySelectorAll('.math')) {
      const b = m.getBoundingClientRect();
      if (x < b.left || x > b.right || y < b.top || y > b.bottom) continue;
      const pos = this.findItem(m.getAttribute('data-nx') ?? '');
      const it = pos ? this.ed.noteEd.blockAt(pos.b).items[pos.o] : undefined;
      if (it?.t !== 'm' || !it.root.some((n) => n.k === 'cmd' && n.name === 'blank')) continue;
      const r = this.mathAt(m, m, x, y);
      if (r) return r;
    }
    return this.textAt(x, y);
  }

  /** On a formula (element `mel`, `hit` the element under the point): the node there. */
  mathAt(mel: Element, hit: Element, x: number, y: number): { pos: Pos; math: { item: MathItem; id: Id | null; after: boolean; slot?: Step[] } } | null {
    {
      const pos = this.findItem(mel.getAttribute('data-nx')!);
      if (pos) {
        // On a glyph (a letter, an operator, a delimiter): the node it belongs to. On
        // empty layout boxes, gaps and lines (between symbols, above short letters, a
        // fraction bar, KaTeX's stacked rows over a whole fraction): the nearest symbol,
        // not whatever structure happens to contain the point.
        let node = hit!.closest('[data-nx], [data-nxslot]');
        // (KaTeX's layout spans hold a zero-width space: that is not a glyph; and a glyph
        // only where its ink is: a matrix's row reaches, invisibly, over the row below)
        const inInk = () => {
          const rg = sharedRange();
          rg.selectNodeContents(hit!);
          return [...rg.getClientRects()].some((r) => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1);
        };
        const onGlyph = /[^\s\u200b\u2060\ufeff]/.test(hit!.textContent ?? '') && !hit!.querySelector('[data-nx]') && node !== mel && inInk();
        if (!onGlyph) {
          let nd = Infinity;
          for (const e of mel.querySelectorAll('[data-nx], [data-nxslot]')) {
            if (e.querySelector('[data-nx], [data-nxslot]')) continue;
            const r = e.getBoundingClientRect();
            if (!r.width && !r.height) continue;
            // (the line first, as in prose: past the end of a short line, its end, not the
            // longer line above it however near; then the nearest along it)
            const d = Math.max(r.top - y, 0, y - r.bottom) * 1e4 + Math.max(r.left - x, 0, x - r.right);
            if (d < nd) (nd = d), (node = e);
          }
        }
        const item = this.ed.noteEd.blockAt(pos.b).items[pos.o] as MathItem;
        // (an empty slot: into it)
        const slot = node?.getAttribute('data-nxslot');
        if (slot) return { pos, math: { item, id: null, after: false, slot: slotPath(slot) } };
        const id = node && node !== mel ? node.getAttribute('data-nx') : null;
        const r = node?.getBoundingClientRect();
        return { pos, math: { item, id, after: !r || x > r.left + r.width / 2 } };
      }
    }
    return null;
  }

  /** The caret stop nearest a point in the page's text. */
  private textAt(x: number, y: number): { pos: Pos } | null {
    if (!this.ed.page) return null;
    // Find the block under (or nearest to) y, then the nearest caret stop on that line.
    const blocks = blockElements(this.ed.page);
    let bi = 0, bd = Infinity;
    blocks.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      // (how far across too: in columns, blocks side by side are at the same height)
      const d = (y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0) + (x < r.left ? r.left - x : x > r.right ? x - r.right : 0);
      if (d < bd) (bd = d), (bi = i);
    });
    const items = this.ed.doc.blocks[bi]?.items;
    if (!items) return null;
    let best = { o: items.length, d: Infinity };
    for (let o = 0; o <= items.length; o++) {
      const r = this.ed.stopRect(bi, o);
      if (!r) continue;
      const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      // (before an item, its left; its right if it runs right to left)
      const d = dy * 1000 + Math.abs(this.ed.formatting.leadX(bi, o, r) - x);
      if (d < best.d) best = { o, d };
      // the far edge of the last item on a line is also a stop
      if (o < items.length) {
        const d2 = dy * 1000 + Math.abs(this.ed.formatting.trailX(bi, o, r) - x);
        if (d2 < best.d) best = { o: o + 1, d: d2 };
      }
    }
    return { pos: { b: bi, o: best.o } };
  }

  findItem(id: Id): Pos | null {
    if (this.ed.noteEd.note) {
      const o = this.ed.noteEd.note.blk.items.findIndex((i) => i.id === id);
      if (o >= 0) return { b: NOTE_B, o };
    }
    for (let b = 0; b < this.ed.doc.blocks.length; b++) {
      const o = this.ed.doc.blocks[b].items.findIndex((i) => i.id === id);
      if (o >= 0) return { b, o };
    }
    return null;
  }

  mouseDown(e: MouseEvent) {
    this.ed.withFrame(() => this.mouseDownInner(e));
  }

  /** A tap (a finger, when fingers don't reach the page by themselves): a click there. */
  tap(x: number, y: number) {
    // (a box to tick, a fold mark, a hint's show button: as a click on them; a link or a reference: followed)
    const el = document.elementFromPoint(x, y);
    const at = (attr: string) => (el?.closest(`[data-${attr}]`) as HTMLElement | null)?.dataset[attr];
    const tick = at('tick'), fold = at('fold'), reveal = at('reveal');
    if (tick) return this.ed.pageLayout.inPlace(() => this.ed.lists.toggleCheck(+tick));
    if (fold) return this.ed.pageLayout.inPlace(() => this.ed.sections.toggleFold(+fold));
    if (reveal) return this.ed.pageLayout.inPlace(() => this.ed.study.showOrHide(+reveal));
    const follow = !!el?.closest('.ch.ln, .math.ref');
    const ev = { clientX: x, clientY: y, button: 0, detail: 1, shiftKey: false, altKey: false, ctrlKey: follow, preventDefault() {} } as unknown as MouseEvent;
    this.mouseDown(ev);
    this.mouseUp();
  }

  private mouseDownInner(e: MouseEvent) {
    // a line of a table: dragged, the columns beside it as wide (the rows as tall) as it's
    // left, as in a word processor (one undo step); double-clicked, they fit their text again
    const edge = e.button === 0 && this.ed.mode === 'text' ? this.tableEdge(e) : null;
    if (edge) {
      e.preventDefault();
      return this.startTableDrag(e, edge);
    }
    // (the find bar stays open, but typing goes to the page again: its matches still
    // highlighted, Ctrl+F to go back to it)
    const a = document.activeElement;
    if (a instanceof HTMLInputElement && a.closest('.findbar')) a.blur();
    if (this.ed.menus.menu) {
      this.ed.menus.closeMenu();
      e.preventDefault();
      return;
    }
    if (e.button !== 0) return;
    e.preventDefault();
    // a click on the text while drawing (outside the diagram): back to the text
    if (this.ed.mode === 'sketch') this.ed.sketch.exit();
    if (dragHeld(e, this.ed.globalConfig.keys.drag) && (this.ed.mode === 'text' || this.ed.mode === 'math' || this.ed.mode === 'style') && this.beginAltDraw(e)) return;
    if (this.ed.mode === 'pick') {
      const id = this.idAt(e.clientX, e.clientY);
      const loc = id ? this.ed.drawings.locFromId(id) : null;
      if (loc) {
        this.ed.pick!.loc = loc;
        this.ed.drawings.pickKey('Enter');
      }
      this.ed.touch();
      return;
    }
    const h = this.hitTest(e.clientX, e.clientY);
    if (!h) return;
    if (!h.math) h.pos = this.ed.tables.snapClick(h.pos, e.clientX, e.clientY);
    if (this.ed.mode === 'palette') this.ed.commands.closePalette();
    // a reference: ctrl+click follows it; a click puts the caret beside it (it's one thing)
    if (h.math && isRefItem(h.math.item) && !e.shiftKey) {
      if (e.ctrlKey || e.metaKey) {
        this.ed.refs.followRef((h.math.item.root[0] as MSym).ref!);
        this.ed.touch();
        return;
      }
      h.pos = { b: h.pos.b, o: h.pos.o + (h.math.after ? 1 : 0) };
      delete h.math;
    }
    // a link: ctrl+click opens it
    // (with shift, a link to a note opens in a pane beside this one)
    if (!h.math && (e.ctrlKey || e.metaKey) && (e.shiftKey ? this.ed.links.openLinkInPane(h.pos) : this.ed.links.openLinkAt(h.pos))) return;
    // clicking away from a note being typed keeps it, as leaving a text field would
    if (this.ed.noteEd.note) this.ed.noteEd.commitNote();
    this.ed.styling = null;
    this.ed.hints = null;
    // clicking again on the spot selects more: a word, the paragraph, everything (in a
    // formula: the piece clicked, the formula, its paragraph)
    if (e.detail >= 2 && !e.shiftKey && this.multiClick(h, e.detail)) return;
    if (h.math && !e.shiftKey) {
      this.ed.anchor = null;
      this.ed.msel = null;
      this.ed.b = h.pos.b;
      this.ed.o = h.pos.o;
      this.ed.mc = this.mathPos(h.math);
      this.ed.setMode('math');
      // dragging from here selects inside the formula
      this.mathDrag = { b: h.pos.b, o: h.pos.o, from: { path: [...this.ed.mc.path], off: this.ed.mc.off } };
      this.ed.dragging = true;
      return;
    }
    this.ed.moveTo(h.pos, e.shiftKey);
    if (!e.shiftKey) this.ed.anchor = { ...h.pos };
    this.ed.dragging = true;
    this.ed.goalX = null;
    this.ed.setMode('text');
  }

  /** Select by repeated clicks (see mouseDownInner): `n` clicks at `h`. */
  private multiClick(h: { pos: Pos; math?: { item: MathItem; id: Id | null; after: boolean } }, n: number): boolean {
    const b = h.pos.b, blk = this.ed.doc.blocks[b];
    if (!blk) return false;
    this.ed.dragging = false;
    this.mathDrag = null;
    const select = (s: Pos, e: Pos) => {
      this.ed.anchor = s;
      this.ed.b = e.b;
      this.ed.o = e.o;
      this.ed.goalX = null;
      this.ed.setMode('text');
    };
    const paragraph = () => select({ b, o: 0 }, { b, o: blk.items.length });
    if (h.math) {
      if (n >= 4) return paragraph(), true;
      const item = h.math.item;
      this.ed.anchor = null;
      this.ed.b = b;
      this.ed.o = h.pos.o;
      if (n === 3) {
        this.ed.mc = { path: [], off: item.root.length };
        this.ed.setMode('math');
        this.ed.msel = 0;
        return true;
      }
      // the piece clicked: its group (with its scripts) in its row
      const f = h.math.id ? findNode(item.root, h.math.id) : null;
      const cur = this.mathPos(h.math);
      const path = f ? f.path : cur.path, i = f ? f.i : Math.max(0, cur.off - 1);
      const g = groups(M.rowAt(item.root, path)).find(([s, e]) => i >= s && i <= e);
      if (!g) return false;
      this.ed.mc = { path: [...path], off: g[1] + 1 };
      this.ed.setMode('math');
      this.ed.msel = g[0];
      return true;
    }
    if (n >= 4) {
      const last = this.ed.doc.blocks.length - 1;
      return select({ b: 0, o: 0 }, { b: last, o: this.ed.doc.blocks[last].items.length }), true;
    }
    if (n === 3) {
      // (in a table: the cell's text, not the whole row)
      const cell = this.ed.tables.cellSpans(b)?.find(([s, e]) => h.pos.o >= s && h.pos.o <= e);
      return cell ? select({ b, o: cell[0] }, { b, o: cell[1] }) : paragraph(), true;
    }
    // the word (or the run of spaces) clicked; just past a word's end, that word (in a
    // table, within its cell: the walls are no part of it)
    const items = blk.items;
    const word = (it?: Item) => it?.t === 'c' && !isSpace(it) && !isWall(it);
    const space = (it?: Item) => !!it && isSpace(it);
    let a = h.pos.o;
    if (!word(items[a]) && word(items[a - 1])) a--;
    const kind = word(items[a]) ? word : space(items[a]) ? space : null;
    if (!kind) return false;
    let z = a;
    while (a > 0 && kind(items[a - 1])) a--;
    while (z < items.length && kind(items[z])) z++;
    select({ b, o: a }, { b, o: z });
    return true;
  }

  /** The caret position inside a formula for a hit. */
  mathPos(m: { item: MathItem; id: Id | null; after: boolean; slot?: Step[] }): MCursor {
    if (m.slot && M.rowAt(m.item.root, m.slot)) return { path: m.slot.map((p) => ({ ...p })), off: 0 };
    const found = m.id ? findNode(m.item.root, m.id) : null;
    // (a formula that's a blank, clicked off what's in it: into the blank, after its answer)
    const only = m.item.root.length === 1 && m.item.root[0].k === 'cmd' && m.item.root[0].name === 'blank' ? m.item.root[0] : null;
    if (only && (!found || (found.path.length === 0 && found.i === 0))) return { path: [{ i: 0, s: 0 }], off: only.slots[0].length };
    if (!found) return { path: [], off: m.after ? m.item.root.length : 0 };
    // (a blank clicked anywhere on its line: into it, after its answer)
    const node = M.rowAt(m.item.root, found.path)[found.i];
    if (node?.k === 'cmd' && node.name === 'blank') return { path: [...found.path, { i: found.i, s: 0 }], off: node.slots[0].length };
    // after a base means after its scripts too (not wedged between them)
    const row = M.rowAt(m.item.root, found.path);
    let off = found.i + (m.after ? 1 : 0);
    if (m.after) while (!M.isStop(row, off)) off++;
    const cur = { path: found.path, off };
    M.toStop(m.item.root, cur, 1); // at a script's left edge: into the script
    return cur;
  }

  /** A drag that started inside a formula: where, and the caret position it started at. */
  private mathDrag: { b: number; o: number; from: MCursor } | null = null;

  /**
   * Select from the drag's start to `to` inside the formula. Both ends are taken to
   * the deepest row containing both: an end inside a structure (a fraction, a root…)
   * there stands for the whole structure, as with Shift+arrows growing out of a box.
   */
  private dragMathSel(from: MCursor, to: MCursor) {
    const root = this.ed.mathItem!.root;
    let d = 0;
    while (d < from.path.length && d < to.path.length && from.path[d].i === to.path[d].i && from.path[d].s === to.path[d].s) d++;
    const span = (c: MCursor): [number, number] => (c.path.length > d ? [c.path[d].i, c.path[d].i + 1] : [c.off, c.off]);
    const [a0, a1] = span(from), [b0, b1] = span(to);
    // same structure at the common row (both ends inside it): its parts' order decides
    // (numerator before denominator); offsets in different rows say nothing
    const forward = b0 !== a0 ? b0 > a0 : b1 !== a1 ? b1 > a1 : from.path.length > d && to.path.length > d ? to.path[d].s >= from.path[d].s : to.off >= from.off;
    const row = M.rowAt(root, from.path.slice(0, d));
    // a base takes its scripts along
    const grow = (e: number) => {
      while (e < row.length && row[e].k === 'cmd' && CMDS[(row[e] as MCmd).name]?.script) e++;
      return e;
    };
    this.ed.mc = { path: from.path.slice(0, d), off: forward ? grow(Math.max(a1, b1)) : Math.min(a0, b0) };
    this.ed.msel = forward ? Math.min(a0, b0) : grow(Math.max(a1, b1));
    if (this.ed.msel === this.ed.mc.off) this.ed.msel = null;
  }

  hover(id: Id, on: boolean) {
    if (on) this.ed.hovered = id;
    else if (this.ed.hovered === id) this.ed.hovered = null;
  }

  /**
   * A press on a note: a drag from it moves the note. Once it's moving, `start` is where the
   * note's middle was on the page and `at` where the pointer has it now.
   */
  private noteDrag: { id: Id; x: number; y: number; moved: boolean; start?: Pt; at?: Pt } | null = null;

  /** The note element for a drawing (not the offscreen one notes are measured with). */
  noteEl(id: Id): HTMLElement | null {
    return this.ed.page?.querySelector<HTMLElement>(`.dlabel[data-id="${id}"]`) ?? null;
  }

  /**
   * A press on a note. In the note being typed: place the caret there (Shift extends the
   * selection, a double press takes the word, a triple one everything). Otherwise: select
   * its drawing, and a drag from here moves the note.
   */
  noteDown(id: Id, e: MouseEvent) {
    if (e.button === 1) return this.deleteDrawing(id);
    this.ed.withFrame(() => {
      this.ed.menus.closeMenu();
      if (this.ed.noteEd.note?.id === id) {
        // in the note being typed: as a click on the page's text would
        const h = this.ed.noteEd.noteHit(e.clientX, e.clientY);
        if (!h) return;
        const items = this.ed.noteEd.note.blk.items;
        if (e.detail >= 3) {
          this.ed.anchor = { b: NOTE_B, o: 0 };
          this.ed.o = items.length;
          if (this.ed.mode !== 'text') this.ed.setMode('text');
        } else if (e.detail === 2 && !h.math) {
          let a = h.pos.o, z = h.pos.o;
          const word = (it?: Item) => it?.t === 'c' && !isSpace(it);
          while (a > 0 && word(items[a - 1])) a--;
          while (z < items.length && word(items[z])) z++;
          this.ed.anchor = { b: NOTE_B, o: a };
          this.ed.o = z;
        } else if (h.math && !e.shiftKey) {
          this.ed.anchor = null;
          this.ed.msel = null;
          this.ed.o = h.pos.o;
          this.ed.mc = this.mathPos(h.math);
          this.ed.setMode('math');
          this.mathDrag = { b: NOTE_B, o: h.pos.o, from: { path: [...this.ed.mc.path], off: this.ed.mc.off } };
          this.ed.dragging = true;
        } else {
          if (this.ed.mode !== 'text') this.ed.setMode('text');
          this.ed.moveTo(h.pos, e.shiftKey);
          if (!e.shiftKey) this.ed.anchor = { ...h.pos };
          this.ed.dragging = true;
        }
        this.ed.touch();
        return;
      }
      if (this.ed.styling !== id || this.ed.mode !== 'style') this.ed.drawings.selectDrawing(id);
      this.noteDrag = { id, x: e.clientX, y: e.clientY, moved: false };
      this.ed.touch();
    });
  }

  /** A drag on a drawing itself: a shape moves to what's under the mouse, an arrow bends. */
  private bodyDrag: { id: Id; x: number; y: number; moved: boolean; count: number; grab: number; lines?: { first: number; last: number; at: number }; cells?: { at: CellsLoc; grab: [number, number] } } | null = null;

  /**
   * A press on a drawing's outline: select it; a drag from there moves a shape onto
   * another word or symbol (keeping its size, held where it was grabbed) or bends an
   * arrow through the mouse. A middle press deletes it.
   */
  drawingDown(id: Id, e: MouseEvent) {
    if (e.button === 1) return this.deleteDrawing(id);
    if (e.button !== 0) return;
    this.ed.withFrame(() => {
      this.ed.menus.closeMenu();
      if (this.ed.styling !== id || this.ed.mode !== 'style') this.ed.drawings.selectDrawing(id);
      // which of the shape's pieces was grabbed: it stays under the mouse
      const m = this.ed.doc.marks.find((x) => x.id === id);
      let count = 1, grab = 0, cells: { at: CellsLoc; grab: [number, number] } | undefined;
      const on = m && this.ed.drawings.locForIds(m.at);
      // (on a block of cells: which cell of it, to move it by)
      const under = on?.k === 'cells' ? this.cellUnder(e) : null;
      if (on?.k === 'cells') {
        const b = this.ed.drawings.cellBox(on), c = under?.to ?? [b.r0, b.c0];
        cells = { at: on, grab: [Math.max(0, Math.min(b.r1 - b.r0, c[0] - b.r0)), Math.max(0, Math.min(b.c1 - b.c0, c[1] - b.c0))] };
      } else if (m) {
        const us = this.unitsOf(on!);
        count = us.length;
        let best = Infinity;
        us.forEach((u, k) => {
          const r = this.ed.rectOfIds(this.ed.drawings.anchorIds(u));
          const d = r ? Math.abs(r.x + r.w / 2 - e.clientX) : Infinity;
          if (d < best) (best = d), (grab = k);
        });
      }
      // (a brace beside whole lines: which of them it was grabbed at)
      const ls = m && this.ed.drawings.bracedLines(m);
      const lines = ls ? { first: ls[0], last: ls[1], at: Math.max(ls[0], Math.min(ls[1], this.lineAt(ls[0], e) ?? ls[0])) } : undefined;
      this.bodyDrag = { id, x: e.clientX, y: e.clientY, moved: false, count, grab, lines, cells };
      this.ed.touch();
    });
  }

  /** The line (its block) nearest the mouse, of those around `b`. */
  private lineAt(b: number, e: MouseEvent): number | undefined {
    return this.ed.drawings.resizeTargetAt({ k: 'block', b }, e.clientX, e.clientY)?.b;
  }

  /** The grid cell under the mouse (null: none, or not in a grid). */
  private cellUnder(e: MouseEvent): CellsLoc | null {
    const id = this.idAt(e.clientX, e.clientY);
    const l = id ? this.ed.drawings.locFromId(id) : null;
    return l && this.ed.drawings.cellOf(l);
  }

  /** The single targets (words, math groups) a range is made of. */
  private unitsOf(l: Loc): Loc[] {
    if (l.k === 'word') return this.ed.drawings.wordsIn(l.b).filter((w) => w.s >= l.s && w.e <= l.e);
    if (l.k === 'node') {
      const gs = groups(M.rowAt((this.ed.doc.blocks[l.b].items[l.o] as MathItem).root, l.path));
      return gs.filter(([i, j]) => i >= l.i && j <= l.j).map(([i, j]) => ({ ...l, i, j }));
    }
    return [l];
  }

  /** The targets alongside one: the words of its paragraph, the groups of its formula row. */
  private unitsAround(l: Loc): Loc[] {
    if (l.k === 'word') return this.ed.drawings.wordsIn(l.b);
    if (l.k === 'node') return groups(M.rowAt((this.ed.doc.blocks[l.b].items[l.o] as MathItem).root, l.path)).map(([i, j]) => ({ ...l, i, j }));
    return [l];
  }

  private dragBody(e: MouseEvent) {
    const bd = this.bodyDrag!;
    const m = this.ed.doc.marks.find((x) => x.id === bd.id), a = this.ed.doc.arrows.find((x) => x.id === bd.id);
    if (!m && !a) return void (this.bodyDrag = null);
    if (!bd.moved) {
      if (Math.hypot(e.clientX - bd.x, e.clientY - bd.y) < 4) return;
      bd.moved = true;
      this.ed.dragBusy = true;
      this.ed.checkpoint();
      if (m) this.ed.learned('drag-shape');
    }
    if (a) {
      const fr = this.ed.rectOfIds(a.from), tr = this.ed.rectOfIds(a.to);
      if (fr && tr) this.setCurve(a, curveThrough(fr, tr, { x: e.clientX, y: e.clientY }, { from: a.fromAt, to: a.toAt }));
      return this.ed.touch();
    }
    // a brace beside whole lines goes up and down, beside as many as before
    if (bd.lines) {
      const { first, last, at } = bd.lines, to = this.lineAt(at, e) ?? at;
      const d = Math.max(-first, Math.min(this.ed.doc.blocks.length - 1 - last, to - at));
      const l = this.ed.drawings.linesLoc(first + d, last + d);
      if (l) m!.at = this.ed.drawings.anchorIds(l);
      return this.ed.touch();
    }
    // a shape on cells of a grid goes along them, as many as before
    if (bd.cells) {
      const to = this.cellUnder(e), l = to && this.ed.drawings.moveCells(bd.cells.at, to, bd.cells.grab);
      const ids = l ? this.ed.drawings.anchorIds(l) : [];
      if (ids.length && ids.join() !== m!.at.join()) this.ed.drawings.retargetTo(m!, ids);
      return this.ed.touch();
    }
    // the shape lands on what's under the mouse, the grabbed piece there, as many pieces as before
    const id = this.idAt(e.clientX, e.clientY);
    const t = id ? this.ed.drawings.locFromId(id) : null;
    if (!t) return;
    const around = this.unitsAround(t);
    const ti = Math.max(0, around.findIndex((u) => this.ed.drawings.sameLoc(u, t)));
    const start = Math.max(0, Math.min(ti - bd.grab, around.length - bd.count));
    const end = Math.min(around.length - 1, start + bd.count - 1);
    const span = start === end ? around[start] : (this.ed.drawings.spanLoc(around[start], around[end]) ?? t);
    const ids = this.ed.drawings.anchorIds(span);
    if (ids.length && ids.join() !== m!.at.join()) this.ed.drawings.retargetTo(m!, ids);
    this.ed.touch();
  }

  /** Remove a drawing (middle-click, the toolbar's ✕). */
  deleteDrawing(id: Id) {
    this.ed.withFrame(() => {
      const ai = this.ed.doc.arrows.findIndex((x) => x.id === id), mi = this.ed.doc.marks.findIndex((x) => x.id === id);
      if (ai < 0 && mi < 0) return;
      this.ed.checkpoint();
      if (ai >= 0) this.ed.doc.arrows.splice(ai, 1);
      else this.ed.doc.marks.splice(mi, 1);
      this.ed.menus.closeMenu();
      if (this.ed.styling === id) this.ed.drawings.endDrawing();
      this.ed.touch();
    });
  }

  /** Change a shape's kind / a drawing's colour (the toolbar). */
  setMarkKind(id: Id, kind: MarkKind) {
    const m = this.ed.doc.marks.find((x) => x.id === id);
    if (!m || m.kind === kind) return;
    this.ed.withFrame(() => { this.ed.checkpoint('style'); this.ed.drawings.setKind(m, kind); this.ed.lastMarkKind = kind; this.ed.touch(); });
    // (a bare note with nothing to say yet: typed at once, as when it's made)
    if (kind === 'note' && !m.label) this.ed.noteEd.editNote();
  }

  setInk(id: Id, color: string) {
    const d = this.drawing(id);
    if (!d || (d.color ?? '') === color) return;
    this.ed.withFrame(() => { this.ed.checkpoint('style'); d.color = color || undefined; this.ed.touch(); });
  }

  /** Run one of a drawing's actions by name (the toolbar). */
  runAction(id: Id, name: string) {
    this.ed.withFrame(() => {
      if (this.ed.styling !== id || this.ed.mode !== 'style') this.ed.drawings.selectDrawing(id);
      this.ed.drawings.drawingActions(id).find((a) => a.name === name)?.run();
      this.ed.touch();
    });
  }

  /**
   * The wheel near the selected drawing (anywhere around it, its note, what it marks, its
   * toolbar): a shape's kind, an arrow's bend; with Shift, the colour. Once started it goes
   * on until the mouse moves, even if the drawing changes from under it. Elsewhere the page
   * scrolls as usual.
   */
  private wheelAcc = 0;
  /** Where a wheel gesture on a drawing started (it holds while the mouse stays there). */
  private wheelLock: { id: Id; x: number; y: number } | null = null;
  wheel(e: WheelEvent) {
    // ctrl+wheel (a trackpad's pinch, too): zoom, round the pointer
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      this.ed.setZoom(this.ed.zoom * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.006), e);
      return;
    }
    // over a selected graph, while drawing: it zooms
    if (this.ed.mode === 'sketch' && this.ed.sketch.wheelGraph(e)) return;
    if (this.ed.mode !== 'style' || !this.ed.styling) return;
    const id = this.ed.styling, lk = this.wheelLock;
    const held = !!lk && lk.id === id && Math.hypot(e.clientX - lk.x, e.clientY - lk.y) < 4;
    if (!held) {
      const z = this.drawingZone(id), o = this.ed.page?.getBoundingClientRect();
      const x = e.clientX - (o?.left ?? 0), y = e.clientY - (o?.top ?? 0), M = 28;
      const near = !!z && x > z.x - M && x < z.x + z.w + M && y > z.y - M && y < z.y + z.h + M;
      if (!near && !(e.target as Element | null)?.closest?.('.dbar')) return;
      this.wheelLock = { id, x: e.clientX, y: e.clientY };
    }
    e.preventDefault();
    const d = this.drawing(id);
    if (!d) return;
    // (Shift turns the wheel sideways in some browsers)
    const delta = e.deltaY || e.deltaX;
    // one step per notch; a touchpad's many small deltas add up to one
    this.wheelAcc += delta;
    if (Math.abs(this.wheelAcc) < 40) return;
    this.ed.learned('wheel');
    const dir = this.wheelAcc > 0 ? 1 : -1;
    this.wheelAcc = 0;
    this.ed.withFrame(() => {
      this.ed.checkpoint('style');
      if (e.shiftKey) d.color = INKS[(INKS.indexOf((d.color ?? '') as (typeof INKS)[number]) + dir + INKS.length) % INKS.length] || undefined;
      else if ('kind' in d) this.ed.drawings.setKind(d, this.ed.drawings.nextKind(d, dir));
      else d.bend = round(d.bend - 0.1 * dir * (this.ed.arrowGeos[d.id]?.dir ?? 1));
      this.ed.touch();
    });
  }

  /**
   * Where the toolbar goes (page coordinates): above the selected drawing and its note,
   * or below them when there's no room above.
   */
  /** Where the selected drawing's bar goes (page coordinates: its middle), and where the page is in the window. */
  get barAt(): { x: number; y: number; below: boolean; pageLeft: number; pageTop: number } | null {
    if (this.ed.mode !== 'style' || !this.ed.styling || this.ed.menus.menu || this.ed.dragBusy) return null;
    // (measured again when the window changes size: the page may have moved in it)
    void innerWidth.current, innerHeight.current;
    const o = this.ed.page?.getBoundingClientRect();
    const parts = this.drawingParts(this.ed.styling);
    if (!parts.length || !o) return null;
    // clear of the drawing, its note and what it marks (a brace sits under its text)
    const d = this.drawing(this.ed.styling);
    const r = union(parts)!;
    // ...and of the text, notes and shapes around it, if it can be: try further out above
    // and below, and take whichever side needed less (above when it's a tie)
    // (in a window too narrow for all its buttons, on two rows)
    const W = 'at' in (d ?? {}) ? 405 : 330, H = W > (innerWidth.current ?? W) - 16 ? 52 : 30, cx = r.x + r.w / 2;
    const around = [
      ...[...this.ed.page!.querySelectorAll('.dlabel[data-id]')].map((e) => relTo(fromDOM(e.getBoundingClientRect()), o)),
      ...Object.values(this.ed.markGeos).map((g) => g.bounds),
      ...parts.slice(2).flatMap((t) => {
        const ids = 'at' in (d ?? {}) ? (d as Mark).at : (d as Arrow).from;
        const bs = this.ed.drawings.blocksWith(ids), by = 'at' in (d ?? {}) && sideBrace((d as Mark).kind);
        // (a brace beside lines: the bar goes above the first or below the last of them)
        const blks = this.ed.withFrame(() => (by ? [bs[0] - 1, bs[0], bs[bs.length - 1], bs[bs.length - 1] + 1] : bs.slice(0, 1)).flatMap((b) => this.ed.blockEl(b) ?? []));
        return blks.length ? blks.flatMap((b) => this.ed.blockInk(b)).map((q) => relTo(q, o)).filter((q) => q.y < t.y + t.h + 40 && q.y + q.h > t.y - 40) : [];
      }),
    ];
    const clear = (y: number) => !around.some((q) => q.x < cx + W / 2 && q.x + q.w > cx - W / 2 && q.y < y + H && q.y + q.h > y);
    const fits = (top: number) => o.top + top > 34;
    let best: { y: number; below: boolean; d: number } | null = null;
    for (let d = 0; d <= 60 && !best; d += 6) {
      const up = r.y - 8 - H - d, down = r.y + r.h + 8 + d;
      if (fits(up) && clear(up)) best = { y: up + H, below: false, d };
      else if (clear(down)) best = { y: down, below: true, d };
    }
    best ??= fits(r.y - 8 - H) ? { y: r.y - 8, below: false, d: 0 } : { y: r.y + r.h + 8, below: true, d: 0 };
    // (a drawing that goes on past the top and the bottom of the screen: at the top of it)
    const v = this.ed.page!.parentElement!.getBoundingClientRect(), top = o.top + best.y - (best.below ? 0 : H);
    if ((top < v.top || top + H > v.bottom) && o.top + r.y < v.bottom - 60 && o.top + r.y + r.h > v.top + 60) best = { y: Math.max(v.top, 34) + 8 - o.top, below: true, d: 0 };
    // (kept in the window by its own width: see DrawingBar)
    return { x: cx, y: best.y, below: best.below, pageLeft: o.left, pageTop: o.top };
  }

  /**
   * The pieces of a drawing on the page (page coordinates): the drawing, its note (when it
   * has one) and what it marks (an arrow: both ends).
   */
  private drawingParts(id: Id): Rect[] {
    const r0 = this.ed.drawings.drawingRect(id), o = this.ed.page?.getBoundingClientRect();
    if (!r0 || !o) return [];
    const parts = [r0];
    const el = this.noteEl(id);
    parts.push(el ? relTo(fromDOM(el.getBoundingClientRect()), o) : r0);
    const d = this.drawing(id);
    // (a brace beside lines is clear of them already, and they may go on past the screen)
    if (d && 'at' in d && sideBrace(d.kind)) return [...parts, r0];
    for (const ids of d ? ('at' in d ? [d.at] : [d.from, d.to]) : []) {
      const t = this.ed.rectOfIds(ids);
      if (t) parts.push(relTo(t, o));
    }
    return parts;
  }

  /** All of a drawing's pieces in one box (page coordinates). */
  private drawingZone(id: Id): Rect | null {
    return union(this.drawingParts(id));
  }

  /** Double-click on a note: type in it, the caret where it was clicked. */
  noteDblClick(id: Id, e: MouseEvent) {
    if (this.ed.noteEd.note?.id === id) return; // (a double press in it selects a word: noteDown)
    const at = labelOffsetAt(e.currentTarget as Element, e.clientX, e.clientY);
    this.ed.withFrame(() => {
      if (this.ed.styling !== id || this.ed.mode !== 'style') this.ed.drawings.selectDrawing(id);
      this.ed.noteEd.editNote(at);
      this.ed.touch();
    });
  }

  /** Double-click on a drawing: type its note (a new one, or at the end of the one it has). */
  editNoteOf(id: Id) {
    this.ed.withFrame(() => {
      if (this.ed.styling !== id || this.ed.mode !== 'style') this.ed.drawings.selectDrawing(id);
      this.ed.noteEd.editNote();
      this.ed.touch();
    });
  }

  drawing(id: Id): Arrow | Mark | undefined {
    return this.ed.doc.arrows.find((x) => x.id === id) ?? this.ed.doc.marks.find((x) => x.id === id);
  }

  /** The middle of drawing `id` as laid out now (page coordinates): a note placed by hand is put at an offset from it. */
  private middle(id: Id): Pt | null {
    const g = this.ed.markGeos[id];
    return g ? { x: g.bounds.x + g.bounds.w / 2, y: g.bounds.y + g.bounds.h / 2 } : this.ed.arrowGeos[id]?.mid ?? null;
  }

  /** A note's offset from the middle of its drawing as drawn now (placed by hand or not). */
  noteOffset(id: Id): NoteAt | null {
    const d = this.drawing(id);
    if (d?.note) return { ...d.note };
    const el = this.noteEl(id), o = this.ed.page?.getBoundingClientRect(), c = this.middle(id);
    if (!el || !o || !c) return null;
    const r = el.getBoundingClientRect();
    return { dx: r.left + r.width / 2 - o.left - c.x, dy: r.top + r.height / 2 - o.top - c.y };
  }

  /**
   * The offset of the note being dragged from its drawing's middle `c` (as laid out now), kept
   * so the note stays under the pointer even when the drawing moves: once a note is placed by
   * hand the lines don't make room for it any more (unless it's set to), and its own line may
   * close up. Undefined for any other note.
   */
  heldNote(id: Id, c: Pt): NoteAt | undefined {
    const nd = this.noteDrag;
    const d = nd?.at && nd.id === id ? this.drawing(id) : undefined;
    if (!d) return;
    const note: NoteAt = { ...d.note, dx: Math.round(nd!.at!.x - c.x), dy: Math.round(nd!.at!.y - c.y) };
    if (d.note?.dx !== note.dx || d.note?.dy !== note.dy) d.note = note;
    return note;
  }

  /** A note that makes room in the text (see NoteAt) is being dragged: the lines hold still till it's let go, then make room where it is. */
  get holdingRoom(): boolean {
    return !!(this.noteDrag?.moved && this.drawing(this.noteDrag.id)?.note?.room);
  }

  /** Dragging a note: once it has moved a few pixels it is placed by hand (one undo step). */
  private dragNote(e: MouseEvent) {
    const nd = this.noteDrag!;
    if (!this.drawing(nd.id)) return void (this.noteDrag = null);
    if (!nd.moved) {
      if (Math.hypot(e.clientX - nd.x, e.clientY - nd.y) < 3) return;
      const from = this.noteOffset(nd.id), c = this.middle(nd.id);
      if (!from || !c) return void (this.noteDrag = null);
      nd.moved = true;
      nd.start = { x: c.x + from.dx, y: c.y + from.dy };
      this.ed.dragBusy = true;
      this.ed.draggedNote = nd.id;
      this.ed.checkpoint();
    }
    nd.at = { x: nd.start!.x + e.clientX - nd.x, y: nd.start!.y + e.clientY - nd.y };
    const c = this.middle(nd.id);
    if (c) this.heldNote(nd.id, c);
    this.ed.touch();
  }

  // ── drawing with the mouse ──

  /** An Alt+drag drawing: where it started, and whether it draws a shape (Alt+Shift). */
  private altDraw: { start: Loc; shape: boolean } | null = null;

  /**
   * Alt+drag from one thing to another draws an arrow; Alt+Shift+drag across a range
   * draws a shape around it (the kind drawn last). The pick highlights show it as it goes.
   */
  private beginAltDraw(e: MouseEvent): boolean {
    const id = this.idAt(e.clientX, e.clientY);
    const loc = id ? this.ed.drawings.locFromId(id) : null;
    if (!loc) return false;
    if (this.ed.noteEd.note) this.ed.noteEd.commitNote();
    if (this.ed.mode === 'style') this.ed.setMode('text');
    this.ed.styling = null;
    this.ed.menus.closeMenu();
    this.ed.drawings.noteDrawReturn();
    this.ed.anchor = null;
    this.ed.msel = null;
    this.ed.pick = e.shiftKey ? { phase: 'from', loc, purpose: this.ed.lastMarkKind } : { phase: 'to', from: loc, loc, purpose: 'arrow' };
    this.altDraw = { start: loc, shape: e.shiftKey };
    this.ed.setMode('pick');
    this.ed.touch();
    return true;
  }

  private dragAltDraw(e: MouseEvent) {
    const ad = this.altDraw!, pk = this.ed.pick;
    if (!pk) return void (this.altDraw = null);
    const id = this.idAt(e.clientX, e.clientY);
    const loc = id ? this.ed.drawings.locFromId(id) : null;
    // (a brace beside the text, dragged down over more lines: beside all of them)
    const lines = () => (loc && pk.purpose !== 'arrow' && sideBrace(pk.purpose) ? this.ed.drawings.linesLoc(ad.start.b, loc.b) : null);
    if (loc) pk.loc = ad.shape ? (this.ed.drawings.spanLoc(ad.start, loc) ?? lines() ?? ad.start) : loc;
    this.ed.touch();
  }

  private endAltDraw() {
    const ad = this.altDraw!, pk = this.ed.pick;
    this.altDraw = null;
    this.ed.learned(ad.shape ? 'alt-shift-drag' : 'alt-drag');
    if (!pk) return;
    // let go where it started: no arrow (a shape around the one thing is fine)
    if (!ad.shape && this.ed.drawings.anchorIds(pk.loc).join() === this.ed.drawings.anchorIds(ad.start).join()) {
      this.ed.drawings.endDrawing();
      return;
    }
    this.ed.withFrame(() => this.ed.drawings.pickKey('Enter'));
  }

  /** Put an arrow's middle where `curveThrough` says (no skew left over when it's in the middle). */
  private setCurve(a: Arrow, c: { bend: number; skew: number }) {
    a.bend = c.bend;
    if (Math.abs(c.skew) < 0.03) delete a.skew;
    else a.skew = c.skew;
  }

  beginHandleDrag(id: Id, part: 'from' | 'to' | 'bend') {
    const a = this.ed.doc.arrows.find((x) => x.id === id);
    if (!a) return;
    this.ed.handleDrag = { id, part };
    this.ed.dragBusy = true;
    if (part === 'bend') this.ed.checkpoint();
    else this.ed.drawings.retarget(id, part);
  }

  /** Start dragging one end of the selected shape: the other end stays where it is. */
  beginMarkResize(id: Id, end: 'start' | 'end') {
    const m = this.ed.doc.marks.find((x) => x.id === id);
    if (!m) return;
    const lines = this.ed.withFrame(() => this.ed.drawings.bracedLines(m));
    if (lines) {
      this.ed.checkpoint();
      this.ed.dragBusy = true;
      this.ed.handleDrag = { id, part: end, fixed: { k: 'block', b: lines[end === 'end' ? 0 : 1] } };
      return;
    }
    const l = this.ed.drawings.locForIds(m.at);
    if (l.k !== 'word' && l.k !== 'node' && l.k !== 'cells' && !(sideBrace(m.kind) && l.k === 'item')) return this.ed.flash("this shape can't be resized");
    this.ed.checkpoint();
    this.ed.dragBusy = true;
    this.ed.handleDrag = { id, part: end, fixed: this.ed.drawings.edgeUnit(l, end === 'end' ? 'start' : 'end') };
  }

  private dragHandle(e: MouseEvent) {
    const hd = this.ed.handleDrag!;
    if (hd.part === 'start' || hd.part === 'end') {
      const m = this.ed.doc.marks.find((x) => x.id === hd.id);
      // (a brace beside text: onto another line, it's beside whole lines)
      const line = m && hd.fixed && sideBrace(m.kind) ? this.lineAt(hd.fixed.b, e) : undefined;
      const lines = hd.fixed && line !== undefined && (hd.fixed.k === 'block' || hd.fixed.k === 'item' || line !== hd.fixed.b) ? this.ed.drawings.linesLoc(hd.fixed.b, line) : null;
      const loc = hd.fixed && !lines ? this.ed.drawings.resizeTargetAt(hd.fixed, e.clientX, e.clientY) : null;
      const span = lines ?? (loc && hd.fixed ? this.ed.drawings.spanLoc(hd.fixed, loc) : null);
      if (m && span) {
        const ids = this.ed.drawings.anchorIds(span);
        if (ids.join() !== m.at.join()) this.ed.drawings.retargetTo(m, ids);
      }
      this.ed.touch();
      return;
    }
    const a = this.ed.doc.arrows.find((x) => x.id === hd.id);
    if (!a || !this.ed.page) return;
    if (hd.part === 'bend') {
      const fr = this.ed.rectOfIds(a.from), tr = this.ed.rectOfIds(a.to);
      if (fr && tr) this.setCurve(a, curveThrough(fr, tr, { x: e.clientX, y: e.clientY }, { from: a.fromAt, to: a.toAt }));
    } else if (this.ed.pick) {
      const id = this.idAt(e.clientX, e.clientY);
      const loc = id ? this.ed.drawings.locFromId(id) : null;
      if (loc) this.ed.pick.loc = loc;
      // where on that target it would attach (shown in the preview, kept on drop)
      const r = this.ed.rectOfIds(this.ed.drawings.anchorIds(this.ed.pick.loc));
      this.ed.dragEnd = { at: r ? attachAt({ x: r.x - 3, y: r.y - 3, w: r.w + 6, h: r.h + 6 }, { x: e.clientX, y: e.clientY }) : undefined };
    }
    this.ed.touch();
  }

  // ── a table's columns and rows, as wide and as tall as they're dragged ──

  /**
   * A table's line pressed: moved a little way, it's dragged (one undo step); double-clicked,
   * the columns (or row) beside it fit their text again. Pressed and let go, nothing changes.
   */
  private startTableDrag(e: MouseEvent, edge: NonNullable<ReturnType<PointerInput['tableEdge']>>) {
    this.ed.learned('table-drag');
    if (e.detail === 2) {
      this.ed.checkpoint('style');
      if (edge.kind === 'col') this.ed.tables.setColumnWidth(edge.head, edge.c, null);
      else this.ed.tables.setRowHeight(edge.b, null);
      this.ed.flash(edge.kind === 'col' ? 'the column fits its text' : 'the row fits its text');
      return this.ed.touch();
    }
    if (edge.kind === 'row') this.rowDrag = { b: edge.b, y: e.clientY, h: edge.size, go: false };
    else this.colDrag = { head: edge.head, c: edge.c, x: e.clientX, shift: e.shiftKey, w: 0, next: 0, k: 1, room: 0, go: false };
  }

  /** A line between columns starts to move: every column is given the width it's shown at first, and how far the line can go. */
  private beginColumnDrag(cd: NonNullable<PointerInput['colDrag']>) {
    const g = this.ed.tables.grid(cd.head)!.g, shown = this.ed.tables.shownWidths(cd.head, g);
    this.ed.tables.fixWidths(cd.head);
    // (from the widths the columns have, so the line moves only as far as the pointer; from
    // the widths shown when the page is too narrow for them, so the line still follows it)
    const set = this.ed.doc.blocks[cd.head].widths ?? [];
    const width = (c: number) => (set[c] && Math.abs(set[c] - shown[c]) < 1 ? set[c] : shown[c]);
    // (the column after it narrower as it widens, the table as wide; shift held, or the
    // table's right edge: the table wider, and a table in the middle of the page twice as
    // much, as it grows on both sides)
    cd.w = width(cd.c);
    cd.next = !cd.shift && cd.c + 1 < g.cols ? width(cd.c + 1) : 0;
    cd.k = !cd.next && this.ed.doc.blocks[cd.head].align === 'center' ? 2 : 1;
    // (the page's room less what the widths just set (rounded up) add, not yet shown)
    cd.room = Math.max(0, this.ed.tables.room(cd.head) - shown.reduce((a, w, c) => a + Math.max(0, (set[c] ?? w) - w), 0));
  }

  /** The pointer moved while a table's line is pressed: the columns (or row) beside it follow it. */
  private moveTableDrag(e: MouseEvent): boolean {
    const cd = this.colDrag, rd = this.rowDrag, drag = cd ?? rd;
    // (a press that wobbles a pixel or two isn't a drag yet: the line stays where it is)
    if (drag && !drag.go) {
      if (Math.abs(cd ? e.clientX - cd.x : e.clientY - rd!.y) < 3) return true;
      drag.go = true;
      this.ed.checkpoint('style');
      if (cd) this.beginColumnDrag(cd);
    }
    if (cd)
      this.ed.withFrame(() => {
        // (neither column narrower than a little, the table no wider than the page)
        let d = ((e.clientX - cd.x) * cd.k) / (this.ed.zoom || 1);
        d = Math.max(MIN_COLUMN - cd.w, Math.min(cd.next ? cd.next - MIN_COLUMN : cd.room, d));
        this.ed.tables.setColumnWidth(cd.head, cd.c, cd.w + d);
        if (cd.next) this.ed.tables.setColumnWidth(cd.head, cd.c + 1, cd.next - d);
        this.ed.touch();
      });
    else if (rd) this.ed.withFrame(() => (this.ed.tables.setRowHeight(rd.b, rd.h + (e.clientY - rd.y) / (this.ed.zoom || 1)), this.ed.touch()));
    return !!(cd || rd);
  }

  /**
   * A pen pressed on a table's line drags it, as the mouse does, even when the pen draws (as
   * an image's corner takes it too). Fingers scroll the page instead.
   */
  penOnTableLine(e: PointerEvent): boolean {
    const edge = e.button === 0 && this.ed.mode === 'text' ? this.tableEdge(e, 4) : null;
    if (!edge) return false;
    this.startTableDrag(e, edge);
    const id = e.pointerId;
    const move = (m: PointerEvent) => m.pointerId === id && this.moveTableDrag(m);
    const up = (m: PointerEvent) => {
      if (m.pointerId !== id) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      this.endTableDrag();
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    return true;
  }

  /** A table's line let go: the drag saved, if it moved. */
  private endTableDrag() {
    const drag = this.colDrag ?? this.rowDrag;
    this.colDrag = this.rowDrag = null;
    if (drag?.go) this.ed.changed(), this.ed.touch();
  }

  /**
   * A line between columns pressed: its table's header, the column before it, where it was
   * pressed, with shift or not, whether it has moved yet; once it has, how wide the column was
   * and the next (0: left as it is), how much wider for each pixel moved, and how much wider
   * the table can be.
   */
  private colDrag: { head: number; c: number; x: number; shift: boolean; w: number; next: number; k: number; room: number; go: boolean } | null = null;
  /** A line under a row pressed: the row, where it was pressed, how tall the row was, and whether it has moved yet. */
  private rowDrag: { b: number; y: number; h: number; go: boolean } | null = null;
  /**
   * The line of a table under the pointer (within a few pixels), if any: one down between
   * columns (the column before it, by its table's header), or one across under a row (that
   * row, and how tall it is).
   */
  private tableEdge(e: MouseEvent, near = 3): { kind: 'col'; head: number; c: number } | { kind: 'row'; head: number; b: number; size: number } | null {
    const td = (e.target as Element | null)?.closest?.('.ntable .td') as HTMLElement | null;
    if (!td) return null;
    const id = (td.closest('[data-bid]') as HTMLElement | null)?.dataset.bid, b = this.ed.doc.blocks.findIndex((x) => x.id === id);
    const t = b < 0 ? null : this.ed.tables.grid(b);
    if (!t) return null;
    const r = td.getBoundingClientRect(), m = cellRegion(t.g, t.i, +td.dataset.c!);
    if (Math.abs(e.clientX - r.right) <= near) return { kind: 'col', head: t.head, c: m.c1 };
    if (Math.abs(e.clientX - r.left) <= near && m.c0 > 0) return { kind: 'col', head: t.head, c: m.c0 - 1 };
    const row = (i: number) => {
      const rb = t.g.rows[i], el = this.ed.withFrame(() => this.ed.blockEl(rb));
      return { kind: 'row' as const, head: t.head, b: rb, size: (el?.getBoundingClientRect().height ?? 24) / (this.ed.zoom || 1) };
    };
    if (Math.abs(e.clientY - r.bottom) <= near) return row(m.i1);
    if (Math.abs(e.clientY - r.top) <= near && m.i0 > 0) return row(m.i0 - 1);
    return null;
  }

  mouseMove(e: MouseEvent) {
    const lk = this.wheelLock;
    if (lk && Math.hypot(e.clientX - lk.x, e.clientY - lk.y) >= 4) this.wheelLock = null;
    if (this.moveTableDrag(e)) return;
    // (over a table's line: the pointer says it can be dragged)
    if (!this.ed.dragging && e.buttons === 0) {
      const edge = this.ed.mode === 'text' ? this.tableEdge(e) : null;
      this.ed.page?.classList.toggle('colresize', edge?.kind === 'col');
      this.ed.page?.classList.toggle('rowresize', edge?.kind === 'row');
    }
    if (!this.ed.handleDrag && !this.ed.dragging && !this.noteDrag && !this.altDraw && !this.bodyDrag) return;
    this.ed.withFrame(() => this.mouseMoveInner(e));
  }

  private mouseMoveInner(e: MouseEvent) {
    if (this.ed.handleDrag) return this.dragHandle(e);
    if (this.noteDrag) return this.dragNote(e);
    if (this.altDraw) return this.dragAltDraw(e);
    if (this.bodyDrag) return this.dragBody(e);
    if (!this.ed.dragging) return;
    const h = this.ed.b === NOTE_B ? this.ed.noteEd.noteHit(e.clientX, e.clientY) : this.hitTest(e.clientX, e.clientY);
    if (!h) return;
    if (!h.math && this.ed.b !== NOTE_B) h.pos = this.ed.tables.snapClick(h.pos, e.clientX, e.clientY);
    const md = this.mathDrag;
    if (md) {
      if (h.math && h.pos.b === md.b && h.pos.o === md.o) {
        // still inside the formula: select inside it
        this.dragMathSel(md.from, this.mathPos(h.math));
        this.ed.touch();
        return;
      }
      // out of it: select text, the formula as a whole
      this.mathDrag = null;
      this.ed.msel = null;
      const forward = cmpPos(h.pos, md) > 0;
      this.ed.anchor = { b: md.b, o: forward ? md.o : md.o + 1 };
      this.ed.setMode('text');
    }
    // Dragging over math selects the whole item.
    const forward = !this.ed.anchor || cmpPos(h.pos, this.ed.anchor) >= 0;
    const p = h.math ? { b: h.pos.b, o: h.pos.o + (forward ? 1 : 0) } : h.pos;
    this.ed.b = p.b;
    this.ed.o = p.o;
    this.ed.touch();
  }

  mouseUp() {
    this.endTableDrag();
    if (this.altDraw) this.endAltDraw();
    // (a pause in the drag may have saved it partway)
    if (this.noteDrag?.moved || this.bodyDrag?.moved || (this.ed.handleDrag && !this.ed.pick)) this.ed.changed(), this.ed.touch();
    if (this.ed.anchor && this.ed.anchor.b === this.ed.b && this.ed.anchor.o === this.ed.o) this.ed.anchor = null;
    this.ed.dragging = false;
    this.mathDrag = null;
    this.noteDrag = null;
    this.ed.draggedNote = null;
    this.bodyDrag = null;
    this.ed.dragBusy = false;
    const hd = this.ed.handleDrag;
    this.ed.handleDrag = null;
    const drop = this.ed.dragEnd;
    this.ed.dragEnd = null;
    if (hd && hd.part !== 'bend' && this.ed.pick?.edit) {
      this.ed.drawings.finishRetarget(this.ed.pick.edit, this.ed.drawings.anchorIds(this.ed.pick.loc), drop ?? undefined);
      // dropped somewhere invalid: keep the arrow as it was
      if (this.ed.pick) (this.ed.pick = null), this.ed.drawings.selectDrawing(hd.id);
    }
  }
}
