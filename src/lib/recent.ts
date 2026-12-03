// The notes opened lately, the latest first, for the files menu's "recent": a note kept in the
// browser by its id, a file on the desktop by its path. Kept in the browser's storage.

export type Recent = { id?: string; path?: string; name: string };

const KEY = 'notex.recent';
/** How many are kept. */
export const KEEP_RECENT = 10;

/** The same note (by id, or by path). */
const same = (a: Recent, b: Recent) => (a.id ? a.id === b.id : !!a.path && a.path === b.path);

/** `r` put first among `list`, once, the list cut down to KEEP_RECENT. */
export function withRecent(list: Recent[], r: Recent): Recent[] {
  return [r, ...list.filter((x) => !same(x, r))].slice(0, KEEP_RECENT);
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
export function rememberRecent(r: Recent) {
  if (!r.id && !r.path) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(withRecent(readRecent(), r)));
  } catch {}
}
