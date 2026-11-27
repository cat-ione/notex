import { describe, expect, it } from 'vitest';
import { block, chars, cmd, math, numberLabels, plainCopy, sym, type Block, type BoxKind } from './model';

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

describe('numberLabels', () => {
  const eq = () => Object.assign(math([sym('E')], true), { num: true as const });
  const boxed = (k: BoxKind, id: string): Block => ({ ...block(chars('So.')), box: { k, id } });
  const H = (t: string) => block(chars('# ' + t), 'h1');
  const names = (blocks: Block[], within: boolean) => [...numberLabels(blocks, within).values()];
  const note = () => [block([eq()]), H('A'), block([eq()]), boxed('theorem', 't1'), boxed('theorem', 't1'), boxed('definition', 'd1'), block(chars('## sub'), 'h2'), block([eq()]), H('B'), block([eq()]), boxed('lemma', 'l1')];

  it('counts formulas, and boxes together, through the note', () => {
    expect(names(note(), false)).toEqual(['(1)', '(2)', 'Theorem 1', 'Definition 2', '(3)', '(4)', 'Lemma 3']);
  });
  it('within headings, starts again at each # heading and puts its number first (plain before the first)', () => {
    expect(names(note(), true)).toEqual(['(1)', '(1.1)', 'Theorem 1.1', 'Definition 1.2', '(1.2)', '(2.1)', 'Lemma 2.1']);
  });
  it('leaves out unnumbered formulas and boxes', () => {
    expect(names([block([math([sym('x')], true)]), boxed('proof', 'p'), boxed('remark', 'r')], true)).toEqual([]);
  });
});
