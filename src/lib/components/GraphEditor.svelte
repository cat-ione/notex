<script lang="ts">
  // A graph edited in a window over the note, as a graphing calculator has it: what it plots a
  // formula a row on the left (typed with the page's own formulas and caret, see GraphEditing),
  // each with its colour and anything wrong with it; its sliders and ranges under them; the graph
  // as big as the rest of the window, dragged to move what it shows (a 3D one: to turn it) and
  // zoomed with the wheel.
  import { untrack } from 'svelte';
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { NOTE_B, type Editor } from '$lib/editor.svelte';
  import { rowsOf, shownEnd } from '$lib/editor/graph.svelte';
  import { INKS } from '$lib/marks';
  import { markAt, traceAt } from '$lib/sketch/trace';
  import { compile, curveColor, niceRange, valueAt, wheelZoom, zoomRange, withHidden, pan3d, parsePlot, plot3dGeometry, plotGeometry, plotLook, zoom3d, type Frame3d, SLIDER_ROW, sliderName, sliderValue, VIEW, type Slider } from '$lib/sketch/plot';
  import { turned } from '$lib/sketch/sketcher.svelte';
  import { OPACITY, cssRgb } from '$lib/sketch/render3d';
  import { baseName, saveBlobFile } from '$lib/files';
  import { strokePx, type AxesLook, type CurveLook, type Shape } from '$lib/sketch/shapes';
  import MathView from './MathView.svelte';
  import SketchShapes from './SketchShapes.svelte';

  let { ed }: { ed: Editor } = $props();

  const g = untrack(() => ed.graphEd);
  /** The big graph's own id (the one in the note keeps its: their clip paths mustn't share one). */
  const BIG = 'graph-window';
  const shape = $derived(g.shape);
  const note = $derived(ed.noteEd.note && ed.noteEd.note.id === g.id ? ed.noteEd.note : null);
  const items = $derived(note?.blk.items ?? []);
  const rows = $derived(rowsOf(items));
  const label = $derived(note ? g.label(note.blk.items) : '');
  const spec = $derived(shape ? parsePlot(label, { defs: ed.mathEd.plotDefs, values: shape.params, tables: g.tables, meets: shape.meets, floor: shape.floor }) : null);
  const cur = $derived(note ? g.row() : -1);

  /** Each row's function in what the graph reads (-1: none, as a = 2, which only gives a letter a value). */
  const rowFn = $derived(g.rowFns(items, spec));
  /** The curves' own colours, as typed so far (by function, as the graph keeps them). */
  const colors = $derived(note ? g.colorsFor(items, spec ?? undefined) : undefined);
  /** Their own lines (thickness, dashes), the same way. */
  const looks = $derived(note ? g.looksFor(items, spec ?? undefined) : undefined);
  /** The curves hidden, and the graph as it's drawn without them (what it shows is fitted to those drawn). */
  const hidden = $derived(note ? g.hiddenFor(items, spec ?? undefined) : undefined);
  const drawnSpec = $derived(spec ? withHidden(spec, hidden) : null);

  // ── a row's colour ──

  /** The row whose colours are showing (null: none). */
  let picking = $state<number | null>(null);
  /** The colours a row can have: the graph's own (automatic), then the inks ('' the text colour). */
  const CHOICES: { c: string | undefined; name: string; css: string }[] = [
    { c: undefined, name: 'automatic', css: '' },
    ...INKS.map((c) => ({ c, name: c || 'text colour', css: c ? `var(--ink-${c})` : 'var(--fg)' })),
  ];
  /** The 3D graph as a web page of its own, to turn in a browser, saved where you choose. */
  async function saveWebPage() {
    if (!drawnSpec?.three || !shape) return;
    const { graphHtml } = await import('$lib/sketch/graphhtml');
    // (its title: what it plots, as plain as LaTeX can be read)
    const title = drawnSpec.fns.filter((f) => !f.hidden && !f.err).map((f) => f.line.replace(/\$/g, '').replace(/\\(left|right)(?![a-zA-Z])/g, '').replace(/\\([a-zA-Z]+)/g, '$1 ').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim()).join('\n');
    const html = graphHtml(drawnSpec, { title, rgb: (i) => cssRgb(curveColor(i, shape.color, colors)), opacity: shape.opacity ?? OPACITY, heat: !!shape.colorScale, view: shape.view ?? VIEW });
    const where = await saveBlobFile(`${(ed.fileName || 'note').replace(/\.\w+$/, '')} graph`, new Blob([html], { type: 'text/html' }), { ext: 'html', label: 'web page' });
    if (where) ed.flash(`saved ${baseName(where)}`);
  }

  /** A 3D graph's views: as at first, from the front, the side, straight down. */
  const CAMERAS: { view: [number, number]; name: string }[] = [
    { view: [VIEW[0], VIEW[1]], name: 'turned' },
    { view: [0, 0], name: 'front' },
    { view: [-90, 0], name: 'side' },
    { view: [0, 90], name: 'above' },
  ];

  // ── a 2D graph's axes ──

  const AXES: { style: AxesLook['style']; name: string }[] = [
    { style: undefined, name: 'crossing' },
    { style: 'frame', name: 'frame' },
    { style: 'edges', name: 'at the edges' },
    { style: 'none', name: 'none' },
  ];
  const NUMBER_SIZES: { size: AxesLook['numbers']; name: string }[] = [
    { size: 'small', name: 'small' },
    { size: undefined, name: 'usual' },
    { size: 'large', name: 'large' },
    { size: 'none', name: 'none' },
  ];
  const TICK_WORDS = ['far fewer', 'fewer', 'usual', 'more', 'many more'];
  const axesLook = $derived(shape?.axes ?? {});
  const setAxes = (set: AxesLook) => shape && ed.sketch.setGraphAxes(shape.id, set);

  /** A curve's own line: dashes, then thickness (undefined: as the graph draws its curves). */
  const DASHES: { dash: CurveLook['dash']; name: string; d: string }[] = [
    { dash: undefined, name: 'solid line', d: '' },
    { dash: true, name: 'dashed line', d: '4 3' },
    { dash: 'dot', name: 'dotted line', d: '0 3.2' },
  ];
  const WIDTH_CHOICES: { width: CurveLook['width']; name: string }[] = [
    { width: 1, name: 'thin line' },
    { width: undefined, name: 'usual line' },
    { width: 3, name: 'thick line' },
  ];
  function pick(r: number, c: string | undefined) {
    run(() => g.setColor(r, c));
    picking = null;
  }
  /** Keys in the colours: ← → between them, Esc closes them (not the window). */
  function pickKey(e: KeyboardEvent) {
    e.stopPropagation();
    const bs = [...(e.currentTarget as HTMLElement).querySelectorAll('button')];
    const at = bs.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') (e.preventDefault(), (picking = null));
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      bs[(at + (e.key === 'ArrowRight' ? 1 : -1) + bs.length) % bs.length]?.focus();
    }
  }
  /** Focus the colours as they open (so the keys reach them). */
  const focusFirst = (el: HTMLElement) => void (el.querySelector<HTMLButtonElement>('button.on') ?? el.querySelector('button'))?.focus();
  /** A press anywhere but the colours closes them. */
  function outside(e: MouseEvent) {
    if (picking !== null && !(e.target as Element).closest?.('.colors, .swatch')) picking = null;
  }
  const emptyRow = (s: number, e: number) => items.slice(s, e).every((it) => it.t === 'm' && !it.root.length);

  // ── the graph, as big as its pane ──

  let W = $state(600), H = $state(400);
  /** A 3D graph being turned in the window (the note's own changes when it's let go). */
  let turnView = $state<[number, number] | null>(null);
  /** Its box (taller than the pane by its sliders' rows: they're beside it here, so out of sight below). */
  const box = $derived({ x: 0, y: 0, w: W, h: H + (spec?.sliders?.length ?? 0) * SLIDER_ROW });
  const big = $derived(shape ? ({ ...shape, id: BIG, ...box, label, colors, looks, hidden, tables: g.tables, view: turnView ?? shape.view } as Shape) : null);
  /** The 2D graph as laid out in its pane: its ranges and plotting area. */
  const laid = () => (drawnSpec && !drawnSpec.three ? plotGeometry(drawnSpec, box, 60, shape ? plotLook(shape) : undefined) : null);
  /**
   * The 2D graph's ranges and plotting area: as its label sets them, when it sets both (as it does
   * once it's panned or zoomed), without laying it out again; else as it's laid out.
   */
  const view2d = (): { ranges: { x: [number, number]; y: [number, number] }; area: { x: number; y: number; w: number; h: number } } | null => {
    if (!spec || spec.three) return null;
    if (spec.yr && g.range('x') && g.range('y')) {
      const rows = spec.sliders?.length ?? 0;
      return { ranges: { x: spec.xr, y: spec.yr }, area: { x: box.x + 6, y: box.y + 6, w: Math.max(10, box.w - 12), h: Math.max(10, box.h - 12 - rows * SLIDER_ROW) } };
    }
    return laid();
  };
  const shown = $derived(spec && !spec.three ? view2d()?.ranges : null);

  // ── zooming ──

  /** How far it's zoomed in, as a power of two: 0 shows x from -5 to 5, each step twice as close. */
  const level = $derived.by(() => {
    const xr = spec?.three ? spec.xr : shown?.x;
    return xr && xr[1] > xr[0] ? Math.log2(10 / (xr[1] - xr[0])) : 0;
  });
  /** Zoom in (k < 1) or out round the middle of what it shows. */
  function zoomBy(k: number) {
    if (!spec || !(k > 0)) return;
    if (spec.three) {
      const r = zoom3d(spec, k);
      return g.showRanges(r.xr, r.yr, r.zr);
    }
    const v = view2d();
    if (!v) return;
    g.showRanges(zoomRange(v.ranges.x, k), zoomRange(v.ranges.y, k));
  }
  /** The zoom slider moved: to that level. */
  const zoomTo = (to: number) => soon(() => zoomBy(2 ** (level - to)));
  /** A zoom as said beside the slider: 1× at -5 to 5. */
  const zoomText = (l: number) => { const f = 2 ** l; return `${f >= 10 ? Math.round(f) : f >= 1 ? f.toFixed(1) : f.toPrecision(2)}×`; };

  /** One change of what it shows a frame, however fast the pointer's events come (the last one). */
  let pending: (() => void) | null = null;
  function soon(f: () => void) {
    if (!pending) requestAnimationFrame(() => { const p = pending; pending = null; p?.(); });
    pending = f;
  }

  /** A drag on the graph: turning a 3D one (`view`), panning a 3D one (`floor`) or a 2D one (its ranges and area). */
  let drag: { id: number; x: number; y: number; xr?: [number, number]; yr?: [number, number]; w?: number; h?: number; view?: [number, number]; floor?: { frame: Frame3d; view: [number, number] } } | null = null;
  let frame = 0;
  /**
   * A press on the graph, with any button: a 2D graph pans; a 3D one turns, or with the right
   * button pans across its floor (as other graphing and 3D programs have it).
   */
  function paneDown(e: PointerEvent) {
    // (a second finger: the first goes on)
    if (!spec || !shape || e.button > 2 || drag) return;
    // (no browser autoscroll for the middle button)
    e.preventDefault();
    pressed = { x: e.clientX, y: e.clientY, button: e.button };
    hover = null;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const view = shape.view ?? VIEW;
    if (spec.three && e.button !== 2) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, view };
    else if (spec.three) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, floor: { frame: plot3dGeometry(spec, box, view, 8, true).frame, view } };
    else {
      const v = laid();
      if (v) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, xr: v.ranges.x, yr: v.ranges.y, w: v.area.w, h: v.area.h };
    }
  }
  function paneMove(e: PointerEvent) {
    const d = drag;
    if (!d) return void traceMove(e);
    if (e.pointerId !== d.id) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (d.view) {
      // (as a graph is turned in the note: across round its upright axis, up and down tipping it)
      const v = turned([d.view[0] + dx / 2, d.view[1] + dy / 2]);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => (turnView = v));
    } else if (d.floor) {
      const { frame: f, view } = d.floor;
      soon(() => { const r = pan3d(f, view, dx, dy); g.showRanges(r.xr, r.yr); });
    } else if (d.xr && d.yr && d.w && d.h) {
      const ux = (dx / d.w) * (d.xr[1] - d.xr[0]), uy = (dy / d.h) * (d.yr[1] - d.yr[0]);
      const [xr, yr] = [d.xr, d.yr];
      soon(() => g.showRanges([xr[0] - ux, xr[1] - ux], [yr[0] + uy, yr[1] + uy]));
    }
  }
  function paneUp(e: PointerEvent) {
    if (drag && e.pointerId !== drag.id) return;
    // (a click, not a drag: on a marked point, its coordinates kept showing, or no longer)
    const p = pressed;
    pressed = null;
    if (p && p.button === 0 && e.type === 'pointerup' && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 4) {
      // (shift+click with a vector field: a trajectory from there, or no longer)
      if (e.shiftKey && hasField) startAt(e);
      else pin(e);
    }
    if (drag?.view && turnView && shape) ed.sketch.turnGraph(shape.id, turnView);
    cancelAnimationFrame(frame);
    turnView = null;
    drag = null;
  }
  // ── tracing ──

  /** The 2D graph as drawn in the window (its curves, marked points, ranges), to trace. */
  const drawnGeom = $derived(drawnSpec && !drawnSpec.three ? plotGeometry(drawnSpec, box, undefined, shape ? plotLook(shape) : undefined) : null);
  /** (its curves' lines, read once a drawing) */
  const traceLines = $derived(drawnGeom ? new Map<string, number[][][]>() : null);
  /** Where the pointer is on a curve, or a marked point it's over (null: neither, or dragging). */
  let hover = $state<{ x: number; y: number; i: number; label: string; mark: boolean } | null>(null);
  /** The marked points whose coordinates stay showing (clicked), by function and coordinates. */
  let pins = $state<string[]>([]);
  const markKey = (m: { i: number; label: string }) => `${m.i}:${m.label}`;
  /** A press on the graph, not yet a drag. */
  let pressed: { x: number; y: number; button: number } | null = null;
  const inPane = (e: PointerEvent | MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  /** The pointer over the graph: the curve point (or marked point) nearest it. */
  function traceMove(e: PointerEvent) {
    if (!drawnGeom || !drawnSpec || e.pointerType === 'touch') return;
    const p = inPane(e);
    const m = markAt(drawnGeom, p);
    if (m) return void (hover = { x: m.x, y: m.y, i: m.i, label: m.label, mark: true });
    const t = traceAt(drawnSpec, drawnGeom, p, 14, traceLines ?? undefined);
    hover = t && { x: t.x, y: t.y, i: t.i, label: t.label, mark: false };
  }
  /** Whether the graph has a vector field (and so trajectories to draw). */
  const hasField = $derived(!!drawnSpec && !drawnSpec.three && drawnSpec.fns.some((f) => f.field && !f.hidden));
  /** A trajectory from where the graph is shift+clicked, or none from a start there (within a few pixels) any more. */
  function startAt(e: PointerEvent) {
    if (!drawnGeom || !shape) return;
    const [px, py] = inPane(e), { area, ranges } = drawnGeom;
    const near = (shape.starts ?? []).findIndex(([x, y]) => { const q = drawnGeom.at(x, y); return Math.hypot(q.x - px, q.y - py) < 8; });
    const x = ranges.x[0] + ((px - area.x) / area.w) * (ranges.x[1] - ranges.x[0]), y = ranges.y[0] + ((area.y + area.h - py) / area.h) * (ranges.y[1] - ranges.y[0]);
    const round = (v: number, span: number) => +v.toFixed(Math.max(0, 3 - Math.floor(Math.log10(span))));
    const starts = near >= 0 ? (shape.starts ?? []).filter((_, k) => k !== near) : [...(shape.starts ?? []), [round(x, ranges.x[1] - ranges.x[0]), round(y, ranges.y[1] - ranges.y[0])] as [number, number]];
    ed.sketch.setGraphFlow(shape.id, { flow: true, starts });
  }
  /** A click on a marked point: its coordinates kept showing, or no longer. */
  function pin(e: PointerEvent) {
    if (!drawnGeom) return;
    const m = markAt(drawnGeom, inPane(e));
    if (!m) return;
    const k = markKey(m);
    pins = pins.includes(k) ? pins.filter((q) => q !== k) : [...pins, k];
  }
  /** Where a point's coordinates go: beside it, inside the graph. */
  const tagAt = (x: number, y: number, label: string) => {
    const w = label.length * 7 + 10;
    return { x: x + 10 + w > W ? x - 10 - w : x + 10, y: y - 26 < 0 ? y + 8 : y - 26, w };
  };

  /** The wheel zooms in or out round the pointer (a 3D graph: round its middle); the wheel's turns in a frame, together. */
  let wheelK = 1;
  function paneWheel(e: WheelEvent) {
    e.preventDefault();
    wheelK *= wheelZoom(e);
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    soon(() => {
      const k = wheelK;
      wheelK = 1;
      if (spec?.three) return zoomBy(k);
      const v = view2d();
      if (!v) return;
      const c = valueAt(v, px, py);
      g.showRanges(zoomRange(v.ranges.x, k, c.x), zoomRange(v.ranges.y, k, c.y));
    });
  }

  // ── the rows ──

  /** Something done from the window (a button): as a key is, so the caret and the note follow. */
  const run = (f: () => void) => ed.withFrame(() => (f(), ed.touch()));

  function down(e: MouseEvent) {
    if (e.button > 1) return;
    e.stopPropagation();
    e.preventDefault();
    // (a range's field may have the keys: typing goes to the rows again)
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    if (e.button !== 0 || !g.id) return;
    ed.mouse.noteDown(g.id, e);
    if (e.detail === 1) run(() => g.settle());
  }

  /** The caret, in the window (the page's is under it). */
  const caret = $derived.by(() => {
    const c = ed.caret, p = ed.page?.getBoundingClientRect();
    return c && p && note ? { x: p.left + c.r.x, y: p.top + c.r.y, w: c.r.w, h: c.r.h, shape: c.shape } : null;
  });

  // ── sliders and ranges ──

  let sliding = false;
  function slide(sl: Slider, e: Event) {
    if (!shape) return;
    ed.sketch.slide(shape.id, sl.name, +(e.currentTarget as HTMLInputElement).value, !sliding);
    sliding = true;
  }
  /** A number typed in a field beside a slider (2, -1.5, 2pi, π/2), or null if it isn't one. */
  function typed(text: string): number | null {
    const t = text.trim().replace(/−/g, '-').replace(/×$/, '').replace(/π/g, 'pi').trim();
    if (!t) return null;
    try {
      const v = compile(t)(0);
      return Number.isFinite(v) ? v : null;
    } catch {
      return null;
    }
  }
  /** Enter keeps what's typed in a slider's field; Esc puts back what it was. */
  function valueKey(e: KeyboardEvent) {
    const el = e.currentTarget as HTMLInputElement;
    if (e.key === 'Enter') el.blur();
    else if (e.key === 'Escape') (el.value = el.defaultValue), el.blur();
  }
  /**
   * A letter's value typed beside its slider: the slider goes there, its range widening to take
   * it if it's past an end (as other graphing programs have it). Not a number: as it was.
   */
  function setValue(sl: Slider, el: HTMLInputElement) {
    const v = typed(el.value);
    if (v === null || !shape) return void (el.value = sliderValue(sl.value));
    if (v < sl.lo || v > sl.hi) run(() => g.setRange(sl.name, String(Math.min(sl.lo, v)), String(Math.max(sl.hi, v))));
    ed.sketch.slide(shape.id, sl.name, v, true);
    el.value = sliderValue(v);
  }
  /** How much a 3D graph's surfaces hide (1: solid), and as said beside its slider. */
  const opacity = $derived(shape?.opacity ?? OPACITY);
  const percent = (v: number) => `${Math.round(v * 100)}%`;
  /** (a drag of the opacity slider: one undo step) */
  let fading = false;
  function setOpacity(v: number) {
    if (!shape) return;
    ed.sketch.setOpacity(shape.id, v, !fading);
    fading = true;
  }
  /** An opacity typed: 60, 60% or 0.6. */
  function typeOpacity(el: HTMLInputElement) {
    const t = el.value.trim().replace(/%$/, '');
    const v = typed(t);
    if (v === null || !shape) return void (el.value = percent(opacity));
    const to = /%/.test(el.value) || v > 1 ? v / 100 : v;
    ed.sketch.setOpacity(shape.id, to, true);
    el.value = percent(Math.max(0.05, Math.min(1, to)));
  }
  /** A zoom typed (4, 4×, 0.25): to that, round the middle. */
  function setZoom(el: HTMLInputElement) {
    const v = typed(el.value);
    if (v === null || v <= 0) return void (el.value = zoomText(level));
    zoomBy(2 ** (level - Math.log2(v)));
  }
  // ── tables ──

  /** A subscript, as a table's columns have it (x₁). */
  const sub = (n: number) => String(n).replace(/\d/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[+d]);
  /** A fitted value as shown: to four figures. */
  const fitValue = (v: number) => (Math.abs(v) >= 1e4 || (v !== 0 && Math.abs(v) < 1e-3) ? v.toPrecision(4) : String(+v.toFixed(4))).replace('-', '−');
  /** A cell typed: a number (or an expression, 2pi), or emptied. */
  function setCell(t: number, r: number, col: 'x' | 'y', el: HTMLInputElement) {
    const v = el.value.trim() ? typed(el.value) : null;
    if (el.value.trim() && v === null) return void (el.value = String(g.tables[t]?.[col][r] ?? ''));
    run(() => g.setCell(t, r, col, v));
  }
  /** Enter in a cell: the one below (a new row at the end); Esc: back to the rows. */
  function cellKey(e: KeyboardEvent) {
    const el = e.currentTarget as HTMLInputElement;
    if (e.key === 'Escape') return el.blur();
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const [t, r, col] = el.dataset.cell!.split(',');
    el.blur();
    // (once it's kept and the table has grown, the cell below)
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`.graph-ed [data-cell="${t},${+r + 1},${col}"]`)?.focus());
  }

  /** A range's two fields changed: the range they say (one empty: as it is now; both: the graph's own). */
  function setRange(name: string, e: Event) {
    const fields = [...((e.currentTarget as HTMLElement).closest('.range')?.querySelectorAll('input') ?? [])];
    const both = fields.every((i) => !i.value.trim());
    const [lo, hi] = fields.map((i) => (both ? '' : (i.value.trim() || i.placeholder).replace(/−/g, '-')));
    run(() => g.setRange(name, lo ?? '', hi ?? ''));
  }
  /** The range whose fields were typed in since they were last kept. */
  let edited: string | null = null;
  /** Out of a range's fields (not from one to the other: half a range isn't one yet): what was typed is kept. */
  function left(name: string, e: FocusEvent) {
    const box = e.currentTarget as HTMLElement;
    if (box.contains(e.relatedTarget as Node | null) || edited !== name) return;
    edited = null;
    setRange(name, e);
  }
  /** Esc in a field: back to the rows; Enter: keep what it says. */
  function fieldKey(e: KeyboardEvent) {
    if (e.key === 'Escape' || e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
  }
  const fmt = (r: [number, number] | null | undefined) => (r ? niceRange(r).split('..').map((v) => v.replace('-', '−')) : ['', '']);
  const usesT = $derived(!!spec?.fns.some((f) => f.curve && !f.curve.polar));
  const usesTheta = $derived(!!spec?.fns.some((f) => f.curve?.polar || f.region?.curve?.polar));
  const rangeRows = $derived(
    !spec
      ? []
      : [
          { name: 'x', auto: fmt(shown?.x ?? spec.xr) },
          { name: 'y', auto: fmt(shown?.y ?? spec.yr) },
          ...(spec.three ? [{ name: 'z', auto: fmt(spec.zr) }] : []),
          ...(usesT ? [{ name: 't', auto: fmt(spec.tr) }] : []),
          ...(usesTheta ? [{ name: 'θ', auto: fmt(spec.thr) }] : []),
        ],
  );
</script>

{#if shape && note && big}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="graph-ed" onmousedowncapture={outside} onmousedown={(e) => e.target === e.currentTarget && run(() => g.close())} onwheel={(e) => e.stopPropagation()}>
    <div class="win" role="dialog" aria-modal="true" aria-label="graph" data-own-tab transition:fly={{ y: 8, duration: 180, easing: cubicOut }}>
      <header>
        <span class="title">graph</span>
        <span class="keys">{ed.input !== 'mouse' ? 'enter new row · ↑↓ rows · ctrl+z undo' : spec?.three ? 'drag to turn · right-drag to pan · wheel to zoom' : 'drag to pan · wheel to zoom'}</span>
        <button class="done" onclick={() => run(() => g.close())}>done{#if ed.input === 'keys'} <kbd>esc</kbd>{/if}</button>
      </header>
      <div class="body">
        <aside class="side" onscroll={() => ed.touch()}>
          <div class="rows noting" onmousedown={down}>
            {#each rows as [s, e], r (r)}
              {@const i = rowFn[r]}
              {@const fn = i >= 0 ? spec?.fns[i] : undefined}
              {@const own = g.rowColor(items, r)}
              {@const off = g.rowHidden(items, r)}
              {@const look = g.rowLook(items, r)}
              <div class="row" class:cur={cur === r}>
                <span class="num">{r + 1}</span>
                <button
                  class="swatch"
                  class:off
                  class:none={own === undefined && (!fn || fn.err)}
                  style:background={own !== undefined ? (own ? `var(--ink-${own})` : 'var(--fg)') : fn && !fn.err ? curveColor(i, shape.color, colors) : undefined}
                  aria-label="colour of row {r + 1}{off ? ' (hidden)' : ''}"
                  aria-expanded={picking === r}
                  data-tip="colour"
                  onmousedown={(ev) => ev.stopPropagation()}
                  onclick={() => (picking = picking === r ? null : r)}
                ></button>
                {#if picking === r}
                  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
                  <div class="colors" role="group" aria-label="colours" use:focusFirst onkeydown={pickKey} onmousedown={(ev) => ev.stopPropagation()}>
                    {#each CHOICES as ch (ch.name)}
                      <button class="dot" class:auto={ch.c === undefined} class:on={own === ch.c} aria-pressed={own === ch.c} style:background={ch.css || undefined} aria-label={ch.name} data-tip={ch.name} onclick={() => pick(r, ch.c)}></button>
                    {/each}
                    <!-- (and not drawn at all: the curve hidden, its formula still in use) -->
                    <span class="sep"></span>
                    <button class="eye" class:on={off} aria-pressed={off} aria-label={off ? 'show the curve' : 'hide the curve'} data-tip={off ? 'show the curve' : 'hide the curve'} onclick={() => { run(() => g.toggleHidden(r)); picking = null; }}>
                      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z" /><circle cx="8" cy="8" r="2" />{#if !off}<path d="M2.5 13.5l11-11" />{/if}</svg>
                    </button>
                    <!-- (its own line: dashed or dotted, thinner or thicker) -->
                    <span class="sep"></span>
                    {#each DASHES as dc (dc.name)}
                      <button class="look" class:on={look?.dash === dc.dash} aria-pressed={look?.dash === dc.dash} aria-label={dc.name} data-tip={dc.name} onclick={() => run(() => g.setLook(r, { dash: dc.dash }))}><svg viewBox="0 0 20 12" aria-hidden="true"><path d="M2 6h16" stroke-dasharray={dc.d || undefined} /></svg></button>
                    {/each}
                    <span class="sep"></span>
                    {#each WIDTH_CHOICES as wc (wc.name)}
                      <button class="look" class:on={look?.width === wc.width} aria-pressed={look?.width === wc.width} aria-label={wc.name} data-tip={wc.name} onclick={() => run(() => g.setLook(r, { width: wc.width }))}><svg viewBox="0 0 20 12" aria-hidden="true"><path d="M2 6h16" style:stroke-width={strokePx(wc.width)} /></svg></button>
                    {/each}
                  </div>
                {/if}
                <div class="field" class:empty={emptyRow(s, e)} data-hint={r === 0 ? 'y = sin x' : 'another formula, or a = 2'}><span class="line">{#each items.slice(s, e) as it, k (it.id)}{#if it.t === 'c'}<span class="ch" class:lsel={ed.isSelected(NOTE_B, s + k)} data-nx={it.id}>{it.ch}</span>{:else}<MathView item={it} cursor={ed.drawings.inFormula && ed.o === s + k ? ed.mc : null} sel={ed.drawings.inFormula && ed.o === s + k ? ed.mathSelRange : null} selected={ed.isSelected(NOTE_B, s + k)} />{/if}{/each}{#if e < items.length}<span class="ch nl" data-nx={items[e].id}>&#8203;</span>{:else}<span class="eol">&#8203;</span>{/if}</span></div>
                <button class="del" aria-label="remove row {r + 1}" data-tip="remove" onmousedown={(ev) => ev.stopPropagation()} onclick={() => run(() => g.deleteRow(r))}>×</button>
                {#if fn?.err}<div class="err">{fn.err}</div>{/if}
                {#if fn?.fit}
                  <!-- (a fit: the values found, and how well it fits) -->
                  <div class="fitinfo">{#each Object.entries(fn.fit.values) as [k, v] (k)}<span><i>{sliderName(k)}</i> = {fitValue(v)}</span>{/each}<span>R² = {fitValue(fn.fit.r2)}</span></div>
                {/if}
              </div>
            {/each}
          </div>
          <div class="adds">
            <button class="add" onclick={() => run(() => g.addRow())}>+ add a row{#if ed.input === 'keys'} <kbd>enter</kbd>{/if}</button>
            <button class="add" onclick={() => run(() => g.addTable())}>+ add a table</button>
          </div>

          {#each g.tables as tb, t (t)}
            {@const i = spec?.fns.findIndex((f) => f.line === `table ${t + 1}`) ?? -1}
            <section class="table">
              <h3>
                <span class="swatch" style:background={i >= 0 && shape ? curveColor(i, shape.color, colors) : undefined}></span>
                table {t + 1}
                <span class="hint">fit with y{sub(t + 1)} ~ a x{sub(t + 1)} + b</span>
                <button class="del" aria-label="remove table {t + 1}" data-tip="remove" onclick={() => run(() => g.deleteTable(t))}>×</button>
              </h3>
              <div class="cells" role="grid" aria-label="table {t + 1}">
                <span class="colname"><i>x</i>{sub(t + 1)}</span><span class="colname"><i>y</i>{sub(t + 1)}</span>
                {#each Array.from({ length: Math.max(tb.x.length, tb.y.length) + 1 }) as _, r (r)}
                  {#each ['x', 'y'] as const as col (col)}
                    <input class="cell" data-cell="{t},{r},{col}" aria-label="{col}{sub(t + 1)}, row {r + 1}" value={tb[col][r] ?? ''} onkeydown={cellKey} onchange={(e) => setCell(t, r, col, e.currentTarget)} />
                  {/each}
                {/each}
              </div>
            </section>
          {/each}

          {#if spec?.sliders?.length}
            <section>
              <h3>sliders</h3>
              {#each spec.sliders as sl (sl.name)}
                {@const r = g.range(sl.name)}
                <div class="slider">
                  <span class="sname">{sliderName(sl.name)}</span>
                  <input type="range" aria-label={sliderName(sl.name)} min={sl.lo} max={sl.hi} step={(sl.hi - sl.lo) / 200} value={sl.value} oninput={(e) => slide(sl, e)} onchange={() => (sliding = false)} />
                  <input class="val" aria-label="{sliderName(sl.name)} value" value={sliderValue(sl.value)} onfocus={(e) => e.currentTarget.select()} onkeydown={valueKey} onchange={(e) => setValue(sl, e.currentTarget)} />
                  <div class="range bounds" oninput={() => (edited = sl.name)} onfocusout={(e) => left(sl.name, e)}>
                    <input aria-label="{sliderName(sl.name)} from" value={r ? shownEnd(r.lo) : ''} placeholder={fmt([sl.lo, sl.hi])[0]} onkeydown={fieldKey} />
                    <span>to</span>
                    <input aria-label="{sliderName(sl.name)} to" value={r ? shownEnd(r.hi) : ''} placeholder={fmt([sl.lo, sl.hi])[1]} onkeydown={fieldKey} />
                  </div>
                </div>
              {/each}
            </section>
          {/if}

          {#if spec?.three}
            <!-- (a 3D graph: how much its surfaces hide what's behind them) -->
            <section>
              <h3>surfaces</h3>
              <div class="zoom">
                <span class="rname">opacity</span>
                <input type="range" aria-label="opacity" min="0.05" max="1" step="0.01" value={opacity} oninput={(e) => setOpacity(+e.currentTarget.value)} onchange={() => (fading = false)} />
                <input class="val" aria-label="opacity value" value={percent(opacity)} onfocus={(e) => e.currentTarget.select()} onkeydown={valueKey} onchange={(e) => typeOpacity(e.currentTarget)} />
              </div>
              <div class="switches">
                <button class="switch" aria-pressed={!!shape?.contours} onclick={() => shape && ed.sketch.setGraphLines(shape.id, { contours: !shape.contours })}>contour lines</button>
                <button class="switch" aria-pressed={shape?.meets !== false} onclick={() => shape && ed.sketch.setGraphLines(shape.id, { meets: shape.meets === false })}>where surfaces meet</button>
                <button class="switch" aria-pressed={!!shape?.floor} onclick={() => shape && ed.sketch.setGraphLines(shape.id, { floor: !shape.floor })}>contours on the floor</button>
                <button class="switch" aria-pressed={!!shape?.colorScale} onclick={() => shape && ed.sketch.setGraphLines(shape.id, { colorScale: !shape.colorScale })}>colour by height</button>
                <button class="switch" onclick={() => void saveWebPage()}>save as a web page</button>
              </div>
              <!-- (how it's turned: as at first, or looking from the front, the side, or straight down) -->
              <div class="zoom">
                <span class="rname">view</span>
                <div class="switches views" role="radiogroup" aria-label="view">
                  {#each CAMERAS as cam (cam.name)}<button class="switch" role="radio" aria-checked={(shape?.view ?? VIEW)[0] === cam.view[0] && (shape?.view ?? VIEW)[1] === cam.view[1]} onclick={() => shape && ed.sketch.turnGraph(shape.id, cam.view)}>{cam.name}</button>{/each}
                </div>
              </div>
            </section>
          {/if}

          {#if spec && !spec.three}
            <!-- (a 2D graph: how its axes are drawn) -->
            <section class="axes">
              <h3>axes</h3>
              <div class="switches" role="radiogroup" aria-label="axes">
                {#each AXES as a (a.name)}<button class="switch" role="radio" aria-checked={axesLook.style === a.style} onclick={() => setAxes({ style: a.style })}>{a.name}</button>{/each}
              </div>
              <div class="switches">
                <button class="switch" aria-pressed={!!axesLook.arrows} onclick={() => setAxes({ arrows: axesLook.arrows ? undefined : true })}>arrows</button>
                <button class="switch" aria-pressed={!!axesLook.minor} onclick={() => setAxes({ minor: axesLook.minor ? undefined : true })}>small ticks</button>
                <button class="switch" aria-pressed={axesLook.grid !== false} onclick={() => setAxes({ grid: axesLook.grid === false ? undefined : false })}>grid</button>
              </div>
              <div class="zoom">
                <span class="rname">ticks</span>
                <div class="steps">
                  <button aria-label="fewer ticks" disabled={(axesLook.ticks ?? 0) <= -2} onclick={() => setAxes({ ticks: (axesLook.ticks ?? 0) - 1 })}>−</button>
                  <span class="stepname">{TICK_WORDS[(axesLook.ticks ?? 0) + 2]}</span>
                  <button aria-label="more ticks" disabled={(axesLook.ticks ?? 0) >= 2} onclick={() => setAxes({ ticks: (axesLook.ticks ?? 0) + 1 })}>+</button>
                </div>
              </div>
              <div class="zoom">
                <span class="rname">numbers</span>
                <div class="switches numbers" role="radiogroup" aria-label="numbers">
                  {#each NUMBER_SIZES as n (n.name)}<button class="switch" role="radio" aria-checked={axesLook.numbers === n.size} onclick={() => setAxes({ numbers: n.size })}>{n.name}</button>{/each}
                </div>
              </div>
            </section>
          {/if}

          {#if hasField}
            <!-- (a vector field: its trajectories, a phase portrait) -->
            <section class="flow">
              <h3>vector field</h3>
              <div class="switches">
                <button class="switch" aria-pressed={!!shape?.flow} onclick={() => shape && ed.sketch.setGraphFlow(shape.id, { flow: !shape.flow })}>trajectories</button>
                {#if shape?.starts?.length}<button class="switch" onclick={() => shape && ed.sketch.setGraphFlow(shape.id, { starts: [] })}>spread them out again</button>{/if}
              </div>
              <p class="note">{shape?.starts?.length ? `from ${shape.starts.length} point${shape.starts.length === 1 ? '' : 's'}: ` : ''}shift+click the graph to start one there (again on it takes it away)</p>
            </section>
          {/if}

          <section>
            <h3>ranges</h3>
            <div class="zoom">
              <span class="rname">zoom</span>
              <input type="range" aria-label="zoom" min="-8" max="8" step="0.02" value={level} oninput={(e) => zoomTo(+e.currentTarget.value)} />
              <input class="val zval" aria-label="zoom value" value={zoomText(level)} onfocus={(e) => e.currentTarget.select()} onkeydown={valueKey} onchange={(e) => setZoom(e.currentTarget)} />
            </div>
            {#each rangeRows as q (q.name)}
              {@const r = g.range(q.name)}
              <div class="range" oninput={() => (edited = q.name)} onfocusout={(e) => left(q.name, e)}>
                <span class="rname">{q.name}</span>
                <input aria-label="{q.name} from" value={r ? shownEnd(r.lo) : ''} placeholder={q.auto[0]} onkeydown={fieldKey} />
                <span>to</span>
                <input aria-label="{q.name} to" value={r ? shownEnd(r.hi) : ''} placeholder={q.auto[1]} onkeydown={fieldKey} />
              </div>
            {/each}
            <button class="fit" onclick={() => run(() => g.resetView())}>zoom to fit</button>
          </section>
        </aside>
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="pane" class:three={spec?.three} bind:clientWidth={W} bind:clientHeight={H} onpointerdown={paneDown} onpointermove={paneMove} onpointerup={paneUp} onpointercancel={paneUp} onpointerleave={() => (hover = null)} onwheel={paneWheel} oncontextmenu={(e) => e.preventDefault()}>
          <svg width={W} height={H} viewBox="0 0 {W} {H}" role="img" aria-label="the graph">
            <SketchShapes shapes={[big]} sel={spec?.three ? [BIG] : []} defs={ed.mathEd.plotDefs} turning={turnView ? { id: BIG, view: turnView } : null} bare />
            {#if drawnGeom && shape}
              <!-- the marked points (crossings, turns), the point traced, and the coordinates shown -->
              <g class="trace">
                {#each drawnGeom.marks as m (markKey(m))}
                  <circle class="mark" cx={m.x} cy={m.y} r="3.5" stroke={curveColor(m.i, shape.color, colors)} />
                {/each}
                {#each drawnGeom.marks.filter((m) => pins.includes(markKey(m)) && !(hover?.mark && hover.label === m.label && hover.i === m.i)) as m (markKey(m))}
                  {@const t = tagAt(m.x, m.y, m.label)}
                  <circle class="mark on" cx={m.x} cy={m.y} r="4" fill={curveColor(m.i, shape.color, colors)} />
                  <rect class="tag" x={t.x} y={t.y} width={t.w} height="18" rx="4" />
                  <text class="tagtext" x={t.x + 5} y={t.y + 13}>{m.label}</text>
                {/each}
                {#if hover}
                  {@const t = tagAt(hover.x, hover.y, hover.label)}
                  <circle class="mark on" cx={hover.x} cy={hover.y} r={hover.mark ? 4 : 4.5} fill={curveColor(hover.i, shape.color, colors)} />
                  <rect class="tag" x={t.x} y={t.y} width={t.w} height="18" rx="4" />
                  <text class="tagtext" x={t.x + 5} y={t.y + 13}>{hover.label}</text>
                {/if}
              </g>
            {/if}
          </svg>
        </div>
      </div>
    </div>
    {#if caret}
      <div class="caret {caret.shape}" style="transform: translate({caret.x}px, {caret.y}px); width: {caret.w}px; height: {caret.h}px;"></div>
    {/if}
  </div>
{/if}

<style>
  .graph-ed {
    position: fixed;
    inset: 0;
    /* (over the bars: it's a window of its own) */
    z-index: 36;
    display: grid;
    place-items: center;
    background: var(--scrim);
    font-family: var(--mono);
    font-size: 12.5px;
    font-variant-ligatures: none;
  }
  .win {
    width: min(1280px, 94vw);
    height: min(820px, 90vh);
    display: flex;
    flex-direction: column;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 9px 12px 9px 16px;
    border-bottom: 1px solid var(--border);
  }
  .title {
    color: var(--accent);
    font-weight: 700;
    font-size: 14px;
  }
  .keys {
    flex: 1;
    color: var(--muted);
    font-size: 11.5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  button {
    font: inherit;
    color: var(--fg);
    background: none;
    border: 1px solid var(--border);
    border-radius: 5px;
    padding: 4px 10px;
    cursor: pointer;
  }
  button:hover {
    border-color: var(--accent);
  }
  .done {
    color: var(--accent);
  }
  kbd {
    margin-left: 6px;
    font: inherit;
    color: var(--muted);
    font-size: 11px;
  }
  .body {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(280px, 380px) 1fr;
  }
  .side {
    overflow-y: auto;
    border-right: 1px solid var(--border);
    padding-bottom: 12px;
  }
  .row {
    position: relative;
    display: grid;
    grid-template-columns: 22px 10px 1fr 26px;
    align-items: center;
    gap: 8px;
    padding: 6px 8px 6px 6px;
  }
  .num {
    color: var(--muted);
    font-size: 11px;
    text-align: right;
  }
  .swatch {
    width: 12px;
    height: 12px;
    padding: 0;
    border: none;
    border-radius: 50%;
    cursor: pointer;
  }
  .swatch:hover,
  .swatch[aria-expanded='true'] {
    box-shadow: 0 0 0 2px var(--panel), 0 0 0 3px var(--accent);
  }
  .swatch.none {
    border: 1px dashed var(--muted);
    box-sizing: border-box;
  }
  /* (its curve hidden: a ring in its colour, the row's formula faded) */
  .swatch.off {
    background-clip: content-box !important;
    padding: 3px;
    border: 1.5px solid var(--muted);
    box-sizing: border-box;
  }
  .row:has(.swatch.off) .field {
    opacity: 0.55;
  }
  .sep {
    width: 1px;
    margin: 0 2px;
    background: var(--border);
  }
  .eye {
    display: grid;
    place-items: center;
    width: 22px;
    height: 18px;
    padding: 0;
    border: none;
    color: var(--muted);
  }
  .eye svg {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.3;
  }
  .eye svg circle {
    fill: currentColor;
    stroke: none;
  }
  .eye:hover,
  .eye.on {
    color: var(--accent);
  }
  /* a row's colours, under its swatch */
  .colors {
    position: absolute;
    left: 26px;
    top: calc(100% - 4px);
    z-index: 2;
    display: flex;
    gap: 6px;
    padding: 7px 8px;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 6px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  }
  .dot {
    width: 18px;
    height: 18px;
    padding: 0;
    border: none;
    border-radius: 50%;
  }
  .dot.auto {
    /* (the graph picks: the first few of its colours) */
    background: conic-gradient(var(--accent) 0 25%, var(--ink-red) 0 50%, var(--ink-green) 0 75%, var(--ink-purple) 0);
  }
  /* a curve's own line: dashes, thickness */
  .look {
    display: grid;
    place-items: center;
    width: 26px;
    height: 18px;
    padding: 0;
    border: none;
    border-radius: 4px;
    color: var(--muted);
  }
  .look svg {
    width: 20px;
    height: 12px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
  }
  .look:hover,
  .look.on {
    color: var(--accent);
  }
  .look.on,
  .look:focus-visible,
  .dot.on,
  .dot:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px var(--panel), 0 0 0 3.5px var(--accent);
  }
  /* each row's formula in a field of its own, outlined in the accent while it's typed in */
  .field {
    position: relative;
    display: flex;
    align-items: center;
    min-height: 36px;
    padding: 3px 10px;
    box-sizing: border-box;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg);
    color: var(--fg);
    font-family: var(--prose);
    font-size: 17px;
    line-height: 1.4;
    white-space: pre-wrap;
    overflow-x: auto;
    overflow-y: hidden;
    cursor: text;
    transition: border-color 120ms ease;
  }
  .row:hover .field {
    border-color: color-mix(in srgb, var(--accent) 40%, var(--border));
  }
  .row.cur .field {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 18%, transparent);
  }
  .line {
    min-width: 0;
  }
  /* (an empty row: its hint just after the caret, not the empty formula's square) */
  .field.empty :global(.nx-empty) {
    opacity: 0;
  }
  .field.empty::before {
    content: attr(data-hint);
    position: absolute;
    left: 16px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--muted);
    font-family: var(--mono);
    font-size: 12px;
    white-space: nowrap;
    pointer-events: none;
  }
  .nl,
  .eol {
    display: inline-block;
    width: 0;
  }
  .lsel,
  .field :global(.nx-sel),
  .field :global(.math.selected) {
    background: var(--text-sel);
    border-radius: 2px;
  }
  .del {
    border: none;
    color: var(--muted);
    font-size: 15px;
    padding: 0 6px;
    opacity: 0;
  }
  .row:hover .del,
  .row.cur .del {
    opacity: 1;
  }
  .del:hover {
    color: var(--danger);
  }
  .err {
    grid-column: 3 / 5;
    color: var(--danger);
    font-size: 11.5px;
  }
  .adds {
    display: flex;
    gap: 8px;
    margin: 10px 12px 4px;
  }
  .add {
    border-style: dashed;
    color: var(--muted);
  }
  /* a fit's values, under its row */
  .fitinfo {
    grid-column: 3 / 5;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    color: var(--muted);
    font-size: 11.5px;
  }
  .fitinfo i {
    font-family: var(--prose);
    font-size: 13px;
  }
  /* a table: its columns' names, then its cells, a row a point (one empty at the end, to type in) */
  .table h3 {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .table h3 .hint {
    flex: 1;
    font-size: 11px;
    opacity: 0.8;
  }
  .table h3 .del {
    opacity: 1;
  }
  .cells {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2px;
  }
  .colname {
    padding: 2px 6px;
    color: var(--fg);
    font-family: var(--prose);
    font-size: 15px;
  }
  .cell {
    min-width: 0;
    padding: 3px 6px;
    font: inherit;
    color: var(--fg);
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 3px;
  }
  .cell:focus {
    outline: none;
    border-color: var(--accent);
  }
  section {
    margin: 16px 12px 0;
  }
  h3 {
    margin: 0 0 8px;
    color: var(--muted);
    font-size: 11.5px;
    font-weight: 400;
  }
  .slider {
    display: grid;
    grid-template-columns: 28px 1fr 4.5em;
    align-items: center;
    gap: 8px;
    margin-bottom: 10px;
  }
  .sname {
    font-family: var(--prose);
    font-style: italic;
    font-size: 15px;
  }
  .switches {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .switch {
    font-size: 11.5px;
    color: var(--muted);
  }
  .switch[aria-pressed='true'],
  .switch[aria-checked='true'] {
    color: var(--accent);
    border-color: var(--accent);
  }
  .axes .switches {
    margin-bottom: 8px;
  }
  .flow .note {
    margin: 6px 0 0;
    font-size: 11px;
    color: var(--muted);
  }
  .views {
    grid-column: span 2;
  }
  .axes .numbers {
    grid-column: span 2;
    margin-bottom: 0;
  }
  /* more or fewer ticks: − and + round what it is */
  .steps {
    grid-column: span 2;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .steps button {
    width: 24px;
    padding: 1px 0;
  }
  .stepname {
    min-width: 6em;
    text-align: center;
    font-size: 11.5px;
    color: var(--muted);
  }
  /* a slider's value: as plain as the text beside it, a field once pointed at, to type a value in */
  .val {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    padding: 2px 5px;
    font: inherit;
    color: var(--fg);
    text-align: right;
    background: none;
    border: 1px solid transparent;
    border-radius: 4px;
  }
  .val:hover {
    border-color: var(--border);
  }
  .val:focus {
    outline: none;
    background: var(--bg);
    border-color: var(--accent);
  }
  .slider input[type='range'] {
    accent-color: var(--accent);
    min-width: 0;
  }
  .slider .bounds {
    grid-column: 2 / 4;
    margin: 0;
  }
  .range {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 6px;
    color: var(--muted);
  }
  .rname {
    width: 28px;
    flex-shrink: 0;
    color: var(--fg);
    font-family: var(--prose);
    font-style: italic;
    font-size: 15px;
  }
  .range input {
    width: 0;
    flex: 1;
    min-width: 0;
    font: inherit;
    color: var(--fg);
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 3px 6px;
  }
  .range input:focus {
    outline: none;
    border-color: var(--accent);
  }
  .fit {
    margin-top: 4px;
  }
  .zoom {
    display: grid;
    grid-template-columns: 52px 1fr 4.5em;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
  }
  .zoom .rname {
    width: auto;
    font-family: var(--mono);
    font-style: normal;
    font-size: 11.5px;
    color: var(--muted);
  }
  .zoom input {
    min-width: 0;
    accent-color: var(--accent);
  }
  .pane {
    position: relative;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    background: var(--bg);
    cursor: grab;
    touch-action: none;
  }
  .pane:active {
    cursor: grabbing;
  }
  .pane svg {
    position: absolute;
    inset: 0;
    display: block;
  }
  /* tracing: the marked points, the point under the pointer and its coordinates */
  .trace {
    pointer-events: none;
  }
  .mark {
    fill: var(--bg);
    stroke-width: 1.5;
  }
  .mark.on {
    stroke: var(--bg);
    stroke-width: 1.5;
  }
  .tag {
    fill: var(--panel);
    stroke: var(--border);
  }
  .tagtext {
    fill: var(--fg);
    font-family: var(--mono);
    font-size: 11.5px;
  }
  .caret {
    position: fixed;
    left: 0;
    top: 0;
    z-index: 1;
    background: var(--accent);
    pointer-events: none;
    animation: blink 1.1s steps(1) infinite;
  }
  @keyframes blink {
    50% {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .caret {
      animation: none;
    }
  }
  /* a narrow screen: the graph on top, the rows under it */
  @media (max-width: 720px) {
    .win {
      width: 100vw;
      height: 100dvh;
      border-radius: 0;
      border: none;
    }
    .body {
      grid-template-columns: 1fr;
      grid-template-rows: 45% 1fr;
    }
    .pane {
      order: -1;
      border-bottom: 1px solid var(--border);
    }
    .side {
      border-right: none;
    }
  }
</style>
