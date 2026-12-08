import { describe, expect, test } from 'vitest';
import { linesFor, takeLines } from './clip';
import { block, chars, math, sym, type Block, type Doc } from './model';

const li = (s: string, more: Partial<Block> = {}) => Object.assign(block(chars(s), 'li'), more);
const doc = (...blocks: Block[]): Doc => ({ blocks, arrows: [], marks: [] });
const all = (d: Doc) => ({ s: { b: 0, o: 0 }, e: { b: d.blocks.length - 1, o: d.blocks.at(-1)!.items.length } });
const arrow = (from: string, to: string) => ({ id: 'arrow1', from: [from], to: [to], bend: 0, head: 'end' as const, dash: false, boxed: false, label: '' });

describe('lines copied and cut', () => {
  test('keep their ticks and depth', () => {
    const d = doc(li('one', { check: true }), li('two', { indent: 1 }));
    expect(takeLines(d, all(d), '', false)!.lines).toMatchObject([{ kind: 'li', check: true }, { kind: 'li', indent: 1 }]);
  });

  test('cut, they keep the ids others point at; pasted again, they get new ones', () => {
    const f = math([sym('x')], true), d = doc(block(chars('a')), block([f]));
    const clip = takeLines(d, all(d), '', true)!;
    expect(linesFor(doc(block()), clip).lines[1].items[0].id).toBe(f.id);
    expect(linesFor(d, clip).lines[1].items[0].id).not.toBe(f.id);
  });

  test('copied, a reference to a formula copied with it is to the copy', () => {
    const f = math([sym('x')], true), ref = math([{ ...sym('(1)'), ref: f.id } as any]), d = doc(block([f]), block([ref]));
    const [a, b] = linesFor(d, takeLines(d, all(d), '', false)!).lines;
    expect((b.items[0] as any).root[0].ref).toBe(a.items[0].id);
    expect(a.items[0].id).not.toBe(f.id);
  });

  test('an arrow between copied lines is copied; one to somewhere else only comes back with a cut line, once', () => {
    const d = doc(block(chars('a')), block(chars('b')), block(chars('c')));
    const [a, b, c] = d.blocks.map((x) => x.items[0].id);
    d.arrows = [arrow(a, b)];
    const two = { s: { b: 0, o: 0 }, e: { b: 1, o: 1 } };
    const copied = linesFor(d, takeLines(d, two, '', false)!);
    expect(copied.arrows).toMatchObject([{ from: [copied.lines[0].items[0].id], to: [copied.lines[1].items[0].id] }]);
    d.arrows = [arrow(b, c)];
    expect(takeLines(d, two, '', false)!.arrows).toEqual([]);
    const cut = takeLines(d, two, '', true)!;
    expect(linesFor(doc(d.blocks[2]), cut).arrows).toHaveLength(1);
    expect(linesFor(d, cut).arrows).toHaveLength(0);
  });

  test('part of a box is only its text, all of it is the box', () => {
    const box = { k: 'theorem' as const, id: 'box1' }, d = doc(li('a', { box }), li('b', { box }), block(chars('c')));
    expect(takeLines(d, { s: { b: 1, o: 0 }, e: { b: 2, o: 1 } }, '', false)!.lines[0].box).toBeUndefined();
    expect(takeLines(d, { s: { b: 0, o: 0 }, e: { b: 1, o: 1 } }, '', false)!.lines[0].box).toEqual(box);
  });

  test('text that happens to be an id stays text', () => {
    const b = block(chars('x')), d = doc(b, block(chars('y')));
    (b.items[0] as any).ch = b.items[0].id;
    expect((linesFor(d, takeLines(d, all(d), '', false)!).lines[0].items[0] as any).ch).toBe(b.items[0].id);
  });
});
