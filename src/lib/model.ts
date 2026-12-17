// Core document model.
//
// A document is a list of blocks (paragraphs). Each block is a flat list of
// items: single characters or math items. Every item and every math node has a
// stable id, which is what arrows anchor to — so arrows survive edits around
// their endpoints.

import type { Placed, Shape } from './sketch/shapes';

export type Id = string;

/** A symbol; `ref`: a reference to a numbered equation or box (its `v` the label shown, kept up to date). */
/** `big`: a big operator (\int, \sum, \lim…) at display size wherever it is, limits under and over it. */
/** A side of an object in a commutative diagram, where a loop on it is drawn. */
export type CdSide = 'up' | 'down' | 'left' | 'right';
/**
 * How an arrow typed in a commutative diagram is drawn, beyond its cell (see math/cd.ts): `bend`,
 * in degrees, to the left of where it goes (to its right below 0); `to`, its head moved, in rows
 * and columns of objects from where it starts; `dash`, dashed; `side`, a loop's side.
 */
export type CdLook = { bend?: number; to?: [number, number]; dash?: true; side?: CdSide };
/** (a reference, `ref`: `v` its target's label as it is now, `say` words of its own shown instead) */
export type MSym = { k: 'sym'; id: Id; v: string; src?: string; ref?: Id; say?: string; big?: true; cd?: CdLook };
/**
 * (`align`: an array's columns, each lined up l, c or r, one letter a column; a grid's lines, a
 * matrix's or an array's: `vlines` after those columns, `hlines` under those rows, counted from 0;
 * `width`: a blank's length, in halves of an em)
 */
export type MCmd = { k: 'cmd'; id: Id; name: string; slots: MRow[]; cols?: number; align?: string; vlines?: number[]; hlines?: number[]; width?: number };
export type MNode = MSym | MCmd;
export type MRow = MNode[];

/**
 * A character of text. Its meaning in the markdown, read from the text (Editor.derive):
 * `b` / `i` / `c` bold, italic, inline code; `s` / `h` struck, highlighted; `l` a link's
 * text; `m` one of the markers (** ` # ~~ == [[ …).
 */
/**
 * A character: its flags read from the text's markdown (bold… a marker, a link's), and what
 * markdown can't say: `k`, its colour, and `hk`, the colour of its highlight (==…==), each one
 * of the inks (red, green, blue, purple) or any colour as #rrggbb; `ff`, its typeface (see
 * TEXT_FONTS) and `fz`, its size (see TEXT_SIZES), when not the text's. An image in a line of
 * text is a character too (its `ch` the object character), with its `src`. `bl`: one of a blank's
 * underscores (____), drawn as a line.
 */
export type Char = { t: 'c'; id: Id; ch: string; b?: true; i?: true; c?: true; m?: true; s?: true; h?: true; l?: true; fn?: true; cn?: true; cell?: true; u?: true; sup?: true; sub?: true; bl?: true; k?: string; hk?: string; ff?: TextFont; fz?: TextSize; src?: string };
/** The typefaces some of the text can be in besides the note's text font. */
export const TEXT_FONTS = ['serif', 'sans', 'mono'] as const;
export type TextFont = (typeof TEXT_FONTS)[number];
/** The sizes it can be, smaller and larger than the text round it, as LaTeX names them, from the smallest. */
export const TEXT_SIZES = ['tiny', 'small', 'large', 'Large', 'huge'] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
/** Each size, as many times the text's as it is. */
export const TEXT_SIZE_EM: Record<TextSize, number> = { tiny: 0.7, small: 0.85, large: 1.2, Large: 1.44, huge: 1.73 };
/** The colours text can be by name: the inks drawings have, so a theme colours them alike. */
export const TEXT_COLOURS = ['red', 'green', 'blue', 'purple'] as const;
/** Whether `k` is a colour text can be: an ink, or #rrggbb. */
export const isTextColour = (k: unknown): k is string => typeof k === 'string' && ((TEXT_COLOURS as readonly string[]).includes(k) || /^#[0-9a-f]{6}$/.test(k));
/** A formula; `num`: a display formula with a number, (1), (2)… */
/** A formula: `display` on a line of its own, then numbered (`num`), or with a `tag` of its own in place of a number, (1a) or (*). */
/** (`rows`: a numbered display formula that is one aligned block, numbered row by row) */
export type MathItem = { t: 'm'; id: Id; root: MRow; display: boolean; num?: true; tag?: string; rows?: true };
/** A tag as it's kept: what's typed, without brackets round it, at most 20 characters (empty: none). */
export const cleanTag = (s: unknown) => (typeof s === 'string' ? s.trim().replace(/^\((.*)\)$/, '$1').trim().slice(0, 20) : '');
export type Item = Char | MathItem;

export type BlockKind = 'p' | 'h1' | 'h2' | 'h3' | 'li' | 'ol' | 'code' | 'fence' | 'img' | 'tr' | 'diagram';
/**
 * `indent`: how deep a list item is nested (0, absent, at the top). Headings (`# ` in their
 * text) and code blocks (lines between ``` fences: `fence` and `code` lines) are read from
 * the text; an opening fence's `lang` names its language. An image (`img`) is its `src`
 * (a data URL), shown `w` pixels wide, with its items as the caption. A table row (`tr`) has
 * its cells between cell walls (characters marked `cell`); its table's first row is the
 * header (`head`), with the columns' alignment (see tables.ts). A diagram (`diagram`) is its
 * `shapes` on a canvas `w` by `h` (its own coordinates; shown scaled down to fit a narrower
 * page), with its items as the caption.
 *
 * `check`: a list item with a box to tick (true: ticked). `box`: the block is in a box — a
 * theorem, a definition, a proof, a quote… — with the blocks next to it that share its `id`.
 * `fold`: a heading whose section is folded away. `marker`: a numbered list item's style, a) or (i).
 * `more`: a line going on in the list item above it (Shift+Enter), with no marker of its own (see itemAt).
 * `float`: an image with the text after it wrapping round it, at the left or the right.
 * `indent` on a paragraph: how far it's indented from the left, a step at a time. `before`
 * and `after`: room above and below it, in lines (none: the usual room for its kind).
 * `align`: a paragraph's text lined up other than at the left, an image or a diagram placed
 * other than in the middle, or (on a table's header) the table placed other than at the left.
 */
export type Block = {
  id: Id;
  kind: BlockKind;
  items: Item[];
  indent?: number;
  lang?: string;
  src?: string;
  w?: number;
  head?: true;
  aligns?: ('left' | 'center' | 'right' | null)[];
  shapes?: Shape[];
  h?: number;
  check?: boolean;
  box?: Box;
  fold?: true;
  marker?: ListMarker;
  bullet?: Bullet;
  /** A table row's cells' own looks (see CellLook), by column; a header's columns' widths (px, null: as wide as they need). */
  cells?: (CellLook | null)[];
  widths?: (number | null)[];
  /** A table row's own height (px, at least: taller text makes it taller). */
  height?: number;
  /** A numbered item's own number: the count starts again from it (5. typed, or restarted at 1). */
  start?: number;
  more?: true;
  align?: Align;
  before?: number;
  after?: number;
  float?: 'left' | 'right';
};
/** The room a paragraph can have above or below it, in lines, in the order the menu steps through. */
export const SPACINGS = [0.5, 1, 2];
export type Align = 'left' | 'center' | 'right' | 'justify';
export const ALIGNS: Align[] = ['left', 'center', 'right', 'justify'];
/**
 * How a numbered list item (`ol`) is numbered, when not 1. 2. 3.: by letters or Roman numerals,
 * or (`1.1.`) with the numbers of the items it's in, 1., 1.1., 1.1.1.
 */
export type ListMarker = '1)' | 'a.' | 'a)' | '(a)' | 'i.' | 'i)' | '(i)' | '1.1.';
/** A line round a table cell, as a word processor has them (none set: the table's usual thin line). */
export type Edge = 'none' | 'thin' | 'thick' | 'double' | 'dashed' | 'dotted';
export const EDGES: Edge[] = ['none', 'thin', 'thick', 'double', 'dashed', 'dotted'];
/**
 * A table cell's own look: `v`, where its text sits, top, middle or bottom; `span` and `down`,
 * how many columns to its right and rows under it it takes in (merged with it, their own text
 * gone into it); `t`, `r`, `b`, `l`, its line on each side (a line two cells share is set on
 * both); `bg`, its shading (a highlight's colour, #rrggbb).
 */
export type CellLook = { v?: 'top' | 'middle' | 'bottom'; span?: number; down?: number; t?: Edge; r?: Edge; b?: Edge; l?: Edge; bg?: string };
/** How a bulleted item (`li`) is marked when not as its depth has it (▸ ◦ ▹). */
export type Bullet = 'dot' | 'circle' | 'square' | 'dash' | 'star' | 'arrow';
export const BULLETS: Bullet[] = ['dot', 'circle', 'square', 'dash', 'star', 'arrow'];
/**
 * The kinds of box: numbered ones (theorem… example) count together, as in many books; a
 * problem and an exercise each count on their own, and can take the number they're given; a
 * hint and a solution (to the problem above) are hidden in study mode.
 */
export type BoxKind = 'theorem' | 'lemma' | 'proposition' | 'corollary' | 'definition' | 'example' | 'problem' | 'exercise' | 'hint' | 'solution' | 'remark' | 'proof' | 'quote' | 'abstract';
/** `pin`: the box kept in view at the top of the screen while the note scrolls (each of its blocks has it). */
export type Box = { k: BoxKind; id: Id; pin?: true };
export const BOX_KINDS: BoxKind[] = ['theorem', 'lemma', 'proposition', 'corollary', 'definition', 'example', 'problem', 'exercise', 'hint', 'solution', 'remark', 'proof', 'quote', 'abstract'];
/** Boxes study mode hides, each behind a button to show it (see editor/study.svelte.ts). */
export const ANSWER_BOX = new Set<BoxKind>(['hint', 'solution']);
export const NUMBERED_BOX = new Set<BoxKind>(['theorem', 'lemma', 'proposition', 'corollary', 'definition', 'example', 'problem', 'exercise']);
/** Boxes counted on their own (Problem 1, 2… however many theorems), each kind by itself. */
export const OWN_COUNT = new Set<BoxKind>(['problem', 'exercise']);
/** What a box is called, at its start ('' for a quote). */
export const BOX_NAME: Record<BoxKind, string> = {
  theorem: 'Theorem', lemma: 'Lemma', proposition: 'Proposition', corollary: 'Corollary', definition: 'Definition',
  example: 'Example', problem: 'Problem', exercise: 'Exercise', hint: 'Hint', solution: 'Solution', remark: 'Remark', proof: 'Proof', quote: '', abstract: 'Abstract',
};
/** A reference's target is a formula (shown as (3)) or a box (Theorem 2). */
export const isRefItem = (it: Item | undefined): it is MathItem & { root: [MSym] } => it?.t === 'm' && it.root.length === 1 && it.root[0].k === 'sym' && !!it.root[0].ref;
/** Blocks shown as a figure with a caption under it: an image, a diagram. */
export const isFigure = (k: BlockKind) => k === 'img' || k === 'diagram';
export const isListKind = (k: BlockKind) => k === 'li' || k === 'ol';
/**
 * The list item line `b` is in: the line itself, or for one going on in an item (`more`) the
 * item's first line, above it at its depth. (With no item left there, it's an item itself.)
 */
export function itemAt(blocks: Block[], b: number): number {
  const blk = blocks[b];
  if (!blk?.more || !isListKind(blk.kind)) return b;
  const d = blk.indent ?? 0;
  for (let k = b - 1; k >= 0; k--) {
    const x = blocks[k], xd = x.indent ?? 0;
    if (!isListKind(x.kind) || xd < d || x.box?.id !== blk.box?.id) break;
    if (xd === d && !x.more) return k;
  }
  return b;
}
/** Line `b` and the lines after it going on in the same list item (nested items between them left out). */
export function itemLines(blocks: Block[], b: number): number[] {
  const out = [b], d = blocks[b].indent ?? 0;
  if (!isListKind(blocks[b].kind)) return out;
  for (let k = b + 1; k < blocks.length; k++) {
    const x = blocks[k], xd = x.indent ?? 0;
    if (!isListKind(x.kind) || xd < d || x.box?.id !== blocks[b].box?.id || (xd === d && !x.more)) break;
    if (xd === d) out.push(k);
  }
  return out;
}
/** Deepest a list item can be nested. */
export const MAX_INDENT = 4;

export type ArrowHead = 'end' | 'both' | 'none';
export type Arrow = {
  id: Id;
  from: Id[];
  to: Id[];
  /** How far the curve's middle is pulled across the arrow (a fraction of its length)... */
  bend: number;
  /** ...and along it, towards the tip (absent: 0, the middle). */
  skew?: number;
  head: ArrowHead;
  dash: boolean;
  boxed: boolean;
  label: string;
  color?: string;
  /** Where its note was put by hand (see NoteAt); absent: placed automatically. */
  note?: NoteAt;
  /** Where each end attaches on its target (see Attach); absent: wherever faces the other end. */
  fromAt?: Attach;
  toAt?: Attach;
};
/** A point on the edge of an arrow end's target box, as fractions of its width and height. */
export type Attach = { x: number; y: number };

/** A shape drawn around / under / beside a run of text or math. */
/** (`note`: no shape, only its note, under what it's on.) */
export type MarkKind = 'box' | 'circle' | 'underline' | 'highlight' | 'brace' | 'leftbrace' | 'rightbrace' | 'strike' | 'note';
export type Mark = { id: Id; kind: MarkKind; at: Id[]; dash: boolean; label: string; color?: string; note?: NoteAt };
/**
 * A note placed by hand: its centre's offset from the middle of its drawing (an arrow's
 * midpoint). It lies over the text, unless `room`: then the lines make room for it where it
 * is, as they do for a note placed automatically.
 */
export type NoteAt = { dx: number; dy: number; room?: true };

/**
 * Settings kept in the note itself (not the app's): only what differs from the default is
 * there, so a note without any follows the settings for all notes. Any of config.ts's
 * NOTE_KEYS, nested as in the config: `numbering: 'heading'` (formulas and numbered boxes count
 * again from each # heading, (2.5) and Theorem 2.3), `headings` (headings numbered, 2 and 2.1,
 * but one with {-} at its end), `fontSize`, `typing: { autoMath }`… and its own substitutions:
 * `typing: { substitutions: { greek: true } }`, `snippets: { text: { '->': '⟶', '=>': false } }`
 * (false: one set for all notes, off in this note; see config.ts's noteSubs).
 */
export type NoteSettings = { numbering?: 'through' | 'heading'; headings?: boolean; [key: string]: unknown };

/**
 * `ink`: what's drawn on top of the note, each shape pinned to a block (see sketch/shapes.ts).
 * `kind`: the preset it was made from ("lecture notes"), which names it ("New Lecture Notes")
 * till it has a heading.
 */
export type Doc = { blocks: Block[]; arrows: Arrow[]; marks: Mark[]; ink?: Placed[]; settings?: NoteSettings; kind?: string };

const prefix = Math.random().toString(36).slice(2, 6);
let counter = 0;
export const uid = (): Id => `${prefix}${(counter++).toString(36)}`;
/** A note's own id: long, as every note ever made on a computer has one (two alike would save one note over the other). */
export const noteId = (): Id => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

export const sym = (v: string, src?: string): MSym => (src ? { k: 'sym', id: uid(), v, src } : { k: 'sym', id: uid(), v });
export const cmd = (name: string, slots: MRow[], cols?: number): MCmd =>
  cols ? { k: 'cmd', id: uid(), name, slots, cols } : { k: 'cmd', id: uid(), name, slots };
export const ch = (c: string): Char => ({ t: 'c', id: uid(), ch: c });
export const chars = (s: string): Char[] => [...s].map(ch);
export const math = (root: MRow = [], display = false): MathItem => ({ t: 'm', id: uid(), root, display });
export const block = (items: Item[] = [], kind: BlockKind = 'p'): Block => ({ id: uid(), kind, items: itemList(items) });

// A block's items change only through these (never the list's own splice or push), and a changed
// character is a new object with the same id: so the page can tell what changed from which
// objects are new, without a signal for every field of every character (see items.svelte.ts).
import { itemList } from './items.svelte';
export { ItemList, itemList, spliceItems, appendItems, setItem, editItems } from './items.svelte';

/** A copy of character `c` with `patch` (a field given as undefined taken out). */
export function charWith(c: Char, patch: Partial<Char>): Char {
  const out: Record<string, unknown> = { ...c, ...patch };
  for (const k of Object.keys(patch)) if (patch[k as keyof Char] === undefined) delete out[k];
  return out as Char;
}

/** Deep-copy a math row with fresh ids (for paste / duplication). */
export function cloneRow(row: MRow): MRow {
  return row.map((n) => (n.k === 'sym' ? { ...n, id: uid() } : { ...n, id: uid(), slots: n.slots.map(cloneRow) }));
}

/**
 * A deep copy of plain data (objects, arrays, strings, numbers: what a note is made of), as
 * `$state.snapshot` makes of the live document but a few times quicker: reading through the
 * live document's proxies is most of the cost, and this asks them the least.
 */
export function plainCopy<T>(v: T): T {
  if (Array.isArray(v)) {
    const n = v.length, out = new Array(n);
    for (let i = 0; i < n; i++) out[i] = plainCopy(v[i]);
    return out as T;
  }
  if (v !== null && typeof v === 'object') {
    const out: Record<string, unknown> = {}, keys = Object.keys(v);
    for (let i = 0; i < keys.length; i++) out[keys[i]] = plainCopy((v as Record<string, unknown>)[keys[i]]);
    return out as T;
  }
  return v;
}

/** Collect every id present in the document (used to prune dangling arrows). */
export function allIds(doc: Doc): Set<Id> {
  const ids = new Set<Id>();
  const walk = (row: MRow) => {
    for (const n of row) {
      ids.add(n.id);
      if (n.k === 'cmd') n.slots.forEach(walk);
    }
  };
  for (const b of doc.blocks) {
    ids.add(b.id);
    for (const it of b.items) {
      ids.add(it.id);
      if (it.t === 'm') walk(it.root);
    }
  }
  return ids;
}
