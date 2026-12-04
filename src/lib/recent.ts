// The notes opened lately, the latest first, for the files menu's "recent": a note kept in the
// browser by its id, a file on the desktop by its path. Kept in the browser's storage.

export type Recent = { id?: string; path?: string; name: string };

const KEY = 'notex.recent';
/** How many are kept (unless the setting "recent notes" says another number). */
export const KEEP_RECENT = 10;

/** The same note (by id, or by path). */
const same = (a: Recent, b: Recent) => (a.id ? a.id === b.id : !!a.path && a.path === b.path);

/** `r` put first among `list`, once, the list cut down to `keep`. */
export function withRecent(list: Recent[], r: Recent, keep = KEEP_RECENT): Recent[] {
  return [r, ...list.filter((x) => !same(x, r))].slice(0, keep);
}

export function readRecent(): Recent[] {
  try {
    const l = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(l) ? l.filter((r) => r && typeof r.name === 'string' && (r.id || r.path)) : [];
  } catch {
    return [];
  }
}

/** A note just opened, remembered first. */
export function rememberRecent(r: Recent, keep = KEEP_RECENT) {
  if (!r.id && !r.path) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(withRecent(readRecent(), r, keep)));
  } catch {}
}
