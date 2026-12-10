import { describe, expect, it } from 'vitest';
import { byLine } from './geom';
import { MARK_KINDS, besideBrace, followLines, lineIds, markGeo, spread } from './marks';
import { block, chars, type Block } from './model';

const r = (x: number, y: number, w = 10, h = 16) => ({ x, y, w, h });

describe('byLine', () => {
  it('groups rects on the same visual line', () => {
    const lines = byLine([r(0, 0), r(12, 1), r(0, 30), r(24, 0, 10, 20)]);
    expect(lines).toEqual([{ x: 0, y: 0, w: 34, h: 20 }, { x: 0, y: 30, w: 10, h: 16 }]);
  });
});

describe('markGeo', () => {
  it('produces a path for every kind', () => {
    for (const k of MARK_KINDS) expect(markGeo(k, [r(10, 10, 50)])?.d).toMatch(/^M/);
  });

  it('line-based marks get one segment per line, shapes enclose everything', () => {
    const lines = [r(100, 0, 200), r(0, 30, 80)];
    expect(markGeo('underline', lines)!.d.match(/M/g)).toHaveLength(2);
    expect(markGeo('highlight', lines)!.d.match(/M/g)).toHaveLength(2);
    expect(markGeo('box', lines)!.d.match(/M/g)).toHaveLength(1);
  });

  it('a circle encloses the corners of its target', () => {
    const t = r(0, 0, 120, 20);
    const m = /A([\d.]+),([\d.]+)/.exec(markGeo('circle', [t])!.d)!;
    const [rx, ry] = [+m[1], +m[2]];
    expect((t.w / 2) ** 2 / rx ** 2 + (t.h / 2) ** 2 / ry ** 2).toBeLessThanOrEqual(1);
  });

  it('puts brace and underline notes below, others above', () => {
    expect(markGeo('brace', [r(0, 0, 50)])!.label.below).toBe(true);
    expect(markGeo('circle', [r(0, 0, 50)])!.label.below).toBe(false);
  });

  it('a bare note has its note right under what it is on, on the last of its lines, and only an outline of the text (shown when selected)', () => {
    const lines = [r(100, 0, 200), r(0, 30, 80)];
    const g = markGeo('note', lines)!;
    expect(g.label).toMatchObject({ x: 40, below: true });
    expect(g.label.y).toBeGreaterThan(46);
    expect(g.label.y).toBeLessThan(62);
    expect(g.filled).toBe(false);
    expect(g.outline).toBeUndefined();
    expect(g.bounds).toEqual({ x: 0, y: 0, w: 300, h: 46 });
  });
});

describe('arrows to outlined targets', () => {
  it('end on the circle, not on the text inside it', async () => {
    const { arrowGeo } = await import('./arrows');
    const text = r(200, 0, 40, 16);
    const circle = markGeo('circle', [text])!.outline!;
    const g = arrowGeo(r(0, 0), text, 0, { to: circle })!;
    const end = g.d.split(' ').pop()!.split(',').map(Number);
    const plain = arrowGeo(r(0, 0), text, 0)!.d.split(' ').pop()!.split(',').map(Number);
    expect(end[0]).toBeLessThan(plain[0] - 4);
    // on the (padded) ellipse
    const o = { cx: circle.r.x + circle.r.w / 2, cy: circle.r.y + circle.r.h / 2, rx: circle.r.w / 2 + 2, ry: circle.r.h / 2 + 2 };
    expect(((end[0] - o.cx) / o.rx) ** 2 + ((end[1] - o.cy) / o.ry) ** 2).toBeCloseTo(1, 1);
  });
});

describe('spread', () => {
  it('leaves boxes that fit alone', () => {
    expect(spread([{ x: 0, w: 20 }, { x: 100, w: 20 }])).toEqual({ x: [0, 100], groups: [[0], [1]] });
  });

  it('pushes overlapping boxes apart around their average', () => {
    const { x, groups } = spread([{ x: 50, w: 60 }, { x: 60, w: 60 }], 8);
    expect(groups).toEqual([[0, 1]]);
    expect(x[1] - x[0]).toBe(68);
    expect((x[0] + x[1]) / 2).toBe(55);
  });

  it('keeps reading order and cascades merges', () => {
    const { x, groups } = spread([{ x: 30, w: 40 }, { x: 0, w: 40 }, { x: 60, w: 40 }], 0);
    expect(groups).toEqual([[1, 0, 2]]);
    expect(x[1]).toBeLessThan(x[0]);
    expect(x[0]).toBeLessThan(x[2]);
  });
});

describe('a brace beside its lines', () => {
  const t = r(100, 0, 200, 60), size = (w: number) => (w < 80 ? { w: 50, h: 30 } : { w: 80, h: 15 });
  const o = { obstacles: [t], lo: 0, hi: 600 };

  it('stands next to them, its note at the tip', () => {
    const g = besideBrace('rightbrace', t, { ...o, size });
    expect(g.r).toEqual(t);
    expect(g.note!.box.x).toBeGreaterThan(300);
    expect(g.note!.box.y + 7.5).toBe(30);
  });

  it('goes past what else is on the lines, not past what is under them', () => {
    expect(besideBrace('rightbrace', t, { ...o, obstacles: [t, r(304, 0, 50), r(300, 80, 250)] }).r.w).toBe(254);
    // (a wide enough gap is used)
    expect(besideBrace('rightbrace', t, { ...o, obstacles: [t, r(340, 0, 50)] }).r.w).toBe(200);
  });

  it('a left one is its mirror image', () => {
    const g = besideBrace('leftbrace', t, { ...o, obstacles: [t, r(60, 0, 36)], lo: -200, size });
    expect([g.r.x, g.r.w]).toEqual([60, 240]);
    expect(g.note!.box.x + g.note!.box.w).toBeLessThan(60);
  });

  it('puts the note under the brace when there is no room beside it', () => {
    const g = besideBrace('rightbrace', t, { ...o, hi: 330, size });
    expect(g.note!.box.y).toBeGreaterThan(60);
    expect(g.note!.box.x + g.note!.box.w).toBeLessThanOrEqual(330);
  });
});

describe('the lines a brace is beside, as they are edited', () => {
  const ids = (b: Block) => new Set([b.id, ...b.items.map((i) => i.id)]);
  const line = (t: string) => block(chars(t));
  const on = (at: string[], blocks: Block[]) => blocks.map((b) => (at.includes(b.id) ? 'all' : b.items.some((i) => at.includes(i.id)) ? 'part' : ''));

  it('a line is its block and its ends, without the spaces; a blank one is nothing', () => {
    const b = line(' ab c ');
    expect(lineIds(b)).toEqual([b.id, b.items[1].id, b.items[4].id]);
    expect(lineIds(line('  '))).toEqual([]);
  });

  it('keeps up with a line typed longer', () => {
    const a = line('one'), at = lineIds(a);
    a.items.push(...chars(' more'));
    expect(followLines(at, [a], ids)).toEqual(lineIds(a));
  });

  it('a split line is braced on both halves, and one pushed down by enter only where its text is', () => {
    const a = line('one two'), after = line('after'), at = lineIds(a);
    const half = block(a.items.splice(3));
    expect(on(followLines(at, [a, half, after], ids), [a, half, after])).toEqual(['all', 'all', '']);
    const b = line('text'), was = lineIds(b), down = block(b.items.splice(0));
    expect(on(followLines(was, [b, down], ids), [b, down])).toEqual(['', 'all']);
  });

  it('a line joined to one that is not braced keeps its own part, and is whole again once split off', () => {
    const x = line('x'), a = line('one'), b = line('two');
    const at = [...lineIds(a), ...lineIds(b)], n = x.items.length;
    x.items.push(...a.items);
    const joined = followLines(at, [x, b], ids);
    expect(on(joined, [x, b])).toEqual(['part', 'all']);
    const back = block(x.items.splice(n));
    expect(on(followLines(joined, [x, back, b], ids), [x, back, b])).toEqual(['', 'all', 'all']);
  });

  it('a line cleared to be typed again is still braced', () => {
    const a = line('one'), b = line('two'), at = [...lineIds(a), ...lineIds(b)];
    b.items = [];
    const cleared = followLines(at, [a, b], ids);
    b.items = chars('new');
    expect(followLines(cleared, [a, b], ids)).toEqual([...lineIds(a), ...lineIds(b)]);
  });
});
