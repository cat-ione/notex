import { describe, expect, it } from 'vitest';
import { deserialize } from './format';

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

  it('an image is only ever an image', () => {
    expect(open([{ kind: 'img', content: [], src: 'javascript:alert(1)' }]).blocks[0].src).toBeUndefined();
  });
});
