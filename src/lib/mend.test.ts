import { describe, expect, it } from 'vitest';
import { deserialize, serialize } from './format';
import { block, chars } from './model';

const open = (blocks: unknown, more: object = {}) => deserialize(JSON.stringify({ format: 'notex', version: 3, blocks, arrows: [], ...more }));

describe('a note file put right as it’s read', () => {
  it('a file with no lines has one to type on', () => {
    expect(open([]).blocks).toHaveLength(1);
  });

  it('two formulas with one id get one each, and a formula that isn’t one is empty', () => {
    const [a, b, c] = open([{ kind: 'p', content: [{ m: [], id: 'm1' }, { m: [], id: 'm1' }, { m: null, id: 'm2' }] }]).blocks[0].items;
    expect(a.id).toBe('m1');
    expect(b.id).not.toBe('m1');
    expect(c).toMatchObject({ id: 'm2', root: [] });
  });

  it('a grid has a column at least, and an unknown command is what’s in it', () => {
    const m = [{ k: 'cmd', id: 'a', name: 'pmatrix', slots: [[], []], cols: 0 }, { k: 'cmd', id: 'b', name: 'constructor', slots: [[{ k: 'sym', id: 'c', v: 'x' }]] }];
    const it0 = open([{ kind: 'p', content: [{ m, id: 'm1' }] }]).blocks[0].items[0];
    expect(it0).toMatchObject({ root: [{ name: 'pmatrix', cols: 1 }, { k: 'sym', v: 'x' }] });
  });

  it('a shape’s colour is one of the inks, its opacity a number, and one with no place isn’t drawn', () => {
    const shapes = [
      { id: 's', k: 'plot', x: 0, y: 0, w: 9, h: 9, color: 'red);x:y(', colors: ['red', '"'], opacity: '1"/>' },
      { id: 't', k: 'rect', x: 'a', y: 0, w: 9, h: 9 },
      null,
    ];
    const got = open([{ kind: 'diagram', content: [], shapes }]).blocks[0].shapes!;
    expect(got).toHaveLength(1);
    expect(got[0]).not.toHaveProperty('color');
    expect(got[0]).not.toHaveProperty('opacity');
    expect(got[0]).toMatchObject({ colors: ['red', null] });
  });

  it('a line’s marks are ones it can have, and its dashes dashed or dotted', () => {
    const shapes = [
      { id: 'l', k: 'line', a: { x: 0, y: 0 }, b: { x: 9, y: 9 }, head: 'end', tail: 'bar', tip: '<script>', mid: 'none', dash: 'wavy' },
      { id: 'm', k: 'line', a: { x: 0, y: 0 }, b: { x: 9, y: 9 }, head: 'end', tip: 'none', mid: 'dot', dash: 'dot' },
    ];
    const [l, m] = open([{ kind: 'diagram', content: [], shapes }]).blocks[0].shapes!;
    expect(l).toMatchObject({ tail: 'bar' });
    expect(l).not.toHaveProperty('tip');
    expect(l).not.toHaveProperty('mid');
    expect(l).not.toHaveProperty('dash');
    expect(m).toMatchObject({ tip: 'none', mid: 'dot', dash: 'dot' });
  });

  it('a numbered item’s own number is kept when saved, and only a whole number from 1', () => {
    const kept = deserialize(serialize({ blocks: [Object.assign(block(chars('x'), 'ol'), { start: 5 })], arrows: [], marks: [] }));
    expect(kept.blocks[0].start).toBe(5);
    const bad = open([{ kind: 'ol', content: [], start: 0 }, { kind: 'ol', content: [], start: 'x' }, { kind: 'p', content: [], start: 3 }]);
    expect(bad.blocks.map((b) => b.start)).toEqual([undefined, undefined, undefined]);
  });

  it('a formula’s grid lines are numbers, and an array’s columns only letters', () => {
    const m = { k: 'cmd', id: 'm', name: 'array', cols: 2, align: 'c}x{l', vlines: [0, 'x', -1], hlines: 'all', slots: [[], [], [], []] };
    const doc = open([{ kind: 'p', content: [{ m: [m], id: 'f' }] }]);
    const node = (doc.blocks[0].items.find((it) => it.t === 'm') as { root: Record<string, unknown>[] }).root[0];
    expect(node).toMatchObject({ align: 'cl', vlines: [0] });
    expect(node).not.toHaveProperty('hlines');
  });

  it('a polygon’s own corners are points, three or more; a stroke’s points are left as they are', () => {
    const shapes = [
      { id: 'p', k: 'polygon', x: 0, y: 0, w: 9, h: 9, pts: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 'a', y: 1 }, { x: 0.5, y: 1 }] },
      { id: 'q', k: 'polygon', x: 0, y: 0, w: 9, h: 9, pts: [{ x: 0, y: 0 }, { x: 1, y: 0 }] },
      { id: 'i', k: 'ink', pts: [1, 2, 0.5, 3, 4, 0.5] },
    ];
    const [p, q, i] = open([{ kind: 'diagram', content: [], shapes }]).blocks[0].shapes!;
    expect((p as { pts: object[] }).pts).toHaveLength(3);
    expect(q).not.toHaveProperty('pts');
    expect(i).toMatchObject({ pts: [1, 2, 0.5, 3, 4, 0.5] });
  });

  it('a shape is turned by a number of degrees, a graph not at all, and its group is a name', () => {
    const shapes = [
      { id: 'a', k: 'rect', x: 0, y: 0, w: 9, h: 9, rot: 30, group: 'g' },
      { id: 'b', k: 'rect', x: 0, y: 0, w: 9, h: 9, rot: 'lots', group: 7 },
      { id: 'c', k: 'plot', x: 0, y: 0, w: 9, h: 9, rot: 30 },
    ];
    const [a, b, c] = open([{ kind: 'diagram', content: [], shapes }]).blocks[0].shapes!;
    expect(a).toMatchObject({ rot: 30, group: 'g' });
    expect(b).not.toHaveProperty('rot');
    expect(b).not.toHaveProperty('group');
    expect(c).not.toHaveProperty('rot');
  });

  it('a line’s bend points are points, and a line with none has no list of them', () => {
    const shapes = [
      { id: 'l', k: 'line', a: { x: 0, y: 0 }, b: { x: 9, y: 9 }, head: 'end', via: [{ x: 9, y: 0, extra: 1 }, { x: 'a', y: 2 }, null] },
      { id: 'm', k: 'line', a: { x: 0, y: 0 }, b: { x: 9, y: 9 }, head: 'end', via: [] },
      { id: 'n', k: 'line', a: { x: 0, y: 0 }, b: { x: 9, y: 9 }, head: 'end', via: 'here' },
    ];
    const [l, m, n] = open([{ kind: 'diagram', content: [], shapes }]).blocks[0].shapes!;
    expect(l).toMatchObject({ via: [{ x: 9, y: 0 }] });
    expect((l as { via: object[] }).via[0]).not.toHaveProperty('extra');
    expect(m).not.toHaveProperty('via');
    expect(n).not.toHaveProperty('via');
  });

  it('an image is only ever an image', () => {
    expect(open([{ kind: 'img', content: [], src: 'javascript:alert(1)' }]).blocks[0].src).toBeUndefined();
    expect(open([{ kind: 'img', content: [], src: 'data:text/html,<b>' }]).blocks[0].src).toBeUndefined();
  });
  it('an image whose address is a file’s beside the note keeps it (not loaded)', () => {
    expect(open([{ kind: 'img', content: [], src: 'figs/one.png' }]).blocks[0].src).toBe('figs/one.png');
  });
});

describe('what’s drawn on the note, in its file', () => {
  it('is kept on a character of the text and on a line; a place the file doesn’t have is its first line', () => {
    const b = block(chars('hello')), c = block(chars('there'));
    const pts = [1, 2, 0.5, 3, 4, 0.5];
    const ink = [b.items[2].id, c.id, b.id].map((at, k) => ({ id: `s${k}`, k: 'ink' as const, at, pts }));
    const back = deserialize(serialize({ blocks: [b, c], arrows: [], marks: [], ink }).replace(/"b0"/, '"b9"'));
    expect(back.ink?.map((s) => s.at)).toEqual([back.blocks[0].items[2].id, back.blocks[1].id, back.blocks[0].id]);
    expect(back.ink?.map((s) => (s as { pts: number[] }).pts)).toEqual([pts, pts, pts]);
  });
});
