import { describe, expect, it } from 'vitest';
import { toLatex, toLatexWrapped, type MCursor } from './latex';
import { parseLatex } from './parse';
import { tikzcdToArray, xyToTikzcd } from './tikzcd';
import type { MCmd } from '../model';

const noWraps = () => ({ before: new Map(), after: new Map() });
/** A diagram written as notex writes it, as tikz-cd. */
const tikz = (tex: string) => toLatexWrapped(parseLatex(tex).row, noWraps(), true);
/** The diagram as notex writes it, after going out as tikz-cd and back. */
const back = (tex: string) => {
  const body = tikz(tex).replace(/^\\begin\{tikzcd\}/, '').replace(/\\end\{tikzcd\}$/, '');
  return toLatex(parseLatex(tikzcdToArray(body).tex).row);
};

const SQUARE = String.raw`\begin{array}{ccc}A & \xrightarrow{\;f\;} & B \\ \Big\downarrow\rlap{$\scriptstyle g$} & & \Big\downarrow\rlap{$\scriptstyle h$} \\ C & \xrightarrow{\;k\;} & D\end{array}`;
const OWN = String.raw`\begin{array}{ccc}A & \hookrightarrow i & B \\ \uparrow p & & \Big\Vert \\ C & \xleftarrow{\;k\;} & D\end{array}`;
const TRIANGLE = String.raw`\begin{array}{ccc}A & \xrightarrow{\;f\;} & B \\ & \searrow h & \Big\downarrow\rlap{$\scriptstyle g$} \\ & & C\end{array}`;

describe('commutative diagrams as tikz-cd', () => {
  it('a square comes out with each object followed by its arrows and their labels', () => {
    expect(parseLatex(SQUARE).row[0]).toMatchObject({ k: 'cmd', name: 'cd' });
    expect(tikz(SQUARE)).toBe('\\begin{tikzcd}\nA \\arrow[r, "f"] \\arrow[d, "g"] & B \\arrow[d, "h"] \\\\\nC \\arrow[r, "k"] & D\n\\end{tikzcd}');
  });

  it('arrows typed in a cell keep their style, and the labels of ones going left or up stay where the page has them', () => {
    expect(tikz(OWN)).toBe('\\begin{tikzcd}\nA \\arrow[r, "i", hook] & B \\arrow[d, equal] \\\\\nC \\arrow[u, "p"\'] & D \\arrow[l, "k"\']\n\\end{tikzcd}');
  });

  it('a diagonal arrow goes from the object at one corner of its cell to the one at the other', () => {
    expect(tikz(TRIANGLE)).toBe('\\begin{tikzcd}\nA \\arrow[r, "f"] \\arrow[dr, "h"] & B \\arrow[d, "g"] \\\\\n & C\n\\end{tikzcd}');
  });

  it('read back, each is the same diagram', () => {
    for (const d of [SQUARE, OWN, TRIANGLE]) expect(back(d)).toBe(toLatex(parseLatex(d).row));
  });

  it('two objects with no arrow between them have \\quad between them, which stays no arrow', () => {
    const { tex } = tikzcdToArray(String.raw`A \arrow[d] & B \arrow[d] \\ C & D`);
    expect(tex).toBe(String.raw`\begin{array}{ccc}A & \quad & B \\ \Big\downarrow &  & \Big\downarrow \\ C & \quad & D\end{array}`);
    expect(toLatex(parseLatex(tex).row).replace(/\s+/g, ' ')).toBe(tex.replace(/\s+/g, ' '));
  });

  it('a label in braces, the short \\ar and the older \\arrow{r}{f} are read', () => {
    const { tex, lost } = tikzcdToArray(String.raw`A \ar[r, "{f,g}"] & B \arrow{d}{h} \\ & C`);
    expect(tex).toBe(String.raw`\begin{array}{ccc}A & \xrightarrow{\;f,g\;} & B \\  &  & \Big\downarrow\rlap{$\scriptstyle h$} \\  &  & C\end{array}`);
    expect(lost.size).toBe(0);
  });

  it('a cell shown as typed, as A ≅ B or an arrow notex does not draw, is a phantom arrow’s label, and reads back as typed', () => {
    const d = String.raw`\begin{array}{ccc}A & \cong & B \\ \rightleftarrows & & \Big\downarrow \\ C & \xrightarrow{\quad} & D\end{array}`;
    expect(tikz(d)).toBe('\\begin{tikzcd}\nA \\arrow[r, "\\cong", phantom] \\arrow[d, "\\rightleftarrows", phantom] & B \\arrow[d] \\\\\nC \\arrow[r] & D\n\\end{tikzcd}');
    expect(back(d)).toBe(toLatex(parseLatex(d).row));
    // (a phantom arrow with a plain label across: no arrow there; in a diagonal's cell, the label alone)
    expect(tikzcdToArray(String.raw`A \arrow[r, phantom, "x"] \arrow[dr, phantom, "\lrcorner"] & B \\ C & D`).tex).toBe(
      String.raw`\begin{array}{ccc}A & \quad & B \\ \quad & \lrcorner & \quad \\ C & \quad & D\end{array}`,
    );
  });

  it("says what it can't keep: a third arrow between two objects with no room for it", () => {
    const { lost } = tikzcdToArray(String.raw`A \arrow[r] \arrow[r, "g"] \arrow[r, "h"] & B`);
    expect([...lost]).toEqual(['arrows with no room for them']);
  });
});

/** A tikz-cd diagram read in, as notex has it (its cells), and out again as tikz-cd. */
const through = (body: string) => {
  const { tex, lost } = tikzcdToArray(body);
  const root = parseLatex(tex).row, n = root[0] as MCmd;
  return { n, lost, out: toLatexWrapped(root, noWraps(), true) };
};
const cellOf = (n: MCmd, s: number) => n.slots[s].map((x) => (x.k === 'sym' ? { v: x.v, ...(x.cd ? { cd: x.cd } : {}) } : { cmd: x.name }));

describe('commutative diagrams with bent, longer and looping arrows', () => {
  it('an arrow bent over the next object shares the cell of the straight one, saying where it goes, and goes out as it came in', () => {
    const { n, lost, out } = through(String.raw`X \arrow[r] \arrow[rr, bend left, "h"] & Y \arrow[r] & Z`);
    expect(lost.size).toBe(0);
    expect(cellOf(n, 1)).toEqual([{ v: '\\rightarrow', cd: { bend: 30, to: [0, 2] } }, { v: '\\rightarrow' }, { cmd: 'sup' }]);
    expect(out).toBe('\\begin{tikzcd}\nX \\arrow[rr, "h", bend left] \\arrow[r] & Y \\arrow[r] & Z\n\\end{tikzcd}');
  });

  it('two arrows bent apart between the same objects keep their bends, and their labels go outside them', () => {
    const body = String.raw`A \arrow[r, "f", bend left] \arrow[r, "g"', bend right=50] & B`;
    const { n, out } = through(body);
    expect(cellOf(n, 1)).toEqual([{ v: '\\rightarrow', cd: { bend: 30 } }, { v: '\\rightarrow', cd: { bend: -50 } }, { cmd: 'subsup' }]);
    expect(out).toBe(`\\begin{tikzcd}\n${body}\n\\end{tikzcd}`);
  });

  it('two arrows shifted apart, one each way, are a pair, side by side', () => {
    const body = String.raw`A \arrow[r, "F", shift left] & B \arrow[l, "G", shift left]`;
    const { n, out } = through(body);
    expect(cellOf(n, 1)).toEqual([{ v: '\\rightarrow' }, { v: '\\leftarrow' }, { cmd: 'subsup' }]);
    expect(out).toBe(`\\begin{tikzcd}\n${body}\n\\end{tikzcd}`);
  });

  it('a pullback: a dashed diagonal, and bent arrows two objects one way and one the other, each in a cell next to where it starts', () => {
    const body = String.raw`X \arrow[drr, bend left] \arrow[ddr, bend right] \arrow[dr, "\exists!", dashed] & & \\ & P \arrow[r] \arrow[d] & B \arrow[d] \\ & A \arrow[r] & C`;
    const { n, lost, out } = through(body);
    expect(lost.size).toBe(0);
    expect(cellOf(n, 1)).toEqual([{ v: '\\rightarrow', cd: { bend: 30, to: [1, 2] } }]);
    expect(cellOf(n, 5)).toEqual([{ v: '\\downarrow', cd: { bend: -30, to: [2, 1] } }]);
    expect(cellOf(n, 6)[0]).toEqual({ v: '\\searrow', cd: { dash: true } });
    expect(out.split('\n')).toEqual([
      '\\begin{tikzcd}',
      String.raw`X \arrow[drr, bend left] \arrow[ddr, bend right] \arrow[dr, "\exists !", dashed] &  &  \\`,
      String.raw` & P \arrow[r] \arrow[d] & B \arrow[d] \\`,
      String.raw` & A \arrow[r] & C`,
      '\\end{tikzcd}',
    ]);
  });

  it('a loop is typed after its object, on the side it was', () => {
    const { n, out } = through(String.raw`A \arrow[loop left, "f"] \arrow[r] & B`);
    expect(cellOf(n, 0)).toEqual([{ v: 'A' }, { v: '\\circlearrowright', cd: { side: 'left' } }, { v: 'f' }]);
    expect(out).toBe('\\begin{tikzcd}\nA \\arrow[loop left, "f"] \\arrow[r] & B\n\\end{tikzcd}');
  });

  it('a loop typed with no side takes the first free one: over its object, else at its right…', () => {
    const tex = (d: string) => toLatexWrapped(parseLatex(d).row, noWraps(), true);
    expect(tex(String.raw`\begin{array}{ccc}A \circlearrowright f & \xrightarrow{\quad} & B\end{array}`)).toContain('A \\arrow[loop above, "f"] \\arrow[r] & B');
    expect(tex(String.raw`\begin{array}{ccc}C & & \\ \Big\downarrow & & \\ A \circlearrowleft & \xrightarrow{\quad} & B\end{array}`)).toContain('A \\arrow[loop below]');
  });

  it('on the page, a bent arrow is its label, saying how it bends, and room for the bend is left over it', () => {
    const { tex } = tikzcdToArray(String.raw`A \arrow[r, bend left, "f"] & B`);
    const root = parseLatex(tex).row, id = (root[0] as MCmd).id, page = toLatex(root, true);
    expect(page).toContain(`\\htmlData{nxfrom=${id}-0, nxto=${id}-2, nxbend=30}`);
    expect(page).toMatch(/\\vphantom\{\\raisebox\{[\d.]+em\}\{x\}\}/);
    // (in a file, an arrow of its cell)
    expect(toLatex(root)).toContain('\\xrightarrow{\\;f\\;}');
  });
});

describe('commutative diagrams as xymatrix', () => {
  it('go out with each arrow’s style, bend, shift and label, and loops, for the xy package', () => {
    const body = String.raw`X \arrow[loop above, "l"] \arrow[r, hook, "i"] \arrow[rr, bend left, "h"] & Y \arrow[r, "g"] \arrow[d, shift left, "p"] & Z \\ & W \arrow[u, shift left, "q"] \arrow[ur, dashed, "e"] &`;
    const xy = toLatexWrapped(parseLatex(tikzcdToArray(body).tex).row, noWraps(), 'xy');
    expect(xy.split('\n')).toEqual([
      '\\xymatrix{',
      String.raw`X \ar@(ul,ur)^{l} \ar@{^{(}->}[r]^{i} \ar@/^1.5pc/[rr]^{h} & Y \ar[r]^{g} \ar@<0.5ex>[d]^{p} & Z \\`,
      String.raw` & W \ar@<0.5ex>[u]^{q} \ar@{-->}[ur]^{e} & `,
      '}',
    ]);
  });

  it('an xymatrix read in is the diagram it draws: labels, styles, bends, shifts and loops', () => {
    const xy = String.raw`A \ar[r]^{f} \ar[d]_g \ar@{-->}[dr]|{h} & B \ar@/^/[d]^{k} \ar@/_2pc/[d]_{m} \\ C \ar@(dl,ul)^{l} \ar@{^{(}->}[r] & D \ar@<1ex>[l]^{u} \ar@{=>}[u]`;
    expect(xyToTikzcd(xy)).toBe(
      String.raw`A \arrow[r, "{f}"]\arrow[d, "{g}"']\arrow[dr, dashed, "{h}"]& B \arrow[d, bend left, "{k}"]\arrow[d, bend right=50, "{m}"']\\ C \arrow[loop left, "{l}"]\arrow[r, hook]& D \arrow[l, shift left, "{u}"]\arrow[u, Rightarrow]`,
    );
    const { out, lost } = through(xyToTikzcd(xy));
    expect(lost.size).toBe(0);
    expect(out.split('\n')).toEqual([
      '\\begin{tikzcd}',
      String.raw`A \arrow[r, "f"] \arrow[d, "g"] \arrow[dr, "h", dashed] & B \arrow[d, "m"', bend right=50] \arrow[d, "k", bend left] \\`,
      String.raw`C \arrow[loop left, "l"] \arrow[r, hook, shift left] & D \arrow[u, Rightarrow] \arrow[l, "u", shift left]`,
      '\\end{tikzcd}',
    ]);
  });
});

describe('commutative diagrams on the page', () => {
  it('a diagonal arrow is its label alone, saying which objects it joins, for the page to draw the line', () => {
    const root = parseLatex(TRIANGLE).row, id = (root[0] as MCmd).id;
    const page = toLatex(root, true);
    expect(page).toContain(`\\htmlData{nxcd=${id}-0}`);
    expect(page).toContain(`\\htmlData{nxcd=${id}-8}`);
    expect(page).toMatch(new RegExp(`\\\\htmlData\\{nxfrom=${id}-0, nxto=${id}-8\\}\\{\\\\htmlClass\\{nx-diag\\}\\{\\\\scriptstyle .*h`));
    expect(page).not.toContain('\\searrow');
    // (while it's edited, the arrow shows as typed)
    const cur: MCursor = { path: [{ i: 0, s: 4 }], off: 0 };
    expect(toLatex(root, true, cur)).toContain('\\searrow');
  });
});
