import { describe, expect, it } from 'vitest';
import { docToLatex } from './export';
import { structureTables } from './tables';
import { block, chars, cmd, math, sym, type Doc, type Mark } from './model';
import { boxShape, inkShape, lineShape } from './sketch/shapes';
import { markdownToDoc } from './mdfile';
import { lineIds } from './marks';
import { parseLatex } from './math/parse';
import { HIGHLIGHT, MARK, SUB, SUP, UNDER, parseInline } from './markdown';

const mark = (kind: Mark['kind'], at: string[], extra: Partial<Mark> = {}): Mark => ({ id: 'k' + kind, kind, at, dash: false, label: '', ...extra });

function sample() {
  const x = sym('x'), sq = cmd('sup', [[sym('2')]]), plus = sym('+'), one = sym('1');
  const m = math([x, sq, plus, one]);
  const b = block([...chars('so '), m, ...chars(' is big')]);
  const word = b.items.slice(-3).map((i) => i.id); // "big"
  const doc: Doc = { blocks: [b], arrows: [], marks: [] };
  return { doc, m, x, sq, plus, one, word };
}

describe('LaTeX export', () => {
  it('a caret, a tilde and LaTeX’s other special characters typed in prose print as themselves', () => {
    const doc: Doc = { blocks: [block(chars('2^10 ~ 1000, 50% & #1'))], arrows: [], marks: [] };
    expect(docToLatex(doc)).toBe(String.raw`2\textasciicircum{}10 \textasciitilde{} 1000, 50\% \& \#1` + '\n');
  });

  it('exports plain notes without a preamble note', () => {
    const { doc } = sample();
    expect(docToLatex(doc)).toBe('so $x^{2}+1$ is big\n');
  });

  it('wraps marked prose and math in place', () => {
    const { doc, x, sq, word } = sample();
    doc.marks.push(mark('box', [x.id, sq.id]), mark('underline', word));
    const tex = docToLatex(doc);
    expect(tex).toContain('$\\boxed{x^{2}}+1$');
    expect(tex).toContain('is \\underline{big}');
  });

  it('puts a bare note’s note under what it is on, and leaves one saying nothing out', () => {
    const { doc, x, sq, word } = sample();
    doc.marks.push(mark('note', [x.id, sq.id], { label: 'squared' }), { ...mark('note', word, { label: 'large' }), id: 'k2' });
    const tex = docToLatex(doc);
    expect(tex).toContain(String.raw`$\underset{\text{squared}}{x^{2}}+1$`);
    expect(tex).toContain(String.raw`is $\underset{\text{large}}{\text{big}}$`);
    expect(tex).toContain(String.raw`\usepackage{amsmath}`);
    doc.marks = [mark('note', word)];
    expect(docToLatex(doc)).toBe('so $x^{2}+1$ is big\n');
  });

  it('draws a shape on a matrix’s column round the column’s cells, and an arrow to them from a node round them', () => {
    const m = math(parseLatex(String.raw`\begin{pmatrix}a & b \\ c & d+1\end{pmatrix}`).row, true);
    const grid = m.root[0] as Extract<(typeof m.root)[0], { k: 'cmd' }>;
    const col = [grid.slots[1], grid.slots[3]].flatMap((sl) => sl.map((n) => n.id));
    const words = block(chars('the second'));
    const doc: Doc = { blocks: [words, block([m])], arrows: [], marks: [mark('circle', col, { label: 'second column' })] };
    let tex = docToLatex(doc);
    expect(tex).not.toContain('could not be exported');
    expect(tex).toContain(String.raw`\begin{pmatrix}a & \tikzmarknode{nx0}{b} \\ c & \tikzmarknode{nx1}{d+1}\end{pmatrix}`);
    expect(tex).toContain(String.raw`\node[draw, ellipse, inner sep=1.5pt, label={[font=\scriptsize]above:second column}, fit=(nx0)(nx1)] {};`);
    // highlighted, each cell is
    doc.marks = [mark('highlight', col)];
    expect(docToLatex(doc)).toContain(String.raw`a & \colorbox{yellow!40}{$b$} \\ c & \colorbox{yellow!40}{$d+1$}`);
    // an arrow to the column
    doc.marks = [];
    doc.arrows = [{ id: 'a1', from: words.items.slice(4).map((i) => i.id), to: col, bend: 0, head: 'end', dash: false, boxed: false, label: '' }];
    tex = docToLatex(doc);
    expect(tex).not.toContain('could not be exported');
    expect(tex).toContain(String.raw`\node[inner sep=1pt, fit=(nx1)(nx2)] (nxc0) {};`);
    expect(tex).toMatch(/\(nx0\)[^;]*\(nxc0\)/);
  });

  it('turns a brace into an underbrace with its note', () => {
    const { doc, m } = sample();
    doc.marks.push(mark('brace', [m.id], { label: 'the sum' }));
    expect(docToLatex(doc)).toContain('$\\underbrace{x^{2}+1}_{\\text{the sum}}$');
  });

  it('draws a brace beside several lines, and leaves out one beside a line that has to wrap', () => {
    const a = block(chars('one')), b = block([math([sym('x')], true)]), long = block(chars('word '.repeat(30).trim()));
    const doc: Doc = { blocks: [a, b, long], arrows: [], marks: [mark('rightbrace', [...a.items, ...b.items].map((i) => i.id), { label: 'both' })] };
    const tex = docToLatex(doc);
    expect(tex).toContain('decorations.pathreplacing');
    expect(tex).toContain('fit=(nx0)(nx1)] (nxb0)');
    expect(tex).toContain('(nxb0.north east) -- (nxb0.south east) node[midway, right=5pt, font=\\scriptsize] {both};');
    doc.marks = [mark('leftbrace', [...b.items, ...long.items].map((i) => i.id))];
    expect(docToLatex(doc)).toContain('1 drawing(s) could not be exported');
  });

  it('a brace beside a line kept by its block takes in what was put between, and is past a theorem’s name', () => {
    const a = block(chars('one')), mid = block(chars('mid')), b = block(chars('two'));
    const doc: Doc = { blocks: [a, mid, b], arrows: [], marks: [mark('leftbrace', [...lineIds(a), ...lineIds(b)])] };
    expect(docToLatex(doc)).toContain('fit=(nx0)(nx1)(nx2)]');
    for (const x of doc.blocks) x.box = { id: 'th', k: 'theorem' };
    const tex = docToLatex(doc);
    expect(tex).toContain('\\coordinate (nxb0m);');
    expect(tex).toContain('([xshift=-2pt]nxb0m |- nxb0.south west)');
  });

  it('leaves out a brace beside code, and keeps the footnotes of a line it is beside', () => {
    const code: Doc = { blocks: [block(chars('```'), 'fence'), block(chars('x = 1'), 'code'), block(chars('```'), 'fence')], arrows: [], marks: [] };
    code.marks = [mark('rightbrace', lineIds(code.blocks[1]))];
    expect(docToLatex(code)).toContain('1 drawing(s) could not be exported');
    expect(docToLatex(code)).not.toContain('tikzmarknode');
    const doc = markdownToDoc('a[^1] b[^2]\n\n[^1]: first\n\n[^2]: second');
    doc.marks = [mark('rightbrace', lineIds(doc.blocks[0]))];
    expect(docToLatex(doc)).toContain('{a\\footnotemark{} b\\footnotemark{}}\\footnotetext[\\numexpr\\value{footnote}-1\\relax]{first}\\footnotetext{second}');
  });

  it('nests marks on overlapping-but-nested ranges, skips crossing ones', () => {
    const { doc, x, sq, plus, one } = sample();
    doc.marks.push(mark('box', [x.id, sq.id, plus.id, one.id]), mark('strike', [one.id]), mark('underline', [plus.id, one.id]));
    doc.marks.push(mark('highlight', [sq.id, plus.id]));
    const tex = docToLatex(doc);
    expect(tex).toContain('\\boxed{x^{2}\\underline{+\\cancel{1}}}');
    expect(tex).toContain('1 drawing(s) could not be exported');
  });

  it('draws arrows and circles with tikzmark nodes after the paragraph', () => {
    const { doc, x, word } = sample();
    doc.marks.push(mark('circle', word, { color: 'red', label: 'note' }));
    doc.arrows.push({ id: 'a', from: [x.id, doc.blocks[0].items[4].id].slice(0, 1), to: word, bend: 0.3, head: 'end', dash: true, boxed: false, label: '$f$' });
    const tex = docToLatex(doc);
    expect(tex).toContain('\\usetikzlibrary{tikzmark');
    expect(tex).toMatch(/\$\\tikzmarknode\{nx\d\}\{x\}\^\{2\}\+1\$/);
    expect(tex).toMatch(/is \\tikzmarknode\{nx\d\}\{big\}/);
    expect(tex).toContain('\\begin{tikzpicture}[remember picture, overlay]');
    expect(tex).toMatch(/\\node\[draw, ellipse, inner sep=1.5pt, red!80!black, label=\{\[font=\\scriptsize, red!80!black\]above:note\}, fit=\(nx\d\)\] \{\};/);
    expect(tex).toMatch(/\\draw\[->, dashed\] \(nx\d\) to\[bend left=31\] node\[midway, above, font=\\scriptsize\] \{\$f\$\} \(nx\d\);/);
  });

  it('shares one node when an arrow points at a circled range', () => {
    const { doc, x, word } = sample();
    doc.marks.push(mark('circle', word));
    doc.arrows.push({ id: 'a', from: [x.id], to: word, bend: 0, head: 'end', dash: false, boxed: false, label: '' });
    const tex = docToLatex(doc);
    expect(tex.match(/\\tikzmarknode/g)).toHaveLength(2);
    expect(tex).toMatch(/\(nx\d\) -- \(nx\d\)/);
  });

  it('draws at the outer part when a drawing points inside another one, as tikzmark nodes inside nodes do not compile', () => {
    const { doc, x, sq, word } = sample();
    // a circle round x², an arrow from "big" to the x in it
    doc.marks.push(mark('circle', [x.id, sq.id]));
    doc.arrows.push({ id: 'a', from: word, to: [x.id], bend: 0, head: 'end', dash: false, boxed: false, label: '' });
    const tex = docToLatex(doc);
    expect(tex).toMatch(/\$\\tikzmarknode\{(nx\d)\}\{x\^\{2\}\}\+1\$/);
    const circled = /\\tikzmarknode\{(nx\d)\}\{x\^/.exec(tex)![1];
    expect(tex.match(/\\tikzmarknode/g)).toHaveLength(2);
    expect(tex).toContain(`fit=(${circled})`);
    expect(tex).toMatch(new RegExp(`\\(nx\\d\\) -- \\(${circled}\\);`));
  });

  it('takes in a part inside a fraction, and a formula inside a range of prose, the same way', () => {
    const a = sym('a'), frac = cmd('frac', [[a], [sym('b')]]);
    const m = math([frac, sym('+'), sym('1')]);
    const b = block([...chars('see '), m, ...chars(' here')]);
    const doc: Doc = { blocks: [b], arrows: [], marks: [] };
    const see = b.items.slice(0, 3).map((i) => i.id);
    doc.marks.push(mark('circle', [frac.id]), mark('circle', [...b.items.slice(0, 5).map((i) => i.id)], { id: 'k2' }));
    doc.arrows.push({ id: 'a', from: see, to: [a.id], bend: 0, head: 'end', dash: false, boxed: false, label: '' });
    const tex = docToLatex(doc);
    // (everything is inside the circle round "see …": one node, and the arrow inside it dropped)
    expect(tex.match(/\\tikzmarknode/g)).toHaveLength(1);
    expect(tex).not.toContain('\\draw[');
    expect(tex).toContain('1 drawing(s) could not be exported');
  });
});

describe('lists', () => {
  it('nest itemize / enumerate by indent', () => {
    const li = (s: string, kind: 'li' | 'ol', indent = 0) => Object.assign(block(chars(s), kind), indent ? { indent } : {});
    const doc: Doc = { blocks: [li('a', 'ol'), li('b', 'ol', 1), li('c', 'li', 2), li('d', 'ol'), block(chars('end'))], arrows: [], marks: [] };
    expect(docToLatex(doc)).toBe(
      ['\\begin{enumerate}', '  \\item a', '  \\begin{enumerate}', '    \\item b', '    \\begin{itemize}', '      \\item c', '    \\end{itemize}', '  \\end{enumerate}', '  \\item d', '\\end{enumerate}', 'end', ''].join('\n'),
    );
  });

  it('an item with a number of its own sets the count to come to it, at its depth', () => {
    const li = (s: string, indent = 0, start?: number) => Object.assign(block(chars(s), 'ol'), indent ? { indent } : {}, start ? { start } : {});
    const doc: Doc = { blocks: [li('a', 0, 5), li('b', 1, 3)], arrows: [], marks: [] };
    const tex = docToLatex(doc);
    expect(tex).toContain('  \\setcounter{enumi}{4}\n  \\item a');
    expect(tex).toContain('    \\setcounter{enumii}{2}\n    \\item b');
  });
});

describe('bold and italic', () => {
  it('export as \\textbf / \\emph runs', () => {
    const items = chars('a bold, both and it');
    items.slice(2, 6).forEach((c) => c.t === 'c' && (c.b = true));
    items.slice(8, 12).forEach((c) => c.t === 'c' && ((c.b = true), (c.i = true)));
    items.slice(17).forEach((c) => c.t === 'c' && (c.i = true));
    expect(docToLatex({ blocks: [block(items)], arrows: [], marks: [] })).toBe('a \\textbf{bold}, \\textbf{\\emph{both}} and \\emph{it}\n');
  });
  it('struck and highlighted text as \\sout / \\hl, with their packages', () => {
    const items = chars('no, yes and key');
    items.slice(0, 2).forEach((c) => c.t === 'c' && (c.s = true));
    items.slice(12).forEach((c) => c.t === 'c' && ((c.h = true), (c.b = true)));
    const tex = docToLatex({ blocks: [block(items)], arrows: [], marks: [] });
    expect(tex).toContain('\\sout{no}, yes and \\hl{\\textbf{key}}');
    expect(tex).toContain('\\usepackage[normalem]{ulem}');
    expect(tex).toContain('\\usepackage{soul}');
  });
});

describe('code', () => {
  it('exports inline code as texttt and code blocks verbatim', () => {
    const p = block(chars('call f now'));
    p.items[5].t === 'c' && (p.items[5].c = true);
    const doc: Doc = { blocks: [p, block(chars('a = $1'), 'code'), block(chars('  b'), 'code')], arrows: [], marks: [] };
    expect(docToLatex(doc)).toBe(String.raw`call \texttt{f} now` + '\n\n' + String.raw`\begin{verbatim}` + '\na = $1\n  b\n' + String.raw`\end{verbatim}` + '\n');
  });
});

describe('images', () => {
  it('export as figures for files of their own', () => {
    const img = Object.assign(block(chars('Setup'), 'img'), { src: 'data:image/jpeg;base64,AAAA', w: 400 });
    const tex = docToLatex({ blocks: [img], arrows: [], marks: [] });
    expect(tex).toContain('includegraphics[width=300pt]{image1.jpg}');
    expect(tex).toContain('caption*{Setup}');
    expect(tex).toContain('usepackage{graphicx}');
  });
});

describe('tables', () => {
  const P = (s: string) => block(chars(s));
  it('a table becomes a tabular: columns aligned as the separator says, a rule under the header', () => {
    const doc: Doc = { blocks: structureTables([P('| x | f(x) | note |'), P('| :-- | :-: | --: |'), P('| 1 | 2 | small |'), P('| 3 | 4 | & big |'), P('after')]), arrows: [], marks: [] };
    const tex = docToLatex(doc);
    expect(tex).toContain(String.raw`\begin{tabular}{l c r}`);
    expect(tex).toContain(String.raw`  x & f(x) & note \\ \hline`);
    expect(tex).toContain(String.raw`  1 & 2 & small \\`);
    // a cell's text is escaped like any text
    expect(tex).toContain(String.raw`  3 & 4 & \& big \\`);
    expect(tex).toContain(String.raw`\end{tabular}`);
    expect(tex.indexOf(String.raw`\end{tabular}`)).toBeLessThan(tex.indexOf('after'));
    expect(tex).not.toContain('---');
  });

  it('a table placed in the middle is in a center environment', () => {
    const blocks = structureTables([P('| a | b |'), P('| - | - |'), P('| 1 | 2 |')]);
    blocks[0].align = 'center';
    const tex = docToLatex({ blocks, arrows: [], marks: [] });
    expect(tex).toContain(String.raw`\begin{center}` + '\n' + String.raw`\begin{tabular}{l l}`);
    expect(tex).toContain(String.raw`\end{tabular}` + '\n' + String.raw`\end{center}`);
  });

  it('formulas in cells stay formulas', () => {
    const doc: Doc = { blocks: structureTables([P('| n | a_n |'), P('| - | - |'), block([...chars('| 1 | '), math([sym('x')]), ...chars(' |')])]), arrows: [], marks: [] };
    expect(docToLatex(doc)).toContain(String.raw`  1 & $x$ \\`);
  });

  it('lines starting with | but no separator are not a table', () => {
    const tex = docToLatex({ blocks: [P('|x| is small')], arrows: [], marks: [] });
    expect(tex).not.toContain('tabular');
  });
});

describe('diagrams', () => {
  const diagram = () => {
    const a = boxShape('rect', { x: 0, y: 0, w: 100, h: 50 }, { label: 'start $x^2$' });
    const b = boxShape('ellipse', { x: 300, y: 0, w: 100, h: 50 }, { color: 'red', fill: true });
    const l = lineShape({ x: 0, y: 0, to: a.id }, { x: 0, y: 0, to: b.id }, 'end', { dash: true });
    const d = boxShape('diamond', { x: 0, y: 100, w: 80, h: 80 });
    const t = boxShape('text', { x: 200, y: 150, w: 60, h: 20 }, { label: 'note & more' });
    const ink = inkShape([0, 200, 0.5, 10, 210, 0.5, 20, 200, 0.5], true);
    return Object.assign(block(chars('Fig'), 'diagram'), { w: 600, h: 300, shapes: [a, b, l, d, t, ink] });
  };

  it('become a tikzpicture as wide as the text, in a figure with its caption', () => {
    const tex = docToLatex({ blocks: [diagram()], arrows: [], marks: [] });
    expect(tex).toContain(String.raw`\begin{figure}[h]`);
    expect(tex).toContain(String.raw`\begin{tikzpicture}[x=0.001667\linewidth, y=-0.001667\linewidth]`);
    expect(tex).toContain(String.raw`\usepackage{tikz}`);
    expect(tex).toContain(String.raw`\caption*{Fig}`);
    expect(tex).toContain(String.raw`\end{tikzpicture}`);
  });

  it('every kind of shape, with its label, colour, fill and dashes', () => {
    const tex = docToLatex({ blocks: [diagram()], arrows: [], marks: [] });
    expect(tex).toContain(String.raw`\draw[semithick, rounded corners=1pt] (0,0) rectangle (100,50);`);
    expect(tex).toContain(String.raw`\node[align=center] at (50,25) {start $x^{2}$};`);
    expect(tex).toContain(String.raw`\draw[semithick, red!80!black, fill=red!80!black!12] (350,25) ellipse [x radius=50, y radius=25];`);
    expect(tex).toContain(String.raw`\draw[semithick, dashed, ->] (103,25) -- (297,25);`);
    expect(tex).toContain(String.raw`\draw[semithick] (40,100) -- (80,140) -- (40,180) -- (0,140) -- cycle;`);
    expect(tex).toContain(String.raw`{note \& more}`);
    expect(tex).toMatch(/plot\[smooth, tension=0.4\] coordinates \{\(0,200\)/);
  });

  it('what is drawn on the note is said not to be exported', () => {
    const p = block(chars('text'));
    const tex = docToLatex({ blocks: [p], arrows: [], marks: [], ink: [{ ...inkShape([0, 0, 0.5, 5, 5, 0.5], false), at: p.id }] });
    expect(tex).toContain('% 1 drawing(s) on the note itself are not exported');
  });
});

describe('boxes, boxes to tick, numbered formulas, references and links', () => {
  const doc = (blocks: Doc['blocks']): Doc => ({ blocks, arrows: [], marks: [] });
  it('a theorem and its proof as environments, a named theorem with its name, the theorem labelled', () => {
    const t1 = Object.assign(block(chars('(Fermat) No solutions.')), { box: { k: 'theorem' as const, id: 't' } });
    const t2 = Object.assign(block(chars('For n > 2.')), { box: { k: 'theorem' as const, id: 't' } });
    const p = Object.assign(block(chars('Long.')), { box: { k: 'proof' as const, id: 'p' } });
    const tex = docToLatex(doc([t1, t2, p]));
    expect(tex).toContain('\\begin{theorem}[Fermat]\\label{nx:t}\nNo solutions.\n\nFor n > 2.\n\n\\end{theorem}');
    expect(tex).toContain('\\begin{proof}\nLong.\n\n\\end{proof}');
    expect(tex).toContain('\\usepackage{amsthm}');
    expect(tex).toContain('\\newtheorem{theorem}{Theorem}');
  });
  it('a list in a box closes before the box does; a quote is a quote', () => {
    const a = Object.assign(block(chars('one'), 'li'), { box: { k: 'example' as const, id: 'e' } });
    const q = Object.assign(block(chars('said')), { box: { k: 'quote' as const, id: 'q' } });
    const tex = docToLatex(doc([a, q]));
    expect(tex).toMatch(/\\begin\{example\}\\label\{nx:e\}\n\\begin\{itemize\}\n {2}\\item one\n\\end\{itemize\}\n\\end\{example\}/);
    expect(tex).toContain('\\theoremstyle{definition}');
    expect(tex).toContain('\\begin{quote}\nsaid');
    expect(tex).not.toContain('newtheorem{quote}');
  });
  it('lettered and Roman lists as enumitem labels, a new list where the style changes', () => {
    const ol = (t: string, marker?: 'a)' | '(i)', indent = 0) => Object.assign(block(chars(t), 'ol'), marker ? { marker } : {}, indent ? { indent } : {});
    const tex = docToLatex(doc([ol('one'), ol('part', 'a)', 1), ol('sub', '(i)', 2), ol('two'), ol('x', '(i)')]));
    expect(tex).toContain(String.raw`\begin{enumerate}
  \item one
  \begin{enumerate}[label=\alph*)]
    \item part
    \begin{enumerate}[label=(\roman*)]
      \item sub
    \end{enumerate}
  \end{enumerate}
  \item two
\end{enumerate}
\begin{enumerate}[label=(\roman*)]
  \item x
\end{enumerate}`);
    expect(tex).toContain(String.raw`\usepackage{enumitem}`);
  });
  it('problems and exercises: counters of their own; a given number set for that one, a whole one counted on from', () => {
    const boxed = (k: 'problem' | 'exercise', id: string, t: string) => Object.assign(block(chars(t)), { box: { k, id } });
    const tex = docToLatex(doc([boxed('problem', 'a', '(4.12) Show it.'), boxed('problem', 'b', '(7) Then.'), boxed('problem', 'c', 'Next.'), boxed('exercise', 'e', 'Try.')]));
    expect(tex).toContain(String.raw`\begingroup\renewcommand{\theproblem}{4.12}
\begin{problem}\label{nx:a}
Show it.

\end{problem}\addtocounter{problem}{-1}\endgroup`);
    expect(tex).toContain(String.raw`\setcounter{problem}{6}
\begin{problem}\label{nx:b}
Then.`);
    expect(tex).toContain(String.raw`\begin{problem}\label{nx:c}
Next.`);
    expect(tex).toContain(String.raw`%   \theoremstyle{definition}
%   \newtheorem{problem}{Problem}
%   \newtheorem{exercise}{Exercise}`);
    // (no theorem counter when nothing shares it)
    expect(tex).not.toContain(String.raw`\newtheorem{theorem}`);
  });
  it('boxes to tick as square and crossed items', () => {
    const a = Object.assign(block(chars('milk'), 'li'), { check: false }), b = Object.assign(block(chars('eggs'), 'li'), { check: true });
    const tex = docToLatex(doc([a, b]));
    expect(tex).toContain('\\item[$\\square$] milk');
    expect(tex).toContain('\\item[$\\boxtimes$] eggs');
    expect(tex).toContain('\\usepackage{amssymb}');
  });
  it('a hint and a solution are unnumbered, each left out with a switch of its own, \\hintsfalse and \\solutionsfalse', () => {
    const boxed = (k: 'problem' | 'hint' | 'solution', id: string, t: string) => Object.assign(block(chars(t)), { box: { k, id } });
    const tex = docToLatex(doc([boxed('problem', 'p', 'Sum it.'), boxed('hint', 'h', 'Pair them up.'), boxed('solution', 's', 'It is 55.'), boxed('solution', 's', 'Check: 10 pairs.')]));
    expect(tex).toContain('\\ifhints\n\\begin{hint}\nPair them up.\n\n\\end{hint}\n\\fi');
    expect(tex).toContain('\\ifsolutions\n\\begin{solution}\nIt is 55.\n\nCheck: 10 pairs.\n\n\\end{solution}\n\\fi');
    expect(tex).toContain('\\theoremstyle{remark}');
    expect(tex).toContain('\\newtheorem*{hint}{Hint}');
    expect(tex).toContain('\\newtheorem*{solution}{Solution}');
    expect(tex).toContain('\\newif\\ifsolutions \\solutionstrue');
    expect(tex).toContain('\\newif\\ifhints \\hintstrue');
    expect(tex).toContain('\\usepackage{amsthm}');
    // (none: no switch)
    expect(docToLatex(doc([boxed('problem', 'p', 'Sum it.')]))).not.toContain('ifsolutions');
  });
  it('a formula with a tag of its own is an equation with \\tag, its text made safe', () => {
    const eq = Object.assign(math([sym('E')], true), { tag: '1a' }), odd = Object.assign(math([sym('F')], true), { tag: '50%' });
    const tex = docToLatex(doc([block([eq]), block([odd])]));
    expect(tex).toContain(`\\begin{equation} E \\tag{1a} \\label{nx:${eq.id}} \\end{equation}`);
    expect(tex).toContain('\\tag{50\\%}');
  });
  it('a numbered formula is an equation with a label, and a reference to it \\eqref', () => {
    const eq = Object.assign(math([sym('E')], true), { num: true as const });
    const ref = math([{ k: 'sym', id: 'r', v: '(1)', ref: eq.id }]);
    const tref = math([{ k: 'sym', id: 'r2', v: 'Theorem 2', ref: 'tt' }]);
    const tex = docToLatex(doc([block([eq]), block([...chars('by '), ref, ...chars(' and '), tref])]));
    expect(tex).toContain(`\\begin{equation} E \\label{nx:${eq.id}} \\end{equation}`);
    expect(tex).toContain(`by \\eqref{nx:${eq.id}} and Theorem~\\ref{nx:tt}`);
    expect(tex).toContain('\\usepackage{amsmath}');
  });
  it('numbered within headings: each heading steps the section, numbers count within it and plain before the first', () => {
    const eq = Object.assign(math([sym('E')], true), { num: true as const });
    const t = Object.assign(block(chars('So.')), { box: { k: 'lemma' as const, id: 't' } });
    const ref = math([{ k: 'sym', id: 'r', v: 'Lemma 2.3', ref: 't' }]);
    const tex = docToLatex({ ...doc([block(chars('Sums'), 'h1'), block([eq]), t, block([ref])]), settings: { numbering: 'heading' } });
    expect(tex).toContain(String.raw`\section*{Sums}\stepcounter{section}`);
    expect(tex).toContain(String.raw`%   \counterwithin*{equation}{section}`);
    expect(tex).toContain(String.raw`%   \renewcommand{\theequation}{\ifnum\value{section}>0 \thesection.\fi\arabic{equation}}`);
    expect(tex).toContain(String.raw`%   \newtheorem{theorem}{Theorem}[section]`);
    expect(tex).toContain(String.raw`%   \renewcommand{\thetheorem}{\ifnum\value{section}>0 \thesection.\fi\arabic{theorem}}`);
    // (the number's dot isn't left in the name)
    expect(tex).toContain(String.raw`Lemma~\ref{nx:t}`);
  });
  it('numbered headings as \\section and \\subsection; one with {-} starred (its {-} not in it)', () => {
    // (as the editor has them: a {-} is markers)
    const off = (t: string, kind: 'h1' | 'h2') => block([...chars(t), ...chars(' {-}').map((c) => ({ ...c, m: true as const }))], kind);
    const tex = docToLatex({ ...doc([off('Intro', 'h1'), block(chars('A'), 'h1'), block(chars('a'), 'h2'), off('Aside', 'h2')]), settings: { headings: true } });
    expect(tex).toContain(String.raw`\section*{Intro}`);
    expect(tex).toContain(String.raw`\section{A}`);
    expect(tex).toContain(String.raw`\subsection{a}`);
    expect(tex).toContain(String.raw`\subsection*{Aside}`);
    expect(tex).not.toContain('{-}');
  });
  it('numbered headings and numbers within them: LaTeX steps the sections itself; a ## before any # is 1, not 0.1', () => {
    const eq = Object.assign(math([sym('E')], true), { num: true as const });
    const tex = docToLatex({ ...doc([block(chars('first'), 'h2'), block(chars('A'), 'h1'), block([eq])]), settings: { headings: true, numbering: 'heading' } });
    expect(tex).not.toContain('stepcounter');
    expect(tex).toContain(String.raw`%   \counterwithin*{equation}{section}`);
    expect(tex).toContain(String.raw`%   \renewcommand{\thesubsection}{\ifnum\value{section}>0 \thesection.\fi\arabic{subsection}}`);
  });
  it('numbered through the note, or with nothing numbered, headings stay as they were', () => {
    const eq = Object.assign(math([sym('E')], true), { num: true as const });
    expect(docToLatex(doc([block(chars('Sums'), 'h1'), block([eq])]))).not.toContain('stepcounter');
    const tex = docToLatex({ ...doc([block(chars('Sums'), 'h1'), block(chars('x'))]), settings: { numbering: 'heading' } });
    expect(tex).not.toContain('stepcounter');
    expect(tex).not.toContain('preamble');
  });
  it('links: a web address as \\url (no escapes), [text](address) as \\href, [[a note]] as its text', () => {
    const tex = docToLatex(doc([block(chars('see https://a.b/c_d and [docs](https://x.y/%7E) and [[Fourier]].'))]));
    expect(tex).toContain('see \\url{https://a.b/c_d} and \\href{https://x.y/\\%7E}{docs} and Fourier.');
    expect(tex).toContain('\\usepackage{hyperref}');
  });
  it('a link whose words hold a formula is an \\href with the formula in it', () => {
    const items = markdownToDoc('[proof that $n^2$ is odd](https://a.b)').blocks[0].items;
    expect(docToLatex(doc([block(items)]))).toContain('\\href{https://a.b}{proof that $n^{2}$ is odd}');
  });

  it('a footnote is \\footnote{…} with what its line says, and that line isn’t in the body', () => {
    const tex = docToLatex(doc([block(chars('closed[^1] here')), block(chars('[^1]: in a Hausdorff space'))]));
    expect(tex).toBe('closed\\footnote{in a Hausdorff space} here\n');
  });

  it('a citation is \\cite{…}, and the sources written out a bibliography in the order they’re first cited', () => {
    const tex = docToLatex(doc([block(chars('see [@b] and [@a].')), block(chars('[@a]: Book A')), block(chars('[@b]: Book B'))]));
    expect(tex).toBe('see \\cite{b} and \\cite{a}.\n\n\\begin{thebibliography}{99}\n  \\bibitem{b} Book B\n  \\bibitem{a} Book A\n\\end{thebibliography}\n');
  });

  it('a citation with a page is \\cite[p.~12]{…}, and one naming several sources \\cite{a,b}', () => {
    const tex = docToLatex(doc([block(chars('see [@a, p. 12] and [@a; @b], or [@a; @b, ch. 2].'))]));
    expect(tex).toBe('see \\cite[p.~12]{a} and \\cite{a,b}, or \\cite{a}, \\cite[ch.~2]{b}.\n');
  });

  it('a page break is \\newpage', () => {
    expect(docToLatex(doc([block(chars('one')), block(chars('\\newpage')), block(chars('two'))]))).toBe('one\n\n\\newpage\n\ntwo\n');
  });
});

describe('LaTeX export of a note’s setup', () => {
  // (a # heading as the editor reads it: the kind, its text without the #)
  const note = (md: string, settings: Record<string, unknown>) => {
    const d = markdownToDoc(md);
    d.blocks = d.blocks.map((b) => (b.items[0]?.t === 'c' && b.items[0].ch === '#' && b.items[1]?.t === 'c' && b.items[1].ch === ' ' ? block(b.items.slice(2), 'h1') : b));
    return { ...d, settings };
  };

  it('a .tex file is a document of its own: its class and preamble written out, the note between \\begin{document} and \\end{document}', () => {
    const plain = docToLatex(note('Some text with a [link](https://a.b).', {}), undefined, undefined, true);
    expect(plain.split('\n')).toEqual(['\\documentclass{article}', '\\usepackage{hyperref}', '', '\\begin{document}', '', 'Some text with a \\href{https://a.b}{link}.', '', '\\end{document}', '']);
    // (a note's own class: not a second one)
    const paged = docToLatex(note('# Linear maps\n\nSome text.', { page: { size: 'Letter', titleBlock: 'center' } }), undefined, undefined, true);
    expect(paged.match(/\\documentclass/g)).toEqual(['\\documentclass']);
    expect(paged).toMatch(/^\\documentclass\[12pt\]\{article\}\n/);
    expect(paged).not.toContain('%   ');
    expect(paged).toMatch(/\\begin\{document\}\n\n\\maketitle[\s\S]*Some text\.\n\n\\end\{document\}\n$/);
  });

  it('loads amsmath and amssymb for the commands formulas use by name, so the file compiles', () => {
    const f = (tex: string) => docToLatex({ blocks: [block([math(parseLatex(tex).row)])], arrows: [], marks: [] }, undefined, undefined, true);
    expect(f(String.raw`x\in\mathbb{R}`)).toContain('\\usepackage{amssymb}');
    expect(f(String.raw`\begin{pmatrix}1&2\\3&4\end{pmatrix}`)).toContain('\\usepackage{amsmath}');
    expect(f(String.raw`\text{if } x`)).toContain('\\usepackage{amsmath}');
    // (a matrix or cases whose first cell starts with a letter too)
    expect(f(String.raw`\begin{bmatrix}a&b\\c&d\end{bmatrix}`)).toContain('\\usepackage{amsmath}');
    expect(f(String.raw`\begin{cases}x & x>0\\0 & x\le 0\end{cases}`)).toContain('\\usepackage{amsmath}');
    expect(f(String.raw`\textbf{x}`)).not.toContain('\\usepackage{amsmath}');
    expect(f(String.raw`x^2+1`)).not.toContain('\\usepackage');
  });

  it('writes a commutative diagram with tikz-cd, diagonal arrows and all, and loads it', () => {
    const cd = math(parseLatex(String.raw`\begin{array}{ccc}A & \xrightarrow{\;f\;} & B \\ & \searrow h & \Big\downarrow \\ & & C\end{array}`).row, true);
    const tex = docToLatex({ blocks: [block([cd])], arrows: [], marks: [] }, undefined, undefined, true);
    expect(tex).toContain('\\usepackage{tikz-cd}');
    expect(tex).toContain('\\[ \\begin{tikzcd}\nA \\arrow[r, "f"] \\arrow[dr, "h"] & B \\arrow[d] \\\\\n & C\n\\end{tikzcd} \\]');
  });

  it('writes symbols in prose as LaTeX names them, which pdflatex can print', () => {
    const tex = docToLatex({ blocks: [block(chars('f: ℝ → ℝ, θ ≤ 2π'))], arrows: [], marks: [] });
    expect(tex).toContain('f: \\ensuremath{\\mathbb{R}} \\ensuremath{\\to} \\ensuremath{\\mathbb{R}}, \\ensuremath{\\theta} \\ensuremath{\\le} 2\\ensuremath{\\pi}');
    expect(tex).toContain('%   \\usepackage{amssymb}');
  });

  it('puts hyperref after the other packages, as it asks', () => {
    const d = note('See [x](https://a.b), ~~struck~~.', {});
    const tex = docToLatex(d);
    expect(tex.indexOf('hyperref')).toBeGreaterThan(tex.indexOf('ulem'));
  });

  it('writes the class, the paper and margins, and the title from the title block', () => {
    const tex = docToLatex(note('# Linear maps\n\nSome text.', { page: { size: 'Letter', titleBlock: 'center' }, details: { author: 'Ada Lovelace', date: '1 May 2026' } }));
    expect(tex).toContain('%   \\documentclass[12pt]{article}');
    expect(tex).toContain('%   \\usepackage[letterpaper, top=1in, right=1in, bottom=1in, left=1in]{geometry}');
    expect(tex).toContain('%   \\title{Linear maps}');
    expect(tex).toContain('%   \\author{Ada Lovelace}');
    expect(tex).toContain('\\maketitle');
    expect(tex).not.toContain('section*{Linear maps}');
  });

  it('puts in the title only the details shown under it', () => {
    const tex = docToLatex(note('# Linear maps', { page: { size: 'Letter', titleBlock: 'center', titleDetails: 'author' }, details: { author: 'Ada Lovelace', course: 'Math 221', date: '1 May 2026' } }));
    expect(tex).toContain('%   \\author{Ada Lovelace}');
    expect(tex).toContain('%   \\date{}');
  });

  it('turns header and footer fields into fancyhdr’s', () => {
    const tex = docToLatex(note('Text.', { page: { size: 'A4', header: { right: '{author} {page}' }, footer: { center: 'page {page} of {pages}' } }, details: { author: 'Ada' } }));
    expect(tex).toContain('%   \\fancyhead[R]{Ada \\thepage}');
    expect(tex).toContain('%   \\fancyfoot[C]{page \\thepage of \\pageref{LastPage}}');
    expect(tex).toContain('%   \\usepackage{lastpage}');
  });

  it('sets two columns as the class does, more with multicol, and chapters for a report', () => {
    expect(docToLatex(note('Text.', { page: { size: 'Letter', columns: 2 } }))).toContain('\\documentclass[12pt, twocolumn]{article}');
    const three = docToLatex(note('Text.', { page: { size: 'Letter', columns: 3 } }));
    expect(three).toContain('\\begin{multicols}{3}');
    expect(three).toContain('\\end{multicols}');
    expect(docToLatex(note('# One\n\nText.', { latexClass: 'report' }))).toContain('\\chapter*{One}');
    // (commutative diagrams as xymatrix, the setting, with the xy package)
    const cd = String.raw`$$\begin{array}{ccc}A & \xrightarrow{\;f\;} & B\end{array}$$`;
    const xy = docToLatex(note(cd, { cdPackage: 'xymatrix' }));
    expect(xy).toContain('\\usepackage[all]{xy}');
    expect(xy).toContain('\\xymatrix{\nA \\ar[r]^{f} & B\n}');
    expect(docToLatex(note(cd, {}))).toContain('\\begin{tikzcd}');
    // (room round headings and between paragraphs, as set: titlesec's, \\parskip)
    const roomy = docToLatex(note('# One\n\n## Two\n\nText.', { spacing: { h1: '2/1', h2: '1/', h3: '', p: '0/0.5' } }));
    expect(roomy).toContain('\\usepackage{titlesec}');
    expect(roomy).toContain('\\titlespacing*{\\section}{0pt}{2\\baselineskip}{1\\baselineskip}');
    expect(roomy).toContain('\\titlespacing*{\\subsection}{0pt}{1\\baselineskip}{1.5ex plus .2ex}');
    expect(roomy).not.toContain('{\\subsubsection}');
    expect(roomy).toContain('\\setlength{\\parskip}{0.5\\baselineskip}');
    // (theorems' numbers with something before and after them: their counters' \the…)
    const affixed = docToLatex({ blocks: [Object.assign(block(chars('x')), { box: { k: 'theorem' as const, id: 't1' } })], arrows: [], marks: [], settings: { theorems: { prefix: 'A.', suffix: '′' } } });
    expect(affixed).toContain(String.raw`\renewcommand{\thetheorem}{A.\arabic{theorem}\ensuremath{'}}`);
    // (a math font, as the note shows it: its package)
    expect(docToLatex(note('$x$', { formulas: { align: 'center', numbers: 'right', font: 'stix' } }))).toContain('\\usepackage{stix2}');
    expect(docToLatex(note('$x$', { formulas: { align: 'center', numbers: 'right', font: 'cambria' } }))).not.toMatch(/usepackage\{(stix2|lmodern|libertinus)\}/);
  });

  it('double spaces a double-spaced paper', () => {
    expect(docToLatex(note('Text.', { page: { size: 'Letter' }, lineHeight: 2 }))).toContain('\\doublespacing');
  });

  it('cites by author and year with natbib when the note does', () => {
    const tex = docToLatex(note('As in [@rudin].\n\n[@rudin]: W. Rudin, Principles of Mathematical Analysis, 1976', { cites: 'author-year' }));
    expect(tex).toContain('\\citep{rudin}');
    expect(tex).toContain('\\bibitem[Rudin(1976)]{rudin}');
    expect(tex).toContain('%   \\usepackage[authoryear]{natbib}');
  });

  it('writes a blank, three underscores or more, as space underlined, half an em for each; two are two underscores', async () => {
    const { parseInline, BLANK } = await import('./markdown');
    const f = parseInline('a __ b ____ c').flags;
    expect([...f].map((x) => (x & BLANK ? 1 : 0)).join('')).toBe('0000000111100');
    // (flagged as the editor flags them, from what the markdown says)
    const items = chars('Name: ________ and snake__case'), g = parseInline('Name: ________ and snake__case').flags;
    items.forEach((c, k) => c.t === 'c' && g[k] & BLANK && (c.bl = true));
    const tex = docToLatex({ blocks: [block(items)], arrows: [], marks: [] });
    expect(tex).toContain('Name: \\underline{\\hspace{4em}} and snake\\_\\_case');
  });

  it('writes lines to write an answer on, three unless it says how many', async () => {
    const { answerLinesOf } = await import('./markdown');
    expect(['[lines]', '[lines 5]', '[Lines 40]', '[lines x]', 'lines'].map(answerLinesOf)).toEqual([3, 5, 30, 0, 0]);
    const tex = docToLatex(note('Prove it.\n\n[lines 2]', {}));
    expect(tex).toContain('\\noindent\\rule{0pt}{2em}\\hrulefill\\par\n\\noindent\\rule{0pt}{2em}\\hrulefill\\par\n');
    expect(tex).not.toContain('[lines');
  });

  it('writes a list of figures and of tables, however they were typed', async () => {
    const { contentsOf } = await import('./markdown');
    expect(['[toc]', '[[toc]]', '\\tableofcontents', '[LOF]', '\\listoffigures', '[lot]', '\\listoftables', '[lox]'].map(contentsOf)).toEqual(['toc', 'toc', 'toc', 'lof', 'lof', 'lot', 'lot', null]);
    const tex = docToLatex(note('[lof]\n\n\\listoftables', {}));
    expect(tex).toContain('\\listoffigures\n');
    expect(tex).toContain('\\listoftables\n');
  });

  it('writes a table of contents and an abstract', () => {
    const tex = docToLatex(note('[toc]\n\n> [!abstract]\n> What this is about.', {}));
    expect(tex).toContain('\\tableofcontents');
    expect(tex).toContain('\\begin{abstract}');
  });
});

describe('alignment', () => {
  it('a centred or right-aligned paragraph is in its environment; justified needs none, as LaTeX justifies', () => {
    const p = (t: string, align?: 'center' | 'right' | 'justify') => Object.assign(block(chars(t)), align ? { align } : {});
    const tex = docToLatex({ blocks: [p('middle', 'center'), p('edge', 'right'), p('both', 'justify')], arrows: [], marks: [] });
    expect(tex).toContain(String.raw`\begin{center}` + '\nmiddle\n' + String.raw`\end{center}`);
    expect(tex).toContain(String.raw`\begin{flushright}` + '\nedge\n' + String.raw`\end{flushright}`);
    expect(tex).not.toContain('justify');
  });

  it('an image placed at the left is set ragged right in its figure', () => {
    const img = Object.assign(block([], 'img'), { src: 'data:image/png;base64,AA', align: 'left' as const });
    expect(docToLatex({ blocks: [img], arrows: [], marks: [] })).toContain(String.raw`  \raggedright`);
  });

  it('an indented paragraph moves its left edge in; room above and below is a vspace in lines', () => {
    const p = Object.assign(block(chars('aside')), { indent: 1, before: 1, after: 0.5 });
    const tex = docToLatex({ blocks: [p], arrows: [], marks: [] });
    expect(tex).toContain(String.raw`\vspace{1\baselineskip}` + '\n' + String.raw`{\setlength{\leftskip}{2em}aside\par}`);
    expect(tex).toContain(String.raw`\vspace{0.5\baselineskip}`);
  });

  it('underlined, raised, lowered and coloured text as LaTeX writes them', () => {
    const items = chars('a ++u++ x^2^ H~2~O red');
    for (const it of items.slice(-3)) it.k = 'red';
    // (derived as the editor would: the flags from the markers, before they're a block's)
    const { flags } = parseInline(items.map((i) => (i.t === 'c' ? i.ch : '')).join(''));
    items.forEach((it, o) => {
      if (it.t !== 'c') return;
      if (flags[o] & MARK) it.m = true;
      if (flags[o] & UNDER) it.u = true;
      if (flags[o] & SUP) it.sup = true;
      if (flags[o] & SUB) it.sub = true;
    });
    const doc = markdownToDoc('');
    doc.blocks = [block(items)];
    const tex = docToLatex(doc);
    expect(tex).toContain(String.raw`a \uline{u} x\textsuperscript{2} H\textsubscript{2}O \textcolor{red!80!black}{red}`);
    expect(tex).toContain(String.raw`\usepackage[normalem]{ulem}`);
    expect(tex).toContain('xcolor');
  });

  it('a table with a caption is a table float, its caption where it is; a figure or a table referred to is labelled', () => {
    const P = (s: string) => block(chars(s));
    const blocks = structureTables([P('| a | b |'), P('| - | - |'), P('| 1 | 2 |'), P('Table: the sizes'), P('see '), P('Table: above'), P('| c |'), P('| - |'), P('| 3 |')]);
    const doc: Doc = { blocks, arrows: [], marks: [], settings: { page: { figureNumbers: true } } as any };
    const cap = blocks.findIndex((b) => b.items.map((i: any) => i.ch).join('') === 'Table: the sizes');
    // (a reference to the first table, in the line after it)
    blocks[cap + 1].items = [...blocks[cap + 1].items, math([{ k: 'sym', id: 'r1', v: 'Table 1', ref: blocks[cap].id }])];
    const tex = docToLatex(doc);
    expect(tex).toContain(['\\begin{table}[h]', '  \\raggedright', '\\begin{tabular}{l l}', '  a & b \\\\ \\hline', '  1 & 2 \\\\', '\\end{tabular}', `  \\caption{the sizes}\\label{nx:${blocks[cap].id}}`, '\\end{table}'].join('\n'));
    expect(tex).toContain(`see Table~\\ref{nx:${blocks[cap].id}}`);
    // (above it: first; not referred to, no label)
    expect(tex).toContain(['\\begin{table}[h]', '  \\raggedright', '  \\caption{above}', '\\begin{tabular}{l}'].join('\n'));
    // (the captions aren't lines of their own as well)
    expect(tex).not.toContain('Table: ');
    // figures not numbered: \caption*, from the caption package
    const img = Object.assign(block(chars('a cat'), 'img'), { src: 'data:image/png;base64,AA' });
    const plain = docToLatex({ blocks: [img], arrows: [], marks: [] });
    expect(plain).toContain('\\caption*{a cat}');
    expect(plain).toContain('\\usepackage{caption}');
  });

  it('a heading referred to is labelled, and the reference says Section', () => {
    // (its # left out: the editor marks it a marker, which LaTeX leaves out)
    const h = block(chars('Groups'), 'h1');
    const p = block([...chars('see '), math([{ k: 'sym', id: 'r1', v: 'Section 1', ref: h.id }])]);
    const tex = docToLatex({ blocks: [h, p], arrows: [], marks: [], settings: { headings: true } }, { within: false, headings: true });
    expect(tex).toContain(`\\section{Groups}\\label{nx:${h.id}}`);
    expect(tex).toContain(`see Section~\\ref{nx:${h.id}}`);
  });

  it('text in any colour, and a highlight in a colour, as LaTeX writes them', () => {
    const items = chars('a orange ==lit== ==inked== b');
    for (const it of items.slice(2, 8)) it.k = '#e8871e';
    for (const it of items.slice(9, 16)) it.hk = '#ffd54f';
    for (const it of items.slice(18, 27)) it.hk = 'green';
    const { flags } = parseInline(items.map((i) => (i.t === 'c' ? i.ch : '')).join(''));
    items.forEach((it, o) => {
      if (it.t !== 'c') return;
      if (flags[o] & MARK) it.m = true;
      if (flags[o] & HIGHLIGHT) it.h = true;
    });
    const tex = docToLatex({ blocks: [block(items)], arrows: [], marks: [] });
    expect(tex).toContain(String.raw`a \textcolor[HTML]{E8871E}{orange} `);
    // (a typeface and a size of its own)
    const sized = chars('a big sans word');
    for (const it of sized.slice(2, 5)) it.fz = 'large';
    for (const it of sized.slice(6, 10)) it.ff = 'sans';
    const st = docToLatex({ blocks: [block(sized)], arrows: [], marks: [] });
    expect(st).toContain(String.raw`a {\large big} \textsf{sans} word`);
    // (a list's bullets in a style of its own, and levels numbered together)
    const lists = [Object.assign(block(chars('one'), 'li'), { bullet: 'star' as const }), Object.assign(block(chars('two'), 'li'), { bullet: 'star' as const }), block(chars('p')), Object.assign(block(chars('a'), 'ol'), { marker: '1.1.' as const }), Object.assign(block(chars('b'), 'ol'), { marker: '1.1.' as const, indent: 1 })];
    const lt = docToLatex({ blocks: lists, arrows: [], marks: [] });
    expect(lt).toContain(String.raw`\begin{itemize}[label=$\star$]`);
    expect(lt.match(/\\begin\{enumerate\}\[label\*=\\arabic\*\.\]/g)).toHaveLength(2);
    expect(lt).toContain(String.raw`\usepackage{enumitem}`);
    expect(tex).toContain(String.raw`{\definecolor{nxhl}{HTML}{FFD54F}\sethlcolor{nxhl}\hl{lit}}`);
    expect(tex).toContain(String.raw`{\colorlet{nxhl}{green!50!black!30}\sethlcolor{nxhl}\hl{inked}} b`);
    expect(tex).toContain(String.raw`\usepackage{soul}`);
    expect(tex).toContain(String.raw`\usepackage{xcolor}`);
  });

  it('an image the text wraps round is a wrapfigure; one in a line, an \includegraphics the text’s height', () => {
    const img = Object.assign(block([], 'img'), { src: 'data:image/png;base64,AA', float: 'right' as const, w: 200 });
    const line = block([...chars('a '), Object.assign(chars('￼')[0], { src: 'data:image/jpeg;base64,BB' }), ...chars(' b')]);
    const tex = docToLatex({ blocks: [img, line], arrows: [], marks: [] });
    expect(tex).toContain(String.raw`\begin{wrapfigure}{r}{150pt}`);
    expect(tex).toContain(String.raw`\usepackage{wrapfig}`);
    expect(tex).toContain(String.raw`a \includegraphics[height=1em]{image2.jpg} b`);
  });
});

describe('right-to-left text in LaTeX', () => {
  it('a run of right-to-left paragraphs in its language’s environment, words the other way wrapped, and polyglossia last, for XeLaTeX', () => {
    const blocks = [
      block(chars('An English line with שלום עולם in it.')),
      block(chars('שורה בעברית עם word באנגלית')),
      block(chars('פריט'), 'li'),
      block(chars('مرحبا بالعالم')),
      block(chars('Back to English.')),
    ];
    const tex = docToLatex({ blocks, arrows: [], marks: [] }, undefined, undefined, true);
    expect(tex).toContain('An English line with \\texthebrew{שלום עולם} in it.');
    expect(tex).toContain('\\begin{hebrew}\nשורה בעברית עם \\textenglish{word} באנגלית\n');
    // (the list in it, closed before it ends; Arabic's environment is Arabic)
    expect(tex).toMatch(/\\begin\{itemize\}\n  \\item פריט\n\\end\{itemize\}\n\\end\{hebrew\}\n+\\begin\{Arabic\}\nمرحبا بالعالم\n+\\end\{Arabic\}\n+Back to English\./);
    const pre = tex.slice(0, tex.indexOf('\\begin{document}'));
    expect(pre.trim().split('\n').filter((l) => !l.startsWith('%')).slice(-7)).toEqual([
      '\\usepackage{fontspec}', '\\usepackage{polyglossia}', '\\setdefaultlanguage{english}',
      '\\setotherlanguage{arabic}', '\\newfontfamily\\arabicfont[Script=Arabic]{Amiri}',
      '\\setotherlanguage{hebrew}', '\\newfontfamily\\hebrewfont[Script=Hebrew]{FreeSerif.otf}',
    ]);
    expect(tex).toContain('% (right-to-left text: compile with XeLaTeX)');
    // (none: none of it)
    expect(docToLatex({ blocks: [block(chars('plain'))], arrows: [], marks: [] }, undefined, undefined, true)).not.toContain('polyglossia');
  });
});

describe('headers and footers in a LaTeX file', () => {
  const doc = (): Doc => ({
    blocks: [block(chars('One'), 'h1'), block(chars('Sub'), 'h2'), block(chars('Deep'), 'h3'), block(chars('text')), block(chars('Two'), 'h1'), block(chars('more'))],
    arrows: [],
    marks: [],
    settings: {
      page: {
        size: 'A4', breakHeadings: true,
        header: { left: '{section}', center: '{subsection}', right: '{subsubsection}' },
        ranges: [{ from: 2, to: 3, header: { left: 'run {section}', center: '', right: '' }, footer: { left: '', center: 'p. {page}', right: '' } }],
      },
    },
  });

  it('show the headings a page is in, at each level, and a run of pages has its own', () => {
    const tex = docToLatex(doc(), undefined, undefined, true);
    // (each heading marks the headings it's under, a # heading starting afresh)
    expect(tex).toContain(String.raw`\section*{One}\nxmark{One}{}{}`);
    expect(tex).toContain(String.raw`\subsubsection*{Deep}\nxmark{One}{Sub}{Deep}`);
    expect(tex).toContain(String.raw`\section*{Two}\nxmark{Two}{}{}`);
    expect(tex).toContain(String.raw`\newcommand{\nxrunA}{\ifnum\value{page}<2 \nxrunB\else\ifnum\value{page}>3 \nxrunB\else 1\fi\fi}`);
    expect(tex).toContain(String.raw`\fancyhead[L]{\ifcase\nxrunA\relax \nxsec\or run \nxsec\fi}`);
    expect(tex).toContain(String.raw`\fancyhead[R]{\ifcase\nxrunA\relax \nxsubsubsec\or \fi}`);
    expect(tex).toContain(String.raw`\fancyfoot[C]{\ifcase\nxrunA\relax \thepage\or p. \thepage\fi}`);
  });

  it('mark no headings when no header or footer shows them', () => {
    const plain = doc();
    plain.settings = { page: { size: 'A4', header: { left: '{title}', center: '', right: '' } } };
    expect(docToLatex(plain, undefined, undefined, true)).not.toContain('nxmark');
  });
});

describe('lists of sources in a LaTeX file', () => {
  it('writes each list where it is, named by its heading, numbered through the note as it shows them', () => {
    const d = markdownToDoc('# One\n\nSee [@b] and [@a].\n\n## Primary sources\n\n[@a]: A. Author. *A book*, 2001.\n\n# Two\n\nAlso [@c].\n\n## Secondary sources\n\n[@b]: B. Bee. *Another*, 2002.\n[@c]: C. Sea. *Third*, 2003.');
    d.blocks = d.blocks.map((b) => {
      const t = b.items.map((i) => (i.t === 'c' ? i.ch : '')).join('');
      const m = /^(#+) /.exec(t);
      return m ? Object.assign(block(b.items.slice(m[0].length), (['h1', 'h2', 'h3'] as const)[m[1].length - 1]), { id: b.id }) : b;
    });
    const tex = docToLatex(d);
    const at = (s: string) => tex.indexOf(s);
    expect(tex).toContain(String.raw`\renewcommand{\refname}{Primary sources}`);
    expect(tex).toContain(String.raw`\renewcommand{\refname}{Secondary sources}`);
    expect(tex).not.toContain('section*{Primary sources}');
    // (each under its own # heading, between them)
    expect(at('Primary sources')).toBeLessThan(at('Two'));
    expect(at('Secondary sources')).toBeGreaterThan(at('Two'));
    expect(tex).toContain(String.raw`\bibitem[2]{a} A. Author.`);
    expect(tex).toContain(String.raw`\bibitem[1]{b} B. Bee.`);
    expect(tex).toContain(String.raw`\bibitem[3]{c} C. Sea.`);
    expect(tex.match(/begin\{thebibliography\}/g)?.length).toBe(2);
  });
});
