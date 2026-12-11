import { describe, expect, it } from 'vitest';
import { docToMarkdown, markdownToDoc } from './mdfile';
import { block, chars, math, sym, type Doc } from './model';
import { toLatex } from './math/latex';
import { structureTables } from './tables';

const doc = (blocks: Doc['blocks']): Doc => ({ blocks, arrows: [], marks: [] });
const md = (d: Doc) => docToMarkdown(d).text;
/** Each block as kind: text (formulas as $…$). */
const shape = (d: Doc) =>
  d.blocks.map((b) => {
    const t = b.items.map((i) => (i.t === 'c' ? i.ch : `$${toLatex(i.root).replace(/\s+/g, '')}$`)).join('');
    return `${b.kind}${b.indent ? ':' + b.indent : ''}${b.check !== undefined ? (b.check ? '[x]' : '[ ]') : ''}${b.box ? '{' + b.box.k + '}' : ''} ${t}`.trim();
  });

describe('markdown from elsewhere', () => {
  it('keeps a comment of your own, and the text round a $$ closed early or never', () => {
    expect(shape(markdownToDoc('one\n\n<!-- my own comment -->\n\ntwo')).join('\n')).toContain('my own comment');
    const got = shape(markdownToDoc('$$x$$ after\n\nnext\n\n$$y\n\nthen')).join('\n');
    for (const t of ['after', 'p next', 'p then']) expect(got).toContain(t);
  });
});

describe('a note as markdown', () => {
  it('its text as it is (markdown already), paragraphs apart, list items together', () => {
    const d = doc([block(chars('# Title')), block(chars('some **bold** text')), block(chars('one'), 'li'), Object.assign(block(chars('two'), 'li'), { indent: 1 }), block(chars('first'), 'ol'), block(chars('second'), 'ol')]);
    expect(md(d)).toBe('# Title\n\nsome **bold** text\n\n- one\n  - two\n1. first\n2. second\n');
  });
  it('formulas in dollars, a numbered display formula with its \\tag', () => {
    const eq = Object.assign(math([sym('E')], true), { num: true as const });
    const d = doc([block([...chars('so '), math([sym('x'), sym('+'), sym('1')]), ...chars('.')]), block([eq]), block([math([sym('F')], true)])]);
    expect(md(d)).toBe('so $x+1$.\n\n$$\nE \\tag{1}\n$$\n\n$$\nF\n$$\n');
  });
  it('a hint and a solution as callouts of their own, read back as their boxes', () => {
    const p = (k: 'problem' | 'hint' | 'solution', id: string, t: string) => ({ ...block(chars(t)), box: { k, id } });
    const text = md(doc([p('problem', 'a', 'Sum it.'), p('hint', 'b', 'Pair them up.'), p('solution', 'c', 'It is 55.')]));
    expect(text).toContain('> [!hint]\n> Pair them up.');
    expect(text).toContain('> [!solution]\n> It is 55.');
    expect(shape(markdownToDoc(text))).toEqual(['p{problem} Sum it.', 'p{hint} Pair them up.', 'p{solution} It is 55.']);
  });
  it('a formula with a tag of its own written with it, and read back so; a number read as numbered', () => {
    const eq = Object.assign(math([sym('E')], true), { tag: '1a' });
    expect(md(doc([block([eq])]))).toBe('$$\nE \\tag{1a}\n$$\n');
    const back = markdownToDoc('$$E \\tag{1a}$$\n\n$$F \\tag{2}$$\n\n$$G \\tag{2.1}$$');
    expect(back.blocks.map((b) => (b.items[0].t === 'm' ? [b.items[0].tag ?? '', !!b.items[0].num] : null))).toEqual([['1a', true], ['', true], ['', true]]);
  });
  it('a numbered display formula tagged as the note numbers it, within headings too', () => {
    const eq = () => Object.assign(math([sym('E')], true), { num: true as const });
    const d: Doc = { ...doc([block([eq()]), block(chars('# A'), 'h1'), block([eq()]), block(chars('# B'), 'h1'), block([eq()])]), settings: { numbering: 'heading' } };
    expect(md(d).match(/\\tag\{[\d.]+\}/g)).toEqual(['\\tag{1}', '\\tag{1.1}', '\\tag{2.1}']);
  });
  it('lettered and Roman lists as pandoc writes them, and read back in their style', () => {
    const ol = (t: string, marker?: 'a)' | '(i)', indent = 0) => Object.assign(block(chars(t), 'ol'), marker ? { marker } : {}, indent ? { indent } : {});
    const d = doc([ol('one'), ol('part', 'a)', 1), ol('part', 'a)', 1), ol('sub', '(i)', 2), ol('sub', '(i)', 2), ol('two')]);
    const text = md(d);
    expect(text).toBe('1. one\n  a) part\n  b) part\n    (i) sub\n    (ii) sub\n2. two\n');
    expect(markdownToDoc(text).blocks.map((b) => b.marker ?? '')).toEqual(['', 'a)', 'a)', '(i)', '(i)', '']);
  });
  it('a line going on in a list item goes under its text, and is read back in the same item', () => {
    const l = (t: string, kind: 'li' | 'ol', o: object = {}) => Object.assign(block(chars(t), kind), o);
    const d = doc([l('one', 'ol'), l('still one', 'ol', { more: true }), l('sub', 'li', { indent: 1 }), l('still sub', 'li', { indent: 1, more: true }), l('one again', 'ol', { more: true }), l('two', 'ol'), block(chars('after'))]);
    const text = md(d);
    expect(text).toBe('1. one\n   still one\n  - sub\n    still sub\n   one again\n2. two\n\nafter\n');
    const back = markdownToDoc(text);
    expect(shape(back)).toEqual(shape(d));
    expect(back.blocks.map((b) => !!b.more)).toEqual([false, true, false, true, true, false, false]);
  });
  it('boxes to tick as - [ ] and - [x]', () => {
    const d = doc([Object.assign(block(chars('milk'), 'li'), { check: false }), Object.assign(block(chars('eggs'), 'li'), { check: true })]);
    expect(md(d)).toBe('- [ ] milk\n- [x] eggs\n');
  });
  it('a theorem as a callout, a quote as >, a paragraph after it apart', () => {
    const t = { k: 'theorem' as const, id: 't' }, q = { k: 'quote' as const, id: 'q' };
    const d = doc([Object.assign(block(chars('Let x.')), { box: t }), Object.assign(block(chars('Then y.')), { box: t }), Object.assign(block(chars('said')), { box: q }), block(chars('after'))]);
    expect(md(d)).toBe('> [!theorem]\n> Let x.\n>\n> Then y.\n\n> said\n\nafter\n');
  });
  it('a table with its separator line; an image inline; a diagram left out (and counted)', () => {
    const rows = structureTables([block(chars('| a | b |')), block(chars('| --: | --- |')), block(chars('| 1 | 2 |'))]);
    const img = Object.assign(block(chars('a cat'), 'img'), { src: 'data:image/png;base64,AAA' });
    const dia = Object.assign(block([], 'diagram'), { shapes: [], h: 200 });
    const r = docToMarkdown(doc([...rows, img, dia]));
    expect(r.text).toBe('| a | b |\n| --: | --- |\n| 1 | 2 |\n\n![a cat](data:image/png;base64,AAA)\n\n<!-- a diagram: not in markdown -->\n');
    expect(r.lost).toBe(1);
  });
  it('drawings are counted as left out', () => {
    const b0 = block(chars('ab'));
    const d: Doc = { blocks: [b0], arrows: [{ id: 'a', from: [b0.items[0].id], to: [b0.items[1].id], bend: 0, head: 'end', dash: false, boxed: false, label: '' }], marks: [] };
    expect(docToMarkdown(d).lost).toBe(1);
  });
});

describe('a markdown file as a note', () => {
  it('headings, paragraphs, lists (nested), boxes to tick and inline math', () => {
    const d = markdownToDoc('# Title\n\nSome $x^2$ text\nnext line\n\n- one\n  - two\n- [ ] milk\n- [x] eggs\n1. first\n');
    // (headings and code are read from the text when the note opens: see Editor.derive)
    expect(shape(d)).toEqual(['p # Title', 'p Some $x^{2}$ text', 'p next line', 'li one', 'li:1 two', 'li[ ] milk', 'li[x] eggs', 'ol first']);
  });
  it('display formulas, on a line or over several; \\tag numbers one', () => {
    const d = markdownToDoc('$$E=mc^2$$\n\n$$\n\\int f \\tag{3}\n$$\nafter');
    expect(shape(d)).toEqual(['p $E=mc^{2}$', 'p $\\intf$', 'p after']);
    expect(d.blocks.map((b) => b.items[0]?.t === 'm' && !!b.items[0].num)).toEqual([false, true, false]);
  });
  it('callouts as boxes (Obsidian’s own types as the nearest), quotes as quotes, a title as a name', () => {
    const d = markdownToDoc('> [!theorem] Fermat\n> No solutions.\n> - for n > 2\n\n> [!note]\n> careful\n\n> said\n> more');
    expect(shape(d)).toEqual(['p{theorem} (Fermat) No solutions.', 'li{theorem} for n > 2', 'p{remark} careful', 'p{quote} said', 'p{quote} more']);
    const ids = d.blocks.map((b) => b.box!.id);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[3]).toBe(ids[4]);
    expect(new Set(ids).size).toBe(3);
  });
  it('a callout with nothing in it yet is an empty line in its box', () => {
    expect(shape(markdownToDoc('> [!problem]\n>\n\nafter'))).toEqual(['p{problem}', 'p after']);
  });
  it('code blocks as they are; tables as tables; images', () => {
    const d = markdownToDoc('```python\nx = 1  # $no math$\n```\n\n| a | b |\n|---|--:|\n| 1 | 2 |\n\n![cap](https://x.y/i.png)');
    expect(d.blocks.map((b) => b.kind)).toEqual(['p', 'p', 'p', 'tr', 'tr', 'img']);
    expect(d.blocks[1].items.map((i) => (i.t === 'c' ? i.ch : '?')).join('')).toBe('x = 1  # $no math$');
    expect(d.blocks[3].aligns).toEqual([null, 'right']);
    expect(d.blocks[5].src).toBe('https://x.y/i.png');
  });
  it('a note written out and read back is the same note', () => {
    const t = { k: 'definition' as const, id: 'd' };
    const eq = Object.assign(math([sym('a'), sym('='), sym('b')], true), { num: true as const });
    const d = doc([
      block(chars('## Notes')),
      Object.assign(block(chars('A group is a set.')), { box: t }),
      Object.assign(block(chars('with an operation')), { box: t }),
      block([eq]),
      Object.assign(block(chars('done'), 'li'), { check: true }),
      block(chars('the ~~end~~ ==end==')),
    ]);
    const back = markdownToDoc(md(d));
    expect(shape(back)).toEqual(shape(d));
    expect(back.blocks[3].items[0]).toMatchObject({ display: true, num: true });
  });
});

describe('equations numbered row by row', () => {
  const B = String.fromCharCode(92);
  const rows = async () => {
    const { parseLatex } = await import('./math/parse');
    const m = Object.assign(math(parseLatex(`${B}begin{aligned}a &= b ${B}${B} &= c ${B}${B} &= d${B}end{aligned}`).row, true), { num: true as const, rows: true as const });
    const next = Object.assign(math([sym('E')], true), { num: true as const });
    return { m, next, doc: { blocks: [block([m]), block([next])], arrows: [], marks: [] } as Doc };
  };

  it('take a number for each row, the next formula counting on after them', async () => {
    const { numberLabels, rowTags } = await import('./numbering');
    const { m, next, doc } = await rows();
    const labels = numberLabels(doc.blocks);
    expect(rowTags(m, labels)).toEqual(['1', '2', '3']);
    expect(labels.get(next.id)).toBe('(4)');
    // (on the page: an align*, each row tagged; KaTeX draws it)
    const tex = toLatex(m.root, false, null, null, ['1', '2', '3']);
    expect(tex).toContain(`${B}begin{align*}`);
    expect(tex.match(/\\tag\{\d\}/g)).toEqual([`${B}tag{1}`, `${B}tag{2}`, `${B}tag{3}`]);
    const katex = (await import('katex')).default;
    expect(() => katex.renderToString(tex, { displayMode: true, throwOnError: true })).not.toThrow();
  });

  it('are an align in LaTeX, the label on the first row, and an align* tagged row by row in markdown, read back the same', async () => {
    const { docToLatex } = await import('./export');
    const { doc } = await rows();
    const tex = docToLatex(doc);
    expect(tex).toContain(`\n${B}begin{align} a & =b ${B}label{`);
    expect(tex.replace(/\s+/g, ' ')).toContain(` ${B}${B} & =c ${B}${B} & =d ${B}end{align}`);
    const md = docToMarkdown(doc).text;
    expect(md).toContain(`${B}tag{3}`);
    const back = markdownToDoc(md).blocks[0].items[0];
    expect(back).toMatchObject({ t: 'm', num: true, rows: true });
  });

  it('are kept so in the file', async () => {
    const { serialize, deserialize } = await import('./format');
    const { doc } = await rows();
    const kept = deserialize(serialize(doc)).blocks[0].items[0];
    expect(kept).toMatchObject({ num: true, rows: true });
  });
});
