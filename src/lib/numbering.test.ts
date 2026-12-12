import { describe, expect, it } from 'vitest';
import { block, chars, math, sym, type Block, type BoxKind, type ListMarker } from './model';
import { headingNumbers, isTableCaption, listLabel, listLabels, numberLabels, parseMarker } from './numbering';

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
  it('numbers figures with a caption and tables with one through the note, and headings as sections, when asked', () => {
    const img = (cap: string) => Object.assign(block(chars(cap), 'img'), { src: 'data:image/png;base64,AA' });
    const row = (t: string) => block(chars(t), 'tr');
    const blocks = [H('A'), img('a cat'), img(''), row('|a|'), block(chars('Table: sizes')), block(chars('Table: not one (no table next to it)')), block(chars('Table: data')), row('|b|'), block(chars('## sub'), 'h2'), block([], 'diagram')];
    blocks[9].items = chars('a graph');
    const all = numberLabels(blocks, false, { figures: true, sections: true });
    expect(blocks.map((b) => all.get(b.id) ?? '-')).toEqual(['Section 1', 'Figure 1', '-', '-', 'Table 1', '-', 'Table 2', '-', 'Section 1.1', 'Figure 2']);
    // (without being asked: none of them)
    expect(blocks.some((b) => numberLabels(blocks).has(b.id))).toBe(false);
    // (a caption only with its capital T and colon)
    expect(isTableCaption([row('|a|'), block(chars('table: x'))], 1)).toBe(false);
    expect(isTableCaption([row('|a|'), block(chars('Table:x'))], 1)).toBe(true);
  });
  it('calls a formula with a tag of its own by it, and it takes no number', () => {
    const tagged = (tag: string) => Object.assign(math([sym('F')], true), { tag });
    expect(names([block([eq()]), block([tagged('1a')]), block([eq()]), block([tagged('*')])], false)).toEqual(['(1)', '(1a)', '(2)', '(*)']);
    // (an inline formula has no tag to show)
    expect(names([block([Object.assign(math([sym('F')]), { tag: 'x' })])], false)).toEqual([]);
  });
  it('leaves out unnumbered formulas and boxes', () => {
    expect(names([block([math([sym('x')], true)]), boxed('proof', 'p'), boxed('remark', 'r')], true)).toEqual([]);
  });
});

describe('headingNumbers', () => {
  const h = (level: 1 | 2 | 3, t: string) => block(chars('#'.repeat(level) + ' ' + t), `h${level}`);
  const nums = (blocks: Block[]) => blocks.map((b) => headingNumbers(blocks).get(b.id) ?? '-');

  it('numbers each level within the one above: 1, 1.1, 1.1.1, 2', () => {
    expect(nums([h(1, 'A'), h(2, 'a'), h(3, 'x'), h(3, 'y'), h(2, 'b'), h(1, 'B'), h(3, 'z')])).toEqual(['1', '1.1', '1.1.1', '1.1.2', '1.2', '2', '2.0.1']);
  });
  it('leaves a heading with {-} or {.unnumbered} out, and it counts for nothing', () => {
    expect(nums([h(1, 'Intro {-}'), h(1, 'A'), h(2, 'Aside {.unnumbered}'), h(2, 'a'), block(chars('text'))])).toEqual(['-', '1', '-', '1.1', '-']);
  });
  it('a deeper heading before any above it starts at 1, not 0.1', () => {
    expect(nums([h(2, 'a'), h(2, 'b'), h(3, 'x')])).toEqual(['1', '2', '2.1']);
  });
});

describe('numberLabels and unnumbered headings', () => {
  it('a # heading with {-} starts no section: numbers within headings go on from the one before', () => {
    const eq = () => Object.assign(math([sym('E')], true), { num: true as const });
    const blocks = [block(chars('# A'), 'h1'), block([eq()]), block(chars('# Aside {-}'), 'h1'), block([eq()]), block(chars('# B'), 'h1'), block([eq()])];
    expect([...numberLabels(blocks, true).values()]).toEqual(['(1.1)', '(1.2)', '(2.1)']);
  });
});

describe('numbered list items', () => {
  const ol = (marker?: ListMarker, indent = 0): Block => ({ ...block(chars('x'), 'ol'), ...(marker ? { marker } : {}), ...(indent ? { indent } : {}) });
  it('number in their style: 3., c), (c), iv., (iv), and on past z as aa', () => {
    expect([listLabel(3), listLabel(3, 'a)'), listLabel(3, '(a)'), listLabel(4, 'i.'), listLabel(4, '(i)'), listLabel(27, 'a.'), listLabel(14, 'i)')]).toEqual(['3.', 'c)', '(c)', 'iv.', '(iv)', 'aa.', 'xiv)']);
  });
  it('count on at their depth: 1. then a) b) under it, 2. after; another style at a depth starts again', () => {
    const blocks = [ol(), ol('a)', 1), ol('a)', 1), ol(), ol('(i)', 1), ol('a)', 1), block(chars('p')), ol('a)')];
    expect(listLabels(blocks)).toEqual(['1.', 'a)', 'b)', '2.', '(i)', 'a)', undefined, 'a)']);
  });
  it('numbered with their levels together, each with the numbers of the items it’s in: 1., 1.1., 1.1.1., 1.2., 2.', () => {
    const blocks = [ol('1.1.'), ol('1.1.', 1), ol('1.1.', 2), ol('1.1.', 1), ol('1.1.'), block(chars('p')), ol('1.1.')];
    expect(listLabels(blocks)).toEqual(['1.', '1.1.', '1.1.1.', '1.2.', '2.', undefined, '1.']);
    // (under a bullet: the numbered levels only)
    const mixed = [block(chars('b'), 'li'), ol('1.1.', 1), ol('1.1.', 1)];
    expect(listLabels(mixed)).toEqual([undefined, '1.', '2.']);
  });
  it('an item with a number of its own starts the count again from it, in its style', () => {
    const blocks = [ol(), ol(), { ...ol(), start: 1 }, ol(), { ...ol('a)'), start: 4 }, ol('a)')];
    expect(listLabels(blocks)).toEqual(['1.', '2.', '1.', '2.', 'd)', 'e)']);
  });
  it('pasted, a list starting past 1, or going back to 1, keeps its numbers', async () => {
    const { parsePaste } = await import('./paste');
    const got = parsePaste('5. five\n6. six\n1. one\n2. two\n');
    expect(got.map((p) => p.start)).toEqual([5, undefined, 1, undefined]);
    const blocks = got.map((p) => Object.assign(block(p.items, p.kind), p.start ? { start: p.start } : {}));
    expect(listLabels(blocks)).toEqual(['5.', '6.', '1.', '2.']);
  });
  it('read a marker as typed: letters, Roman numerals, numbers', () => {
    expect(parseMarker('a)')).toEqual({ marker: 'a)', n: 1 });
    expect(parseMarker('(b)')).toEqual({ marker: '(a)', n: 2 });
    expect(parseMarker('i.')).toEqual({ marker: 'i.', n: 1 });
    expect(parseMarker('(iv)')).toEqual({ marker: '(i)', n: 4 });
    expect(parseMarker('3.')).toEqual({ marker: undefined, n: 3 });
    expect(parseMarker('1)')).toEqual({ marker: '1)', n: 1 });
  });
  it('an i after h is a letter, a single v or x a letter unless after Roman numerals; words are not markers', () => {
    expect(parseMarker('i)', 'a)')).toEqual({ marker: 'a)', n: 9 });
    expect(parseMarker('v.')).toEqual({ marker: 'a.', n: 22 });
    expect(parseMarker('v.', 'i.')).toEqual({ marker: 'i.', n: 5 });
    expect([parseMarker('ok.'), parseMarker('mix.'), parseMarker('(a.'), parseMarker('(1)')]).toEqual([null, null, null, null]);
  });
});

describe('problems and exercises', () => {
  const boxed = (k: BoxKind, id: string, t = 'So.'): Block => ({ ...block(chars(t)), box: { k, id } });
  const names = (blocks: Block[], within = false) => [...numberLabels(blocks, within).values()];
  it('count on their own, each kind by itself, however many theorems', () => {
    expect(names([boxed('theorem', 't1'), boxed('problem', 'p1'), boxed('lemma', 'l1'), boxed('problem', 'p2'), boxed('exercise', 'e1')])).toEqual(['Theorem 1', 'Problem 1', 'Lemma 2', 'Problem 2', 'Exercise 1']);
  });
  it('take the number given first, (4.12); after a whole number, the next counts on from it', () => {
    expect(names([boxed('problem', 'a', '(4.12) Show it.'), boxed('problem', 'b', '(7) Then this.'), boxed('problem', 'c'), boxed('exercise', 'd', '(2b) And.')])).toEqual(['Problem 4.12', 'Problem 7', 'Problem 8', 'Exercise 2b']);
  });
  it('a theorem’s name in brackets is no number', () => {
    expect(names([boxed('theorem', 't', '(Fermat) No.'), boxed('theorem', 'u', '(3) No.')])).toEqual(['Theorem 1', 'Theorem 2']);
  });
  it('within headings: counted again in each, a given number as given', () => {
    const blocks = [block(chars('# A'), 'h1'), boxed('problem', 'a'), boxed('problem', 'b', '(9) x'), boxed('problem', 'c'), block(chars('# B'), 'h1'), boxed('problem', 'd')];
    expect(names(blocks, true)).toEqual(['Problem 1.1', 'Problem 9', 'Problem 1.10', 'Problem 2.1']);
  });
});

describe('theorems’ numbers with something before or after them', () => {
  it('are Theorem A.1′, Lemma A.2′, and a problem counted on its own Problem A.1′', () => {
    const thm = (k: 'theorem' | 'lemma' | 'problem', text = 'x') => Object.assign(block(chars(text)), { box: { k, id: `${k}-${text}` } });
    const blocks = [thm('theorem'), thm('lemma'), thm('problem', 'y')];
    const labels = numberLabels(blocks, false, { prefix: 'A.', suffix: '′' });
    expect([...labels.values()]).toEqual(['Theorem A.1′', 'Lemma A.2′', 'Problem A.1′']);
  });
});
