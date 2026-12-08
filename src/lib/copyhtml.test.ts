import { describe, expect, it } from 'vitest';
import { blocksHtml, itemsHtml, mathML } from './copyhtml';
import { chars, math, type Item } from './model';
import { parseLatex } from './math/parse';

const f = (tex: string, display = false) => math(parseLatex(tex).row, display);
/** Characters with flags, as the editor reads them from markdown. */
const styled = (s: string, flags: Record<string, true>): Item[] => chars(s).map((c) => ({ ...c, ...flags }));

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

  it('puts a line going on in a list item in that item', () => {
    expect(blocksHtml([{ kind: 'li', items: chars('one') }, { kind: 'li', items: chars('more'), more: true }, { kind: 'li', items: chars('two') }])).toBe('<ul><li>one<br>more</li><li>two</li></ul>');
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
