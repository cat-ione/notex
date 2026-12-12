import { describe, expect, it } from 'vitest';
import { latexToDoc } from './teximport';
import { docToLatex } from './export';
import { toLatex } from './math/latex';
import { block, chars, isRefItem, type Doc, type MathItem, type MCmd, type MSym } from './model';

/** The note as lines: a block's kind, and its text with formulas as $…$ ($$…$$ for display, # for numbered). */
function lines(doc: Doc): string[] {
  return doc.blocks.map((b) => {
    const text = b.items
      .map((i) => {
        if (i.t === 'c') return i.ch;
        if (isRefItem(i)) return `[ref]`;
        return i.display ? `$$${toLatex(i.root)}$$${i.num ? '#' : ''}` : `$${toLatex(i.root)}$`;
      })
      .join('');
    // (a heading's or code's kind is read from its text by the editor: lists and tables are set here)
    const tags = [b.kind === 'li' || b.kind === 'ol' || b.kind === 'tr' ? b.kind : '', b.indent ? `+${b.indent}` : '', b.box ? `[${b.box.k}]` : '', b.check !== undefined ? (b.check ? '[x]' : '[ ]') : ''].join('');
    return tags ? `${tags} ${text}` : text;
  });
}

const doc = (body: string) => latexToDoc(`\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n${body}\n\\end{document}\n`);

describe('LaTeX import', () => {
  it('reads paragraphs, joining their lines; the preamble left out', () => {
    expect(lines(doc('First line\nsame paragraph.\n\nSecond paragraph.'))).toEqual(['First line same paragraph.', 'Second paragraph.']);
  });

  it('reads footnotes as [^1] with the note’s end writing them out, citations as [@key], and the bibliography as the sources', () => {
    const d = doc('Closed\\footnote{In a Hausdorff space.} sets, see \\cite{rudin,munkres} and \\cite[p.~3]{rudin}.\n\n\\begin{thebibliography}{9}\n\\bibitem{rudin} W. Rudin, \\emph{Principles}.\n\\bibitem[M]{munkres} J. Munkres, Topology.\n\\end{thebibliography}');
    expect(lines(d)).toEqual([
      'Closed[^1] sets, see [@rudin; @munkres] and [@rudin, p. 3].',
      '[@rudin]: W. Rudin, *Principles*.',
      '[@munkres]: J. Munkres, Topology.',
      '[^1]: In a Hausdorff space.',
    ]);
    expect(d.dropped).toBeUndefined();
  });

  it('reads \\newpage, \\clearpage and \\pagebreak as a page break', () => {
    expect(lines(doc('One.\n\\newpage\nTwo.\n\n\\clearpage\n\nThree.'))).toEqual(['One.', '\\newpage', 'Two.', '\\newpage', 'Three.']);
  });

  it('reads sections as headings, and the title where \\maketitle puts it', () => {
    const d = latexToDoc('\\title{Group theory}\n\\begin{document}\n\\maketitle\n\\section{Groups}\ntext\n\\subsection*{Subgroups}\n\\subsubsection{Cosets}\n\\end{document}');
    expect(lines(d)).toEqual(['# Group theory {-}', '# Groups', 'text', '## Subgroups {-}', '### Cosets']);
    // (numbered sections: the note numbers its headings, but those LaTeX doesn't)
    expect(d.settings).toEqual({ numbering: 'through', headings: true });
  });

  it('reads inline and display math', () => {
    expect(lines(doc('Let $x^2 = \\frac{a}{b}$ and \\(y\\).\n\\[ \\int_0^1 f \\]\nthen $$a+b$$'))).toEqual([
      'Let $x^{2}=\\frac{a}{b}$ and $y$.',
      '$$\\int _{0}^{1}f$$',
      'then',
      '$$a+b$$',
    ]);
  });

  it('an align numbering each of its rows is numbered row by row; one with a row left out, as one', () => {
    const d = doc('\\begin{align} a &= b \\\\ c &= d \\end{align}\n\\begin{align} a &= b \\nonumber \\\\ c &= d \\end{align}\n\\begin{align*} a &= b \\\\ c &= d \\end{align*}');
    const ms = d.blocks.map((b) => b.items[0]).filter((i) => i?.t === 'm') as { num?: true; rows?: true }[];
    expect(ms.map((m) => [!!m.num, !!m.rows])).toEqual([[true, true], [true, false], [false, false]]);
  });

  it('numbers equation environments, not starred ones; align as aligned', () => {
    const d = doc('\\begin{equation} E = mc^2 \\end{equation}\n\\begin{equation*} a \\end{equation*}\n\\begin{align} a &= b \\\\ c &= d \\end{align}');
    expect(lines(d)).toEqual(['$$E=mc^{2}$$#', '$$a$$', '$$\\begin{aligned}a & =b \\\\ c & =d\\end{aligned}$$#']);
  });

  it('reads solution and hint environments as their boxes, and notex’s own \\ifsolutions round them', () => {
    const d = doc('\\begin{exercise} Add. \\end{exercise}\n\\begin{hint} Pair. \\end{hint}\n\\begin{sol} 55. \\end{sol}');
    expect(lines(d)).toEqual(['[exercise] Add.', '[hint] Pair.', '[solution] 55.']);
    const p = (k: 'problem' | 'hint' | 'solution', id: string, t: string) => ({ ...block(chars(t)), box: { k, id } });
    const back = latexToDoc(docToLatex({ blocks: [p('problem', 'a', 'Sum it.'), p('hint', 'b', 'Pair them up.'), p('solution', 'c', 'It is 55.')], arrows: [], marks: [] }));
    expect(lines(back)).toEqual(['[problem] Sum it.', '[hint] Pair them up.', '[solution] It is 55.']);
    expect(back.dropped).toBeUndefined();
  });

  it('keeps a \\tag of its own on a formula, and a reference to it says it', () => {
    const d = doc('\\begin{equation}\\label{s} x \\tag{$*$} \\end{equation}\n\\begin{equation} y \\end{equation}\n\\[ z \\tag{1a} \\]\nBy \\eqref{s}.');
    const tags = d.blocks.map((b) => (b.items[0]?.t === 'm' ? (b.items[0].tag ?? '#') : '-'));
    expect(tags).toEqual(['*', '#', '1a', '-']);
    expect(lines(d)[3]).toBe('By [ref].');
    const ref = d.blocks[3].items.find(isRefItem)!;
    expect((ref.root[0] as MSym).v).toBe('(*)');
  });

  it('reads bold, italic, code and links as markdown', () => {
    const d = doc('\\textbf{bold} and \\emph{this} and \\texttt{code} at \\href{https://a.b}{a site} or \\url{https://c.d}');
    expect(lines(d)).toEqual(['**bold** and *this* and `code` at [a site](https://a.b) or https://c.d']);
  });

  it('reads lists, nested, numbered and with boxes to tick', () => {
    const d = doc('\\begin{itemize}\n\\item one\n\\begin{enumerate}\\item inner\\end{enumerate}\n\\item[$\\square$] todo\n\\item[$\\boxtimes$] done\n\\end{itemize}');
    expect(lines(d)).toEqual(['li one', 'ol+1 inner', 'li[ ] todo', 'li[x] done']);
  });

  it('reads enumitem labels and the enumerate package’s styles as lettered and Roman lists', () => {
    const d = doc(String.raw`\begin{enumerate}[label=(\alph*)]\item one \begin{enumerate}[i.]\item sub\item sub\end{enumerate}\item two\end{enumerate}`);
    expect(lines(d)).toEqual(['ol one', 'ol+1 sub', 'ol+1 sub', 'ol two']);
    expect(d.blocks.map((b) => b.marker)).toEqual(['(a)', 'i.', 'i.', '(a)']);
  });

  it('reads problems and exercises, a number in brackets as their own, and a reference to one', () => {
    const d = doc(String.raw`\begin{problem}[4.12]\label{p} Show it. \end{problem}
\begin{prob} Next. \end{prob}
\begin{exercise} Try. \end{exercise}
By Problem~\ref{p}.`);
    expect(lines(d)).toEqual(['[problem] (4.12) Show it.', '[problem] Next.', '[exercise] Try.', 'By [ref].']);
    expect(d.blocks[3].items.filter(isRefItem).map((i) => (i.root[0] as MSym).v)).toEqual(['Problem 4.12']);
  });

  it('reads theorems, proofs and quotes as boxes, a theorem with its name', () => {
    const d = doc('\\begin{theorem}[Lagrange]\nThe order divides.\n\\end{theorem}\n\\begin{proof}\nCount cosets.\n\nDone.\n\\end{proof}\n\\begin{quote}Said.\\end{quote}');
    expect(lines(d)).toEqual(['[theorem] (Lagrange) The order divides.', '[proof] Count cosets.', '[proof] Done.', '[quote] Said.']);
  });

  it("knows the file's own theorem environments by what they print", () => {
    const d = latexToDoc('\\newtheorem{lem}[thm]{Lemma}\n\\newtheorem*{obs}{Observation}\n\\begin{document}\n\\begin{lem}A\\end{lem}\n\\begin{obs}B\\end{obs}\n\\end{document}');
    expect(lines(d)).toEqual(['[lemma] A', '[remark] B']);
  });

  it('makes references of \\ref and \\eqref to numbered formulas and theorems', () => {
    const d = doc('\\begin{theorem}\\label{thm:main} Big. \\end{theorem}\n\\begin{equation}\\label{eq:e} x \\end{equation}\nBy Theorem~\\ref{thm:main} and \\eqref{eq:e}, also Equation~\\ref{eq:e} and \\ref{nowhere}.');
    expect(lines(d)).toEqual(['[theorem] Big.', '$$x$$#', 'By [ref] and [ref], also Equation [ref] and ??.']);
    const refs = d.blocks[2].items.filter(isRefItem).map((i) => (i.root[0] as MSym).ref);
    expect(refs).toEqual([d.blocks[0].box!.id, d.blocks[1].items[0].id, d.blocks[1].items[0].id]);
    // (each showing what it points at)
    expect(d.blocks[2].items.filter(isRefItem).map((i) => (i.root[0] as MSym).v)).toEqual(['Theorem 1', '(1)', '(1)']);
  });

  it('numbers within sections when the file does, its references saying so', () => {
    const body = String.raw`\begin{equation}\label{a} x \end{equation}
\section{One}
\begin{theorem}\label{t} Big. \end{theorem}
\begin{equation}\label{b} y \end{equation}
See \ref{t}, \eqref{a} and \eqref{b}.`;
    const within = latexToDoc(String.raw`\documentclass{article}\numberwithin{equation}{section}\begin{document}` + body + String.raw`\end{document}`);
    expect(within.settings).toEqual({ numbering: 'heading', headings: true });
    expect(within.blocks.at(-1)!.items.filter(isRefItem).map((i) => (i.root[0] as MSym).v)).toEqual(['Theorem 1.1', '(1)', '(1.1)']);
    const through = doc(body);
    expect(through.settings).toEqual({ numbering: 'through', headings: true });
    expect(through.blocks.at(-1)!.items.filter(isRefItem).map((i) => (i.root[0] as MSym).v)).toEqual(['Theorem 1', '(1)', '(2)']);
  });

  it("reads back notex's export of a note numbered within headings", () => {
    const first = latexToDoc(String.raw`\numberwithin{equation}{section}\begin{document}\section{A}\begin{equation}\label{e} x \end{equation}See \eqref{e}.\end{document}`);
    // (as the editor has it: the heading read from its text, its # a marker)
    const asRead: Doc = { ...first, blocks: first.blocks.map((b) => (b.items[0]?.t === 'c' && b.items[0].ch === '#' ? { ...b, kind: 'h1', items: b.items.map((it, o) => (o < 2 ? { ...it, m: true as const } : it)) } : b)) };
    const again = latexToDoc(docToLatex(asRead));
    expect(again.settings).toEqual({ numbering: 'heading', headings: true });
    expect(lines(again)).toEqual(lines(first));
  });

  it('keeps escaped characters as themselves, not markdown or math', () => {
    expect(lines(doc('costs \\$5 \\& 10\\% of a\\_b, \\#1 \\{x\\}'))).toEqual(['costs $5 & 10% of a_b, #1 {x}']);
  });

  it('reads accents, dashes, quotes and ties', () => {
    expect(lines(doc("G\\\"odel and Poincar\\'e, pp.~1--2 --- ``so'' \\ldots"))).toEqual(['Gödel and Poincaré, pp. 1–2 — “so” …']);
  });

  it('leaves out comments, but not \\%', () => {
    expect(lines(doc('kept % not kept\n50\\% kept'))).toEqual(['kept 50% kept']);
  });

  it('keeps a % in a web address, and what comes after it', () => {
    expect(lines(doc('see \\url{https://a.b/c%20d} and more')).join()).toMatch(/a\.b\/c%20d.* and more$/);
    expect(lines(doc('see \\url{https://a.b/{x}/c%20d} and more % a comment')).join()).toMatch(/c%20d.* and more\s*$/);
    expect(lines(doc('see \\href{https://a.b/c%20d}{the page} and more')).join()).toMatch(/the page.* and more$/);
  });

  it('reads on past an environment with a bracket in its name', () => {
    expect(lines(doc('before \\begin{foo(}inside\\end{foo(} after')).join(' ')).toMatch(/before.*after/);
  });

  it('reads a tabular as a table', () => {
    const d = doc('\\begin{tabular}{l|c}\n\\hline\na & $b$ \\\\ \\hline\nc & d \\\\\n\\end{tabular}');
    expect(lines(d)).toEqual(['tr |a|$b$|', 'tr |c|d|']);
    expect(d.blocks[0].aligns).toEqual([null, 'center']);
  });

  it('reads verbatim and listings as code', () => {
    const d = doc('\\begin{lstlisting}[language=Python]\nx = 1 % 2\n\\end{lstlisting}');
    expect(lines(d)).toEqual(['```python', 'x = 1 % 2', '```']);
  });

  it('keeps the text of commands it does not know, and leaves out layout', () => {
    expect(lines(doc('\\noindent\\vspace{1em}A \\mycmd{word} and \\textcolor{red}{red}\\footnote{note}.'))).toEqual(['A word and redred[^1].', '[^1]: note']);
  });

  it('says what it left out', () => {
    const d = doc('\\begin{figure}\\includegraphics{a.png}\\caption{A picture}\\end{figure}\n\\begin{tikzpicture}\\draw (0,0)--(1,1);\\end{tikzpicture}');
    expect(lines(d)).toEqual(['*A picture*']);
    expect(d.dropped).toEqual(['images', 'tikz pictures']);
  });

  it('reads a tikz-cd diagram as a commutative diagram, in math or on its own, and says what it could not keep', () => {
    const d = doc(String.raw`\[\begin{tikzcd}[column sep=large] A \arrow[r, "f"] \arrow[d] & B \\ C \end{tikzcd}\]` + '\n\n' + String.raw`\begin{tikzcd} X \arrow[r] \arrow[rr, bend left] & Y & Z \end{tikzcd}`);
    const one = (d: Doc) => lines(d).map((l) => l.replace(/\s+/g, ' '));
    // (no arrow from B or C, as there's no object below B or right of C; none between Y and Z)
    expect(one(d)).toEqual([
      String.raw`$$\begin{array}{ccc}A & \xrightarrow{\;f\;} & B \\ \Big\downarrow & & \\ C & & \end{array}$$`,
      String.raw`$$\begin{array}{ccccc}X & \rightarrow \rightarrow & Y & \quad & Z\end{array}$$`,
    ]);
    expect(d.blocks.map((b) => b.items[0])).toMatchObject([{ root: [{ k: 'cmd', name: 'cd' }] }, { root: [{ k: 'cmd', name: 'cd' }] }]);
    // (the arrow bent over Y kept, typed in the cell of the arrow to Y, saying where it goes)
    expect(((d.blocks[1].items[0] as MathItem).root[0] as MCmd).slots[1]).toMatchObject([{ v: '\\rightarrow', cd: { bend: 30, to: [0, 2] } }, { v: '\\rightarrow' }]);
    expect(d.dropped ?? []).toEqual([]);
    // (an ampersand of its own for the columns)
    expect(one(doc(String.raw`\[\begin{tikzcd}[ampersand replacement=\&] A \arrow[r] \& B\end{tikzcd}\]`))).toEqual([String.raw`$$\begin{array}{ccc}A & \xrightarrow{\quad} & B\end{array}$$`]);
  });

  it('reads an xymatrix as a commutative diagram, its options before its braces left out', () => {
    const d = doc(String.raw`\[\xymatrix@C=3em{ A \ar[r]^{f} \ar@/^/[rr]^{h} & B \ar[r]_{g} & C }\]`);
    expect(d.blocks[0].items[0]).toMatchObject({ root: [{ k: 'cmd', name: 'cd' }] });
    expect(((d.blocks[0].items[0] as MathItem).root[0] as MCmd).slots[1].slice(0, 2)).toMatchObject([{ v: '\\rightarrow', cd: { bend: 30, to: [0, 2] } }, { v: '\\rightarrow' }]);
    expect(d.dropped ?? []).toEqual([]);
  });

  it('reads a matrix in inline math as part of the formula', () => {
    expect(lines(doc('so $A = \\begin{pmatrix} 1 & 0 \\\\ 0 & 1 \\end{pmatrix}$ here'))).toEqual(['so $A=\\begin{pmatrix}1 & 0 \\\\ 0 & 1\\end{pmatrix}$ here']);
  });

  it('reads a second paragraph of an item as a line going on in it, as the export writes one', () => {
    const first = doc('\\begin{enumerate}\n\\item one\n\n still one\n\\begin{itemize}\\item sub\n\n still sub\\end{itemize}\n\\item two\n\\end{enumerate}');
    const seen = (d: typeof first) => d.blocks.map((b) => `${b.kind}${b.indent ?? ''}${b.more ? '+' : ''}`);
    expect(seen(first)).toEqual(['ol', 'ol+', 'li1', 'li1+', 'ol']);
    expect(seen(latexToDoc(docToLatex(first)))).toEqual(seen(first));
  });

  it("reads back notex's own LaTeX export", () => {
    const first = doc('\\section*{Notes}\n\\begin{theorem}[Fermat]\\label{t} $a^p \\equiv a$ \\end{theorem}\n\\begin{equation}\\label{e} x = 1 \\end{equation}\nSee Theorem~\\ref{t} and \\eqref{e}.');
    const again = latexToDoc(docToLatex(first));
    expect(lines(again)).toEqual(lines(first));
  });
});
