// LaTeX -> math tree. Used for pasting LaTeX and for user snippets.
//
// Covers the structures the editor knows (fractions, roots, scripts,
// delimiters, accents, fonts, text, matrices); any other control sequence
// becomes a plain symbol, which KaTeX renders as-is. In snippets a `#` marks
// where the caret should land.

import { cmd, sym, type MCmd, type MNode, type MRow } from '../model';
import { BIG_OPS, CMDS } from './defs';
import { CD_ACROSS, CD_BLANK, CD_DIAGONAL, CD_DOWN, OWN_ARROW, readLook } from './cd';
import type { MCursor, Step } from './latex';

/** LaTeX command → [editor cmd name, number of braced args]. */
const COMMANDS: Record<string, [string, number]> = {
  '\\frac': ['frac', 2], '\\dfrac': ['dfrac', 2], '\\tfrac': ['frac', 2], '\\binom': ['binom', 2],
  '\\hat': ['hat', 1], '\\widehat': ['widehat', 1], '\\bar': ['bar', 1], '\\overline': ['bar', 1],
  '\\underline': ['underline', 1], '\\vec': ['vec', 1], '\\tilde': ['tilde', 1], '\\widetilde': ['tilde', 1],
  '\\dot': ['dot', 1], '\\ddot': ['ddot', 1], '\\mathbb': ['mathbb', 1], '\\mathcal': ['mathcal', 1],
  '\\mathfrak': ['mathfrak', 1], '\\mathbf': ['mathbf', 1], '\\boldsymbol': ['mathbf', 1], '\\mathrm': ['mathrm', 1],
  '\\boxed': ['boxed', 1], '\\cancel': ['cancel', 1], '\\operatorname': ['operatorname', 1],
  '\\overset': ['overset', 2], '\\underset': ['underset', 2],
  '\\text': ['text', 1], '\\textrm': ['text', 1], '\\mbox': ['text', 1], '\\textit': ['text', 1],
};

const LEFT_DELIMS: Record<string, string> = {
  '(': 'paren', '[': 'bracket', '\\{': 'brace', '\\lbrace': 'brace', '|': 'abs', '\\vert': 'abs', '\\lvert': 'abs',
  '\\|': 'norm', '\\Vert': 'norm', '\\lVert': 'norm', '\\langle': 'angle', '\\lfloor': 'floor', '\\lceil': 'ceil',
};

const ENVS: Record<string, string> = {
  pmatrix: 'pmatrix', bmatrix: 'bmatrix', vmatrix: 'vmatrix', Bmatrix: 'Bmatrix', Vmatrix: 'Vmatrix', matrix: 'matrix', smallmatrix: 'matrix', array: 'array',
  cases: 'cases', aligned: 'aligned', align: 'aligned', 'align*': 'aligned', gathered: 'aligned', split: 'aligned',
};

/** Tokens that carry no content in the tree. */
const IGNORED = new Set(['\\displaystyle', '\\textstyle', '\\limits', '\\nolimits', '\\left.', '\\right.', '\\middle']);

function tokenize(src: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < src.length; ) {
    const c = src[i];
    if (c === '\\') {
      const m = /^\\([a-zA-Z]+\*?|.)/s.exec(src.slice(i));
      if (!m) break;
      out.push(m[0]);
      i += m[0].length;
    } else if (c === '%') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (/\s/.test(c)) {
      // Collapse whitespace into one token; it only matters inside \text.
      if (out[out.length - 1] !== ' ') out.push(' ');
      while (i < src.length && /\s/.test(src[i])) i++;
    } else {
      out.push(c);
      i++;
    }
  }
  return out;
}

export type Parsed = { row: MRow; cursor: MCursor | null };

export function parseLatex(src: string): Parsed {
  // ($…$ round it taken off; not the $ of a \$ at the end)
  const s = src
    .trim()
    .replace(/^\$\$?|(?<!\\)\$\$?$/g, '')
    .replace(/^\\\[|\\\]$/g, '')
    .replace(/^\\\(|\\\)$/g, '')
    // (a blank as notex writes one, space underlined with what's typed in it in its middle: \blank,
    // its length in halves of an em; and as it once did, what's typed first, then the space)
    .replace(/\\underline\{\\hspace\{([\d.]+)em\}\\mathclap\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*?)\}\\hspace\{([\d.]+)em\}\}/g, (_, l: string, a: string, r: string) => `\\nxblank{${Math.round((+l + +r) * 2)}}{${a}}`)
    .replace(/\\underline\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*?)\\hspace\{([\d.]+)em\}\}/g, (_, a: string, w: string) => `\\nxblank{${Math.round(+w * 2)}}{${a}}`);
  const toks = tokenize(s);
  let p = 0;
  let cursor: MCursor | null = null;
  const ws = () => {
    while (toks[p] === ' ') p++;
  };

  /** One argument: a braced group, or a single atom. */
  const arg = (path: Step[]): MRow => {
    ws();
    if (toks[p] === '{') {
      p++;
      return row(path, ['}']);
    }
    return row(path, [], 1);
  };

  function readName(): string {
    ws();
    if (toks[p] !== '{') return '';
    p++;
    let n = '';
    while (p < toks.length && toks[p] !== '}') n += toks[p++];
    p++;
    return n.trim();
  }

  /** `\text{...}`: keep characters literally (spaces were dropped by the tokenizer, so re-read raw). */
  function textArg(): MRow {
    ws();
    if (toks[p] !== '{') return toks[p] ? [sym(toks[p++])] : [];
    p++;
    const out: MRow = [];
    let depth = 0;
    while (p < toks.length) {
      const t = toks[p++];
      if (t === '{') { depth++; continue; }
      if (t === '}') { if (depth-- === 0) break; continue; }
      out.push(sym(t === '\\ ' || t === '~' ? ' ' : t.length === 2 && t[0] === '\\' ? t[1] : t));
    }
    return out;
  }

  /** Parse nodes until a stop token (consumed) or, with `max`, until that many nodes. */
  function row(path: Step[], stops: string[], max = Infinity): MRow {
    const r: MRow = [];
    const at = (s: number): Step[] => [...path, { i: r.length, s }];

    while (p < toks.length && r.length < max) {
      const t = toks[p++];
      if (t === ' ') continue;
      if (stops.includes(t)) return r;
      if (t === '#') { cursor = { path, off: r.length }; continue; }
      // \displaystyle before a big operator: the operator at display size (else ignored)
      if (t === '\\displaystyle') {
        while (toks[p] === ' ') p++;
        if (BIG_OPS.has(toks[p])) r.push({ ...sym(toks[p++]), big: true });
        continue;
      }
      if (IGNORED.has(t)) continue;
      if (t === '{') { r.push(...row(path, ['}'])); continue; }

      if (t === '^' || t === '_') {
        const kind = t === '^' ? 'sup' : 'sub';
        const prev = r[r.length - 1];
        if (prev?.k === 'cmd' && prev.name === (kind === 'sup' ? 'sub' : 'sup')) {
          r.pop();
          const content = arg(at(kind === 'sub' ? 0 : 1));
          r.push(cmd('subsup', kind === 'sub' ? [content, prev.slots[0]] : [prev.slots[0], content]));
        } else r.push(cmd(kind, [arg(at(0))]));
        continue;
      }

      if (t === '\\left') {
        ws();
        const name = LEFT_DELIMS[toks[p++]] ?? 'paren';
        const body = row(at(0), ['\\right']);
        ws();
        p++; // the closing delimiter
        // (brackets round an array of centred columns with lines: a matrix with lines, as notex writes one)
        const only = body.length === 1 && body[0].k === 'cmd' && body[0].name === 'array' ? body[0] : null;
        const kind = { paren: 'pmatrix', bracket: 'bmatrix', abs: 'vmatrix', brace: 'Bmatrix', norm: 'Vmatrix' }[name];
        if (only && kind && /^c*$/.test(only.align ?? '') && (only.vlines || only.hlines)) {
          const { align: _, ...m } = only;
          r.push({ ...m, name: kind });
          continue;
        }
        r.push(cmd(name, [body]));
        continue;
      }

      if (t === '(' || t === '[' || t === '\\{' || t === '\\lceil' || t === '\\lfloor' || t === '\\langle') {
        // Plain brackets become delimiter nodes when they are matched (a ceiling's, a floor's and
        // angle brackets too, as notex writes them when what's in them is a line high).
        const close = ({ '(': ')', '[': ']', '\\{': '\\}', '\\lceil': '\\rceil', '\\lfloor': '\\rfloor', '\\langle': '\\rangle' } as Record<string, string>)[t];
        if (hasMatch(toks, p, t, close)) r.push(cmd(LEFT_DELIMS[t], [row(at(0), [close])]));
        else r.push(sym(t));
        continue;
      }

      if (t === '\\sqrt') {
        ws();
        if (toks[p] === '[') {
          p++;
          const n = row(at(0), [']']);
          r.push(cmd('root', [n, arg(at(1))]));
        } else r.push(cmd('sqrt', [arg(at(0))]));
        continue;
      }

      if (t === '\\nxcd') {
        // (how the arrow typed after it is drawn in a commutative diagram, as a diagram read in from tikz-cd says it)
        const look = readLook(readName());
        const next = row(path, [], 1)[0];
        if (next) r.push(next.k === 'sym' && look ? { ...next, cd: look } : next);
        continue;
      }

      if (t === '\\nxblank') {
        // (its length, then what's typed in it: see above)
        const w = Number(arg([]).map((n) => (n.k === 'sym' ? n.v : '')).join('')) || 12;
        r.push({ ...cmd('blank', [arg(at(0))]), width: Math.max(2, Math.min(80, w)) });
        continue;
      }

      if (t === '\\overbrace' || t === '\\underbrace') {
        const body = arg(at(0));
        ws();
        const label = toks[p] === '^' || toks[p] === '_' ? (p++, arg(at(1))) : [];
        r.push(cmd(t.slice(1), [body, label]));
        continue;
      }

      if (t === '\\begin') {
        const env = readName();
        // (an array's columns: its l, c and r kept, and the lines between them; the rest not)
        const raw = env === 'array' ? readName() : '';
        const spec = raw.replace(/[^lcr]/g, '');
        const vlines: number[] = [];
        let seen = 0;
        for (const ch of raw) {
          if ('lcr'.includes(ch)) seen++;
          else if (ch === '|' && seen > 0 && !vlines.includes(seen - 1)) vlines.push(seen - 1);
        }
        const hlines: number[] = [];
        const base = r.length;
        const cells: MRow[] = [];
        const lens: number[] = [];
        let n = 0;
        while (p < toks.length) {
          // (a line over a row: under the one before it)
          ws();
          while (n === 0 && (toks[p] === '\\hline' || toks[p] === '\\hdashline')) {
            if (lens.length && !hlines.includes(lens.length - 1)) hlines.push(lens.length - 1);
            p++;
            ws();
          }
          cells.push(row([...path, { i: base, s: cells.length }], ['&', '\\\\', '\\end']));
          n++;
          const sep = toks[p - 1];
          if (sep === '\\\\') lens.push(n), (n = 0);
          else if (sep === '\\end') { readName(); break; }
          else if (sep !== '&') break;
        }
        if (n) lens.push(n);
        // A trailing `\\` leaves an empty last row.
        if (lens.length > 1 && lens[lens.length - 1] === 1 && !cells[cells.length - 1].length) lens.pop(), cells.pop();
        const width = Math.max(1, ...lens);
        const grid: MRow[] = [];
        let k = 0;
        for (const len of lens) {
          for (let c = 0; c < width; c++) grid.push(c < len ? cells[k + c] : []);
          k += len;
        }
        const node = cmd(ENVS[env] ?? 'matrix', grid, width);
        if (env === 'array') node.align = spec.padEnd(width, spec.slice(-1) || 'l').slice(0, width);
        // (lines between columns and rows only: none past the last)
        const vs = vlines.filter((k) => k < width - 1), hs = hlines.filter((k) => k < lens.length - 1);
        if (env === 'array' && vs.length) node.vlines = vs;
        if (env === 'array' && hs.length) node.hlines = hs;
        r.push(asDiagram(node) ?? node);
        continue;
      }

      const c = COMMANDS[t];
      if (c) {
        const [name, n] = c;
        if (CMDS[name]?.text) {
          r.push(cmd(name, [textArg()]));
          continue;
        }
        const slots: MRow[] = [];
        for (let k = 0; k < n; k++) slots.push(arg(at(k)));
        r.push(cmd(name, slots));
        continue;
      }

      if (t === '}' || t === '&' || t === '\\\\') continue; // unmatched / stray structure
      r.push(sym(t === '~' ? '\\ ' : t));
    }
    return r;
  }

  return { row: row([], []), cursor };
}

/** The stretching arrows a diagram's cells across are written with, and the arrow typed for each (the first that draws it). */
const X_TYPED = new Map<string, string>();
for (const [typed, [, , x]] of Object.entries(CD_ACROSS)) if (x && !X_TYPED.has(x)) X_TYPED.set(x, typed);
/** The same for the big arrows down the page. */
const BIG_TYPED = new Map<string, string>();
for (const [typed, [, , big]] of Object.entries(CD_DOWN)) if (!BIG_TYPED.has(big)) BIG_TYPED.set(big, typed);

/**
 * An array written as a commutative diagram is (see cdLatex in defs.ts): one of centred columns,
 * an odd number each way, whose cells between objects are arrows (\xrightarrow{\;f\;} or another
 * stretching arrow across, \Big\downarrow\rlap{$\scriptstyle g$} or another big arrow down, or an
 * arrow as typed), \quad, or empty. The diagram, with each arrow as it's typed there (nothing
 * typed for the usual one, its label alone); else null.
 */
function asDiagram(node: MCmd): MCmd | null {
  const cols = node.cols ?? 1, rows = node.slots.length / cols;
  if (node.name !== 'array' || !/^c+$/.test(node.align ?? '') || cols % 2 === 0 || rows % 2 === 0 || cols * rows < 2) return null;
  const v = (n: MNode | undefined) => (n?.k === 'sym' ? n.v : '');
  let arrows = 0;
  const slots: MRow[] = [];
  for (let s = 0; s < node.slots.length; s++) {
    const row = Math.floor(s / cols), col = s % cols;
    let cell = node.slots[s];
    const across = row % 2 === 0 && col % 2 === 1, down = row % 2 === 1 && col % 2 === 0;
    const typed = across ? X_TYPED.get(v(cell[0])) : down && v(cell[0]) === '\\Big' ? BIG_TYPED.get(v(cell[1])) : undefined;
    if (across && typed) {
      cell = cell.slice(1);
      if (v(cell[0]) === '\\;' && v(cell.at(-1)) === '\\;') cell = cell.slice(1, -1);
      else if (cell.length === 1 && v(cell[0]) === '\\quad') cell = [];
      // (the usual arrow, to the right, has nothing typed for it: its label alone)
      if (typed !== '\\rightarrow') cell = [sym(typed), ...cell];
      arrows++;
    } else if (down && typed) {
      cell = cell.slice(2);
      if (v(cell[0]) === '\\rlap' && v(cell[1]) === '$' && v(cell[2]) === '\\scriptstyle' && v(cell.at(-1)) === '$') cell = cell.slice(3, -1);
      if (typed !== '\\downarrow') cell = [sym(typed), ...cell];
      arrows++;
    } else if ((across || down) && !cell.length) {
      // (no arrow between two objects is \quad as typed: an empty cell there is an arrow)
      const [a, b] = across ? [s - 1, s + 1] : [s - cols, s + cols];
      if (node.slots[a].length && node.slots[b].length) cell = [sym('\\quad')];
    } else if (across || down) {
      if (OWN_ARROW.test(v(cell[0]))) arrows += +/arrow|^\\(to|gets|mapsto)$/.test(v(cell[0]));
      else if (!(cell.length === 1 && CD_BLANK.test(v(cell[0])))) return null;
    } else if (row % 2 === 1 && CD_DIAGONAL[v(cell[0])]) arrows++;
    slots.push(cell);
  }
  // (one arrow at least: = and | between objects alone could be a table's)
  return arrows ? cmd('cd', slots, cols) : null;
}

function hasMatch(toks: string[], from: number, open: string, close: string): boolean {
  let depth = 0;
  for (let i = from; i < toks.length; i++) {
    if (toks[i] === open) depth++;
    else if (toks[i] === close && depth-- === 0) return true;
  }
  return false;
}

/** Where the caret should go after inserting a parsed row: the `#`, else the first empty slot, else the end. */
export function caretFor(parsed: Parsed): MCursor {
  if (parsed.cursor) return parsed.cursor;
  const find = (row: MRow, path: Step[]): MCursor | null => {
    for (let i = 0; i < row.length; i++) {
      const n = row[i];
      if (n.k !== 'cmd') continue;
      for (let s = 0; s < n.slots.length; s++) {
        const sp = [...path, { i, s }];
        if (!n.slots[s].length) return { path: sp, off: 0 };
        const f = find(n.slots[s], sp);
        if (f) return f;
      }
    }
    return null;
  };
  return find(parsed.row, []) ?? { path: [], off: parsed.row.length };
}
