// Lines copied or cut, kept as they are (list items, ticks, boxes, images, diagrams, the arrows
// between them), so pasting them back in notex loses nothing. The system's clipboard has their text.

import { allIds, block, isFigure, plainCopy, uid, type Arrow, type Block, type Doc, type Id, type Mark } from './model';

/**
 * `text`: what the system's clipboard was given, which says whether it's still this copy that's
 * pasted. `whole`: the first line was taken from its start, so it comes back as the kind of line
 * it was. `ink`: what was drawn on lines that were cut, and where each was pinned.
 */
export type Clip = { text: string; lines: Block[]; whole: boolean; arrows: Arrow[]; marks: Mark[]; cut: boolean; ink: [shape: Id, at: Id][] };

type Range = { s: { b: number; o: number }; e: { b: number; o: number } };

/** The lines in `r`, with what's attached to them. Null: they hold part of a table (which is pasted from its markdown). */
export function takeLines(doc: Doc, r: Range, text: string, cut: boolean): Clip | null {
  const blocks = doc.blocks.slice(r.s.b, r.e.b + 1), many = blocks.length > 1;
  if (blocks.some((b) => b.kind === 'tr')) {
    const part = (b: Block | undefined) => b?.kind === 'tr' && !b.head;
    if (!many || part(blocks[0]) || part(doc.blocks[r.e.b + 1])) return null;
  }
  // (selected up to the start of a line: that line isn't in it)
  const upTo = many && !r.e.o && doc.blocks[r.e.b].items.length > 0, end = upTo ? r.e.b - 1 : r.e.b;
  const lines = blocks.map((b, i) => {
    if (r.s.b + i > end) return block();
    const copy = plainCopy(b);
    if (b.kind !== 'tr') copy.items = copy.items.slice(i ? 0 : r.s.o, i === blocks.length - 1 ? r.e.o : undefined);
    // (part of a box is only its text)
    if (b.box && doc.blocks.some((x, k) => x.box?.id === b.box!.id && (k < r.s.b || k > end))) delete copy.box;
    return copy;
  });
  const ids = allIds({ blocks: lines, arrows: [], marks: [] }), has = (i: Id) => ids.has(i);
  // (an arrow to somewhere else comes back with a cut line, but isn't copied with a copied one)
  const enough = (at: Id[][]) => (cut ? at.some((x) => x.some(has)) : at.every((x) => x.some(has)));
  return {
    text,
    lines,
    whole: many && (r.s.o === 0 || lines[0].kind === 'tr'),
    arrows: plainCopy(doc.arrows.filter((a) => enough([a.from, a.to]))),
    marks: plainCopy(doc.marks.filter((m) => enough([m.at]))),
    cut,
    ink: cut ? (doc.ink ?? []).filter((s) => has(s.at)).map((s) => [s.id, s.at]) : [],
  };
}

/** What's text, or a name: never an id, whatever it says. */
const TEXT = new Set(['ch', 'v', 'src', 'label', 'lang', 'name', 'kind', 'k', 'hk', 'color', 'tag']);

/**
 * A copy of the clip to put in `doc`. An id that's free there stays, so what points at a line
 * that was cut still does; one in use (pasted twice, or only copied) is a new one everywhere in
 * the copy. Arrows with an end that isn't there are left out.
 */
export function linesFor(doc: Doc, clip: Clip): Clip {
  const used = allIds(doc), ids = allIds({ blocks: clip.lines, arrows: [], marks: [] });
  for (const b of doc.blocks) if (b.box) used.add(b.box.id);
  for (const x of [...doc.arrows, ...doc.marks, ...doc.blocks.flatMap((b) => b.shapes ?? [])]) used.add(x.id);
  for (const b of clip.lines) if (b.box) ids.add(b.box.id);
  for (const x of [...clip.arrows, ...clip.marks, ...clip.lines.flatMap((b) => b.shapes ?? [])]) ids.add(x.id);
  const now = new Map<Id, Id>();
  for (const id of ids) if (used.has(id)) now.set(id, uid());
  const copy = <T>(v: T, key = ''): T => {
    if (typeof v === 'string') return (TEXT.has(key) ? v : (now.get(v) ?? v)) as T;
    if (Array.isArray(v)) return v.map((x) => copy(x, key)) as T;
    if (v === null || typeof v !== 'object') return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x, k)])) as T;
  };
  const lines = copy(clip.lines);
  // an arrow between a pasted line and one that was there: only as a cut line comes back
  const inside = allIds({ blocks: lines, arrows: [], marks: [] });
  const back = clip.cut && ![...allIds({ blocks: clip.lines, arrows: [], marks: [] })].some((id) => id !== clip.lines[0].id && now.has(id));
  const there = (at: Id[]) => at.some((i) => inside.has(i) || (back && used.has(i)));
  return {
    ...clip,
    lines,
    arrows: copy(clip.arrows).filter((a) => there(a.from) && there(a.to)),
    marks: copy(clip.marks).filter((m) => there(m.at)),
    ink: back ? clip.ink.filter(([, at]) => !now.has(at)) : [],
  };
}

/** Line `to` made the kind of line `from` is (its box, tick, image, drawing… too); its id and text stay. */
export function likeLine(to: Block, from: Block) {
  for (const k of Object.keys(to) as (keyof Block)[]) if (k !== 'id' && k !== 'items') delete to[k];
  const { id: _, items: __, ...rest } = from;
  Object.assign(to, rest);
}

/** A line that text can't be joined to the end or the start of: a figure, a table's row. */
export const standsAlone = (b: Block) => isFigure(b.kind) || b.kind === 'tr';
