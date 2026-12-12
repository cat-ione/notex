// Math tree -> LaTeX.
//
// With `anchors` on, every node is wrapped in \htmlData{nx=<id>} so the DOM
// that KaTeX produces can be mapped back to nodes (for the caret, hints and
// arrow endpoints). KaTeX treats these wrappers as transparent for spacing.

import type { MCmd, MNode, MRow } from '../model';
import { BIG_OPS, CMDS, blankWidth } from './defs';
import { cdLatex, type CdPart } from './cd';
import { cdToTikz, cdToXy } from './tikzcd';

export type Step = { i: number; s: number };
/**
 * A caret in a formula. `auto`: LaTeX-style script slots being typed into, innermost last
 * (see settleAuto in ./edit): where each is, and whether it was opened with `(` / `{`.
 */
export type MCursor = {
  path: Step[];
  off: number;
  auto?: { path: Step[]; grouped: boolean }[];
  /** The node a space was typed after: auto-replacements don't reach back past it (`x in`). */
  brk?: string | null;
};

/** A selected range [s, e) of the row at `path` (aligned to base+script groups). */
export type MSelRange = { path: Step[]; s: number; e: number };

/** Extra LaTeX to emit right before / after particular nodes (used by export to wrap drawn-on ranges). */
export type Wraps = { before: Map<string, string>; after: Map<string, string> };

/** (`tikzcd`: commutative diagrams as tikz-cd writes them, for a LaTeX file, or 'xy' as xymatrix; KaTeX draws them as arrays) */
// (`tags`: a formula that is one aligned block numbered row by row, each row's number)
type Opts = { anchors: boolean; cursor: MCursor | null; sel: MSelRange | null; wraps?: Wraps; tikzcd?: boolean | 'xy'; tags?: string[] };

const SEL_OPEN = '\\htmlClass{nx-sel}{';
const CARET = '\\htmlClass{nx-caret}{}';
const CARET_PRE_SCRIPT = '\\htmlClass{nx-caret nx-caret-script}{}';
const EMPTY = '\\htmlClass{nx-empty}{\\square}';

/** Characters LaTeX reads as commands, written to print as themselves in text. */
export const TEXT_ESC: Record<string, string> = {
  '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '#': '\\#', $: '\\$', '%': '\\%', '&': '\\&',
  _: '\\_', '^': '\\textasciicircum{}', '~': '\\textasciitilde{}',
};

export function toLatex(root: MRow, anchors = false, cursor: MCursor | null = null, sel: MSelRange | null = null, tags?: string[]): string {
  return row(root, [], { anchors, cursor, sel, tags }, false);
}

/** The one aligned block a formula is (lined-up equations), or null. */
export const alignedOf = (root: MRow): MCmd | null => (root.length === 1 && root[0].k === 'cmd' && root[0].name === 'aligned' ? root[0] : null);

/** A formula that is one aligned block: each of its rows as LaTeX (its cells between &), for an align numbering each row; null if it isn't one. */
export function alignedRows(root: MRow, wraps?: Wraps): string[] | null {
  const n = alignedOf(root);
  if (!n) return null;
  const o: Opts = { anchors: false, cursor: null, sel: null, wraps };
  const cols = n.cols ?? 1, cells = n.slots.map((sl, s) => row(sl, [{ i: 0, s }], o, false));
  return Array.from({ length: Math.ceil(cells.length / cols) }, (_, r) => cells.slice(r * cols, (r + 1) * cols).join(' & '));
}

/** Plain LaTeX with `wraps` inserted around the given nodes (`tikzcd`: commutative diagrams as tikz-cd, for a LaTeX file, or 'xy' as xymatrix). */
export function toLatexWrapped(root: MRow, wraps: Wraps, tikzcd: boolean | 'xy' = false): string {
  return row(root, [], { anchors: false, cursor: null, sel: null, wraps, tikzcd }, false);
}

const pathEq = (a: Step[], b: Step[]) => a.length === b.length && a.every((x, i) => x.i === b[i].i && x.s === b[i].s);

const isScript = (n: MNode | undefined) => n?.k === 'cmd' && !!CMDS[n.name]?.script;

/** Characters that would break the surrounding LaTeX if emitted raw. */
const MATH_ESC: Record<string, string> = {
  '{': '\\{', '}': '\\}', '#': '\\#', '%': '\\%', '&': '\\&', $: '\\$', _: '\\_', '^': '\\hat{}', '\\': '\\backslash ', '~': '\\sim ',
};

/** A slot's path as a word for an attribute (`0-5_2-1`), and back. */
export const slotKey = (path: Step[]) => path.map((p) => `${p.i}-${p.s}`).join('_');
export const slotPath = (key: string): Step[] =>
  key.split('_').map((p) => {
    const [i, s] = p.split('-').map(Number);
    return { i, s };
  });

function symLatex(v: string) {
  if (MATH_ESC[v]) return MATH_ESC[v];
  // Separate control words from following letters: `\alpha x`.
  return /\\[a-zA-Z]+$/.test(v) ? v + ' ' : v;
}

/** Row `r` as LaTeX (`from`: leave out the nodes before it, keeping the others' paths). */
function row(r: MRow, path: Step[], o: Opts, text: boolean, from = 0): string {
  const hasCaret = !!o.cursor && pathEq(o.cursor.path, path);
  const off = hasCaret ? o.cursor!.off : -1;
  const sel = o.anchors && o.sel && pathEq(o.sel.path, path) ? o.sel : null;

  if (r.length === 0) {
    if (!o.anchors) return '';
    // (an empty slot's box says which slot it is: a click on it goes in there, see Editor.mathAt)
    const box = text ? '\\square' : EMPTY;
    const body = (hasCaret ? CARET : '') + (path.length ? `\\htmlData{nxslot=${slotKey(path)}}{${box}}` : box);
    return hasCaret && path.length ? `\\htmlClass{nx-active-row}{${body}}` : body;
  }

  let out = '';
  let i = from;
  while (i < r.length) {
    const n = r[i];
    if (sel && i === sel.e) out += '}';
    if (sel && i === sel.s) out += SEL_OPEN;
    // A caret right before a script would steal the script from its base, so
    // emit it after the script and let the overlay position it at the script.
    if (i === off) out += isScript(n) && i > 0 ? '' : CARET;
    out += o.wraps?.before.get(n.id) ?? '';

    if (n.k === 'sym' && BIG_OPS.has(n.v) && (o.anchors || n.big) && !text) {
      // Keep big operators and their limits in one group so limits stay attached.
      // A caret among the limits goes after them (anything between the operator and
      // its limits would take the limits from it); the overlay puts it in place.
      let j = i + 1;
      // (at display size: in its own group with its limits, as {\displaystyle \int_0^1})
      let inner = (n.big ? '\\displaystyle ' : '') + symLatex(n.v);
      let caret = false;
      while (j < r.length && isScript(r[j])) {
        if (j === off) caret = true;
        inner += cmdLatex(r[j] as MCmd, path, j, o, false);
        j++;
      }
      out += (o.anchors ? `\\htmlData{nx=${n.id}}{${inner}}` : `{${inner}}`) + (caret ? CARET_PRE_SCRIPT : '');
      i = j;
      continue;
    }

    if (isScript(n)) {
      const prev = r[i - 1];
      const needBase = i === 0 || isScript(prev);
      out += (needBase ? '{}' : '') + cmdLatex(n as MCmd, path, i, o, false);
      if (i === off && i > 0) out += CARET_PRE_SCRIPT;
    } else if (n.k === 'sym' && n.ref) {
      // a reference: its label as text (on the page, in the link colour), or the words it has of its own
      const label = `\\text{${[...(n.say ?? n.v)].map((c) => TEXT_ESC[c] ?? c).join('')}}`;
      out += o.anchors ? `\\htmlData{nx=${n.id}}{\\htmlClass{nx-ref}{${label}}}` : !n.say && /^\(\d+\)$/.test(n.v) ? `\\eqref{nx:${n.ref}}` : label;
    } else if (n.k === 'sym') {
      const v = text ? (TEXT_ESC[n.v] ?? n.v) : symLatex(n.v);
      out += o.anchors ? `\\htmlData{nx=${n.id}}{${v}}` : v;
    } else {
      const l = cmdLatex(n, path, i, o, text);
      out += o.anchors ? `\\htmlData{nx=${n.id}}{${l}}` : l;
    }
    out += o.wraps?.after.get(n.id) ?? '';
    i++;
  }
  if (off === r.length) out += CARET;
  if (sel && sel.e === r.length) out += '}';

  return hasCaret && path.length && o.anchors ? `\\htmlClass{nx-active-row}{${out}}` : out;
}

/** Commands no taller than the line they're in: a font's, an operator's name. */
const LINE_HIGH = new Set(['operatorname', 'mathrm', 'mathbf', 'mathbb', 'mathcal', 'mathfrak']);

function cmdLatex(n: MCmd, path: Step[], i: number, o: Opts, inText: boolean): string {
  const def = CMDS[n.name];
  if (!def) return `\\text{?${n.name}}`;
  const slots = n.slots.map((sl, s) => {
    // an empty script, or a grid's empty cell (an aligned block's column left empty on purpose),
    // shows its box only while the formula is being edited
    if ((def.script || def.grid) && !sl.length && !o.cursor) return '';
    // (a blank's answer not given: nothing to see, but on the page a place to click into it)
    if (def.quiet && !sl.length && !o.cursor) return o.anchors ? `\\htmlData{nxslot=${slotKey([...path, { i, s }])}}{\\phantom{x}}` : '';
    const r = row(sl, [...path, { i, s }], o, !!def.text);
    // Scripts have no wrapper of their own (they need a base), so the slot carries the anchor.
    return def.script && o.anchors ? `\\htmlData{nx=${n.id}}{${r}}` : r;
  });
  if (def.text && n.slots[0].length === 0 && o.anchors && !inText) {
    const hasCaret = !!o.cursor && pathEq(o.cursor.path, [...path, { i, s: 0 }]);
    return (hasCaret ? CARET : '') + EMPTY;
  }
  // a commutative diagram: its arrows' labels written apart, after the arrow typed (see cdLatex)
  if (n.name === 'cd') {
    // (a part of a cell: what follows a node in it, up to another, or a script's slot, a pair's label)
    const part = (s: number, p: CdPart) => {
      const cell = n.slots[s];
      if ('node' in p) {
        const sc = cell[p.node] as MCmd;
        return row(sc.slots[p.slot], [...path, { i, s }, { i: p.node, s: p.slot }], o, false);
      }
      const to = p.to ?? cell.length;
      return p.from < to ? row(cell.slice(0, to), [...path, { i, s }], o, false, p.from) : '';
    };
    return o.tikzcd ? (o.tikzcd === 'xy' ? cdToXy : cdToTikz)(n, slots, part) : cdLatex(n, slots, part, { editing: !!o.cursor, page: o.anchors });
  }
  // a blank on the page: each half of its line an unseen box, there to click in, that leads into it
  // (a space alone is a margin, with nothing to click)
  if (n.name === 'blank' && o.anchors) {
    const half = `\\htmlData{nx=${n.id}}{\\phantom{\\rule{${blankWidth(n) / 2}em}{0.8em}}}`;
    return `\\underline{${half}\\mathclap{${slots[0]}}${half}}`;
  }
  // a formula numbered row by row: an align, each row with its number
  if (o.tags && !path.length && n.name === 'aligned') {
    const cols = n.cols ?? 1, rows = Array.from({ length: Math.ceil(slots.length / cols) }, (_, r) => slots.slice(r * cols, (r + 1) * cols).join(' & '));
    return `\\begin{align*}${rows.map((r, k) => `${r} \\tag{${o.tags![k] ?? ''}}`).join(' \\\\ ')}\\end{align*}`;
  }
  // (taller than a line: what has a command in it, but for text and a font's, a line high as they are)
  const tall = n.slots.some((sl) => sl.some((x) => x.k === 'cmd' && !CMDS[x.name]?.text && !LINE_HIGH.has(x.name)));
  return def.latex(slots, n.cols, tall, n);
}
