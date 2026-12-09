import { describe, expect, it } from 'vitest';
import { appendItems, block, charWith, chars, cmd, math, plainCopy, setItem, spliceItems, sym, type Char } from './model';

describe('plainCopy', () => {
  it('copies a block deeply, sharing nothing with it', () => {
    const blk = { ...block([...chars('ab'), math([sym('x'), cmd('frac', [[sym('1')], [sym('2')]])])]), box: { k: 'theorem' as const, id: 'x' }, check: false };
    (blk.items[0] as { b?: true }).b = true;
    const c = plainCopy(blk);
    expect(c).toEqual(blk);
    expect(c).not.toBe(blk);
    expect(c.items).not.toBe(blk.items);
    expect(c.items[0]).not.toBe(blk.items[0]);
    expect(c.box).not.toBe(blk.box);
    c.items.pop();
    expect(blk.items).toHaveLength(3);
  });

  it('keeps fields set to undefined (JSON would drop them) and plain values as they are', () => {
    expect(plainCopy({ a: undefined, b: [1, null, 'x'] })).toEqual({ a: undefined, b: [1, null, 'x'] });
    expect(plainCopy(null)).toBe(null);
    expect(plainCopy('s')).toBe('s');
  });
});

describe('changing items', () => {
  it("splices, appends and sets a block's items", () => {
    const blk = block(chars('abc'));
    expect(spliceItems(blk, 1, 1, chars('XY')).map((c) => (c as Char).ch)).toEqual(['b']);
    appendItems(blk, chars('!'));
    setItem(blk, 0, charWith(blk.items[0] as Char, { b: true }));
    expect(blk.items.map((c) => (c as Char).ch).join('')).toBe('aXYc!');
    expect((blk.items[0] as Char).b).toBe(true);
    expect(spliceItems(blk, 3, Infinity).length).toBe(2);
  });

  it('copies a character with fields set and others taken out, keeping its id', () => {
    const c: Char = { t: 'c', id: 'q', ch: 'x', b: true, k: 'red' };
    const d = charWith(c, { b: undefined, i: true, k: undefined });
    expect(d).toEqual({ t: 'c', id: 'q', ch: 'x', i: true });
    expect('b' in d || 'k' in d).toBe(false);
    expect(c).toEqual({ t: 'c', id: 'q', ch: 'x', b: true, k: 'red' });
  });
});
