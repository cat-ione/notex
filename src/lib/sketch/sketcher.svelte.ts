// Drawing and diagramming, in a diagram block or on top of the note: tools, the pen, touch
// and the mouse, keys, the selection. The editor owns the document and the undo history;
// this works on the shapes of whatever is being drawn on (the target).
//
// Input: a pen draws (on the note, even outside sketching, unless that's switched off); its
// eraser end erases. A finger draws until a pen has been seen, then it scrolls (so a palm on
// the screen does nothing). The mouse draws with the tool chosen.

import { untrack } from 'svelte';
import type { DrawingAction, Editor } from '../editor.svelte';
import { block, uid, type Block, type Doc, type Id } from '../model';
import { INKS } from '../marks';
import { mendShapes } from '../mend';
import { getPath } from '../config';
import { renderLabel } from '../labels';
import { outline, recognize, scratchPasses } from './recognize';
import { defsKey, isPlot3d, parsePlot, plotGeometry, plotLook, rangeLine, valueAt, VIEW, wheelZoom, withRanges, zoom3d, zoomRange } from './plot';
import { followGraphs, type GraphView } from './ongraph';
import { svgPoint, svgScale } from '../geom';
import {
  attachTarget, boundsOf, boxOf, boxShape, centre, cloneShapes, detach, erased, scratched, InkList, inkShape, isBox, labelled, lineShape, lookupIn,
  endOn, lineEnds, moved, movedInk, nearOutline, scaled, shapeAt, shapesIn, shapesInLasso, simplify, WIDTHS, bounds, endsAt, keepJoined, snapEnd, snapMove,
  END_MARKS, POINT_SIZE, POINT_SYMS, arcAngleAt, arcEnds, crossings, polygonCorners, withCorners, grouped, linePath, lineRefs, marksOf, nextBend, nextCurve, nextDash, nextForm, pointAlong, rotated, sidesOf,
  straightened, turnsOf, unbent, wholeGroups, withMarks,
  type AxesLook, type Box, type BoxKind, type BoxShape, type Dash, type End, type EndMark, type EndRef, type LineShape, type Marks, type Placed, type Pt, type Shape, type Width,
} from './shapes';

export type Tool = 'select' | 'pen' | 'marker' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'diamond' | 'polygon' | 'arc' | 'brace' | 'spiral' | 'point' | 'text' | 'plot' | 'eraser';
/** What's drawn on: the note itself, or a diagram block. */
export type Target = { kind: 'free' } | { kind: 'block'; id: Id };

/** The tools, their keys (as in Excalidraw: a letter, or a number) and what they do. */
export const TOOLS: { tool: Tool; key: string; num: string; desc: string }[] = [
  { tool: 'select', key: 'v', num: '1', desc: 'select and move' },
  { tool: 'pen', key: 'p', num: '7', desc: 'pen (hold still at the end to straighten)' },
  { tool: 'marker', key: 'h', num: '9', desc: 'highlighter (hold still at the end to straighten)' },
  { tool: 'line', key: 'l', num: '6', desc: 'line' },
  { tool: 'arrow', key: 'a', num: '5', desc: 'arrow' },
  { tool: 'rect', key: 'r', num: '2', desc: 'box' },
  { tool: 'ellipse', key: 'o', num: '4', desc: 'ellipse' },
  { tool: 'diamond', key: 'd', num: '3', desc: 'diamond' },
  { tool: 'polygon', key: 'n', num: '', desc: 'triangle or polygon (n again on one adds a side)' },
  { tool: 'arc', key: 'u', num: '', desc: 'arc, as for an angle (drag its ends; u again on one makes it a pie slice)' },
  { tool: 'brace', key: 'k', num: '', desc: 'curly brace, its label at its point' },
  { tool: 'spiral', key: '@', num: '', desc: 'spiral (n on one adds a turn)' },
  { tool: 'point', key: '.', num: '', desc: 'point, marked with a cross (. again on one for the next sign)' },
  { tool: 'text', key: 't', num: '8', desc: 'text ($math$ too)' },
  { tool: 'plot', key: 'g', num: '', desc: 'graph: drag out a box, then type the formulas' },
  { tool: 'eraser', key: 'e', num: '0', desc: 'eraser' },
];
const BOX_TOOLS: Tool[] = ['rect', 'ellipse', 'diamond', 'polygon', 'arc', 'brace', 'spiral', 'point', 'text', 'plot'];
/** The cursor over each handle. */
const HANDLE_CURSOR: Partial<Record<Handle, string>> = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', rot: 'grab' };
/** The tools that draw a shape (not ink). */
const SHAPE_TOOLS: Tool[] = [...BOX_TOOLS, 'line', 'arrow'];
/** A new box placed with a tap, or from the keyboard (a graph: bigger). */
const NEW_BOX = { w: 120, h: 56 };
const NEW_PLOT = { w: 280, h: 180 };
/** A new shape's size, placed with a tap: a graph's bigger, a spiral's square, a point's small. */
const newSize = (t: Tool) => (t === 'plot' ? NEW_PLOT : t === 'spiral' ? { w: 64, h: 64 } : t === 'point' ? { w: POINT_SIZE, h: POINT_SIZE } : NEW_BOX);
/** How far a pointer may be from something to pick it up (more for a finger). */
const TOL = { mouse: 5, pen: 6, touch: 12 } as Record<string, number>;
/** A diagram's canvas: its height when made, and its least. */
export const DIAGRAM_H = 280;
const MIN_H = 80;
/** How long the pen is held still at a stroke's end for it to straighten. */
const HOLD_MS = 550;
/** How short a press of the pen's side button, the pen in the air, opens the ring menu. */
const BARREL_TAP_MS = 200;
/** How soon after the last tap of the pen's eraser button the next must come to be in a row with it (two in a row undo). */
const ERASER_TAPS_MS = 450;
/** A diagram's grid: shapes drawn and moved in it keep to it (the dots on its canvas are twice as far apart). */
const GRID = 8;

// (a line's ends, a and b; its bend points, v0, v1...; the middles of its stretches, m0, m1..., that a drag bends;
// an arc's ends, p0 and p1; a polygon's corners, q0, q1..., and the middles of its sides, j0, j1..., that a drag adds a corner at)
type Handle = 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w' | 'a' | 'b' | `v${number}` | `m${number}` | 'rot' | 'p0' | 'p1' | `q${number}` | `j${number}`;
type Gesture =
  /** The pen's side button pressed with the pen in the air: nothing till the tip touches down. */
  | { k: 'air'; id: number }
  /** (`ts`: when each point was drawn) */
  | { k: 'draw'; id: number; pen: boolean; pts: number[]; ts: number[]; hl?: boolean; snapped?: Shape; still?: ReturnType<typeof setTimeout> }
  /** A shape being drawn (a line's: its first end, as it goes). */
  | { k: 'shape'; id: number; from: Pt; raw: Pt; tool: Tool; a?: End; moved: boolean }
  | { k: 'erase'; id: number; last: Pt; hit: boolean }
  /** The pen's eraser button pressed with the pen in the air: a tap of it (see eraserTap), unless the tip touches down. */
  | { k: 'airErase'; id: number; t: number }
  /** (`start`: all the shapes as they were, for the lines joined to those moved) */
  | { k: 'move'; id: number; from: Pt; orig: Shape[]; start: Shape[]; done: boolean }
  /** (a line's end: `joint`, the other lines' ends joined to it there) */
  | { k: 'handle'; id: number; h: Handle; from: Pt; orig: Shape[]; box: Box; done: boolean; joint: EndRef[] }
  | { k: 'marquee'; id: number; from: Pt; add: Id[] }
  /** A pen drawing round what to select. */
  | { k: 'lasso'; id: number; pts: Pt[]; add: Id[] }
  | { k: 'pan'; id: number; y: number; x: number; t: number; v: number; sx: number; sy: number }
  /** Two fingers: the page zooms (how far apart they were, and their middle, at the start). */
  | { k: 'pinch'; id: number; other: number; d0: number; c0: Pt; k1: number }
  | { k: 'resize'; id: number; y: number; h: number }
  /** A 3D graph being turned (how it was turned at the start). */
  | { k: 'turn'; id: number; from: Pt; sid: Id; view: [number, number]; done: boolean; last?: [number, number] }
  /** A 2D graph being panned: the ranges it showed, and its plotting area's size. */
  | { k: 'shift'; id: number; from: Pt; sid: Id; xr: [number, number]; yr: [number, number]; w: number; h: number; done: boolean }
  /** Two fingers on a 2D graph: it zooms round them and pans with them (where they were, and what it showed, at the start). */
  | { k: 'gpinch'; id: number; other: number; t: Target; sid: Id; xr: [number, number]; yr: [number, number]; area: Box; a0: Pt; b0: Pt; done: boolean };

/** A way to turn a 3D graph in whole degrees, round from -180 to 180, looking from no further than straight above or below. */
export const turned = (view: [number, number]): [number, number] => [Math.round((((view[0] % 360) + 540) % 360) - 180), Math.round(Math.max(-90, Math.min(90, view[1])))];

export class Sketcher {
  /** What's being drawn on (null: not sketching). */
  on = $state<Target | null>(null);
  /** Started by putting a pen on the note: keys go back to typing. */
  auto = $state(false);
  private toolNow = $state<Tool>('pen');
  /** The tool drawing with. Another one taken (but select) lets go of what's selected. */
  get tool(): Tool {
    return this.toolNow;
  }
  set tool(t: Tool) {
    if (t !== this.toolNow && t !== 'select') this.sel = [];
    this.toolNow = t;
  }
  /** A 3D graph being turned: how it's turned so far (kept with the note once it's let go). */
  turning = $state<{ id: Id; view: [number, number] } | null>(null);
  private turnFrame = 0;
  color = $state('');
  width = $state<Width>(2);
  dash = $state<Dash | false>(false);
  fill = $state(false);
  sel = $state<Id[]>([]);
  /** The shape being drawn, in the target's coordinates. */
  draft = $state.raw<Shape | null>(null);
  /** Where what's being drawn or moved has snapped to (shown as a ring there). */
  snapAt = $state.raw<Pt | null>(null);
  /** The selection rectangle being dragged. */
  marquee = $state.raw<Box | null>(null);
  /** The loop a pen is drawing round what to select. */
  lasso = $state.raw<Pt[] | null>(null);
  /** The shape whose label is being typed. */
  editing = $state<Id | null>(null);
  /** Where each block that has drawings on it is on the page (for what's drawn on the note). */
  inkAt = $state.raw<Record<Id, Pt>>({});
  /** A pen is near the screen (hovering): fingers on the screen are a palm, and the pen draws. */
  penNear = $state(false);
  /** A pen has been used here: fingers scroll rather than draw (see touchDraws). */
  penSeen = $state(false);

  private g: Gesture | null = null;
  private lastDown: { t: number; x: number; y: number } | null = null;
  /** What the last press was made with (mouse, pen, touch). */
  private lastType = 'mouse';
  private double = false;
  private penTimer: ReturnType<typeof setTimeout> | undefined;
  private lastPen = -Infinity;
  private clip: Shape[] | null = null;

  constructor(private ed: Editor) {
    try {
      this.penSeen = localStorage.getItem('notex.penSeen') === '1';
    } catch {}
  }

  // ── what's drawn on ──

  get active() {
    return this.on !== null;
  }
  isOn(id: Id) {
    return this.on?.kind === 'block' && this.on.id === id;
  }
  private blockOf(id: Id): Block | undefined {
    return this.ed.doc.blocks.find((b) => b.id === id);
  }
  private get page(): HTMLElement | null {
    return this.ed.page;
  }

  /**
   * The shapes of a target, in its coordinates (on the note: the page's, at no zoom, so a
   * drawing grows with the text it's on).
   */
  shapes(t: Target | null = this.on): Shape[] {
    if (!t) return [];
    return t.kind === 'block' ? (this.blockOf(t.id)?.shapes ?? []) : this.free;
  }
  /** What's drawn on the note, where it is on the page (a shape that hasn't moved or changed is the very same one as before). */
  private free = $derived.by((): Shape[] => {
    const z = this.ed.zoom, find = this.finder(), places = new Map<Id, Pt | null>();
    return (this.ed.doc.ink ?? []).map((s) => {
      let o: Pt | null | undefined = this.inkAt[s.at] ?? places.get(s.at);
      if (o === undefined) places.set(s.at, (o = find(s.at)));
      if (!o) return s;
      const x = o.x / z, y = o.y / z, was = this.placed.get(s);
      if (was && was.x === x && was.y === y) return was.s;
      const m = movedInk(s, x, y);
      this.placed.set(s, { x, y, s: m });
      return m;
    });
  });
  private placed = new WeakMap<Placed, { x: number; y: number; s: Shape }>();

  /** How far down the page the lowest of what's drawn on the note reaches (at no zoom; 0: nothing drawn). */
  inkBottom = $derived.by(() => {
    const b = this.ed.doc.ink?.length ? boundsOf(this.free) : null;
    return b ? b.y + b.h : 0;
  });

  /** The pointer's cursor over what it would take hold of (a handle, a shape to move), or null for the tool's own. */
  cursor = $state<string | null>(null);

  /** The selected shapes. */
  get selected(): Shape[] {
    const ids = new Set(this.sel);
    return this.shapes().filter((s) => ids.has(s.id));
  }

  /**
   * Where the text starts across the page (the page's padding, none on paper): what's drawn on
   * the note is placed across from there, so it keeps its place beside the text on paper too.
   */
  textLeft(): number {
    const page = this.page;
    return page ? parseFloat(getComputedStyle(page).paddingLeft) || 0 : 0;
  }

  /**
   * How far down the page a drawing's anchor is: a character of the line it's on (so it goes
   * where that line goes), or a block with no text. Only the height: a drawing keeps its
   * place across the page, from the text's left edge. (null: not on the page) One of these is
   * for anchors looked up at one time: the page's blocks are listed once, and only the block
   * an anchor is in is searched for it (a long note has a great many characters).
   */
  private finder(): (id: Id) => Pt | null {
    const page = this.page;
    if (!page) return () => null;
    let blocks: Map<string, Element> | null = null, home: ((id: Id) => Id | undefined) | null = null, top = 0, left = 0;
    return (id) => {
      if (!blocks) {
        blocks = new Map([...page.children].flatMap((e): [string, Element][] => ((e as HTMLElement).dataset?.bid ? [[(e as HTMLElement).dataset.bid!, e]] : [])));
        (top = page.getBoundingClientRect().top), (left = this.textLeft());
      }
      let el = blocks.get(id) ?? null, blk: Id | undefined = id;
      if (!el) {
        // (found already, and still there)
        const was = this.anchorEls.get(id);
        blk = was?.isConnected ? this.anchorBlock.get(id) : (home ??= untrack(() => this.homes()))(id);
        el = was?.isConnected ? was : ((blk && blocks.get(blk)?.querySelector(`.ch[data-nx="${id}"]`)) || null);
        if (!el || !blk) return null;
        this.anchorEls.set(id, el);
      }
      this.anchorBlock.set(id, blk);
      // (in a column: across with it)
      return { x: left + this.ed.sheets.shiftX(blk), y: Math.round(el.getBoundingClientRect().top - top) };
    };
  }
  /** The block each anchor was last seen in (for anchors that have gone since), and its element. */
  private anchorBlock = new Map<Id, Id>();
  private anchorEls = new Map<Id, Element>();

  /** Which block an anchor is in now: itself, or the one with the character (undefined: it's gone). */
  private homes(): (id: Id) => Id | undefined {
    const blocks = this.ed.doc.blocks, byId = new Map(blocks.map((b) => [b.id, b]));
    return (id) => {
      if (byId.has(id)) return id;
      const b = byId.get(this.anchorBlock.get(id) ?? '');
      if (b && this.ed.itemIds(b).has(id)) return b.id;
      // (not seen yet, or now in another block: look for it)
      return blocks.find((x) => this.ed.itemIds(x).has(id))?.id;
    };
  }

  /** Measure where the blocks with drawings on them are (after each layout). */
  measure() {
    const ink = this.ed.doc.ink;
    if (!ink?.length && !Object.keys(this.inkAt).length) return;
    const next: Record<Id, Pt> = {}, find = this.finder();
    for (const s of ink ?? []) if (!next[s.at]) next[s.at] = find(s.at) ?? this.inkAt[s.at] ?? { x: this.textLeft(), y: 0 };
    for (const id of this.anchorEls.keys()) if (!next[id]) this.anchorEls.delete(id);
    const old = this.inkAt;
    const same = Object.keys(next).length === Object.keys(old).length && Object.entries(next).every(([k, p]) => old[k] && old[k].x === p.x && old[k].y === p.y);
    if (!same) this.inkAt = next;
  }

  /**
   * What a drawing whose top is at page height y is pinned to: in the last block starting
   * above it (not a table row), the first character of the line there; a block with no
   * text, the block.
   */
  private anchorAt(y: number, across = 0): { id: Id; off: Pt } | null {
    const page = this.page;
    if (!page) return null;
    const top = page.getBoundingClientRect().top;
    let best: HTMLElement | null = null;
    const cols = Object.keys(this.ed.sheets.shift).length > 0;
    if (cols) {
      // in columns: the block in the column it's over, starting nearest above it
      const g = this.ed.sheets.geo!, step = g.colW + g.colGap;
      const col = Math.max(0, Math.min(g.columns - 1, Math.floor((across - this.textLeft()) / step)));
      let bestTop = -Infinity;
      for (const el of page.querySelectorAll<HTMLElement>('[data-bid]')) {
        if (el.classList.contains('tr') || Math.round(this.ed.sheets.shiftX(el.dataset.bid) / step) !== col) continue;
        const t = el.getBoundingClientRect().top - top;
        if (t <= y && t > bestTop) (best = el), (bestTop = t);
      }
    }
    // (none there: the last block starting above it, in any column)
    if (!best)
      for (const el of page.querySelectorAll<HTMLElement>('[data-bid]')) {
        if (el.classList.contains('tr')) continue;
        if (best && el.getBoundingClientRect().top - top > y) break;
        best = el;
      }
    if (!best) return null;
    const bid = best.dataset.bid!;
    const x = this.textLeft() + this.ed.sheets.shiftX(bid);
    const chars = [...best.querySelectorAll<HTMLElement>(':scope > .ch[data-nx]')];
    if (chars.length) {
      // the line at (or after) y, and its first character
      let i = chars.findIndex((c) => c.getBoundingClientRect().bottom - top >= y);
      if (i < 0) i = chars.length - 1;
      const line = chars[i].getBoundingClientRect().top;
      while (i > 0 && Math.abs(chars[i - 1].getBoundingClientRect().top - line) < 2) i--;
      const id = chars[i].dataset.nx!;
      this.anchorBlock.set(id, bid);
      return { id, off: { x, y: Math.round(chars[i].getBoundingClientRect().top - top) } };
    }
    return { id: bid, off: { x, y: Math.round(best.getBoundingClientRect().top - top) } };
  }

  /**
   * Put a target's shapes back, as given in its coordinates. On the note, the shapes in
   * `changed` are pinned again to the block under their top; the others stay as they were.
   */
  private write(list: Shape[], changed?: Set<Id>, t: Target | null = this.on) {
    if (!t) return;
    // (what's drawn on a graph goes where the graph's values go; what's drawn or moved onto one is on it)
    if (list.some((s) => s.k === 'plot')) {
      const f = followGraphs(this.shapes(t), list, changed ?? null, (s) => this.layoutOf(s));
      list = f.list;
      if (changed) changed = new Set([...changed, ...f.moved]);
    }
    changed ??= new Set(list.map((s) => s.id));
    if (t.kind === 'block') {
      const blk = this.blockOf(t.id);
      if (!blk) return;
      blk.shapes = list;
      // the canvas grows to hold what's drawn below its bottom
      const b = boundsOf(list);
      if (b && b.y + b.h + 16 > (blk.h ?? DIAGRAM_H)) blk.h = Math.ceil(b.y + b.h + 24);
      this.ed.forgetBlock(blk);
      return;
    }
    const old = new Map((this.ed.doc.ink ?? []).map((s) => [s.id, s]));
    const out: Placed[] = [];
    const at = { ...this.inkAt };
    // (anchors are measured on the page as it's shown; shapes are kept at no zoom)
    const z = this.ed.zoom;
    const find = lookupIn(list);
    const place = (s: Shape): Placed | null => {
      if (!changed.has(s.id) && old.has(s.id)) return old.get(s.id)!;
      // (what's drawn on a graph is pinned where the graph is, so the two go together as the text moves)
      const pin = s.on ? placed.get(s.on) : undefined, o = pin && at[pin.at];
      if (pin && o) return { ...(moved(s, -o.x / z, -o.y / z) as Shape), at: pin.at } as Placed;
      const bx = bounds(s, find);
      const a = this.anchorAt(bx.y * z, bx.x * z);
      if (!a) return null;
      at[a.id] = a.off;
      return { ...(moved(s, -a.off.x / z, -a.off.y / z) as Shape), at: a.id } as Placed;
    };
    // (the graphs first: what's on them is pinned with them)
    const placed = new Map<Id, Placed>();
    for (const s of list) {
      const p = s.k === 'plot' ? place(s) : null;
      if (p) placed.set(s.id, p);
    }
    for (const s of list) {
      const p = s.k === 'plot' ? placed.get(s.id) : place(s);
      if (p) out.push(p);
    }
    this.inkAt = at;
    this.ed.doc.ink = InkList.keep(out) ?? [];
    this.ed.changed();
  }

  /** A 2D graph's plotting area and the x and y it shows (null for a 3D one), as it's drawn. */
  private layoutOf(s: BoxShape): GraphView | null {
    const defs = this.ed.mathEd.plotDefs;
    const key = JSON.stringify([s.x, s.y, s.w, s.h, s.label, s.params, s.hidden, s.tables, s.meets]) + defsKey(s.label ?? '', defs);
    const kept = this.layouts.get(key);
    if (kept !== undefined) return kept;
    const spec = parsePlot(s.label ?? '', { defs, values: s.params, hidden: s.hidden, tables: s.tables, meets: s.meets });
    const g = spec.three ? null : plotGeometry(spec, s, undefined, plotLook(s));
    const v = g && { area: g.area, x: g.ranges.x, y: g.ranges.y };
    if (this.layouts.size > 32) this.layouts.clear();
    this.layouts.set(key, v);
    return v;
  }
  private layouts = new Map<string, GraphView | null>();

  /** Pointer position in a target's coordinates. */
  private toSurface(e: { clientX: number; clientY: number }, t: Target | null = this.on): Pt {
    return roundPt(this.rawSurface(e, t));
  }

  private rawSurface(e: { clientX: number; clientY: number }, t: Target | null = this.on): Pt {
    if (t?.kind === 'block') {
      const p = svgPoint(this.canvas(t.id), e);
      if (p) {
        const blk = this.blockOf(t.id);
        return { x: Math.max(0, Math.min(blk?.w ?? 1e6, p.x)), y: Math.max(0, p.y) };
      }
    }
    const o = this.page?.getBoundingClientRect(), z = this.ed.zoom;
    return { x: (e.clientX - (o?.left ?? 0)) / z, y: (e.clientY - (o?.top ?? 0)) / z };
  }

  /** A diagram's canvas (its svg). */
  canvas(id: Id): SVGSVGElement | null {
    return this.page?.querySelector(`[data-diagram="${id}"] svg.canvas`) ?? null;
  }

  /**
   * A press beside the page, on the note: nothing is drawn from there (it would be out of
   * reach, and never in a PDF). What's drawn on the page and goes past its side is cut off
   * there (see NoteInk.svelte), not stopped.
   */
  private besidePage(e: { clientX: number }): boolean {
    // (an endless canvas has no side)
    if (this.ed.sheets.canvas) return false;
    const r = this.page?.getBoundingClientRect();
    return !!r && (e.clientX < r.left || e.clientX > r.right);
  }

  /** A box in a target's coordinates, as a box on the page (for the label editor over it). */
  pageBox(b: Box, t: Target | null = this.on): Box {
    if (t?.kind !== 'block') {
      const z = this.ed.zoom;
      return { x: b.x * z, y: b.y * z, w: b.w * z, h: b.h * z };
    }
    const svg = this.canvas(t.id), page = this.page;
    const m = svg?.getScreenCTM();
    if (!svg || !m || !page) return b;
    const o = page.getBoundingClientRect();
    const p = new DOMPoint(b.x, b.y).matrixTransform(m);
    return { x: p.x - o.left, y: p.y - o.top, w: b.w * m.a, h: b.h * m.d };
  }

  /** Snapping to the grid (and a line's end to a box's edge): in a diagram, as set, alt the other way; ctrl held, none. */
  private snapping(e: Mods): boolean {
    return this.on?.kind === 'block' && this.ed.config.sketch.snap !== !!e.altKey && !e.ctrlKey && !e.metaKey;
  }
  /** In a diagram, a point on its grid (see snapping). */
  private snap(p: Pt, e: Mods): Pt {
    if (!this.snapping(e)) return p;
    return { x: Math.round(p.x / GRID) * GRID, y: Math.round(p.y / GRID) * GRID };
  }
  private snapBy(d: number, e: Mods): number {
    return this.snapping(e) ? Math.round(d / GRID) * GRID : d;
  }
  /**
   * Snapping to other shapes, and lines joined where they meet: as set (s, the bar's magnet, the
   * ring); ctrl held while dragging: not.
   */
  joining(e: Mods = {}): boolean {
    return this.ed.config.sketch.join && !e.ctrlKey && !e.metaKey;
  }
  /** Snapping to other shapes, on or off (for good: it's the setting). */
  toggleJoin() {
    const join = !this.ed.config.sketch.join;
    // (a note that sets it for itself: there)
    if (getPath(this.ed.doc.settings, 'sketch.join') !== undefined) this.ed.setNoteSetting('sketch.join', join);
    else this.ed.setConfig('sketch.join', join);
    this.ed.flash(join ? 'snapping to shapes on' : 'snapping to shapes off');
  }
  /**
   * A line's end put at p: on another line's end or along a line near it, else on a box there,
   * else free (on the grid, if snapping). `not`: lines it mustn't go on; `notBox`: a box it
   * mustn't (the one its other end is on).
   */
  private endFor(p: Pt, type: string, e: Mods, not: Set<Id> = new Set(), notBox?: Id): End {
    this.snapAt = null;
    if (!this.joining(e)) return roundPt(p);
    const s = snapEnd(this.shapes(), p, this.tol(type), not);
    if (s) return (this.snapAt = s.p), s.end;
    return this.endAt(this.snap(p, e), this.endTarget(p, type, e, notBox), e);
  }
  /**
   * The box a line's end at p goes on: snapping, one it's on or near (it meets the edge);
   * else only one it's inside (it stays where it is on it).
   */
  private endTarget(p: Pt, type: string, e: Mods, not?: Id): BoxShape | null {
    return attachTarget(this.shapes(), p, this.snapping(e) ? this.tol(type) : 0, not);
  }
  /** A line's end at p: on a box there (see endTarget), or free. */
  private endAt(p: Pt, box: BoxShape | null | undefined, e: Mods): End {
    if (!box) return roundPt(p);
    return this.snapping(e) ? { ...roundPt(p), to: box.id } : endOn(p, box);
  }

  /** How far (in the target's units) a pointer may be from something to pick it. */
  private tol(type: string): number {
    const t = TOL[type] ?? 5;
    const svg = this.on?.kind === 'block' ? this.canvas(this.on.id) : null;
    return t / (svg ? svgScale(svg) : this.ed.zoom || 1);
  }

  // ── starting and stopping ──

  /** Start drawing on a target (the note, or a diagram block). */
  enter(t: Target, o: { auto?: boolean; tool?: Tool } = {}) {
    // (drawing off stops drawing on the note; a diagram is a figure, still drawn in)
    if (t.kind === 'free' && !this.ed.allowed('drawing')) return;
    const same = this.on && JSON.stringify(this.on) === JSON.stringify(t);
    if (!same) this.sel = [];
    this.on = t;
    this.auto = !!o.auto;
    if (o.tool) this.tool = o.tool;
    if (this.ed.mode !== 'sketch') this.ed.setMode('sketch');
    if (t.kind === 'block') {
      const b = this.ed.doc.blocks.findIndex((x) => x.id === t.id);
      if (b >= 0) this.ed.placeCaret(b, 0);
    }
    this.ed.touch();
  }

  /** The diagram being drawn on isn't in the note any more (its making undone). */
  get gone(): boolean {
    return this.on?.kind === 'block' && !this.blockOf(this.on.id);
  }

  /** Stop drawing: back to the text (after a diagram: at it). */
  exit() {
    if (!this.on) return;
    this.commitLabel();
    this.on = null;
    this.auto = false;
    this.lastDown = null;
    this.sel = [];
    this.draft = null;
    this.marquee = null;
    this.g = null;
    this.cursor = null;
    if (this.ed.mode === 'sketch') this.ed.setMode('text');
  }

  /** Drawing on the note, on or off (the toolbar's pen, ctrl+shift+d). */
  toggleFree() {
    if (this.on?.kind === 'free') this.exit();
    else this.enter({ kind: 'free' }, { tool: this.tool === 'select' || this.tool === 'eraser' ? 'pen' : this.tool });
  }

  /** A new diagram block at the caret, drawn on at once. */
  insertDiagram() {
    const ed = this.ed;
    // as wide as the text (the page less its margins)
    const page = ed.page, cs = page && getComputedStyle(page);
    // (at no zoom: a diagram's own units)
    const inner = page && cs ? (page.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) / ed.zoom : 720;
    const w = Math.round(Math.min(Math.max(200, inner), 1200));
    const d = Object.assign(block([], 'diagram'), { w, h: DIAGRAM_H, shapes: [] as Shape[] });
    ed.insertBlock(d);
    this.enter({ kind: 'block', id: d.id }, { tool: 'rect' });
  }

  /** Fingers draw (no pen seen, or set so), or scroll. */
  get touchDraws(): boolean {
    const t = this.ed.config.sketch.touch;
    return t === 'draw' || (t === 'auto' && !this.penSeen);
  }

  private sawPen() {
    this.lastPen = performance.now();
    if (!this.penSeen) {
      this.penSeen = true;
      try {
        localStorage.setItem('notex.penSeen', '1');
      } catch {}
    }
  }

  /** A pen hovering (or leaving): fingers then are a palm, and the page doesn't pan under the pen. */
  penHover(e: PointerEvent, near: boolean) {
    if (e.pointerType !== 'pen') return;
    this.sawPen();
    clearTimeout(this.penTimer);
    this.penNear = near;
    // (some pens never say they've gone)
    if (near) this.penTimer = setTimeout(() => (this.penNear = false), 2000);
  }

  // ── pointers ──

  /**
   * A pointer went down on the page. Returns whether drawing took it (the editor then
   * leaves it alone). `canvas`: the diagram it went down on, if any.
   */
  pointerDown(e: PointerEvent, canvas: Id | null): boolean {
    const ed = this.ed;
    const type = e.pointerType;
    this.eraserButton(e);
    if (type === 'pen') {
      this.sawPen();
      // (a lift that never came, or a finger still down: the pen goes first)
      const g = this.g;
      if (g && g.id !== e.pointerId) {
        if (g.id === this.penId) this.pointerUp(new PointerEvent('pointerup', { pointerId: g.id, pointerType: 'pen', clientX: e.clientX, clientY: e.clientY }));
        else this.cancelGesture();
      }
      this.penId = e.pointerId;
    }
    // (drawing off in this note: a pen or finger works as a mouse, but for in a diagram)
    if (!this.on && !ed.config.allow.drawing && !canvas) return false;
    // a palm while the pen is near or drawing
    if (type === 'touch' && (this.penNear || performance.now() - this.lastPen < 600 || (this.g && this.g.id === this.penId))) return !!this.on || this.penSeen;
    if (this.g && e.pointerId !== this.g.id) {
      // a second finger: whatever the first was doing stops; the two of them zoom the page
      if (type === 'touch') this.dropDrafts();
      const first = this.fingers.get(this.g.id);
      if (type === 'touch' && first && this.g.k !== 'pinch' && this.g.k !== 'gpinch') {
        this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        // (on a graph: the graph zooms, not the page)
        const gp = this.graphPinch(this.g.id, first, e);
        if (gp) return (this.g = gp), true;
        const d0 = Math.max(10, Math.hypot(e.clientX - first.x, e.clientY - first.y));
        this.g = { k: 'pinch', id: this.g.id, other: e.pointerId, d0, c0: { x: (e.clientX + first.x) / 2, y: (e.clientY + first.y) / 2 }, k1: 1 };
      } else if (type === 'touch' && this.g.k !== 'pinch' && this.g.k !== 'gpinch') this.g = { k: 'pan', id: e.pointerId, y: e.clientY, x: e.clientX, t: e.timeStamp, v: 0, sx: e.clientX, sy: e.clientY };
      return true;
    }
    if (type === 'touch') this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const eraserEnd = type === 'pen' && (e.button === 5 || (e.buttons & 32) !== 0);
    // the pen's side button held: it selects (and moves what it picks), whatever the tool
    const barrel = type === 'pen' && !eraserEnd && (e.button === 2 || (e.buttons & 2) !== 0);
    if (barrel) this.menuAfterBarrel = performance.now();
    // (a tap of it, not a drag: the ring menu there, once it's up)
    this.barrelDown = barrel ? { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, t: e.timeStamp, air: !(e.pressure > 0) } : null;
    // (some drivers send the side button pressed while the pen hovers: it waits for the tip to touch
    // down before it selects or moves anything; let go first, it was a tap, for the ring menu)
    if (barrel && !(e.pressure > 0)) {
      this.g = { k: 'air', id: e.pointerId };
      return true;
    }
    // (the eraser button pressed in the air: it erases nothing till the tip touches down; let go
    // first, it was a tap: twice quickly is an undo)
    if (eraserEnd && !(e.pressure > 0)) {
      this.g = { k: 'airErase', id: e.pointerId, t: e.timeStamp };
      return true;
    }
    if (!this.on) {
      const penDraws = type === 'pen' && ed.config.sketch.penDraws && (ed.mode === 'text' || ed.mode === 'math' || ed.mode === 'style');
      if (penDraws) {
        const tool = eraserEnd ? 'eraser' : this.tool === 'select' ? 'pen' : this.tool;
        // (beside the page: no drawing there; the pen is a mouse)
        if (!canvas && tool !== 'eraser' && this.besidePage(e)) return false;
        this.enter(canvas ? { kind: 'block', id: canvas } : { kind: 'free' }, { auto: true, tool });
      } else if (canvas && e.button === 0 && type !== 'pen') {
        // a click (or tap) on a diagram: into it, to select and move what's there
        this.enter({ kind: 'block', id: canvas }, { tool: 'select' });
        if (type === 'touch') return true;
      } else if (type === 'touch' && this.penSeen && ed.config.sketch.penDraws) {
        // (the page doesn't scroll by itself while a pen may draw on it: fingers scroll it here)
        this.g = { k: 'pan', id: e.pointerId, y: e.clientY, x: e.clientX, t: e.timeStamp, v: 0, sx: e.clientX, sy: e.clientY };
        this.holdForMenu(e);
        return true;
      } else return false;
    } else if (this.on.kind === 'block' && canvas !== this.on.id) {
      if (canvas) this.enter({ kind: 'block', id: canvas }, { tool: this.tool });
      else {
        // outside the diagram: back to the text, the click acting there
        this.exit();
        return false;
      }
    }
    if (e.button === 2 && !barrel) return false;
    this.commitLabel();
    if (type === 'touch' && !this.touchDraws) {
      this.g = { k: 'pan', id: e.pointerId, y: e.clientY, x: e.clientX, t: e.timeStamp, v: 0, sx: e.clientX, sy: e.clientY };
      this.holdForMenu(e);
      return true;
    }
    const p = this.toSurface(e);
    const tool: Tool = eraserEnd ? 'eraser' : barrel ? 'select' : this.tool;
    // beside the page, drawing on the note: nothing drawn (erasing and selecting still work
    // there, for what was drawn there before)
    if (this.on?.kind === 'free' && tool !== 'eraser' && tool !== 'select' && this.besidePage(e)) return true;
    const id = e.pointerId;
    this.lastType = type;
    // a second press soon after, near the first: a double-click (or double tap)
    const now = e.timeStamp, last = this.lastDown;
    this.double = !!last && now - last.t < 450 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 8;
    this.lastDown = this.double ? null : { t: now, x: e.clientX, y: e.clientY };
    if (tool !== 'select' && tool !== 'eraser' && this.sel.length && this.handleAt(p, type)) {
      // (a handle of what's selected, whatever the tool: it resizes, as the box just drawn by pen)
      this.selectDown(e, p);
    } else if (type === 'pen' && !barrel && SHAPE_TOOLS.includes(tool) && this.sel.length) {
      // (a shape just drawn by pen stays selected, the tool kept: its edges resize it (above), a press a
      // little way off its lines moves it; anywhere else, inside it too, lets it go first, drawing nothing)
      if (this.offLines(p, type)) {
        this.g = { k: 'move', id, from: p, orig: this.selected.map((s) => structuredClone($state.snapshot(s) as Shape)), start: $state.snapshot(this.shapes()) as Shape[], done: false };
      } else this.sel = [];
    } else if (tool === 'eraser') {
      // (drawing or erasing: nothing stays selected)
      this.sel = [];
      this.g = { k: 'erase', id, last: p, hit: false };
      this.eraseTo(p, type);
    } else if (tool === 'pen' || tool === 'marker') {
      this.sel = [];
      const hl = tool === 'marker';
      this.g = { k: 'draw', id, pen: type === 'pen' && !hl, pts: [p.x, p.y, this.pressure(e)], ts: [e.timeStamp], hl };
      this.draft = { ...inkShape(this.g.pts.slice(), type === 'pen' && !hl, this.style()), ...(hl ? { hl: true as const } : {}) };
    } else if (tool === 'select') this.selectDown(e, p);
    else if (tool === 'text') {
      const hit = attachTarget(this.shapes(), p, this.tol(type));
      if (hit) return this.select([hit.id]), this.editLabel(hit.id), true;
      const q = this.snap(p, e);
      this.addBox('text', { x: q.x, y: q.y - 12, w: 40, h: 24 });
    } else if (tool === 'line' || tool === 'arrow') {
      const a = this.endFor(p, type, e);
      const from = { x: a.x, y: a.y };
      this.g = { k: 'shape', id, from, raw: p, tool, a, moved: false };
      this.draft = lineShape(a, { ...from }, tool === 'arrow' ? 'end' : 'none', this.style());
    } else {
      const from = this.snap(p, e);
      this.g = { k: 'shape', id, from, raw: p, tool, moved: false };
      this.draft = this.shapeFor(tool, from, from, e.shiftKey);
    }
    this.ed.touch();
    return true;
  }

  pointerMove(e: PointerEvent) {
    this.eraserButton(e);
    const g = this.g;
    // (the side button dragged, not tapped: no ring menu when it's let go)
    const bd = this.barrelDown;
    if (bd && bd.id === e.pointerId && Math.hypot(e.clientX - bd.x, e.clientY - bd.y) >= 6) bd.moved = true;
    if (this.fingers.has(e.pointerId)) this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g?.k === 'pinch' && (e.pointerId === g.id || e.pointerId === g.other)) {
      const a = this.fingers.get(g.id), b = this.fingers.get(g.other);
      if (a && b) {
        g.k1 = Math.hypot(a.x - b.x, a.y - b.y) / g.d0;
        this.ed.pinchPreview(g.k1, g.c0);
      }
      return;
    }
    if (g?.k === 'gpinch' && (e.pointerId === g.id || e.pointerId === g.other)) return this.pinchGraph(g);
    if (!g && this.on && e.pointerType !== 'touch') return void (this.cursor = this.cursorAt(this.toSurface(e), e.pointerType));
    if (!g || e.pointerId !== g.id) return;
    // (the pen in the air again, its lift never said: it lifted)
    if (e.pointerType === 'pen' && !e.buttons && !(e.pressure > 0) && g.k !== 'air' && g.k !== 'airErase') return this.pointerUp(e);
    if (g.k === 'airErase') {
      // (the tip down, the eraser button still held: erasing from there)
      if (e.pressure > 0) (this.g = null), this.pointerDown(e, this.canvasAt(e));
      return;
    }
    if (g.k === 'air') {
      // (the tip down, the side button still held: as if pressed there)
      if (e.pressure > 0 && e.buttons & 2) (this.g = null), this.pointerDown(e, this.canvasAt(e));
      return;
    }
    if (g.k === 'pan') return this.panTo(e);
    if (g.k === 'resize') return this.resizeTo(e);
    // every point the pen went through (the browser coalesces them between frames)
    const evs = (g.k === 'draw' || g.k === 'lasso') && typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    const p = this.toSurface(e);
    switch (g.k) {
      case 'draw': {
        let went = false;
        for (const c of evs.length ? evs : [e]) {
          const q = this.toSurface(c);
          const n = g.pts.length;
          if (Math.hypot(q.x - g.pts[n - 3], q.y - g.pts[n - 2]) < 0.6) continue;
          g.pts.push(q.x, q.y, this.pressure(c));
          g.ts.push(c.timeStamp);
          went = true;
        }
        if (!went) break;
        // held still a moment: the shape it was meant to be (moving on: a stroke again)
        if (g.snapped && Math.hypot(p.x - g.pts[g.pts.length - 3], p.y - g.pts[g.pts.length - 2]) < 6) break;
        g.snapped = undefined;
        clearTimeout(g.still);
        if (this.ed.config.sketch.straighten) g.still = setTimeout(() => this.straighten(g), HOLD_MS);
        this.draft = { ...(this.draft as Shape), pts: g.pts.slice() } as Shape;
        break;
      }
      case 'shape': {
        g.moved ||= Math.hypot(p.x - g.raw.x, p.y - g.raw.y) > 3;
        if (g.a) {
          // (shift: at a multiple of 15°)
          let b = p;
          if (e.shiftKey) {
            const ang = Math.round(Math.atan2(b.y - g.from.y, b.x - g.from.x) / (Math.PI / 12)) * (Math.PI / 12), len = Math.hypot(b.x - g.from.x, b.y - g.from.y);
            b = { x: g.from.x + Math.cos(ang) * len, y: g.from.y + Math.sin(ang) * len };
          }
          this.draft = lineShape(g.a, this.endFor(b, e.pointerType, e, new Set(), g.a.to), g.tool === 'arrow' ? 'end' : 'none', this.style());
        } else this.draft = this.shapeFor(g.tool, g.from, this.snap(p, e), e.shiftKey);
        break;
      }
      case 'erase':
        this.eraseTo(p, e.pointerType);
        break;
      case 'move': {
        let dx = this.snapBy(p.x - g.from.x, e), dy = this.snapBy(p.y - g.from.y, e);
        if (!g.done && Math.hypot(p.x - g.from.x, p.y - g.from.y) < 2) return;
        if (!g.done) this.ed.checkpoint('style'), (g.done = true);
        const ids = new Set(g.orig.map((s) => s.id));
        const join = this.joining(e);
        this.snapAt = null;
        if (join) {
          // (one of its points onto one of another shape's, when near)
          const sn = snapMove(g.orig, g.start.filter((s) => !ids.has(s.id)), { x: dx, y: dy }, this.tol(e.pointerType), lookupIn(g.start));
          (dx = sn.d.x), (dy = sn.d.y), (this.snapAt = sn.at);
        }
        const by = new Map(g.orig.map((s) => [s.id, moved(s, dx, dy)]));
        // (what's drawn on a graph that moves goes along: the list is made again from the start each time, see ongraph.ts)
        for (const s of g.start) if (s.on && ids.has(s.on) && !ids.has(s.id)) by.set(s.id, moved(s, dx, dy));
        let list = g.start.map((s) => by.get(s.id) ?? s), changed = new Set(by.keys());
        // (the lines joined to what moved: their ends go with it; ctrl held, it comes away from them)
        if (join) {
          const [kept, more] = keepJoined(g.start, list, ids);
          (list = kept), (changed = new Set([...changed, ...more]));
        }
        this.write(list, changed);
        break;
      }
      case 'handle':
        this.dragHandle(g, this.snap(p, e), e);
        break;
      case 'turn': {
        // (as if held: across turns it round its upright axis, its front following the pointer;
        // up and down tip it, looking from higher or lower)
        if (!g.done && Math.hypot(p.x - g.from.x, p.y - g.from.y) < 2) return;
        g.done = true;
        const z = this.ed.zoom;
        const view = turned([g.view[0] + ((p.x - g.from.x) * z) / 2, g.view[1] + ((p.y - g.from.y) * z) / 2]);
        // shown once a frame, however fast the pointer's events come (the note itself changes when it's let go)
        g.last = view;
        cancelAnimationFrame(this.turnFrame);
        this.turnFrame = requestAnimationFrame(() => (this.turning = { id: g.sid, view }));
        break;
      }
      case 'shift': {
        if (!g.done && Math.hypot(p.x - g.from.x, p.y - g.from.y) < 2) return;
        if (!g.done) this.ed.checkpoint('style');
        g.done = true;
        const dx = ((p.x - g.from.x) / g.w) * (g.xr[1] - g.xr[0]), dy = ((p.y - g.from.y) / g.h) * (g.yr[1] - g.yr[0]);
        this.showRanges(g.sid, [g.xr[0] - dx, g.xr[1] - dx], [g.yr[0] + dy, g.yr[1] + dy]);
        break;
      }
      case 'marquee': {
        const r = boxOf(g.from, p);
        this.marquee = r;
        this.sel = [...new Set([...g.add, ...wholeGroups(this.shapes(), shapesIn(this.shapes(), r).map((s) => s.id))])];
        break;
      }
      case 'lasso': {
        for (const c of evs.length ? evs : [e]) {
          const q = this.rawSurface(c), last = g.pts[g.pts.length - 1];
          if (Math.hypot(q.x - last.x, q.y - last.y) >= 2) g.pts.push(q);
        }
        this.lasso = g.pts.slice();
        this.sel = [...new Set([...g.add, ...wholeGroups(this.shapes(), shapesInLasso(this.shapes(), g.pts).map((s) => s.id))])];
        break;
      }
    }
    // (no touch: what's drawn shows by itself; the note is laid out again once the pointer is up)
  }

  /** The diagram under the pointer, if any. */
  private canvasAt(e: { clientX: number; clientY: number }): Id | null {
    const svg = document.elementFromPoint(e.clientX, e.clientY)?.closest('svg.canvas');
    return (svg?.closest('[data-diagram]') as HTMLElement | null)?.dataset.diagram ?? null;
  }

  /** Where the pen's side button went down (a tap of it opens the ring menu). */
  private barrelDown: { x: number; y: number; id: number; moved: boolean; t: number; air: boolean } | null = null;
  /** A finger held still while it scrolls: the ring menu, after a moment. */
  private holdTimer: ReturnType<typeof setTimeout> | undefined;
  private holdFrom: { x: number; y: number } | null = null;

  /** A finger went down to scroll: held still a moment, it opens the ring menu there instead. */
  private holdForMenu(e: PointerEvent) {
    clearTimeout(this.holdTimer);
    const id = e.pointerId, x = e.clientX, y = e.clientY;
    this.holdFrom = { x, y };
    this.holdTimer = setTimeout(() => {
      if (this.g?.k !== 'pan' || this.g.id !== id || !this.holdFrom) return;
      this.g = null;
      this.holdFrom = null;
      this.ed.ring.open(x, y, id);
      this.ed.touch();
    }, 500);
  }

  /** What a pointer was doing, dropped (a long press became the ring menu). */
  cancelGesture() {
    clearTimeout(this.holdTimer);
    this.dropDrafts();
    this.g = null;
  }
  /** What's shown of a gesture that isn't finished (a stroke, a shape, a loop round what to select), gone. */
  private dropDrafts() {
    cancelAnimationFrame(this.turnFrame);
    this.turning = null;
    if (this.g?.k === 'draw') clearTimeout(this.g.still);
    this.draft = null;
    this.marquee = null;
    this.lasso = null;
    this.snapAt = null;
  }
  /** The pen last pressed on the page: while it's down, fingers are a palm. */
  private penId: number | null = null;

  /** When the pen's eraser button went down with the pen in the air (null: it isn't down). */
  private eraserFrom: number | null = null;
  /**
   * The pen's eraser button pressed and let go with the pen in the air, however the pen's driver
   * sends it (a press and a lift of its own, or the buttons of the pen's moves changing as it
   * hovers): a tap of it, if it was short and the pen didn't touch down meanwhile.
   */
  eraserButton(e: PointerEvent) {
    if (e.pointerType !== 'pen') return;
    this.penSwap(e);
    const held = (e.buttons & 32) !== 0 && !(e.pressure > 0);
    if (held && this.eraserFrom === null) this.eraserFrom = e.timeStamp;
    else if (!held && this.eraserFrom !== null) {
      const from = this.eraserFrom;
      this.eraserFrom = null;
      if (!(e.pressure > 0) && e.timeStamp - from < 400) this.eraserTap();
    }
  }

  /** The pen as last seen: its pointer, where and when. */
  private lastPenAt: { id: number; x: number; y: number; t: number } | null = null;
  /** The pen's pointer changed in place in a row (each within ERASER_TAPS_MS of the last), and when the last was. */
  private swaps = { n: 0, t: -Infinity };
  /**
   * Some pens' drivers send the eraser button as the pen turning into an eraser and back, which
   * the browser sees as the pen going and a new one coming where it was (a new pointer, its
   * buttons saying nothing). Each is the button going down or up: two make a tap, so four in a
   * row are a double tap (an undo), and each two after that another tap.
   */
  private penSwap(e: PointerEvent) {
    const was = this.lastPenAt;
    this.lastPenAt = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
    // (the tip touching: writing, not the eraser button, whatever its pointers do)
    if (e.pressure > 0) return void (this.swaps.n = 0);
    if (!was || was.id === e.pointerId) return;
    // (gone and back somewhere else, or a while later: the pen taken away and brought back)
    if (e.timeStamp - was.t > 250 || Math.hypot(e.clientX - was.x, e.clientY - was.y) > 40) return;
    this.swaps = { n: e.timeStamp - this.swaps.t < ERASER_TAPS_MS ? this.swaps.n + 1 : 1, t: e.timeStamp };
    if (this.swaps.n === 2) this.backToPen();
    else if (this.swaps.n >= 4 && this.swaps.n % 2 === 0 && this.ed.config.sketch.eraserTaps) this.ed.undo(), this.ed.touch();
  }

  /** The eraser button's taps in a row (each within ERASER_TAPS_MS of the last), and when the last was. */
  private taps = { n: 0, t: -Infinity };
  /**
   * The pen's eraser button tapped in the air: the first tap in a row puts another tool down for
   * the pen; the second undoes, and so does each one after it.
   */
  private eraserTap() {
    const now = performance.now();
    this.taps = { n: now - this.taps.t < ERASER_TAPS_MS ? this.taps.n + 1 : 1, t: now };
    if (this.taps.n === 1) this.backToPen();
    else if (this.ed.config.sketch.eraserTaps) this.ed.undo(), this.ed.touch();
  }

  /** Drawing with another tool: back to the pen (a tap of the pen's eraser button). */
  private backToPen() {
    if (!this.on || this.tool === 'pen') return;
    this.tool = 'pen';
    this.ed.touch();
  }

  /** When the pen's side button last went down (the right-click the browser makes of it is swallowed). */
  private menuAfterBarrel = -Infinity;
  /** Is a right-click now one the pen's side button made (to be ignored)? */
  barrelClick(): boolean {
    return performance.now() - this.menuAfterBarrel < 2000;
  }

  /** The pen's side button pressed where drawing doesn't see it (the ring menu took it): its right-click is ignored too. */
  barrelPressed() {
    this.menuAfterBarrel = performance.now();
  }

  /** The fingers on the page that drawing has (for a pinch: where each is). */
  private fingers = new Map<number, Pt>();

  pointerUp(e: PointerEvent) {
    this.eraserButton(e);
    this.fingers.delete(e.pointerId);
    clearTimeout(this.holdTimer);
    // the pen's side button tapped (not dragged): the ring menu there (on a shape: it's picked first)
    const bd = this.barrelDown;
    if (bd && bd.id === e.pointerId) {
      this.barrelDown = null;
      // (in the air the whole time: a short press, however the pen moved as it hovered)
      if (bd.air ? e.timeStamp - bd.t < BARREL_TAP_MS : !bd.moved && Math.hypot(e.clientX - bd.x, e.clientY - bd.y) < 6) {
        queueMicrotask(() => (this.ed.ring.open(e.clientX, e.clientY), this.ed.touch()));
      }
    }
    const pg = this.g;
    // a finger of a pinch lifted: the zoom it came to (the other finger does nothing more)
    if (pg?.k === 'pinch' && (e.pointerId === pg.id || e.pointerId === pg.other)) {
      this.g = null;
      this.ed.pinchEnd(pg.k1, pg.c0);
      return;
    }
    if (pg?.k === 'gpinch' && (e.pointerId === pg.id || e.pointerId === pg.other)) {
      this.g = null;
      this.ed.touch();
      return;
    }
    const g = this.g;
    if (!g || e.pointerId !== g.id) return;
    this.g = null;
    this.snapAt = null;
    // (a tap of it: see eraserButton)
    if (g.k === 'airErase') return;
    switch (g.k) {
      case 'draw': {
        clearTimeout(g.still);
        // scratched back and forth over a drawing: it erases what it went over instead of staying
        if (!g.snapped && !g.hl && this.ed.config.sketch.scratch && this.scratchOut(g.pts, g.ts, e.pointerType)) {
          this.draft = null;
          break;
        }
        this.ed.checkpoint();
        const pts = simplify(g.pts, g.pen ? 0.25 : g.hl ? 1 : 0.4);
        const s: Shape = g.snapped ?? { ...inkShape(pts, g.pen, this.style()), ...(g.hl ? { hl: true as const } : {}) };
        this.write([...this.shapes(), s], new Set([s.id]));
        this.draft = null;
        break;
      }
      case 'shape': {
        const d = this.draft;
        this.draft = null;
        if (!d) break;
        if (g.moved) {
          this.add(d);
          // a box drawn: its label to type next (Esc leaves it without); not with a pen (no keyboard
          // popping up on a tablet: a graph's window too opens when asked, from the ring or a double tap)
          // (a spiral or a point: the next drawn at once, their labels only when asked)
          if (isBox(d) && d.k !== 'text' && d.k !== 'spiral' && d.k !== 'point' && this.lastType !== 'pen') this.editLabel(d.id);
        }
        // a tap with a box tool: a box of the usual size, centred there (a point right where the tap was)
        else if (BOX_TOOLS.includes(g.tool)) {
          const size = newSize(g.tool), at = { x: g.raw.x - size.w / 2, y: g.raw.y - size.h / 2 };
          this.addBox(g.tool as BoxKind, { ...(g.tool === 'point' ? roundBox({ ...at, ...size }) : this.snap(at, e)), ...size });
        }
        break;
      }
      case 'marquee':
        this.marquee = null;
        break;
      case 'handle': {
        // (a bend point dragged back in line with the points either side: gone, the line straight there)
        const l = g.done && (g.h[0] === 'v' || g.h[0] === 'm') ? this.shapes().find((s) => s.id === g.orig[0].id) : undefined;
        const s = l?.k === 'line' ? straightened(l, lookupIn(this.shapes()), this.tol(e.pointerType) / 2) : l;
        if (l && s !== l) this.write(this.shapes().map((x) => (x.id === l.id ? s! : x)), new Set([l.id]));
        break;
      }
      case 'turn': {
        cancelAnimationFrame(this.turnFrame);
        this.turning = null;
        if (g.done && g.last) this.ed.checkpoint('style'), this.turnTo(g.sid, g.last);
        break;
      }
      case 'lasso':
        this.lasso = null;
        break;
      case 'pan':
        // a tap, not a scroll: as a click there (fingers don't reach the text by themselves while a pen may draw)
        if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 8) {
          if (!this.on) this.ed.mouse.tap(e.clientX, e.clientY);
        } else this.coast(g.v);
        // (a scroll changes nothing: the page mustn't go back to the caret)
        return;
    }
    this.ed.touch();
  }

  /** A pointer was taken away (the browser scrolled, the pen left): drop what it was drawing. */
  pointerCancel(e: PointerEvent) {
    this.fingers.delete(e.pointerId);
    if (this.g?.k === 'pinch' && (e.pointerId === this.g.id || e.pointerId === this.g.other)) {
      const g = this.g;
      this.g = null;
      this.ed.pinchEnd(g.k1, g.c0);
      return;
    }
    if (this.g?.k === 'gpinch' && (e.pointerId === this.g.id || e.pointerId === this.g.other)) {
      this.g = null;
      this.ed.touch();
      return;
    }
    if (!this.g || e.pointerId !== this.g.id) return;
    this.cancelGesture();
    this.ed.touch();
  }

  /** A stroke held still at its end: the line, box, ellipse or diamond it looks like, in its place. */
  private straighten(g: Extract<Gesture, { k: 'draw' }>) {
    if (this.g !== g) return;
    const r = recognize(g.pts);
    if (!r) return;
    const st = this.style();
    // (the highlighter: still a highlighter's stroke, along the shape, its ends joined to nothing)
    if (g.hl) g.snapped = { ...inkShape(outline(r), false, st), hl: true as const };
    else if (r.k === 'line') {
      // (its ends snap to the lines and boxes they're on or near)
      const a = this.endFor(r.a, 'pen', {});
      g.snapped = lineShape(a, this.endFor(r.b, 'pen', {}, new Set(), a.to), 'none', st);
      this.snapAt = null;
    } else g.snapped = boxShape(r.k, roundBox(r.box), st);
    this.draft = g.snapped;
  }

  private pressure(e: PointerEvent): number {
    // ("pen pressure" off: an even line, as a mouse or a finger draws)
    return e.pointerType === 'pen' && this.ed.config.sketch.pressure ? Math.round((e.pressure || 0.5) * 100) / 100 : 0.5;
  }

  private style(): Partial<Shape> {
    return { ...(this.color ? { color: this.color } : {}), ...(this.width !== 2 ? { width: this.width } : {}), ...(this.dash ? { dash: this.dash } : {}) };
  }

  /** The box a tool makes from a to b (shift: square). */
  private shapeFor(tool: Tool, a: Pt, b: Pt, shift = false): Shape {
    if (shift) {
      const s = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      b = { x: a.x + Math.sign(b.x - a.x || 1) * s, y: a.y + Math.sign(b.y - a.y || 1) * s };
    }
    return boxShape(tool as BoxKind, roundBox(boxOf(a, b)), { ...this.style(), ...(this.fill && tool !== 'text' ? { fill: true } : {}) });
  }

  /** Add a shape drawn, selected; its tool kept for the next (the setting), or back to selecting. */
  private add(s: Shape) {
    this.ed.checkpoint();
    this.write([...this.shapes(), s], new Set([s.id]));
    this.select([s.id]);
    // (with a pen, the tool always stays: the next shape is drawn as this one was)
    if (!this.ed.config.sketch.keepTool && this.tool !== 'pen' && this.tool !== 'marker' && this.tool !== 'eraser' && this.lastType !== 'pen') this.tool = 'select';
  }

  /** A new box (or text) where given, selected, its label to type. */
  /** (its label to type then, but for a box drawn with a pen: no keyboard popping up on a tablet) */
  private addBox(k: BoxKind, b: Box, label = k === 'text' || (this.lastType !== 'pen' && k !== 'spiral' && k !== 'point')) {
    const s = boxShape(k, b, { ...this.style(), ...(this.fill && k !== 'text' && k !== 'plot' ? { fill: true } : {}) });
    this.add(s);
    // (a text is nothing till it's typed: the keyboard even for a pen; a graph's window, only when asked)
    if (label) this.editLabel(s.id);
  }

  /** \graph: a diagram with a graph filling it, what to plot to type (picked with the pen: when asked). */
  insertGraph() {
    this.insertDiagram();
    const t = this.on;
    const blk = t?.kind === 'block' ? this.blockOf(t.id) : undefined;
    if (!blk) return;
    const w = blk.w ?? 720;
    this.tool = 'select';
    this.addBox('plot', { x: Math.round(w * 0.12), y: 16, w: Math.round(w * 0.76), h: DIAGRAM_H - 32 }, this.ed.input === 'keys' || this.ed.pointer !== 'pen');
  }

  private eraseTo(p: Pt, type: string) {
    const g = this.g;
    if (g?.k !== 'erase') return;
    const list = this.shapes();
    const gone = erased(list, g.last, p, this.tol(type));
    g.last = p;
    if (!gone.length) return;
    if (!g.hit) this.ed.checkpoint(), (g.hit = true);
    const ids = new Set(gone.map((s) => s.id));
    this.write(...without(list, ids));
    this.sel = this.sel.filter((id) => !ids.has(id));
  }

  /**
   * A stroke scratched quickly back and forth: what it covers, erased (see scratched).
   * False: not a scratch, or it covers nothing.
   */
  private scratchOut(pts: number[], ts: number[], type: string): boolean {
    const passes = scratchPasses(pts, ts);
    if (!passes) return false;
    const list = this.shapes();
    const ids = new Set(scratched(list, passes, this.tol(type)).map((s) => s.id));
    if (!ids.size) return false;
    this.ed.checkpoint();
    this.write(...without(list, ids));
    this.sel = this.sel.filter((id) => !ids.has(id));
    return true;
  }

  // ── selecting, moving, resizing ──

  select(ids: Id[]) {
    this.sel = ids;
  }

  /** The selected shapes' box, with its handles (a single line: its two ends). */
  get selBox(): Box | null {
    const list = this.selected;
    return list.length ? boundsOf(list, lookupIn(this.shapes())) : null;
  }

  /** How far from a handle a pointer may be to take hold of it (a pen's or finger's are drawn bigger: as big to take hold of). */
  private handleReach(type: string): number {
    return this.tol(type) + (type === 'mouse' ? 3 : 6);
  }

  /**
   * Where the handles are: the selection's corners, and the middle of each side long enough to
   * leave room between them to take hold of it and move it; or a lone line's ends, its bend points,
   * and the middle of each stretch of it long enough (dragged, a new bend point).
   */
  handles(): { h: Handle; p: Pt }[] {
    const list = this.selected;
    // (a side's handle and its two corners' take 4 reaches of it; a little more is left to move it by)
    const room = this.handleReach(this.ed.pointer) * 4.5;
    if (list.length === 1 && list[0].k === 'line') {
      const l = list[0] as LineShape, path = linePath(l, lookupIn(this.shapes()));
      const mids = path.slice(1).flatMap((q, i) => (Math.hypot(q.x - path[i].x, q.y - path[i].y) >= room ? [{ h: `m${i}` as Handle, p: pointAlong([path[i], q], 0.5) }] : []));
      return [{ h: 'a', p: path[0] }, { h: 'b', p: path[path.length - 1] }, ...(l.via ?? []).map((p, i) => ({ h: `v${i}` as Handle, p })), ...mids];
    }
    const b = this.selBox;
    if (!b) return [];
    return [
      { h: 'nw', p: { x: b.x, y: b.y } },
      { h: 'ne', p: { x: b.x + b.w, y: b.y } },
      { h: 'sw', p: { x: b.x, y: b.y + b.h } },
      { h: 'se', p: { x: b.x + b.w, y: b.y + b.h } },
      ...(b.w >= room ? [{ h: 'n' as const, p: { x: b.x + b.w / 2, y: b.y } }, { h: 's' as const, p: { x: b.x + b.w / 2, y: b.y + b.h } }] : []),
      ...(b.h >= room ? [{ h: 'w' as const, p: { x: b.x, y: b.y + b.h / 2 } }, { h: 'e' as const, p: { x: b.x + b.w, y: b.y + b.h / 2 } }] : []),
      // (above it, to turn it; not for graphs alone, which stay upright)
      ...(list.some((s) => s.k !== 'plot') ? [{ h: 'rot' as const, p: { x: b.x + b.w / 2, y: b.y - this.handleReach(this.ed.pointer) * 3 } }] : []),
      // (a lone arc: its two ends, to drag round)
      ...(list.length === 1 && list[0].k === 'arc' ? arcEnds(list[0] as BoxShape).map((p, i) => ({ h: `p${i}` as Handle, p })) : []),
      // (a lone polygon: its corners to drag, after the box's so one there is a corner's; the middle of each side long enough, a new corner)
      ...(list.length === 1 && list[0].k === 'polygon' ? this.cornerHandles(list[0] as BoxShape, room) : []),
    ];
  }

  /** The cursor over p: what a press there would do (as pointerDown decides it). */
  private cursorAt(p: Pt, type: string): string | null {
    const tool = this.tool;
    if (tool === 'eraser') return null;
    const h = this.sel.length ? this.handleAt(p, type) : undefined;
    if (h) return HANDLE_CURSOR[h.h] ?? 'move';
    if (tool === 'select') return shapeAt(this.shapes(), p, this.tol(type)) || this.aroundSelection(p, type) ? 'move' : null;
    if (type === 'pen' && SHAPE_TOOLS.includes(tool) && this.sel.length && this.offLines(p, type)) return 'move';
    return null;
  }

  /** The nearest handle within reach of p; else a side of the selection's box near p (its handle shown or not). */
  private handleAt(p: Pt, type: string) {
    const reach = this.handleReach(type);
    let best: { h: Handle; p: Pt } | undefined, d = reach;
    const shown = this.handles();
    for (const h of shown) {
      const e = Math.hypot(h.p.x - p.x, h.p.y - p.y);
      if (e <= d) (best = h), (d = e);
    }
    return best ?? this.sideAt(p, type, new Set(shown.map((h) => h.h)));
  }

  /**
   * The side of the selection's box p is on (the nearest, in a box too small to tell), or undefined.
   * Only a side too short for its handle: one with it shown is resized by it, and moves the shape elsewhere.
   */
  private sideAt(p: Pt, type: string, shown: Set<Handle>): { h: Handle; p: Pt } | undefined {
    const b = this.selBox, list = this.selected;
    if (!b || (list.length === 1 && list[0].k === 'line')) return undefined;
    const t = this.tol(type);
    const across = p.x > b.x && p.x < b.x + b.w, down = p.y > b.y && p.y < b.y + b.h;
    const sides: [Handle, number, boolean][] = [
      ['n', Math.abs(p.y - b.y), across], ['s', Math.abs(p.y - b.y - b.h), across],
      ['w', Math.abs(p.x - b.x), down], ['e', Math.abs(p.x - b.x - b.w), down],
    ];
    let best: Handle | undefined, d = t;
    for (const [h, e, along] of sides) if (along && !shown.has(h) && e <= d) (best = h), (d = e);
    return best && { h: best, p };
  }

  /**
   * Is p a little way off the selected shapes' lines (past where their edges are taken hold of), out
   * or in? A press there moves them, which leaves even a shape too small to have an inside to take
   * hold of a place to move it by.
   */
  private offLines(p: Pt, type: string): boolean {
    const list = this.shapes(), find = lookupIn(list), t = this.tol(type);
    return this.selected.some((s) => nearOutline(s, p, t * 5, find));
  }

  /** Is p on the selection's box or a little way round it (a press there moves it)? */
  private aroundSelection(p: Pt, type: string): boolean {
    const b = this.selBox, t = this.tol(type) * 5;
    return !!b && p.x >= b.x - t && p.x <= b.x + b.w + t && p.y >= b.y - t && p.y <= b.y + b.h + t;
  }

  /**
   * A joint near p (where two or more lines' ends meet): the line drawn last there selected, and
   * its end there as the handle to drag.
   */
  private jointAt(p: Pt, type: string): { h: Handle; p: Pt } | undefined {
    const tol = this.tol(type) + (type === 'mouse' ? 1 : 4);
    const list = this.shapes(), find = lookupIn(list);
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i];
      if (s.k !== 'line') continue;
      const ends = lineEnds(s, find);
      for (const [h, q] of [['a', ends[0]], ['b', ends[1]]] as const) {
        if (Math.hypot(q.x - p.x, q.y - p.y) > tol || !endsAt(list, q, new Set([s.id]), find).length) continue;
        this.sel = [s.id];
        return { h, p: q };
      }
    }
    return undefined;
  }

  private selectDown(e: PointerEvent, p: Pt) {
    const tol = this.tol(e.pointerType);
    const id = e.pointerId;
    // (a joint, selected or not, is taken hold of where lines meet)
    const handle = this.handleAt(p, e.pointerType) ?? (this.joining(e) && !e.shiftKey ? this.jointAt(p, e.pointerType) : undefined);
    // (a double-click on a bend point takes it out; on the middle of a stretch it's the line's, its label to type)
    if (handle && this.double && handle.h[0] === 'v') return void this.unbend(this.selected[0].id, +handle.h.slice(1));
    // (on a polygon's corner, it goes, if three are left)
    if (handle && this.double && handle.h[0] === 'q') return void this.dropCorner(this.selected[0].id, +handle.h.slice(1));
    if (handle && !(this.double && handle.h[0] === 'm')) {
      // (a line's end: the other lines' ends there go with it)
      const joint = (handle.h === 'a' || handle.h === 'b') && this.selected[0] ? endsAt(this.shapes(), handle.p, new Set([this.selected[0].id])) : [];
      this.g = { k: 'handle', id, h: handle.h, from: p, orig: this.selected.map((s) => structuredClone($state.snapshot(s) as Shape)), box: this.selBox!, done: false, joint };
      return;
    }
    const hit = shapeAt(this.shapes(), p, tol);
    // (round the selection, on none of it: it moves, as a small box is moved from just outside it)
    if (!hit && !e.shiftKey && this.aroundSelection(p, e.pointerType)) {
      this.g = { k: 'move', id, from: p, orig: this.selected.map((s) => structuredClone($state.snapshot(s) as Shape)), start: $state.snapshot(this.shapes()) as Shape[], done: false };
      return;
    }
    if (hit && this.double && labelled(hit)) return void this.editLabel(hit.id);
    // (a mouse's double-click: quick taps of a pen or finger, as in dotting, are taps, not a text to type)
    if (!hit && this.double && e.pointerType === 'mouse') return void this.addBox('text', { x: p.x, y: p.y - 12, w: 40, h: 24 });
    // a drag in a graph's empty space (selected or not, but not one of several selected: they move
    // together) turns a 3D one and pans a 2D one, what it shows following the pointer; near its
    // edge it moves, as anything does
    const graph = hit && !e.shiftKey && hit.k === 'plot' && !(this.sel.length > 1 && this.sel.includes(hit.id)) ? hit : null;
    if (graph && isPlot3d(graph.label)) {
      const edge = 14 / this.ed.zoom;
      if (p.x > graph.x + edge && p.x < graph.x + graph.w - edge && p.y > graph.y + edge && p.y < graph.y + graph.h - edge) {
        this.sel = [graph.id];
        this.g = { k: 'turn', id, from: p, sid: graph.id, view: graph.view ?? VIEW, done: false };
        return;
      }
    } else if (graph) {
      const v = this.graphView(graph), edge = 14 / this.ed.zoom;
      if (v && p.x > v.area.x + edge / 2 && p.x < v.area.x + v.area.w - edge / 2 && p.y > v.area.y + edge / 2 && p.y < v.area.y + v.area.h - edge / 2) {
        this.sel = [graph.id];
        this.g = { k: 'shift', id, from: p, sid: graph.id, xr: v.ranges.x, yr: v.ranges.y, w: v.area.w, h: v.area.h, done: false };
        return;
      }
    }
    if (hit) {
      // (a shape in a group: the whole group)
      const all = grouped(this.shapes(), [hit.id]);
      if (e.shiftKey) this.sel = this.sel.includes(hit.id) ? this.sel.filter((x) => !all.includes(x)) : [...new Set([...this.sel, ...all])];
      else if (!this.sel.includes(hit.id)) this.sel = all;
      this.g = { k: 'move', id, from: p, orig: this.selected.map((s) => structuredClone($state.snapshot(s) as Shape)), start: $state.snapshot(this.shapes()) as Shape[], done: false };
      return;
    }
    // (a pen draws round what it selects; a mouse or finger drags a rectangle)
    if (e.pointerType === 'pen') this.g = { k: 'lasso', id, pts: [p], add: e.shiftKey ? [...this.sel] : [] };
    else this.g = { k: 'marquee', id, from: p, add: e.shiftKey ? [...this.sel] : [] };
    if (!e.shiftKey) this.sel = [];
  }

  private dragHandle(g: Extract<Gesture, { k: 'handle' }>, p: Pt, e: PointerEvent) {
    if (!g.done && Math.hypot(p.x - g.from.x, p.y - g.from.y) < 2) return;
    if (!g.done) this.ed.checkpoint('style'), (g.done = true);
    const list = this.shapes();
    if (g.h[0] === 'q' || g.h[0] === 'j') {
      // a polygon's corner dragged, or a new one from the middle of a side: its own corners from then on
      const a = g.orig[0] as BoxShape, i = +g.h.slice(1), cs = polygonCorners(a);
      cs.splice(g.h[0] === 'q' ? i : i + 1, g.h[0] === 'q' ? 1 : 0, p);
      const next = withCorners(a, cs);
      this.write(list.map((s) => (s.id === a.id ? next : s)), new Set([a.id]));
      return;
    }
    if (g.h === 'p0' || g.h === 'p1') {
      // an arc's end dragged round its middle (shift: by 15°)
      const a = g.orig[0] as BoxShape, raw = arcAngleAt(a, p), deg = e.shiftKey ? Math.round(raw / 15) * 15 : Math.round(raw);
      const next = { ...a, [g.h === 'p0' ? 'from' : 'to']: deg % 360 };
      this.write(list.map((s) => (s.id === a.id ? next : s)), new Set([a.id]));
      return;
    }
    if (g.h === 'rot') {
      // turned round the selection's middle, as far as the pointer has gone round it (shift: by 15°)
      const c = centre(g.box), angle = (q: Pt) => (Math.atan2(q.y - c.y, q.x - c.x) * 180) / Math.PI;
      const raw = angle(p) - angle(g.from), deg = e.shiftKey ? Math.round(raw / 15) * 15 : Math.round(raw);
      const by = new Map(g.orig.map((s) => [s.id, rotated(s, c, deg)]));
      this.write(list.map((s) => by.get(s.id) ?? s), new Set(by.keys()));
      return;
    }
    if (g.h[0] === 'v' || g.h[0] === 'm') {
      // a bend point dragged, or a new one from the middle of a stretch of the line
      const l = g.orig[0] as LineShape, i = +g.h.slice(1), via = [...(l.via ?? [])];
      via.splice(i, g.h[0] === 'v' ? 1 : 0, p);
      // (in line with the points either side, across or up and down, when near: a square corner)
      const r = lineRefs({ ...l, via }, lookupIn(list)), tol = this.tol(e.pointerType) + 2, q = { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 };
      for (const n of [r[i], r[i + 2]]) {
        if (Math.abs(q.x - n.x) < tol) q.x = n.x;
        if (Math.abs(q.y - n.y) < tol) q.y = n.y;
      }
      via[i] = q;
      this.write(list.map((s) => (s.id === l.id && s.k === 'line' ? { ...s, via } : s)), new Set([l.id]));
      return;
    }
    if (g.h === 'a' || g.h === 'b') {
      const l = g.orig[0] as LineShape;
      // (the lines at its joint go with it, and it doesn't snap to them; ctrl held, it comes away from them)
      const joint = this.joining(e) ? g.joint : [];
      const at = new Set([l.id, ...joint.map((j) => j.id)]);
      const end = this.endFor(p, e.pointerType, e, at, l[g.h === 'a' ? 'b' : 'a'].to);
      const ends = new Map<Id, EndRef[]>();
      for (const j of [{ id: l.id, end: g.h } as EndRef, ...joint]) ends.set(j.id, [...(ends.get(j.id) ?? []), j]);
      const next = list.map((s) => {
        const js = ends.get(s.id);
        if (!js || s.k !== 'line') return s;
        const n = { ...s };
        for (const j of js) n[j.end] = { ...end };
        return n;
      });
      this.write(next, at);
      return;
    }
    // (ctrl held: from the middle, the other side moving as much the other way; shift on a corner: its proportions kept)
    const b = g.box, mid = e.ctrlKey || e.metaKey, c = centre(b);
    const fixed = mid ? c : { x: g.h.includes('w') ? b.x + b.w : b.x, y: g.h.includes('n') ? b.y + b.h : b.y };
    // (where the corner or side taken hold of goes: a side by as much as the pointer has moved, wherever along it it was taken)
    const side = g.h === 'n' || g.h === 's' ? 'y' : g.h === 'e' || g.h === 'w' ? 'x' : null;
    let q = p;
    if (side === 'y') q = { x: b.x + b.w, y: (g.h === 'n' ? b.y : b.y + b.h) + p.y - g.from.y };
    else if (side === 'x') q = { x: (g.h === 'w' ? b.x : b.x + b.w) + p.x - g.from.x, y: b.y + b.h };
    else if (e.shiftKey && b.w && b.h) {
      const hw = mid ? b.w / 2 : b.w, hh = mid ? b.h / 2 : b.h, s = Math.max(Math.abs(p.x - fixed.x) / hw, Math.abs(p.y - fixed.y) / hh);
      q = { x: fixed.x + Math.sign(p.x - fixed.x || 1) * hw * s, y: fixed.y + Math.sign(p.y - fixed.y || 1) * hh * s };
    }
    let to: Box;
    if (!mid) to = boxOf(fixed, q);
    else if (side === 'y') to = { x: b.x, w: b.w, y: c.y - Math.abs(q.y - c.y), h: 2 * Math.abs(q.y - c.y) };
    else if (side === 'x') to = { y: b.y, h: b.h, x: c.x - Math.abs(q.x - c.x), w: 2 * Math.abs(q.x - c.x) };
    else to = boxOf({ x: 2 * c.x - q.x, y: 2 * c.y - q.y }, q);
    to = { ...to, w: Math.max(4, to.w), h: Math.max(4, to.h) };
    const by = new Map(g.orig.map((s) => [s.id, scaled(s, b, to)]));
    this.write(list.map((s) => by.get(s.id) ?? s), new Set(by.keys()));
  }

  /** Turn a 3D graph. */
  /** The graph last zoomed by the wheel, and when. */
  private zoomed: { id: Id; t: number } | null = null;

  /** A 2D graph as it's laid out (its ranges and plotting area), or null for a 3D one. */
  private graphView(s: Shape) {
    if (s.k !== 'plot') return null;
    const spec = parsePlot(s.label ?? '', { defs: this.ed.mathEd.plotDefs, values: s.params, hidden: s.hidden, tables: s.tables, meets: s.meets });
    return spec.three ? null : plotGeometry(spec, s, 60, plotLook(s));
  }

  /** A graph showing these ranges (written into its label: x: …, y: …). */
  private showRanges(id: Id, xr: [number, number], yr: [number, number], t: Target | null = this.on) {
    if (!(xr[1] > xr[0]) || !(yr[1] > yr[0])) return;
    this.write(this.shapes(t).map((s) => (s.id === id && s.k === 'plot' ? { ...s, label: withRanges(s.label ?? '', xr, yr) } : s)), new Set([id]), t);
  }

  /**
   * A second finger down (the first at `first`): if the two are on a 2D graph (their middle in
   * its plotting area), drawing or not, a pinch of it.
   */
  private graphPinch(id: number, first: Pt, e: PointerEvent): Gesture | null {
    const at = this.graphAt((first.x + e.clientX) / 2, (first.y + e.clientY) / 2);
    if (!at) return null;
    const { t, id: sid, view: v } = at;
    // (what the first finger was drawing, gone)
    this.draft = null;
    this.marquee = null;
    this.lasso = null;
    return { k: 'gpinch', id, other: e.pointerId, t, sid, xr: v.x, yr: v.y, area: v.area, a0: this.rawSurface({ clientX: first.x, clientY: first.y }, t), b0: this.rawSurface(e, t), done: false };
  }

  /** The 2D graph at a point on the screen (the topmost; its plotting area there): where it is, and how it's laid out. */
  graphAt(x: number, y: number): { t: Target; id: Id; view: GraphView } | null {
    const p = { clientX: x, clientY: y };
    // (one on the note is over the page; else the diagram there, whatever covers it: the sheet drawing on the note, a menu)
    const svg = document.elementsFromPoint(x, y).find((el) => el.closest('[data-diagram] svg.canvas'));
    const canvas = (svg?.closest('[data-diagram]') as HTMLElement | null)?.dataset.diagram;
    for (const t of [{ kind: 'free' }, ...(canvas ? [{ kind: 'block', id: canvas }] : [])] as Target[]) {
      const m = this.rawSurface(p, t);
      const hit = this.shapes(t).findLast((s): s is BoxShape => {
        if (s.k !== 'plot') return false;
        const a = this.layoutOf(s)?.area;
        return !!a && m.x >= a.x && m.x <= a.x + a.w && m.y >= a.y && m.y <= a.y + a.h;
      });
      const view = hit && this.layoutOf(hit);
      if (hit && view) return { t, id: hit.id, view };
    }
    return null;
  }

  /** A graph as it's laid out now (null: gone, or 3D). */
  graphView2d(t: Target, id: Id): GraphView | null {
    const s = this.shapes(t).find((x) => x.id === id);
    return s?.k === 'plot' ? this.layoutOf(s) : null;
  }

  /**
   * The zoom dial: a graph shown `k` times as big as it was (`from`), round the point on the
   * screen (x, y), which stays where it is. `first`: the start of a drag (one undo step for it).
   */
  zoomGraph(t: Target, id: Id, from: GraphView, x: number, y: number, k: number, first: boolean) {
    const p = this.rawSurface({ clientX: x, clientY: y }, t), r = from.area;
    const fx = Math.max(0, Math.min(1, (p.x - r.x) / r.w)), fy = Math.max(0, Math.min(1, (p.y - r.y) / r.h));
    const w0 = from.x[1] - from.x[0], h0 = from.y[1] - from.y[0], w = w0 / k, h = h0 / k;
    const vx = from.x[0] + fx * w0, vy = from.y[1] - fy * h0;
    if (first) this.ed.checkpoint('style');
    this.showRanges(id, [vx - fx * w, vx - fx * w + w], [vy + fy * h - h, vy + fy * h], t);
    this.ed.touch();
  }

  /** Pan mode: a graph moved by as much as the pointer has, from (x0, y0) to (x, y) on the screen, from as it was (`from`). */
  panGraph(t: Target, id: Id, from: GraphView, x0: number, y0: number, x: number, y: number, first: boolean) {
    const a = this.rawSurface({ clientX: x0, clientY: y0 }, t), b = this.rawSurface({ clientX: x, clientY: y }, t), r = from.area;
    const dx = ((b.x - a.x) / r.w) * (from.x[1] - from.x[0]), dy = ((b.y - a.y) / r.h) * (from.y[1] - from.y[0]);
    if (first) this.ed.checkpoint('style');
    this.showRanges(id, [from.x[0] - dx, from.x[1] - dx], [from.y[0] + dy, from.y[1] + dy], t);
    this.ed.touch();
  }

  /** The two fingers on a graph moved: the value that was under their middle is under it now, zoomed as they've spread or closed. */
  private pinchGraph(g: Extract<Gesture, { k: 'gpinch' }>) {
    const fa = this.fingers.get(g.id), fb = this.fingers.get(g.other);
    if (!fa || !fb) return;
    const a = this.rawSurface({ clientX: fa.x, clientY: fa.y }, g.t), b = this.rawSurface({ clientX: fb.x, clientY: fb.y }, g.t);
    const m0 = { x: (g.a0.x + g.b0.x) / 2, y: (g.a0.y + g.b0.y) / 2 }, m1 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const k = Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)) / Math.max(10, Math.hypot(g.a0.x - g.b0.x, g.a0.y - g.b0.y));
    if (!g.done && Math.abs(k - 1) < 0.02 && Math.hypot(m1.x - m0.x, m1.y - m0.y) < 3) return;
    if (!g.done) this.ed.checkpoint('style');
    g.done = true;
    const { area: r, xr, yr } = g;
    const w0 = xr[1] - xr[0], h0 = yr[1] - yr[0], w = w0 / k, h = h0 / k;
    const vx = xr[0] + ((m0.x - r.x) / r.w) * w0, vy = yr[1] - ((m0.y - r.y) / r.h) * h0;
    const x0 = vx - ((m1.x - r.x) / r.w) * w, y1 = vy + ((m1.y - r.y) / r.h) * h;
    this.showRanges(g.sid, [x0, x0 + w], [y1 - h, y1], g.t);
    this.ed.touch();
  }

  /**
   * The wheel over a selected 2D graph, while drawing: it zooms in or out round the pointer
   * (written into its ranges). Whether it did.
   */
  wheelGraph(e: WheelEvent): boolean {
    if (!this.on || this.sel.length !== 1) return false;
    const s = this.selected[0];
    if (s?.k !== 'plot' || !s.label?.trim()) return false;
    // (a 3D graph: round its middle)
    const spec = parsePlot(s.label, { defs: this.ed.mathEd.plotDefs, values: s.params, hidden: s.hidden, tables: s.tables, meets: s.meets });
    if (spec.three) {
      const p = this.toSurface(e);
      if (p.x < s.x || p.x > s.x + s.w || p.y < s.y || p.y > s.y + s.h) return false;
      e.preventDefault();
      const now = Date.now();
      if (this.zoomed?.id !== s.id || now - this.zoomed.t > 800) this.ed.checkpoint('style');
      this.zoomed = { id: s.id, t: now };
      const r = zoom3d(spec, wheelZoom(e));
      if (r.xr[1] > r.xr[0] && r.yr[1] > r.yr[0]) this.write(this.shapes().map((x) => (x.id === s.id && x.k === 'plot' ? { ...x, label: withRanges(x.label ?? '', r.xr, r.yr, r.zr) } : x)), new Set([s.id]));
      this.ed.touch();
      return true;
    }
    const v = this.graphView(s), p = this.toSurface(e);
    if (!v || p.x < v.area.x || p.x > v.area.x + v.area.w || p.y < v.area.y || p.y > v.area.y + v.area.h) return false;
    e.preventDefault();
    const k = wheelZoom(e);
    // (the point under the pointer stays where it is)
    const c = valueAt(v, p.x, p.y);
    // (a turn of the wheel, notch after notch: one undo step)
    const now = Date.now();
    if (this.zoomed?.id !== s.id || now - this.zoomed.t > 800) this.ed.checkpoint('style');
    this.zoomed = { id: s.id, t: now };
    this.showRanges(s.id, zoomRange(v.ranges.x, k, c.x), zoomRange(v.ranges.y, k, c.y));
    this.ed.touch();
    return true;
  }

  /**
   * A graph's slider moved (`first`: the start of a drag, one undo step for all of it): its
   * value kept on the graph, wherever it is (a diagram, or on the note), drawing or not.
   */
  slide(id: Id, name: string, value: number, first: boolean) {
    const blk = this.ed.doc.blocks.find((b) => b.shapes?.some((s) => s.id === id));
    const t: Target = blk ? { kind: 'block', id: blk.id } : { kind: 'free' };
    const shape = this.shapes(t).find((s) => s.id === id);
    if (!shape || shape.k !== 'plot') return;
    if (first) this.ed.checkpoint('style');
    this.write(this.shapes(t).map((s) => (s.id === id && s.k === 'plot' ? { ...s, params: { ...s.params, [name]: value } } : s)), new Set([id]), t);
    this.ed.touch();
  }

  /** Turn a 3D graph to `view` (one undo step). */
  turnGraph(id: Id, view: [number, number]) {
    this.ed.checkpoint('style');
    this.turnTo(id, view);
  }

  /** A graph's sliders' values, how see-through and how turned it is, set back as they were (an undo in its window). */
  setGraph(id: Id, set: { params?: Record<string, number>; opacity?: number; view?: [number, number]; contours?: boolean; meets?: boolean; axes?: AxesLook; floor?: true; colorScale?: true; flow?: true; starts?: [number, number][] }) {
    const blk = this.ed.doc.blocks.find((b) => b.shapes?.some((s) => s.id === id));
    const t: Target = blk ? { kind: 'block', id: blk.id } : { kind: 'free' };
    this.write(this.shapes(t).map((s) => {
      if (s.id !== id || s.k !== 'plot') return s;
      const next = { ...s, ...set };
      for (const k of ['params', 'opacity', 'view', 'contours', 'meets', 'axes', 'floor', 'colorScale', 'flow', 'starts'] as const) if (next[k] === undefined) delete next[k];
      return next;
    }), new Set([id]), t);
  }

  /** A 2D graph's axes drawn as `set` says, beside how they were (undefined in it: as usual; one undo step). */
  setGraphAxes(id: Id, set: AxesLook) {
    const s = this.shapes().find((x) => x.id === id);
    if (s?.k !== 'plot') return;
    this.ed.checkpoint('style');
    const axes: AxesLook = { ...s.axes, ...set };
    for (const k of Object.keys(axes) as (keyof AxesLook)[]) if (axes[k] === undefined || (k === 'ticks' && !axes.ticks)) delete axes[k];
    this.setGraph(id, { axes: Object.keys(axes).length ? axes : undefined });
    this.ed.touch();
  }

  /** A graph's vector fields drawn with trajectories or not, or from these starts (none: spread over it; one undo step). */
  setGraphFlow(id: Id, set: { flow?: boolean; starts?: [number, number][] }) {
    const s = this.shapes().find((x) => x.id === id);
    if (s?.k !== 'plot') return;
    this.ed.checkpoint('style');
    const flow = set.flow ?? !!s.flow, starts = set.starts ?? s.starts;
    this.setGraph(id, { flow: flow ? true : undefined, starts: starts?.length ? starts : undefined });
    this.ed.touch();
  }

  /** A 3D graph's contour lines on or off (on it or its floor), where its surfaces meet drawn or not, its colours by height or not (one undo step). */
  setGraphLines(id: Id, set: { contours?: boolean; meets?: boolean; floor?: boolean; colorScale?: boolean }) {
    const blk = this.ed.doc.blocks.find((b) => b.shapes?.some((s) => s.id === id));
    const t: Target = blk ? { kind: 'block', id: blk.id } : { kind: 'free' };
    this.ed.checkpoint('style');
    this.write(this.shapes(t).map((s) => {
      if (s.id !== id || s.k !== 'plot') return s;
      const next = { ...s, ...set } as BoxShape;
      // (as they are unless set: no contours, meeting lines drawn, each function in its colour)
      if (!next.contours) delete next.contours;
      if (next.meets !== false) delete next.meets;
      if (next.floor) next.floor = true;
      else delete next.floor;
      if (next.colorScale) next.colorScale = true;
      else delete next.colorScale;
      return next;
    }), new Set([id]), t);
    this.ed.touch();
  }

  /** How see-through a 3D graph's surfaces are (`first`: the start of a drag, one undo step for all of it). */
  setOpacity(id: Id, opacity: number, first: boolean) {
    const blk = this.ed.doc.blocks.find((b) => b.shapes?.some((s) => s.id === id));
    const t: Target = blk ? { kind: 'block', id: blk.id } : { kind: 'free' };
    if (first) this.ed.checkpoint('style');
    const v = Math.round(Math.max(0.05, Math.min(1, opacity)) * 100) / 100;
    this.write(this.shapes(t).map((s) => (s.id === id && s.k === 'plot' ? { ...s, opacity: v } : s)), new Set([id]), t);
    this.ed.touch();
  }

  /**
   * A graph's slider's value typed (wherever the graph is, drawing or not): kept on the graph, and
   * its range (`range`) written into its label if that's wider than the slider's was. One undo step.
   */
  typeSlider(id: Id, name: string, value: number, range: [number, number]) {
    const blk = this.ed.doc.blocks.find((b) => b.shapes?.some((s) => s.id === id));
    const t: Target = blk ? { kind: 'block', id: blk.id } : { kind: 'free' };
    const shape = this.shapes(t).find((s) => s.id === id);
    if (!shape || shape.k !== 'plot') return;
    const spec = parsePlot(shape.label ?? '', { defs: this.ed.mathEd.plotDefs, values: shape.params, hidden: shape.hidden, tables: shape.tables });
    const was = spec.sliders?.find((q) => q.name === name);
    this.ed.checkpoint('style');
    let label = shape.label ?? '';
    if (!was || range[0] < was.lo || range[1] > was.hi) {
      const tex = name === 'θ' ? '\\theta' : name;
      label = [...label.split('\n').filter((l) => rangeLine(l)?.name !== name), `$${tex}:${range[0]}..${range[1]}$`].join('\n');
    }
    this.write(this.shapes(t).map((s) => (s.id === id && s.k === 'plot' ? { ...s, label, params: { ...s.params, [name]: value } } : s)), new Set([id]), t);
    this.ed.touch();
  }

  private turnTo(id: Id, view: [number, number]) {
    const v = turned(view);
    this.write(this.shapes().map((s) => (s.id === id ? { ...s, view: v } : s)), new Set([id]));
  }

  // ── a diagram's height, scrolling by finger ──

  /** Start dragging a diagram's bottom edge. */
  resizeDown(e: PointerEvent, id: Id) {
    const blk = this.blockOf(id);
    if (!blk) return;
    if (!this.isOn(id)) this.enter({ kind: 'block', id }, { tool: this.tool });
    this.ed.checkpoint('style');
    this.g = { k: 'resize', id: e.pointerId, y: e.clientY, h: blk.h ?? DIAGRAM_H };
  }

  private resizeTo(e: PointerEvent) {
    const g = this.g;
    if (g?.k !== 'resize' || this.on?.kind !== 'block') return;
    const blk = this.blockOf(this.on.id), svg = this.canvas(this.on.id);
    if (!blk) return;
    const scale = svgScale(svg);
    const b = boundsOf(blk.shapes ?? []);
    blk.h = Math.round(Math.max(MIN_H, b ? b.y + b.h + 8 : 0, g.h + (e.clientY - g.y) / scale));
    this.ed.forgetBlock(blk);
    this.ed.touch();
  }

  private scroller(): HTMLElement | null {
    return (this.page?.closest('.scroller') as HTMLElement | null) ?? null;
  }

  private panTo(e: PointerEvent) {
    const g = this.g;
    if (g?.k !== 'pan') return;
    // (moving: a scroll, not a hold)
    if (this.holdFrom && Math.hypot(e.clientX - this.holdFrom.x, e.clientY - this.holdFrom.y) > 8) clearTimeout(this.holdTimer), (this.holdFrom = null);
    const sc = this.scroller();
    const dy = e.clientY - g.y, dt = Math.max(1, e.timeStamp - g.t);
    if (sc) sc.scrollTop -= dy;
    // (px per ms, no faster than a quick flick)
    g.v = Math.max(-4, Math.min(4, 0.8 * (dy / dt) + 0.2 * g.v));
    g.y = e.clientY;
    g.t = e.timeStamp;
  }

  /** After a flick: the page keeps going, slowing down. */
  private coast(v: number) {
    const sc = this.scroller();
    if (!sc || Math.abs(v) < 0.1) return;
    let last = performance.now();
    const step = (now: number) => {
      const dt = now - last;
      last = now;
      sc.scrollTop -= v * dt;
      v *= Math.pow(0.995, dt);
      if (Math.abs(v) > 0.02 && !this.g) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ── labels ──

  /**
   * Start typing a box's or a line's label (or a text's text, or what a graph plots): typed as
   * a drawing's note is (see NoteTyping.editShape), its math as on the page.
   */
  editLabel(id: Id) {
    const s = this.shapes().find((x) => x.id === id);
    if (!s || !labelled(s)) return;
    // (a graph: in a window of its own, big enough to see what's typed)
    if (s.k === 'plot') this.ed.graphEd.open(id);
    else this.ed.noteEd.editShape(id);
    this.editing = id;
  }

  /** How big a label is, rendered, in the shape's units (a box grows to hold it; a text is as big as it). */
  labelSize(s: Shape, text: string): { w: number; h: number } | undefined {
    const page = this.page;
    if (!page || !('w' in s)) return undefined;
    const el = document.createElement('div');
    el.style.cssText = 'position: absolute; left: -9999px; top: 0; max-width: 420px; padding: 0 2px; font-family: var(--prose); font-size: 15px; line-height: 1.3; white-space: pre; visibility: hidden';
    el.innerHTML = renderLabel(text || ' ');
    page.appendChild(el);
    const r = el.getBoundingClientRect();
    el.remove();
    const m = this.pageBox(s).w / Math.max(1, s.w) || 1;
    return { w: Math.max(24, r.width / m), h: Math.max(22, r.height / m) };
  }

  /** The label being typed: set it (an empty text goes; `extra`: more of the shape, set with it, as a graph's colours). */
  setLabel(id: Id, text: string, size?: { w: number; h: number }, extra?: Partial<BoxShape>, quiet = false) {
    const list = this.shapes();
    const s = list.find((x) => x.id === id);
    if (!s || !labelled(s)) return;
    if (s.k === 'text' && !text.trim()) {
      this.write(list.filter((x) => x.id !== id), new Set());
      this.sel = this.sel.filter((x) => x !== id);
      return;
    }
    const fits = s.k === 'line' || s.k === 'text' || !size || (size.w + 14 <= s.w && size.h + 8 <= s.h);
    const same = !extra || Object.entries(extra).every(([k, v]) => JSON.stringify((s as Record<string, unknown>)[k]) === JSON.stringify(v));
    if ((s.label ?? '') === text && same && (!size || (s.k === 'text' ? s.w === Math.ceil(size.w) && s.h === Math.ceil(size.h) : fits))) return;
    // (typing a label is one undo step, as typing text is; `quiet`: one was made already)
    if (!quiet) this.ed.checkpoint('type');
    const next = { ...s, label: text || undefined, ...extra } as BoxShape | LineShape;
    if (!text) delete next.label;
    for (const k of Object.keys(extra ?? {}) as (keyof typeof next)[]) if (next[k] === undefined) delete next[k];
    // a text is as big as what it says; a box grows to hold its label (round its middle)
    if (next.k === 'text' && size) (next.w = Math.ceil(size.w)), (next.h = Math.ceil(size.h));
    else if (next.k !== 'line' && size && !fits) {
      // (a diamond's or an ellipse's inside is smaller than its box)
      const k = next.k === 'rect' ? 1 : next.k === 'polygon' ? 1.7 : 1.42;
      const w = Math.max(next.w, Math.ceil((size.w + 14) * k)), h = Math.max(next.h, Math.ceil((size.h + 8) * k));
      Object.assign(next, { x: Math.round(next.x - (w - next.w) / 2), y: Math.round(next.y - (h - next.h) / 2), w, h });
    }
    this.write(list.map((x) => (x.id === id ? next : x)), new Set([id]));
  }

  /** Done typing a label: that one's, if given. */
  commitLabel(id?: Id) {
    if (!this.editing || (id && this.editing !== id)) return;
    if (this.ed.noteEd.note?.id === this.editing) this.ed.noteEd.commitNote();
    this.editing = null;
  }

  // ── keys ──

  /** A key while sketching. Whether it was used. */
  key(k: string): boolean {
    // (a key between two presses: they're not a double-click)
    this.lastDown = null;
    const sel = this.selected;
    // (n on a polygon: a side more, round again to a triangle after 12; u on an arc: a pie slice, or an arc again)
    if (k === 'n' && sel.some((s) => s.k === 'polygon')) return this.moreSides(), true;
    if ((k === 'S-n' || k === 'N') && sel.some((s) => s.k === 'polygon')) return this.moreSides(-1), true;
    if (k === 'u' && sel.some((s) => s.k === 'arc')) return this.togglePie(), true;
    // (r on a box: round corners, or square again; . on a point: its next sign)
    if (k === 'r' && sel.some((s) => s.k === 'rect')) return this.toggleRound(), true;
    if (k === '.' && sel.some((s) => s.k === 'point')) return this.nextSign(), true;
    if ((k === 'n' || k === 'S-n' || k === 'N') && sel.some((s) => s.k === 'spiral')) return this.moreSides(k === 'n' ? 1 : -1), true;
    if (k === 'x') return this.markCrossings(), true;
    const t = TOOLS.find((x) => x.key === k || x.num === k);
    if (t) {
      this.tool = t.tool;
      if (t.tool !== 'select') this.sel = [];
      return true;
    }
    switch (k) {
      case 'Escape':
        if (this.draft) this.draft = null, (this.g = null);
        else if (this.sel.length) this.sel = [];
        else this.exit();
        return true;
      case 'Delete': case 'Backspace':
        return this.removeSelected(), true;
      case 'Enter':
        if (sel.length === 1 && labelled(sel[0])) this.editLabel(sel[0].id);
        else if (!sel.length) this.placeNew();
        return true;
      case 'Left': case 'Right': case 'Up': case 'Down':
      case 'S-Left': case 'S-Right': case 'S-Up': case 'S-Down': {
        const n = k.startsWith('S-') ? 10 : 1, d = k.replace('S-', '');
        return this.nudge(d === 'Left' ? -n : d === 'Right' ? n : 0, d === 'Up' ? -n : d === 'Down' ? n : 0), true;
      }
      case 'C-Left': case 'C-Right': case 'C-Up': case 'C-Down':
        return this.grow(k.slice(2) as 'Left' | 'Right' | 'Up' | 'Down'), true;
      case 'A-Left': case 'A-Right': case 'A-Up': case 'A-Down': {
        const g = sel.length === 1 && sel[0].k === 'plot' && isPlot3d(sel[0].label) ? sel[0] : null;
        const d = k.slice(2);
        // (anything else: alt+← → turns it by 15°)
        if (!g) {
          if (d === 'Left' || d === 'Right') this.turnSelection(d === 'Left' ? -15 : 15);
          return true;
        }
        const [az, el] = g.view ?? VIEW;
        this.ed.checkpoint();
        return this.turnTo(g.id, [az + (d === 'Left' ? -15 : d === 'Right' ? 15 : 0), el + (d === 'Up' ? -10 : d === 'Down' ? 10 : 0)]), true;
      }
      case 'Tab': case 'S-Tab': {
        const list = this.shapes();
        if (!list.length) return true;
        const i = sel.length ? list.findIndex((s) => s.id === sel[sel.length - 1].id) : -1;
        // (past the rest of the group it's in)
        const n = list.length, step = k === 'Tab' ? 1 : n - 1;
        let j = (i + step) % n;
        while (this.sel.includes(list[j].id) && j !== i) j = (j + step) % n;
        this.tool = 'select';
        return (this.sel = grouped(list, [list[j].id])), true;
      }
      case 'C-a':
        this.tool = 'select';
        return (this.sel = this.shapes().map((s) => s.id)), true;
      case 'C-d':
        return this.duplicate(), true;
      case ']': case '[':
        return this.restack(k === ']' ? 1 : -1), true;
      case 'c': case 'S-c':
        return this.restyle({ color: next(INKS as readonly string[], this.color, k === 'c' ? 1 : -1) }), true;
      case 'w':
        return this.restyle({ width: next(WIDTHS, this.width, 1) }), true;
      case '-':
        // (solid, dashed, dotted, as what's selected is)
        return this.restyle({ dash: nextDash(sel.length ? sel[0].dash : this.dash) }), true;
      case '<': case '>': case 'm': case ',':
        return this.cycleMark(k === '<' ? 'a' : k === '>' ? 'b' : k === ',' ? 'bends' : 'mid'), true;
      case 'z':
        return this.cycleForm(), true;
      case 'b':
        return this.bend(), true;
      case 'S-b': case 'B':
        return this.curve(), true;
      case 'C-g':
        return this.group(), true;
      case 'C-S-g':
        return this.ungroup(), true;
      case 'f':
        return this.restyle({ fill: !this.fill }), true;
      case 's':
        return this.toggleJoin(), true;
      case 'C-z': this.ed.undo(); return true;
      case 'C-y': case 'C-S-z': this.ed.redo(); return true;
    }
    // (everything else does nothing while sketching, rather than typing behind the drawing)
    return k.length === 1 || k.startsWith('S-');
  }

  /**
   * A style for new shapes, and for the selected ones if any: the colour, width, dashes and
   * fill (of what can be filled).
   */
  restyle(o: { color?: string; width?: Width; dash?: Dash | false; fill?: boolean }) {
    if (o.color !== undefined) this.color = o.color;
    if (o.width !== undefined) this.width = o.width;
    if (o.dash !== undefined) this.dash = o.dash;
    if (o.fill !== undefined) this.fill = o.fill;
    const sel = new Set(this.sel);
    if (!sel.size) return;
    this.ed.checkpoint('style');
    const list = this.shapes().map((s) => {
      if (!sel.has(s.id)) return s;
      const n = { ...s } as Shape & { fill?: boolean };
      if (o.color !== undefined) o.color ? (n.color = o.color) : delete n.color;
      if (o.width !== undefined) o.width !== 2 ? (n.width = o.width) : delete n.width;
      if (o.dash !== undefined) o.dash ? (n.dash = o.dash) : delete n.dash;
      if (o.fill !== undefined && isBox(n) && n.k !== 'text') o.fill ? (n.fill = true) : delete n.fill;
      return n;
    });
    this.write(list, sel);
  }

  /**
   * The selected lines' mark at one end (`a`, where each was drawn from; `b`) or the middle, set
   * (null: none), or the next one along (an arrowhead, a filled one, a bar, a dot, a circle, none).
   */
  setMark(at: keyof Marks, mark: EndMark | null) {
    const lines = new Set(this.selected.filter((s) => s.k === 'line').map((s) => s.id));
    if (!lines.size) return;
    this.ed.checkpoint('style');
    this.write(this.shapes().map((s) => (s.k === 'line' && lines.has(s.id) ? withMarks(s, { ...marksOf(s), [at]: mark }) : s)), lines);
  }
  /** The selected lines bent the next way: a square corner one way, the other way, straight (see nextBend). */
  bend() {
    const lines = new Set(this.selected.filter((s) => s.k === 'line').map((s) => s.id));
    if (!lines.size) return this.ed.flash('select a line first');
    const list = this.shapes(), find = lookupIn(list);
    const next = list.map((s) => (s.k === 'line' && lines.has(s.id) ? nextBend(s, find) : s));
    if (next.every((s, i) => s === list[i])) return this.ed.flash('a level or upright line has no corner to bend');
    this.ed.checkpoint('style');
    this.write(next, lines);
  }

  /** A dot where the selected shapes' lines cross one another (the dots then selected, to style or move together). */
  markCrossings() {
    const sel = this.selected;
    if (sel.length < 2) return this.ed.flash('select two or more shapes that cross');
    const list = this.shapes(), at = crossings(sel, lookupIn(list));
    if (!at.length) return this.ed.flash('the selected shapes don’t cross');
    const r = 3.5, dots = at.map((p) => boxShape('ellipse', { x: p.x - r, y: p.y - r, w: 2 * r, h: 2 * r }, { fill: true, ...(sel[0].color ? { color: sel[0].color } : {}) }));
    this.ed.checkpoint();
    this.write([...list, ...dots], new Set(dots.map((d) => d.id)));
    this.sel = dots.map((d) => d.id);
    this.ed.flash(at.length === 1 ? 'marked where they cross' : `marked the ${at.length} places they cross`);
  }

  /** The selected arcs made pie slices (their ends joined to their middle), or arcs again. */
  togglePie() {
    const arcs = this.selected.filter((s): s is BoxShape => s.k === 'arc'), pie = !arcs.every((s) => s.pie), ids = new Set(arcs.map((s) => s.id));
    this.ed.checkpoint('style');
    this.write(this.shapes().map((s) => (ids.has(s.id) && s.k === 'arc' ? (pie ? { ...s, pie: true as const } : (({ pie: _, ...rest }) => rest as Shape)(s)) : s)), ids);
  }

  /** The selected polygons with a side more (a triangle again after 12), and spirals with a turn more (one again after 12). */
  moreSides(by = 1) {
    const ids = new Set(this.selected.filter((s) => s.k === 'polygon' || s.k === 'spiral').map((s) => s.id));
    this.ed.checkpoint('style');
    // (a polygon with corners of its own: regular again, a side more or less than it has)
    const count = (s: BoxShape) => (s.pts?.length ?? sidesOf(s));
    const next = (n: number, least: number) => (n + by > 12 ? least : n + by < least ? 12 : n + by);
    this.write(
      this.shapes().map((s) => {
        if (!ids.has(s.id) || !isBox(s)) return s;
        if (s.k === 'spiral') return { ...s, turns: next(turnsOf(s), 1) };
        const { pts: _, ...rest } = s;
        return { ...rest, sides: next(count(s), 3) };
      }),
      ids,
    );
  }

  /** The selected boxes with round corners, or square ones again. */
  toggleRound() {
    const boxes = this.selected.filter((s): s is BoxShape => s.k === 'rect'), round = !boxes.every((s) => s.round), ids = new Set(boxes.map((s) => s.id));
    this.ed.checkpoint('style');
    this.write(this.shapes().map((s) => (ids.has(s.id) && s.k === 'rect' ? (round ? { ...s, round: true as const } : (({ round: _, ...rest }) => rest as Shape)(s)) : s)), ids);
  }

  /** The selected points marked with the next sign (a cross, a plus, a dot, a circle, a square, a triangle, a diamond, a star). */
  nextSign() {
    const pts = this.selected.filter((s): s is BoxShape => s.k === 'point'), ids = new Set(pts.map((s) => s.id));
    if (!pts.length) return;
    const sym = POINT_SYMS[(POINT_SYMS.indexOf(pts[0].sym ?? 'cross') + 1) % POINT_SYMS.length];
    this.ed.checkpoint('style');
    this.write(this.shapes().map((s) => (ids.has(s.id) && s.k === 'point' ? (sym === 'cross' ? (({ sym: _, ...rest }) => rest as Shape)(s) : { ...s, sym }) : s)), ids);
  }

  /** The selected lines drawn the next way: a wave, a zigzag, a spring, a ruler, and straight again. */
  cycleForm() {
    const lines = this.selected.filter((s): s is LineShape => s.k === 'line'), ids = new Set(lines.map((s) => s.id));
    if (!lines.length) return this.ed.flash('select a line first');
    const form = nextForm(lines[0].form);
    this.ed.checkpoint('style');
    this.write(this.shapes().map((s) => (ids.has(s.id) && s.k === 'line' ? (form ? { ...s, form } : (({ form: _, ...rest }) => rest as Shape)(s)) : s)), ids);
    this.ed.flash(form ? { wave: 'a wave', zigzag: 'a zigzag', coil: 'a spring', ruler: 'a ruler' }[form] : 'a straight line');
  }

  /** The handles of a polygon on its own: its corners, then the middle of each side long enough to leave room. */
  private cornerHandles(s: BoxShape, room: number): { h: Handle; p: Pt }[] {
    const cs = polygonCorners(s);
    const mids = cs.flatMap((c, i) => {
      const d = cs[(i + 1) % cs.length];
      return Math.hypot(d.x - c.x, d.y - c.y) >= room ? [{ h: `j${i}` as Handle, p: { x: (c.x + d.x) / 2, y: (c.y + d.y) / 2 } }] : [];
    });
    return [...cs.map((p, i) => ({ h: `q${i}` as Handle, p })), ...mids];
  }

  /** A polygon's corner taken away (it keeps three at least). */
  dropCorner(id: Id, i: number) {
    const list = this.shapes(), s = list.find((x): x is BoxShape => x.id === id && x.k === 'polygon');
    if (!s) return;
    const cs = polygonCorners(s);
    if (cs.length <= 3) return this.ed.flash('a polygon needs three corners at least');
    cs.splice(i, 1);
    this.ed.checkpoint('style');
    this.write(list.map((x) => (x === s ? withCorners(s, cs) : x)), new Set([id]));
  }

  /** The selection turned by `deg` degrees round its middle (graphs only moved round: they stay upright). */
  turnSelection(deg: number) {
    const sel = this.selected, b = this.selBox;
    if (!b || !sel.some((s) => s.k !== 'plot')) return void (sel.length || this.ed.flash('select something to turn'));
    const c = centre(b), by = new Map(sel.map((s) => [s.id, rotated(s, c, deg)]));
    this.ed.checkpoint('style');
    this.write(this.shapes().map((s) => by.get(s.id) ?? s), new Set(by.keys()));
  }

  /** The selected shapes made one group (those already in groups too: it takes them in). */
  group() {
    if (this.sel.length < 2) return this.ed.flash('select two or more shapes to group');
    const ids = new Set(this.sel), g = uid();
    this.ed.checkpoint();
    this.write(this.shapes().map((s) => (ids.has(s.id) ? { ...s, group: g } : s)), ids);
    this.ed.flash('grouped');
  }

  /** The selected shapes out of their groups (they stay selected). */
  ungroup() {
    const ids = new Set(this.sel);
    if (!this.selected.some((s) => s.group)) return this.ed.flash('nothing selected is in a group');
    this.ed.checkpoint();
    this.write(this.shapes().map((s) => (ids.has(s.id) && s.group ? (({ group: _, ...rest }) => rest as Shape)(s) : s)), ids);
    this.ed.flash('ungrouped');
  }

  /** The selected lines smooth, or bent at corners again (see nextCurve). */
  curve() {
    const lines = new Set(this.selected.filter((s) => s.k === 'line').map((s) => s.id));
    if (!lines.size) return this.ed.flash('select a line first');
    const list = this.shapes(), find = lookupIn(list);
    this.ed.checkpoint('style');
    this.write(list.map((s) => (s.k === 'line' && lines.has(s.id) ? nextCurve(s, find) : s)), lines);
  }

  /** A line's bend point taken out. */
  unbend(id: Id, i: number) {
    const list = this.shapes();
    const l = list.find((s): s is LineShape => s.id === id && s.k === 'line');
    if (!l?.via?.[i]) return;
    const via = l.via.filter((_, j) => j !== i);
    this.ed.checkpoint('style');
    this.write(list.map((s) => (s === l ? (via.length ? { ...l, via } : unbent(l)) : s)), new Set([id]));
  }

  cycleMark(at: keyof Marks) {
    const line = this.selected.find((s): s is LineShape => s.k === 'line');
    if (!line) return this.ed.flash('select a line first');
    const now = marksOf(line)[at], i = now ? END_MARKS.indexOf(now) : -1;
    this.setMark(at, END_MARKS[i + 1] ?? null);
  }

  /** A right-click: the shape there selected (unless it already is, with others). */
  pickAt(e: { clientX: number; clientY: number }) {
    const hit = shapeAt(this.shapes(), this.toSurface(e), this.tol('mouse'));
    if (!hit) this.sel = [];
    else if (!this.sel.includes(hit.id)) this.sel = [hit.id];
    if (hit) this.tool = 'select';
  }

  /**
   * The right-click menu while drawing: what can be done to the selection; with nothing
   * selected, what can be drawn. Then undo, and done.
   */
  actions(): DrawingAction[] {
    const sel = this.selected;
    const run = (k: string) => () => void this.key(k);
    const one = sel.length === 1 ? sel[0] : null;
    const tool = (t: Tool, desc: string): DrawingAction => ({ name: t, desc, keys: [TOOLS.find((x) => x.tool === t)!.key], run: () => ((this.tool = t), (this.sel = [])) });
    const acts: DrawingAction[] = sel.length
      ? [
          ...(one && labelled(one) ? [{ name: 'label', desc: one.k === 'text' ? 'edit the text' : 'type its label', keys: ['Enter'], run: () => this.editLabel(one.id) }] : []),
          { name: 'copy', desc: 'duplicate', keys: ['C-d'], run: run('C-d') },
          { name: 'front', desc: 'bring to front', keys: [']'], run: run(']') },
          { name: 'back', desc: 'send to back', keys: ['['], run: run('[') },
          ...(sel.some((x) => x.k !== 'plot') ? [{ name: 'turn', desc: 'turn by 15° (or drag the handle above it)', keys: ['A-Right'], run: run('A-Right') }] : []),
          ...(sel.length > 1 && !(sel.every((x) => x.group) && new Set(sel.map((x) => x.group)).size === 1) ? [{ name: 'group', desc: 'group (picked and moved as one)', keys: ['C-g'], run: run('C-g') }] : []),
          ...(sel.some((x) => x.group) ? [{ name: 'ungroup', desc: 'ungroup', keys: ['C-S-g'], run: run('C-S-g') }] : []),
          { name: 'colour', desc: 'next colour', keys: ['c'], run: run('c'), sep: true },
          { name: 'dash', desc: ['dashed', 'dotted', 'solid'][[undefined, true, 'dot'].indexOf((one ?? sel[0]).dash)], keys: ['-'], run: run('-') },
          ...(sel.some((x) => x.k === 'line')
            ? [
                { name: 'tip', desc: 'next mark at the end', keys: ['>'], run: run('>') },
                { name: 'tail', desc: 'next mark at the start', keys: ['<'], run: run('<') },
                { name: 'middle', desc: 'next mark in the middle', keys: ['m'], run: run('m') },
                ...(sel.some((x) => x.k === 'line' && x.via?.length) ? [{ name: 'bends', desc: 'next mark at each bend', keys: [','], run: run(',') }] : []),
                { name: 'form', desc: 'a wave, a zigzag, a spring or a ruler (again for the next)', keys: ['z'], run: run('z') },
                { name: 'bend', desc: sel.some((x) => x.k === 'line' && x.via?.length) ? 'bend the other way, or straighten' : 'bend at a square corner', keys: ['b'], run: run('b') },
                { name: 'curve', desc: sel.some((x) => x.k === 'line' && x.smooth) ? 'corners again' : 'a smooth curve through its bends', keys: ['S-b'], run: run('S-b') },
              ]
            : []),
          ...(sel.some((x) => x.k === 'polygon') ? [{ name: 'sides', desc: 'a side more', keys: ['n'], run: run('n') }, { name: 'fewer', desc: 'a side fewer', keys: ['S-n'], run: run('S-n') }] : []),
          ...(sel.some((x) => x.k === 'spiral') && !sel.some((x) => x.k === 'polygon') ? [{ name: 'turns', desc: 'a turn more', keys: ['n'], run: run('n') }, { name: 'fewer', desc: 'a turn fewer', keys: ['S-n'], run: run('S-n') }] : []),
          ...(sel.some((x) => x.k === 'rect') ? [{ name: 'round', desc: sel.every((x) => x.k !== 'rect' || (isBox(x) && x.round)) ? 'square corners' : 'round corners', keys: ['r'], run: run('r') }] : []),
          ...(sel.some((x) => x.k === 'point') ? [{ name: 'sign', desc: 'the next sign for the point', keys: ['.'], run: run('.') }] : []),
          ...(sel.length > 1 ? [{ name: 'crossings', desc: 'a dot where they cross', keys: ['x'], run: run('x') }] : []),
          ...(sel.some((x) => x.k === 'arc') ? [{ name: 'pie', desc: sel.every((x) => x.k !== 'arc' || (isBox(x) && x.pie)) ? 'an arc again' : 'a pie slice', keys: ['u'], run: run('u') }] : []),
          ...(sel.some((x) => isBox(x) && x.k !== 'text') ? [{ name: 'fill', desc: sel.some((x) => isBox(x) && x.fill) ? 'not filled' : 'filled', keys: ['f'], run: run('f') }] : []),
          { name: 'delete', desc: 'delete', keys: ['Delete'], run: run('Delete'), sep: true },
        ]
      : [
          tool('rect', 'draw a box'),
          tool('ellipse', 'draw an ellipse'),
          tool('diamond', 'draw a diamond'),
          tool('polygon', 'draw a triangle or polygon'),
          tool('arc', 'draw an arc'),
          tool('brace', 'draw a curly brace'),
          tool('spiral', 'draw a spiral'),
          tool('point', 'mark a point'),
          tool('arrow', 'draw an arrow'),
          tool('text', 'write text'),
          tool('pen', 'draw with the pen'),
          { name: 'all', desc: 'select everything', keys: ['C-a'], run: run('C-a'), sep: true },
        ];
    return [
      ...acts,
      { name: 'snap', desc: this.joining() ? 'stop snapping to shapes' : 'snap to shapes', keys: ['s'], run: run('s'), more: 'or hold ctrl while dragging', sep: true },
      // (a diagram as a picture of its own: copied, or saved as an SVG or a PNG)
      ...(this.on?.kind === 'block'
        ? [
            { name: 'picture', desc: 'copy the diagram as a picture', keys: [''], run: () => void import('../picture').then((m) => m.picture(this.ed, 'diagram', 'copy')), sep: true as const },
            { name: 'savepicture', desc: 'save the diagram as an SVG picture…', keys: [''], run: () => void import('../picture').then((m) => m.picture(this.ed, 'diagram', 'svg')) },
            { name: 'savepng', desc: 'save the diagram as a PNG picture…', keys: [''], run: () => void import('../picture').then((m) => m.picture(this.ed, 'diagram', 'png')) },
            { name: 'savepicturepdf', desc: 'save the diagram as a PDF of its own…', keys: [''], run: () => void import('../picture').then((m) => m.picture(this.ed, 'diagram', 'pdf')) },
            { name: 'copytikz', desc: 'copy the diagram as TikZ, for a LaTeX file', keys: [''], run: () => this.copyTikz() },
          ]
        : []),
      { name: 'undo', desc: 'undo', keys: ['C-z'], run: () => this.ed.undo(), sep: true },
      { name: 'redo', desc: 'redo', keys: ['C-y'], run: () => this.ed.redo() },
      { name: 'done', desc: 'back to the text', keys: ['Escape'], run: () => this.exit() },
    ];
  }

  /** The diagram being drawn in, copied as a tikzpicture (what it needs in a comment at its top). */
  async copyTikz() {
    const t = this.on, blk = t?.kind === 'block' ? this.blockOf(t.id) : undefined;
    if (!blk) return this.ed.flash('not in a diagram');
    const { diagramToLatex } = await import('../export');
    this.ed.copyText(diagramToLatex($state.snapshot(this.ed.doc) as Doc, $state.snapshot(blk) as Block), 'TikZ');
  }

  /** The selection to the front (d = 1: drawn last, over the rest) or to the back. */
  restack(d: 1 | -1) {
    const ids = new Set(this.sel);
    if (!ids.size) return;
    this.ed.checkpoint('style');
    const list = this.shapes();
    const sel = list.filter((s) => ids.has(s.id)), rest = list.filter((s) => !ids.has(s.id));
    this.write(d > 0 ? [...rest, ...sel] : [...sel, ...rest], new Set());
  }

  removeSelected() {
    const ids = new Set(this.sel);
    if (!ids.size) return;
    this.ed.checkpoint();
    const list = this.shapes();
    this.write(...without(list, ids));
    this.sel = [];
  }

  private nudge(dx: number, dy: number) {
    const ids = new Set(this.sel);
    if (!ids.size) return;
    this.ed.checkpoint('nudge');
    const list = this.shapes();
    const next = list.map((s) => (ids.has(s.id) ? moved(s, dx, dy) : s));
    // (snapping on: the lines joined to what moved keep to it)
    if (!this.joining()) return this.write(next, ids);
    const [kept, more] = keepJoined(list, next, ids);
    this.write(kept, new Set([...ids, ...more]));
  }

  duplicate() {
    const sel = this.selected;
    if (!sel.length) return;
    this.ed.checkpoint();
    const copies = cloneShapes($state.snapshot(sel) as Shape[]).map((s) => moved(s, 16, 16));
    this.write([...this.shapes(), ...copies], new Set(copies.map((s) => s.id)));
    this.sel = copies.map((s) => s.id);
  }

  /**
   * From the keyboard: a new box like the selected one, beside it in that direction and
   * joined to it by an arrow, its label to type (flowcharts without the mouse).
   */
  grow(dir: 'Left' | 'Right' | 'Up' | 'Down') {
    const sel = this.selected;
    const from = sel.length === 1 && isBox(sel[0]) ? sel[0] : null;
    if (!from) return this.placeNew();
    const gap = 64;
    // (in a diagram with no room that way: below instead)
    const w = this.on?.kind === 'block' ? (this.blockOf(this.on.id)?.w ?? Infinity) : Infinity;
    if ((dir === 'Right' && from.x + 2 * from.w + gap > w - 4) || (dir === 'Left' && from.x - from.w - gap < 0) || (dir === 'Up' && from.y - from.h - gap < 0)) dir = 'Down';
    const dx = dir === 'Left' ? -(from.w + gap) : dir === 'Right' ? from.w + gap : 0;
    const dy = dir === 'Up' ? -(from.h + gap) : dir === 'Down' ? from.h + gap : 0;
    this.ed.checkpoint();
    const nb: BoxShape = { ...boxShape(from.k === 'text' ? 'rect' : from.k, { x: from.x + dx, y: Math.max(0, from.y + dy), w: from.w, h: from.h }), ...pick(from) };
    const c = centre(from), d = centre(nb);
    const arrow = lineShape({ ...c, to: from.id }, { ...d, to: nb.id }, 'end', { ...(from.color ? { color: from.color } : {}) });
    this.write([...this.shapes(), nb, arrow], new Set([nb.id, arrow.id]));
    this.sel = [nb.id];
    this.tool = 'select';
    this.editLabel(nb.id);
  }

  /** From the keyboard, nothing selected: a new box (of the tool's kind) in view, its label to type. */
  private placeNew() {
    const k: BoxKind = BOX_TOOLS.includes(this.tool) ? (this.tool as BoxKind) : 'rect';
    const list = this.shapes();
    const t = this.on;
    let at: Pt;
    if (t?.kind === 'block') {
      const blk = this.blockOf(t.id)!;
      const b = boundsOf(list);
      at = b ? { x: b.x, y: b.y + b.h + 32 } : { x: 32, y: 40 };
    } else {
      const sc = this.scroller(), o = this.page?.getBoundingClientRect(), r = sc?.getBoundingClientRect(), z = this.ed.zoom;
      at = { x: (this.page?.clientWidth ?? 600) / z / 2 - NEW_BOX.w / 2, y: (r && o ? r.top + r.height / 2 - o.top : 100) / z - NEW_BOX.h / 2 };
    }
    this.addBox(k, { ...at, ...(k === 'text' ? { w: 40, h: 24 } : newSize(k)) }, true);
  }

  // ── the clipboard ──

  /** Copy (or cut) the selected shapes: they paste back as shapes, here or in another diagram. */
  copy(e: ClipboardEvent, cut: boolean): boolean {
    const sel = this.selected;
    if (!sel.length) return false;
    const plain = sel.map((s) => {
      const c = { ...($state.snapshot(s) as Shape) } as Shape & { at?: Id };
      delete c.at;
      return c;
    });
    this.clip = plain;
    e.clipboardData?.setData('text/plain', JSON.stringify({ notex: 'shapes', shapes: plain }));
    e.preventDefault();
    if (cut) this.removeSelected();
    return true;
  }

  /** Paste shapes (copied here, or their JSON), a little offset, selected. */
  paste(text: string): boolean {
    let shapes: Shape[] | null = null;
    try {
      const j = JSON.parse(text);
      if (j?.notex === 'shapes' && Array.isArray(j.shapes)) shapes = mendShapes(j.shapes);
    } catch {}
    if (!shapes) return false;
    this.ed.checkpoint();
    const copies = cloneShapes(shapes).map((s) => moved(s, 16, 16));
    this.write([...this.shapes(), ...copies], new Set(copies.map((s) => s.id)));
    this.sel = copies.map((s) => s.id);
    this.tool = 'select';
    return true;
  }

  /**
   * What's drawn on the note, after an edit: a drawing whose character went is pinned to its
   * block; one whose block went, to the block before where that was.
   */
  tidy(lastIndex: Map<Id, number>) {
    const ink = this.ed.doc.ink;
    if (!ink?.length) return;
    const blocks = this.ed.doc.blocks, home = this.homes(), gone = new Set<Id>();
    for (const at of new Set(ink.map((s) => s.at))) {
      const b = home(at);
      if (!b) gone.add(at);
      else if (b !== at) this.anchorBlock.set(at, b);
    }
    if (!gone.size) return;
    this.ed.doc.ink = InkList.keep(
      ink.map((s) => {
        if (!gone.has(s.at)) return s;
        const was = this.anchorBlock.get(s.at);
        if (was && blocks.some((b) => b.id === was)) return { ...s, at: was };
        const i = Math.min(blocks.length - 1, Math.max(0, (lastIndex.get(was ?? s.at) ?? 1) - 1));
        return { ...s, at: blocks[i].id };
      }),
    );
  }
}

/** The keys held with a pointer (or none, from the keyboard). */
type Mods = { altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean };

const r10 = (v: number) => Math.round(v * 10) / 10;
const roundPt = (p: Pt): Pt => ({ x: r10(p.x), y: r10(p.y) });
const roundBox = (b: Box): Box => ({ x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) });

/** A list less some shapes (lines joined to them let go), and which of the rest changed. */
function without(list: Shape[], ids: Set<Id>): [Shape[], Set<Id>] {
  const kept = detach(list, ids);
  const changed = new Set(kept.filter((s, i) => s !== list[i]).map((s) => s.id));
  return [kept.filter((s) => !ids.has(s.id)), changed];
}

/** The next of a list after `cur` (or before, d = -1), round. */
function next<T>(list: readonly T[], cur: T, d: number): T {
  const i = list.indexOf(cur);
  return list[(i + d + list.length) % list.length];
}

/** The style of a shape, to give another. */
function pick(s: BoxShape): Partial<BoxShape> {
  return { ...(s.color ? { color: s.color } : {}), ...(s.width ? { width: s.width } : {}), ...(s.dash ? { dash: s.dash } : {}), ...(s.fill ? { fill: true } : {}) };
}
