// Each note's history: versions of it kept as it's edited (in the browser's IndexedDB, as notes
// kept here are; on the desktop too, for notes that are files), to look back at and restore. In
// place of backups made by hand: nothing to remember to do.
//
// A version a few minutes at most while a note's edited; then fewer as they age (every one from
// the last day, one an hour for the week before, one a day before that), 200 a note at most.

/** A version of a note: whose (`note`: its key, see NoteHistory), when, and the note as saved then. */
export type Version = { id?: number; note: string; at: number; title: string; words: number; doc: string };

const STORE = 'versions';
let opened: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  return (opened ??= new Promise((ok, fail) => {
    const r = indexedDB.open('notex-history', 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true }).createIndex('note', 'note');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => {
      opened = null;
      fail(r.error);
    };
  }));
}

const done = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, fail) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });

async function store(mode: IDBTransactionMode) {
  return (await db()).transaction(STORE, mode).objectStore(STORE);
}

const HOUR = 3_600_000, DAY = 24 * HOUR;

/**
 * Which versions to keep, given when each was made (newest first or not): every one from the
 * last day, the newest an hour for the week before, the newest a day before that; 200 at most.
 */
export function kept(times: number[], now = Date.now(), most = 200): Set<number> {
  const order = times.map((t, i) => ({ t, i })).sort((a, b) => b.t - a.t);
  const keep = new Set<number>(), seen = new Set<string>();
  for (const { t, i } of order) {
    const age = now - t;
    const bucket = age <= DAY ? `v${i}` : age <= 8 * DAY ? `h${Math.floor(t / HOUR)}` : `d${Math.floor(t / DAY)}`;
    if (seen.has(bucket)) continue;
    seen.add(bucket);
    keep.add(i);
    if (keep.size >= most) break;
  }
  return keep;
}

/** A note's versions, newest first (without the notes themselves: see version). */
export async function versions(note: string): Promise<Omit<Version, 'doc'>[]> {
  const all = (await done((await store('readonly')).index('note').getAll(note))) as Version[];
  return all.map(({ doc: _, ...v }) => v).sort((a, b) => b.at - a.at);
}

/** A version, the note in it too. */
export async function version(id: number): Promise<Version | null> {
  return ((await done((await store('readonly')).get(id))) as Version | undefined) ?? null;
}

/** Keep a version of a note, and let go of the ones it no longer needs (see kept). */
export async function addVersion(v: Omit<Version, 'id'>) {
  const s = await store('readwrite');
  await done(s.add(v));
  const all = (await done(s.index('note').getAll(v.note))) as Version[];
  const keep = kept(all.map((q) => q.at), v.at);
  await Promise.all(all.filter((_, i) => !keep.has(i)).map((q) => done(s.delete(q.id!))));
}

/** The newest version of a note (when it was made, and the note), if there is one. */
export async function latest(note: string): Promise<Version | null> {
  const all = (await done((await store('readonly')).index('note').getAll(note))) as Version[];
  return all.reduce<Version | null>((a, q) => (!a || q.at > a.at ? q : a), null);
}

/** A note's versions kept under another key (the note saved to a file, or renamed on disk). */
export async function moveVersions(from: string, to: string) {
  if (from === to) return;
  const s = await store('readwrite');
  const all = (await done(s.index('note').getAll(from))) as Version[];
  await Promise.all(all.map((q) => done(s.put({ ...q, note: to }))));
}
