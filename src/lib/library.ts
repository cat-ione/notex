// Notes kept in the browser: every note, saved as you type, in IndexedDB, in folders of their
// own. With a notes folder picked (see vault.svelte.ts), each is also a file in it, which this
// keeps track of (`disk`).

import type { Block, Doc } from './model';
import { plainMath } from './math/plain';
import { deserialize, serialize, type FileParts } from './format';
import { done, opener, written } from './idb';
import { CHANNEL } from './channel';
import { escapeRegex } from './escape';
import { dropVersions } from './history';

export type NoteMeta = {
  id: string;
  /** What it's called: given by the user, or a file's name. 'untitled' shows its title. */
  name: string;
  /** Its first line, to tell untitled notes apart. */
  title: string;
  /** Its title is only New and its preset (New Exam): nothing in it names it yet. */
  placeholder?: true;
  /** Last saved (ms since 1970). */
  updated: number;
  /** The folder it's in: a path of folder names ("math/analysis"), '' for none. */
  folder: string;
  /** Its file in the notes folder, from there ("math/limits.ntx"), once it's written there. */
  disk?: string;
};
/**
 * A note as it's kept. `diskTime`: when its file last changed, as it was written or read (a
 * later time: changed outside notex); `diskDirty`: not written to its file yet (the folder
 * couldn't be reached).
 */
export type NoteRow = NoteMeta & { doc: string; deleted?: number; diskTime?: number; diskDirty?: true };
type Row = NoteRow;
/** A note as it's kept, without its text: what the lists and the notes folder mostly look at. */
export type NoteInfo = Omit<NoteRow, 'doc'>;
/** How long a deleted note is kept, to be restored (ms): 30 days. */
export const KEEP_DELETED = 30 * 24 * 3600 * 1000;

const STORE = 'notes';
/** The folders made (a folder with notes in it is there anyway): each by its path. */
const FOLDERS = 'folders';
/** What else is kept: the notes folder picked, by its key. */
const META = 'meta';
// (version 2: folders; 3: the notes folder)
const db = opener('notex', 3, (db) => {
  const names = db.objectStoreNames;
  if (!names.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
  if (!names.contains(FOLDERS)) db.createObjectStore(FOLDERS, { keyPath: 'path' });
  if (!names.contains(META)) db.createObjectStore(META);
});

async function store(mode: IDBTransactionMode, name = STORE) {
  const tx = (await db()).transaction(name, mode);
  const s = tx.objectStore(name);
  if (mode === 'readwrite' && name === STORE) {
    // (each note written or taken away noted, for the infos kept here as soon as it's written,
    // and once it's kept for good for other windows)
    const wrote = new Map<string, NoteInfo | null>();
    const put = s.put.bind(s), del = s.delete.bind(s);
    const note = <T>(id: string, info: NoteInfo | null, q: IDBRequest<T>) => {
      q.addEventListener('success', () => (wrote.set(id, info), noted(new Map([[id, info]]))));
      return q;
    };
    Object.assign(s, {
      put: (r: Row) => note(r.id, infoOf(r), put(r)),
      delete: (id: string) => note(id, null, del(id)),
    });
    tx.addEventListener('complete', () => wrote.size && channel?.postMessage({ wrote: [...wrote] }));
    // (what it wrote isn't known for sure: read afresh when next asked)
    tx.addEventListener('abort', () => forgetInfos());
  }
  // (anything written: said, for the lists of notes shown to keep up)
  if (mode === 'readwrite') tx.addEventListener('complete', () => listeners.forEach((f) => f()));
  return s;
}

// ── every note's info, kept here: reading every note with its text (slides and all, hundreds of
// MB) after each save, for the lists, made a pause. Kept up to date by the writes (see store), and
// by those of other windows, which send what they wrote. ──

let infos: Map<string, NoteInfo> | null = null;
/** Being read, and what was written meanwhile (put in after: the latest write is what's kept). */
let filling: Promise<Map<string, NoteInfo>> | null = null;
let meanwhile: Map<string, NoteInfo | null> | null = null;
const infoOf = (r: Row): NoteInfo => {
  const { doc: _, ...info } = r;
  return info;
};
function noted(wrote: Map<string, NoteInfo | null>) {
  for (const [id, info] of wrote) {
    if (infos) info ? infos.set(id, info) : infos.delete(id);
    meanwhile?.set(id, info);
  }
}
function forgetInfos() {
  infos = null;
  filling = null;
  meanwhile = null;
}

/** Every note's info, deleted ones too. */
async function allInfos(): Promise<NoteInfo[]> {
  if (!infos) {
    filling ??= (async () => {
      meanwhile = new Map();
      const read = new Map(((await done((await store('readonly')).getAll())) as Row[]).map((r) => [r.id, infoOf(r)]));
      for (const [id, info] of meanwhile ?? []) info ? read.set(id, info) : read.delete(id);
      return read;
    })();
    const was = filling;
    // (a read that failed isn't kept: the next one tries again)
    const read = await was.catch((e) => {
      if (filling === was) forgetInfos();
      throw e;
    });
    // (unless it was forgotten meanwhile, and read again)
    if (filling === was) (infos = read), (filling = null), (meanwhile = null);
    else return allInfos();
  }
  return [...infos!.values()];
}

/** What another window wrote (a note's info, or null: taken away), taken in. */
function heard(wrote: Map<string, NoteInfo | null>) {
  // (being read: perhaps from before it was written, so read again)
  if (!infos && filling) forgetInfos();
  // (a save heard after a later one of the same note here: not taken)
  for (const [id, info] of wrote) {
    const have = infos?.get(id);
    if (info && have && info.updated < have.updated) wrote.delete(id);
  }
  noted(wrote);
}

/** A note an older version in another window saved (it says only which): read again. */
async function reread(id: string) {
  if (!infos) return void (filling && forgetInfos());
  const r = (await done((await store('readonly')).get(id))) as Row | undefined;
  noted(new Map([[id, r ? infoOf(r) : null]]));
}

const listeners = new Set<() => void>();
/** `f` called whenever the notes or folders kept change (a note saved, moved, deleted…). Returns how to stop. */
export function onNotesChange(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

const shortMath = (s: string) => ([...s].length > 24 ? [...s].slice(0, 23).join('') + '…' : s || '…');

/** A preset's name as a note's: “lecture notes” → “New Lecture Notes”. */
export const newName = (kind: string) => `New ${kind.replace(/(^|\s)(\p{Ll})/gu, (_, sp: string, c: string) => sp + c.toUpperCase())}`;

/** A block's text as a name: formulas as they'd be typed, without its markdown (null: no words). */
function lineName(text: string): string | null {
  const s = text
    .replace(/^#{1,3}\s+/, '')
    .replace(/^```.*/, '')
    .replace(/[*`]/g, '')
    .trim();
  return s.replace(/…/g, '').trim() ? (s.length > 60 ? s.slice(0, 59) + '…' : s) : null;
}

/**
 * What a note is called by its text: its first line with words in it. A note made from a preset
 * is called by its first heading (the preset's own lines, like a date, don't name it), New and
 * the preset while that's empty (New Lecture Notes); with no heading at all, by its first line.
 */
export function titleOf(doc: Doc): string {
  return ownTitle(doc) || (doc.kind ? newName(doc.kind) : '');
}

/** What a note's own text calls it (see titleOf), without New and its preset: '' while nothing does. */
export function ownTitle(doc: Doc): string {
  // (a formula as plain text, as short as it would be typed: x²+1; a long one cut short)
  const line = (b: Block) => b.items.map((i) => (i.t === 'c' ? i.ch : shortMath(plainMath(i.root)))).join('');
  // (read no further than the line that names it: an open note's title is followed as it's typed)
  if (doc.kind)
    for (const b of doc.blocks) {
      const first = b.items[0];
      const t = first?.t === 'c' && first.ch === '#' ? line(b) : '';
      if (/^#{1,3}\s/.test(t)) return lineName(t) ?? '';
    }
  for (const b of doc.blocks) {
    const n = lineName(line(b));
    if (n) return n;
  }
  return '';
}

/** How a note is listed: its name, or for an untitled one its first line. */
export const shownName = (n: Pick<NoteMeta, 'name' | 'title'>) => (n.name === 'untitled' && n.title ? n.title : n.name);

/** Every note kept, deleted ones too, with their text. */
const allRows = async () => (await done((await store('readonly')).getAll())) as Row[];
/** The notes kept that aren't deleted, with their text (to search it, say). */
const liveRows = async () => (await allRows()).filter((r) => !r.deleted);
/** The notes kept that aren't deleted, without their text. */
const liveInfos = async () => (await allInfos()).filter((r) => !r.deleted);
function metaOf(r: NoteInfo): NoteMeta {
  // (a file of its own on disk, `handle` and `file`, kept by older versions in the browser: not used now)
  const { doc: _, handle: __, file: ___, deleted: ____, tags: _____, ...meta } = r as Row & { tags?: unknown; handle?: unknown; file?: unknown };
  return { ...meta, folder: meta.folder ?? '' };
}

/** Every note, most recently saved first. */
export async function listNotes(): Promise<NoteMeta[]> {
  const rows = await liveInfos();
  return rows.map(metaOf).sort((a, b) => b.updated - a.updated);
}

/** Every note as it's kept but for its text, deleted ones too: read once, then kept up to date. */
export const noteInfos = allInfos;

export async function loadNote(id: string): Promise<(NoteMeta & { doc: Doc }) | null> {
  const r = (await done((await store('readonly')).get(id))) as Row | undefined;
  if (!r) return null;
  const { doc, handle: _, file: __, ...meta } = r as Row & { handle?: unknown; file?: unknown };
  return { ...meta, folder: meta.folder ?? '', doc: deserialize(doc) };
}

// ── the same notes in another window (or tab): each told what the other saves ──

const channel = typeof window !== 'undefined' && 'BroadcastChannel' in window ? new BroadcastChannel(`notex-notes-${CHANNEL}`) : null;
// (what another window wrote taken in here, then the lists shown told. A note saved is also said
// by its id alone, after what it wrote: older versions said only that, and it's read again then)
let lastHeard = new Set<string>();
channel?.addEventListener('message', (e: MessageEvent) => {
  const tell = () => listeners.forEach((f) => f());
  if (Array.isArray(e.data?.wrote)) {
    const wrote = new Map(e.data.wrote as [string, NoteInfo | null][]);
    heard(wrote);
    lastHeard = new Set(wrote.keys());
    tell();
  } else if (typeof e.data === 'string') {
    if (lastHeard.has(e.data)) return void (lastHeard = new Set());
    void reread(e.data).catch(forgetInfos).then(tell);
  }
});
/** `f` called when another window saved a note. */
export function onSavedElsewhere(f: (id: string) => void): () => void {
  const hear = (e: MessageEvent) => {
    if (typeof e.data === 'string') f(e.data);
  };
  channel?.addEventListener('message', hear);
  return () => channel?.removeEventListener('message', hear);
}

/**
 * Save a note. It stays in its folder; `folder` is
 * where a new one goes. (`parts`: see FileParts; for a snapshot of the editor's)
 *
 * `seen`: when the note was last saved, as far as whoever saves it knows. Saved since (in another
 * window that wasn't heard from), the version there is kept as a note of its own (`aside`: among
 * the recently deleted), and returned.
 */
export async function saveNote(n: { id: string; name: string; doc: Doc; folder?: string }, parts?: FileParts, seen?: number, aside = false): Promise<{ updated: number; other: NoteRow | null }> {
  const s = await store('readwrite');
  const was = (await done(s.get(n.id))) as Row | undefined;
  const row: Row = { id: n.id, name: n.name, title: titleOf(n.doc), updated: Date.now(), doc: serialize(n.doc, parts), folder: was ? (was.folder ?? '') : (n.folder ?? '') };
  if (row.title && !ownTitle(n.doc)) row.placeholder = true;
  // (its file in the notes folder kept track of, to be written next: at the next start, if notex is closed before it is)
  if (was?.disk) (row.disk = was.disk), (row.diskTime = was.diskTime), (row.diskDirty = true);
  let other: Row | null = null;
  if (was && !was.deleted && seen !== undefined && was.updated !== seen && was.doc !== row.doc) {
    const { disk: _, diskTime: __, diskDirty: ___, ...rest } = was;
    other = { ...rest, id: crypto.randomUUID(), name: `${shownName(was)} (changed elsewhere)`, ...(aside ? { deleted: Date.now() } : {}) };
    await done(s.put(other));
  }
  // (never the time it had: another window tells by it that it was saved)
  if (row.updated === was?.updated) row.updated++;
  await done(s.put(row));
  await written(s);
  channel?.postMessage(n.id);
  return { updated: row.updated, other };
}

// ── for the notes folder (vault.svelte.ts): the notes as kept, and the folders made ──

/** Every note as it's kept, deleted ones too. */
export const allNoteRows = allRows;

export async function getRow(id: string): Promise<NoteRow | null> {
  return ((await done((await store('readonly')).get(id))) as Row | undefined) ?? null;
}

/** A note's row changed (`patch` merged in, or worked out from the row as it is now): the row then. None kept by that id: nothing. */
export async function patchRow(id: string, patch: Partial<NoteRow> | ((now: NoteRow) => NoteRow), drop: (keyof NoteRow)[] = []): Promise<NoteRow | undefined> {
  const s = await store('readwrite');
  const r = (await done(s.get(id))) as Row | undefined;
  if (!r) return;
  const next = typeof patch === 'function' ? patch(r) : { ...r, ...patch };
  for (const k of drop) delete next[k];
  if (next !== r) await done(s.put(next));
  await written(s);
  return next;
}

/** A note read from a file in the notes folder, kept as a new one. */
export async function addRow(row: NoteRow) {
  const s = await store('readwrite');
  await done(s.put(row));
  await written(s);
}

/** The folders made (not only those with notes in them). */
export async function madeFolders(): Promise<string[]> {
  return (await done((await store('readonly', FOLDERS)).getAllKeys())) as string[];
}

/** The folders made, as they are in the notes folder (which is looked at every little while: nothing written if they're the same). */
export async function setMadeFolders(paths: string[]) {
  if ([...paths].sort().join('\n') === (await madeFolders()).sort().join('\n')) return;
  const s = await store('readwrite', FOLDERS);
  await done(s.clear());
  for (const path of paths) await done(s.put({ path }));
  await written(s);
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await done((await store('readonly', META)).get(key))) as T | undefined;
}

export async function setMeta(key: string, value: unknown) {
  const s = await store('readwrite', META);
  if (value === undefined) await done(s.delete(key));
  else await done(s.put(value, key));
  await written(s);
}

export async function renameNote(id: string, name: string) {
  const s = await store('readwrite');
  const r = (await done(s.get(id))) as Row | undefined;
  if (r) await done(s.put({ ...r, name }));
  await written(s);
}

/** Whether there's nothing in a note: no words (a heading's # alone isn't one), formulas, pictures or drawings. */
export const isBlank = (doc: Doc) =>
  !doc.ink?.length && doc.blocks.every((b) => !b.src && !b.shapes?.length && b.items.every((i) => i.t === 'c' && !i.src && /[\s#]/.test(i.ch)));

/** Delete a note: kept a while among the recently deleted (see deletedNotes), to be restored. */
export async function deleteNote(id: string, now = Date.now()) {
  const s = await store('readwrite');
  const r = (await done(s.get(id))) as Row | undefined;
  if (r) await done(s.put({ ...r, deleted: now }));
  await written(s);
}

/** The notes deleted lately, the latest first, with when; those deleted longer ago than `keep` (ms) are gone for good. */
export async function deletedNotes(now = Date.now(), keep = KEEP_DELETED): Promise<(NoteMeta & { deleted: number })[]> {
  const out: (NoteMeta & { deleted: number })[] = [];
  for (const r of await allInfos()) {
    if (!r.deleted) continue;
    if (now - r.deleted > keep) {
      await forgetNote(r.id);
      await dropVersions(`note:${r.id}`).catch(() => {});
    } else out.push({ ...metaOf(r), deleted: r.deleted });
  }
  return out.sort((a, b) => b.deleted - a.deleted);
}

/** A deleted note back among the others. */
export async function restoreNote(id: string) {
  const s = await store('readwrite');
  const r = (await done(s.get(id))) as Row | undefined;
  if (r) {
    delete r.deleted;
    await done(s.put(r));
  }
  await written(s);
}

/** A note gone for good. */
export async function forgetNote(id: string) {
  const s = await store('readwrite');
  await done(s.delete(id));
  await written(s);
}

/**
 * The notes with `q` in their text (not only their name), each with the line it's in, cut
 * down round it: what the notes list shows under a note found by what it says.
 */
export async function searchNotes(q: string): Promise<Map<string, string>> {
  const want = q.trim().toLowerCase();
  const out = new Map<string, string>();
  if (want.length < 2) return out;
  const rows = await liveRows();
  for (const r of rows) {
    // (a quick look at the stored text first: most notes don't have it)
    if (!r.doc.toLowerCase().includes(want)) continue;
    try {
      const file = JSON.parse(r.doc) as { blocks?: { content?: unknown[] }[] };
      for (const b of file.blocks ?? []) {
        const line = (b.content ?? []).map((c) => (typeof c === 'string' ? c : c && typeof c === 'object' && 's' in c ? String((c as { s: string }).s) : ' … ')).join('');
        const at = line.toLowerCase().indexOf(want);
        if (at < 0) continue;
        const from = Math.max(0, at - 24), to = Math.min(line.length, at + want.length + 40);
        out.set(r.id, (from ? '…' : '') + line.slice(from, to).trim() + (to < line.length ? '…' : ''));
        break;
      }
    } catch {}
  }
  return out;
}

/** The notes that link to a note by any of these names ([[name]], [[name|…]], [[name#…]]). */
export async function linksTo(names: string[]): Promise<string[]> {
  const want = names.filter((n) => n.trim()).map((n) => escapeRegex(n.trim().toLowerCase()));
  if (!want.length) return [];
  const re = new RegExp(String.raw`\[\[\s*(?:${want.join('|')})\s*(?:[|#][^\]]*)?\]\]`);
  const rows = await liveRows();
  return rows.filter((r) => r.doc.includes('[[') && re.test(r.doc.toLowerCase())).map((r) => r.id);
}

// ── folders: a note's `folder` is a path of names, "math/analysis"; '' is the top ──

/** The folder a folder is in ('' for the top). */
export const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
/** A folder's own name, the last of its path. */
export const folderName = (path: string) => path.slice(path.lastIndexOf('/') + 1);
/** Whether `path` is `folder` or in it, however deep. */
export const within = (path: string, folder: string) => !folder || path === folder || path.startsWith(folder + '/');
/**
 * A name as a file's or a folder's on any system ('' if nothing's left of it): none of the
 * characters it can't have, no dot or space at its ends (Windows drops those after it, and one
 * starting with a dot is hidden), not one of Windows' own (con, nul…), and not too long.
 */
export function diskName(s: string): string {
  const ends = (t: string) => t.replace(/^[\s.]+|[\s.]+$/g, '');
  const n = ends([...ends(s.replace(/[\x00-\x1f]+/g, ' ').replace(/[\\/:*?"<>|]+/g, '-'))].slice(0, 80).join(''));
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n) ? `_${n}` : n;
}

/** A folder's path, with `name` in `parent` (as a disk can have it). */
export const folderPath = (parent: string, name: string) => {
  const n = diskName(name);
  return n ? (parent ? `${parent}/${n}` : n) : '';
};

/** A path typed or read from a zip, each of its folders' names cleaned up ("a / b/" is "a/b"). */
export const cleanPath = (path: string) =>
  path
    .split('/')
    .map((n) => folderPath('', n))
    .filter(Boolean)
    .join('/');

/** Every folder, made or with notes in it (and those they're in), sorted. */
export async function listFolders(): Promise<string[]> {
  const out = new Set<string>();
  const made = (await done((await store('readonly', FOLDERS)).getAllKeys())) as string[];
  for (const r of await liveInfos()) if (r.folder) made.push(r.folder);
  for (let f of made) for (; f; f = parentOf(f)) out.add(f);
  return [...out].sort((a, b) => a.localeCompare(b));
}

/** A new folder (none made if it's there already). */
export async function makeFolder(path: string) {
  if (!path) return;
  const s = await store('readwrite', FOLDERS);
  await done(s.put({ path }));
  await written(s);
}

/** A note put in another folder. */
export async function moveNote(id: string, folder: string) {
  const s = await store('readwrite');
  const r = (await done(s.get(id))) as Row | undefined;
  if (r) await done(s.put({ ...r, folder }));
  await written(s);
}

/**
 * A folder renamed or put in another (`to` its new path): the notes and folders in it go with
 * it, the notes deleted from it too (restored, they go back there).
 */
export async function moveFolder(from: string, to: string) {
  if (!from || !to || from === to || within(to, from)) return;
  const moved = (p: string) => to + p.slice(from.length);
  const s = await store('readwrite');
  for (const r of (await done(s.getAll())) as Row[]) if (r.folder && within(r.folder, from)) await done(s.put({ ...r, folder: moved(r.folder) }));
  await written(s);
  const fs = await store('readwrite', FOLDERS);
  for (const f of (await done(fs.getAllKeys())) as string[])
    if (within(f, from)) {
      await done(fs.delete(f));
      await done(fs.put({ path: moved(f) }));
    }
  await written(fs);
  await makeFolder(to);
}

/** A folder deleted, and every note in it (among the recently deleted, to be restored). The notes deleted. */
export async function deleteFolder(path: string, now = Date.now()): Promise<string[]> {
  if (!path) return [];
  const gone: string[] = [];
  const s = await store('readwrite');
  for (const r of (await done(s.getAll())) as Row[])
    if (!r.deleted && r.folder && within(r.folder, path)) {
      await done(s.put({ ...r, deleted: now }));
      gone.push(r.id);
    }
  await written(s);
  const fs = await store('readwrite', FOLDERS);
  for (const f of (await done(fs.getAllKeys())) as string[]) if (within(f, path)) await done(fs.delete(f));
  await written(fs);
  return gone;
}

// ── keeping notes safe: the browser may clear them, so they can be kept for good and backed up ──

/**
 * Ask the browser to keep the notes for good (not cleared when the disk runs low). It decides
 * by itself, without asking (granted for an installed app, or a site used often). Whether
 * they are now kept for good.
 */
export async function keepForGood(): Promise<boolean> {
  const s = typeof navigator !== 'undefined' ? navigator.storage : undefined;
  if (!s?.persist) return false;
  try {
    return (await s.persisted()) || (await s.persist());
  } catch {
    return false;
  }
}

/** Whether the browser keeps the notes for good (null: it can't say). */
export async function keptForGood(): Promise<boolean | null> {
  try {
    return (await navigator.storage?.persisted?.()) ?? null;
  } catch {
    return null;
  }
}

/** A note's name as a file's (see diskName). */
export const fileName = (s: string) => diskName(s) || 'untitled';

/**
 * Notes as the files of an export: each in its folder, named as the list shows it, no two in a
 * folder the same, the latest first (restoreFiles reads them back in that order).
 */
export function exportNames(rows: Pick<NoteRow, 'name' | 'title' | 'folder' | 'updated' | 'doc'>[]): { name: string; text: string }[] {
  const taken = new Set<string>();
  return [...rows]
    .sort((a, b) => b.updated - a.updated)
    .map((r) => {
      const folder = cleanPath(r.folder ?? ''), dir = folder ? `${folder}/` : '';
      const base = fileName(shownName(r));
      let name = `${dir}${base}.ntx`;
      for (let k = 2; taken.has(name.toLowerCase()); k++) name = `${dir}${base} (${k}).ntx`;
      taken.add(name.toLowerCase());
      return { name, text: r.doc };
    });
}

/** Every note kept here (not those deleted) as the files of an export. */
export const exportFiles = async () => exportNames(await liveRows());

/**
 * Notes from a backup (or any note files), each kept as a new note, in the folders it has
 * them in. One already here (the same name and the very same file) is left out, so restoring
 * a backup twice adds nothing.
 * `read`: a file's text as a note (markdown read as markdown); one it can't read is skipped.
 */
export async function restoreFiles(files: { name: string; text: string }[], read: (name: string, text: string) => Doc | Promise<Doc>): Promise<{ added: number; same: number; bad: string[] }> {
  const rows = await liveRows();
  // (named as a backup names them: an untitled note by its first line)
  const have = new Set(rows.map((r) => `${fileName(shownName(r))}\n${r.doc}`));
  const out = { added: 0, same: 0, bad: [] as string[] };
  const now = Date.now();
  const plain = (name: string) => name.replace(/\.(ntx|md|markdown)$/i, '').toLowerCase(), names = new Set(files.map((f) => plain(f.name)));
  for (const [i, f] of files.entries()) {
    let doc: Doc;
    try {
      doc = await read(f.name, f.text);
    } catch {
      out.bad.push(f.name);
      continue;
    }
    const name = f.name.replace(/^.*[\\/]/, '').replace(/\.(ntx|md|markdown)$/i, '').replace(/ \(\d+\)$/, (n) => (names.has(plain(f.name).slice(0, -n.length)) ? '' : n));
    // (a note file is kept as it is, so a second restore finds it the same)
    const text = /\.ntx$/i.test(f.name) ? f.text : serialize(doc);
    if (have.has(`${name}\n${text}`)) {
      out.same++;
      continue;
    }
    // (named by its first line, it was untitled; the backup's order kept: its first file the latest)
    // (in a folder in the zip: in that folder here)
    const title = titleOf(doc), folder = cleanPath(f.name.replace(/\\/g, '/').split('/').slice(0, -1).join('/'));
    const row: Row = { id: crypto.randomUUID(), name: title && name === fileName(title) ? 'untitled' : name, title, updated: now - i, doc: text, folder };
    await done((await store('readwrite')).put(row));
    have.add(`${name}\n${text}`);
    out.added++;
  }
  return out;
}
