// 3D graphs drawn by the graphics card (WebGL2), as graphing calculators do: far more patches than
// the svg can hold, lit smoothly across them, and see-through: every triangle, sorted from the
// back to the front for the way the graph is turned, laid over what's behind it. (Seen solid, a
// depth buffer instead: each pixel nearest first.) One context for every graph (browsers allow
// only a few).
//
// A graph is drawn as one picture, in its functions' colours as the theme has them (the page
// draws it again when the theme changes, see onLook), so a PDF or a copy of the page takes it as
// it is. As a graph changes or turns, it's painted straight onto a canvas instead, each frame.

import { adoptSolid, plot3dGeometry, solidOf, solidReady, type PlotSpec, type Solid, type View } from './plot';
import type { Defs } from '../math/read';
import type { FineDone, FineJob } from './solid.worker';
import { buildMesh, STRIDE, type Mesh } from './mesh3d';
import { definedFrom } from '../math/evaluate';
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

/** A mesh's triangles from the back to the front, turned as `view` says (the last asked for, kept). */
let sorted: { mesh: Mesh; view: string; order: Uint32Array } | null = null;
function backToFront(mesh: Mesh, view: View): Uint32Array {
  const key = view.join(',');
  if (sorted?.mesh === mesh && sorted.view === key) return sorted.order;
  const d = mesh.data, tris = d.length / STRIDE / 3;
  const az = (view[0] * Math.PI) / 180, el = (view[1] * Math.PI) / 180;
  const ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
  // (each triangle by how near its middle is, and which it is, as one number: a numeric sort is quick)
  const keys = new Float64Array(tris);
  for (let t = 0; t < tris; t++) {
    let near = 0;
    for (let c = 0; c < 3; c++) {
      const o = (t * 3 + c) * STRIDE;
      near += -(d[o] * sa + d[o + 1] * ca) * ce + d[o + 2] * se;
    }
    keys[t] = Math.round((near / 3 + 8) * 65536) * 2097152 + t;
  }
  keys.sort();
  const order = new Uint32Array(tris * 3);
  for (let k = 0; k < tris; k++) {
    const t = keys[k] % 2097152;
    order[k * 3] = t * 3;
    order[k * 3 + 1] = t * 3 + 1;
    order[k * 3 + 2] = t * 3 + 2;
  }
  sorted = { mesh, view: key, order };
  return order;
}

const VS = `#version 300 es
in vec3 aPos; in vec3 aNormal; in vec2 aGrid; in vec3 aOther; in vec2 aOff; in float aKind; in float aFn;
uniform vec4 uRot; uniform float uK; uniform vec2 uC; uniform vec2 uSize; uniform float uLineW; uniform float uDotR;
out vec3 vN; out vec2 vGrid; out vec2 vOff; flat out float vKind; flat out float vFn;
vec3 toScreen(vec3 p) {
  float across = p.x * uRot.x - p.y * uRot.y, away = p.x * uRot.y + p.y * uRot.x;
  return vec3(uC.x + across * uK, uC.y - (p.z * uRot.z + away * uRot.w) * uK, -away * uRot.z + p.z * uRot.w);
}
void main() {
  vec3 s = toScreen(aPos);
  vec2 xy = s.xy;
  if (aKind > 0.5 && aKind < 1.5) {
    vec3 o = toScreen(aOther);
    vec2 a = aOff.y < 0.5 ? s.xy : o.xy, b = aOff.y < 0.5 ? o.xy : s.xy;
    vec2 d = b - a;
    float l = length(d);
    d = l > 1e-6 ? d / l : vec2(1.0, 0.0);
    xy += vec2(-d.y, d.x) * aOff.x * uLineW * 0.5;
  } else if (aKind > 1.5) xy += aOff * uDotR;
  vN = aNormal; vGrid = aGrid; vOff = aOff; vKind = aKind; vFn = aFn;
  gl_Position = vec4(xy.x / uSize.x * 2.0 - 1.0, 1.0 - xy.y / uSize.y * 2.0, -s.z * 0.2 - (aKind > 0.5 ? 0.003 : 0.0), 1.0);
}`;

const FS = `#version 300 es
precision highp float;
in vec3 vN; in vec2 vGrid; in vec2 vOff; flat in float vKind; flat in float vFn;
uniform vec3 uLight; uniform float uLines; uniform vec3 uPal[16]; uniform float uAlpha;
out vec4 o;
void main() {
  float v = 1.0, a = 1.0;
  if (vKind < 0.5) {
    // as the svg shades a patch: a quarter lit at least, more as it faces the light (either side)
    v = 0.25 + 0.75 * min(1.0, abs(dot(normalize(vN), uLight)));
    if (vGrid.x >= 0.0) {
      vec2 g = vGrid * uLines, w = fwidth(g);
      vec2 f = abs(fract(g - 0.5) - 0.5) / max(w, vec2(1e-5));
      // (each line as strong as it is thin: lines closer than a few pixels fade out, not a moire)
      vec2 line = (1.0 - min(f, vec2(1.0))) * (1.0 - smoothstep(0.12, 0.35, w));
      v *= 1.0 - 0.3 * max(line.x, line.y);
    }
    a = uAlpha;
  } else if (vKind > 1.5 && dot(vOff, vOff) > 1.0) discard;
  // (as shaded patches are: the colour toward black; laid over what's behind, so its share of it)
  o = vec4(uPal[int(vFn) % 16] * v * a, a);
}`;

type Ctx = { gl: WebGL2RenderingContext; canvas: HTMLCanvasElement; prog: WebGLProgram; buf: WebGLBuffer; idx: WebGLBuffer; u: Record<string, WebGLUniformLocation | null>; loaded: Mesh | null };
/** The one context (null: none to be had, so graphs are drawn in the svg as before). */
let ctx: Ctx | null | undefined;

function context(): Ctx | null {
  if (ctx !== undefined) return ctx;
  ctx = null;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true, alpha: true });
  if (!gl) return null;
  const shader = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  };
  const vs = shader(gl.VERTEX_SHADER, VS), fs = shader(gl.FRAGMENT_SHADER, FS);
  if (!vs || !fs) return null;
  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  const buf = gl.createBuffer()!, idx = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx);
  let off = 0;
  for (const [name, size] of [['aPos', 3], ['aNormal', 3], ['aGrid', 2], ['aOther', 3], ['aOff', 2], ['aKind', 1], ['aFn', 1]] as const) {
    const loc = gl.getAttribLocation(prog, name);
    if (loc >= 0) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, STRIDE * 4, off * 4);
    }
    off += size;
  }
  const u: Ctx['u'] = {};
  for (const n of ['uRot', 'uK', 'uC', 'uSize', 'uLineW', 'uDotR', 'uLight', 'uLines', 'uPal', 'uAlpha']) u[n] = gl.getUniformLocation(prog, n);
  // (premultiplied: each triangle's colour already its share)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  // (lost, as a graphics driver resets: made again when next needed)
  canvas.addEventListener('webglcontextlost', () => (ctx = undefined));
  ctx = { gl, canvas, prog, buf, idx, u, loaded: null };
  return ctx;
}

/** Whether 3D graphs can be drawn this way here. */
export const gl3d = () => !!context();

/** How it's drawn: each function's colour (0–255 each), and how much its surfaces hide (1: not see-through). */
export type Look3d = { rgb: (i: number) => number[]; opacity: number };

/** Draw the graph onto the context's canvas, `pr` canvas pixels to a unit. */
function draw(c: Ctx, spec: PlotSpec, b: Box, view: View, pr: number, n: number, look: Look3d) {
  const { gl, u } = c;
  const g = plot3dGeometry(spec, b, view, n, false, true);
  const mesh = meshOf(solidOf(spec, n));
  if (c.loaded !== mesh) {
    gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.STATIC_DRAW);
    c.loaded = mesh;
  }
  const w = Math.max(1, Math.round(g.area.w * pr)), h = Math.max(1, Math.round(g.area.h * pr));
  if (c.canvas.width !== w) c.canvas.width = w;
  if (c.canvas.height !== h) c.canvas.height = h;
  gl.viewport(0, 0, w, h);
  const az = (view[0] * Math.PI) / 180, el = (view[1] * Math.PI) / 180;
  gl.uniform4f(u.uRot, Math.cos(az), Math.sin(az), Math.cos(el), Math.sin(el));
  gl.uniform1f(u.uK, g.frame.k);
  gl.uniform2f(u.uC, g.camera.cx - g.area.x, g.camera.cy - g.area.y);
  gl.uniform2f(u.uSize, g.area.w, g.area.h);
  gl.uniform1f(u.uLineW, 2.4);
  gl.uniform1f(u.uDotR, 3.5);
  gl.uniform3f(u.uLight, g.camera.light[0], g.camera.light[1], g.camera.light[2]);
  gl.uniform1f(u.uLines, 16);
  const pal = new Float32Array(48);
  for (const i of mesh.fns.keys()) pal.set(look.rgb(i).map((v) => v / 255), (i % 16) * 3);
  gl.uniform3fv(u.uPal, pal);
  const see = look.opacity < 0.999;
  gl.uniform1f(u.uAlpha, see ? Math.max(0.05, look.opacity) : 1);
  gl.clearColor(0, 0, 0, 0);
  gl.depthMask(true);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  const count = mesh.data.length / STRIDE;
  if (!count) return;
  gl.enable(gl.BLEND);
  if (see) {
    // see-through: every triangle, back to front, over what's behind it
    gl.disable(gl.DEPTH_TEST);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, backToFront(mesh, view), gl.DYNAMIC_DRAW);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
  } else {
    // solid: each pixel the nearest
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.drawArrays(gl.TRIANGLES, 0, count);
  }
}

/** How many canvas pixels to a unit of the graph: sharp on a sharp screen, never too big a canvas. */
const ratio = (b: Box) => Math.min(Math.max(2, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1), 2048 / Math.max(b.w, b.h, 1));

/** A 3D graph drawn as a picture (a PNG's data URL), the size of its area; null if it can't be drawn this way. */
export function render3d(spec: PlotSpec, b: Box, view: View, look: Look3d, n = GL_N): string | null {
  const c = context();
  if (!c) return null;
  draw(c, spec, b, view, ratio(b), n, look);
  return c.canvas.toDataURL('image/png');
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
    watching = new MutationObserver(() => {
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
 * again, with the note's definitions and its sliders' values, as `spec` was read here. Once it
 * resolves, render3d and paint3d draw it finely without waiting.
 */
export function makeFine(spec: PlotSpec, label: string, values: Record<string, number> | undefined, defs: Defs | null | undefined, hidden?: boolean[]): Promise<void> {
  if (solidReady(spec, GL_N)) return Promise.resolve();
  const w = fineWorker();
  const here = () => void solidOf(spec, GL_N);
  if (!w) return new Promise((r) => setTimeout(() => (here(), r())));
  const id = ++jobs;
  return new Promise((resolve) => {
    waiting.set(id, (d) => {
      if ('failed' in d) here();
      else meshes.set(adoptSolid(spec, GL_N, { ranges: d.ranges, scale: d.scale }), { data: d.data, fns: new Map(d.fns) });
      resolve();
    });
    w.postMessage({ id, label, values: values ? { ...values } : undefined, hidden: hidden ? [...hidden] : undefined, defs: definedFrom(defs), n: GL_N } satisfies FineJob);
  });
}
