import { describe, expect, it } from 'vitest';
import {
  attachTarget, boundsOf, bounds, boxOf, boxShape, cloneShapes, detach, erased, hits, inkShape, lineEnds, lineShape, lookupIn,
  endsAt, keepJoined, scratched, snapEnd, snapMove, inPolygon, labelled, lineLabelBox, moved, nearOutline, outlinePoint, penOutline, scaled, shapeAt, shapesIn, shapesInLasso, simplify, smoothPath, type BoxShape, type LineShape,
  markPath, marksOf, nextDash, withMarks,
} from './shapes';

describe('a line’s marks', () => {
  const line = (head: LineShape['head']) => lineShape({ x: 0, y: 0 }, { x: 100, y: 0 }, head);

  it('an arrow has an arrowhead at its end, both ways at both; a mark of its own at either end, or none', () => {
    expect(marksOf(line('end'))).toEqual({ a: null, b: 'arrow', mid: null });
    expect(marksOf(line('both'))).toEqual({ a: 'arrow', b: 'arrow', mid: null });
    expect(marksOf({ ...line('both'), tail: 'none', tip: 'dot', mid: 'arrow' })).toEqual({ a: null, b: 'dot', mid: 'arrow' });
  });

  it('marks set keep to the arrowheads where those say it, and store the rest', () => {
    const plain = withMarks(line('none'), { a: null, b: 'arrow', mid: null });
    expect(plain).toMatchObject({ head: 'end' });
    expect(plain).not.toHaveProperty('tip');
    const own = withMarks(line('end'), { a: 'bar', b: 'circle', mid: 'triangle' });
    expect(own).toMatchObject({ head: 'none', tail: 'bar', tip: 'circle', mid: 'triangle' });
    expect(marksOf(own)).toEqual({ a: 'bar', b: 'circle', mid: 'triangle' });
    // (back to an arrow: nothing of its own left)
    const back = withMarks(own, { a: null, b: 'arrow', mid: null });
    expect(back).toEqual({ ...line('end'), id: own.id });
  });

  it('a line stops short of an arrowhead’s point and at an open circle’s edge, and goes into a dot or a bar', () => {
    const a = { x: 0, y: 0 }, b = { x: 100, y: 0 };
    expect(markPath('arrow', a, b, 2)).toMatchObject({ filled: false, back: 2 });
    expect(markPath('triangle', a, b, 2).filled).toBe(true);
    expect(markPath('triangle', a, b, 2).back).toBeGreaterThan(5);
    expect(markPath('circle', a, b, 2)).toMatchObject({ filled: false, back: 4.5 });
    expect(markPath('dot', a, b, 2)).toMatchObject({ filled: true, back: 0 });
    // a bar across the line, at its end
    expect(markPath('bar', a, b, 2).d).toBe('M100,7L100,-7');
    // (in the middle, an arrowhead's point is past the middle by half its length)
    expect(markPath('arrow', a, { x: 50, y: 0 }, 2, true).d).toContain('L55.7,0L');
  });

  it('lines go solid, dashed, dotted and round again', () => {
    expect([nextDash(undefined), nextDash(true), nextDash('dot')]).toEqual([true, 'dot', false]);
  });
});

const rect = (x: number, y: number, w = 100, h = 50, k: BoxShape['k'] = 'rect') => boxShape(k, { x, y, w, h });

describe('boxes', () => {
  it('a box dragged up and left is turned round', () => {
    expect(boxOf({ x: 50, y: 40 }, { x: 10, y: 0 })).toEqual({ x: 10, y: 0, w: 40, h: 40 });
  });
  it('the outline point of a rectangle faces the target', () => {
    const r = rect(0, 0, 100, 50);
    expect(outlinePoint(r, { x: 500, y: 25 }, 0)).toEqual({ x: 100, y: 25 });
    expect(outlinePoint(r, { x: 50, y: -100 }, 0)).toEqual({ x: 50, y: 0 });
  });
  it('an ellipse and a diamond meet the ray on their own outline', () => {
    const e = rect(0, 0, 100, 50, 'ellipse');
    const p = outlinePoint(e, { x: 50, y: 500 }, 0);
    expect(p.x).toBeCloseTo(50);
    expect(p.y).toBeCloseTo(50);
    const d = rect(0, 0, 100, 100, 'diamond');
    const q = outlinePoint(d, { x: 100, y: 100 }, 0);
    expect(q.x).toBeCloseTo(75);
    expect(q.y).toBeCloseTo(75);
  });
  it('a point is near a box’s outline on its lines, not in the middle or far outside', () => {
    const r = rect(0, 0, 100, 50);
    expect(nearOutline(r, { x: 3, y: 25 }, 6)).toBe(true);
    expect(nearOutline(r, { x: 50, y: -4 }, 6)).toBe(true);
    expect(nearOutline(r, { x: 50, y: 25 }, 6)).toBe(false);
    expect(nearOutline(r, { x: 50, y: 70 }, 6)).toBe(false);
    // (further in, given more room inside)
    expect(nearOutline(r, { x: 15, y: 25 }, 6, undefined, 20)).toBe(true);
    expect(nearOutline(r, { x: 50, y: 25 }, 6, undefined, 20)).toBe(false);
    // (smaller than the band: all of it is near)
    expect(nearOutline(rect(0, 0, 8, 8), { x: 4, y: 4 }, 6)).toBe(true);
  });
});

describe('attached lines', () => {
  const A = rect(0, 0), B = rect(300, 0);
  const l = lineShape({ x: 0, y: 0, to: A.id }, { x: 0, y: 0, to: B.id }, 'end');
  const find = lookupIn([A, B, l]);
  it('run between the outlines of the shapes they join', () => {
    const [a, b] = lineEnds(l, find);
    expect(a.x).toBeCloseTo(103);
    expect(a.y).toBeCloseTo(25);
    expect(b.x).toBeCloseTo(297);
  });
  it('follow a shape that moves', () => {
    const B2 = moved(B, 0, 200);
    const [, b] = lineEnds(l, lookupIn([A, B2, l]));
    expect(b.y).toBeLessThan(200);
    expect(b.y).toBeGreaterThan(190);
  });
  it('one end free: the other faces it', () => {
    const half = lineShape({ x: 0, y: 0, to: A.id }, { x: 50, y: 300 }, 'end');
    const [a] = lineEnds(half, lookupIn([A, half]));
    expect(a.y).toBeCloseTo(53);
  });
  it('let go of a deleted shape where they were drawn', () => {
    const [out] = detach([l], new Set([B.id]), find) as LineShape[];
    expect(out.b.to).toBeUndefined();
    expect(out.b.x).toBeCloseTo(297);
    expect(out.a.to).toBe(A.id);
  });
  it('copied together, stay together; copied alone, let go', () => {
    const [a2, b2, l2] = cloneShapes([A, B, l]);
    expect((l2 as LineShape).a.to).toBe(a2.id);
    expect((l2 as LineShape).b.to).toBe(b2.id);
    expect(a2.id).not.toBe(A.id);
    const [lone] = cloneShapes([l]);
    expect((lone as LineShape).a.to).toBeUndefined();
  });
  it('an end dropped on a box attaches to it, not to a line', () => {
    expect(attachTarget([A, B, l], { x: 320, y: 20 }, 4)?.id).toBe(B.id);
    expect(attachTarget([A, B, l], { x: 200, y: 25 }, 4)).toBeNull();
  });
});

describe('hitting', () => {
  const ink = inkShape([0, 0, 0.5, 50, 0, 0.5, 100, 0, 0.5], false);
  it('a stroke near its path, not beside it', () => {
    expect(hits(ink, { x: 60, y: 3 }, 4)).toBe(true);
    expect(hits(ink, { x: 60, y: 20 }, 4)).toBe(false);
  });
  it('a box anywhere inside, and just outside its outline', () => {
    const r = rect(0, 0);
    expect(hits(r, { x: 50, y: 25 }, 4)).toBe(true);
    expect(hits(r, { x: 103, y: 25 }, 4)).toBe(true);
    expect(hits(r, { x: 120, y: 25 }, 4)).toBe(false);
  });
  it('an ellipse not in its corners', () => {
    expect(hits(rect(0, 0, 100, 100, 'ellipse'), { x: 3, y: 3 }, 2)).toBe(false);
  });
  it('the topmost shape wins', () => {
    const a = rect(0, 0), b = rect(20, 10);
    expect(shapeAt([a, b], { x: 30, y: 20 }, 2)?.id).toBe(b.id);
  });
  it('a selection rectangle takes what lies wholly inside it', () => {
    const a = rect(0, 0, 10, 10), b = rect(50, 50, 100, 100);
    expect(shapesIn([a, b], { x: -5, y: -5, w: 60, h: 60 }).map((s) => s.id)).toEqual([a.id]);
  });
  it('the eraser takes strokes it crosses, and boxes by their outline', () => {
    const r = rect(200, 0, 100, 100);
    expect(erased([ink, r], { x: 50, y: -10 }, { x: 50, y: 10 }, 3).map((s) => s.id)).toEqual([ink.id]);
    // through the middle of an empty box: not erased; across its edge: erased
    expect(erased([r], { x: 240, y: 40 }, { x: 260, y: 60 }, 3)).toEqual([]);
    expect(erased([r], { x: 190, y: 50 }, { x: 210, y: 50 }, 3)).toHaveLength(1);
  });
  it('the eraser takes a stroke on a graph but never the graph, across its inside or its edge', () => {
    const g = rect(0, 0, 200, 100, 'plot'), s = inkShape([90, 40, 0.5, 110, 60, 0.5], true, {});
    expect(erased([{ ...g, label: '$y=x$' }, s], { x: 100, y: 30 }, { x: 100, y: 70 }, 3).map((x) => x.id)).toEqual([s.id]);
    expect(erased([g], { x: -10, y: 50 }, { x: 10, y: 50 }, 3)).toEqual([]);
  });
});

describe('moving and resizing', () => {
  it('moves every kind', () => {
    const ink = inkShape([0, 0, 0.3, 10, 10, 0.9], true);
    expect(moved(ink, 5, -5).pts).toEqual([5, -5, 0.3, 15, 5, 0.9]);
    expect(moved(rect(0, 0), 3, 4)).toMatchObject({ x: 3, y: 4 });
  });
  it('scales a selection into a new box', () => {
    const r = rect(10, 10, 10, 10);
    expect(scaled(r, { x: 0, y: 0, w: 100, h: 100 }, { x: 0, y: 0, w: 200, h: 50 })).toMatchObject({ x: 20, y: 5, w: 20, h: 5 });
  });
  it('bounds of a group', () => {
    expect(boundsOf([rect(0, 0, 10, 10), rect(50, 20, 10, 10)])).toEqual({ x: 0, y: 0, w: 60, h: 30 });
    expect(bounds(lineShape({ x: 5, y: 5 }, { x: 1, y: 9 }, 'none'))).toEqual({ x: 1, y: 5, w: 4, h: 4 });
  });
});

describe('strokes', () => {
  it('simplify keeps the ends and the corners, drops points on a straight run', () => {
    const pts = [0, 0, 0.5, 1, 0, 0.5, 2, 0, 0.5, 3, 0, 0.5, 3, 3, 0.5];
    expect(simplify(pts)).toEqual([0, 0, 0.5, 3, 0, 0.5, 3, 3, 0.5]);
  });
  it('simplify keeps a change of pressure', () => {
    const pts = [0, 0, 0.1, 1, 0, 0.9, 2, 0, 0.1];
    expect(simplify(pts)).toHaveLength(9);
  });
  it('paths for one, two and many points', () => {
    expect(smoothPath([{ x: 1, y: 1 }])).toMatch(/^M1,1/);
    expect(smoothPath([{ x: 0, y: 0 }, { x: 5, y: 5 }])).toBe('M0,0L5,5');
    expect(smoothPath([{ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 10, y: 0 }])).toContain('Q5,5');
  });
  it('a pen outline is a closed shape, a dot a circle', () => {
    expect(penOutline([0, 0, 0.5, 10, 0, 1, 20, 5, 0.2], 3)).toMatch(/^M.*Z$/);
    expect(penOutline([5, 5, 1], 4)).toMatch(/a.*a.*Z$/);
  });
});

describe('line labels', () => {
  it('sit in a box round the middle of the line as drawn', () => {
    const A = rect(0, 0), B = rect(300, 0);
    const l = lineShape({ x: 0, y: 0, to: A.id }, { x: 0, y: 0, to: B.id }, 'end');
    const b = lineLabelBox(l, lookupIn([A, B, l]), 100, 20);
    expect(b.x + b.w / 2).toBeCloseTo(200);
    expect(b.y + b.h / 2).toBeCloseTo(25);
    expect(labelled(l)).toBe(true);
    expect(labelled(inkShape([0, 0, 0.5], false))).toBe(false);
  });
});

describe('a lasso', () => {
  const sq = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
  it('knows inside from outside', () => {
    expect(inPolygon(sq, { x: 50, y: 50 })).toBe(true);
    expect(inPolygon(sq, { x: 150, y: 50 })).toBe(false);
  });
  it('takes what it mostly goes round, not what it only touches', () => {
    const inside = boxShape('rect', { x: 10, y: 10, w: 30, h: 30 });
    const half = boxShape('rect', { x: 80, y: 10, w: 60, h: 30 });
    const stroke = inkShape([20, 60, 0.5, 40, 70, 0.5, 60, 80, 0.5], false);
    const ln = lineShape({ x: 10, y: 90 }, { x: 90, y: 95 }, 'none');
    expect(shapesInLasso([inside, half, stroke, ln], sq).map((s) => s.id)).toEqual([inside.id, stroke.id, ln.id]);
    expect(shapesInLasso([inside], sq.slice(0, 2))).toEqual([]);
  });
});

describe('snapping and joints', () => {
  const l1 = lineShape({ x: 0, y: 0 }, { x: 100, y: 0 }, 'none');
  const l2 = lineShape({ x: 100, y: 0 }, { x: 100, y: 80 }, 'none');
  it('an end near another line\'s end goes onto it', () => {
    expect(snapEnd([l1], { x: 104, y: 3 }, 6, new Set())).toEqual({ p: { x: 100, y: 0 }, end: { x: 100, y: 0 } });
  });
  it('an end near the middle of a line goes onto it, and stays there as the line moves', () => {
    const s = snapEnd([l1], { x: 40, y: 4 }, 6, new Set())!;
    expect(s.end).toMatchObject({ x: 40, y: 0, to: l1.id, t: 0.4 });
    const l3 = lineShape(s.end, { x: 40, y: 60 }, 'none');
    const [a] = lineEnds(l3, lookupIn([moved(l1, 0, 20), l3]));
    expect(a).toEqual({ x: 40, y: 20 });
  });
  it('nothing near, or only the lines left out: no snap', () => {
    expect(snapEnd([l1], { x: 50, y: 30 }, 6, new Set())).toBeNull();
    expect(snapEnd([l1], { x: 100, y: 2 }, 6, new Set([l1.id]))).toBeNull();
  });
  it('lines meeting at a point are found there', () => {
    expect(endsAt([l1, l2], { x: 100, y: 0 })).toEqual([{ id: l1.id, end: 'b' }, { id: l2.id, end: 'a' }]);
  });
  it('a line moved takes the ends joined to it along, but not ends elsewhere', () => {
    const l4 = lineShape({ x: 300, y: 0 }, { x: 0, y: 0.5 }, 'none');
    const before = [l1, l2, l4];
    const after = before.map((s) => (s.id === l1.id ? moved(s, 0, 10) : s));
    const [out, changed] = keepJoined(before, after, new Set([l1.id]));
    expect((out[1] as LineShape).a).toEqual({ x: 100, y: 10 });
    expect((out[1] as LineShape).b).toEqual({ x: 100, y: 80 });
    expect(out[2]).toBe(l4);
    expect([...changed]).toEqual([l2.id]);
  });
  it('a moved shape snaps a corner to another\'s, not to where its own points were', () => {
    const a = rect(0, 0, 50, 50), b = rect(100, 0, 50, 50);
    expect(snapMove([a], [b], { x: 47, y: 2 }, 6, lookupIn([a, b])).d).toEqual({ x: 50, y: 0 });
    expect(snapMove([a], [b], { x: 20, y: 2 }, 6, lookupIn([a, b])).at).toBeNull();
    // (a line joined at its end: the joint isn't something to snap back to)
    expect(snapMove([l1], [l2], { x: 3, y: 0 }, 6, lookupIn([l1, l2])).d).toEqual({ x: 3, y: 0 });
  });
  it('a loop of lines resting on each other still has ends', () => {
    const p = lineShape({ x: 0, y: 0 }, { x: 10, y: 0 }, 'none'), q = lineShape({ x: 5, y: 0, to: p.id, t: 0.5 }, { x: 5, y: 10 }, 'none');
    p.a = { x: 0, y: 0, to: q.id, t: 1 };
    const [a] = lineEnds(p, lookupIn([p, q]));
    expect(Number.isFinite(a.x)).toBe(true);
    // (and nothing snaps onto a line that rests on the one being dragged)
    expect(snapEnd([q], { x: 5, y: 3 }, 6, new Set([p.id]))).toBeNull();
  });
});

describe('scratching out', () => {
  // a zigzag along y 0 to 60, from x 0 to 150: its passes, top to bottom and back
  const zig = Array.from({ length: 11 }, (_, i) => [i * 15, i % 2 ? 60 : 0]);
  const passes = zig.slice(1).map((p, i) => [zig[i][0], zig[i][1], 0.5, p[0], p[1], 0.5]);
  const ink = (pts: number[][]) => inkShape(pts.flatMap(([x, y]) => [x, y, 0.5]), true);
  it('takes a small stroke inside it, though no pass goes over it', () => {
    const tick = ink([[46, 34], [49, 38], [53, 32]]);
    expect(scratched([tick], passes, 6)).toHaveLength(1);
  });
  it('takes a word mostly under it, sticking out a little', () => {
    const word = ink(Array.from({ length: 30 }, (_, i) => [i * 6 - 10, 30 + Math.sin(i) * 8]));
    expect(scratched([word], passes, 6)).toHaveLength(1);
  });
  it('leaves a long line it only crosses, what is beside it, and a graph', () => {
    const long = lineShape({ x: -400, y: 30 }, { x: 500, y: 30 }, 'none');
    const beside = ink([[200, 10], [260, 40]]);
    const graph = boxShape('plot', { x: 20, y: 10, w: 60, h: 40 });
    expect(scratched([long, beside, graph], passes, 6)).toHaveLength(0);
  });
});
