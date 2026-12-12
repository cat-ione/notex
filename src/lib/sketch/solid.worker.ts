// Drawing a 3D graph finely, off the page (see render3d's makeFine): its surfaces sampled, split
// where they bend or meet the box, made into triangles, and (where a worker can have WebGL, on an
// offscreen canvas) drawn and made into a picture here, so typing and dragging never wait for it.
// What it plots is read again from its label and the note's definitions (functions can't be
// sent); the triangles go back without being copied, when the page needs them.

import { definitions } from '../math/definitions';
import { parsePlot, solidOf, type Solid, type Table, type View } from './plot';
import { buildMesh, type Mesh } from './mesh3d';
import { drawGraph, makeContext, type Ctx } from './gl3d';
import type { Defs } from '../math/read';
import type { Box } from './shapes';

/**
 * (`draw`: draw it too, so big, turned so, each function's colour (0–255) and how see-through;
 * `mesh`: the page wants the triangles, not having made these surfaces itself)
 */
export type FineJob = {
  id: number;
  label: string;
  values?: Record<string, number>;
  hidden?: boolean[];
  tables?: Table[];
  defs: string[] | null;
  n: number;
  draw?: { box: Box; view: View; pr: number; rgb: number[][]; fg: number[]; opacity: number; contours: number; scale?: boolean };
  meets?: boolean;
  floor?: boolean;
  mesh: boolean;
};
export type FineDone =
  | { id: number; ranges: [[number, number], [number, number], [number, number]]; scale: number[]; data?: Float32Array; fns?: [number, [number, number]][]; picture?: Blob }
  | { id: number; failed: true };

/** The note's definitions last made (the same for every graph until the note's formulas change). */
let made: { key: string; defs: Defs } | null = null;
/** Each solid's triangles, kept while the page doesn't take them (to draw it again, turned another way). */
const meshes = new WeakMap<Solid, Mesh>();
/** The worker's own context, on an offscreen canvas (null: none to be had here; the page draws). */
let ctx: Ctx | null | undefined;
const context = () => {
  if (ctx === undefined) {
    try {
      ctx = typeof OffscreenCanvas === 'undefined' ? null : makeContext(new OffscreenCanvas(1, 1));
    } catch {
      ctx = null;
    }
  }
  return ctx;
};

const post = (d: FineDone, moved: Transferable[] = []) => (self as unknown as Worker).postMessage(d, moved);

self.onmessage = async (e: MessageEvent<FineJob>) => {
  const { id, label, values, hidden, tables, meets, floor, defs, n, draw, mesh: wants } = e.data;
  try {
    const key = defs?.join('\n') ?? '';
    if (defs && made?.key !== key) made = { key, defs: definitions(defs) };
    const spec = parsePlot(label, { defs: defs ? made!.defs : null, values, hidden, tables, meets, floor });
    const solid = solidOf(spec, n);
    const mesh = meshes.get(solid) ?? buildMesh(solid);
    let picture: Blob | undefined;
    const c = draw && context();
    if (draw && c) {
      drawGraph(c, spec, draw.box, draw.view, draw.pr, n, { rgb: (i) => (i < 0 ? draw.fg : (draw.rgb[i] ?? [128, 128, 128])), opacity: draw.opacity, contours: draw.contours, scale: draw.scale }, mesh);
      picture = await (c.canvas as OffscreenCanvas).convertToBlob({ type: 'image/png' });
    }
    if (!wants) {
      meshes.set(solid, mesh);
      return post({ id, ranges: solid.ranges, scale: solid.scale, picture });
    }
    // (the triangles go to the page, so they're no longer here to keep)
    meshes.delete(solid);
    if (c && c.loaded === mesh) c.loaded = null;
    post({ id, ranges: solid.ranges, scale: solid.scale, data: mesh.data, fns: [...mesh.fns], picture }, [mesh.data.buffer]);
  } catch {
    post({ id, failed: true });
  }
};
