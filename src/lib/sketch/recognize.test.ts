import { describe, expect, it } from 'vitest';
import { outline, recognize, scratchPasses } from './recognize';

/** Points along a path, a little shaky, with a pressure. */
const path = (f: (t: number) => [number, number], n = 60, shake = 1.5) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const [x, y] = f(i / n);
    const j = Math.sin(i * 7.3) * shake;
    return [x + j, y - j, 0.5];
  }).flat();

/** Along the corners of a polygon, in order (back to the first). */
const poly = (ps: [number, number][], n = 80) =>
  path((t) => {
    const k = ps.length, s = t * k, i = Math.min(k - 1, Math.floor(s)), u = s - i;
    const [x0, y0] = ps[i], [x1, y1] = ps[(i + 1) % k];
    return [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u];
  }, n);

describe('recognizing a rough stroke', () => {
  it('a nearly straight one is a line, end to end', () => {
    const r = recognize(path((t) => [10 + 200 * t, 50 + 30 * t]));
    expect(r?.k).toBe('line');
    if (r?.k === 'line') expect(Math.round(r.b.x)).toBeGreaterThan(200);
  });
  it('round and closed: an ellipse in its box', () => {
    const r = recognize(path((t) => [100 + 80 * Math.cos(t * 2 * Math.PI), 60 + 40 * Math.sin(t * 2 * Math.PI)]));
    expect(r?.k).toBe('ellipse');
    if (r && r.k !== 'line') {
      expect(r.box.w).toBeGreaterThan(150);
      expect(r.box.h).toBeGreaterThan(75);
    }
  });
  it('four corners at the corners of its box: a box', () => {
    expect(recognize(poly([[0, 0], [160, 0], [160, 90], [0, 90]]))?.k).toBe('rect');
  });
  it('four corners at the middles of its sides: a diamond', () => {
    expect(recognize(poly([[80, 0], [160, 60], [80, 120], [0, 60]]))?.k).toBe('diamond');
  });
  it('a scribble, a curve or a tiny stroke is nothing', () => {
    expect(recognize(path((t) => [t * 100, Math.sin(t * 12) * 40]))).toBeNull();
    expect(recognize(path((t) => [100 * t, 100 * t * t]))).toBeNull();
    expect(recognize([0, 0, 0.5, 2, 2, 0.5, 3, 1, 0.5])).toBeNull();
  });
});

/** Back and forth `n` times over `len`, moving on by `drift` in all, at an angle. */
const scratch = (n: number, len: number, drift: number, ang = 0) =>
  path((t) => {
    const s = t * n, k = Math.floor(s), u = s - k, along = (k % 2 ? 1 - u : u) * len, across = t * drift;
    return [100 + along * Math.cos(ang) - across * Math.sin(ang), 100 + along * Math.sin(ang) + across * Math.cos(ang)];
  }, n * 12, 1);

const isScratch = (pts: number[]) => scratchPasses(pts) !== null;

describe('a stroke scratched out', () => {
  it('back and forth over the same place, any way round, is a scratch', () => {
    expect(isScratch(scratch(6, 80, 20))).toBe(true);
    expect(isScratch(scratch(8, 40, 30, Math.PI / 2))).toBe(true);
    expect(isScratch(scratch(7, 60, 10, 0.7))).toBe(true);
    expect(isScratch(scratch(4, 60, 10))).toBe(true);
  });
  it('a zigzag along a word is a scratch', () => {
    expect(isScratch(scratch(10, 24, 120, Math.PI / 2))).toBe(true);
  });
  it('drawn slowly, it is not a scratch (a pause at its end does not count)', () => {
    const pts = scratch(6, 80, 20), n = pts.length / 3;
    const at = (msPerPass: number) => Array.from({ length: n }, (_, i) => (i * msPerPass * 6) / (n - 1));
    expect(isScratch(pts)).toBe(true);
    expect(scratchPasses(pts, at(90))).not.toBeNull();
    expect(scratchPasses(pts, at(400))).toBeNull();
    const paused = at(90).map((t, i) => (i === n - 1 ? t + 2000 : t));
    expect(scratchPasses(pts, paused)).not.toBeNull();
  });
  it('a long one across a line of text is quick by its speed, though each pass takes a while', () => {
    const pts = scratch(5, 400, 20), n = pts.length / 3;
    // (400 pixels a pass in 350ms; drawn as slowly as 2 seconds a pass, it's a drawing)
    const at = (msPerPass: number) => Array.from({ length: n }, (_, i) => (i * msPerPass * 5) / (n - 1));
    expect(scratchPasses(pts, at(350))).not.toBeNull();
    expect(scratchPasses(pts, at(2000))).toBeNull();
  });
  it('a loose zigzag along a line, moving on further than it goes up and down, is a scratch', () => {
    expect(isScratch(scratch(12, 30, 500, Math.PI / 2))).toBe(true);
    expect(scratchPasses(scratch(12, 30, 500, Math.PI / 2))).toHaveLength(12);
  });
  it('its passes, one for each way it went', () => {
    expect(scratchPasses(scratch(6, 80, 20))).toHaveLength(6);
  });
  it('too few passes, or moving on further than it goes back, is not', () => {
    expect(isScratch(scratch(3, 80, 10))).toBe(false);
    expect(isScratch(scratch(6, 20, 300, Math.PI / 2))).toBe(false);
  });
  it('a line, a circle or a wave is not', () => {
    expect(isScratch(path((t) => [10 + 200 * t, 50 + 30 * t]))).toBe(false);
    expect(isScratch(path((t) => [100 + 80 * Math.cos(t * 2 * Math.PI), 60 + 40 * Math.sin(t * 2 * Math.PI)]))).toBe(false);
    expect(isScratch(path((t) => [t * 300, Math.sin(t * 20) * 8], 200))).toBe(false);
  });
});

describe('a recognized shape as a stroke', () => {
  it('a line is its two ends, a box its corners round to where it began, an ellipse a closed loop', () => {
    expect(outline({ k: 'line', a: { x: 1, y: 2 }, b: { x: 30, y: 2 } })).toEqual([1, 2, 0.5, 30, 2, 0.5]);
    expect(outline({ k: 'rect', box: { x: 0, y: 0, w: 10, h: 5 } })).toEqual([0, 0, 0.5, 10, 0, 0.5, 10, 5, 0.5, 0, 5, 0.5, 0, 0, 0.5]);
    const e = outline({ k: 'ellipse', box: { x: 0, y: 0, w: 20, h: 10 } });
    expect(e.slice(0, 2)).toEqual([20, 5]);
    expect(e.at(-3)).toBeCloseTo(20);
    expect(e.at(-2)).toBeCloseTo(5);
  });
});
