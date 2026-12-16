// Where the caret was in each note, and how far down it was scrolled, so a note opened again
// (switching between notes, a recent one) comes back where you left it, not at the top.
// Kept in the browser by the note's id (or, a file opened on the desktop, its path).

/** A place in a note: the caret's line (by its number: a saved note doesn't keep its lines' ids), its offset in that line, the scroll. */
export type Place = { b: number; o: number; top: number };

const KEY = 'notex.places';
/** How many notes' places are kept, the most recently left first. */
export const KEEP_PLACES = 200;

function readPlaces(): [string, Place][] {
  try {
    const got = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(got) ? got.filter((e) => Array.isArray(e) && typeof e[0] === 'string' && e[1] && typeof e[1].b === 'number') : [];
  } catch {
    return [];
  }
}

/** The list with a note's place put first (any older one of it gone), at most `keep` long. */
export function withPlace(list: [string, Place][], note: string, place: Place, keep = KEEP_PLACES): [string, Place][] {
  return [[note, place] as [string, Place], ...list.filter(([n]) => n !== note)].slice(0, keep);
}

/** A note's place, kept as it's left. */
export function rememberPlace(note: string | undefined, place: Place) {
  if (!note) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(withPlace(readPlaces(), note, place)));
  } catch {}
}

/** Where a note was left, if it was. */
export function placeOf(note: string | undefined): Place | undefined {
  return note ? readPlaces().find(([n]) => n === note)?.[1] : undefined;
}
