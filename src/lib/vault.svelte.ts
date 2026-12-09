// The notes folder: a folder on disk picked for the notes (asked for the first time a note is
// saved to a file), which then holds them. Each note is a file in it, `<its folders>/<name>.ntx`,
// and each of the notes' folders a folder in it. What's in the folder is the notes: a note
// file added, changed or deleted there by another program shows up in notex when it looks
// again (on coming back to the window, and every little while). The notes are kept in the
// browser's storage too (library.ts), for their history and to work offline.
//
// It's the desktop app's: there the folder is a path, kept in localStorage, written through the
// app's own commands (src-tauri). The web version (a preview) keeps notes in the browser only.
// The browser tests stand in for the desktop with a directory handle (`BrowserDir`, on with
// `?notesfolder`): after a reload the browser asks again before notex may write there
// (`needsAllow`), and till then what's saved waits (`diskDirty`).

import * as L from './library';
import * as F from './files';
import { deserialize, NewerFile } from './format';
import { uid, noteId } from './model';
import { CHANNEL } from './channel';

/** The notes folder: its files and folders, each by its path from it ('/' between). */
export interface Dir {
  /** The folder's own name, as notex shows it. */
  name: string;
  /** May notex read and write it? (`ask`: ask the user, on a click or a key.) */
  allowed(ask: boolean): Promise<boolean>;
  /** Every note file (with when it last changed, in ms) and every folder, however deep. */
  list(): Promise<{ files: Map<string, number>; dirs: string[] }>;
  read(path: string): Promise<string>;
  /** A file written (its folders made first); when it changed then. */
  write(path: string, text: string): Promise<number>;
  /** When a file last changed (null: it isn't there). */
  time(path: string): Promise<number | null>;
  remove(path: string): Promise<void>;
  makeDir(path: string): Promise<void>;
  /** A folder taken away if nothing's left in it; whether it was. */
  removeDir(path: string): Promise<boolean>;
  /** A file or a folder renamed where it is (in the browser, only a file). */
  rename(from: string, to: string): Promise<void>;
}

/** A path to tell files apart by as Windows and most Macs do: capitals don't count, nor how an accent is written. */
const low = (path: string) => path.normalize('NFC').toLowerCase();
/** A note file's name, without its folders and .ntx. */
const stemOf = (path: string) => path.replace(/^.*\//, '').replace(/\.ntx$/i, '');

const parts = (path: string) => path.split('/').filter(Boolean);
const isNote = (name: string) => /\.ntx$/i.test(name);
const hidden = (name: string) => name.startsWith('.');

type DirHandle = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>;
  queryPermission(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(o: { mode: 'readwrite' }): Promise<PermissionState>;
};

/** Whether the browser stands in for the desktop's notes folder (the browser tests, with `?notesfolder`). */
const browserFolder = () => typeof location !== 'undefined' && new URLSearchParams(location.search).has('notesfolder') && 'showDirectoryPicker' in window;

/** The notes folder in the browser (only for the tests, see above): a directory handle picked. */
export class BrowserDir implements Dir {
  constructor(readonly handle: FileSystemDirectoryHandle) {}
  get name() {
    return this.handle.name;
  }
  private get h() {
    return this.handle as DirHandle;
  }
  async allowed(ask: boolean) {
    try {
      if ((await this.h.queryPermission({ mode: 'readwrite' })) === 'granted') return true;
      return ask && (await this.h.requestPermission({ mode: 'readwrite' })) === 'granted';
    } catch {
      return false;
    }
  }
  /** The folder at `path` (made, with `create`). */
  private async dirAt(path: string, create: boolean): Promise<FileSystemDirectoryHandle> {
    let d: FileSystemDirectoryHandle = this.handle;
    for (const p of parts(path)) d = await d.getDirectoryHandle(p, { create });
    return d;
  }
  private split(path: string) {
    const ps = parts(path);
    return { dir: ps.slice(0, -1).join('/'), name: ps.at(-1)! };
  }
  async list() {
    const files = new Map<string, number>(), dirs: string[] = [];
    const walk = async (d: FileSystemDirectoryHandle, rel: string) => {
      for await (const e of (d as DirHandle).values()) {
        if (hidden(e.name)) continue;
        const path = rel ? `${rel}/${e.name}` : e.name;
        if (e.kind === 'directory') {
          dirs.push(path);
          await walk(e as FileSystemDirectoryHandle, path);
        } else if (isNote(e.name)) files.set(path, (await (e as FileSystemFileHandle).getFile()).lastModified);
      }
    };
    await walk(this.handle, '');
    return { files, dirs };
  }
  async read(path: string) {
    const { dir, name } = this.split(path);
    return (await (await (await this.dirAt(dir, false)).getFileHandle(name)).getFile()).text();
  }
  async write(path: string, text: string) {
    const { dir, name } = this.split(path);
    const f = await (await this.dirAt(dir, true)).getFileHandle(name, { create: true });
    const w = await f.createWritable();
    await w.write(text);
    await w.close();
    return (await f.getFile()).lastModified;
  }
  async time(path: string) {
    const { dir, name } = this.split(path);
    try {
      return (await (await (await this.dirAt(dir, false)).getFileHandle(name)).getFile()).lastModified;
    } catch {
      return null;
    }
  }
  async remove(path: string) {
    const { dir, name } = this.split(path);
    try {
      await (await this.dirAt(dir, false)).removeEntry(name);
    } catch (e) {
      if ((e as DOMException)?.name !== 'NotFoundError') throw e;
    }
  }
  async makeDir(path: string) {
    await this.dirAt(path, true);
  }
  async removeDir(path: string) {
    const { dir, name } = this.split(path);
    try {
      // (not recursive: a folder with anything in it stays)
      await (await this.dirAt(dir, false)).removeEntry(name);
      return true;
    } catch {
      return false;
    }
  }
  async rename(from: string, to: string) {
    await this.write(to, await this.read(from));
    await this.remove(from);
  }
}

/** The notes folder on the desktop: a path, written through the app's commands (which keep to the folder, and don't make it if it's gone). */
export class DesktopDir implements Dir {
  constructor(readonly root: string) {}
  get name() {
    return this.root.split(/[\\/]/).filter(Boolean).pop() ?? this.root;
  }
  private async invoke<T>(cmd: string, args: Record<string, unknown> = {}) {
    return F.desk<T>(cmd, { root: this.root, ...args });
  }
  async allowed() {
    return true;
  }
  async list() {
    const r = await this.invoke<{ files: [string, number][]; dirs: string[] }>('vault_list');
    return { files: new Map(r.files), dirs: r.dirs };
  }
  read(path: string) {
    return this.invoke<string>('vault_read', { path });
  }
  write(path: string, text: string) {
    return this.invoke<number>('vault_write', { path, contents: text });
  }
  time(path: string) {
    return this.invoke<number | null>('vault_time', { path });
  }
  remove(path: string) {
    return this.invoke<void>('vault_remove', { path });
  }
  makeDir(path: string) {
    return this.invoke<void>('vault_make_dir', { path });
  }
  removeDir(path: string) {
    return this.invoke<boolean>('vault_remove_dir', { path });
  }
  rename(from: string, to: string) {
    return this.invoke<void>('vault_rename', { from, to });
  }
}

/**
 * Where a note's file goes: in its folder, named as the note is (an untitled one keeps the name
 * its file was given). One already there by that very name stays, though notex itself wouldn't
 * give a file that name (Why?.ntx, on a Mac).
 */
export function notePath(row: Pick<L.NoteRow, 'name' | 'title' | 'folder' | 'disk'>): string {
  const was = row.disk ? stemOf(row.disk) : null;
  const stem = row.name === 'untitled' ? (was ?? L.fileName(row.title || 'untitled')) : row.name === was ? was : L.fileName(row.name);
  const folder = row.disk && L.parentOf(row.disk) === row.folder ? row.folder : L.cleanPath(row.folder ?? '');
  return `${folder ? `${folder}/` : ''}${stem}.ntx`;
}

/** `want`, or with a number after its name (“limits 2.ntx”) till it's `free`. */
export async function freePath(want: string, free: (path: string) => boolean | Promise<boolean>): Promise<string> {
  const [, stem, ext] = /^(.*?)(\.\w+)?$/.exec(want)!;
  for (let k = 1; ; k++) {
    const path = k > 1 ? `${stem} ${k}${ext ?? ''}` : want;
    if (await free(path)) return path;
  }
}

const DESKTOP_KEY = F.ROOT_KEY;

export class Vault {
  /** The notes folder, once one's picked. */
  dir = $state.raw<Dir | null>(null);
  /** Browser: the folder needs allowing again (after a reload) before notex may write there. */
  needsAllow = $state(false);
  /** What went wrong last, writing to the folder (cleared when it works again). */
  error = $state('');
  /** The notes that couldn't be written there yet. */
  private failed = new Set<string>();
  /** Most of the notes gone from the folder at once (its drive not here, say): asked about, not taken as deleted (see putBack, letGo). */
  missing = $state.raw<string[]>([]);
  /** Files in the folder that can't be read as notes (damaged, or still being synced). */
  unreadable = $state.raw<string[]>([]);
  /** When each of those last changed: not read again till it does. */
  private unread = new Map<string, number>();
  /** Folders made while the folder couldn't be reached, to be made there next. */
  private pendingDirs = new Set<string>();
  /** One thing at a time: a write, a look at what's there… */
  private queue: Promise<unknown> = Promise.resolve();
  private outside = new Set<(ids: string[], texts: Map<string, string>, moved: string[]) => void>();
  private conflicts = new Set<(name: string, copy: string) => void>();

  constructor() {
    // (the desktop's folder at once: the first note made goes there)
    try {
      const root = F.isDesktop() ? localStorage.getItem(DESKTOP_KEY) : null;
      if (root) this.dir = new DesktopDir(root);
    } catch {}
  }

  get on() {
    return !!this.dir;
  }
  get name() {
    return this.dir?.name ?? '';
  }
  /** What's wrong with the folder now, for the status bar ('': nothing). */
  get trouble() {
    const n = this.missing.length;
    return this.error || (n ? `${n} notes are gone from “${this.name}”: ctrl+shift+e to put them back` : '');
  }
  /** Writes reach the folder now. */
  private get ready() {
    return !!this.dir && !this.needsAllow;
  }
  /** Whether a notes folder can be picked here (the desktop app; the web version keeps notes in the browser). */
  canPick() {
    return F.isDesktop() || browserFolder();
  }

  /**
   * `f` told the notes changed in the folder by another program (by id, with the text each has
   * now; none: deleted), and those renamed or moved there: open ones are shown again.
   */
  onOutside(f: (ids: string[], texts: Map<string, string>, moved: string[]) => void) {
    this.outside.add(f);
    return () => this.outside.delete(f);
  }

  /** `f` told a note was changed by another program while it was edited here: its name, and the note the other version is kept as. */
  onConflict(f: (name: string, copy: string) => void) {
    this.conflicts.add(f);
    return () => this.conflicts.delete(f);
  }

  /**
   * Another program's version of a note (a sync tool bringing another computer's edits) that
   * came while the note was edited here, and would be written over: kept as a note of its own
   * beside it, so neither version is lost.
   */
  keepCopy(id: string, text: string) {
    return this.run(async () => {
      const r = await L.getRow(id);
      if (r) await this.keepOther(r, text, Date.now());
    });
  }

  /** (named after its file, which an untitled note keeps whatever its first line says now) */
  private nameOf = (r: L.NoteRow) => (r.disk ? stemOf(r.disk) : L.shownName(r));

  /** Another version of a note kept as a note of its own (see keepCopy). False: it can't be read as one. */
  private async keepOther(r: L.NoteRow, text: string, time: number): Promise<boolean> {
    const name = this.nameOf(r), copy = `${name} (changed elsewhere)`;
    const id = noteId();
    let title: string;
    try {
      title = L.titleOf(deserialize(text));
    } catch (e) {
      // (from a newer notex: a good note, left as it is)
      if (e instanceof NewerFile) throw e;
      return false;
    }
    await L.addRow({ id, name: copy, title, updated: time, doc: text, folder: r.folder ?? '' });
    await this.placeNow(id);
    this.conflicts.forEach((f) => f(name, copy));
    return true;
  }

  /** A note's file as another program left it, cut short or not a note at all: kept beside the note under another name, out of its way. */
  private async setAside(d: Dir, r: L.NoteRow) {
    const path = await freePath(`${r.disk!.replace(/\.ntx$/i, '')} (damaged).txt`, async (p) => (await d.time(p)) === null);
    await d.rename(r.disk!, path);
    this.conflicts.forEach((f) => f(this.nameOf(r), path.replace(/^.*\//, '')));
  }

  /** (one at a time in every window of notex, if there's more than one) */
  private run<T>(f: () => Promise<T>): Promise<T> {
    const locked = () => (typeof navigator !== 'undefined' && navigator.locks ? (navigator.locks.request(`notex-vault-${CHANNEL}`, f) as Promise<T>) : f());
    const next = this.queue.then(locked, locked);
    this.queue = next.catch(() => {});
    return next;
  }

  /** Browser: the folder picked before, read back (and looked at, if the browser still allows it). */
  async load() {
    if (F.isDesktop()) return void (this.dir && (await this.scan()));
    if (!browserFolder()) return;
    try {
      const h = await L.getMeta<FileSystemDirectoryHandle>('root');
      if (!h) return;
      const d = new BrowserDir(h);
      this.dir = d;
      this.needsAllow = !(await d.allowed(false));
      if (!this.needsAllow) await this.scan();
    } catch {}
  }

  /** Browser: the folder allowed again (asked on a click); what waited written, and what's there read. */
  async allow(): Promise<boolean> {
    if (!this.dir) return false;
    if (!this.needsAllow) return true;
    if (!(await this.dir.allowed(true))) return false;
    this.needsAllow = false;
    await this.scan();
    return true;
  }

  /** A folder picked by the user, or null. */
  async pick(): Promise<Dir | null> {
    if (F.isDesktop()) {
      const path = await F.pickFolder('a folder for your notes');
      return typeof path === 'string' ? new DesktopDir(path) : null;
    }
    try {
      const h = await (window as unknown as { showDirectoryPicker(o: object): Promise<FileSystemDirectoryHandle> }).showDirectoryPicker({ id: 'notex-notes', mode: 'readwrite' });
      return new BrowserDir(h);
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return null;
      throw e;
    }
  }

  private async keep(d: Dir) {
    this.dir = d;
    this.needsAllow = false;
    if (d instanceof DesktopDir) localStorage.setItem(DESKTOP_KEY, d.root);
    else if (d instanceof BrowserDir) await L.setMeta('root', d.handle);
  }

  /**
   * The notes folder picked (the first time a note's saved to a file, or to change it): every
   * note goes there, in its folders, and the note files already there are read in. Changing
   * it moves the notes over (asked first: `confirm`). Whether one was picked.
   */
  async choose(confirm: (msg: string) => Promise<boolean>): Promise<boolean> {
    const next = await this.pick();
    if (!next) return false;
    if (!(await next.allowed(true))) return false;
    const was = this.dir;
    // (the same folder, perhaps by another path: nothing to move)
    if (was && !(await this.sameFolder(was, next))) {
      const n = (await L.listNotes()).length;
      if (!(await confirm(`Move your ${n} note${n === 1 ? '' : 's'} from “${was.name}” to “${next.name}”? They are taken out of “${was.name}” (anything else in it stays).`))) return false;
      // (what another program changed there since, read in first)
      await this.scan();
      await this.run(() => this.moveAll(was, next));
    }
    await this.keep(next);
    this.missing = [];
    await this.run(async () => {
      for (const f of await L.madeFolders()) await next.makeDir(f);
    });
    await this.scan();
    await this.run(() => this.placeAll());
    return true;
  }

  /** Whether two folders are one, however each was come by (other capitals, a mapped drive, a link): a file put in one is in the other. */
  private async sameFolder(a: Dir, b: Dir): Promise<boolean> {
    const probe = `notex-${uid()}${Math.random().toString(36).slice(2)}.check`;
    await b.write(probe, '');
    try {
      return (await a.time(probe).catch(() => null)) !== null;
    } finally {
      await b.remove(probe).catch(() => {});
    }
  }

  /**
   * Every note (and folder) written to `to`, and only then taken out of `from`. If not all of
   * them can be, what was written there is taken away again, and `from` is as it was.
   */
  private async moveAll(from: Dir, to: Dir) {
    const owners = new Map<string, string>();
    const moved: { r: L.NoteRow; path: string; time: number; made: boolean }[] = [];
    try {
      for (const r of await L.allNoteRows()) {
        if (r.deleted) continue;
        const path = await this.freeIn(to, notePath(r), r, owners);
        owners.set(low(path), r.id);
        const made = (await to.time(path)) === null;
        moved.push({ r, path, made, time: await to.write(path, r.doc) });
      }
      for (const f of await L.madeFolders()) await to.makeDir(f);
    } catch (e) {
      for (const m of moved) if (m.made) await to.remove(m.path).catch(() => {});
      throw e;
    }
    for (const m of moved) await this.wrote(m.r, m.path, m.time);
    await this.keep(to);
    if (!(await from.allowed(false))) return;
    for (const { r } of moved) if (r.disk) await this.removeFile(from, r).catch(() => {});
    // (the folders left empty in the old one: taken away too, the deepest first)
    for (const d of ((await from.list().catch(() => null))?.dirs ?? []).sort((a, b) => b.length - a.length)) await from.removeDir(d).catch(() => {});
    // (one folder inside the other: none of those just written went with the old ones)
    for (const { r, path } of moved) if ((await to.time(path)) === null) await to.write(path, r.doc);
  }

  /** A note's file taken away, unless another program changed it since notex wrote or read it. */
  private async removeFile(d: Dir, r: L.NoteRow) {
    const now = await d.time(r.disk!);
    if (now !== null && (now === r.diskTime || (await d.read(r.disk!).catch(() => null)) === r.doc)) await d.remove(r.disk!);
  }

  /** Which note each file in the folder is, as far as notex knows (by its path: see low). */
  private async owners(): Promise<Map<string, string>> {
    return new Map((await L.noteInfos()).flatMap((x) => (!x.deleted && x.disk ? [[low(x.disk), x.id] as const] : [])));
  }

  /**
   * Where note `r` can go: at `want`, or with a number after it if another note's file is there,
   * or any file notex hasn't read (just synced, or not a note). Its own file there is fine: the
   * very same text, or the file it had, unchanged (the folder moved by hand).
   */
  private freeIn(d: Dir, want: string, r: L.NoteRow, owners: Map<string, string>): Promise<string> {
    return freePath(want, async (path) => {
      if ((owners.get(low(path)) ?? r.id) !== r.id) return false;
      const time = await d.time(path);
      if (time === null || (r.disk && low(r.disk) === low(path) && time === r.diskTime)) return true;
      return (await d.read(path).catch(() => null)) === r.doc;
    });
  }

  /** How many files there are by this name, whatever their capitals: two, where Limits and limits are two files. */
  private async namedLike(d: Dir, path: string): Promise<number> {
    return [...(await d.list()).files.keys()].filter((p) => low(p) === low(path)).length;
  }

  /** A note's file written, as it was in `r`: kept track of (edited since, it's still to be written). */
  private wrote(r: L.NoteRow, path: string, time: number) {
    return L.patchRow(r.id, (now) => {
      const { diskDirty: _, ...rest } = now;
      return { ...rest, disk: path, diskTime: time, ...(now.doc !== r.doc ? { diskDirty: true as const } : {}) };
    });
  }

  /** What was asked for so far, done. */
  settled() {
    return this.queue;
  }

  /** Every note not in the folder yet written there (notes imported, say). */
  placeMissing() {
    return this.run(() => this.placeAll());
  }

  /** Every note not in the folder yet (or not written there since it last changed) written there. */
  private async placeAll() {
    if (!this.ready) return;
    const rows = (await L.noteInfos()).filter((r) => !r.deleted && (!r.disk || r.diskDirty));
    if (!rows.length) return;
    const owners = await this.owners();
    for (const r of rows) await this.placeNow(r.id, owners);
  }

  /** A note's file made as it's kept: written (where its name and folder say), the old one taken away if it moved. */
  place(id: string) {
    return this.run(() => this.placeNow(id));
  }

  private async placeNow(id: string, owners?: Map<string, string>) {
    const r = await L.getRow(id);
    if (!r || r.deleted || !this.dir) return;
    if (!this.ready) return L.patchRow(id, { diskDirty: true });
    const d = this.dir;
    try {
      let path = notePath(r);
      // (renamed in its capitals only: mostly the same file, so it isn't in its own way, nor taken away after)
      const caps = !!r.disk && r.disk !== path && low(r.disk) === low(path);
      // (somewhere new: not over another file)
      if (path !== r.disk && !(caps && (await this.namedLike(d, path)) < 2)) {
        owners ??= await this.owners();
        path = await this.freeIn(d, path, r, owners);
        owners.set(low(path), id);
      }
      // (a folder's name a disk can't have: the name its folder has there)
      const folder = L.parentOf(path);
      if (folder !== (r.folder ?? '')) await L.patchRow(id, { folder });
      // (its file written by another program since notex last wrote or read it: that version
      // kept beside this one rather than written over)
      if (r.disk && r.diskTime !== undefined) {
        const now = await d.time(r.disk);
        if (now !== null && now !== r.diskTime) {
          const other = await d.read(r.disk);
          if (other !== r.doc && other.trim() && !(await this.keepOther(r, other, now))) await this.setAside(d, r);
          // (kept: if this note can't be written now, the next try doesn't keep it again)
          await L.patchRow(id, { diskTime: now });
        }
      }
      const time = await d.write(path, r.doc);
      if (r.disk && r.disk !== path && (!caps || (await this.namedLike(d, path)) > 1)) {
        await d.remove(r.disk);
        await this.removeEmpty(r.disk);
      }
      await this.wrote(r, path, time);
      this.worked(id);
    } catch (e) {
      this.failed.add(id);
      this.error = `couldn't save to “${d.name}”: ${e}`;
      await L.patchRow(id, { diskDirty: true });
    }
  }

  /** A note written (or not to be any more): no error left, if no other note has one. */
  private worked(id: string) {
    this.failed.delete(id);
    if (!this.failed.size) this.error = '';
  }

  /** The folders a file was in, taken away if it left them empty (not the notes' own folders, made in notex). */
  private async removeEmpty(path: string) {
    const made = new Set(await L.madeFolders());
    for (let f = L.parentOf(path); f && !made.has(f); f = L.parentOf(f)) if (!(await this.dir!.removeDir(f))) break;
  }

  /** A note deleted (or gone for good): its file taken away. */
  unplace(id: string) {
    return this.run(async () => {
      const r = await L.getRow(id);
      if (r?.disk && this.ready) await this.takeAway(r);
    });
  }

  /** A deleted note's file taken away (one another program changed since is left, and read in as a note of its own). It can't be now: the next look tries again. */
  private async takeAway(r: L.NoteRow) {
    try {
      await this.removeFile(this.dir!, r);
      await this.removeEmpty(r.disk!);
    } catch {
      return;
    }
    await L.patchRow(r.id, {}, ['disk', 'diskTime', 'diskDirty']);
    this.worked(r.id);
  }

  /** The notes gone from the folder (see missing) written there again. */
  async putBack() {
    const ids = this.missing;
    this.missing = [];
    for (const id of ids) await L.patchRow(id, { diskDirty: true }, ['diskTime']);
    await this.scan();
  }

  /** The notes gone from the folder deleted in notex too (to recently deleted). */
  async letGo() {
    const ids = this.missing;
    this.missing = [];
    await this.run(async () => {
      for (const id of ids) await L.patchRow(id, (r) => (r.diskDirty ? r : goneRow(r)));
    });
    this.outside.forEach((f) => f(ids, new Map(), []));
  }

  /** A folder made in notex: made in the notes folder too. */
  makeFolder(path: string) {
    return this.run(async () => {
      if (!this.dir) return;
      if (!this.ready) return void this.pendingDirs.add(path);
      await this.dir.makeDir(path).catch(() => this.pendingDirs.add(path));
    });
  }

  /** A folder renamed or moved in notex (its notes moved with it already): their files moved, the old folders taken away if they're empty. */
  folderMoved(from: string, to: string) {
    return this.run(async () => {
      if (!this.ready) return;
      // (only its capitals changed: to most disks that's the same folder, so it's renamed itself)
      if (low(from) === low(to)) await this.dir!.rename(from, to).catch(() => {});
      const owners = await this.owners();
      for (const r of await L.noteInfos()) if (!r.deleted && r.folder && L.within(r.folder, to)) await this.placeNow(r.id, owners);
      await this.dir!.makeDir(to).catch(() => {});
      await this.clearDirs(from);
    });
  }

  /** A folder deleted with its notes (their files taken away already): it and the folders in it taken away, if nothing else is in them. */
  folderDeleted(path: string) {
    return this.run(() => this.clearDirs(path));
  }

  private async clearDirs(path: string) {
    if (!this.ready) return;
    const { dirs } = await this.dir!.list();
    for (const d of dirs.filter((d) => L.within(d, path)).sort((a, b) => b.length - a.length)) await this.dir!.removeDir(d);
  }

  /**
   * What's in the folder read: a note file changed there since notex wrote or read it is read
   * again, one that's gone is deleted (to recently deleted), one notex hasn't seen is a new
   * note, or one that's gone by another name, and the folders are the folders there. What waited
   * to be written is written first; what still couldn't be is left as it is here.
   */
  scan() {
    return this.run(async () => {
      if (!this.ready) return;
      const d = this.dir!;
      for (const p of this.pendingDirs) await d.makeDir(p).catch(() => {});
      this.pendingDirs.clear();
      await this.placeAll();
      let seen: { files: Map<string, number>; dirs: string[] };
      try {
        seen = await d.list();
      } catch (e) {
        this.error = `couldn't read “${d.name}”: ${e}`;
        return;
      }
      const files = new Map([...seen.files].map(([p, t]) => [low(p), { path: p, time: t }]));
      const known = new Set<string>();
      const changed: string[] = [], moved: string[] = [];
      const texts = new Map<string, string>(), bad = new Map<string, number>();
      /** A file's text, with its title as a note; null: it can't be read as one (and isn't tried again till it changes). */
      const read = async (f: { path: string; time: number }) => {
        if (this.unread.get(f.path) !== f.time) {
          try {
            const text = await d.read(f.path);
            return { text, title: L.titleOf(deserialize(text)) };
          } catch {}
        }
        bad.set(f.path, f.time);
        return null;
      };
      // (each note's text read only where it's needed: a file changed, or one notex hasn't seen)
      const rows = await L.noteInfos(), live = rows.filter((r) => !r.deleted && r.disk);
      let gone: L.NoteInfo[] = [];
      const kept = new Map<string, string>();
      const keptText = async (r: L.NoteInfo) => {
        if (!kept.has(r.id)) kept.set(r.id, (await L.getRow(r.id))?.doc ?? '');
        return kept.get(r.id)!;
      };
      for (const info of live) {
        const f = files.get(low(info.disk!));
        known.add(low(info.disk!));
        // (waiting to be written: what's typed here isn't replaced by what's there)
        if (info.diskDirty) continue;
        if (!f) gone.push(info);
        else if (f.time !== info.diskTime) {
          const got = await read(f);
          if (!got) continue;
          const r = await L.getRow(info.id);
          if (!r || r.deleted || r.diskDirty) continue;
          const same = got.text === r.doc;
          // (nor is what was typed while it was read)
          const now = await L.patchRow(r.id, (x) => (x.doc !== r.doc || x.diskDirty ? x : { ...x, diskTime: f.time, ...(same ? {} : { doc: got.text, title: got.title, updated: f.time }) }));
          if (!same && now?.doc === got.text) {
            changed.push(r.id);
            texts.set(r.id, got.text);
          }
        }
      }
      // (deleted in notex, its file still there as it couldn't be taken away then)
      for (const r of rows) {
        if (!r.deleted || !r.disk) continue;
        if (known.has(low(r.disk))) await L.patchRow(r.id, {}, ['disk', 'diskTime', 'diskDirty']);
        else {
          if (files.get(low(r.disk))?.time === r.diskTime) known.add(low(r.disk));
          const full = await L.getRow(r.id);
          if (full) await this.takeAway(full);
        }
      }
      for (const [key, f] of files) {
        if (known.has(key)) continue;
        const got = await read(f);
        if (!got) continue;
        const name = stemOf(f.path), folder = L.parentOf(f.path);
        // (one that's gone, with the same text: renamed or moved there, still the same note)
        const like: L.NoteInfo[] = [];
        for (const r of gone) if ((await keptText(r)) === got.text) like.push(r);
        const was = like.find((r) => stemOf(r.disk!) === name) ?? like[0];
        if (was) {
          gone = gone.filter((r) => r !== was);
          await L.patchRow(was.id, { disk: f.path, diskTime: f.time, folder, ...(stemOf(was.disk!) === name ? {} : { name }) });
          moved.push(was.id);
        } else await L.addRow({ id: noteId(), name, title: got.title, updated: f.time, doc: got.text, folder, disk: f.path, diskTime: f.time });
      }
      // (most of them gone at once: more likely the disk isn't here, or a sync went wrong)
      this.missing = gone.length > 2 && gone.length > live.length / 2 ? gone.map((r) => r.id) : [];
      if (!this.missing.length) {
        // (deleted outside: kept among the recently deleted; not one written since to another
        // file, or not yet to one, which the list here may not know of yet: see library.ts)
        for (const r of gone) if ((await L.patchRow(r.id, (x) => (x.diskDirty || x.disk !== r.disk ? x : goneRow(x))))?.deleted) changed.push(r.id);
        await L.setMadeFolders(seen.dirs);
      }
      this.unread = bad;
      if (bad.size || this.unreadable.length) this.unreadable = [...bad.keys()];
      if (!this.failed.size) this.error = '';
      if (changed.length || moved.length) this.outside.forEach((f) => f(changed, texts, moved));
    });
  }
}

/** A note whose file is gone: among the recently deleted. */
function goneRow(r: L.NoteRow): L.NoteRow {
  const { disk: _, diskTime: __, diskDirty: ___, ...rest } = r;
  return { ...rest, deleted: Date.now() };
}

/** The notes folder (one for the window). */
export const vault = new Vault();

/** Whether notes are kept by notex (in the browser, or on the desktop once there's a notes folder), rather than saved to files one at a time. */
export const usesLibrary = () => !F.isDesktop() || vault.on;

/**
 * The web version (a preview of the desktop app): one note at a time, kept in the browser for
 * the next visit. Starting or opening another replaces it (asked first while it has changes
 * that weren't downloaded). The browser tests stand in for the desktop's many notes with
 * `?library` (or `?notesfolder`).
 */
export const oneNote = () => !F.isDesktop() && !(typeof location !== 'undefined' && /[?&](library|notesfolder)\b/.test(location.search));

/** Many notes kept, listed and in folders: the notes list, the explorer, links between notes. */
export const keepsNotes = () => usesLibrary() && !oneNote();
