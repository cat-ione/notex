// What the Editor and its parts share: their types, and small helpers that need no editor.

import { INKS } from '../marks';
import { itemsText } from '../markdown';
import { inlineItems } from '../paste';
import * as C from '../config';
import type { Rect } from '../geom';
import { CMDS, MATH_PALETTE, MATRICES } from '../math/defs';
import { label } from '../keymap';
import { toLatex, type MCursor, type Step } from '../math/latex';
import type { GraphState } from './graph.svelte';
import type { IconName } from '../icons';
import { block, ch, cmd, math, sym, type BoxKind, type MarkKind, type Doc, type Id, type Item, type MCmd, type MNode, type MRow } from '../model';

export type Mode = 'text' | 'math' | 'pick' | 'style' | 'hint' | 'palette' | 'sketch';

/** What's shown of the markdown at the caret (see Editor.reveal). */
export type Reveal = {
  b: number;
  /** The caret's paragraph's markers that show (item offsets): those of the spans it's in or at. */
  shown: Set<number>;
  /** A heading's prefix (its #s and space), shown hanging in the margin: how long it is. */
  hang: number;
  /** The code block the caret is in, its fences included. */
  code: { first: number; last: number } | null;
};
/** Typed in pairs (config typing.pairBrackets): opening → closing. */
export const PAIRS: Record<string, string> = { '(': ')', '[': ']', '{': '}', '"': '"' };
/** The words (and their usual short forms) that start a box when a line starts with one and a full stop or colon: `Thm. `, `Proof: `. */
export const BOX_WORDS: Record<string, BoxKind> = {
  theorem: 'theorem', thm: 'theorem', lemma: 'lemma', lem: 'lemma', proposition: 'proposition', prop: 'proposition',
  corollary: 'corollary', cor: 'corollary', definition: 'definition', def: 'definition', defn: 'definition',
  example: 'example', remark: 'remark', rem: 'remark', proof: 'proof', pf: 'proof', problem: 'problem', prob: 'problem', exercise: 'exercise',
  hint: 'hint', solution: 'solution', sol: 'solution', soln: 'solution',
};
export const CLOSERS = ')]}"';
/** Typed around a selection (config typing.pairMarkdown). */
export const MD_PAIRS = '*_`~';
/** Each style's markdown marker. */
export const MARKER = { b: '**', i: '*', c: '`', s: '~~', h: '==', u: '++', sup: '^', sub: '~' } as const;

export type Loc =
  | { k: 'word'; b: number; s: number; e: number }
  | { k: 'item'; b: number; o: number }
  | { k: 'node'; b: number; o: number; path: Step[]; i: number; j: number }
  | { k: 'block'; b: number }
  | { k: 'ids'; b: number; ids: Id[] }
  /** A block of a grid's cells (a matrix's column, say): the grid is node `i` of the formula row at `path`; `from` the cell it began at, `to` the far corner, each [row, column]. */
  | { k: 'cells'; b: number; o: number; path: Step[]; i: number; from: [number, number]; to: [number, number] };
export type CellsLoc = Extract<Loc, { k: 'cells' }>;

/** A grid (a matrix, an array, a commutative diagram): its slots are its cells, row by row. */
export const isGrid = (n: MNode | undefined): n is MCmd & { cols: number } => n?.k === 'cmd' && !!CMDS[n.name]?.grid && !!n.cols;

export type Pos = { b: number; o: number };

/** `tags`: words it's found by too, as a group (draw, table, box…), besides its description's. */
/** `short`: names it's known by in LaTeX (thm, defn), which find it first when typed whole. */
/** A command in the palette; `needs`: what a note must allow for it to be listed (else typing its name says it's off). */
/** (`when`: listed only then, as a selection's style with text selected; typed by its name, it runs anyway) */
export type PaletteEntry = { name: string; desc: string; run: () => void; draw?: boolean; keep?: true; tags?: string; short?: string[]; early?: string; needs?: C.AllowKey; when?: () => boolean };
/** A choice on the ring menu: does `run`, or opens a ring of its own (`sub`). `color`: shown as a dot of it. */
/** An item of the ring menu: its icon (see icons.ts), or a colour's dot, or a line `width` wide; `bottom`: the ring turns to put it at the bottom. */
export type RadialItem = { label: string; icon: IconName | ''; run?: () => void; sub?: () => RadialItem[]; on?: boolean; off?: boolean; color?: string; width?: number; bottom?: boolean };

/** Which palette: text's commands, math's, drawing's, a drawing's actions, or what to refer to. */
export type PaletteCtx = 'math' | 'text' | 'draw' | 'style' | 'ref' | 'note' | 'cite' | 'folder';
/** A step of a note's undo history. */
/** (`graph`: a graph in its window, what's set there besides what's typed, see GraphEditing.state) */
export type NoteSnap = { items: Item[]; o: number; mode: 'text' | 'math'; mc: MCursor; anchor: Pos | null; graph?: GraphState };
/** The block index that stands for the note being typed (see Editor.blockAt). */
export const NOTE_B = -1;
/** A find match: characters [s, e) of block b, (math) the formula at s, or (note) a drawing's note. */
export type FindMatch = { b: number; s: number; e: number; math?: true; note?: Id };
/**
 * Something a menu entry, a key, a toolbar button or the palette can do. `more`: another
 * way to do it (for tooltips); `off`: not possible right now; `sep`: a menu rule before it;
 * `inPlace`: chosen in the menu, the view stays where it is, the caret not followed into it
 * (see PageLayout.inPlace).
 */
/** (`on`: a choice that's in effect, ticked in the menu) */
export type DrawingAction = { name: string; desc: string; keys: string[]; run: (key?: string) => void; menu?: false; keyOnly?: true; more?: string; off?: boolean; on?: boolean; sep?: true; inPlace?: true };
/** (`tex`: what a math command makes, typeset beside it) */
export type PaletteItem = { name: string; desc: string; draw?: boolean; rule?: true; tex?: string; math?: true };
export type Spacer = { above?: number; below?: number };
export type Hint = { label: string; rect: Rect; act: () => void };
/** An undo step: the document as it was, the caret then, and (`what`) what the step did, if it can't be seen. */
/** (`mc`: where the caret was in a formula, the caret in one then) */
export type Snap = { doc: Doc; b: number; o: number; what?: string; mc?: MCursor };


export const STORAGE_KEY = 'notex.doc.v1';

/** The math palette with nothing typed: the commonest first, and what wraps a selection with one. */
export const MATH_COMMON = ['frac', 'sqrt', 'sum', 'int', 'lim', 'pmatrix', 'cases', 'infty'];
export const MATH_WRAP = ['frac', 'sqrt', 'hat', 'bar', 'vec', 'boxed', 'cancel', 'abs'];

/** What can be done to a table (the palette, and the right-click menu in a table). */
export const TABLE_ACTIONS = [
  ['row+', 'addrow', 'add a row under this one (as many as are selected)'],
  ['row^', 'addrowabove', 'add a row above this one (as many as are selected)'],
  ['col+', 'addcolumn', 'add a column after this one (as many as are selected)'],
  ['col<', 'addcolumnbefore', 'add a column before this one (as many as are selected)'],
  ['row-', 'deleterow', 'delete this row (or the rows selected)'],
  ['col-', 'deletecolumn', 'delete this column (or the columns selected)'],
  ['merge', 'mergecells', 'merge the cells selected into one'],
  ['split', 'splitcells', 'split the cell into columns and rows'],
  ['lines', 'celllines', 'show the table bar, for lines and shading'],
  ['left', 'alignleft', 'align this column left'],
  ['center', 'aligncenter', 'center this column'],
  ['right', 'alignright', 'align this column right'],
  ['v-top', 'celltop', 'the text at the top of the cell (or the cells selected)'],
  ['v-middle', 'cellmiddle', 'the text in the middle of the cell, up and down'],
  ['v-bottom', 'cellbottom', 'the text at the bottom of the cell'],
  ['even', 'evencolumns', 'make the columns selected (or all) as wide as each other'],
  ['fit', 'fitcolumns', 'fit the columns and rows to their text again'],
  ['table-', 'deletetable', 'delete this table'],
] as const;
/** The table actions in its right-click menu (the rest are in the table bar and the palette). */
export const TABLE_MENU = new Set(['addrowabove', 'addrow', 'addcolumnbefore', 'addcolumn', 'deleterow', 'deletecolumn', 'mergecells', 'splitcells', 'celllines', 'deletetable']);
/** Lines round and between a table's cells, as Word's borders button has them: the palette's. */
export const TABLE_LINES = [
  ['all', 'linesall', 'lines round and between the cells'],
  ['outside', 'linesoutside', 'lines round the cells'],
  ['inside', 'linesinside', 'lines between the cells'],
  ['insideh', 'linesbetweenrows', 'lines between the rows'],
  ['insidev', 'linesbetweencolumns', 'lines between the columns'],
  ['top', 'linestop', 'a line over the cells'],
  ['bottom', 'linesbottom', 'a line under the cells'],
  ['left', 'linesleft', 'a line at the left of the cells'],
  ['right', 'linesright', 'a line at the right of the cells'],
  ['none', 'linesnone', 'no lines round or between the cells'],
] as const;
/** What can be done to a matrix (or cases, aligned…) the caret is in: the palette, and the right-click menu. */
export const MATRIX_ACTIONS = [
  ['row+', 'addrow', 'add a row under this one'],
  ['row-', 'deleterow', 'delete this row'],
  ['col+', 'addcolumn', 'add a column after this one'],
  ['col-', 'deletecolumn', 'delete this column'],
  // (an array's only)
  ['align:l', 'alignleft', 'align this column left'],
  ['align:c', 'aligncenter', 'center this column'],
  ['align:r', 'alignright', 'align this column right'],
  // (a matrix's or an array's: an augmented matrix's lines)
  ['vline', 'vline', 'a line after this column, or before the last (again to take it away)'],
  ['hline', 'hline', 'a line under this row, or over the last (again to take it away)'],
  // (a matrix's only, not cases or aligned)
  ['T', 'transpose', 'transpose the matrix'],
  ['kind:pmatrix', 'parens', 'round brackets ( )'],
  ['kind:bmatrix', 'brackets', 'square brackets [ ]'],
  ['kind:vmatrix', 'bars', 'determinant bars | |'],
  ['kind:Bmatrix', 'braces', 'curly braces { }'],
  ['kind:matrix', 'nobrackets', 'no brackets'],
  // (a commutative diagram's: the arrow or loop in the cell)
  ['cd:bend', 'bendarrow', 'bend the arrow (again bends it more, then the other way)'],
  ['cd:longer', 'longerarrow', 'the arrow on to the next object along'],
  ['cd:shorter', 'shorterarrow', 'the arrow back a step'],
  ['cd:dash', 'dashedarrow', 'a dashed arrow (again for a solid one)'],
  ['cd:loop', 'moveloop', 'the loop round its object, to its next side'],
] as const;
/** The matrix actions for the grid the caret is in (a matrix's own only in a matrix). */
export const gridActions = (name: string) =>
  MATRIX_ACTIONS.filter(([what]) =>
    what.startsWith('cd:') ? name === 'cd'
    : what.startsWith('align:') ? name === 'array'
    : what === 'vline' || what === 'hline' ? name === 'array' || MATRICES.includes(name)
    : !(what === 'T' || what.startsWith('kind:')) || (MATRICES.includes(name) && what !== `kind:${name}`),
  );
/** A matrix of a chosen size (pmatrix3x3): found when typed, not listed with nothing typed. */
export const SIZED = /\dx\d$/;
/** A note's file; `folder`, in the browser, the folder it's kept in (none for the top). */
/**
 * Where a note is saved. `time`: when its file last changed (a kept note: when it was last saved),
 * in ms, as this window wrote or read it. Another time there: another program or window changed it.
 */
export type NoteFile = { path: string | null; name: string; id?: string; folder?: string; time?: number };
/** Most room (px) a line or formula is ever pushed by, so a feedback bug can't run away. */
export const MAX_ROOM = 400;

/** Spacing commands in math (no ink, so no height to size the caret by). */
export const SPACES = new Set(['\\,', '\\:', '\\;', '\\!', '\\ ', '\\quad', '\\qquad', '\\enspace']);

export const isSpace = (it: { t: string; ch?: string }) => it.t === 'c' && /\s/.test(it.ch!);
export const cmpPos = (a: Pos, b: Pos) => a.b - b.b || a.o - b.o;

/** The characters of some items, as markdown is read from them (a formula is OBJ), here and in the exports alike. */
export const plainText = (items: Item[]) => itemsText(items);

/** Plain text where `$...$` / `$$...$$` spans become math items. */
export const textWithMath = inlineItems;

/** Locate a node by id: the path to its row and its index there. */
export function findNode(row: MRow, id: Id, path: Step[] = []): { path: Step[]; i: number } | null {
  for (let i = 0; i < row.length; i++) {
    const n = row[i];
    if (n.id === id) return { path, i };
    if (n.k === 'cmd')
      for (let s = 0; s < n.slots.length; s++) {
        const f = findNode(n.slots[s], id, [...path, { i, s }]);
        if (f) return f;
      }
  }
  return null;
}
export const round = (n: number) => Math.round(n * 100) / 100;

// (a key as the help shows it, `S-F10` → `shift+F10`: see keymap.ts)
export { keyLabel } from '../keymap';

/** Group each node with the scripts that follow it. */
export function groups(row: MRow): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < row.length; i++) {
    let j = i;
    while (j + 1 < row.length && row[j + 1].k === 'cmd' && CMDS[(row[j + 1] as MCmd).name]?.script) j++;
    out.push([i, j]);
    i = j;
  }
  return out;
}

/** Browser keys (devtools, reload) the app lets through. */
export const KEEP_BROWSER = /^(C-S-i|F12|C-S-r)$/;

/** The app's keys that work in the notes explorer too, the keys staying there or leaving it (see fromExplorer). */
export const EXPLORER_STAYS = new Set(['C-S-o', 'C-S-f', 'A-S-z', 'C-=', 'C-+', 'C-S-+', 'C--', 'C-0']);
export const EXPLORER_LEAVES = new Set(['C-o', 'C-p', 'C-,', 'F1', 'C-/', 'C-S-d', 'C-f', 'C-h', 'F3', 'S-F3', 'C-\\', 'C-S-\\', 'C-S-|', 'C-A-Left', 'C-A-Right']);

export function keyName(e: KeyboardEvent): string | null {
  const k = e.key;
  if (k === 'Shift' || k === 'Control' || k === 'Alt' || k === 'Meta' || k === 'Dead' || k === 'Unidentified') return null;
  const named: Record<string, string> = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down' };
  const base = named[k] ?? k;
  const altGr = e.ctrlKey && e.altKey;
  if (base.length === 1 && !e.metaKey && (altGr || (!e.ctrlKey && !e.altKey))) return base;
  let mods = '';
  if (e.ctrlKey || e.metaKey) mods += 'C-';
  if (e.altKey) mods += 'A-';
  if (e.shiftKey) mods += 'S-';
  return mods + (base.length === 1 ? base.toLowerCase() : base);
}

/** What a math command inserts, as LaTeX to typeset: its empty boxes drawn as boxes. */
export function inserterTex(name: string): string {
  const ins = MATH_PALETTE[name];
  // (plain boxes: not the editor's, coloured as the slot to type in)
  return toLatex('node' in ins ? [ins.node()] : ins.nodes()).replaceAll('{}', '{\\square}');
}

export function describeInserter(name: string): string {
  const ins = MATH_PALETTE[name];
  const nodes = 'node' in ins ? [ins.node()] : ins.nodes();
  const n = nodes[0];
  // (a matrix: its size too)
  if (n.k === 'cmd' && CMDS[n.name]?.grid && n.cols) return `\\${n.name}  ${n.slots.length / n.cols}×${n.cols}`;
  if (name === 'slash') return '/  a slash, not a fraction';
  return n.k === 'sym' ? n.v : `\\${n.name}`;
}

export const ZOOM_MIN = 0.5, ZOOM_MAX = 3;

/** The zoom kept on this device. */
export function readZoom(): number {
  try {
    const z = parseFloat(localStorage.getItem('notex.zoom') ?? '');
    return z >= ZOOM_MIN && z <= ZOOM_MAX ? z : 1;
  } catch {
    return 1;
  }
}

/** Prefix-free labels that stay short (vimium-style): single letters first, then pairs. */
export function hintLabels(n: number): string[] {
  const alpha = 'asdfjklghqweruiopzxcvnmbty';
  const out = [''];
  let off = 0;
  while (out.length - off < n || out.length === 1) {
    const h = out[off++];
    for (const c of alpha) out.push(h + c);
  }
  return out.slice(off, off + n).sort();
}

/** The groups commands are found by, besides their names and descriptions (style finds bold…). */
export const TAGS: Record<string, string> = Object.fromEntries([
  ...['leftbrace', 'rightbrace'].map((n) => [n, 'side sidebrace lines']),
  ...['bold', 'italic', 'textunderline', 'superscript', 'subscript', 'inlinecode', 'strikethrough', 'texthighlight'].map((n) => [n, 'style format text']),
  ...['h1', 'h2', 'h3', 'p', 'li', 'ol', 'code', 'todo'].map((n) => [n, 'kind block line format']),
  ...['fold', 'foldall', 'unfoldall', 'outline'].map((n) => [n, 'fold section outline']),
  ...['save', 'saveas', 'open', 'new', 'markdown', 'copymarkdown', 'copylatex', 'latex', 'savepdf'].map((n) => [n, 'file export']),
  ...['number', 'ref', 'math', 'display'].map((n) => [n, 'math equation formula']),
  ...['diagram', 'graph', 'sketch', 'image', 'table'].map((n) => [n, 'insert']),
]);

export const BOX_DESC: Record<BoxKind, string> = {
  theorem: 'numbered theorem box (run it again to remove the box)',
  lemma: 'numbered lemma box',
  proposition: 'numbered proposition box',
  corollary: 'numbered corollary box',
  definition: 'numbered definition box',
  example: 'numbered example box',
  problem: 'problem box, numbered separately (start it with (4.12) to set the number)',
  exercise: 'exercise box, numbered separately (start it with (4.12) to set the number)',
  hint: 'hint box, for the problem above (\\study hides it until tapped)',
  solution: 'solution box, for the problem above (\\study hides it until tapped)',
  remark: 'remark box',
  proof: 'proof box, ending with ∎',
  quote: 'quote (or > at the start of a line)',
  abstract: 'abstract: a paper’s summary, at its top',
};

/** The boxes' short names, as amsthm environments are often called (\thm finds theorem, not theme). */
export const BOX_SHORT: Partial<Record<BoxKind, string[]>> = {
  theorem: ['thm'], lemma: ['lem'], proposition: ['prop'], corollary: ['cor'], definition: ['defn', 'def', 'dfn'],
  example: ['ex', 'eg'], exercise: ['exer'], solution: ['sol', 'soln', 'answer'], remark: ['rem', 'rmk'], proof: ['pf'], abstract: ['summary'],
};

export const MARK_DESC: Record<MarkKind, string> = {
  box: 'draw a box around something',
  circle: 'circle something',
  underline: 'underline something, drawn on top',
  highlight: 'highlight something, drawn on top',
  brace: 'brace under something',
  leftbrace: 'brace on the left of something, or of several lines',
  rightbrace: 'brace on the right of something, or of several lines',
  strike: 'strike something out',
  note: 'a note on something, with no shape drawn',
};
/** A shape's name as it's read (its command's name is one word). */
export const MARK_NAME: Record<MarkKind, string> = {
  box: 'box', circle: 'circle', underline: 'underline', highlight: 'highlight', brace: 'brace', leftbrace: 'left brace', rightbrace: 'right brace', strike: 'strike', note: 'bare note',
};
export const MARK_VERB: Record<MarkKind, string> = {
  box: 'box', circle: 'circle', underline: 'underline', highlight: 'highlight', brace: 'put a brace under', leftbrace: 'put a brace on the left of', rightbrace: 'put a brace on the right of', strike: 'strike out', note: 'put a note on',
};

export const nextInk = (c: string | undefined) => INKS[(INKS.indexOf((c ?? '') as (typeof INKS)[number]) + 1) % INKS.length] || undefined;

/** Order-independent key for a set of anchor ids. */
export const idKey = (ids: Id[]) => [...ids].sort().join(' ');

/** Reading order of two locations (block, then first offset). */
export function cmpLoc(a: Loc, b: Loc): number {
  const off = (l: Loc) => (l.k === 'word' ? l.s : l.k === 'item' || l.k === 'node' || l.k === 'cells' ? l.o : 0);
  return a.b - b.b || off(a) - off(b);
}
