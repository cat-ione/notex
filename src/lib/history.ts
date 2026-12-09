// Each note's history: versions of it kept as it's edited (in the browser's IndexedDB, as notes
// kept here are; on the desktop too, for notes that are files), to look back at and restore. In
// place of backups made by hand: nothing to remember to do.
//
// A version a few minutes at most while a note's edited; then fewer as they age (every one from
// the last day, one an hour for the week before, one a day before that), 200 a note at most (a
// long day's are thinned out before older ones go).
//
// A note's pictures (slides, screenshots) are kept once, in a database of their own, however many
// versions have them: a version has `nxpic:` and the picture's hash in its place.

/**
 * A version of a note: whose (`note`: its key, see NoteHistory), when, and the note as saved then.
 * `pics`: the pictures kept apart (none: a version from before they were, whole as it is).
 */
export type Version = { id?: number; note: string; at: number; title: string; words: number; doc: string; pics?: string[] };

import { done, opener, written } from './idb';

const STORE = 'versions';
const db = opener('notex-history', 1, (db) => db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true }).createIndex('note', 'note'));

async function store(mode: IDBTransactionMode) {
  return (await db()).transaction(STORE, mode).objectStore(STORE);
}

const PICS = 'pictures';
/** Each note's pictures, by note and hash; `at`: when a version last had it. */
type Picture = { note: string; hash: string; src: string; at: number };
const picsDb = opener('notex-pictures', 1, (db) => db.createObjectStore(PICS, { keyPath: ['note', 'hash'] }));

async function pictures(mode: IDBTransactionMode) {
  return (await picsDb()).transaction(PICS, mode).objectStore(PICS);
}

/** Every picture of a note's (a hash is after '' and before '~'). */
const picsOf = (note: string) => IDBKeyRange.bound([note, ''], [note, '~']);

/** A note as saved with its pictures taken out (the small ones stay), and those, by their hash. */
export async function takePictures(doc: string): Promise<{ doc: string; pics: Map<string, string> }> {
  const pics = new Map<string, string>();
  // (a page not served safely can't hash: the note stays whole)
  if (!globalThis.crypto?.subtle) return { doc, pics };
  const names = new Map<string, string>();
  for (const [src] of doc.matchAll(/data:[\w/+.-]+;base64,[A-Za-z0-9+/=]{2000,}/g)) {
    if (names.has(src)) continue;
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(src)))].map((b) => b.toString(16).padStart(2, '0')).join('');
    names.set(src, hash);
    pics.set(hash, src);
  }
  if (!pics.size) return { doc, pics };
  return { doc: doc.replace(/data:[\w/+.-]+;base64,[A-Za-z0-9+/=]{2000,}/g, (src) => `nxpic:${names.get(src)}`), pics };
}

/** The pictures put back (`src`: each by its hash; one that's gone stays a name). */
export const putPictures = (doc: string, src: Map<string, string>) => (src.size ? doc.replace(/nxpic:([0-9a-f]{64})/g, (name, hash) => src.get(hash) ?? name) : doc);

/** A note's pictures kept, before the version that has them is. */
async function keepPictures(note: string, pics: Map<string, string>) {
  if (!pics.size) return;
  const s = await pictures('readwrite'), at = Date.now();
  for (const [hash, src] of pics) s.put({ note, hash, src, at } satisfies Picture);
  await written(s);
}

/** A version whole again. */
async function whole(v: Version): Promise<Version> {
  if (!v.pics?.length) return v;
  const s = await pictures('readonly');
  const got = (await Promise.all(v.pics.map((hash) => done(s.get([v.note, hash]))))) as (Picture | undefined)[];
  return { ...v, doc: putPictures(v.doc, new Map(got.filter((p) => !!p).map((p) => [p.hash, p.src]))) };
}

/** Pictures no version of the note has any more let go of (one only just kept may be for a version on its way). */
async function tidyPictures(note: string, left: Version[]) {
  const used = new Set(left.flatMap((v) => v.pics ?? [])), s = await pictures('readwrite');
  const keys = (await done(s.getAllKeys(picsOf(note)))) as [string, string][];
  for (const key of keys.filter(([, hash]) => !used.has(hash))) {
    const p = (await done(s.get(key))) as Picture | undefined;
    if (p && Date.now() - p.at > 60_000) s.delete(key);
  }
}

/** The notes whose older versions have been gone through since notex started. */
const slimmed = new Set<string>();
/** A note's versions from before pictures were kept apart, each made so (one at a time: they can be large). */
async function slim(note: string) {
  if (slimmed.has(note)) return;
  slimmed.add(note);
  for (const id of await done((await store('readonly')).index('note').getAllKeys(note))) {
    const v = (await done((await store('readonly')).get(id))) as Version | undefined;
    if (!v || v.pics) continue;
    const { doc, pics } = await takePictures(v.doc);
    if (!pics.size || putPictures(doc, pics) !== v.doc) continue;
    await keepPictures(note, pics);
    const s = await store('readwrite'), now = (await done(s.get(id))) as Version | undefined;
    // (moved or let go of meanwhile: left alone)
    if (now?.note === note) s.put({ ...now, doc, pics: [...pics.keys()] });
  }
}

const HOUR = 3_600_000, DAY = 24 * HOUR;

/**
 * Which versions to keep, given when each was made (newest first or not): every one from the
 * last day, the newest an hour for the week before, the newest a day before that; 200 at most.
 * Over that, the newest of each hour and day come first, with room for up to a quarter more
 * from the last day: a busy day doesn't push out older versions, and a note edited on many days
 * keeps a version of each (up to 150 days, and the rest of the room if the last day had few).
 */
export function kept(times: number[], now = Date.now(), most = 200): Set<number> {
  const order = times.map((t, i) => ({ t, i })).sort((a, b) => b.t - a.t);
  const firsts: number[] = [], today: number[] = [], seen = new Set<string>();
  for (const { t, i } of order) {
    const bucket = now - t <= 8 * DAY ? `h${Math.floor(t / HOUR)}` : `d${Math.floor(t / DAY)}`;
    if (!seen.has(bucket)) seen.add(bucket), firsts.push(i);
    else if (now - t <= DAY) today.push(i);
  }
  const keep = new Set(firsts.slice(0, most - Math.min(today.length, most / 4)));
  for (const i of today) if (keep.size < most) keep.add(i);
  return keep;
}

/** A note's versions, newest first (without the notes themselves: see version). */
export async function versions(note: string): Promise<Omit<Version, 'doc'>[]> {
  await slim(note).catch(() => {});
  const all = (await done((await store('readonly')).index('note').getAll(note))) as Version[];
  return all.map(({ doc: _, ...v }) => v).sort((a, b) => b.at - a.at);
}

/** A version, the note in it too. */
export async function version(id: number): Promise<Version | null> {
  const v = (await done((await store('readonly')).get(id))) as Version | undefined;
  return v ? whole(v) : null;
}

/** Keep a version of a note, and let go of the ones it no longer needs (see kept). */
export async function addVersion(v: Omit<Version, 'id'>) {
  await slim(v.note).catch(() => {});
  const { doc, pics } = await takePictures(v.doc);
  await keepPictures(v.note, pics);
  const s = await store('readwrite');
  await done(s.add({ ...v, doc, pics: [...pics.keys()] }));
  const all = (await done(s.index('note').getAll(v.note))) as Version[];
  const keep = kept(all.map((q) => q.at), v.at), old = all.filter((_, i) => !keep.has(i));
  await Promise.all(old.map((q) => done(s.delete(q.id!))));
  await written(s);
  if (old.some((q) => q.pics?.length)) await tidyPictures(v.note, all.filter((_, i) => keep.has(i))).catch(() => {});
}

/** The newest version of a note (when it was made, and the note), if there is one. */
export async function latest(note: string): Promise<Version | null> {
  // (the last one added)
  const at = await done((await store('readonly')).index('note').openCursor(IDBKeyRange.only(note), 'prev'));
  return at ? whole(at.value as Version) : null;
}

/** A note's versions kept under another key (the note saved to a file, or renamed on disk). */
export async function moveVersions(from: string, to: string) {
  if (from === to) return;
  // (the pictures first, so a version is never where its pictures aren't)
  const copied = new Set<string>();
  const copy = async () => {
    const theirs = ((await done((await pictures('readonly')).getAll(picsOf(from)))) as Picture[]).filter((q) => !copied.has(q.hash));
    if (!theirs.length) return;
    const p = await pictures('readwrite');
    for (const q of theirs) p.put({ ...q, note: to, at: Date.now() }), copied.add(q.hash);
    await written(p);
  };
  await copy();
  const s = await store('readwrite');
  const all = (await done(s.index('note').getAll(from))) as Version[];
  for (const q of all) s.put({ ...q, note: to });
  if (all.length) await written(s);
  // (what's there of older versions is still to be gone through)
  slimmed.delete(to);
  // (any kept meanwhile, for a version kept or gone through as they moved, go too; none is let go
  // of that a version still there uses, one kept as they were moved)
  await copy();
  if (!copied.size) return;
  const used = new Set(((await done((await store('readonly')).index('note').getAll(from))) as Version[]).flatMap((v) => v.pics ?? []));
  const p = await pictures('readwrite');
  for (const hash of copied) if (!used.has(hash)) p.delete([from, hash]);
  await written(p);
}

/** A note gone for good: its versions too. */
export async function dropVersions(note: string) {
  const s = await store('readwrite');
  for (const id of await done(s.index('note').getAllKeys(note))) s.delete(id);
  (await pictures('readwrite')).delete(picsOf(note));
}
