// Commutative diagrams (\cd): a grid whose even rows' even columns hold the objects, and whose
// cells between them hold the arrows, each with its label after it (see cdArrow). Written as an
// array for KaTeX (cdLatex); on the page, the arrows KaTeX can't draw in a cell (diagonal, bent,
// longer than a step, two between the same objects, a loop) are drawn over it (see cdview.ts).
// How an arrow is drawn beyond what's typed (bent, its head moved, dashed, a loop's side) is kept
// on the arrow typed, its symbol's `cd`.

import { sym, type CdLook, type CdSide, type MCmd, type MNode, type MSym } from '../model';

/**
 * What a cell of a commutative diagram can start with to draw its own arrow (or =) in place of the
 * usual one, or a relation shown as typed between the objects (A ≅ B).
 */
export const OWN_ARROW = /^(\\(leftarrow|gets|rightarrow|to|longrightarrow|longleftarrow|leftrightarrow|hookrightarrow|hookleftarrow|mapsto|twoheadrightarrow|Rightarrow|Leftarrow|Leftrightarrow|uparrow|downarrow|updownarrow|Uparrow|Downarrow|nearrow|searrow|swarrow|nwarrow|rightleftarrows|leftrightarrows|rightrightarrows|leftleftarrows|upuparrows|downdownarrows|xrightarrow|xleftarrow|dashrightarrow|dashleftarrow|cong|simeq|sim|approx|equiv|subseteq|subset|supseteq|supset|in|ni|\|)|=|\|)$/;

/**
 * The arrows a cell between two objects across can start with: whether it points back (to the
 * left), its tikz-cd style, and the stretching arrow it's drawn as, with its label over it.
 */
export const CD_ACROSS: Record<string, [back: boolean, style: string, x?: string]> = {
  '\\rightarrow': [false, '', '\\xrightarrow'], '\\to': [false, '', '\\xrightarrow'], '\\longrightarrow': [false, '', '\\xrightarrow'], '\\xrightarrow': [false, ''],
  '\\leftarrow': [true, '', '\\xleftarrow'], '\\gets': [true, '', '\\xleftarrow'], '\\longleftarrow': [true, '', '\\xleftarrow'], '\\xleftarrow': [true, ''],
  '\\hookrightarrow': [false, 'hook', '\\xhookrightarrow'], '\\hookleftarrow': [true, 'hook', '\\xhookleftarrow'],
  '\\twoheadrightarrow': [false, 'two heads', '\\xtwoheadrightarrow'], '\\mapsto': [false, 'maps to', '\\xmapsto'],
  '\\Rightarrow': [false, 'Rightarrow', '\\xRightarrow'], '\\Leftarrow': [true, 'Rightarrow', '\\xLeftarrow'],
  '\\leftrightarrow': [false, 'leftrightarrow', '\\xleftrightarrow'], '\\Leftrightarrow': [false, 'Leftrightarrow', '\\xLeftrightarrow'],
  '=': [false, 'equal', '\\xlongequal'], '\\dashrightarrow': [false, 'dashed'], '\\dashleftarrow': [true, 'dashed'],
};
/** The arrows a cell between two objects down the page can start with, and the big one it's drawn as. */
export const CD_DOWN: Record<string, [back: boolean, style: string, big: string]> = {
  '\\downarrow': [false, '', '\\downarrow'], '\\uparrow': [true, '', '\\uparrow'], '\\Downarrow': [false, 'Rightarrow', '\\Downarrow'], '\\Uparrow': [true, 'Rightarrow', '\\Uparrow'],
  '\\updownarrow': [false, 'leftrightarrow', '\\updownarrow'], '\\|': [false, 'equal', '\\Vert'], '|': [false, 'equal', '\\Vert'], '=': [false, 'equal', '\\Vert'],
};
/** The arrows a cell between four objects (a diagonal) can start with, and which way they go. */
export const CD_DIAGONAL: Record<string, [rows: 1 | -1, cols: 1 | -1]> = { '\\searrow': [1, 1], '\\swarrow': [1, -1], '\\nearrow': [-1, 1], '\\nwarrow': [-1, -1] };
/** A cell with only a space in it: no arrow there (\quad, typed in a cell between two objects). */
export const CD_BLANK = /^\\(quad|qquad|[ ,;:])$/;
/** Two arrows typed as one, across or down: the arrows they are, the first over (or at the left of) the second. */
export const CD_PAIRS: Record<string, [string, string]> = {
  '\\rightrightarrows': ['\\rightarrow', '\\rightarrow'], '\\leftleftarrows': ['\\leftarrow', '\\leftarrow'],
  '\\rightleftarrows': ['\\rightarrow', '\\leftarrow'], '\\leftrightarrows': ['\\leftarrow', '\\rightarrow'],
  '\\downdownarrows': ['\\downarrow', '\\downarrow'], '\\upuparrows': ['\\uparrow', '\\uparrow'],
};
/** What can follow an object in its cell to draw a loop on it, and whether it turns anticlockwise. */
export const CD_LOOPS: Record<string, boolean> = { '\\circlearrowleft': true, '\\circlearrowright': false };

/** Where an arrow's label is in its cell: what follows node `from` (up to node `to`), or a script's slot (a pair's labels, ^ and _). */
export type CdPart = { from: number; to?: number } | { node: number; slot: number };
/**
 * One arrow: the cells of the objects it joins, its tikz-cd style, and where its label is (none: no
 * label); `bend`, in degrees, to the left of where it goes (to its right below 0), as tikz-cd's
 * bend left; `moved`: its head moved from where its cell points; `dash`: dashed.
 */
export type CdLine = { from: number; to: number; style: string; label: CdPart | null; bend?: number; moved?: true; dash?: true };
/**
 * An arrow of a commutative diagram (see cdArrow). `own`: started with an arrow typed in its cell
 * (else the usual one, its label the whole cell); `twin`: a second arrow in the cell, under (or at
 * the right of) this one; `spread`, of two between the same objects: side by side (0), or both
 * bent outwards that many degrees (none: each drawn as its own look says); `drawn`: drawn over the
 * diagram on the page, as KaTeX can't draw it in its cell.
 */
export type CdArrow = CdLine & { own: boolean; twin?: CdLine; spread?: number; drawn?: true };

const symV = (x?: MNode) => (x?.k === 'sym' ? x.v : '');
const SCRIPTS = new Set(['sup', 'sub', 'subsup']);
/** The row and column of cell `s`. */
const rc = (n: MCmd, s: number) => [Math.floor(s / (n.cols ?? 1)), s % (n.cols ?? 1)] as const;
/** Where an arrow goes, in rows and columns of objects (two cells to each). */
export function cdWay(n: MCmd, l: { from: number; to: number }): [number, number] {
  const [r1, c1] = rc(n, l.from), [r2, c2] = rc(n, l.to);
  return [(r2 - r1) / 2, (c2 - c1) / 2];
}
/** The cell of the object `rows` and `cols` objects from the one in cell `s`; -1 off the grid. */
export function cdObject(n: MCmd, s: number, rows: number, cols: number): number {
  const w = n.cols ?? 1, h = n.slots.length / w, [r, c] = rc(n, s), r2 = r + 2 * rows, c2 = c + 2 * cols;
  return r2 >= 0 && c2 >= 0 && r2 < h && c2 < w ? r2 * w + c2 : -1;
}

/**
 * What cell `s` of commutative diagram `n` draws: an arrow between two objects (see CdArrow),
 * nothing ('none': an empty cell next to an empty object, or one with only a space), or null for
 * an object's cell, or one shown as typed (a diagonal cell with no diagonal arrow in it, an arrow
 * across that isn't one of CD_ACROSS…). Two arrows typed in a row at the start of a cell, or as one
 * (\rightleftarrows), are two arrows between its objects, labelled ^ and _ (or what follows them).
 */
export function cdArrow(n: MCmd, s: number): CdArrow | 'none' | null {
  const cols = n.cols ?? 1, [row, col] = rc(n, s);
  const slot = n.slots[s], v = symV(slot[0]);
  const across = row % 2 === 0 && col % 2 === 1, down = row % 2 === 1 && col % 2 === 0;
  if (slot.length === 1 && CD_BLANK.test(v)) return across || down ? 'none' : null;
  const empty = (t: number) => t < 0 || !n.slots[t].length;
  const look = (x: MNode | undefined) => (x?.k === 'sym' ? x.cd : undefined);
  if (across || down) {
    const [lo, hi] = across ? [s - 1, s + 1] : [s - cols, s + cols];
    const table = across ? CD_ACROSS : CD_DOWN;
    const way = (typed: string): CdLine => (table[typed][0] ? { from: hi, to: lo, style: table[typed][1], label: null } : { from: lo, to: hi, style: table[typed][1], label: null });
    const two = (t: string) => !!table[t] && !/^(=|\||\\\|)$/.test(t);
    const pair = CD_PAIRS[v] && two(CD_PAIRS[v][0]) ? CD_PAIRS[v] : two(v) && two(symV(slot[1])) ? [v, symV(slot[1])] : null;
    if (pair) {
      // (its labels: ^ the first's and _ the second's, or what follows them the first's)
      const k = CD_PAIRS[v] ? 1 : 2, sc = slot[k]?.k === 'cmd' && SCRIPTS.has(slot[k].name) ? slot[k] : null;
      const sup = sc?.name === 'sup' ? 0 : sc?.name === 'subsup' ? 1 : -1, sub = sc?.name === 'sub' || sc?.name === 'subsup' ? 0 : -1;
      const after = k + (sc ? 1 : 0), rest = slot.length > after ? { from: after } : null;
      let first = way(pair[0]), second = way(pair[1]);
      first.label = sup >= 0 ? { node: k, slot: sup } : rest;
      second.label = sub >= 0 ? { node: k, slot: sub } : sup >= 0 ? rest : null;
      // as one (\rightleftarrows): what's said of it said of both, a bend outwards; typed apart, each as said of it
      const one = look(slot[0]);
      if (k === 1) {
        first = drawnAs(n, first, one && { ...one, bend: undefined });
        // (the second, going the same way or back, joins the same objects)
        if (first.moved) second = { ...second, ...(second.to === first.from ? { from: first.to } : { to: first.to }), moved: true };
        if (one?.dash) second.dash = true;
        return { ...first, own: true, twin: second, spread: Math.abs(one?.bend ?? 0), drawn: true };
      }
      first = drawnAs(n, first, one);
      second = drawnAs(n, second, look(slot[1]));
      const apart = !(first.bend || first.moved || second.bend || second.moved);
      return { ...first, own: true, twin: second, ...(apart ? { spread: 0 } : {}), drawn: true };
    }
    if (table[v]) return drawnAs(n, { ...way(v), own: true, label: slot.length > 1 ? { from: 1 } : null }, look(slot[0]));
    if (OWN_ARROW.test(v)) return null;
    if (!slot.length && (empty(lo) || empty(hi))) return 'none';
    return { from: lo, to: hi, style: '', own: false, label: slot.length ? { from: 0 } : null };
  }
  const diag = row % 2 === 1 && col % 2 === 1 ? CD_DIAGONAL[v] : undefined;
  if (!diag) return null;
  const [dr, dc] = diag, at = (r: number, c: number) => (r >= 0 && c >= 0 && r < n.slots.length / cols && c < cols ? r * cols + c : -1);
  return drawnAs(n, { from: at(row - dr, col - dc), to: at(row + dr, col + dc), style: '', own: true, label: slot.length > 1 ? { from: 1 } : null, drawn: true }, look(slot[0]));
}

/** Arrow `a` as `look` says it's drawn: its head moved, bent, dashed (and so drawn over the diagram). */
function drawnAs<A extends CdLine & { drawn?: true }>(n: MCmd, a: A, look: CdLook | undefined): A {
  if (!look || a.from < 0) return a;
  const out = { ...a };
  const to = look.to ? cdObject(n, a.from, look.to[0], look.to[1]) : -1;
  if (to >= 0 && to !== a.from && to !== a.to) Object.assign(out, { to, moved: true, drawn: true });
  if (look.bend) Object.assign(out, { bend: look.bend, drawn: true });
  if (look.dash && a.style !== 'dashed') Object.assign(out, { dash: true, drawn: true });
  return out;
}

/** A loop on an object (see cdLoop): where in its cell it's typed, which way it turns, its side, its label. */
export type CdLoop = { at: number; anticlockwise: boolean; side: CdSide; label: CdPart | null; dash?: true };

/** The sides of an object, in the order a loop takes the first free one, and which way each is. */
export const CD_SIDES: [CdSide, number, number][] = [['up', -1, 0], ['right', 0, 1], ['down', 1, 0], ['left', 0, -1]];

/**
 * The loop typed after the object in cell `s` (\circlearrowright, its label after it): on the side
 * chosen for it, else the first side of the object (up, right, down, left) with no arrow and no
 * object next to it. Null for none.
 */
export function cdLoop(n: MCmd, s: number): CdLoop | null {
  const [row, col] = rc(n, s);
  if (row % 2 || col % 2) return null;
  const slot = n.slots[s], at = slot.findIndex((x, i) => i > 0 && x.k === 'sym' && x.v in CD_LOOPS);
  if (at < 0) return null;
  const mark = slot[at] as MSym;
  return { at, anticlockwise: CD_LOOPS[mark.v], side: mark.cd?.side ?? freeSide(n, s), label: slot.length > at + 1 ? { from: at + 1 } : null, ...(mark.cd?.dash ? { dash: true as const } : {}) };
}

function freeSide(n: MCmd, s: number): CdSide {
  const cols = n.cols ?? 1, rows = n.slots.length / cols, [row, col] = rc(n, s);
  for (const [side, dr, dc] of CD_SIDES) {
    const r = row + dr, c = col + dc;
    if (r < 0 || c < 0 || r >= rows || c >= cols) return side;
    const a = cdArrow(n, r * cols + c), next = cdObject(n, s, dr, dc);
    if (!(a && a !== 'none') && !n.slots[r * cols + c].length && (next < 0 || !n.slots[next].length)) return side;
  }
  return 'up';
}

/**
 * Each arrow of `a` as it's drawn: which way it goes (rows and columns of objects), bent (degrees,
 * to its left), moved to its left (1) or right (-1) off the line between the objects, and the side
 * of it its label is on (1: its left). A label is over an arrow across and at the right of one down
 * the page (as KaTeX draws them), at the left of where any other goes (as tikz-cd puts it), and
 * outside a bend; of two arrows, the first is over (or at the left of) the other, each label on its
 * outer side, and bent, both bend outwards.
 */
export type CdDrawn = CdLine & { rows: number; cols: number; bend: number; shift: number; side: 1 | -1 };
export function cdDrawn(n: MCmd, a: CdArrow): CdDrawn[] {
  const one = (l: CdLine): CdDrawn => {
    const [dr, dc] = cdWay(n, l), bend = l.bend ?? 0;
    const side = bend ? (Math.sign(bend) as 1 | -1) : (dr === 0 && dc < 0) || (dc === 0 && dr < 0) ? -1 : 1;
    return { from: l.from, to: l.to, style: l.style, label: l.label, ...(l.dash ? { dash: true as const } : {}), rows: dr, cols: dc, bend, shift: 0, side };
  };
  if (!a.twin) return [one(a)];
  if (a.spread === undefined) return [one(a), one(a.twin)];
  const [x, y] = [one(a), one(a.twin)];
  const s1 = x.cols > 0 || (x.cols === 0 && x.rows < 0) ? 1 : -1, s2 = (x.rows * y.rows + x.cols * y.cols > 0 ? -s1 : s1) as 1 | -1, b = a.spread;
  return [
    { ...x, bend: s1 * b, shift: b ? 0 : s1, side: s1 },
    { ...y, bend: s2 * b, shift: b ? 0 : s2, side: s2 },
  ];
}

/**
 * Room over and under the line, in ems: phantoms of a raised and a lowered x (not a rule, which
 * KaTeX draws with borders, and a PDF's copy of the page as a bar).
 */
const room = (up: number, down: number) =>
  (up > 0 ? `\\vphantom{\\raisebox{${(up - 0.43).toFixed(2)}em}{x}}` : '') + (down > 0 ? `\\vphantom{\\raisebox{-${down.toFixed(2)}em}{x}}` : '');

/**
 * A commutative diagram as LaTeX, an array (`tex`, its cells' LaTeX; `part(s, p)`, a part of cell
 * `s`): an object as it is; between two objects across, an arrow to the right with what's typed
 * over it, between two down the page, an arrow down with it beside (none next to an empty object,
 * or for \quad). A cell starting with an arrow of its own draws that one, stretched like the usual
 * one. On the page (`page`), the arrows KaTeX can't draw (see CdArrow's `drawn`) and loops are
 * drawn over it (see cdview.ts): their cells hold their labels, saying which objects they join,
 * and the objects say where they are. While it's being edited (`editing`), arrows of its own show
 * as typed, and one drawn otherwise than its cell shows (bent, longer) faintly over it too.
 * Elsewhere (a file, markdown), two arrows or a diagonal are as typed, and a bent or longer one is
 * its cell's.
 */
export function cdLatex(n: MCmd, tex: string[], part: (s: number, p: CdPart) => string, o: { editing: boolean; page: boolean }): string {
  const cols = n.cols ?? 1, at = (k: number) => `${n.id}-${k}`;
  const label = (s: number, p: CdPart | null) => (p ? `\\scriptstyle ${part(s, p)}` : '\\phantom{x}');
  const drawn = (a: CdArrow, s: number, row: number, col: number, ghost: boolean) => {
    const ls = cdDrawn(n, a);
    const els = ls.map((l) => {
      const data = [`nxfrom=${at(l.from)}`, `nxto=${at(l.to)}`];
      if (l.bend) data.push(`nxbend=${l.bend}`);
      if (l.shift) data.push(`nxshift=${l.shift}`);
      if (l.side < 0) data.push('nxside=-1');
      if (l.style) data.push(`nxstyle=${l.style.replace(/ /g, '')}`);
      if (l.dash) data.push('nxdash=1');
      if (ghost) data.push('nxghost=1');
      return `\\htmlData{${data.join(', ')}}{${ghost ? '' : `\\htmlClass{nx-diag}{${label(s, l.label)}}`}}`;
    });
    if (ghost || (row % 2 === 1 && col % 2 === 1)) return els.join('');
    // room for it: across, as long as an arrow with its labels, and as tall as its bends (or two
    // arrows' labels, over and under); down the page, as wide
    const bends = ls.map((l) => Math.sign(l.bend || l.shift) * (row % 2 ? l.rows : -l.cols));
    const far = (k: number) => (bends.includes(k) ? (ls.some((l) => Math.abs(l.bend) > 40) ? 2.8 : ls.some((l) => l.bend) ? 2.2 : 1.4) : 0);
    if (row % 2 === 0) return `${els.join('')}\\hspace{1.2em}${room(Math.max(0.9, far(-1)), Math.max(0.3, far(1) - 0.4))}`;
    const m = Math.max(far(1), far(-1)), w = m ? `\\hspace{${m - 0.6}em}` : '';
    return `${w}${els.join('')}${w}\\vphantom{\\Big\\downarrow}`;
  };
  const cell = (x: string, s: number) => {
    const [row, col] = rc(n, s);
    if (row % 2 === 0 && col % 2 === 0) {
      if (!o.page) return x;
      const l = o.editing ? null : cdLoop(n, s);
      if (!l) return `\\htmlData{nxcd=${at(s)}}{${x}}`;
      // a loop on it, drawn over the diagram at its side, with room for it there
      const data = [`nxloop=${at(s)}`, `nxside=${l.side}`, ...(l.anticlockwise ? ['nxacw=1'] : []), ...(l.dash ? ['nxdash=1'] : [])];
      const obj = `\\htmlData{nxcd=${at(s)}}{${part(s, { from: 0, to: l.at })}}\\mathrlap{\\htmlData{${data.join(', ')}}{\\htmlClass{nx-diag}{${label(s, l.label)}}}}`;
      return { up: `${obj}${room(2.6, 0)}`, down: `${obj}${room(0, 2.2)}`, left: `\\hspace{2.6em}${obj}\\hspace{2.6em}`, right: `\\hspace{2.6em}${obj}\\hspace{2.6em}` }[l.side];
    }
    const a = cdArrow(n, s);
    if (a === null || a === 'none') return x;
    if (a.drawn) {
      const lines = a.twin ? [a, a.twin] : [a];
      if (o.page && a.from >= 0 && a.to >= 0) return o.editing ? (lines.some((l) => l.bend || l.moved || l.dash) ? x + drawn(a, s, row, col, true) : x) : drawn(a, s, row, col, false);
      // (elsewhere, two arrows or a diagonal as typed; one bent or longer as its cell's)
      if (a.twin || row % 2 === col % 2) return x;
    }
    if (a.own && o.editing) return x;
    const v = symV(n.slots[s][0]);
    if (row % 2 === 0) {
      const xa = a.own ? CD_ACROSS[v][2] : '\\xrightarrow', text = a.label ? part(s, a.label) : '';
      return xa ? `${xa}{${text ? `\\;${text}\\;` : '\\quad'}}` : x;
    }
    const big = a.own ? CD_DOWN[v][2] : '\\downarrow', text = a.label ? part(s, a.label) : '';
    return `\\Big${big}${text ? `\\rlap{$\\scriptstyle ${text}$}` : ''}`;
  };
  const rows = Array.from({ length: Math.ceil(tex.length / Math.max(1, cols)) }, (_, r) => tex.slice(r * cols, (r + 1) * cols).map((x, c) => cell(x, r * cols + c)).join(' & '));
  return `\\begin{array}{${'c'.repeat(cols)}}${rows.join(' \\\\ ')}\\end{array}`;
}

/** The arrow typed at the start of cell `s` that says how its arrow is drawn (the usual one, nothing typed: none), or a loop's symbol in an object's cell. */
export function cdHead(n: MCmd, s: number): MSym | null {
  const l = cdLoop(n, s);
  if (l) return n.slots[s][l.at] as MSym;
  const a = cdArrow(n, s);
  return a && a !== 'none' && a.own && n.slots[s][0]?.k === 'sym' ? n.slots[s][0] : null;
}

/** `look` with `key` set to `value`, or taken away (undefined); none when nothing is left. */
export function withLook(look: CdLook | undefined, key: keyof CdLook, value: CdLook[keyof CdLook]): CdLook | undefined {
  const next: CdLook = { ...look, [key]: value };
  if (value === undefined) delete next[key];
  return Object.keys(next).length ? next : undefined;
}

/** How an arrow is drawn, as a file or a reader has it, kept only where it makes sense (see CdLook); none if nothing does. */
export function mendLook(x: unknown): CdLook | undefined {
  if (!x || typeof x !== 'object') return undefined;
  const l = x as Record<string, unknown>, out: CdLook = {};
  if (typeof l.bend === 'number' && Number.isFinite(l.bend) && Math.round(l.bend)) out.bend = Math.max(-90, Math.min(90, Math.round(l.bend)));
  const to = l.to;
  if (Array.isArray(to) && to.length === 2 && to.every((v) => Number.isInteger(v) && Math.abs(v) <= 50) && (to[0] || to[1])) out.to = [to[0], to[1]];
  if (l.dash === true) out.dash = true;
  if (CD_SIDES.some(([s]) => s === l.side)) out.side = l.side as CdSide;
  return Object.keys(out).length ? out : undefined;
}

/** How an arrow is drawn, as the LaTeX tikz-cd is read in as says it (\nxcd{bend=30;to=1,2;dash=1;side=up}: see tikzcd.ts). */
export function readLook(raw: string): CdLook | undefined {
  const l: Record<string, unknown> = {};
  for (const kv of raw.split(';')) {
    const [k, v = ''] = kv.split('=').map((t) => t.trim());
    if (k === 'bend') l.bend = Number(v);
    else if (k === 'to') l.to = v.split(',').map(Number);
    else if (k === 'dash') l.dash = v === '1';
    else if (k === 'side') l.side = v;
  }
  return mendLook(l);
}

/**
 * A change to an arrow (or a loop) of a commutative diagram: its head moved a step that way
 * (`head`, rows and columns), or a loop round to that side; bent towards a side (`bend`); bent one
 * way, more, then the other ('bend'); reaching an object further along ('longer') or back
 * ('shorter'); dashed or solid ('dash'); a loop round to its next side ('loop').
 */
export type CdEdit = { head: [number, number] } | { bend: [number, number] } | 'bend' | 'longer' | 'shorter' | 'dash' | 'loop';

const SIDE_WORD: Record<CdSide, string> = { up: 'over its object', down: 'under its object', left: 'at the left of its object', right: 'at the right of its object' };
/** A sym of a cell with how it's drawn set (none: taken away), as a new node in its place. */
function put(cell: MNode[], k: number, look: CdLook | undefined) {
  const { cd: _, ...rest } = cell[k] as MSym;
  cell[k] = look ? { ...rest, cd: look } : rest;
}
/** A step's way in words: 2 right and 1 down. */
const goes = ([r, c]: [number, number]) => [c ? `${Math.abs(c)} ${c > 0 ? 'right' : 'left'}` : '', r ? `${Math.abs(r)} ${r > 0 ? 'down' : 'up'}` : ''].filter(Boolean).join(' and ');

/**
 * Cell `s` of diagram `n` changed as `e` asks (`at`: the caret in the cell, when it's in the cell
 * itself, not deeper). The arrow changed is the cell's, or of two typed apart, the one before the
 * caret; the usual arrow, with nothing typed for it, gets its arrow typed to say it (`typed`: one
 * was put before the caret). What's said back: what it is now, or why nothing changed.
 */
export function cdEdit(n: MCmd, s: number, at: number | null, e: CdEdit): { said: string; typed?: true } {
  const cell = n.slots[s], [row, col] = rc(n, s);
  const loop = cdLoop(n, s);
  if (loop) {
    const mark = cell[loop.at] as MSym;
    if (e === 'dash') {
      put(cell, loop.at, withLook(mark.cd, 'dash', mark.cd?.dash ? undefined : true));
      return { said: mark.cd?.dash ? 'a solid loop' : 'a dashed loop' };
    }
    const i = CD_SIDES.findIndex(([side]) => side === loop.side);
    const side = e === 'loop' ? CD_SIDES[(i + 1) % 4][0] : typeof e === 'object' && 'head' in e ? CD_SIDES.find(([, r, c]) => r === e.head[0] && c === e.head[1])?.[0] : undefined;
    if (!side) return { said: 'alt+arrow keys move a loop round its object' };
    put(cell, loop.at, withLook(mark.cd, 'side', side));
    return { said: `the loop ${SIDE_WORD[side]}` };
  }
  if (e === 'loop') return { said: 'no loop here (\\circlearrowright after an object draws one)' };
  let a = cdArrow(n, s);
  if (!a || a === 'none' || a.from < 0 || a.to < 0) return { said: 'no arrow here' };
  let typed: true | undefined;
  if (!a.own) {
    cell.splice(0, 0, sym(row % 2 ? '\\downarrow' : '\\rightarrow'));
    a = cdArrow(n, s) as CdArrow;
    typed = true;
    if (at !== null) at++;
  }
  const double = !!CD_PAIRS[symV(cell[0])], k = a.twin && !double && at !== null && at >= 2 ? 1 : 0;
  const line = k ? a.twin! : a, head = cell[k] as MSym;
  const [rows, cols] = cdWay(n, line), [fr, fc] = rc(n, line.from);
  if (e === 'dash') {
    put(cell, k, withLook(head.cd, 'dash', head.cd?.dash ? undefined : true));
    return { said: head.cd?.dash ? 'a solid arrow' : 'a dashed arrow', typed };
  }
  if (e === 'longer' || e === 'shorter' || 'head' in (e as object)) {
    const d = e === 'longer' ? 1 : e === 'shorter' ? -1 : 0;
    const step = typeof e === 'object' && 'head' in e ? e.head : [d * Math.sign(rows), d * Math.sign(cols)];
    const to: [number, number] = [rows + step[0], cols + step[1]];
    if (!to[0] && !to[1]) return { said: 'an arrow can’t end where it starts', typed };
    if (cdObject(n, line.from, to[0], to[1]) < 0) return { said: 'no object that way', typed };
    put(cell, k, withLook(head.cd, 'to', to[0] === row - fr && to[1] === col - fc ? undefined : to));
    return { said: `the arrow goes ${goes(to)}`, typed };
  }
  // a bend: towards a side (pushed across the arrow), or one way, more, then the other
  const b = head.cd?.bend ?? 0;
  let next: number;
  if (e === 'bend') {
    const steps = double ? [0, 30, 60] : [0, 30, 60, -30, -60];
    next = steps[(steps.indexOf(b) + 1) % steps.length] ?? 0;
  } else {
    const [pr, pc] = (e as { bend: [number, number] }).bend, push = Math.sign(pc * rows - pr * cols);
    if (!push) return { said: 'alt+shift+arrow keys across an arrow bend it', typed };
    next = Math.max(double ? 0 : -90, Math.min(90, b + 30 * push));
  }
  put(cell, k, withLook(head.cd, 'bend', next || undefined));
  if (!next) return { said: 'a straight arrow', typed };
  const x = Math.sign(next) * rows, y = -Math.sign(next) * cols;
  return { said: double ? 'bent apart' : `bent ${Math.abs(y) >= Math.abs(x) ? (y < 0 ? 'up' : 'down') : x < 0 ? 'left' : 'right'}`, typed };
}
