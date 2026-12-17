// On-disk note format.
//
// In memory every character has an id (arrows anchor to ids). On disk that
// would be wasteful, so text is stored as plain strings and arrow anchors on
// characters/blocks are rewritten as positions. Math nodes keep their ids.
//
//   { format: 'notex', version: 1,
//     blocks: [{ kind, content: ['plain text', { s: 'bold text', b: 1 }, { m: MRow, id, d?: 1 }, ...] }],
//     arrows: [{ from: ['c0.4', 'c0.5', '<math node id>'], to: [...], ... }],
//     marks: [{ kind: 'circle', at: [...], ... }],
//     settings?: { numbering: 'heading' },   (the note's own settings, when not the defaults)
//     kind?: 'lecture notes' }   (the preset it was made from: it names the note till it has a heading)
//
// Anchor forms: `c<block>.<offset>` a character, `b<block>` a whole block,
// anything else a math item / math node id.

import { ALIGNS, BULLETS, EDGES, TEXT_FONTS, TEXT_SIZES, type Bullet, type CellLook, type Edge, cleanTag, isTextColour, block, ch, chars, spliceItems, type TextFont, type TextSize, type Align, type Arrow, type Box, type Mark, type Block, type BlockKind, type Doc, type Id, type Item, type ListMarker, type MRow, type NoteSettings } from './model';
import { moved, type Placed, type Shape } from './sketch/shapes';
import { headingOf } from './markdown';
import { isImageSrc } from './images';
import { structureTables } from './tables';
import { mendDoc } from './mend';

/** Plain text, styled text (bold / italic / inline code), or a formula. */
/** (`k`: coloured text, its colour; `img`: an image in the line, its address) */
type Content = string | { s: string; b?: 1; i?: 1; c?: 1; k?: string; hk?: string; ff?: string; fz?: string; img?: string } | { m: MRow; id: Id; d?: 1; n?: 1; r?: 1; tag?: string };
/**
 * A table row (`tr`) is its text with | for each cell wall; `lit` lists the | that are typed
 * text, not walls. Its table's header has `head` and the columns' alignment.
 */
type FileBlock = { kind: BlockKind; content: Content[]; indent?: number; lang?: string; src?: string; w?: number; h?: number; shapes?: Shape[]; head?: 1; aligns?: Block['aligns']; lit?: number[]; check?: boolean; box?: Box; fold?: 1; marker?: ListMarker; bullet?: Bullet; cells?: (CellLook | null)[]; widths?: (number | null)[]; height?: number; start?: number; more?: 1; align?: Align; before?: number; after?: number; float?: 'left' | 'right' };
type FileArrow = Omit<Arrow, 'id'>;
type FileMark = Omit<Mark, 'id'>;
/** What's drawn on the note: what each shape is pinned to (`at`), a block or a character of its text, as an anchor. */
type FileInk = Placed;
/**
 * Version 2: the markdown is in the text (** ` # ```); version 1 had styles and kinds for it.
 * Version 3: what's drawn on the note is placed across the page from the text's left edge;
 * before, from the page's (see OLD_INK_SHIFT).
 */
const VERSION = 3;
export type NoteFile = { format: 'notex'; version: 1 | 2 | 3; blocks: FileBlock[]; arrows: FileArrow[]; marks?: FileMark[]; ink?: FileInk[]; settings?: NoteSettings; kind?: string };

/**
 * How far the text started from the page's left edge when what's drawn on the note was placed
 * from the page's edge (version 2 files, and backups without `inkFrom`): moved by it to be
 * placed from the text's, as on paper (where the page has no padding).
 */
export const OLD_INK_SHIFT = 32;
const fromText = (ink: Placed[]): Placed[] => ink.map((s) => moved(s, -OLD_INK_SHIFT, 0));
/** The ink of a note kept in its in-memory form (a backup), from the text's edge: marked `inkFrom: 'text'` once it is. */
export const rawInk = (d: { ink?: Placed[]; inkFrom?: string }): Placed[] | undefined => (d.ink && d.inkFrom !== 'text' ? fromText(d.ink) : d.ink);

/**
 * Each block's part of the file, by block, for blocks that never change once made (the
 * editor's snapshots): saving again then encodes only the blocks that changed. Never for
 * live blocks, which change in place.
 */
export type FileParts = WeakMap<Block, FileBlock>;

export function encode(doc: Doc, parts?: FileParts): NoteFile {
  // only the characters drawings are anchored to need their place written down
  const anchored = new Set<Id>();
  for (const a of doc.arrows) for (const id of [...a.from, ...a.to]) anchored.add(id);
  for (const m of doc.marks) for (const id of m.at) anchored.add(id);
  for (const s of doc.ink ?? []) anchored.add(s.at);
  const where = new Map<Id, string>();
  const blocks = doc.blocks.map((b, bi): FileBlock => {
    where.set(b.id, `b${bi}`);
    if (anchored.size) b.items.forEach((it, o) => it.t === 'c' && anchored.has(it.id) && where.set(it.id, `c${bi}.${o}`));
    let fb = parts?.get(b);
    if (!fb) (fb = encodeBlock(b)), parts?.set(b, fb);
    return fb;
  });
  const mapIds = (ids: Id[]) => ids.map((id) => where.get(id) ?? id);
  const arrows = doc.arrows.map(({ id: _id, ...a }) => ({ ...a, from: mapIds(a.from), to: mapIds(a.to) }));
  const marks = doc.marks.map(({ id: _id, ...m }) => ({ ...m, at: mapIds(m.at) }));
  const file: NoteFile = { format: 'notex', version: VERSION, blocks, arrows };
  if (marks.length) file.marks = marks;
  // (a shape on a block that's gone goes too)
  const ink = (doc.ink ?? []).filter((s) => where.has(s.at)).map((s) => ({ ...s, at: where.get(s.at)! }) as FileInk);
  if (ink.length) file.ink = ink;
  if (hasSettings(doc.settings)) file.settings = { ...doc.settings };
  if (doc.kind) file.kind = doc.kind;
  return file;
}

/** A block as it's written in the file (where it is in the note doesn't come into it). */
function encodeBlock(b: Block): FileBlock {
  const content: Content[] = [];
  let run = '', colour: string | undefined, hl: string | undefined, ff: TextFont | undefined, fz: TextSize | undefined;
  const flush = () => {
    if (run) content.push(colour || hl || ff || fz ? { s: run, ...(colour ? { k: colour } : {}), ...(hl ? { hk: hl } : {}), ...(ff ? { ff } : {}), ...(fz ? { fz } : {}) } : run);
    run = '';
  };
  for (const it of b.items) {
    if (it.t === 'c' && it.src) {
      flush();
      content.push({ s: it.ch, img: it.src, ...(it.k ? { k: it.k } : {}) });
    } else if (it.t === 'c') {
      if (it.k !== colour || it.hk !== hl || it.ff !== ff || it.fz !== fz) flush(), (colour = it.k), (hl = it.hk), (ff = it.ff), (fz = it.fz);
      run += it.ch;
    } else {
      flush();
      content.push({ m: it.root, id: it.id, ...(it.display ? { d: 1 as const } : {}), ...(it.num ? { n: 1 as const } : {}), ...(it.display && it.num && it.rows ? { r: 1 as const } : {}), ...(it.display && it.tag ? { tag: it.tag } : {}) });
    }
  }
  flush();
  return {
    // (headings and code are in the text)
    kind: b.kind === 'li' || b.kind === 'ol' || b.kind === 'img' || b.kind === 'tr' || b.kind === 'diagram' ? b.kind : 'p',
    content,
    ...(b.kind === 'tr' && b.head ? { head: 1 as const, aligns: b.aligns ?? [] } : {}),
    ...(b.kind === 'tr' && b.items.some((it) => it.t === 'c' && it.ch === '|' && !it.cell)
      ? { lit: b.items.flatMap((it, o) => (it.t === 'c' && it.ch === '|' && !it.cell ? [o] : [])) }
      : {}),
    ...(b.indent ? { indent: b.indent } : {}),
    ...(b.src ? { src: b.src } : {}),
    ...(b.w ? { w: b.w } : {}),
    ...(b.kind === 'diagram' ? { h: b.h ?? 0, shapes: b.shapes ?? [] } : {}),
    ...(b.check !== undefined && b.kind === 'li' ? { check: b.check } : {}),
    ...(b.box ? { box: { k: b.box.k, id: b.box.id, ...(b.box.pin ? { pin: true as const } : {}) } } : {}),
    ...(b.fold ? { fold: 1 as const } : {}),
    ...(b.kind === 'ol' && b.marker ? { marker: b.marker } : {}),
    ...(b.kind === 'li' && b.bullet ? { bullet: b.bullet } : {}),
    ...(b.kind === 'tr' && b.cells ? { cells: b.cells } : {}),
    ...(b.kind === 'tr' && b.head && b.widths ? { widths: b.widths } : {}),
    ...(b.kind === 'tr' && b.height ? { height: b.height } : {}),
    ...(b.kind === 'ol' && b.start !== undefined ? { start: b.start } : {}),
    ...(b.more && (b.kind === 'li' || b.kind === 'ol') ? { more: 1 as const } : {}),
    ...(b.align ? { align: b.align } : {}),
    ...(b.before !== undefined ? { before: b.before } : {}),
    ...(b.after !== undefined ? { after: b.after } : {}),
    ...(b.kind === 'img' && b.float ? { float: b.float } : {}),
  };
}

export function decode(file: NoteFile): Doc {
  const blocks: Block[] = file.blocks.map((fb) => {
    const items: Item[] = [];
    for (const c of fb.content ?? []) {
      if (typeof c === 'string') for (const s of c) items.push(ch(s));
      else if ('s' in c)
        for (const s of c.s) {
          const x = ch(s);
          if (c.b) x.b = true;
          if (c.i) x.i = true;
          if (c.c) x.c = true;
          if (isTextColour(c.k)) x.k = c.k;
          if (isTextColour(c.hk)) x.hk = c.hk;
          if (TEXT_FONTS.includes(c.ff as TextFont)) x.ff = c.ff as TextFont;
          if (TEXT_SIZES.includes(c.fz as TextSize)) x.fz = c.fz as TextSize;
          if (isImageSrc(c.img)) x.src = c.img;
          items.push(x);
        }
      else items.push({ t: 'm', id: c.id, root: c.m, display: !!c.d, ...(c.n ? { num: true as const } : {}), ...(c.d && c.n && c.r ? { rows: true as const } : {}), ...(c.d && cleanTag(c.tag) ? { tag: cleanTag(c.tag) } : {}) });
    }
    // a row's | are cell walls, but those typed as text (marked before they're the block's, as
    // block() makes its own copies of them)
    if (fb.kind === 'tr') {
      const lit = new Set(fb.lit ?? []);
      items.forEach((it, o) => it.t === 'c' && it.ch === '|' && !lit.has(o) && (it.cell = true));
    }
    const blk = block(items, fb.kind);
    if (fb.kind === 'tr' && fb.head) (blk.head = true), (blk.aligns = fb.aligns ?? []);
    if (fb.indent) blk.indent = fb.indent;
    if (fb.lang) blk.lang = fb.lang;
    if (fb.src) blk.src = fb.src;
    if (fb.w) blk.w = fb.w;
    if (fb.kind === 'diagram') (blk.shapes = fb.shapes ?? []), (blk.h = fb.h ?? 240);
    if (fb.kind === 'li' && typeof fb.check === 'boolean') blk.check = fb.check;
    if (fb.box) blk.box = { k: fb.box.k, id: fb.box.id, ...(fb.box.pin ? { pin: true as const } : {}) };
    if (fb.fold) blk.fold = true;
    if (fb.kind === 'ol' && fb.marker) blk.marker = fb.marker;
    if (fb.kind === 'li' && BULLETS.includes(fb.bullet!)) blk.bullet = fb.bullet;
    // (a table's cells' looks and columns' widths: each as it can be, the rest as usual)
    if (fb.kind === 'tr' && Array.isArray(fb.cells)) {
      const n = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 && (v as number) < 100 ? (v as number) : undefined);
      const edge = (v: unknown) => (EDGES.includes(v as Edge) ? (v as Edge) : undefined);
      const cells = fb.cells.map((x): CellLook | null => {
        if (!x || typeof x !== 'object') return null;
        // (lines as notes saved before sides of their own had them: none or thick at the right and under, or thick under)
        const old = (x as { line?: string }).line, legacy = old === 'none' ? 'none' : old === 'thick' || old === 'under' ? 'thick' : undefined;
        const look: CellLook = {
          v: ['top', 'middle', 'bottom'].includes(x.v!) ? x.v : undefined, span: n(x.span), down: n(x.down),
          t: edge(x.t), r: edge(x.r) ?? (old !== 'under' ? legacy : undefined), b: edge(x.b) ?? legacy, l: edge(x.l),
          bg: typeof x.bg === 'string' && /^#[0-9a-f]{6}$/i.test(x.bg) ? x.bg.toLowerCase() : undefined,
        };
        for (const k of Object.keys(look) as (keyof CellLook)[]) if (look[k] === undefined) delete look[k];
        return Object.keys(look).length ? look : null;
      });
      if (cells.some(Boolean)) blk.cells = cells;
    }
    if (fb.kind === 'tr' && fb.head && Array.isArray(fb.widths)) {
      const widths = fb.widths.map((w) => (typeof w === 'number' && w >= 10 && w <= 4000 ? w : null));
      if (widths.some((w) => w !== null)) blk.widths = widths;
    }
    if (fb.kind === 'tr' && typeof fb.height === 'number' && fb.height >= 8 && fb.height <= 2000) blk.height = Math.round(fb.height);
    // (a number to start from: a whole one, not too long to show)
    if (fb.kind === 'ol' && Number.isInteger(fb.start) && fb.start! >= 1 && fb.start! < 10000) blk.start = fb.start;
    if (fb.more && (fb.kind === 'li' || fb.kind === 'ol')) blk.more = true;
    if (fb.align && ALIGNS.includes(fb.align)) blk.align = fb.align;
    if (typeof fb.before === 'number' && fb.before >= 0 && fb.before <= 4) blk.before = fb.before;
    if (typeof fb.after === 'number' && fb.after >= 0 && fb.after <= 4) blk.after = fb.after;
    if (fb.kind === 'img' && (fb.float === 'left' || fb.float === 'right')) blk.float = fb.float;
    return blk;
  });
  const resolve = (ref: string): Id => {
    const cm = /^c(\d+)\.(\d+)$/.exec(ref);
    if (cm) return blocks[+cm[1]]?.items[+cm[2]]?.id ?? ref;
    const bm = /^b(\d+)$/.exec(ref);
    if (bm) return blocks[+bm[1]]?.id ?? ref;
    return ref;
  };
  let n = 0;
  const arrows: Arrow[] = (file.arrows ?? []).map((a) => ({ ...a, id: `a${Date.now().toString(36)}${n++}`, from: a.from.map(resolve), to: a.to.map(resolve) }));
  const marks: Mark[] = (file.marks ?? []).map((m) => ({ ...m, id: `k${Date.now().toString(36)}${n++}`, at: m.at.map(resolve) }));
  // (a place that isn't in the note, as after a merge: its first line)
  const place = (ref: string): Id => {
    const id = resolve(ref);
    return id === ref && blocks.length ? blocks[0].id : id;
  };
  let ink: Placed[] = (Array.isArray(file.ink) ? file.ink : []).filter(Boolean).map((s) => ({ ...s, at: place(String(s.at)) }) as Placed);
  if (file.version < 3) ink = fromText(ink);
  return withMarkdown({ blocks, arrows, marks, ...(ink.length ? { ink } : {}), ...settingsOf(file.settings), ...kindOf(file.kind) });
}

/** The preset a note was made from, as part of its Doc (nothing when there's none, or it isn't a name). */
const kindOf = (k: unknown): { kind?: string } => (typeof k === 'string' && k.trim() ? { kind: k.trim() } : {});

/** Whether a note has settings of its own (an empty object is the defaults). */
export const hasSettings = (s: NoteSettings | undefined): s is NoteSettings => !!s && Object.keys(s).length > 0;
/** A note's settings as a part of its Doc: nothing when they're the defaults. */
export const settingsOf = (s: NoteSettings | undefined): { settings?: NoteSettings } => (hasSettings(s) ? { settings: { ...s } } : {});

/**
 * A note from before the markdown was in the text (styles, headings and code blocks as
 * flags and kinds): the same, with its markers written in. Drawings keep their anchors
 * (the characters keep their ids). What's in markdown already is left as it is.
 */
export function withMarkdown(doc: Doc): Doc {
  mendDoc(doc);
  const blocks = doc.blocks, out: Block[] = [];
  const plain = (b: Block) => b.items.map((i) => (i.t === 'c' ? i.ch : '\uFFFC')).join('');
  for (let bi = 0; bi < blocks.length; bi++) {
    const blk = blocks[bi];
    // a code block: its lines between fences
    if (blk.kind === 'code' && blocks[bi - 1]?.kind !== 'code' && blocks[bi - 1]?.kind !== 'fence') {
      out.push(block(chars('```' + (blk.lang ?? ''))));
      let j = bi;
      for (; blocks[j]?.kind === 'code'; j++) {
        delete blocks[j].lang;
        for (const it of blocks[j].items) if (it.t === 'c') delete it.b, delete it.i, delete it.c, delete it.m;
        out.push(blocks[j]);
      }
      if (blocks[j]?.kind !== 'fence') out.push(block(chars('```')));
      bi = j - 1;
      continue;
    }
    // a heading: its #s
    const h = /^h([1-3])$/.exec(blk.kind);
    if (h && !headingOf(plain(blk))) spliceItems(blk, 0, 0, chars('#'.repeat(+h[1]) + ' '));
    // styled text: between its markers
    if (!blk.items.some((i) => i.t === 'c' && i.m)) blk.items = withMarkers(blk.items);
    out.push(blk);
  }
  // markdown tables (from a file before tables were tables, or written out): tables
  doc.blocks = structureTables(out);
  return doc;
}

/** Styled runs (flags) as text between markers: ` ** * ***, spaces kept outside them. */
function withMarkers(items: Item[]): Item[] {
  const key = (it: Item) => (it.t !== 'c' ? '' : it.c ? 'c' : (it.b ? 'b' : '') + (it.i ? 'i' : ''));
  if (!items.some(key)) return items;
  const MK: Record<string, string> = { c: '`', b: '**', i: '*', bi: '***' };
  const out: Item[] = [];
  for (let i = 0; i < items.length; ) {
    const k = key(items[i]);
    let j = i;
    while (j < items.length && key(items[j]) === k) j++;
    const run = items.slice(i, j);
    for (const it of run) if (it.t === 'c') delete it.b, delete it.i, delete it.c;
    const ws = (it: Item) => it.t === 'c' && /\s/.test(it.ch);
    let a = 0, z = run.length;
    if (k && k !== 'c') {
      while (a < z && ws(run[a])) a++;
      while (z > a && ws(run[z - 1])) z--;
    }
    // (code holding a backtick is fenced by two)
    const mk = k === 'c' && run.some((it) => it.t === 'c' && it.ch === '`') ? '``' : MK[k];
    if (k && z > a) out.push(...run.slice(0, a), ...chars(mk), ...run.slice(a, z), ...chars(mk), ...run.slice(z));
    else out.push(...run);
    i = j;
  }
  return out;
}

export function serialize(doc: Doc, parts?: FileParts): string {
  return JSON.stringify(encode(doc, parts));
}

/** A note saved by a newer notex than this one: not opened, as saving it here would drop what this one doesn't know. */
export class NewerFile extends Error {
  constructor() {
    super('it was saved by a newer version of notex, so update notex to open it');
    this.name = 'Error';
  }
}

export function deserialize(text: string): Doc {
  // (some editors put a byte order mark at a file's start)
  const data = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (data?.format === 'notex' && data.version > VERSION) throw new NewerFile();
  if (data?.format === 'notex' && Array.isArray(data.blocks)) return decode(data);
  // Raw in-memory documents (older saves, clipboard JSON).
  const doc = data?.doc ?? data;
  if (!doc || !Array.isArray(doc.blocks)) throw new Error('not a notex note');
  return withMarkdown({ blocks: doc.blocks, arrows: doc.arrows ?? [], marks: doc.marks ?? [], ...(doc.ink ? { ink: rawInk(doc) } : {}), ...settingsOf(doc.settings), ...kindOf(doc.kind) });
}
