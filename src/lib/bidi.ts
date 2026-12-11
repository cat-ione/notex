// Which way text runs: a paragraph right to left when it starts in a script written that way
// (Hebrew, Arabic…), as a word processor does it, and which way each character in it runs, for
// the caret's side of it. A small part of the Unicode bidirectional algorithm: enough for
// paragraphs in one direction with words of the other in them.

import type { Item } from './model';

export type Dir = 'ltr' | 'rtl';
/** How a note's paragraphs run: each by its first letter, or every one the same way. */
export const DIRECTIONS = ['auto', 'ltr', 'rtl'] as const;
export type Direction = (typeof DIRECTIONS)[number];
export const DIRECTION_NAMES: Record<Direction, string> = { auto: 'by first letter', ltr: 'left to right', rtl: 'right to left' };

const RTL_SCRIPT = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}]/u;
const LETTER = /\p{L}/u;

/** A character's own direction: a letter's script's, none for anything else (digits, spaces, punctuation). */
export function strongDir(ch: string): Dir | null {
  if (!LETTER.test(ch)) return null;
  return RTL_SCRIPT.test(ch) ? 'rtl' : 'ltr';
}

/** The direction of the first letter in some items (a formula has none of its own), or null. */
export function firstStrong(items: readonly Item[]): Dir | null {
  for (const it of items) {
    if (it.t !== 'c' || it.src) continue;
    const d = strongDir(it.ch);
    if (d) return d;
  }
  return null;
}

/**
 * Which way each item runs in a paragraph running `base`: a letter its own way, a digit left
 * to right, and anything else (a space, punctuation, a formula) the way of the letters either
 * side of it if they agree, else the paragraph's.
 */
export function itemDirs(items: readonly Item[], base: Dir): Dir[] {
  const own = items.map((it) => (it.t === 'c' && !it.src ? (strongDir(it.ch) ?? (/\p{Nd}/u.test(it.ch) ? 'num' : null)) : null));
  const out: Dir[] = new Array(items.length);
  // (the last letter's direction before each place, then the next one's after it)
  let before: Dir | null = null;
  const prev: (Dir | null)[] = new Array(items.length);
  for (let o = 0; o < items.length; o++) {
    prev[o] = before;
    const d = own[o];
    if (d === 'ltr' || d === 'rtl') before = d;
  }
  let after: Dir | null = null;
  for (let o = items.length - 1; o >= 0; o--) {
    const d = own[o];
    if (d === 'ltr' || d === 'rtl') (out[o] = d), (after = d);
    else if (d === 'num') out[o] = 'ltr';
    else out[o] = prev[o] && prev[o] === after ? prev[o]! : base;
  }
  return out;
}
