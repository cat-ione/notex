import { describe, expect, it } from 'vitest';
import { blocksHtml, itemsHtml, mathML } from './copyhtml';
import { chars, math, type Item } from './model';
import { parseLatex } from './math/parse';

const f = (tex: string, display = false) => math(parseLatex(tex).row, display);
/** Characters with flags, as the editor reads them from markdown. */
const styled = (s: string, flags: Record<string, true | string>): Item[] => chars(s).map((c) => ({ ...c, ...flags }));

describe('copying as HTML', () => {
  it('writes a formula as MathML, without the LaTeX beside it', () => {
    const m = mathML(f('x^2+1').root);
    expect(m).toMatch(/^<math xmlns="http:\/\/www.w3.org\/1998\/Math\/MathML">/);
    expect(m).toContain('<msup><mi>x</mi><mn>2</mn></msup>');
    expect(m).not.toContain('annotation');
    expect(mathML(f(String.raw`\int_0^1 x\,dx`).root, true)).toContain('display="block"');
  });

  it('keeps bold, italic and code, and leaves markdown markers out', () => {
    const items = [...chars('so '), ...styled('**', { m: true }), ...styled('big', { b: true }), ...styled('**', { m: true }), ...chars(' and '), ...styled('x<y', { c: true }), ...chars(' '), f('a_n')];
    expect(itemsHtml(items)).toMatch(/^so <b>big<\/b> and <code>x&lt;y<\/code> <math.*<\/math>$/);
  });

  it('keeps the text’s colour and a highlight’s colour', () => {
    const items = [...styled('red', { k: 'red' }), ...chars(' '), ...styled('lit', { h: true, hk: '#ffd54f' }), ...styled('own', { k: '#e8871e', b: true })];
    expect(itemsHtml(items)).toBe('<span style="color: #c92a2a">red</span> <mark style="background: #ffd54f">lit</mark><span style="color: #e8871e"><b>own</b></span>');
  });

  it('marks a line running right to left so', () => {
    expect(blocksHtml([{ kind: 'p', items: chars('שלום'), rtl: true }, { kind: 'li', items: chars('פריט'), rtl: true }, { kind: 'p', items: chars('hi') }])).toBe('<p dir="rtl">שלום</p><ul><li dir="rtl">פריט</li></ul><p>hi</p>');
  });

  it('puts a line going on in a list item in that item', () => {
    expect(blocksHtml([{ kind: 'li', items: chars('one') }, { kind: 'li', items: chars('more'), more: true }, { kind: 'li', items: chars('two') }])).toBe('<ul><li>one<br>more</li><li>two</li></ul>');
  });
  it('puts deeper items in a list inside the item above, with boxes to tick', () => {
    expect(
      blocksHtml([
        { kind: 'li', items: chars('a'), check: true },
        { kind: 'li', items: chars('b'), indent: 1, check: false },
        { kind: 'ol', items: chars('c'), indent: 1 },
        { kind: 'li', items: chars('d') },
      ]),
    ).toBe('<ul><li>☑ a<ul><li>☐ b</li></ul><ol><li>c</li></ol></li><li>d</li></ul>');
  });
  it('puts rows in a table, each column lined up as it is, and a picture over its caption', () => {
    expect(
      blocksHtml([
        { kind: 'tr', items: [], head: true, aligns: [null, 'center'], cells: [chars('x'), chars('y')] },
        { kind: 'tr', items: [], cells: [chars('1'), chars('2')] },
        { kind: 'img', items: chars('a graph'), src: 'data:image/png;base64,AA' },
      ]),
    ).toBe('<table border="1" style="border-collapse: collapse"><tr><th>x</th><th style="text-align: center">y</th></tr><tr><td>1</td><td style="text-align: center">2</td></tr></table><p><img src="data:image/png;base64,AA" alt=""></p><p>a graph</p>');
  });
  it('copies merged cells as one cell, the places they take in left out, and cells’ shading', () => {
    const one = { span: 1, down: 1, covered: false };
    expect(
      blocksHtml([
        { kind: 'tr', items: [], head: true, cells: [chars('x'), chars('y'), chars('')], looks: [one, { span: 2, down: 1, covered: false }, { ...one, covered: true }] },
        { kind: 'tr', items: [], cells: [chars('1'), chars('2'), chars('3')], looks: [{ span: 1, down: 2, covered: false, bg: '#ffd54f' }, one, one] },
        { kind: 'tr', items: [], cells: [chars(''), chars('5'), chars('6')], looks: [{ ...one, covered: true }, one, one] },
      ]),
    ).toBe('<table border="1" style="border-collapse: collapse"><tr><th>x</th><th colspan="2">y</th></tr><tr><td rowspan="2" style="background-color: #ffd54f">1</td><td>2</td><td>3</td></tr><tr><td>5</td><td>6</td></tr></table>');
  });
  it('puts list items next to each other in one list, and headings and paragraphs round them', () => {
    const html = blocksHtml([
      { kind: 'h2', items: chars('Limits') },
      { kind: 'li', items: chars('one') },
      { kind: 'li', items: chars('two') },
      { kind: 'ol', items: chars('first') },
      { kind: 'p', items: [...chars('and '), f('n')] },
    ]);
    expect(html).toMatch(/^<h2>Limits<\/h2><ul><li>one<\/li><li>two<\/li><\/ul><ol><li>first<\/li><\/ol><p>and <math.*<\/math><\/p>$/);
  });
});
