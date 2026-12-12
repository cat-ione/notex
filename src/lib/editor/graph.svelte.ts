// Editing a graph in a big window over the note, as a graphing calculator does: what it plots a
// formula a row (typed as a label is, see NoteTyping), the graph beside them as big as the window,
// its sliders under the rows and its ranges below. Part of the Editor (see editor.svelte.ts).

import { shapeText } from '../labels';
import * as M from '../math/edit';
import { ch, math, type Id, type Item, spliceItems, itemList } from '../model';
import { niceRange, parsePlot, rangeLine, type PlotSpec, type Table } from '../sketch/plot';
import type { AxesLook, BoxShape, CurveLook } from '../sketch/shapes';
import type { Editor } from '../editor.svelte';

/** What's set in a graph's window besides what's typed: for its undo (see NoteTyping's noteSnap). */
export type GraphState = {
  ranges: string[];
  colors: Record<Id, string>;
  looks?: Record<Id, CurveLook>;
  hidden: Record<Id, true>;
  tables: Table[];
  shape: { params?: Record<string, number>; opacity?: number; view?: [number, number]; contours?: boolean; meets?: boolean; axes?: AxesLook; floor?: true; colorScale?: true; flow?: true; starts?: [number, number][] };
};

/** Where each row of the formulas typed starts and ends (between their new lines). */
export function rowsOf(items: Item[]): [number, number][] {
  const rows: [number, number][] = [];
  let from = 0;
  items.forEach((it, o) => {
    if (it.t === 'c' && it.ch === '\n') rows.push([from, o]), (from = o + 1);
  });
  rows.push([from, items.length]);
  return rows;
}

/** A range's end as typed in its field (2pi, -π/2) as a graph's label writes it. */
const texEnd = (s: string) => s.trim().replace(/π|\\pi(?![a-zA-Z])|(?<![a-zA-Z\\])pi(?![a-zA-Z])/g, '\\pi ').replace(/\s+$/, '');
/** A range's end as written in the label, to show in its field. */
export const shownEnd = (s: string) => s.replace(/\\pi\s*/g, 'π').replace(/\\tau\s*/g, 'τ').replace(/\\left|\\right/g, '').trim();

export class GraphEditing {
  constructor(private ed: Editor) {}

  /** The graph being edited in the window (null: none is). */
  id = $state<Id | null>(null);
  /**
   * The lines of its label that set a range (x: -2..2, a: 0..5): not rows to type in, but the
   * fields under them, and what panning and zooming change.
   */
  ranges = $state<string[]>([]);
  /**
   * Each row's own colour while it's typed (an ink, '' the text colour), by its first item's id:
   * so it goes with its row as rows are added, removed and undone. Kept on the graph by function
   * when the window closes (see colorsFor).
   */
  colors = $state<Record<Id, string>>({});
  /** Each row's own line (thinner or thicker, dashed or dotted), as `colors` has them. */
  looks = $state<Record<Id, CurveLook>>({});
  /** The rows whose curves aren't drawn, as `colors` has them (by each row's first item's id). */
  hidden = $state<Record<Id, true>>({});
  /** Its tables of points (each x and y, a row with a cell left empty not yet a point). */
  tables = $state<Table[]>([]);

  /** The graph's shape. */
  get shape(): BoxShape | null {
    const id = this.id;
    const s = id ? this.ed.sketch.shapes().find((x) => x.id === id) : null;
    return s?.k === 'plot' ? s : null;
  }

  /** The graph as it was when the window opened (to tell, as it closes, whether anything changed). */
  private was = '';

  /**
   * Open graph `id` in the window, to type what it plots. The window's visit is one undo step on
   * the page (made now; taken back if nothing changes); within it, Ctrl+Z steps through all of it.
   */
  open(id: Id) {
    const s = this.ed.sketch.shapes().find((x) => x.id === id);
    if (s?.k !== 'plot') return;
    this.ed.checkpoint('graph');
    this.was = JSON.stringify($state.snapshot(s));
    const lines = (s.label ?? '').split(/\n|;/);
    this.ranges = lines.filter((l) => rangeLine(l));
    this.id = id;
    this.ed.noteEd.editShape(id, lines.filter((l) => !rangeLine(l)).join('\n'));
    // (its functions' colours, on the rows that give them)
    const items = this.ed.noteEd.note?.blk.items ?? [];
    const fns = this.rowFns(items, parsePlot(s.label ?? '', { defs: this.ed.mathEd.plotDefs, values: s.params }));
    const colors: Record<Id, string> = {}, hidden: Record<Id, true> = {}, looks: Record<Id, CurveLook> = {};
    rowsOf(items).forEach(([a, b], r) => {
      const c = s.colors?.[fns[r]], look = s.looks?.[fns[r]];
      if (a < b && fns[r] >= 0 && c != null) colors[items[a].id] = c;
      if (a < b && fns[r] >= 0 && look) looks[items[a].id] = look;
      if (a < b && fns[r] >= 0 && s.hidden?.[fns[r]]) hidden[items[a].id] = true;
    });
    this.colors = colors;
    this.looks = looks;
    this.hidden = hidden;
    this.tables = JSON.parse(JSON.stringify(s.tables ?? [])) as Table[];
  }

  /** Keep what's typed and close the window. */
  close() {
    const id = this.id;
    if (id && this.ed.noteEd.note?.id === id) this.ed.noteEd.commitNote();
    this.id = null;
    // (nothing changed: no undo step for the visit)
    const s = id ? this.ed.sketch.shapes().find((x) => x.id === id) : null;
    if (s && JSON.stringify($state.snapshot(s)) === this.was) this.ed.dropCheckpoint();
    this.was = '';
    // (made with a pen, or by one using it: what comes next is drawing on it, so the pen)
    if (s?.k === 'plot' && s.label?.trim() && this.ed.pointer === 'pen' && this.ed.sketch.on) this.ed.sketch.tool = 'pen';
  }

  /** What's set in the window besides what's typed, as it is now (for an undo step). */
  state(): GraphState {
    const s = this.shape;
    return $state.snapshot({ ranges: this.ranges, colors: this.colors, looks: this.looks, hidden: this.hidden, tables: this.tables, shape: { params: s?.params, opacity: s?.opacity, view: s?.view, contours: s?.contours, meets: s?.meets, axes: s?.axes, floor: s?.floor, colorScale: s?.colorScale, flow: s?.flow, starts: s?.starts } }) as GraphState;
  }

  /** Set the window back as it was (an undo or redo in it). */
  restore(st: GraphState) {
    this.ranges = st.ranges;
    this.colors = st.colors;
    this.looks = st.looks ?? {};
    this.hidden = st.hidden;
    this.tables = st.tables;
    if (this.id) this.ed.sketch.setGraph(this.id, st.shape);
  }

  /** The label as typed so far: the rows, then the ranges. */
  label(items: Item[]): string {
    return [shapeText(items), ...this.ranges].filter((l) => l.trim()).join('\n');
  }

  /** The graph as typed so far, read. */
  spec(): PlotSpec | null {
    const n = this.ed.noteEd.note, s = this.shape;
    if (!n || !s) return null;
    return parsePlot(this.label(n.blk.items), { defs: this.ed.mathEd.plotDefs, values: s.params, tables: this.tables });
  }

  // ── tables ──

  /** The tables as the graph keeps them (none: undefined). */
  tablesFor(): Table[] | undefined {
    return this.tables.length ? ($state.snapshot(this.tables) as Table[]) : undefined;
  }

  /** A new table, empty (its columns x_k and y_k), to type points in. */
  addTable() {
    this.ed.checkpoint('table');
    this.tables = [...this.tables, { x: [], y: [] }];
  }

  /** Take table `t` away. */
  deleteTable(t: number) {
    this.ed.checkpoint('table');
    this.tables = this.tables.filter((_, k) => k !== t);
  }

  /** A cell of table `t` set (row `r`, x or y; null: emptied); empty rows at its end let go of. */
  setCell(t: number, r: number, col: 'x' | 'y', v: number | null) {
    const tb = this.tables[t];
    if (!tb || (tb[col][r] ?? null) === v) return;
    this.ed.checkpoint('table');
    const next = { x: [...tb.x], y: [...tb.y] };
    while (next.x.length <= r) next.x.push(null);
    while (next.y.length <= r) next.y.push(null);
    next[col][r] = v;
    while (next.x.length && next.x[next.x.length - 1] == null && next.y[next.y.length - 1] == null) next.x.pop(), next.y.pop();
    this.tables = this.tables.map((q, k) => (k === t ? next : q));
  }

  // ── colours ──

  /** Each row's function in what the graph reads (-1: none, as a = 2, which only gives a letter a value). */
  rowFns(items: Item[], spec: PlotSpec | null): number[] {
    const used = new Set<number>();
    return rowsOf(items).map(([s, e]) => {
      const line = shapeText(items.slice(s, e)).trim();
      const i = spec?.fns.findIndex((f, k) => !used.has(k) && f.line === line) ?? -1;
      if (i >= 0) used.add(i);
      return i;
    });
  }

  /** Row `r`'s own colour (undefined: the graph's). */
  rowColor(items: Item[], r: number): string | undefined {
    const [s, e] = rowsOf(items)[r] ?? [0, 0];
    return s < e ? this.colors[items[s].id] : undefined;
  }

  /** Give row `r` a colour of its own (undefined: back to the graph's). */
  setColor(r: number, c: string | undefined) {
    const items = this.ed.noteEd.note?.blk.items;
    const [s, e] = (items && rowsOf(items)[r]) ?? [0, 0];
    if (!items || s >= e) return;
    this.ed.checkpoint('style');
    const { [items[s].id]: _, ...rest } = this.colors;
    this.colors = c === undefined ? rest : { ...rest, [items[s].id]: c };
  }

  /** Row `r`'s own line (undefined: the graph's). */
  rowLook(items: Item[], r: number): CurveLook | undefined {
    const [s, e] = rowsOf(items)[r] ?? [0, 0];
    return s < e ? this.looks[items[s].id] : undefined;
  }

  /** Give row `r`'s line a thickness or dashes of its own (undefined in it: the graph's). */
  setLook(r: number, look: CurveLook) {
    const items = this.ed.noteEd.note?.blk.items;
    const [s, e] = (items && rowsOf(items)[r]) ?? [0, 0];
    if (!items || s >= e) return;
    this.ed.checkpoint('style');
    const next: CurveLook = { ...this.looks[items[s].id], ...look };
    for (const k of Object.keys(next) as (keyof CurveLook)[]) if (next[k] === undefined) delete next[k];
    const { [items[s].id]: _, ...rest } = this.looks;
    this.looks = Object.keys(next).length ? { ...rest, [items[s].id]: next } : rest;
  }

  /** The rows' own lines as the graph keeps them: by function (undefined: none). */
  looksFor(items: Item[], spec = parsePlot(this.label(items), { defs: this.ed.mathEd.plotDefs, values: this.shape?.params })): (CurveLook | null)[] | undefined {
    const fns = this.rowFns(items, spec), out: (CurveLook | null)[] = [];
    rowsOf(items).forEach((_, r) => {
      const look = this.rowLook(items, r);
      if (fns[r] >= 0 && look) out[fns[r]] = look;
    });
    return out.length ? Array.from(out, (l) => l ?? null) : undefined;
  }

  /** Whether row `r`'s curve is hidden. */
  rowHidden(items: Item[], r: number): boolean {
    const [s, e] = rowsOf(items)[r] ?? [0, 0];
    return s < e && !!this.hidden[items[s].id];
  }

  /** Hide row `r`'s curve, or show it again. */
  toggleHidden(r: number) {
    const items = this.ed.noteEd.note?.blk.items;
    const [s, e] = (items && rowsOf(items)[r]) ?? [0, 0];
    if (!items || s >= e) return;
    this.ed.checkpoint('style');
    const { [items[s].id]: was, ...rest } = this.hidden;
    this.hidden = was ? rest : { ...rest, [items[s].id]: true };
  }

  /** The rows hidden, as the graph keeps them: by function (undefined: none). */
  hiddenFor(items: Item[], spec = parsePlot(this.label(items), { defs: this.ed.mathEd.plotDefs, values: this.shape?.params })): boolean[] | undefined {
    const fns = this.rowFns(items, spec), out: boolean[] = [];
    rowsOf(items).forEach((_, r) => {
      if (fns[r] >= 0 && this.rowHidden(items, r)) out[fns[r]] = true;
    });
    return out.length ? Array.from(out, (h) => !!h) : undefined;
  }

  /** The rows' colours as the graph keeps them: each function's, in the order it reads them (undefined: none of its own). */
  colorsFor(items: Item[], spec = parsePlot(this.label(items), { defs: this.ed.mathEd.plotDefs, values: this.shape?.params })): (string | null)[] | undefined {
    const fns = this.rowFns(items, spec), out: (string | null)[] = [];
    rowsOf(items).forEach((_, r) => {
      const c = this.rowColor(items, r);
      if (fns[r] >= 0 && c !== undefined) out[fns[r]] = c;
    });
    return out.length ? Array.from(out, (c) => c ?? null) : undefined;
  }

  // ── ranges ──

  /** The range a letter is given (its ends as written), if it is. */
  range(name: string): { lo: string; hi: string } | null {
    for (const l of this.ranges) {
      const r = rangeLine(l);
      if (r?.name === name) return { lo: r.lo, hi: r.hi };
    }
    return null;
  }

  /** Give a letter a range, as typed in its fields (both empty: none, so the graph's own). */
  setRange(name: string, lo: string, hi: string) {
    this.ed.checkpoint('range');
    const rest = this.ranges.filter((l) => rangeLine(l)?.name !== name);
    const tex = name === 'θ' ? '\\theta' : name;
    this.ranges = !lo.trim() && !hi.trim() ? rest : [...rest, `$${tex}:${texEnd(lo)}..${texEnd(hi)}$`];
  }

  /** Show these x and y ranges, and z's if given (the graph panned or zoomed in the window). */
  showRanges(xr: [number, number], yr: [number, number], zr?: [number, number]) {
    if (!(xr[1] > xr[0]) || !(yr[1] > yr[0]) || (zr && !(zr[1] > zr[0]))) return;
    this.ed.checkpoint('view');
    const rest = this.ranges.filter((l) => { const n = rangeLine(l)?.name; return n !== 'x' && n !== 'y' && (!zr || n !== 'z'); });
    this.ranges = [...rest, `$x:${niceRange(xr)}$`, `$y:${niceRange(yr)}$`, ...(zr ? [`$z:${niceRange(zr)}$`] : [])];
  }

  /** Back to the ranges the graph would pick for itself. */
  resetView() {
    this.ed.checkpoint('range');
    this.ranges = this.ranges.filter((l) => { const n = rangeLine(l)?.name; return n !== 'x' && n !== 'y' && n !== 'z'; });
  }

  // ── rows ──

  /** The row the caret is in. */
  row(): number {
    const n = this.ed.noteEd.note;
    if (!n) return 0;
    return Math.max(0, rowsOf(n.blk.items).findIndex(([, e]) => this.ed.o <= e));
  }

  /** Go to row `r` (in its formula, at its end, or its start). */
  goto(r: number, end = true) {
    const ed = this.ed, n = ed.noteEd.note;
    if (!n) return;
    const rows = rowsOf(n.blk.items);
    const [s, e] = rows[Math.max(0, Math.min(rows.length - 1, r))];
    ed.anchor = null;
    ed.msel = null;
    const at = n.blk.items.slice(s, e).findIndex((it) => it.t === 'm');
    if (at >= 0) {
      const m = n.blk.items[s + at];
      ed.o = s + at;
      ed.mc = { path: [], off: end && m.t === 'm' ? m.root.length : 0 };
      if (ed.mode !== 'math') ed.setMode('math');
    } else {
      ed.o = end ? e : s;
      if (ed.mode !== 'text') ed.setMode('text');
    }
  }

  /** A new row after row `r` (else after the last), the caret in it. */
  addRow(r?: number) {
    const ed = this.ed, n = ed.noteEd.note;
    if (!n) return;
    const rows = rowsOf(n.blk.items);
    const at = r === undefined ? rows.length - 1 : r;
    ed.checkpoint('type');
    spliceItems(n.blk, rows[at][1], 0, [ch('\n'), math([], false)]);
    this.goto(at + 1, false);
  }

  /** Take row `r` away (the only row: emptied). */
  deleteRow(r: number) {
    const ed = this.ed, n = ed.noteEd.note;
    if (!n) return;
    const rows = rowsOf(n.blk.items);
    if (!rows[r]) return;
    ed.checkpoint('type');
    if (rows.length === 1) n.blk.items = itemList([math([], false)]);
    else {
      // (with the new line before it; the first row, the one after it)
      const [s, e] = rows[r];
      spliceItems(n.blk, r ? s - 1 : s, e - s + 1);
    }
    this.goto(Math.min(r ? r - 1 : 0, rowsOf(n.blk.items).length - 1));
  }

  /**
   * After a click: beside a row's formula (past its end, before its start) is in it, at that
   * end, as a row is a formula (a row with words besides is left as it is).
   */
  settle() {
    const ed = this.ed, n = ed.noteEd.note;
    if (!n || ed.mode !== 'text' || ed.selection) return;
    const [s, e] = rowsOf(n.blk.items)[this.row()];
    const row = n.blk.items.slice(s, e);
    if (!row.length || row.some((it) => it.t !== 'm')) return;
    ed.dragging = false;
    this.goto(this.row(), ed.o > s);
  }

  /**
   * Keys in the window that aren't as in a label (null: as in one). Enter is a new row, ↑ ↓ go
   * between rows (in a formula, through its parts first), Backspace in an empty row takes it
   * away, Esc or ctrl+enter is done.
   */
  key(k: string): boolean | null {
    const ed = this.ed, n = ed.noteEd.note!;
    const inMath = ed.mode === 'math';
    switch (k) {
      case 'Enter': case 'S-Enter':
        // (in a matrix, Enter goes to its next row)
        if (inMath && ed.mathItem && M.gridAt(ed.mathItem.root, ed.mc)) return null;
        this.addRow(this.row());
        return true;
      case 'C-Enter':
        this.close();
        return true;
      case 'Escape':
        if (ed.selection || ed.msel) return null;
        this.close();
        return true;
      case 'Tab':
        if (inMath) return null;
        this.goto(this.row() + 1);
        return true;
      case 'Up': case 'Down': {
        const r = this.row(), to = r + (k === 'Up' ? -1 : 1);
        if (inMath) {
          // (through a fraction's parts first: the next row once it can go no further)
          const before = JSON.stringify(ed.mc);
          ed.mathEd.mathKey(k);
          if (JSON.stringify(ed.mc) !== before) return true;
        }
        if (to >= 0 && to < rowsOf(n.blk.items).length) this.goto(to);
        return true;
      }
      case 'Left': case 'Right': {
        // (out of a row's formula: to the row before's end, or the next one's start)
        const m = ed.mathItem;
        if (!inMath || !m || ed.mc.path.length || ed.msel) return null;
        const r = this.row(), [s, e] = rowsOf(n.blk.items)[r];
        if (k === 'Left' ? ed.mc.off > 0 || ed.o > s : ed.mc.off < m.root.length || ed.o < e - 1) return null;
        const to = r + (k === 'Left' ? -1 : 1);
        if (to >= 0 && to < rowsOf(n.blk.items).length) this.goto(to, k === 'Left');
        return true;
      }
      case 'Backspace': {
        const rows = rowsOf(n.blk.items), r = this.row(), [s, e] = rows[r];
        const empty = n.blk.items.slice(s, e).every((it) => it.t === 'm' && !it.root.length);
        if (!empty || rows.length === 1 || ed.selection || ed.msel) return null;
        this.deleteRow(r);
        return true;
      }
    }
    return null;
  }
}
