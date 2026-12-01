// Drawing a 3D graph finely, off the page (see render3d's fine): its surfaces sampled, split where
// they bend or meet the box, and made into triangles here, so typing and dragging don't wait for
// it. What it plots is read again from its label and the note's definitions (functions can't be
// sent); the triangles come back without being copied.

import { definitions } from '../math/evaluate';
import { parsePlot, solidOf } from './plot';
import { buildMesh } from './mesh3d';
import type { Defs } from '../math/read';

export type FineJob = { id: number; label: string; values?: Record<string, number>; hidden?: boolean[]; defs: string[] | null; n: number };
export type FineDone = { id: number; ranges: [[number, number], [number, number], [number, number]]; scale: number[]; data: Float32Array; fns: [number, [number, number]][] } | { id: number; failed: true };

/** The note's definitions last made (the same for every graph until the note's formulas change). */
let made: { key: string; defs: Defs } | null = null;

self.onmessage = (e: MessageEvent<FineJob>) => {
  const { id, label, values, hidden, defs, n } = e.data;
  try {
    const key = defs?.join('\n') ?? '';
    if (defs && made?.key !== key) made = { key, defs: definitions(defs) };
    const spec = parsePlot(label, { defs: defs ? made!.defs : null, values, hidden });
    const solid = solidOf(spec, n);
    const mesh = buildMesh(solid);
    const done: FineDone = { id, ranges: solid.ranges, scale: solid.scale, data: mesh.data, fns: [...mesh.fns] };
    (self as unknown as Worker).postMessage(done, [mesh.data.buffer]);
  } catch {
    (self as unknown as Worker).postMessage({ id, failed: true } satisfies FineDone);
  }
};
