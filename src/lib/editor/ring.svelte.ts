// The ring menu, round the pen or finger: what can be done where it opened (to a selection, a
// graph, or the tools), each as set in settings › ring. And the dial it opens to zoom or pan a
// graph by the pen alone. Part of the Editor (see editor.svelte.ts).

import type { Editor } from '../editor.svelte';
import type { Id } from '../model';
import { INKS } from '../marks';
import type { Target, Tool } from '../sketch/sketcher.svelte';
import { isBox, labelled, marksOf, nextDash, sidesOf, strokePx, WIDTHS, type Shape } from '../sketch/shapes';
import { ringOf, RING_ITEMS, type RingContext, type RingId } from '../sketch/ring';
import type { IconName } from '../icons';
import { cmpPos, type RadialItem } from './shared';

export class Ring {
  constructor(private ed: Editor) {}

  menu = $state<{ x: number; y: number; title: string; items: RadialItem[]; pointer?: number } | null>(null);
  /** Where the ring opened: a diagram there (for a tool chosen from it), else the note. */
  private canvas: Id | null = null;
  /**
   * A graph being zoomed by the dial, or panned, from the ring (for a pen, with no wheel or
   * second finger): round (x, y) on the screen, where the ring was.
   */
  dial = $state<{ kind: 'zoom' | 'pan'; x: number; y: number; t: Target; id: Id } | null>(null);

  /**
   * The ring at (x, y) (client coordinates): on a selection, what can be done to it; on a
   * graph, zoom and pan; else the tools (choosing one starts drawing there: in the diagram under
   * it, or on the note); each as set (see ring.ts). `pointer`: the press that opened it (sliding it to an item and
   * lifting chooses).
   */
  open(x: number, y: number, pointer?: number) {
    const sk = this.ed.sketch;
    this.dial = null;
    if (this.ed.palette) this.ed.commands.closePalette();
    this.ed.menus.closeMenu();
    const el = document.elementFromPoint(x, y);
    this.canvas = (el?.closest('[data-diagram]') as HTMLElement | null)?.dataset.diagram ?? null;
    const sel = sk.active ? sk.selected : [];
    const one = sel.length === 1 ? sel[0] : null;
    // (on a 2D graph, or one selected, wherever the ring is (beside it, from its ⋯): zoom and pan it, by the pen alone)
    const view = one?.k === 'plot' && sk.on ? sk.graphView2d(sk.on, one.id) : null;
    const g = one && view && sk.on ? { t: sk.on, id: one.id, view } : sk.graphAt(x, y);
    const ctx: RingContext = sel.length ? 'selection' : g ? 'graph' : 'tools';
    const colours = (): RadialItem[] =>
      INKS.map((c) => ({ label: c || 'text colour', icon: '', color: c ? `var(--ink-${c})` : 'var(--fg)', on: sk.color === c, run: () => sk.restyle({ color: c }) }));
    const tool = (t: Tool, label: string, icon: IconName): RadialItem => ({
      label, icon, on: sk.active && sk.tool === t,
      run: () => {
        if (!sk.active) sk.enter(this.canvas ? { kind: 'block', id: this.canvas } : { kind: 'free' }, { tool: t });
        else (sk.tool = t), (sk.sel = []);
      },
    });
    // (the style shown: what's selected has, else what new shapes get)
    const dash = sel.length ? (sel[0].dash ?? false) : sk.dash;
    const fill = sel.length ? sel.every((s) => isBox(s) && s.fill) : sk.fill;
    const TOOL_IDS: RingId[] = ['pen', 'marker', 'eraser', 'select', 'line', 'arrow', 'rect', 'ellipse', 'diamond', 'polygon', 'arc', 'brace', 'spiral', 'point', 'text', 'plot'];
    /** An item as set for the ring (see ring.ts), or null where it can't be used. */
    const make = (id: RingId): RadialItem | null => {
      const r = RING_ITEMS.find((x) => x.id === id)!;
      // (no tools on the note when it doesn't allow drawing on it; in a diagram they still are)
      if (TOOL_IDS.includes(id)) return !sk.active && !this.canvas && !this.ed.config.allow.drawing ? null : tool(id as Tool, r.label, r.icon);
      const it = (run: () => void, on?: boolean): RadialItem => ({ label: r.label, icon: r.icon, run, ...(on !== undefined ? { on } : {}) });
      switch (id) {
        case 'label':
          if (one && labelled(one)) return { ...it(() => sk.editLabel(one.id)), label: one.k === 'plot' ? 'edit graph' : one.k === 'text' ? 'edit text' : 'label' };
          // (on a graph, nothing selected: that graph, drawing on what it's in)
          return g && !sel.length
            ? { ...it(() => { if (JSON.stringify(sk.on) !== JSON.stringify(g.t)) sk.enter(g.t); sk.select([g.id]); sk.editLabel(g.id); }), label: 'edit graph' }
            : null;
        case 'duplicate': return sel.length ? it(() => void sk.key('C-d')) : null;
        case 'front': return sel.length ? it(() => sk.restack(1)) : null;
        case 'back': return sel.length ? it(() => sk.restack(-1)) : null;
        // (one group selected: ungroup it; else several: group them)
        case 'group': {
          const one = sel.length > 1 && sel.every((s) => s.group && s.group === sel[0].group);
          return one ? { ...it(() => sk.ungroup()), label: 'ungroup' } : sel.length > 1 ? it(() => sk.group()) : null;
        }
        // (always at the bottom, out of the way of the rest, wherever it is in the order)
        case 'delete': return sel.length ? { ...it(() => sk.removeSelected()), bottom: true } : null;
        case 'zoom': return g ? it(() => (this.dial = { kind: 'zoom', x, y, t: g.t, id: g.id })) : null;
        case 'pan': return g ? it(() => (this.dial = { kind: 'pan', x, y, t: g.t, id: g.id })) : null;
        // (showing the colour now in use)
        case 'colour': return { label: r.label, icon: r.icon, color: sk.color ? `var(--ink-${sk.color})` : 'var(--fg)', sub: colours };
        case 'width': return { label: r.label, icon: r.icon, sub: () => WIDTHS.map((w) => ({ label: ['thin', 'normal', 'bold'][w - 1], icon: '', width: strokePx(w) * 1.6, on: sk.width === w, run: () => sk.restyle({ width: w }) })) };
        // (solid, dashed, dotted and round again)
        case 'dash': return { ...it(() => sk.restyle({ dash: nextDash(dash) }), !!dash), ...(dash === 'dot' ? { label: 'dotted' } : {}) };
        case 'fill': return it(() => sk.restyle({ fill: !fill }), fill);
        // (a pen or finger has no ctrl to hold: snapping to shapes is switched off here instead)
        case 'snap': return it(() => sk.toggleJoin(), sk.joining());
        case 'grid': return it(() => this.ed.setConfig('sketch.snap', !this.ed.globalConfig.sketch.snap), this.ed.config.sketch.snap);
        case 'undo': return it(() => this.ed.undo());
        case 'redo': return it(() => this.ed.redo());
        case 'done': return sk.active ? it(() => sk.exit()) : null;
      }
      return null;
    };
    const items = ringOf(this.ed.config.sketch.ring, ctx).map(make).filter((x): x is RadialItem => !!x);
    // (on a word spelled wrong in the text, a pen or finger's way to its suggestions, first)
    const spelling = ctx === 'tools' && !sk.active && !this.canvas ? this.spellingAt(x, y) : null;
    if (spelling) items.unshift(spelling);
    // (on selected text: its colour and its highlight's, first)
    if (ctx === 'tools' && !sk.active && !this.canvas) items.unshift(...this.colourAt(x, y));
    // (what it is, in the middle: one shape's kind, or how many)
    const name = (s: Shape) =>
      s.k === 'ink' ? (s.hl ? 'highlight' : 'stroke') : s.k === 'line' ? (Object.values(marksOf(s)).some((m) => m === 'arrow' || m === 'triangle') ? 'arrow' : 'line') : ({ rect: 'box', ellipse: 'ellipse', diamond: 'diamond', polygon: s.k === 'polygon' && sidesOf(s) === 3 ? 'triangle' : 'polygon', arc: s.k === 'arc' && s.pie ? 'pie slice' : 'arc', brace: 'brace', spiral: 'spiral', point: 'point', text: 'text', plot: 'graph' } as const)[s.k];
    const title = one ? name(one) : sel.length ? `${sel.length} selected` : g ? 'graph' : sk.active ? 'tools' : 'draw';
    this.menu = { x, y, title, items, ...(pointer !== undefined ? { pointer } : {}) };
  }

  /** On a word spelled wrong at (x, y): a ring of its suggestions (asked for now), and adding it to the dictionary. */
  private spellingAt(x: number, y: number): RadialItem | null {
    const h = this.ed.withFrame(() => this.ed.mouse.hitTest(x, y));
    if (!h || h.math || !this.ed.spell.wrongAt(h.pos.b, h.pos.o)) return null;
    this.ed.spell.menuAt(h.pos.b, h.pos.o);
    const items = () => this.ed.spell.menuActions().map((a): RadialItem => ({ label: a.desc, icon: '', run: a.run, off: a.off }));
    return { label: 'spelling', icon: '', sub: items };
  }

  /** On selected text at (x, y): rings of colours for the text and for its highlight, each with the colour picker for more. */
  private colourAt(x: number, y: number): RadialItem[] {
    const s = this.ed.selection;
    if (!s) return [];
    const h = this.ed.withFrame(() => this.ed.mouse.hitTest(x, y));
    if (!h || h.math || cmpPos(h.pos, s.s) < 0 || cmpPos(h.pos, s.e) > 0) return [];
    const f = this.ed.formatting;
    const ring = (mode: 'text' | 'highlight') => (): RadialItem[] => [
      ...f.pickerColours(mode).slice(0, 7).map((c): RadialItem => ({
        label: c === null ? (mode === 'text' ? 'no colour' : 'usual highlight') : c,
        icon: '',
        color: c === null ? 'var(--fg)' : c.startsWith('#') ? c : `var(--ink-${c})`,
        run: () => (mode === 'text' ? f.colour(c) : f.highlight(c)),
      })),
      { label: 'more…', icon: '', run: () => f.openPicker(mode, { x, y }) },
    ];
    return [
      { label: 'text colour', icon: 'colour', sub: ring('text') },
      { label: 'highlight', icon: 'marker', sub: ring('highlight') },
    ];
  }

  close() {
    this.menu = null;
  }

  /** An item of the ring chosen: done (a ring of its own, for colours, opens where the pointer is, `at`). */
  pick(it: RadialItem, at?: { x: number; y: number }) {
    const r = this.menu;
    if (it.sub && r) {
      this.menu = { ...r, ...(at ?? {}), title: it.label, items: it.sub(), pointer: undefined };
      return;
    }
    this.menu = null;
    it.run?.();
    this.ed.touch();
  }
}
