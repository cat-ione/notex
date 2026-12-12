// A 3D graph's patches as triangles for the graphics card (see render3d): made on the page, or in
// the worker that draws a graph finely (solid.worker.ts), so it holds nothing of the page.

import type { Solid } from './plot';

export type Mesh = {
  /** Every vertex: its place in the -1..1 box, normal, place along its grid (-1: none), the other end of its line, where round its line or dot it is, what it is (0 a surface, 1 a line, 2 a dot), and its function. */
  data: Float32Array;
  /** Each function's vertices: where they start in `data`, and how many. */
  fns: Map<number, [number, number]>;
};
export const STRIDE = 3 + 3 + 2 + 3 + 2 + 1 + 1;

/**
 * A solid's patches as triangles, each corner's normal the average of the patches round it that
 * face nearly its way (so a surface is lit smoothly, and a crease, as a solid's edge, stays sharp).
 */
export function buildMesh(solid: Solid): Mesh {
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
  // (its function's place in the colours: 15 is where surfaces meet, -1)
  const vert = (p: number[], nrm: number[], grid: number[], other: number[], off: number[], kind: number, i: number) => [...p, ...nrm, ...grid, ...other, ...off, kind, i < 0 ? 15 : i % 15];
  const corner = (c: number) => [units[c * 3], units[c * 3 + 1], units[c * 3 + 2]];
  patches.forEach((q, k) => {
    const n0 = [normals[k * 3], normals[k * 3 + 1], normals[k * 3 + 2]];
    if (q.dot) {
      const p = corner(from[k]);
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) put(q.i, vert(p, n0, [-1, -1], p, [x, y], 2, q.i));
      return;
    }
    if (q.line) {
      const a = corner(from[k]), b = corner(from[k] + 1);
      // (a contour line on the floor, thinner than a curve)
      const w = q.thin ? 0.45 : 1;
      for (const [end, side] of [[0, -1], [0, 1], [1, 1], [0, -1], [1, 1], [1, -1]]) put(q.i, vert(end ? b : a, n0, [-1, -1], end ? a : b, [side * w, end], 1, q.i));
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
      corners.push(vert(p, [nn[0] / l, nn[1] / l, nn[2] / l], grid, p, [0, 0], 0, q.i));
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
  return { data, fns };
}
