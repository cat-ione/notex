import { describe, expect, it } from 'vitest';
import { BOLD, CITE, CODE, FOOT, HIGHLIGHT, ITALIC, LINK, MARK, STRIKE, SUB, SUP, UNDER, citationNumbers, closesFence, refDefOf, fenceOf, headingOf, headingText, parseInline, isPageBreak, OBJ } from './markdown';

/** Each character as: m marker, B bold, I italic, # both, C code, . plain. */
const show = (text: string) =>
  [...parseInline(text).flags].map((f) => (f & MARK ? 'm' : f & CODE ? 'C' : f & BOLD && f & ITALIC ? '#' : f & BOLD ? 'B' : f & ITALIC ? 'I' : '.')).join('');

describe('inline markdown', () => {
  it.each([
    ['a **b** c', '..mmBmm..'],
    ['a *b* c', '..mIm..'],
    ['***x***', 'mmm#mmm'],
    ['`co*de`', 'mCCCCCm'],
    ['``a`b``', 'mmCCCmm'],
    ['**bold *it* x**', 'mmBBBBBm##mBBmm'],
    ['**see `x`**', 'mmBBBBmCmmm'],
    ['_it_ and __b__', 'mIIm.....mmBmm'],
    ['snake_case_name', '...............'],
    ['a * b * c', '.........'],
    ['2*3*4', '.mIm.'],
    ['**open', '......'],
    ['`', '.'],
    ['``', '..'],
  ])('%s', (text, want) => {
    expect(show(text)).toBe(want);
  });
  it.each([
    ['a ~~no~~ b', '..mmSSmm..'],
    ['==key== x', 'mmHHHmm..'],
    ['~~**both**~~', 'mmmm####mmmm'],
    ['a ~~ b ~~', '.........'],
    ['x == y', '......'],
    ['~one~', 'm...m'],
  ])('strike and highlight: %s', (text, want) => {
    const f = parseInline(text).flags;
    const out = [...f].map((x) => (x & MARK ? 'm' : x & STRIKE && x & BOLD ? '#' : x & STRIKE ? 'S' : x & HIGHLIGHT ? 'H' : '.')).join('');
    expect(out).toBe(want);
  });
  it.each([
    ['see [[Fourier]] x', '....mmLLLLLLLmm..', [{ start: 4, end: 15, open: 2, close: 2, to: 'Fourier', note: true }]],
    ['[[Fourier series|it]]', 'mmmmmmmmmmmmmmmmmLLmm', [{ start: 0, end: 21, open: 17, close: 2, to: 'Fourier series', note: true }]],
    ['a [b](http://x.y) c', '..mLmmmmmmmmmmmmm..', [{ start: 2, end: 17, open: 1, close: 13, to: 'http://x.y', note: false }]],
    ['go https://a.b/c_d_e.', '...LLLLLLLLLLLLLLLLL.', [{ start: 3, end: 20, open: 0, close: 0, to: 'https://a.b/c_d_e', note: false }]],
    ['(https://a.b)', '.LLLLLLLLLLL.', [{ start: 1, end: 12, open: 0, close: 0, to: 'https://a.b', note: false }]],
    ['`[[not]]`', 'mCCCCCCCm', []],
    ['[[]] and [x]', '............', []],
  ])('links: %s', (text, want, links) => {
    const r = parseInline(text);
    expect([...r.flags].map((x) => (x & MARK ? 'm' : x & CODE ? 'C' : x & LINK ? 'L' : '.')).join('')).toBe(want);
    expect(r.links).toEqual(links);
  });
  it('a link’s words may hold a formula; its address and a note’s name can’t', () => {
    const f = OBJ;
    expect(parseInline(`[proof that ${f} is odd](https://example.org)`).links.map((l) => [l.start, l.end, l.to])).toEqual([[0, 42, 'https://example.org']]);
    expect(parseInline(`see [[limits|limits of ${f}]]`).links.map((l) => [l.to, l.note])).toEqual([['limits', true]]);
    expect(parseInline(`see [[limits of ${f}]]`).links).toEqual([]);
    expect(parseInline(`[a](https://x.org/${f})`).links.map((l) => l.to)).toEqual(['https://x.org/']);
  });
  it('a #word is plain text, not a tag', () => {
    expect([...parseInline('notes on #calculus today').flags].every((x) => x === 0)).toBe(true);
  });
  it('gives the spans', () => {
    expect(parseInline('x **b** `c`').spans).toEqual([
      { start: 8, end: 11, open: 1, close: 1, style: true },
      { start: 2, end: 7, open: 2, close: 2, style: true },
    ]);
  });
});

describe('block markdown', () => {
  it('reads headings and fences', () => {
    expect(headingOf('## Notes')).toEqual({ level: 2, prefix: 3 });
    expect(headingOf('##Notes')).toBeNull();
    expect(fenceOf('```python')).toBe('python');
    expect(fenceOf('```')).toBe('');
    expect(fenceOf('``` x y')).toBeNull();
    expect(closesFence('```')).toBe(true);
    expect(closesFence('```py')).toBe(false);
  });

  it('reads \\newpage alone on a line as a page break (\\pagebreak and \\clearpage too)', () => {
    for (const t of ['\\newpage', '  \\pagebreak ', '\\clearpage']) expect(isPageBreak(t), t).toBe(true);
    for (const t of ['\\newpage x', 'newpage', '\\newpages']) expect(isPageBreak(t), t).toBe(false);
  });
});

describe('footnotes and citations', () => {
  /** Each character's part: f a footnote's label, c a citation's number, m a marker, . text. */
  const parts = (t: string) => [...parseInline(t).flags].map((f) => (f & FOOT ? 'f' : f & CITE ? 'c' : f & MARK ? 'm' : '.')).join('');

  it('[^1] is a footnote: its brackets markers, its label shown', () => {
    expect(parts('see[^12] here')).toBe('...mmffm.....');
    expect(parseInline('see[^12] here').refs).toEqual([{ start: 3, end: 8, kind: 'foot', key: '12', def: false, cites: [{ key: '12', loc: '' }] }]);
  });

  it('[^1]: at a line’s start writes the footnote out', () => {
    expect(parts('[^1]: the note')).toBe('mmfmm.........');
    expect(parseInline('[^1]: the note').refs[0].def).toBe(true);
    expect(refDefOf('[^1]: the note')).toEqual({ kind: 'foot', key: '1' });
    // (later in a line, a ]: is a reference and a colon)
    expect(parseInline('as in [^1]: so').refs[0]).toMatchObject({ def: false, end: 10 });
  });

  it('[@rudin] is a citation: all of it markers, its first bracket showing its number', () => {
    expect(parts('by [@rudin].')).toBe('...cmmmmmmm.');
    expect(refDefOf('[@rudin]: Rudin, Principles, 1976')).toEqual({ kind: 'cite', key: 'rudin' });
  });

  it('a citation can give a page and name more sources, as pandoc writes them: all of it markers', () => {
    expect(parts('[@rudin, p. 12]')).toBe('cmmmmmmmmmmmmmm');
    expect(parseInline('see [@rudin, p. 12; @stein; @folland, ch. 2].').refs[0]).toMatchObject({
      key: 'rudin',
      def: false,
      cites: [{ key: 'rudin', loc: 'p. 12' }, { key: 'stein', loc: '' }, { key: 'folland', loc: 'ch. 2' }],
    });
    // (a footnote takes no page; a line written out names one source)
    expect(parseInline('[^1, p. 2]').refs).toEqual([]);
    expect(parseInline('[@a; @b]: both').refs[0].def).toBe(false);
  });

  it('every source a citation names is numbered, in the order cited', () => {
    expect([...citationNumbers(['[@a; @b, p. 3] then [@c] and [@b]'])]).toEqual([['a', 1], ['b', 2], ['c', 3]]);
  });

  it('not in code, and not an email or a link', () => {
    expect(parseInline('`[^1]` and a@b.c [x](y)').refs).toEqual([]);
  });

  it('citations are numbered in the order they’re first cited; where sources are written out doesn’t count', () => {
    const n = citationNumbers(['[@b]: Book B', 'first [@a], then [@b] and [@a] again', '[@c]: never cited']);
    expect([...n]).toEqual([['a', 1], ['b', 2]]);
  });
});

describe('underline, superscript and subscript', () => {
  it('++underlined++, ^raised^ and ~lowered~ text, a strike’s ~~ not a subscript, C++ not underlined', () => {
    const f = (s: string) => [...parseInline(s).flags].map((x) => (x & MARK ? 'm' : x & UNDER ? 'U' : x & SUP ? 'P' : x & SUB ? 'D' : x & STRIKE ? 'S' : '.')).join('');
    expect(f('a ++b++ c')).toBe('..mmUmm..');
    expect(f('2^nd^ H~2~O')).toBe('.mPPm..mDm.');
    expect(f('~~x~~')).toBe('mmSmm');
    expect(f('C++ and C++')).toBe('...........');
    expect(f('about ~5 to ~10')).toBe('...............');
    expect(parseInline('a ++b++ `c`').spans.map((s) => !!s.style)).toEqual([true, true]);
    expect(parseInline('[[note]]').spans.map((s) => !!s.style)).toEqual([false]);
  });
});

describe('a heading’s words', () => {
  const chars = (s: string) => [...s].map((ch) => ({ t: 'c', ch }));
  it('are without its #s and a {-} at its end, a formula as …', () => {
    expect(headingText(chars('## Limits {-}'))).toBe('Limits');
    expect(headingText(chars('# Aside {.unnumbered}'))).toBe('Aside');
    expect(headingText([...chars('# Roots of '), { t: 'm' }])).toBe('Roots of …');
    expect(headingText(chars('#'))).toBe('');
  });
});
