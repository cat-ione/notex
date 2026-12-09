// A block's items, as the note holds them: a list Svelte doesn't wrap (it wraps only plain arrays
// and objects), so the page doesn't watch every field of every character, which took about
// 8 KB a character. The list changes only through spliceItems and the rest below, each giving
// the block a new list, which tells the page. A character in it is never changed (a changed one
// is a new object with the same id: charWith in model.ts), and a formula is wrapped as state, as
// its tree is edited in place.

import type { Block, Item, MathItem } from './model';

export class ItemList extends Array<Item> {
  // (map, filter, slice… give plain arrays: what they make isn't a block's list)
  static get [Symbol.species]() {
    return Array;
  }
}

/** Formulas wrapped as state (the wrapped object, which is what the list holds). */
const wrapped = new WeakSet<object>();

/** A formula wrapped as state if it isn't already; anything else as it is. */
function wrap(it: Item): Item {
  if (it.t !== 'm' || wrapped.has(it)) return it;
  const s = $state(it as MathItem);
  wrapped.add(s);
  return s;
}

/** `items` as a block's list: characters plain objects, formulas wrapped (a list already one as it is). */
export function itemList(items: readonly Item[]): ItemList {
  if (items instanceof ItemList) return items;
  // (a plain list may be state itself: its characters plain again)
  const raw = $state.snapshot(items as Item[]) as Item[];
  const out = new ItemList();
  for (let i = 0; i < raw.length; i++) out.push(wrap(raw[i]));
  return out;
}

/** `blk`'s items changed by `f`, on a copy, which becomes the block's list. */
function change<T>(blk: Block, f: (list: Item[]) => T): T {
  const list = ItemList.from(itemList(blk.items)) as ItemList;
  const out = f(list);
  for (let i = 0; i < list.length; i++) if (list[i].t === 'm') list[i] = wrap(list[i]);
  blk.items = list;
  return out;
}

/** `del` of `blk`'s items from `at` taken out and `ins` put in their place; returns those taken out. */
export function spliceItems(blk: Block, at: number, del: number, ins: Item[] = []): Item[] {
  return change(blk, (l) => l.splice(at, del, ...ins));
}
/** `ins` put after the last of `blk`'s items. */
export function appendItems(blk: Block, ins: Item[]): void {
  change(blk, (l) => void l.push(...ins));
}
/** Item `o` of `blk` in place of what was there (a changed character: a copy with the same id). */
export function setItem(blk: Block, o: number, it: Item): void {
  change(blk, (l) => void (l[o] = it));
}
/** Many changes to `blk`'s items at once: `f` changes the list it's given (one change, not one each). */
export function editItems(blk: Block, f: (items: Item[]) => void): void {
  change(blk, f);
}
