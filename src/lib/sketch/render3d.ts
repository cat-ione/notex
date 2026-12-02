// 3D graphs drawn by the graphics card (WebGL2), as graphing calculators do: far more patches than
// the svg can hold, lit smoothly across them, and see-through: every triangle, sorted from the
// back to the front for the way the graph is turned, laid over what's behind it. (Seen solid, a
// depth buffer instead: each pixel nearest first.) One context for every graph (browsers allow
// only a few).
//
// A graph is drawn as one picture, in its functions' colours as the theme has them (the page
// draws it again when the theme changes, see onLook), so a PDF or a copy of the page takes it as
// it is. As a graph changes or turns, it's painted straight onto a canvas instead, each frame.

import { adoptSolid, plot3dGeometry, solidOf, solidReady, type PlotSpec, type Solid, type Table, type View } from './plot';
import type { Defs } from '../math/read';
import type { FineDone, FineJob } from './solid.worker';
import { buildMesh, type Mesh } from './mesh3d';
import { drawGraph, makeContext, type Ctx, type Look3d } from './gl3d';
export type { Look3d } from './gl3d';
import { definedFrom } from '../math/definitions';
import type { Box } from './shapes';

/** Patches along each side of a surface drawn this way (the svg's 32, four times over; `QUICK_N` as it changes). */
export const GL_N = 120;
export const QUICK_N = 48;
/** How much a 3D graph's surfaces hide what's behind them, unless it says (1: not at all see-through). */
export const OPACITY = 0.75;

const meshes = new WeakMap<Solid, Mesh>();
/** A solid's mesh, made here if it wasn't made by the worker. */
function meshOf(solid: Solid): Mesh {
  let m = meshes.get(solid);
  if (!m) meshes.set(solid, (m = buildMesh(solid)));
  return m;
}

/** The one context on the page (null: none to be had, so graphs are drawn in the svg as before). */
let ctx: Ctx | null | undefined;
function context(): Ctx | null {
  if (ctx !== undefined) return ctx;
  ctx = null;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  ctx = makeContext(canvas);
  // (lost, as a graphics driver resets: made again when next needed)
  canvas.addEventListener('webglcontextlost', () => (ctx = undefined));
  return ctx;
}

/** Draw a graph onto the page's context's canvas. */
function draw(c: Ctx, spec: PlotSpec, b: Box, view: View, pr: number, n: number, look: Look3d) {
  drawGraph(c, spec, b, view, pr, n, look, meshOf(solidOf(spec, n)));
}

/** Whether 3D graphs can be drawn this way here. */
export const gl3d = () => !!context();

/** How many canvas pixels to a unit of the graph: sharp on a sharp screen, never too big a canvas. */
export const ratio = (b: Box) => Math.min(Math.max(2, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1), 2048 / Math.max(b.w, b.h, 1));

/** A 3D graph drawn as a picture (a PNG's data URL), the size of its area; null if it can't be drawn this way. */
export function render3d(spec: PlotSpec, b: Box, view: View, look: Look3d, n = GL_N): string | null {
  const c = context();
  if (!c) return null;
  draw(c, spec, b, view, ratio(b), n, look);
  return (c.canvas as HTMLCanvasElement).toDataURL('image/png');
}

/** A 3D graph drawn straight onto `canvas` (as it changes or turns, each frame): whether it could be. */
export function paint3d(canvas: HTMLCanvasElement, spec: PlotSpec, b: Box, view: View, look: Look3d, n = GL_N): boolean {
  const c = context();
  if (!c) return false;
  const pr = Math.min(ratio(b), ((canvas.getBoundingClientRect().width || b.w) / Math.max(1, b.w)) * (devicePixelRatio || 1) + 0.01);
  draw(c, spec, b, view, pr, n, look);
  if (canvas.width !== c.canvas.width) canvas.width = c.canvas.width;
  if (canvas.height !== c.canvas.height) canvas.height = c.canvas.height;
  const c2 = canvas.getContext('2d');
  if (!c2) return false;
  c2.clearRect(0, 0, canvas.width, canvas.height);
  c2.drawImage(c.canvas, 0, 0);
  return true;
}

/** Colours as the theme has them now (a CSS colour, as rgb 0–255): read off the page. */
let probe: HTMLElement | null = null;
const rgbs = new Map<string, number[]>();
export function cssRgb(css: string): number[] {
  let v = rgbs.get(css);
  if (v) return v;
  if (!probe) {
    probe = document.createElement('span');
    probe.style.display = 'none';
    document.body.appendChild(probe);
  }
  probe.style.color = css;
  v = (getComputedStyle(probe).color.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map(Number);
  rgbs.set(css, v);
  return v;
}

/**
 * Call `f` whenever the theme may have changed (its colours: as the page's settings or a PDF's
 * theme apply), so 3D graphs, drawn in its colours, are drawn again. Undoes it when called.
 */
const lookers = new Set<() => void>();
let watching: MutationObserver | null = null;
export function onLook(f: () => void): () => void {
  if (!watching && typeof MutationObserver !== 'undefined') {
    // (only when the colours change: a style added for something else, as many are, isn't a new theme)
    const colours = () => {
      const cs = getComputedStyle(document.documentElement);
      return ['--fg', '--bg', '--accent', '--ink-red', '--ink-green', '--ink-blue', '--ink-purple'].map((v) => cs.getPropertyValue(v).trim()).join('|');
    };
    let seen = colours();
    watching = new MutationObserver(() => {
      const now = colours();
      if (now === seen) return;
      seen = now;
      rgbs.clear();
      for (const g of lookers) g();
    });
    watching.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
    watching.observe(document.head, { childList: true, subtree: true, characterData: true });
  }
  lookers.add(f);
  return () => lookers.delete(f);
}

// ── drawing finely, off the page ──

/** 3D graphs still to be drawn finely (see SketchShapes), and what waits till there are none. */
let busy = 0;
let waiters: (() => void)[] = [];
/** One more graph to be drawn finely: call what's returned once it is (or it no longer will be). */
export function hold(): () => void {
  busy++;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--busy) return;
    const w = waiters;
    waiters = [];
    for (const f of w) f();
  };
}
/**
 * Once every 3D graph is drawn finely (waiting `ms` at most): as a PDF is made, so its graphs
 * are as the screen shows them (in the PDF's theme, drawn again a moment after it applies).
 */
export async function settled3d(ms = 8000) {
  // (a frame or two for the graphs to see the change, and start)
  for (let k = 0; k < 2; k++) await new Promise((r) => requestAnimationFrame(r));
  if (!busy) return;
  await Promise.race([new Promise<void>((r) => waiters.push(r)), new Promise((r) => setTimeout(r, ms))]);
}

/** The worker that makes fine surfaces (null: none to be had, so they're made here). */
let worker: Worker | null | undefined;
let jobs = 0;
const waiting = new Map<number, (d: FineDone) => void>();

function fineWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./solid.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<FineDone>) => {
      waiting.get(e.data.id)?.(e.data);
      waiting.delete(e.data.id);
    };
    // (it couldn't start: made here from now on)
    worker.onerror = () => {
      worker = null;
      for (const [id, done] of waiting) done({ id, failed: true });
      waiting.clear();
    };
  } catch {
    worker = null;
  }
  return worker;
}

/**
 * Make a 3D graph's fine surfaces (GL_N), in the worker if there is one: its label read there
 * again, with the note's definitions, its sliders' values and the functions hidden, as `spec` was
 * read here. Once it resolves, render3d and paint3d draw it finely without waiting. With `draw`,
 * the worker draws its picture too (where it can have WebGL): resolves to it, else to null (the
 * page draws it).
 */
export function makeFine(spec: PlotSpec, label: string, values: Record<string, number> | undefined, defs: Defs | null | undefined, hidden?: boolean[], tables?: Table[], draw?: FineJob['draw'], meets?: boolean): Promise<string | null> {
  const ready = solidReady(spec, GL_N);
  if (ready && !draw) return Promise.resolve(null);
  const w = fineWorker();
  const here = () => void solidOf(spec, GL_N);
  if (!w) return new Promise((r) => setTimeout(() => (here(), r(null))));
  const id = ++jobs;
  return new Promise((resolve) => {
    waiting.set(id, (d) => {
      if ('failed' in d) return here(), resolve(null);
      if (d.data && d.fns && !solidReady(spec, GL_N)) meshes.set(adoptSolid(spec, GL_N, { ranges: d.ranges, scale: d.scale }), { data: d.data, fns: new Map(d.fns) });
      else if (!solidReady(spec, GL_N)) here();
      if (!d.picture) return resolve(null);
      // (read as a data URL, as a page's picture is kept: by the browser, off the page's thread)
      const r = new FileReader();
      r.onload = () => resolve(typeof r.result === 'string' ? r.result : null);
      r.onerror = () => resolve(null);
      r.readAsDataURL(d.picture);
    });
    // (plain copies: what's sent to a worker is copied, and the page's live state can't be)
    const job: FineJob = {
      id, label, values: values ? { ...values } : undefined, hidden: hidden ? [...hidden] : undefined, tables: tables && (JSON.parse(JSON.stringify(tables)) as Table[]), meets, defs: definedFrom(defs), n: GL_N, mesh: !ready,
      draw: draw && { box: { x: draw.box.x, y: draw.box.y, w: draw.box.w, h: draw.box.h }, view: [draw.view[0], draw.view[1]], pr: draw.pr, rgb: draw.rgb.map((c) => [c[0], c[1], c[2]]), fg: [draw.fg[0], draw.fg[1], draw.fg[2]], opacity: draw.opacity, contours: draw.contours },
    };
    try {
      w.postMessage(job);
    } catch {
      waiting.delete(id);
      here();
      resolve(null);
    }
  });
}
