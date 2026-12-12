<script module lang="ts">
  import type { Id as ShapeId } from '$lib/model';
  import { inkPoints, penOutline, smoothPath, strokePx, type AxesLook, type InkShape } from '$lib/sketch/shapes';
  /**
   * 3D graphs drawn finely (by key), for every diagram: a graph is drawn coarsely at once as it
   * changes (a slider moved, typed in, panned), and finely once it's been still a moment (`due`,
   * by shape). (Kept here, not in each diagram: a diagram drawn again, as when the note is laid
   * out for paper, finds its graphs' pictures still made.)
   */
  const fineDrawn = new Map<string, unknown>();
  const due = new Map<ShapeId, { key: string; release: () => void; timer?: ReturnType<typeof setTimeout> }>();
  /** (one more fine drawing is ready: the graphs are drawn again) */
  const fineReady = $state({ n: 0 });

  /** A stroke's outline (a pen's, its width following the pressure) or the line along it. */
  const outline = (s: InkShape) => (s.pen && !s.dash && !s.hl ? penOutline(s.pts, strokePx(s.width) * 1.6) : smoothPath(inkPoints(s)));
  /** The same, worked out once for a stroke that's never changed in place (see InkList). */
  const outlines = new WeakMap<InkShape, string>();
  function outlineOf(s: InkShape): string {
    let d = outlines.get(s);
    if (d === undefined) outlines.set(s, (d = outline(s)));
    return d;
  }
</script>

<script lang="ts">
  // Shapes, drawn into an svg (a diagram's canvas, or the layer on top of the note): strokes,
  // lines with their heads, boxes, ellipses, diamonds and their labels; the selection and its
  // handles; the shape being drawn and the selection rectangle; graphs of functions.
  import type { Id } from '$lib/model';
  import { compile, curveColor, defsKey, parsePlot, solidReady, type PlotSpec, type Table, type View, sliderName, sliderValue, plot3dGeometry, plotGeometry, plotLook, VIEW, type Plot3dGeom, type PlotGeom, type Slider } from '$lib/sketch/plot';
  import type { Defs } from '$lib/math/read';
  import { onMount } from 'svelte';
  import { cssRgb, GL_N, OPACITY, QUICK_N, gl3d, hold, makeFine, onLook, paint3d, ratio, render3d, type Look3d } from '$lib/sketch/render3d';
  import { scaleRgb } from '$lib/sketch/colorscale';
  import { plotLineTex, renderLabel } from '$lib/labels';
  import { svgPoint } from '$lib/geom';
  import {
    arcPath, bendPlaces, braceLabelBox, bracePath, cornerRadius, diamondPath, formPoints, HL_PX, isBox, polygonPath, lineLabelBox, lineCurve, lookupIn, markPath, marksOf, movedFrom, pathLength, pathPlace,
    pointLabelBox, pointPath, rulerTicks, spiralPath, trimPath,
    type Box, type Pt, type Shape,
  } from '$lib/sketch/shapes';

  let {
    shapes,
    sel = [],
    draft = null,
    marquee = null,
    lasso = null,
    snapAt = null,
    handles = [],
    selBox = null,
    editing = null,
    live = null,
    turning = null,
    scale = 1,
    big = false,
    defs = null,
    onslide,
    ontype,
    bare = false,
  }: {
    shapes: Shape[];
    sel?: Id[];
    draft?: Shape | null;
    marquee?: Box | null;
    lasso?: Pt[] | null;
    /** Where what's being drawn or moved has snapped to. */
    snapAt?: Pt | null;
    handles?: { h: string; p: Pt }[];
    selBox?: Box | null;
    editing?: Id | null;
    /** What's typed so far in the label being typed (a graph is drawn from it as it's typed). */
    live?: string | null;
    /** A 3D graph being turned, and how so far (drawn on a canvas meanwhile: its patches are too many to move as svg each frame). */
    turning?: { id: Id; view: [number, number] } | null;
    /** Screen pixels per unit (handles and outlines keep their size on screen). */
    scale?: number;
    /** Bigger handles, for a pen or a finger. */
    big?: boolean;
    /** What the note defines (a = 2, f(x) = …), for its graphs. */
    defs?: Defs | null;
    /** A graph's slider moved (`first`: as a drag starts). */
    onslide?: (id: Id, name: string, value: number, first: boolean) => void;
    /** A slider's value typed (past an end of its range: the range widens to take it). */
    ontype?: (id: Id, name: string, value: number, range: [number, number]) => void;
    /** A graph alone, in its window: no sliders or legend (the window has them beside it). */
    bare?: boolean;
  } = $props();

  const find = $derived(lookupIn(draft ? [...shapes, draft] : shapes));
  const ink = (c: string | undefined) => (c ? `var(--ink-${c})` : 'var(--fg)');
  const selected = $derived(new Set(sel));

  /** About how wide a legend's formula is drawn (from its text: a LaTeX command is a letter or two). */
  function legendWidth(f: string): number {
    const plain = f.replace(/\$/g, '').replace(/\\[a-zA-Z]+/g, 'mm').replace(/[{}\\]/g, '').replace(/\s+/g, '');
    return plain.length * 7.5 + 8;
  }
  /** A graph laid out (kept while its label and box are the same: a curve is hundreds of points). */
  /**
   * (a 3D graph drawn by the graphics card, see render3d: `picture`, once it's drawn finely, and
   * `gl`, what to paint it from as it changes or turns)
   */
  type Laid = ({ three?: false } & PlotGeom | { three: true; picture?: string | null; gl?: { spec: PlotSpec; view: View; box: Box; n: number; look: Look3d } } & Plot3dGeom) & { legend: { line: string; i: number }[]; sliders: Slider[] };
  /** (the theme changed: its colours are read again, and 3D graphs, drawn in them, drawn again) */
  let themed = $state(0);
  onMount(() => onLook(() => themed++));
  const plots = new Map<string, Laid>();
  /** The graphs here (what's drawn on one is cut off at its edge). */
  const graphs = $derived(new Set(shapes.filter((s) => s.k === 'plot').map((s) => s.id)));
  const fine = fineDrawn as Map<string, Laid>;
  function plotOf(s: Shape & { x: number; y: number; w: number; h: number; label?: string; view?: [number, number]; params?: Record<string, number>; colors?: (string | null)[]; opacity?: number; hidden?: boolean[]; tables?: Table[]; contours?: boolean; meets?: boolean; axes?: AxesLook; floor?: true; colorScale?: true; flow?: true; starts?: [number, number][] }, turned = false): Laid {
    const read = () => parsePlot(s.label ?? '', { defs, values: s.params, hidden: s.hidden, tables: s.tables, meets: s.meets, floor: s.floor });
    const box = { x: s.x, y: s.y, w: s.w, h: s.h }, view = s.view ?? VIEW;
    const key = `${s.label ?? ''}|${s.x},${s.y},${s.w},${s.h}|${s.view ?? ''}|${s.params ? JSON.stringify(s.params) : ''}|${s.color ?? ''}|${s.colors ?? ''}|${s.opacity ?? ''}|${s.hidden ?? ''}|${s.tables ? JSON.stringify(s.tables) : ''}|${s.contours ?? ''}|${s.meets ?? ''}|${s.axes ? JSON.stringify(s.axes) : ''}|${s.flow ?? ''}|${s.starts ? JSON.stringify(s.starts) : ''}|${s.floor ?? ''}|${s.colorScale ?? ''}|${themed}|${defsKey(s.label ?? '', defs)}`;
    /** How a 3D graph is drawn: its functions' colours as the theme has them, and how see-through it is. */
    const look: Look3d = { rgb: (i) => cssRgb(curveColor(i, s.color, s.colors)), opacity: s.opacity ?? OPACITY, contours: s.contours ? 12 : 0, scale: !!s.colorScale };
    /**
     * A 3D graph, by the graphics card if it can be: painted straight onto a canvas as it changes
     * or turns (finely if its fine surfaces are made, else coarsely: no picture to make and show,
     * so nothing blinks); once it's been still a moment, its fine surfaces are made in the worker
     * and it's drawn as pictures (see render3d), shown once they're ready to.
     */
    const three = (spec: PlotSpec, turned: boolean): Laid => {
      const legend = spec.fns.flatMap((f, i) => (f.hidden ? [] : [{ line: f.line, i }])), sliders = spec.sliders ?? [];
      const drawn = (n: number, picture: string | null): Laid =>
        ({ three: true, ...plot3dGeometry(spec, box, view, n, false, true), picture, gl: { spec, view, box, n, look }, legend, sliders });
      if (!gl3d()) return { three: true, ...plot3dGeometry(spec, s, view, 32, turned), legend, sliders };
      if (!turned) {
        // (already to be drawn finely, or being drawn, as it is now: nothing more to do)
        const was = due.get(s.id);
        if (was?.key !== key) {
          clearTimeout(was?.timer);
          // (one to be drawn finely: a PDF being made waits for it, see settled3d; the one it
          // replaces let go of only after, so there's no moment with none)
          const release = hold();
          was?.release();
          const job: { key: string; release: () => void; timer?: ReturnType<typeof setTimeout> } = { key, release };
          due.set(s.id, job);
          job.timer = setTimeout(async () => {
            try {
              // (drawn in the worker where it can be; else here)
              const rgb = spec.fns.map((_, i) => look.rgb(i));
              const picture = (await makeFine(spec, s.label ?? '', s.params, defs, s.hidden, s.tables, { box, view, pr: ratio(box), rgb, fg: look.rgb(-1), opacity: look.opacity, contours: look.contours ?? 0, scale: look.scale }, s.meets, s.floor)) ?? render3d(spec, box, view, look, GL_N);
              if (!picture) return;
              // (decoded first, so the picture shows at once in the canvas's place)
              const im = new Image();
              im.src = picture;
              await im.decode().catch(() => {});
              fine.set(key, drawn(GL_N, picture));
              // (the oldest let go, not all: one just made for another graph stays)
              for (const k of fine.keys()) if (fine.size > 24) fine.delete(k);
              fineReady.n++;
            } finally {
              if (due.get(s.id) === job) due.delete(s.id);
              release();
            }
          }, 120);
        }
      }
      return drawn(solidReady(spec, GL_N) ? GL_N : QUICK_N, null);
    };
    if (turned) {
      // (a new way each frame: not kept, and its patches as points for the canvas)
      const spec = read();
      const legend = spec.fns.flatMap((f, i) => (f.hidden ? [] : [{ line: f.line, i }])), sliders = spec.sliders ?? [];
      return spec.three ? three(spec, true) : { ...plotGeometry(spec, s, undefined, plotLook(s)), legend, sliders };
    }
    // (kept, the plain ones and the fine pictures, every diagram's, by their key: it has the
    // definitions they use, so they're drawn again only when those change)
    void fineReady.n;
    const done = fine.get(key);
    if (done) return done;
    let g = plots.get(key);
    if (!g) {
      if (plots.size > 64) plots.clear();
      const spec = read();
      const legend = spec.fns.flatMap((f, i) => (f.hidden ? [] : [{ line: f.line, i }])), sliders = spec.sliders ?? [];
      g = spec.three ? three(spec, false) : { ...plotGeometry(spec, s, undefined, plotLook(s)), legend, sliders };
      // (one painted as it changes isn't kept: drawn again, it's drawn finely in a moment)
      if (!g.three || !g.gl) plots.set(key, g);
    }
    return g;
  }
  /** Keys and pointers on a slider are the slider's (not the editor's, nor the drawing's). */
  const own = (e: Event) => e.stopPropagation();
  /** A slider's value at a step: its range in 200 steps. */
  const stepped = (sl: Slider, v: number) => {
    const st = (sl.hi - sl.lo) / 200;
    return Math.max(sl.lo, Math.min(sl.hi, +(Math.round((v - sl.lo) / st) * st + sl.lo).toFixed(6)));
  };
  /** A press on a slider: its value where the pointer is, and as it's dragged (one undo step for the drag). */
  function slideDown(e: PointerEvent, id: Id, sl: Slider, x0: number, x1: number) {
    e.stopPropagation();
    e.preventDefault();
    const el = e.currentTarget as SVGGElement;
    el.setPointerCapture?.(e.pointerId);
    el.focus();
    const at = (ev: PointerEvent, first: boolean) => {
      const x = svgPoint(el, ev)?.x;
      if (x === undefined) return;
      onslide?.(id, sl.name, stepped(sl, sl.lo + ((x - x0) / (x1 - x0)) * (sl.hi - sl.lo)), first);
    };
    at(e, true);
    const move = (ev: PointerEvent) => at(ev, false);
    const up = () => (el.removeEventListener('pointermove', move), el.removeEventListener('pointerup', up), el.removeEventListener('pointercancel', up));
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }
  /** The slider whose value is being typed, over its value (by its graph and letter). */
  let typing = $state<{ id: Id; name: string } | null>(null);
  /** A press on a slider's value: type one there (not a drag of the slider). */
  function typeDown(e: PointerEvent, id: Id, name: string) {
    if (!ontype) return;
    e.stopPropagation();
    e.preventDefault();
    typing = { id, name };
  }
  /** Focus the field as it opens, what it says selected (to type over). */
  const focusSel = (el: HTMLInputElement) => void (el.focus(), el.select());
  /** A number as typed beside a slider (2, -1.5, 2pi, π/2), or null if it isn't one. */
  function typedValue(text: string): number | null {
    const t = text.trim().replace(/−/g, '-').replace(/π/g, 'pi');
    if (!t) return null;
    try {
      const v = compile(t)(0);
      return Number.isFinite(v) ? v : null;
    } catch {
      return null;
    }
  }
  /** Done typing a slider's value: kept if it's a number (`keep`: not Esc). */
  function typeDone(el: HTMLInputElement, id: Id, sl: Slider, keep: boolean) {
    if (!typing) return;
    typing = null;
    const v = keep ? typedValue(el.value) : null;
    if (v !== null && v !== sl.value) ontype?.(id, sl.name, v, [Math.min(sl.lo, v), Math.max(sl.hi, v)]);
  }
  /** Keys in a slider's value: Enter keeps it, Esc doesn't (neither is the page's). */
  function typeKey(e: KeyboardEvent, id: Id, sl: Slider) {
    e.stopPropagation();
    if (e.key === 'Enter') (e.preventDefault(), typeDone(e.currentTarget as HTMLInputElement, id, sl, true));
    else if (e.key === 'Escape') (e.preventDefault(), typeDone(e.currentTarget as HTMLInputElement, id, sl, false));
  }
  /** Keys on a slider: ← → a step, page up / down ten, home / end its ends, enter to type its value. */
  function slideKey(e: KeyboardEvent, id: Id, sl: Slider) {
    // (ctrl+end and the like are the note's)
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // (enter: type its value)
    if (e.key === 'Enter' && ontype) {
      e.stopPropagation();
      e.preventDefault();
      typing = { id, name: sl.name };
      return;
    }
    const st = (sl.hi - sl.lo) / 100;
    const to: Record<string, number> = { ArrowLeft: sl.value - st, ArrowDown: sl.value - st, ArrowRight: sl.value + st, ArrowUp: sl.value + st, PageDown: sl.value - st * 10, PageUp: sl.value + st * 10, Home: sl.lo, End: sl.hi };
    if (!(e.key in to)) return;
    e.stopPropagation();
    e.preventDefault();
    onslide?.(id, sl.name, stepped(sl, to[e.key]), true);
  }
  /** A surface's patch: its colour, darker where it faces away from the light. */
  /** A height as a colour scale's key shows it: three figures at most. */
  const tickNumber = (v: number, span: number) => String(+v.toFixed(Math.max(0, 2 - Math.floor(Math.log10(span || 1))))).replace('-', '−');
  const patchFill = (i: number, c: string | undefined, lit: number, colors?: (string | null)[], h?: number) =>
    h === undefined ? `color-mix(in srgb, ${curveColor(i, c, colors)} ${Math.round(25 + lit * 75)}%, #000)` : `color-mix(in srgb, rgb(${scaleRgb(h).join(',')}) ${Math.round(55 + lit * 45)}%, #000)`;

  /** A 3D graph's patches drawn on a canvas, while it's being turned (as the svg draws them, back to front). */
  function paint(canvas: HTMLCanvasElement, p: { g: Laid & { three: true }; color?: string; colors?: (string | null)[]; scale?: boolean }) {
    const draw = ({ g, color, colors, scale }: { g: Laid & { three: true }; color?: string; colors?: (string | null)[]; scale?: boolean }) => {
      // (by the graphics card: each function in its colour, as the theme has it)
      if (g.gl && paint3d(canvas, g.gl.spec, g.gl.box, g.gl.view, g.gl.look, g.gl.n)) return;
      const r = canvas.getBoundingClientRect();
      const k = ((r.width || g.area.w) / g.area.w) * (window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(g.area.w * k)), h = Math.max(1, Math.round(g.area.h * k));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      const c = canvas.getContext('2d');
      if (!c) return;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, w, h);
      c.setTransform(k, 0, 0, k, -g.area.x * k, -g.area.y * k);
      c.lineJoin = 'round';
      // each surface's colour as the theme has it (a canvas can't read the page's variables itself)
      const rgb = new Map<number, number[]>();
      const base = (i: number) => {
        if (!rgb.has(i)) {
          canvas.style.color = curveColor(i, color, colors);
          rgb.set(i, (getComputedStyle(canvas).color.match(/[\d.]+/g) ?? ['0', '0', '0']).map(Number));
        }
        return rgb.get(i)!;
      };
      for (const q of g.patches) {
        if (q.dot) {
          const [r0, g0, b0] = base(q.i), pts = q.pts!;
          c.beginPath();
          c.arc(pts[0], pts[1], 3.5, 0, 2 * Math.PI);
          c.fillStyle = `rgb(${r0},${g0},${b0})`;
          c.fill();
          continue;
        }
        if (q.line) {
          // (a curve's segment: in its own colour, as the svg draws it)
          const [r0, g0, b0] = base(q.i), pts = q.pts!;
          c.beginPath();
          c.moveTo(pts[0], pts[1]);
          c.lineTo(pts[2], pts[3]);
          c.strokeStyle = `rgb(${r0},${g0},${b0})`;
          c.lineWidth = q.thin ? 0.9 : 2;
          c.lineCap = 'round';
          c.stroke();
          continue;
        }
        const [r0, g0, b0] = scale ? scaleRgb(q.h) : base(q.i), t = scale ? (55 + q.lit * 45) / 100 : (25 + q.lit * 75) / 100;
        const fill = `rgb(${Math.round(r0 * t)},${Math.round(g0 * t)},${Math.round(b0 * t)})`;
        const pts = q.pts!;
        c.beginPath();
        c.moveTo(pts[0], pts[1]);
        for (let j = 2; j < pts.length; j += 2) c.lineTo(pts[j], pts[j + 1]);
        c.closePath();
        c.fillStyle = fill;
        c.fill();
        c.strokeStyle = q.mesh ? 'rgba(0,0,0,0.22)' : fill;
        c.lineWidth = q.mesh ? 0.5 : 0.6;
        c.stroke();
      }
    };
    draw(p);
    return { update: draw };
  }

</script>

{#snippet one(s: Shape, isDraft: boolean)}
  {@const w = strokePx(s.width)}
  {@const c = ink(s.color)}
  <g class="shape k-{s.k}" class:sel={selected.has(s.id)} class:draft={isDraft} class:plain={!s.color} data-sid={s.id} style="--c: {c}; --dot: {(w * 2.4).toFixed(1)}px">
    {#if s.k === 'ink'}
      <!-- (on the note: drawn where it's kept, once, and moved to where its line is) -->
      {@const was = movedFrom(s)}
      {@const d = was ? outlineOf(was.s) : outline(s)}
      {@const at = was ? `translate(${was.dx} ${was.dy})` : undefined}
      {#if s.hl}
        <path class="stroke hl" {d} transform={at} stroke-width={HL_PX} />
      {:else if s.pen}
        {#if s.dash}
          <!-- (dashed: an even line, as a pen's outline can't be dashed) -->
          <path class="stroke" class:dash={s.dash === true} class:dot={s.dash === 'dot'} {d} transform={at} stroke-width={w * 1.2} />
        {:else}
          <path class="fillink" {d} transform={at} />
        {/if}
      {:else}
        <path class="stroke" class:dash={s.dash === true} class:dot={s.dash === 'dot'} {d} transform={at} stroke-width={w} />
      {/if}
    {:else if s.k === 'line'}
      <!-- (its marks along its first and last segments, the one in the middle the way the line goes there) -->
      <!-- (a smooth one along its curve; its ends cut short where a mark takes their place) -->
      {@const path = lineCurve(s, find)}
      {@const n = path.length}
      {@const a = path[0]}
      {@const b = path[n - 1]}
      {@const mk = marksOf(s)}
      {@const ea = mk.a ? markPath(mk.a, path[1], a, w) : null}
      {@const eb = mk.b ? markPath(mk.b, path[n - 2], b, w) : null}
      {@const half = pathPlace(path, 0.5)}
      {@const em = mk.mid ? markPath(mk.mid, path[half.i], half.p, w, true) : null}
      <!-- (a wave, a zigzag or a spring along it, straight at its ends where the marks are) -->
      {@const formed = s.form && s.form !== 'ruler' ? formPoints(path, s.form, w) : path}
      {@const drawn = trimPath(formed, ea?.back ?? 0, eb?.back ?? 0)}
      {#if drawn.length > 2}
        <polyline class="stroke" class:dash={s.dash === true} class:dot={s.dash === 'dot'} points={drawn.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')} stroke-width={w} />
      {:else}
        <line class="stroke" class:dash={s.dash === true} class:dot={s.dash === 'dot'} x1={drawn[0].x} y1={drawn[0].y} x2={drawn[1].x} y2={drawn[1].y} stroke-width={w} />
      {/if}
      {#if s.form === 'ruler'}
        <!-- (a ruler: its ticks, and a number at every fifth) -->
        {#each rulerTicks(path) as t, i (i)}
          <line class="stroke" x1={t.a.x} y1={t.a.y} x2={t.b.x} y2={t.b.y} stroke-width={Math.min(w, 1.25)} />
          {#if t.at}<text class="tick" x={t.at.x} y={t.at.y + 3.5} text-anchor="middle">{t.n}</text>{/if}
        {/each}
      {/if}
      {#each [ea, eb, em] as m, i (i)}{#if m}<path class="head" class:filled={m.filled} d={m.d} stroke-width={w} />{/if}{/each}
      {#if mk.bends}
        {#each bendPlaces(s, find) as bp, i (i)}{@const m = markPath(mk.bends, bp.from, bp.at, w)}<path class="head" class:filled={m.filled} d={m.d} stroke-width={w} />{/each}
      {/if}
      {#if s.label && editing !== s.id}
        {@const lb = lineLabelBox(s, find, 240, 40)}
        <!-- (on the line, over it: the line stops either side of the words; a short line: above it) -->
        {@const short = pathLength(path) < 32 + s.label.length * 7}
        <foreignObject x={lb.x} y={short ? lb.y - 22 : lb.y} width={lb.w} height={lb.h}>
          <div class="label on-line" class:above={short}><span>{@html renderLabel(s.label)}</span></div>
        </foreignObject>
      {/if}
    {:else if s.k === 'plot'}
      {@const label = editing === s.id && live !== null ? live : s.label}
      {@const turnView = turning?.id === s.id ? turning.view : null}
      {@const g = plotOf({ ...s, label, view: turnView ?? s.view }, !!turnView)}
      {@const fns = g.legend}
      <g class="plot" class:three={g.three}>
        <rect class="pframe" x={s.x} y={s.y} width={Math.max(1, s.w)} height={Math.max(1, s.h)} rx="3" />
        {#if g.three}
          <!-- a 3D graph: the box's back faces, then the surfaces back to front, the ticks round it -->
          {#each g.grid as l, i (i)}<line class="pgrid" x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} />{/each}
          {#each g.back as l, i (i)}<line class="pbox" x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} />{/each}
          <clipPath id="plot-{s.id}"><rect x={g.area.x} y={g.area.y} width={g.area.w} height={g.area.h} /></clipPath>
          {#if turnView || (g.gl && !g.picture)}
            <foreignObject class="pturn" x={g.area.x} y={g.area.y} width={g.area.w} height={g.area.h}><canvas use:paint={{ g, color: s.color, colors: s.colors, scale: !!s.colorScale }}></canvas></foreignObject>
          {:else if g.picture}
            <!-- (drawn by the graphics card, in the theme's colours: drawn again if the theme changes) -->
            <image class="p3d" href={g.picture} x={g.area.x} y={g.area.y} width={g.area.w} height={g.area.h} preserveAspectRatio="none" />
          {:else}
          {@const opacity = Number(s.opacity ?? OPACITY)}
          <g clip-path="url(#plot-{s.id})">
            <!-- (a traced surface's patches are small triangles: their edges in their own colour, so no seams show) -->
            <!-- (thousands of them: written out at once, much faster than each as its own element) -->
            {@html g.patches.map((q) => { if (q.dot) { const [x, y] = q.d.slice(1).split(',').map(Number); return `<circle class="pdot" cx="${x}" cy="${y}" r="3.5" fill="${curveColor(q.i, s.color, s.colors)}"/>`; } if (q.line) return `<path class="pline${q.thin ? ' thin' : ''}" d="${q.d}" stroke="${curveColor(q.i, s.color, s.colors)}"/>`; const fill = patchFill(q.i, s.color, q.lit, s.colors, s.colorScale ? q.h : undefined); return `<path class="psurf${q.mesh ? ' mesh' : ''}" d="${q.d}" fill="${fill}" fill-opacity="${opacity}"${q.mesh ? '' : ` stroke="${fill}" stroke-opacity="${opacity}"`}/>`; }).join('')}
          </g>
          {/if}
          {#each g.ticks as t, i (i)}<text class="ptick" x={t.x} y={t.y} text-anchor={t.anchor}>{t.label}</text>{/each}
          {#each g.names as t, i (i)}<text class="pname" x={t.x} y={t.y} text-anchor="middle">{t.label}</text>{/each}
          {#if s.colorScale}
            <!-- (its colours by height: a bar at the box's right, from the floor's height up to its top's) -->
            {@const [z0, z1] = g.frame.ranges[2]}
            {@const bx = g.area.x + g.area.w - 12}
            {@const by = g.area.y + g.area.h * 0.2}
            {@const bh = g.area.h * 0.5}
            <linearGradient id="pscale-{s.id}" x1="0" y1="1" x2="0" y2="0">{#each [0, 0.25, 0.5, 0.75, 1] as t (t)}<stop offset={t} stop-color="rgb({scaleRgb(t).join(',')})" />{/each}</linearGradient>
            <rect class="pscale" x={bx} y={by} width="7" height={bh} fill="url(#pscale-{s.id})" />
            <text class="ptick" x={bx - 3} y={by + 4} text-anchor="end">{tickNumber(z1, z1 - z0)}</text>
            <text class="ptick" x={bx - 3} y={by + bh + 3} text-anchor="end">{tickNumber(z0, z1 - z0)}</text>
          {/if}
        {:else}
        {#each g.grid as l, i (i)}<line class="pgrid" x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} />{/each}
        {#each g.axes as l, i (i)}<line class="paxis" x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} />{/each}
        {#each g.tickMarks as l, i (i)}<line class="paxis" x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} />{/each}
        {#if g.heads}<path class="paxis phead" d={g.heads} />{/if}
        <clipPath id="plot-{s.id}"><rect x={g.area.x} y={g.area.y} width={g.area.w} height={g.area.h} /></clipPath>
        <g clip-path="url(#plot-{s.id})">
          <!-- (an inequality's region shaded under the curves; its edge dashed when it's not in it: < or >) -->
          {#each g.fills as f (f.i)}<path class="pfill" d={f.d} fill={curveColor(f.i, s.color, s.colors)} />{/each}
          <!-- (each curve's own line, if it has one: thicker or thinner, dashed or dotted) -->
          {#each g.curves as c (c.i)}{@const look = s.looks?.[c.i]}{@const dash = look?.dash ?? s.dash}<path class="pcurve" class:dash={dash === true || (!dash && c.dash)} class:dot={dash === 'dot'} d={c.d} stroke={curveColor(c.i, s.color, s.colors)} stroke-width={look?.width ? strokePx(look.width) : w} />{/each}
          {#each g.dots as d, k (k)}<circle class="pdot" cx={d.x} cy={d.y} r="3.5" fill={curveColor(d.i, s.color, s.colors)} />{/each}
          <!-- (selected: where its curves cross the axes and each other, and turn, each with its coordinates) -->
          {#if selected.has(s.id)}
            {#each g.marks as m, k (k)}
              <circle class="pmark" cx={m.x} cy={m.y} r="3" stroke={curveColor(m.i, s.color, s.colors)} />
              <text class="pmarklabel" x={m.x + 5} y={m.y - 5}>{m.label}</text>
            {/each}
          {/if}
        </g>
        {#each g.xticks as t, i (i)}<text class="ptick" class:small={s.axes?.numbers === 'small'} class:large={s.axes?.numbers === 'large'} x={t.x} y={t.y} text-anchor="middle">{t.label}</text>{/each}
        {#each g.yticks as t, i (i)}<text class="ptick" class:small={s.axes?.numbers === 'small'} class:large={s.axes?.numbers === 'large'} x={t.x} y={t.y} text-anchor="end">{t.label}</text>{/each}
        {/if}
        <!-- its sliders, under it: one for each letter it doesn't know -->
        <!-- (drawn in the svg, not a page's own slider: so it's copied into a PDF as it is) -->
        {#each bare ? [] : g.sliders as sl, k (sl.name)}
          {@const y = g.sliderRows.y + k * g.sliderRows.h + g.sliderRows.h / 2}
          {@const x0 = s.x + 40}
          {@const x1 = Math.max(x0 + 10, s.x + s.w - 56)}
          <g
            class="pslider"
            role="slider"
            tabindex="0"
            aria-label={sliderName(sl.name)}
            aria-valuemin={sl.lo}
            aria-valuemax={sl.hi}
            aria-valuenow={sl.value}
            onpointerdown={(e) => slideDown(e, s.id, sl, x0, x1)}
            onmousedown={own}
            onkeydown={(e) => slideKey(e, s.id, sl)}
          >
            <text class="pslname" x={s.x + 10} y={y + 4}>{sliderName(sl.name)}</text>
            <rect x={x0 - 8} y={y - 9} width={x1 - x0 + 16} height="18" fill="transparent" />
            <line class="psltrack" x1={x0} y1={y} x2={x1} y2={y} />
            <circle class="pslknob" cx={x0 + ((sl.value - sl.lo) / (sl.hi - sl.lo)) * (x1 - x0)} cy={y} r="5.5" />
            {#if typing?.id === s.id && typing.name === sl.name}
              <foreignObject x={s.x + s.w - 58} y={y - 10} width="52" height="20">
                <input class="pslin" aria-label="{sliderName(sl.name)} value" value={sliderValue(sl.value)} use:focusSel onkeydown={(e) => typeKey(e, s.id, sl)} onblur={(e) => typeDone(e.currentTarget, s.id, sl, true)} onpointerdown={own} />
              </foreignObject>
            {:else}
              <!-- (a press on it types a value; from the keys, enter on the slider) -->
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <text class="pslval" class:typeable={!!ontype} x={s.x + s.w - 10} y={y + 4} text-anchor="end" onpointerdown={(e) => typeDown(e, s.id, sl.name)}>{sliderValue(sl.value)}</text>
            {/if}
          </g>
        {/each}
        {#if fns.length > 1 && !bare}
          <!-- (behind the legend: the page, so curves under it don't cross the words) -->
          <!-- (each as its formula: one typed as plain text, as the formula it says) -->
          {@const lw = Math.max(...fns.map((f) => legendWidth(f.line))) + 26}
          {@const lh = 18}
          <rect class="pback" x={s.x + s.w - lw - 4} y={s.y + 5} width={lw} height={fns.length * lh + 4} rx="3" />
          {#each fns as f, i (f.i)}
            <line class="pcurve" x1={s.x + s.w - 14} y1={s.y + 16 + i * lh} x2={s.x + s.w - 4} y2={s.y + 16 + i * lh} stroke={curveColor(f.i, s.color, s.colors)} stroke-width="2" />
            <foreignObject x={s.x + s.w - lw - 4} y={s.y + 7 + i * lh} width={lw - 16} height={lh}>
              <div class="plegend">{@html renderLabel(f.line.includes('$') ? f.line : `$${plotLineTex(f.line)}$`)}</div>
            </foreignObject>
          {/each}
        {/if}
        {#each bare ? [] : g.errors as err, i (i)}<text class="perr" x={s.x + 8} y={s.y + s.h - 10 - i * 13}>{err}</text>{/each}
        {#if !label?.trim() && editing !== s.id && !bare}<text class="phint" x={s.x + s.w / 2} y={s.y + s.h / 2} text-anchor="middle">empty graph: press enter to add a formula</text>{/if}
      </g>
    {:else}
      <!-- (turned round its middle) -->
      <g transform={s.rot ? `rotate(${s.rot} ${s.x + s.w / 2} ${s.y + s.h / 2})` : undefined}>
      {#if s.k === 'rect'}
        <rect class="stroke" class:dash={s.dash === true} class:dot={s.dash === 'dot'} class:filled={s.fill} x={s.x} y={s.y} width={s.w} height={s.h} rx={cornerRadius(s)} stroke-width={w} />
      {:else if s.k === 'ellipse'}
        <ellipse class="stroke" class:dash={s.dash === true} class:dot={s.dash === 'dot'} class:filled={s.fill} cx={s.x + s.w / 2} cy={s.y + s.h / 2} rx={s.w / 2} ry={s.h / 2} stroke-width={w} />
      {:else if s.k === 'diamond'}
        <path class="stroke" class:dash={s.dash === true} class:dot={s.dash === 'dot'} class:filled={s.fill} d={diamondPath(s)} stroke-width={w} />
      {:else if s.k === 'polygon'}
        <path class="stroke" class:dash={s.dash === true} class:dot={s.dash === 'dot'} class:filled={s.fill} d={polygonPath(s)} stroke-width={w} />
      {:else if s.k === 'arc'}
        <path class="stroke" class:dash={s.dash === true} class:dot={s.dash === 'dot'} class:filled={s.fill && s.pie} d={arcPath(s)} stroke-width={w} />
      {:else if s.k === 'brace'}
        <path class="stroke" class:dash={s.dash === true} class:dot={s.dash === 'dot'} d={bracePath(s)} stroke-width={w} />
      {:else if s.k === 'spiral'}
        <path class="stroke" class:dash={s.dash === true} class:dot={s.dash === 'dot'} d={spiralPath(s)} stroke-width={w} />
      {:else if s.k === 'point'}
        {@const pp = pointPath(s)}
        <path class="head" class:filled={pp.filled} d={pp.d} stroke-width={Math.min(w, 2)} />
      {/if}
      {#if s.label && editing !== s.id}
        <!-- (a brace's beyond its point, not in it; a point's at its right) -->
        {@const lb = s.k === 'brace' ? braceLabelBox(s) : s.k === 'point' ? pointLabelBox(s) : s}
        <foreignObject x={lb.x} y={lb.y} width={Math.max(1, lb.w)} height={Math.max(1, lb.h)}>
          <div class="label" class:free={s.k === 'text'} class:beside={(s.k === 'brace' || s.k === 'point') && lb.x > s.x}>{@html renderLabel(s.label)}</div>
        </foreignObject>
      {/if}
      </g>
    {/if}
  </g>
{/snippet}

<!-- (what's drawn on a graph is cut off at its edge) -->
{#each shapes as s (s.id)}{#if s.on && graphs.has(s.on)}<g clip-path="url(#plot-{s.on})">{@render one(s, false)}</g>{:else}{@render one(s, false)}{/if}{/each}
{#if draft}{@render one(draft, true)}{/if}

<!-- (a text being typed: its field is its outline, the box it had before being typed in only gets in the way) -->
{#if selBox && !draft && !(editing && shapes.find((s) => s.id === editing)?.k === 'text')}
  <rect class="selbox" x={selBox.x - 4 / scale} y={selBox.y - 4 / scale} width={selBox.w + 8 / scale} height={selBox.h + 8 / scale} stroke-width={1 / scale} />
  <!-- (the middle of a stretch of a line, to drag out a bend: smaller, and faint) -->
  {#each handles as h (h.h)}
    {#if h.h === 'rot'}<line class="stalk" x1={h.p.x} y1={selBox.y - 4 / scale} x2={h.p.x} y2={h.p.y} stroke-width={1 / scale} />{/if}
    <circle class="handle" class:add={h.h[0] === 'm' || h.h[0] === 'j'} cx={h.p.x} cy={h.p.y} r={(big ? 8 : 4.5) / scale / (h.h[0] === 'm' || h.h[0] === 'j' ? 1.5 : 1)} stroke-width={1.2 / scale} />
  {/each}
{/if}
{#if lasso && lasso.length > 1}
  <path class="marquee lasso" d={'M' + lasso.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('L') + 'Z'} stroke-width={1 / scale} />
{/if}
{#if snapAt}
  <circle class="snapat" cx={snapAt.x} cy={snapAt.y} r={(big ? 10 : 6) / scale} stroke-width={1.5 / scale} />
{/if}
{#if marquee}
  <rect class="marquee" x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} stroke-width={1 / scale} />
{/if}

<style>
  .shape {
    pointer-events: none;
  }
  .stroke {
    fill: none;
    stroke: var(--c);
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .stroke.filled {
    fill: color-mix(in srgb, var(--c) 14%, transparent);
  }
  /* (dots: a dash of no length, round) */
  .stroke.dot {
    stroke-dasharray: 0 var(--dot, 5px);
    stroke-linecap: round;
  }
  .stroke.dash {
    stroke-dasharray: 6 5;
  }
  /* a graph: a faint frame and grid, the axes, the curves over them */
  .pframe {
    fill: none;
    stroke: var(--border);
    stroke-width: 1;
  }
  .sel .pframe,
  .draft .pframe {
    stroke: color-mix(in srgb, var(--accent) 50%, transparent);
  }
  .pback {
    fill: color-mix(in srgb, var(--bg) 82%, transparent);
  }
  .pgrid {
    stroke: color-mix(in srgb, var(--fg) 7%, transparent);
    stroke-width: 1;
  }
  .pbox {
    stroke: color-mix(in srgb, var(--fg) 30%, transparent);
    stroke-width: 1;
  }
  .three .pgrid {
    stroke: color-mix(in srgb, var(--fg) 12%, transparent);
  }
  /* (each patch's edge a little darker: the mesh shows) */
  /* (written as html: not scoped to this component) */
  :global(.psurf) {
    stroke-width: 0.6;
    stroke-linejoin: round;
  }
  :global(.psurf.mesh) {
    stroke: color-mix(in srgb, #000 22%, transparent);
    stroke-width: 0.5;
    stroke-linejoin: round;
  }
  /* a curve in 3D: its segments, among the surfaces' patches */
  :global(.pline) {
    fill: none;
    stroke-width: 2;
    stroke-linecap: round;
  }
  :global(.pline.thin) {
    stroke-width: 0.9;
  }
  .pturn,
  .pturn canvas {
    pointer-events: none;
  }
  .pturn canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
  .pname {
    font-family: var(--mono);
    font-size: 11px;
    font-style: italic;
    fill: var(--fg);
  }
  .paxis {
    stroke: color-mix(in srgb, var(--fg) 45%, transparent);
    stroke-width: 1.2;
  }
  .pscale {
    stroke: color-mix(in srgb, var(--fg) 30%, transparent);
    stroke-width: 0.6;
  }
  .phead {
    fill: none;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  /* (a graph's numbers smaller or larger: its axes' setting) */
  .ptick.small {
    font-size: 8px;
  }
  .ptick.large {
    font-size: 13px;
  }
  .pcurve {
    fill: none;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .pfill {
    fill-opacity: 0.18;
    stroke: none;
  }
  /* a point, and (on a selected graph) the points worth marking, with their coordinates */
  .pmark {
    fill: var(--bg);
    stroke-width: 1.5;
  }
  .pmarklabel {
    font-family: var(--mono);
    font-size: 10px;
    fill: var(--fg);
    paint-order: stroke;
    stroke: var(--bg);
    stroke-width: 3px;
  }
  /* a slider under a graph: its letter, the slider, its value */
  /* (the one part of a shape the pointer reaches itself: the rest is found by where it is) */
  .pslider {
    pointer-events: auto;
    cursor: pointer;
    outline: none;
  }
  .pslname,
  .pslval {
    font-family: var(--mono);
    font-size: 11px;
  }
  .pslname {
    fill: var(--fg);
  }
  .pslval {
    fill: var(--muted);
  }
  /* (a value that can be typed: a field once clicked) */
  .pslval.typeable {
    cursor: text;
  }
  .pslval.typeable:hover {
    fill: var(--fg);
    text-decoration: underline dotted;
  }
  .pslin {
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    padding: 0 4px;
    font-family: var(--mono);
    font-size: 11px;
    text-align: right;
    color: var(--fg);
    background: var(--bg);
    border: 1px solid var(--accent);
    border-radius: 3px;
    outline: none;
  }
  .psltrack {
    stroke: var(--border);
    stroke-width: 3;
    stroke-linecap: round;
  }
  .pslknob {
    fill: var(--accent);
  }
  /* (reached by the keys: a ring round its knob) */
  .pslider:focus-visible .pslknob {
    stroke: var(--fg);
    stroke-width: 1.5;
  }
  .pcurve.dash {
    stroke-dasharray: 6 5;
  }
  .pcurve.dot {
    stroke-dasharray: 0 5px;
  }
  .ptick,
  .plegend,
  .perr,
  .phint {
    font-family: var(--mono);
    font-size: 10px;
    fill: var(--muted);
  }
  .plegend {
    color: var(--fg);
    font-family: var(--prose);
    font-size: 11px;
    line-height: 18px;
    white-space: nowrap;
    text-align: right;
  }
  .perr {
    fill: var(--danger);
  }
  .phint {
    font-size: 12px;
  }
  .head {
    fill: none;
    stroke: var(--c);
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .head.filled {
    fill: var(--c);
  }
  /* a ruler's numbers */
  .tick {
    font-family: var(--mono);
    font-size: 8px;
    fill: var(--c);
    stroke: none;
  }
  /* a highlighter: wide and see-through, the text showing under it */
  .stroke.hl {
    stroke-opacity: 0.32;
    stroke-linecap: round;
  }
  /* (in no colour of its own: the highlighter's warm one, not the text's) */
  .plain .stroke.hl {
    stroke: var(--arrow);
  }
  .fillink {
    fill: var(--c);
    stroke: none;
  }
  .draft {
    opacity: 0.85;
  }
  .sel .stroke,
  .sel .fillink,
  .sel .head {
    filter: drop-shadow(0 0 2px var(--accent));
  }
  .label.beside {
    justify-content: flex-start;
    text-align: left;
  }
  .label {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    padding: 2px 6px;
    box-sizing: border-box;
    color: var(--c);
    font-family: var(--prose);
    font-size: 15px;
    line-height: 1.3;
    text-align: center;
    overflow: visible;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .label.on-line span {
    padding: 0 4px;
    background: var(--bg);
    border-radius: 3px;
  }
  .label.on-line.above {
    align-items: flex-end;
  }
  .label.on-line.above span {
    background: none;
    font-size: 13px;
  }
  .label.free {
    justify-content: flex-start;
    align-items: flex-start;
    text-align: left;
    padding: 0 2px;
    white-space: pre;
  }
  .selbox,
  .stalk {
    fill: none;
    stroke: var(--accent);
    stroke-dasharray: 4 3;
    pointer-events: none;
  }
  .handle {
    fill: var(--bg);
    stroke: var(--accent);
    pointer-events: none;
  }
  .handle.add {
    fill: var(--accent);
    opacity: 0.55;
  }
  .snapat {
    fill: none;
    stroke: var(--accent);
    pointer-events: none;
  }
  .marquee {
    fill: color-mix(in srgb, var(--accent) 8%, transparent);
    stroke: var(--accent);
    stroke-dasharray: 3 3;
    pointer-events: none;
  }
</style>
