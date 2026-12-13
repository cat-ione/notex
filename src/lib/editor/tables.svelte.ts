// Tables: rows of cells between wall characters (see tables.ts), as the editor types in them,
// moves through them and changes them, as a word processor does (see tablegrid.ts). Part of the
// Editor (see editor.svelte.ts).

import { inlineItems } from '../paste';
import { blockElements, cellRegion, cellSpans, emptyRow, findTables, isSeparator, isWall, markdownCells, MIN_COLUMN, rowGroup, rowItems, rowLike, structureTables, tableBlocks, tableGrid, tableRowAt, wall, type Grid } from '../tables';
import { addColumns, addRows, expandRect, mergeCells, removeColumn, removeRow, setEdges, setLook, shadeCells, splitCell, type Rect, type Sides } from '../tablegrid';
import { MORE_HIGHLIGHTS } from '../textcolour';
import * as C from '../config';
import { block, chars, EDGES, type CellLook, type Doc, type Edge, spliceItems, appendItems } from '../model';
import type { Editor } from '../editor.svelte';
import { type Pos, NOTE_B, cmpPos, plainText } from './shared';

/** What the table commands do (see TABLE_ACTIONS). */
export type TableWhat =
  | 'row^' | 'row+' | 'row-' | 'col<' | 'col+' | 'col-' | 'left' | 'center' | 'right' | 'table-'
  | 'v-top' | 'v-middle' | 'v-bottom' | 'lines' | 'merge' | 'split' | 'even' | 'fit';

/** The shades a cell can have, by name (the text highlight's colours). */
export const SHADES: [string, string][] = MORE_HIGHLIGHTS.map((c, k) => [c, ['yellow', 'orange', 'green', 'cyan', 'pink', 'lavender'][k] ?? c]);
/** How each style of line is named. */
export const EDGE_NAME: Record<Edge, string> = { none: 'no line', thin: 'thin', thick: 'thick', double: 'double', dashed: 'dashed', dotted: 'dotted' };

export class Tables {
  constructor(private ed: Editor) {}

  /** The table bar opened (with the caret in a table): see TableBar. Cells selected open it too. */
  barOpen = $state(false);
  /** The style lines are drawn in, from the table bar or \linestyle. */
  lineStyle = $state<Edge>('thick');

  // ── tables (row blocks with cell walls, see tables.ts) ──

  /** The table row a block is, if it is one. */
  tableRow(b = this.ed.b) {
    return tableRowAt(this.ed.doc.blocks, b);
  }

  /** The table block `b` is a row of, as a grid, and which of its rows `b` is (null: not a row). */
  grid(b = this.ed.b): { head: number; g: Grid; i: number } | null {
    const row = this.tableRow(b);
    if (!row) return null;
    const g = tableGrid(this.ed.doc.blocks, row.table);
    return { head: row.table, g, i: g.rows.indexOf(b) };
  }

  /** A row's cells, [start, end) between its walls (null: not a row). */
  cellSpans(b: number): [number, number][] | null {
    const blk = this.ed.doc.blocks[b];
    return blk?.kind === 'tr' ? cellSpans(blk.items) : null;
  }

  /** Which cell of row `b` position `o` is in (-1: none). */
  cellAt(b: number, o: number): number {
    return this.cellSpans(b)?.findIndex(([s, e]) => o >= s && o <= e) ?? -1;
  }

  /** How many columns a table has: its header's cells. */
  private columns(table: number) {
    return Math.max(1, this.cellSpans(table)?.length ?? 0);
  }

  /** Select a cell's contents (typing replaces them), or put the caret in an empty one. */
  private toCell(b: number, [s, e]: [number, number]) {
    this.ed.b = b;
    this.ed.o = e;
    this.ed.anchor = s < e ? { b, o: s } : null;
  }

  /** Where a grid place's cell is in the note: [start, end) of row block `b`. */
  private span(t: { g: Grid }, i: number, c: number): { b: number; s: number; e: number } {
    const b = t.g.rows[i], [s, e] = cellSpans(this.ed.doc.blocks[b].items)[c] ?? [0, 0];
    return { b, s, e };
  }

  /**
   * The next cell after place (i, c) in reading order (`dir` -1: the one before), skipping the
   * places a merge takes in (and the rest of the merge (i, c) is in); null past the table's end.
   */
  private cellAfter(t: { g: Grid }, i: number, c: number, dir: 1 | -1): [number, number] | null {
    const { g } = t, here = g.owner[i]?.[c] ?? [i, c];
    for (let k = i * g.cols + c + dir; k >= 0 && k < g.rows.length * g.cols; k += dir) {
      const ki = Math.floor(k / g.cols), kc = k % g.cols, o = g.owner[ki][kc];
      if (o[0] === ki && o[1] === kc && (ki !== here[0] || kc !== here[1])) return [ki, kc];
    }
    return null;
  }

  /**
   * A position in a row moved into a cell: only before the first wall and after the last
   * are outside one; forward (`dir` 1) that's the next cell or line, back (-1) the
   * previous, and (0) the nearer. A cell a merge takes in isn't one to be in: from it, on to
   * the next cell there is (back, the one before), or (0) into the merge.
   */
  private snapPos(pos: Pos, dir: -1 | 0 | 1 = 0): Pos {
    if (pos.b === NOTE_B) return pos;
    const spans = this.cellSpans(pos.b);
    if (!spans?.length) return pos;
    const c = spans.findIndex(([s, e]) => pos.o >= s && pos.o <= e);
    if (c >= 0) {
      const t = this.grid(pos.b), o = t?.g.owner[t.i]?.[c];
      if (!t || !o || (o[0] === t.i && o[1] === c)) return pos;
      if (dir === 0) {
        const at = this.span(t, o[0], o[1]);
        return { b: at.b, o: at.e };
      }
      const next = this.cellAfter(t, t.i, c, dir);
      if (next) {
        const at = this.span(t, ...next);
        return { b: at.b, o: dir > 0 ? at.s : at.e };
      }
      // (past the table's end: the line after it, or before it)
      const out = dir > 0 ? t.g.rows[t.g.rows.length - 1] + 1 : t.head - 1;
      if (out >= 0 && out < this.ed.doc.blocks.length) return this.snapPos({ b: out, o: dir > 0 ? 0 : this.ed.doc.blocks[out].items.length }, dir);
      return this.snapPos(pos, 0);
    }
    const atStart = pos.o < spans[0][0];
    if (dir === 0 || (dir > 0 && atStart) || (dir < 0 && !atStart)) return this.snapPos({ b: pos.b, o: atStart ? spans[0][0] : spans[spans.length - 1][1] }, dir);
    const b = pos.b + dir;
    if (b < 0 || b >= this.ed.doc.blocks.length) return this.snapPos({ b: pos.b, o: dir > 0 ? spans[spans.length - 1][1] : spans[0][0] }, 0);
    return this.snapPos({ b, o: dir > 0 ? 0 : this.ed.doc.blocks[b].items.length }, dir);
  }

  /** A click in a row: into the cell under the pointer (its nearer end when beside its text). */
  snapClick(pos: Pos, x: number, y: number): Pos {
    const spans = this.cellSpans(pos.b);
    if (!spans) return pos;
    const td = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest('.td') as HTMLElement | null;
    const c = td ? Number(td.dataset.c) : -1;
    const tb = td?.closest('.block')?.getAttribute('data-nx');
    // (a merged cell: the row it starts in, which may not be the one under the pointer)
    const b = tb ? this.ed.doc.blocks.findIndex((x) => x.id === tb) : -1;
    if (c >= 0 && b >= 0 && this.cellSpans(b)?.[c]) {
      const [s, e] = this.cellSpans(b)![c];
      if (b === pos.b && pos.o >= s && pos.o <= e) return pos;
      return { b, o: b !== pos.b ? e : pos.o < s ? s : e };
    }
    return this.snapPos(pos);
  }

  /** After a key: the caret in a cell (the direction the key went). */
  afterTableKey(k: string) {
    const dir = /(Right|End|Tab|Down|PageDown)$/.test(k) && !/S-Tab$/.test(k) ? 1 : /(Left|Home|Backspace|Up|PageUp)$/.test(k) || /S-Tab$/.test(k) ? -1 : 0;
    const p = this.snapPos({ b: this.ed.b, o: this.ed.o }, /(Up|Down|PageUp|PageDown)$/.test(k) ? 0 : dir);
    this.ed.b = p.b;
    this.ed.o = p.o;
    if (this.ed.anchor) this.ed.anchor = this.snapPos(this.ed.anchor);
  }

  /** When the tables were last looked over: the edits by then, and the note. */
  private tablesAt: { edits: number; doc: Doc | null } = { edits: -1, doc: null };

  /**
   * After an edit, every table whole: walls at both ends of each row, the first row of a
   * table its header, a row with fewer cells than the header given empty ones. And the
   * caret in a cell.
   */
  tidyTables() {
    if (this.ed.edits !== this.tablesAt.edits || this.ed.doc !== this.tablesAt.doc) {
      const blocks = this.ed.doc.blocks;
      for (let b = 0; b < blocks.length; b++) {
        const blk = blocks[b];
        if (blk.kind !== 'tr') continue;
        if (!isWall(blk.items[0])) spliceItems(blk, 0, 0, [wall()]);
        if (blk.items.length < 2 || !isWall(blk.items[blk.items.length - 1])) appendItems(blk, [wall()]);
        if (blocks[b - 1]?.kind !== 'tr' && !blk.head) blk.head = true;
        if (blk.head) {
          const n = cellSpans(blk.items).length;
          if ((blk.aligns?.length ?? 0) !== n) blk.aligns = Array.from({ length: n }, (_, c) => blk.aligns?.[c] ?? null);
        } else {
          const t = this.tableRow(b);
          const want = t ? this.columns(t.table) : 0;
          const have = cellSpans(blk.items).length;
          if (have < want) appendItems(blk, Array.from({ length: want - have }, () => wall()));
        }
      }
      this.tablesAt = { edits: this.ed.edits, doc: this.ed.doc };
    }
    // (the table bar: closed once the caret's out of the table)
    if (this.barOpen && !this.tableRow()) this.barOpen = false;
    if (this.ed.mode === 'text' && !this.ed.noteEd.note) {
      const p = this.snapPos({ b: this.ed.b, o: this.ed.o });
      this.ed.b = p.b;
      this.ed.o = p.o;
      if (this.ed.anchor) this.ed.anchor = this.snapPos(this.ed.anchor);
    }
  }

  /**
   * Backspace at the start of the line after a table, delete at the end of the line before
   * one: an empty line goes, a line with text stays as it is (it isn't joined to a row).
   */
  tableEdgeKey(k: string): boolean {
    if (this.ed.selection || this.tableRow()) return false;
    const blk = this.ed.blk;
    if ((k === 'Backspace' || k === 'C-Backspace') && this.ed.o === 0 && this.tableRow(this.ed.b - 1)) {
      if (!blk.items.length) {
        this.ed.checkpoint();
        this.ed.doc.blocks.splice(this.ed.b, 1);
      }
      const p = this.snapPos({ b: this.ed.b - 1, o: this.ed.doc.blocks[this.ed.b - 1].items.length }, -1);
      this.ed.b = p.b;
      this.ed.o = p.o;
      return true;
    }
    if ((k === 'Delete' || k === 'C-Delete') && this.ed.o === blk.items.length && this.tableRow(this.ed.b + 1)) {
      if (!blk.items.length) {
        this.ed.checkpoint();
        this.ed.doc.blocks.splice(this.ed.b, 1);
        this.ed.o = this.snapPos({ b: this.ed.b, o: 0 }, 1).o;
      }
      return true;
    }
    return false;
  }

  /**
   * ↑ or ↓ from the cell at (b, o) into the table's row above or below it (past a merge it's
   * in), at `gx` across: the cell there, as [row block, column]; a position, out of the table
   * past a merge reaching its edge; null when the move isn't from one row to another.
   */
  cellBeyond(b: number, o: number, dir: 1 | -1, gx: number): [number, number] | Pos | null {
    const t = this.grid(b), c = this.cellAt(b, o);
    if (!t || c < 0) return null;
    const m = cellRegion(t.g, t.i, c), i = dir > 0 ? m.i1 + 1 : m.i0 - 1;
    if (i < 0 || i >= t.g.rows.length) {
      if (m.i0 === m.i1) return null;
      const out = dir > 0 ? t.g.rows[t.g.rows.length - 1] + 1 : t.head - 1;
      return out >= 0 && out < this.ed.doc.blocks.length ? { b: out, o: dir > 0 ? 0 : this.ed.doc.blocks[out].items.length } : null;
    }
    // the cell in that row under the goal (each of its places' cells, by where they are on the
    // page), the goal kept within the caret's own cell (at its end, the caret is where the next
    // cell starts)
    const els = this.ed.page ? blockElements(this.ed.page) : [];
    const own = els[b]?.querySelector(`:scope > .td[data-c="${c}"]`)?.getBoundingClientRect();
    if (own) gx = Math.max(own.left + 1, Math.min(own.right - 1, gx));
    let best: [number, number] | null = null, bestD = Infinity;
    for (let k = 0; k < t.g.cols; k++) {
      const [oi, oc] = t.g.owner[i][k];
      const td = els[t.g.rows[oi]]?.querySelector(`:scope > .td[data-c="${oc}"]`);
      const r = td?.getBoundingClientRect();
      const d = !r ? Infinity : gx < r.left ? r.left - gx : gx > r.right ? gx - r.right : 0;
      if (d < bestD) (best = [t.g.rows[oi], oc]), (bestD = d);
    }
    return best ?? [t.g.rows[t.g.owner[i][c][0]], t.g.owner[i][c][1]];
  }

  /** Keys that work differently in a table cell (false: not in one, or nothing different). */
  tableKey(k: string): boolean {
    const spans = this.cellSpans(this.ed.b);
    if (!spans) return false;
    const c = spans.findIndex(([s, e]) => this.ed.o >= s && this.ed.o <= e);
    if (c < 0) return false;
    const [s, e] = spans[c];
    const sel = this.ed.selection;
    const t = this.grid()!;
    // (this row's cells that are cells: not taken into a merge)
    const own = spans.map((_, k) => t.g.owner[t.i]?.[k]?.[0] === t.i && t.g.owner[t.i]?.[k]?.[1] === k);
    switch (k) {
      // a cell's own start and end; there already, the row's (its first cell's start, its last's end)
      case 'Home': case 'End': case 'S-Home': case 'S-End': {
        if (k.startsWith('S-')) this.ed.anchor ??= { b: this.ed.b, o: this.ed.o };
        else this.ed.anchor = null;
        const home = k.endsWith('Home');
        const first = spans[Math.max(0, own.indexOf(true))], last = spans[Math.max(0, own.lastIndexOf(true))];
        this.ed.o = home ? (this.ed.o === s ? first[0] : s) : this.ed.o === e ? last[1] : e;
        this.ed.goalX = null;
        return true;
      }
      // out of the table at the end of the note: ↓ from its last row (→ from its last cell's
      // end) makes a line under it to go on in
      case 'Down': case 'Right': {
        const last = t.g.rows[t.g.rows.length - 1] === this.ed.doc.blocks.length - 1 && cellRegion(t.g, t.i, c).i1 === t.g.rows.length - 1;
        if (!last || (k === 'Right' && (this.ed.o !== e || this.cellAfter(t, t.i, c, 1))) || sel) return false;
        this.ed.checkpoint();
        this.ed.doc.blocks.push(block());
        this.ed.b = this.ed.doc.blocks.length - 1;
        this.ed.o = 0;
        this.ed.goalX = null;
        return true;
      }
      // a word at a time, within the cell: at its end (or start), on to the next cell (or
      // the one before); selecting, it stops there, rather than taking the cells after it
      case 'C-Right': case 'C-S-Right': case 'C-Left': case 'C-S-Left': {
        const dir = k.endsWith('Right') ? 1 : -1, shift = k.includes('S-');
        const edge = dir > 0 ? e : s;
        if (this.ed.o === edge) {
          if (shift) return true;
          let n = c + dir;
          while (n >= 0 && n < spans.length && !own[n]) n += dir;
          const next = spans[n];
          if (!next) return false;
          this.ed.moveTo({ b: this.ed.b, o: dir > 0 ? next[0] : next[1] }, false);
          return true;
        }
        const p = this.ed.typing.wordPos(dir);
        this.ed.moveTo({ b: this.ed.b, o: p.b !== this.ed.b ? edge : dir > 0 ? Math.min(e, p.o) : Math.max(s, p.o) }, shift);
        return true;
      }
      // the walls stay: at a cell's start backspace does nothing (an empty last row goes)
      case 'Backspace': case 'C-Backspace': {
        if (sel) return false;
        if (this.ed.o > s) {
          if (k === 'Backspace') return false;
          const p = this.ed.typing.wordPos(-1);
          const to = p.b === this.ed.b ? Math.max(s, p.o) : s;
          this.ed.checkpoint();
          spliceItems(this.ed.blk, to, this.ed.o - to);
          this.ed.o = to;
          return true;
        }
        const row = this.tableRow()!;
        const merged = (this.ed.blk.cells ?? []).some((x) => x?.down) || own.some((x) => !x);
        if (c === own.indexOf(true) && row.role === 'body' && row.last && !merged && spans.every(([a, z]) => a === z)) {
          this.ed.checkpoint();
          this.ed.doc.blocks.splice(this.ed.b, 1);
          this.ed.b--;
          const cs = this.cellSpans(this.ed.b)!;
          this.ed.o = cs[cs.length - 1][1];
          this.ed.o = this.snapPos({ b: this.ed.b, o: this.ed.o }, -1).o;
        }
        return true;
      }
      case 'Delete': case 'C-Delete': {
        if (sel) return false;
        if (this.ed.o < e) {
          if (k === 'Delete') return false;
          const p = this.ed.typing.wordPos(1);
          const to = p.b === this.ed.b ? Math.min(e, p.o) : e;
          this.ed.checkpoint();
          spliceItems(this.ed.blk, this.ed.o, to - this.ed.o);
          return true;
        }
        return true;
      }
      // (the table bar open: esc closes it)
      case 'Escape': {
        if (!this.barOpen) return false;
        this.barOpen = false;
        this.ed.anchor = null;
        return true;
      }
      // the column narrower or wider, the row shorter or taller
      case 'A-Left': case 'A-Right': this.columnWider(k === 'A-Right' ? 1 : -1); return true;
      case 'A-S-Up': case 'A-S-Down': this.rowTaller(k === 'A-S-Down' ? 1 : -1); return true;
    }
    return false;
  }

  /** Tab / shift+tab in a table: the next / previous cell; past the last cell, a new row. */
  tableTab(dir: 1 | -1): boolean {
    const t = this.grid();
    if (!t) return false;
    const pos = this.ed.selection ? this.ed.selection.s : { b: this.ed.b, o: this.ed.o };
    const c = Math.max(0, this.cellAt(pos.b, pos.o)), i = t.g.rows.indexOf(pos.b);
    const next = this.cellAfter(t, i, c, dir);
    if (next) {
      const at = this.span(t, ...next);
      return this.toCell(at.b, [at.s, at.e]), true;
    }
    if (dir > 0) {
      this.ed.checkpoint();
      addRows(this.ed.doc.blocks, t.head, t.g.rows.length, 1);
      const b = t.g.rows[t.g.rows.length - 1] + 1;
      this.toCell(b, this.cellSpans(b)![0]);
      this.forgetTable(t.head);
    }
    return true;
  }

  /**
   * Enter in a table: a new row under this one, always (empty rows stay: it's a table, not a
   * list). Out of it is ↓ from its last row (see tableKey).
   */
  tableEnter(): boolean {
    const t = this.grid();
    if (!t) return false;
    addRows(this.ed.doc.blocks, t.head, t.i + 1, 1);
    this.forgetTable(t.head);
    this.ed.tip('table-bar', 'the ⊞ at a table’s corner opens its bar: lines, shading, rows and columns', 3);
    // (its first cell: one a merge from above takes in, the next there is)
    const p = this.snapPos({ b: t.g.rows[t.i] + 1, o: this.cellSpans(t.g.rows[t.i] + 1)![0][0] }, 1);
    this.ed.b = p.b;
    this.ed.o = p.o;
    return true;
  }

  /** Enter after a markdown table's header and separator typed out: they become a table. */
  typedTable(): boolean {
    const blk = this.ed.blk, prev = this.ed.doc.blocks[this.ed.b - 1];
    if (blk.kind !== 'p' || prev?.kind !== 'p' || !isSeparator(plainText(blk.items)) || !rowLike(plainText(prev.items))) return false;
    const [head] = structureTables([prev, blk]);
    if (head?.kind !== 'tr') return false;
    this.ed.doc.blocks.splice(this.ed.b - 1, 2, head, emptyRow(cellSpans(head.items).length));
    this.ed.b = this.ed.b;
    this.ed.o = this.cellSpans(this.ed.b)![0][0];
    this.ed.anchor = null;
    return true;
  }

  /** A table to start from (\table, the toolbar): two columns, the first header selected. */
  insertTable() {
    if (this.ed.mode !== 'text' || this.ed.noteEd.note) return;
    this.ed.checkpoint();
    this.ed.anchor = null;
    const head = block(rowItems([chars('column'), chars('column')]), 'tr');
    head.head = true;
    head.aligns = [null, null];
    const here = this.ed.blk;
    const at = here.kind === 'p' && !here.items.length ? this.ed.b : this.ed.b + 1;
    this.ed.doc.blocks.splice(at, at === this.ed.b ? 1 : 0, head, emptyRow(2));
    this.toCell(at, this.cellSpans(at)![0]);
  }

  /**
   * The cells a selection covers, as in a word processor: from one cell of a table to
   * another, every cell in between (rows by columns), and the whole of any merge it touches.
   * Null: not across cells of a table.
   */
  get cellSelection(): { table: number; rows: [number, number]; cols: [number, number] } | null {
    const r = this.ed.selection;
    if (!r) return null;
    const a = this.tableRow(r.s.b), z = this.tableRow(r.e.b);
    if (!a || !z || a.table !== z.table) return null;
    const ca = this.cellAt(r.s.b, r.s.o), cz = this.cellAt(r.e.b, r.e.o);
    if (r.s.b === r.e.b && ca === cz) return null;
    const g = tableGrid(this.ed.doc.blocks, a.table);
    const x = expandRect(g, { i0: g.rows.indexOf(r.s.b), i1: g.rows.indexOf(r.e.b), c0: Math.min(ca, cz), c1: Math.max(ca, cz) });
    return { table: a.table, rows: [g.rows[x.i0], g.rows[x.i1]], cols: [x.c0, x.c1] };
  }

  /** The cells a table command acts on: those selected, else the caret's (all of its merge), in the grid. */
  rect(): (Rect & { head: number; g: Grid }) | null {
    const t = this.grid();
    if (!t) return null;
    const cs = this.cellSelection;
    if (cs) return { head: t.head, g: t.g, i0: t.g.rows.indexOf(cs.rows[0]), i1: t.g.rows.indexOf(cs.rows[1]), c0: cs.cols[0], c1: cs.cols[1] };
    const c = Math.max(0, this.cellAt(this.ed.b, this.ed.o));
    return { head: t.head, g: t.g, ...cellRegion(t.g, t.i, c) };
  }

  /** After a change to a table: each of its rows' undo copy is stale (see forgetBlock). */
  private forgetTable(head: number) {
    for (const b of tableBlocks(this.ed.doc.blocks, head)) this.ed.forgetBlock(this.ed.doc.blocks[b]);
  }

  /** The caret into the cell at grid place (i, c) of the table at `head`: at its start, nothing selected. */
  private caretTo(head: number, i: number, c: number) {
    const g = tableGrid(this.ed.doc.blocks, head);
    i = Math.max(0, Math.min(i, g.rows.length - 1));
    c = Math.max(0, Math.min(c, g.cols - 1));
    const [oi, oc] = g.owner[i][c];
    const at = this.span({ g }, oi, oc);
    this.ed.anchor = null;
    this.ed.b = at.b;
    this.ed.o = at.s;
  }

  /** Cells' own looks: where their text sits, merged or split (see CellLook). */
  cellCommand(what: 'v-top' | 'v-middle' | 'v-bottom' | 'merge' | 'split') {
    const r = this.rect();
    if (!r) return this.ed.flash('not in a table');
    const blocks = this.ed.doc.blocks;
    if (what.startsWith('v-')) {
      this.ed.checkpoint();
      // (in the middle: as a table's cells usually have it)
      const v = what.slice(2) as CellLook['v'];
      const owners: [number, number][] = [];
      for (let i = r.i0; i <= r.i1; i++) for (let c = r.c0; c <= r.c1; c++) if (r.g.owner[i][c][0] === i && r.g.owner[i][c][1] === c) owners.push([r.g.rows[i], c]);
      for (const [b, c] of owners) setLook(blocks[b], c, { v: v === 'middle' ? undefined : v });
      this.forgetTable(r.head);
      return this.ed.flash(`text at the ${v} of the cell${owners.length > 1 ? 's' : ''}`);
    }
    if (what === 'split') {
      // (several cells selected: each merge among them back into the cells it took in)
      if (this.cellSelection) {
        let n = 0;
        this.ed.checkpoint();
        for (let i = r.i0; i <= r.i1; i++)
          for (let c = r.c0; c <= r.c1; c++) {
            const look = blocks[r.g.rows[i]].cells?.[c];
            if (look?.span || look?.down) (n++, setLook(blocks[r.g.rows[i]], c, { span: undefined, down: undefined }));
          }
        if (!n) return this.ed.flash('select one cell to split it into columns and rows');
        this.forgetTable(r.head);
        return this.ed.flash(n === 1 ? 'cells split apart' : `${n} merges split apart`);
      }
      return this.askSplit();
    }
    // merge: the cells selected into the first, their text after its own
    if (!this.cellSelection) return this.ed.flash('select the cells to merge first');
    this.ed.checkpoint();
    const m = mergeCells(blocks, r.head, r);
    this.forgetTable(r.head);
    const first = blocks[r.g.rows[m.i0]];
    this.ed.anchor = null;
    this.ed.b = r.g.rows[m.i0];
    this.ed.o = cellSpans(first.items)[m.c0][1];
    this.ed.flash(`${(m.i1 - m.i0 + 1) * (m.c1 - m.c0 + 1)} cells merged`);
    this.ed.tip('table-drag', 'drag a table’s lines to size its columns and rows, double-click one to fit the text', 2);
  }

  /** \splitcells: the field asking how many columns and rows to split the caret's cell into. */
  askSplit() {
    const r = this.rect();
    if (!r) return;
    const w = r.c1 - r.c0 + 1, h = r.i1 - r.i0 + 1;
    this.ed.menus.ask = {
      ...this.ed.menus.askPlace(), width: 240, label: 'split into columns × rows',
      // (a merged cell: back into the cells it took in; else in two, side by side)
      value: w > 1 || h > 1 ? `${w} × ${h}` : '2 × 1',
      placeholder: '3 × 2, or 3 for three columns', hint: 'enter splits it · esc closes',
      done: (v) => {
        const [cols, rows = 1] = (v.match(/\d+/g) ?? []).map(Number);
        if (!cols || cols > 20 || rows > 50 || rows < 1) return this.ed.flash('give the columns and rows, like 3 × 2');
        this.split(cols, rows);
      },
    };
  }

  /** The caret's cell split into `cols` × `rows` cells (see splitCell). */
  split(cols: number, rows: number) {
    const r = this.rect();
    if (!r) return this.ed.flash('not in a table');
    this.ed.checkpoint();
    splitCell(this.ed.doc.blocks, r.head, r.i0, r.c0, cols, rows);
    this.forgetTable(r.head);
    this.caretTo(r.head, r.i0, r.c0);
    this.ed.flash(cols * rows === 1 ? 'one cell' : `split into ${cols} × ${rows} cells`);
  }

  /** The lines last drawn: which, round which cells (see `cellsKey`); a style picked for those cells draws them again in it. */
  private drawn = $state<{ key: string; which: Sides } | null>(null);

  /** Which cells a table command acts on, as a key: its table and its places. */
  private cellsKey(r: Rect & { head: number }) {
    return `${this.ed.doc.blocks[r.head]?.id}:${r.i0},${r.i1},${r.c0},${r.c1}`;
  }

  /** The lines last drawn round the cells the caret is in (or those selected), if any: the bar shows them picked. */
  get drawnLines(): Sides | null {
    const r = this.rect();
    return r && this.drawn?.key === this.cellsKey(r) ? this.drawn.which : null;
  }

  /**
   * \lines…: lines round and between the cells, in the style chosen (as Word's borders button);
   * \linesnone takes them all away. Picking a style then draws the same lines in it.
   */
  lines(which: Sides) {
    const r = this.rect();
    if (!r) return this.ed.flash('not in a table');
    this.ed.checkpoint();
    const to = setEdges(this.ed.doc.blocks, r.head, r, which, this.lineStyle);
    this.forgetTable(r.head);
    this.drawn = { key: this.cellsKey(r), which: which === 'none' ? 'all' : which };
    this.ed.flash(to === 'none' ? (which === 'none' ? 'no lines (thin brings them back)' : 'those lines taken away') : `${EDGE_NAME[to]} lines`);
  }

  /**
   * A style for lines (the table bar's, \linestyle): the lines just drawn round these cells drawn
   * again in it; else the style the next lines are drawn in.
   */
  setLineStyle(s: Edge) {
    this.lineStyle = s;
    const r = this.rect(), which = this.drawnLines;
    if (!r || !which) return this.ed.flash(s === 'none' ? 'pick the lines to take away: all, outside, between…' : `lines drawn ${EDGE_NAME[s]}: pick which (all, outside, between…)`);
    this.ed.checkpoint();
    setEdges(this.ed.doc.blocks, r.head, r, which, s);
    this.forgetTable(r.head);
    this.ed.flash(s === 'none' ? 'those lines taken away' : `${EDGE_NAME[s]} lines`);
  }

  /** \linestyle: the next style for lines (thin, thick, double, dashed, dotted, none). */
  nextLineStyle() {
    const styles: Edge[] = [...EDGES.filter((e) => e !== 'none'), 'none'];
    this.setLineStyle(styles[(styles.indexOf(this.lineStyle) + 1) % styles.length]);
  }

  /** The cells shaded `bg` (undefined: not shaded). */
  shade(bg: string | undefined) {
    const r = this.rect();
    if (!r) return this.ed.flash('not in a table');
    this.ed.checkpoint();
    shadeCells(this.ed.doc.blocks, r.head, r, bg);
    this.forgetTable(r.head);
    this.ed.flash(bg ? `shaded ${SHADES.find(([c]) => c === bg)?.[1] ?? bg}` : 'not shaded');
  }

  /** \shading: the next shade for the cells, then none. */
  nextShade() {
    const r = this.rect();
    if (!r) return this.ed.flash('not in a table');
    const now = this.ed.doc.blocks[r.g.rows[r.i0]].cells?.[r.c0]?.bg;
    const k = SHADES.findIndex(([c]) => c === now);
    this.shade(k === SHADES.length - 1 ? undefined : SHADES[k + 1][0]);
  }

  /** Each column's width on the page now (px, unzoomed), from its table's columns there. */
  shownWidths(head: number, g: Grid): number[] {
    const id = this.ed.doc.blocks[head]?.id;
    const cols = id ? this.ed.page?.querySelectorAll(`.ntable[data-table="${id}"] > colgroup > col`) : undefined;
    return Array.from({ length: g.cols }, (_, c) => {
      const w = cols?.[c]?.getBoundingClientRect().width;
      return w ? w / (this.ed.zoom || 1) : (this.ed.doc.blocks[head].widths?.[c] ?? 80);
    });
  }

  /** How much wider (px, unzoomed) the table whose header is block `head` can be and still fit the page's width. */
  room(head: number): number {
    const page = this.ed.page, t = page?.querySelector(`.ntable[data-table="${this.ed.doc.blocks[head]?.id}"]`);
    if (!page || !t) return Infinity;
    const css = getComputedStyle(page), inner = page.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    return Math.max(0, (inner - t.getBoundingClientRect().width) / (this.ed.zoom || 1));
  }

  /**
   * Before a column of a table is sized: every column as wide as it's shown (as a word
   * processor's columns all have a width), so the others stay as they are. (Rounded up: a
   * column a fraction of a pixel narrower than its text would wrap its last letter.)
   */
  fixWidths(head: number) {
    const blk = this.ed.doc.blocks[head], g = tableGrid(this.ed.doc.blocks, head);
    if (blk.widths?.length === g.cols && blk.widths.every(Boolean)) return;
    const shown = this.shownWidths(head, g);
    blk.widths = shown.map((w) => Math.ceil(Math.max(MIN_COLUMN, w) - 0.01));
    this.ed.forgetBlock(blk);
  }

  /** Column `c` of the table whose header is block `head` set `w` px wide (null: as wide as it needs). */
  setColumnWidth(head: number, c: number, w: number | null) {
    const blk = this.ed.doc.blocks[head], widths = [...(blk.widths ?? [])];
    while (widths.length <= c) widths.push(null);
    widths[c] = w === null ? null : Math.round(Math.max(MIN_COLUMN, Math.min(2000, w)));
    if (widths.every((x) => x === null)) delete blk.widths;
    else blk.widths = widths;
    this.ed.forgetBlock(blk);
  }

  /** Row block `b` at least `h` px tall (null: as tall as its text). */
  setRowHeight(b: number, h: number | null) {
    const blk = this.ed.doc.blocks[b];
    if (h === null) delete blk.height;
    else blk.height = Math.round(Math.max(8, Math.min(2000, h)));
    this.ed.forgetBlock(blk);
  }

  /** alt+→ / alt+←: the caret's column (or the columns selected) 10% wider or narrower. */
  columnWider(dir: 1 | -1) {
    const r = this.rect();
    if (!r) return;
    this.ed.checkpoint('style');
    const shown = this.shownWidths(r.head, r.g);
    this.fixWidths(r.head);
    // (wider: no wider than the page has room for)
    let room = this.room(r.head);
    for (let c = r.c0; c <= r.c1; c++) {
      const d = dir > 0 ? Math.min(room, shown[c] * 0.1) : -shown[c] * (1 - 1 / 1.1);
      room -= Math.max(0, d);
      this.setColumnWidth(r.head, c, shown[c] + d);
    }
    this.ed.flash(dir > 0 ? 'column wider' : 'column narrower');
  }

  /** alt+shift+↓ / ↑: the caret's row (or the rows selected) taller or shorter. */
  rowTaller(dir: 1 | -1) {
    const r = this.rect();
    if (!r) return;
    this.ed.checkpoint('style');
    const els = this.ed.page ? blockElements(this.ed.page) : [];
    for (let i = r.i0; i <= r.i1; i++) {
      const b = r.g.rows[i], now = (els[b]?.getBoundingClientRect().height ?? 24) / (this.ed.zoom || 1);
      this.setRowHeight(b, dir > 0 ? now + 8 : Math.max(8, now - 8));
    }
    this.ed.flash(dir > 0 ? 'row taller' : 'row shorter');
  }

  /** Change the table at the caret: rows and columns added or taken away, a column aligned, sizes, cells' looks. */
  tableCommand(what: TableWhat) {
    if (what === 'v-top' || what === 'v-middle' || what === 'v-bottom' || what === 'merge' || what === 'split') return this.cellCommand(what);
    if (what === 'lines') {
      if (!this.tableRow()) return this.ed.flash('not in a table');
      this.ed.learned('table-bar');
      this.barOpen = true;
      return;
    }
    const r = this.rect();
    if (!r) return this.ed.flash('not in a table');
    const blocks = this.ed.doc.blocks, head = blocks[r.head];
    // (as many as are selected: rows selected, so many rows)
    const rows = r.i1 - r.i0 + 1, cols = r.c1 - r.c0 + 1, many = !!this.cellSelection;
    this.ed.checkpoint();
    this.ed.anchor = null;
    if (what === 'table-') {
      // (an empty line where it was: the caret there, nothing joined)
      blocks.splice(r.head, r.g.rows.length, block());
      this.ed.b = r.head;
      this.ed.o = 0;
      this.barOpen = false;
      return;
    }
    if (what === 'row^' || what === 'row+') {
      if (what === 'row^' && r.i0 === 0) return this.ed.flash('the header stays the first row: add rows under it');
      const n = many ? rows : 1, at = what === 'row^' ? r.i0 : r.i1 + 1;
      addRows(blocks, r.head, at, n);
      this.forgetTable(r.head);
      return this.caretTo(r.head, at, r.c0);
    }
    if (what === 'col<' || what === 'col+') {
      const n = many ? cols : 1, at = what === 'col<' ? r.c0 : r.c1 + 1;
      addColumns(blocks, r.head, at, n);
      this.forgetTable(r.head);
      return this.caretTo(r.head, r.i0, at);
    }
    if (what === 'row-') {
      const from = Math.max(1, r.i0);
      if (r.i1 < 1) return this.ed.flash('the header row can’t be deleted; select the whole table to delete it');
      for (let i = r.i1; i >= from; i--) removeRow(blocks, r.head, i);
      this.forgetTable(r.head);
      return this.caretTo(r.head, Math.min(from, tableBlocks(blocks, r.head).length - 1), r.c0);
    }
    if (what === 'col-') {
      if (cols >= r.g.cols) return this.ed.flash('a table needs at least one column');
      for (let c = r.c1; c >= r.c0; c--) removeColumn(blocks, r.head, c);
      this.forgetTable(r.head);
      return this.caretTo(r.head, r.i0, r.c0);
    }
    if (what === 'even' || what === 'fit') {
      if (what === 'fit') {
        delete head.widths;
        for (const b of r.g.rows) delete blocks[b].height;
      } else {
        // (the columns selected, or all: each as wide as they are together, shared)
        const [a, z] = many ? [r.c0, r.c1] : [0, r.g.cols - 1];
        const shown = this.shownWidths(r.head, r.g), w = shown.slice(a, z + 1).reduce((x, y) => x + y, 0) / (z - a + 1);
        this.fixWidths(r.head);
        for (let c = a; c <= z; c++) this.setColumnWidth(r.head, c, w);
      }
      this.forgetTable(r.head);
      return this.ed.flash(what === 'fit' ? 'columns and rows fit their text' : 'columns as wide as each other');
    }
    const al = [...(head.aligns ?? [])];
    for (let c = r.c0; c <= r.c1; c++) al[c] = what;
    head.aligns = al;
    this.ed.forgetBlock(head);
  }

  /**
   * A selection touching a table, deleted (true when this handled it): the cells it covers
   * empty (as in a word processor, the walls stay); text around it goes as usual, without
   * joining a line to a row; a table it covers whole, from before it to after it, goes.
   */
  clearCells(r: { s: Pos; e: Pos }, cs: Tables['cellSelection']): boolean {
    const rows = findTables(this.ed.doc.blocks);
    let touches = false;
    for (let b = r.s.b; b <= r.e.b; b++) if (rows.has(b)) touches = true;
    if (!touches) return false;
    if (r.s.b === r.e.b && rows.has(r.s.b) && this.cellAt(r.s.b, r.s.o) === this.cellAt(r.e.b, r.e.o)) return false;
    const whole = new Set<number>();
    for (const [b, row] of rows) {
      if (row.role !== 'head') continue;
      let last = b;
      while (rows.get(last + 1)?.table === b) last++;
      // (from its first cell's start to its last cell's end: the caret can't go past the walls)
      const first = cellSpans(this.ed.doc.blocks[b].items)[0], end = cellSpans(this.ed.doc.blocks[last].items).at(-1);
      if (cmpPos(r.s, { b, o: first?.[0] ?? 0 }) <= 0 && cmpPos(r.e, { b: last, o: end?.[1] ?? this.ed.doc.blocks[last].items.length }) >= 0) whole.add(b);
    }
    const kept = (b: number) => rows.has(b) && !whole.has(rows.get(b)!.table);
    // (ends in a table that goes whole: from its first row's start, to its last row's end)
    const gone = (b: number) => rows.has(b) && !kept(b);
    if (gone(r.s.b)) r = { ...r, s: { b: r.s.b, o: 0 } };
    if (gone(r.e.b)) r = { ...r, e: { b: r.e.b, o: this.ed.doc.blocks[r.e.b].items.length } };
    if (![...Array(r.e.b - r.s.b + 1)].some((_, i) => kept(r.s.b + i)) && !gone(r.s.b) && !gone(r.e.b)) return false;
    // which columns: within one table, those between the ends; from outside it, all
    const cols = (b: number): [number, number] => (cs && rows.get(b)?.table === cs.table ? cs.cols : [0, Infinity]);
    let caret: Pos | null = null;
    let b = r.e.b;
    while (b >= r.s.b) {
      if (kept(b)) {
        const blk = this.ed.doc.blocks[b];
        const [c0, c1] = cols(b);
        const spans = cellSpans(blk.items);
        for (let c = Math.min(c1, spans.length - 1); c >= c0; c--) {
          const [s, e] = spans[c];
          if (e > s) spliceItems(blk, s, e - s);
        }
        caret = { b, o: cellSpans(blk.items)[Math.min(c0, spans.length - 1)][0] };
        b--;
        continue;
      }
      let a = b;
      while (a > r.s.b && !kept(a - 1)) a--;
      const first = this.ed.doc.blocks[a], last = this.ed.doc.blocks[b];
      const so = a === r.s.b ? r.s.o : 0, eo = b === r.e.b ? r.e.o : last.items.length;
      spliceItems(first, so, Infinity, last.items.slice(eo));
      // (a table's row whose table went: what's left of the lines is a paragraph)
      if (gone(a)) {
        first.kind = 'p';
        delete first.head;
        delete first.aligns;
      }
      if (b > a) this.ed.doc.blocks.splice(a + 1, b - a);
      if (a === r.s.b) caret = { b: a, o: so };
      b = a - 1;
    }
    const p = this.snapPos(caret ?? r.s, 1);
    this.ed.b = p.b;
    this.ed.o = p.o;
    return true;
  }

  /** A markdown table pasted onto a line: a table between the line's halves (true if it was one). */
  pasteTable(text: string): boolean {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2 || !lines.every(rowLike) || !isSeparator(lines[1])) return false;
    const blk = this.ed.blk;
    const tail = spliceItems(blk, this.ed.o, Infinity);
    const rows = structureTables(lines.map((l) => block(inlineItems(l.trim()))));
    const at = blk.items.length ? this.ed.b + 1 : this.ed.b;
    this.ed.doc.blocks.splice(at, blk.items.length ? 0 : 1, ...rows, ...(tail.length ? [block(tail)] : []));
    const lastRow = at + rows.length - 1;
    const cs = this.cellSpans(lastRow)!;
    this.ed.b = lastRow;
    this.ed.o = cs[cs.length - 1][1];
    this.ed.touch();
    return true;
  }

  /**
   * Paste in a cell: a pasted table's rows go in as rows under this one (under the rows a merge
   * joins it to), else one line of text.
   */
  pasteInTable(text: string) {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const row = this.tableRow()!;
    if (lines.length > 1 && lines.every(rowLike)) {
      const t = this.grid()!, under = t.g.rows[rowGroup(t.g, t.i)[1]];
      const n = this.columns(row.table);
      const rows = lines
        .filter((l) => !isSeparator(l))
        .map((l) => {
          const cells = markdownCells(inlineItems(l.trim())).slice(0, Math.max(n, 1));
          while (cells.length < n) cells.push([]);
          return block(rowItems(cells), 'tr');
        });
      this.ed.doc.blocks.splice(under + 1, 0, ...rows);
      this.ed.anchor = null;
      this.ed.b = under + rows.length;
      this.ed.o = this.cellSpans(this.ed.b)![0][0];
      return this.ed.touch();
    }
    const items = inlineItems(text.replace(/\s*\r?\n\s*/g, ' ').replace(/\t/g, ' '));
    spliceItems(this.ed.blk, this.ed.o, 0, items);
    this.ed.o += items.length;
    this.ed.touch();
  }
}
