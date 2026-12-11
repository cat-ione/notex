// Commutative diagrams as tikz-cd writes them: notex's \cd grid (objects in the even rows' even
// columns, an arrow in each cell between two, see cdArrow in defs.ts) out as a tikzcd environment
// for a LaTeX file, and a tikzcd environment read back in as that grid (an array, which the
// formula reader takes for a diagram).

import type { MCmd } from '../model';
import { OWN_ARROW, cdArrow } from './defs';

/** Which way an arrow goes, as tikz-cd says it: d, ur, ll… (objects are every other cell of the grid). */
const way = (rows: number, cols: number) => 'd'.repeat(Math.max(0, rows)) + 'u'.repeat(Math.max(0, -rows)) + 'r'.repeat(Math.max(0, cols)) + 'l'.repeat(Math.max(0, -cols));

/** A label as a tikz-cd option: in quotes, in braces if it has a comma, quote, bracket or = in it; ' puts it on the other side. */
const quoted = (label: string, swap: boolean) => (label ? `"${/[,"\]=]/.test(label) ? `{${label}}` : label}"${swap ? "'" : ''}` : '');

/**
 * Commutative diagram `n` as a tikzcd environment (`tex`, its cells' LaTeX; `rest(s)`, cell `s`
 * without the arrow it starts with): each object with its arrows after it, their labels where the
 * page has them (over an arrow across, at the right of one down the page). A cell between objects
 * shown as typed (an arrow notex doesn't draw itself) is a phantom arrow's label, so it shows the same.
 */
export function cdToTikz(n: MCmd, tex: string[], rest: (s: number) => string): string {
  const cols = n.cols ?? 1, rows = n.slots.length / cols;
  const arrows = new Map<number, string[]>();
  for (let s = 0; s < n.slots.length; s++) {
    const row = Math.floor(s / cols), col = s % cols;
    let a = cdArrow(n, s);
    // (from the object above it, at its left or both)
    if (a === null && (row % 2 || col % 2) && n.slots[s].length) a = { from: (row - (row % 2)) * cols + col - (col % 2), to: (row + (row % 2)) * cols + col + (col % 2), style: 'phantom', own: false };
    if (!a || a === 'none' || a.from < 0 || a.to < 0) continue;
    const dr = (Math.floor(a.to / cols) - Math.floor(a.from / cols)) / 2, dc = ((a.to % cols) - (a.from % cols)) / 2;
    const label = a.own ? rest(s) : tex[s];
    // (tikz-cd puts a label at the left of where its arrow goes: over one going right, at the right
    // of one going down, as on the page; the page has one going left or up the same, and a
    // diagonal one at its left, see cdDiagonals)
    const swap = dr === 0 ? dc < 0 : dc === 0 && dr < 0;
    const opts = [way(dr, dc), quoted(label.trim(), swap), a.style].filter(Boolean);
    arrows.set(a.from, [...(arrows.get(a.from) ?? []), `\\arrow[${opts.join(', ')}]`]);
  }
  const lines: string[] = [];
  for (let r = 0; r < rows; r += 2) {
    const cells: string[] = [];
    for (let c = 0; c < cols; c += 2) cells.push([tex[r * cols + c], ...(arrows.get(r * cols + c) ?? [])].filter(Boolean).join(' '));
    lines.push(cells.join(' & '));
  }
  return `\\begin{tikzcd}\n${lines.join(' \\\\\n')}\n\\end{tikzcd}`;
}

/** Split `s` at `sep` where it isn't inside braces, brackets or quotes. */
function splitTop(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0, quote = false, from = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && s[i + 1] !== '\\') {
      i++;
      continue;
    }
    if (ch === '"' && depth === 0) quote = !quote;
    else if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') depth--;
    else if (!quote && depth === 0 && s.startsWith(sep, i)) {
      out.push(s.slice(from, i));
      from = i + sep.length;
      i += sep.length - 1;
    }
  }
  out.push(s.slice(from));
  return out;
}

type Read = { rows: number; cols: number; label: string; style: string; phantom: boolean };

/** One \arrow's options, as tikz-cd has them: which way, a label in quotes, its style. */
function readArrow(opts: string, lost: Set<string>): Read | null {
  const r: Read = { rows: 0, cols: 0, label: '', style: '', phantom: false };
  let dir = false;
  for (let o of splitTop(opts, ',')) {
    o = o.trim();
    if (/^[rlud]+$/.test(o)) {
      dir = true;
      for (const ch of o) (ch === 'd' ? r.rows++ : ch === 'u' ? r.rows-- : ch === 'r' ? r.cols++ : r.cols--);
    } else if (o.startsWith('"')) {
      const end = o.lastIndexOf('"');
      r.label = o.slice(1, end > 0 ? end : undefined).trim().replace(/^\{([^]*)\}$/, '$1');
    } else if (/^bend /.test(o)) lost.add('the bends of curved arrows');
    else if (o === 'phantom') r.phantom = true;
    else if (/^(hook'?|two heads|maps ?to|Rightarrow|Leftrightarrow|leftrightarrow|equals?|dashed|dash)$/.test(o)) r.style = o.replace(/'$/, '').replace('mapsto', 'maps to').replace('equals', 'equal').replace(/^dash$/, 'dashed');
  }
  return dir ? r : null;
}

/** What an arrow is typed as in a cell of the grid, by where it goes and its style (see CD_ACROSS…). */
function typed(a: Read): string {
  const st = a.style;
  if (a.rows === 0) {
    if (st === 'equal') return '=';
    if (a.cols > 0) return { hook: '\\hookrightarrow', 'two heads': '\\twoheadrightarrow', 'maps to': '\\mapsto', Rightarrow: '\\Rightarrow', leftrightarrow: '\\leftrightarrow', Leftrightarrow: '\\Leftrightarrow', dashed: '\\dashrightarrow' }[st] ?? '\\rightarrow';
    return { hook: '\\hookleftarrow', Rightarrow: '\\Leftarrow', leftrightarrow: '\\leftrightarrow', Leftrightarrow: '\\Leftrightarrow', dashed: '\\dashleftarrow' }[st] ?? '\\leftarrow';
  }
  if (a.cols === 0) {
    if (st === 'equal') return '\\|';
    if (st === 'leftrightarrow' || st === 'Leftrightarrow') return '\\updownarrow';
    return a.rows > 0 ? (st === 'Rightarrow' ? '\\Downarrow' : '\\downarrow') : st === 'Rightarrow' ? '\\Uparrow' : '\\uparrow';
  }
  return a.rows > 0 ? (a.cols > 0 ? '\\searrow' : '\\swarrow') : a.cols > 0 ? '\\nearrow' : '\\nwarrow';
}

/** An arrow in its cell of the array as notex writes it: the usual ones stretched (see cdLatex), the others as typed, each with its label. */
function inCell(a: Read): string {
  const t = typed(a);
  if (t === '\\rightarrow') return `\\xrightarrow{${a.label ? `\\;${a.label}\\;` : '\\quad'}}`;
  if (t === '\\downarrow') return `\\Big\\downarrow${a.label ? `\\rlap{$\\scriptstyle ${a.label}$}` : ''}`;
  return `${t} ${a.label}`.trim();
}

/**
 * The inside of a tikzcd environment as the array notex writes a commutative diagram as (see
 * cdLatex): its objects every other cell, each arrow in the cell between the objects it joins, and
 * \quad where two objects have none between them. `lost`: what it couldn't keep (an arrow longer
 * than a step, a bend).
 */
export function tikzcdToArray(body: string): { tex: string; lost: Set<string> } {
  const lost = new Set<string>();
  const lines = splitTop(body.trim(), '\\\\').map((l) => l.trim());
  while (lines.length > 1 && !lines.at(-1)) lines.pop();
  const objects: string[][] = [], arrows: { r: number; c: number; a: Read }[] = [];
  lines.forEach((line, r) => {
    objects.push(
      splitTop(line, '&').map((cell, c) => {
        // (\arrow[…] and its short form \ar[…], or as older files have it, \arrow{r}{label}: taken out of the object)
        return cell
          .replace(/\\ar(?:row)?(?![a-zA-Z])\s*(?:\[((?:[^[\]]|\[[^\]]*\])*)\]|\{([rlud]+)\}(?:\s*\{((?:[^{}]|\{[^{}]*\})*)\})?)?/g, (_, opts?: string, dir?: string, label?: string) => {
            const a = opts !== undefined ? readArrow(opts, lost) : dir ? readArrow(dir, lost) : null;
            if (a && dir && label) a.label = label.trim();
            if (a) arrows.push({ r, c, a });
            else lost.add('arrows written another way');
            return '';
          })
          .trim();
      }),
    );
  });
  const R = objects.length, C = Math.max(1, ...objects.map((o) => o.length)), cols = 2 * C - 1;
  const grid: string[] = Array.from({ length: (2 * R - 1) * cols }, () => '');
  const taken = new Set<number>();
  objects.forEach((row, r) => row.forEach((o, c) => (grid[2 * r * cols + 2 * c] = o)));
  for (const { r, c, a } of arrows) {
    const tr = 2 * r + Math.sign(a.rows), tc = 2 * c + Math.sign(a.cols), at = tr * cols + tc;
    if (Math.abs(a.rows) > 1 || Math.abs(a.cols) > 1 || (!a.rows && !a.cols) || tr < 0 || tc < 0 || tr > 2 * R - 2 || tc >= cols) {
      lost.add('arrows longer than one step');
      continue;
    }
    if (taken.has(at)) {
      lost.add('two arrows between the same objects');
      continue;
    }
    taken.add(at);
    // (a phantom arrow: its label alone, as typed in a diagonal's cell, or across or down when it
    // starts with an arrow or a relation, as A ≅ B; else no arrow there)
    if (a.phantom) grid[at] = a.rows && a.cols ? a.label : OWN_ARROW.test(/^\s*(\\[a-zA-Z]+|\\.|.?)/.exec(a.label)![1]) ? a.label : '\\quad';
    else grid[at] = inCell(a);
  }
  // two objects with no arrow between them: \quad (an empty cell there is an arrow)
  for (let s = 0; s < grid.length; s++) {
    const row = Math.floor(s / cols), col = s % cols;
    const across = row % 2 === 0 && col % 2 === 1, down = row % 2 === 1 && col % 2 === 0;
    const [a, b] = across ? [s - 1, s + 1] : down ? [s - cols, s + cols] : [-1, -1];
    if ((across || down) && !taken.has(s) && grid[a] && grid[b]) grid[s] = '\\quad';
  }
  const rows: string[] = [];
  for (let r = 0; r < 2 * R - 1; r++) rows.push(grid.slice(r * cols, (r + 1) * cols).join(' & '));
  return { tex: `\\begin{array}{${'c'.repeat(cols)}}${rows.join(' \\\\ ')}\\end{array}`, lost };
}
