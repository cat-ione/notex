import { describe, expect, it } from 'vitest';
import { toLatex, toLatexWrapped, type MCursor } from './latex';
import { parseLatex } from './parse';
import { tikzcdToArray } from './tikzcd';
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

  it("says what it can't keep: bends, arrows longer than a step, a second arrow between the same objects", () => {
    const { lost } = tikzcdToArray(String.raw`A \arrow[rr, bend left] & B \arrow[d] \arrow[d, "g"] & C \\ & D &`);
    expect([...lost].sort()).toEqual(['arrows longer than one step', 'the bends of curved arrows', 'two arrows between the same objects']);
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
