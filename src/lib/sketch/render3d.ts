// 3D graphs drawn by the graphics card (WebGL2), as graphing calculators do: far more patches than
// the svg can hold, each pixel nearest first (a depth buffer, so surfaces cross cleanly), and
// lit smoothly across the patches. One context for every graph (browsers allow only a few).
//
// A graph is drawn as one picture per function, its shade in grey, where it shows: the page
// colours each with its function's colour (masks, see SketchShapes), so the theme's inks apply
// and a PDF or a copy of the page takes it as it is. Turning a graph draws it in colour, each
// frame, straight onto a canvas.

import { plot3dGeometry, solidOf, type PlotSpec, type Solid, type View } from './plot';
import type { Box } from './shapes';

/** Patches along each side of a surface drawn this way (the svg's 32, four times over; `QUICK_N` as it changes). */
export const GL_N = 120;
export const QUICK_N = 48;

type Mesh = {
  /** Every vertex: its place in the -1..1 box, normal, place along its grid (-1: none), the other end of its line, where round its line or dot it is, and what it is (0 a surface, 1 a line, 2 a dot). */
  data: Float32Array;
  /** Each function's vertices: where they start in `data`, and how many. */
  fns: Map<number, [number, number]>;
};
const STRIDE = 3 + 3 + 2 + 3 + 2 + 1;
const meshes = new WeakMap<Solid, Mesh>();

/**
 * A solid's patches as triangles, each corner's normal the average of the patches round it that
 * face nearly its way (so a surface is lit smoothly, and a crease, as a solid's edge, stays sharp).
 */
function meshOf(solid: Solid): Mesh {
  const had = meshes.get(solid);
  if (had) return had;
  const { patches, units, from, normals, scale } = solid;
  // the patches round each corner (corners at the same place, to a fine grain)
  const at = new Map<number, number[]>();
  // (as one number: each coordinate to 1/4096, from -1 to 1 times its side, at most 2)
  const key = (c: number) => ((Math.round(units[c * 3] * 4096) + 8192) * 16384 + Math.round(units[c * 3 + 1] * 4096) + 8192) * 16384 + Math.round(units[c * 3 + 2] * 4096) + 8192;
  patches.forEach((q, k) => {
    if (q.line || q.dot) return;
    for (let c = from[k]; c < from[k + 1]; c++) {
      const kk = key(c), l = at.get(kk);
      if (l) l.push(k);
      else at.set(kk, [k]);
    }
  });
  const byFn = new Map<number, number[]>();
  const put = (i: number, v: number[]) => {
    let l = byFn.get(i);
    if (!l) byFn.set(i, (l = []));
    l.push(...v);
  };
  const vert = (p: number[], nrm: number[], grid: number[], other: number[], off: number[], kind: number) => [...p, ...nrm, ...grid, ...other, ...off, kind];
  const corner = (c: number) => [units[c * 3], units[c * 3 + 1], units[c * 3 + 2]];
  patches.forEach((q, k) => {
    const n0 = [normals[k * 3], normals[k * 3 + 1], normals[k * 3 + 2]];
    if (q.dot) {
      const p = corner(from[k]);
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) put(q.i, vert(p, n0, [-1, -1], p, [x, y], 2));
      return;
    }
    if (q.line) {
      const a = corner(from[k]), b = corner(from[k] + 1);
      for (const [end, side] of [[0, -1], [0, 1], [1, 1], [0, -1], [1, 1], [1, -1]]) put(q.i, vert(end ? b : a, n0, [-1, -1], end ? a : b, [side, end], 1));
      return;
    }
    const corners: number[][] = [];
    for (let c = from[k]; c < from[k + 1]; c++) {
      // (the patches round it facing within about 50° of this one, whichever side is up)
      const nn = [0, 0, 0];
      for (const o of at.get(key(c)) ?? [k]) {
        const m = [normals[o * 3], normals[o * 3 + 1], normals[o * 3 + 2]];
        const d = m[0] * n0[0] + m[1] * n0[1] + m[2] * n0[2];
        if (Math.abs(d) < 0.64) continue;
        const sg = d < 0 ? -1 : 1;
        nn[0] += m[0] * sg, nn[1] += m[1] * sg, nn[2] += m[2] * sg;
      }
      const l = Math.hypot(nn[0], nn[1], nn[2]) || 1;
      const p = corner(c);
      // (along its grid: 0..1 across each of the two axes it's given over)
      const grid = q.axes ? q.axes.map((a) => (p[a] / scale[a] + 1) / 2) : [-1, -1];
      corners.push(vert(p, [nn[0] / l, nn[1] / l, nn[2] / l], grid, p, [0, 0], 0));
    }
    // (a fan: every patch is convex, a cell cut to the box or a piece of a tetrahedron)
    for (let c = 1; c + 1 < corners.length; c++) put(q.i, [...corners[0], ...corners[c], ...corners[c + 1]]);
  });
  const total = [...byFn.values()].reduce((s, l) => s + l.length, 0);
  const data = new Float32Array(total);
  const fns = new Map<number, [number, number]>();
  let o = 0;
  for (const [i, l] of [...byFn].sort((p, q) => p[0] - q[0])) {
    data.set(l, o);
    fns.set(i, [o / STRIDE, l.length / STRIDE]);
    o += l.length;
  }
  const mesh = { data, fns };
  meshes.set(solid, mesh);
  return mesh;
}

const VS = `#version 300 es
in vec3 aPos; in vec3 aNormal; in vec2 aGrid; in vec3 aOther; in vec2 aOff; in float aKind;
uniform vec4 uRot; uniform float uK; uniform vec2 uC; uniform vec2 uSize; uniform float uLineW; uniform float uDotR;
out vec3 vN; out vec2 vGrid; out vec2 vOff; flat out float vKind;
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
  vN = aNormal; vGrid = aGrid; vOff = aOff; vKind = aKind;
  gl_Position = vec4(xy.x / uSize.x * 2.0 - 1.0, 1.0 - xy.y / uSize.y * 2.0, -s.z * 0.2 - (aKind > 0.5 ? 0.003 : 0.0), 1.0);
}`;

const FS = `#version 300 es
precision highp float;
in vec3 vN; in vec2 vGrid; in vec2 vOff; flat in float vKind;
uniform vec3 uLight; uniform vec3 uColor; uniform float uColored; uniform float uLines;
out vec4 o;
void main() {
  float v = 1.0;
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
  } else if (vKind > 1.5 && dot(vOff, vOff) > 1.0) discard;
  o = uColored > 0.5 ? vec4(uColor * v, 1.0) : vec4(v, v, v, 1.0);
}`;

type Ctx = { gl: WebGL2RenderingContext; canvas: HTMLCanvasElement; prog: WebGLProgram; buf: WebGLBuffer; u: Record<string, WebGLUniformLocation | null>; loaded: Mesh | null };
/** The one context (null: none to be had, so graphs are drawn in the svg as before). */
let ctx: Ctx | null | undefined;

function context(): Ctx | null {
  if (ctx !== undefined) return ctx;
  ctx = null;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: false, preserveDrawingBuffer: true, alpha: true });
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
  const buf = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  let off = 0;
  for (const [name, size] of [['aPos', 3], ['aNormal', 3], ['aGrid', 2], ['aOther', 3], ['aOff', 2], ['aKind', 1]] as const) {
    const loc = gl.getAttribLocation(prog, name);
    if (loc >= 0) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, STRIDE * 4, off * 4);
    }
    off += size;
  }
  const u: Ctx['u'] = {};
  for (const n of ['uRot', 'uK', 'uC', 'uSize', 'uLineW', 'uDotR', 'uLight', 'uColor', 'uColored', 'uLines']) u[n] = gl.getUniformLocation(prog, n);
  gl.enable(gl.DEPTH_TEST);
  // (lost, as a graphics driver resets: made again when next needed)
  canvas.addEventListener('webglcontextlost', () => (ctx = undefined));
  ctx = { gl, canvas, prog, buf, u, loaded: null };
  return ctx;
}

/** Whether 3D graphs can be drawn this way here. */
export const gl3d = () => !!context();

/** Get the graph ready to draw: its mesh in the buffer, the canvas its size, the way it's turned. */
function setUp(c: Ctx, spec: PlotSpec, b: Box, view: View, pr: number, n: number) {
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
  return { g, mesh };
}

/** How many canvas pixels to a unit of the graph: sharp on a sharp screen, never too big a canvas. */
const ratio = (b: Box) => Math.min(Math.max(2, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1), 2048 / Math.max(b.w, b.h, 1));

/**
 * A 3D graph drawn: for each function, a picture of where it shows (nearer ones hiding it), its
 * shade in grey, the size of the graph's area; null if it can't be drawn this way.
 */
export function render3d(spec: PlotSpec, b: Box, view: View, n = GL_N): { i: number; href: string }[] | null {
  const c = context();
  if (!c) return null;
  const { gl, u } = c;
  // (drawn quickly as it changes: a pixel a unit, a smaller picture to make)
  const { mesh } = setUp(c, spec, b, view, n < GL_N ? 1 : ratio(b), n);
  gl.clearColor(0, 0, 0, 0);
  gl.depthMask(true);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  // what's nearest everywhere first, then each function where it's that
  gl.colorMask(false, false, false, false);
  gl.depthFunc(gl.LESS);
  if (mesh.data.length) gl.drawArrays(gl.TRIANGLES, 0, mesh.data.length / STRIDE);
  gl.colorMask(true, true, true, true);
  gl.depthMask(false);
  gl.depthFunc(gl.LEQUAL);
  gl.uniform1f(u.uColored, 0);
  const out: { i: number; href: string }[] = [];
  for (const [i, [first, count]] of mesh.fns) {
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, first, count);
    out.push({ i, href: c.canvas.toDataURL('image/png') });
  }
  gl.depthMask(true);
  return out;
}

/** A 3D graph drawn in colour onto `canvas` (as it's turned, each frame): whether it could be. */
export function paint3d(canvas: HTMLCanvasElement, spec: PlotSpec, b: Box, view: View, rgb: (i: number) => number[], n = GL_N): boolean {
  const c = context();
  if (!c) return false;
  const { gl, u } = c;
  const pr = Math.min(ratio(b), (canvas.getBoundingClientRect().width || b.w) / Math.max(1, b.w) * (devicePixelRatio || 1) + 0.01);
  const { mesh } = setUp(c, spec, b, view, pr, n);
  gl.clearColor(0, 0, 0, 0);
  gl.depthMask(true);
  gl.depthFunc(gl.LESS);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.uniform1f(u.uColored, 1);
  for (const [i, [first, count]] of mesh.fns) {
    const [r, g2, bl] = rgb(i);
    gl.uniform3f(u.uColor, r / 255, g2 / 255, bl / 255);
    gl.drawArrays(gl.TRIANGLES, first, count);
  }
  if (canvas.width !== c.canvas.width) canvas.width = c.canvas.width;
  if (canvas.height !== c.canvas.height) canvas.height = c.canvas.height;
  const c2 = canvas.getContext('2d');
  if (!c2) return false;
  c2.clearRect(0, 0, canvas.width, canvas.height);
  c2.drawImage(c.canvas, 0, 0);
  return true;
}
