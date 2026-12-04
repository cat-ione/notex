import { describe, expect, it } from 'vitest';
import { followGraphs, graphMove, type GraphView } from './ongraph';
import { boxShape, cloneShapes, inkShape, type BoxShape, type InkShape, type Shape } from './shapes';

// (a graph whose label is its ranges, [x0, x1, y0, y1], and whose plotting area is its box)
const graph = (r: number[], x = 0, y = 0) => boxShape('plot', { x, y, w: 200, h: 100 }, { label: JSON.stringify(r) });
const view = (s: BoxShape): GraphView => {
  const [x0, x1, y0, y1] = JSON.parse(s.label!);
  return { area: { x: s.x, y: s.y, w: s.w, h: s.h }, x: [x0, x1], y: [y0, y1] };
};
const stroke = (pts: [number, number][]) => inkShape(pts.flatMap(([x, y]) => [x, y, 0.5]), true, {});
const xy = (s: Shape) => (s as InkShape).pts.filter((_, i) => i % 3 !== 2);

describe('drawing on a graph', () => {
  it('a graph zoomed in twice round its middle takes its plotting area to twice the size round the same middle', () => {
    const was = { area: { x: 0, y: 0, w: 200, h: 100 }, x: [-2, 2], y: [-1, 1] } as GraphView;
    expect(graphMove(was, { ...was, x: [-1, 1], y: [-0.5, 0.5] })).toEqual({ x: -100, y: -50, w: 400, h: 200 });
    expect(graphMove(was, was)).toBeNull();
  });

  it('a stroke drawn inside a graph is on it; one drawn outside is not', () => {
    const g = graph([-2, 2, -1, 1]);
    const a = stroke([[90, 40], [110, 60]]), b = stroke([[300, 40], [320, 60]]);
    const { list } = followGraphs([g], [g, a, b], null, view);
    expect(list[1].on).toBe(g.id);
    expect(list[2].on).toBeUndefined();
  });

  it('a stroke on a graph follows it as it pans; one beside it stays', () => {
    const g = graph([-2, 2, -1, 1]);
    const a = { ...stroke([[100, 50], [150, 25]]), on: g.id }, b = stroke([[300, 40], [320, 60]]);
    // (panned one to the right: x from -3 to 1, so x = 0 is 50 px further right)
    const g2 = { ...g, label: JSON.stringify([-3, 1, -1, 1]) };
    const { list, moved } = followGraphs([g, a, b], [g2, a, b], new Set([g.id]), view);
    expect(xy(list[1])).toEqual([150, 50, 200, 25]);
    expect(list[2]).toBe(b);
    expect(moved).toEqual([a.id]);
  });

  it('a stroke dragged along with its graph is not moved twice', () => {
    const g = graph([-2, 2, -1, 1]);
    const a = { ...stroke([[100, 50], [150, 25]]), on: g.id };
    const g2 = { ...g, x: 30 }, a2 = { ...a, pts: a.pts.map((v, i) => (i % 3 === 0 ? v + 30 : v)) };
    const { list } = followGraphs([g, a], [g2, a2], new Set([g.id, a.id]), view);
    expect(xy(list[1])).toEqual([130, 50, 180, 25]);
    expect(list[1].on).toBe(g.id);
  });

  it('a stroke dragged off its graph is no longer on it', () => {
    const g = graph([-2, 2, -1, 1]);
    const a = { ...stroke([[100, 50], [110, 60]]), on: g.id };
    const a2 = { ...a, pts: a.pts.map((v, i) => (i % 3 === 0 ? v + 300 : v)) };
    expect(followGraphs([g, a], [g, a2], new Set([a.id]), view).list[1].on).toBeUndefined();
  });

  it('copied with its graph, a stroke is on the copy; copied alone, on nothing', () => {
    const g = graph([-2, 2, -1, 1]);
    const a = { ...stroke([[100, 50], [110, 60]]), on: g.id };
    const [g2, a2] = cloneShapes([g, a]);
    expect(a2.on).toBe(g2.id);
    expect(cloneShapes([a])[0].on).toBeUndefined();
  });
});
