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
import { deserialize } from './format';
import { uid } from './model';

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
}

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
}

/** The notes folder on the desktop: a path, written through the app's commands. */
export class DesktopDir implements Dir {
  constructor(readonly root: string) {}
  get name() {
    return this.root.split(/[\\/]/).filter(Boolean).pop() ?? this.root;
  }
  private at = (path: string) => `${this.root.replace(/[\\/]+$/, '')}/${path}`;
  private async invoke<T>(cmd: string, args: Record<string, unknown>) {
    return (await import('@tauri-apps/api/core')).invoke<T>(cmd, args);
  }
  async allowed() {
    return true;
  }
  async list() {
    const r = await this.invoke<{ files: [string, number][]; dirs: string[] }>('vault_list', { root: this.root });
    return { files: new Map(r.files), dirs: r.dirs };
  }
  read(path: string) {
    return this.invoke<string>('read_note', { path: this.at(path) });
  }
  write(path: string, text: string) {
    return this.invoke<number>('vault_write', { path: this.at(path), contents: text });
  }
  time(path: string) {
    return this.invoke<number | null>('vault_time', { path: this.at(path) });
  }
  remove(path: string) {
    return this.invoke<void>('vault_remove', { path: this.at(path) });
  }
  makeDir(path: string) {
    return this.invoke<void>('vault_make_dir', { path: this.at(path) });
  }
  removeDir(path: string) {
    return this.invoke<boolean>('vault_remove_dir', { path: this.at(path) });
  }
}

/** Where a note's file goes: in its folder, named as the note is (an untitled one keeps the name its file was given). */
export function notePath(row: Pick<L.NoteRow, 'name' | 'title' | 'folder' | 'disk'>): string {
  const stem = row.name !== 'untitled' ? L.fileName(row.name) : row.disk ? row.disk.replace(/^.*\//, '').replace(/\.ntx$/i, '') : L.fileName(row.title || 'untitled');
  return `${row.folder ? `${row.folder}/` : ''}${stem}.ntx`;
}

/** `want`, or with a number after its name (“limits 2.ntx”) if another file has it (`taken`, in lower case). */
export function freePath(want: string, taken: Set<string>): string {
  if (!taken.has(want.toLowerCase())) return want;
  const stem = want.replace(/\.ntx$/i, '');
  for (let k = 2; ; k++) if (!taken.has(`${stem} ${k}.ntx`.toLowerCase())) return `${stem} ${k}.ntx`;
}

const DESKTOP_KEY = 'notex.root';

export class Vault {
  /** The notes folder, once one's picked. */
  dir = $state.raw<Dir | null>(null);
  /** Browser: the folder needs allowing again (after a reload) before notex may write there. */
  needsAllow = $state(false);
  /** What went wrong last, writing to the folder (cleared when it works again). */
  error = $state('');
  /** Folders made while the folder couldn't be reached, to be made there next. */
  private pendingDirs = new Set<string>();
  /** One thing at a time: a write, a look at what's there… */
  private queue: Promise<unknown> = Promise.resolve();
  private outside = new Set<(ids: string[], texts: Map<string, string>) => void>();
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
  /** Writes reach the folder now. */
  private get ready() {
    return !!this.dir && !this.needsAllow;
  }
  /** Whether a notes folder can be picked here (the desktop app; the web version keeps notes in the browser). */
  canPick() {
    return F.isDesktop() || browserFolder();
  }

  /** `f` told the notes changed in the folder by another program (by id, with the text each has now; none: deleted): open ones are shown again. */
  onOutside(f: (ids: string[], texts: Map<string, string>) => void) {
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

  private async keepOther(r: L.NoteRow, text: string, time: number) {
    // (named after its file, which an untitled note keeps whatever its first line says now)
    const name = r.disk ? r.disk.replace(/^.*\//, '').replace(/\.ntx$/i, '') : L.shownName(r), copy = `${name} (changed elsewhere)`;
    const id = uid();
    await L.addRow({ id, name: copy, title: L.titleOf(deserialize(text)), updated: time, doc: text, folder: r.folder ?? '' });
    await this.placeNow(id);
    this.conflicts.forEach((f) => f(name, copy));
  }

  private run<T>(f: () => Promise<T>): Promise<T> {
    const next = this.queue.then(f, f);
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
      const path = await (await import('@tauri-apps/plugin-dialog')).open({ directory: true, multiple: false, title: 'a folder for your notes' });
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
    if (was && was.name === next.name && was instanceof DesktopDir && next instanceof DesktopDir && was.root === next.root) return true;
    if (was) {
      const n = (await L.listNotes()).length;
      if (!(await confirm(`Move your ${n} note${n === 1 ? '' : 's'} from “${was.name}” to “${next.name}”? They are taken out of “${was.name}” (anything else in it stays).`))) return false;
      await this.run(() => this.moveAll(was, next));
    }
    await this.keep(next);
    await this.run(async () => {
      for (const f of await L.madeFolders()) await next.makeDir(f);
    });
    await this.scan();
    await this.run(() => this.placeAll());
    return true;
  }

  /** Every note (and folder) written to `to`, then taken out of `from`. */
  private async moveAll(from: Dir, to: Dir) {
    const taken = new Set<string>();
    const fromOk = await from.allowed(false);
    for (const r of await L.allNoteRows()) {
      if (r.deleted) continue;
      const path = freePath(notePath({ ...r, disk: r.disk }), taken);
      taken.add(path.toLowerCase());
      const time = await to.write(path, r.doc);
      if (fromOk && r.disk) await from.remove(r.disk).catch(() => {});
      await L.patchRow(r.id, { disk: path, diskTime: time }, ['diskDirty']);
    }
    for (const f of await L.madeFolders()) await to.makeDir(f);
    // (the folders left empty in the old one: taken away too, the deepest first)
    if (fromOk) for (const d of (await from.list()).dirs.sort((a, b) => b.length - a.length)) await from.removeDir(d);
  }

  /** Every note not in the folder yet written there (notes imported, say). */
  placeMissing() {
    return this.run(() => this.placeAll());
  }

  /** Every note not in the folder yet (or not written there since it last changed) written there. */
  private async placeAll() {
    if (!this.ready) return;
    for (const r of await L.allNoteRows()) if (!r.deleted && (!r.disk || r.diskDirty)) await this.placeNow(r.id);
  }

  /** A note's file made as it's kept: written (where its name and folder say), the old one taken away if it moved. */
  place(id: string) {
    return this.run(() => this.placeNow(id));
  }

  private async placeNow(id: string) {
    const r = await L.getRow(id);
    if (!r || r.deleted || !this.dir) return;
    if (!this.ready) return L.patchRow(id, { diskDirty: true });
    const d = this.dir;
    let path = notePath(r);
    // (somewhere new: not over another note's file)
    if (path !== r.disk) {
      const taken = new Set((await L.allNoteRows()).filter((x) => x.id !== id && !x.deleted && x.disk).map((x) => x.disk!.toLowerCase()));
      path = r.disk && r.disk.toLowerCase() === path.toLowerCase() ? path : freePath(path, taken);
    }
    try {
      // (its file written by another program since notex last wrote or read it: that version
      // kept beside this one rather than written over)
      if (r.disk && r.diskTime !== undefined) {
        const now = await d.time(r.disk);
        if (now !== null && now !== r.diskTime) {
          const other = await d.read(r.disk);
          if (other !== r.doc) await this.keepOther(r, other, now);
        }
      }
      const time = await d.write(path, r.doc);
      if (r.disk && r.disk !== path) {
        await d.remove(r.disk);
        await this.removeEmpty(r.disk);
      }
      await L.patchRow(id, { disk: path, diskTime: time }, ['diskDirty']);
      this.error = '';
    } catch (e) {
      this.error = `couldn't save to “${d.name}”: ${e}`;
      await L.patchRow(id, { diskDirty: true });
    }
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
      if (!r?.disk || !this.ready) return;
      try {
        await this.dir!.remove(r.disk);
        await this.removeEmpty(r.disk);
      } catch {}
      await L.patchRow(id, {}, ['disk', 'diskTime', 'diskDirty']);
    });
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
      for (const r of await L.allNoteRows()) if (!r.deleted && r.folder && L.within(r.folder, to)) await this.placeNow(r.id);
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
   * note, and the folders are the folders there. What waited to be written is written first.
   */
  scan() {
    return this.run(async () => {
      if (!this.ready) return;
      const d = this.dir!;
      for (const p of this.pendingDirs) await d.makeDir(p).catch(() => {});
      this.pendingDirs.clear();
      for (const r of await L.allNoteRows()) if (!r.deleted && r.diskDirty) await this.placeNow(r.id);
      let seen: { files: Map<string, number>; dirs: string[] };
      try {
        seen = await d.list();
      } catch (e) {
        this.error = `couldn't read “${d.name}”: ${e}`;
        return;
      }
      const files = new Map([...seen.files].map(([p, t]) => [p.toLowerCase(), { path: p, time: t }]));
      const known = new Set<string>();
      const changed: string[] = [];
      const texts = new Map<string, string>();
      for (const r of await L.allNoteRows()) {
        if (r.deleted || !r.disk) continue;
        const f = files.get(r.disk.toLowerCase());
        known.add(r.disk.toLowerCase());
        if (!f) {
          // (deleted outside: kept among the recently deleted)
          await L.patchRow(r.id, { deleted: Date.now() }, ['disk', 'diskTime']);
          changed.push(r.id);
        } else if (f.time !== r.diskTime) {
          try {
            const text = await d.read(f.path);
            if (text !== r.doc) {
              const title = L.titleOf(deserialize(text));
              await L.patchRow(r.id, { doc: text, title, updated: f.time, diskTime: f.time });
              changed.push(r.id);
              texts.set(r.id, text);
            } else await L.patchRow(r.id, { diskTime: f.time });
          } catch {}
        }
      }
      for (const [low, f] of files) {
        if (known.has(low)) continue;
        try {
          const text = await d.read(f.path);
          const name = f.path.replace(/^.*\//, '').replace(/\.ntx$/i, '');
          await L.addRow({ id: uid(), name, title: L.titleOf(deserialize(text)), updated: f.time, doc: text, folder: L.parentOf(f.path), disk: f.path, diskTime: f.time });
        } catch {}
      }
      await L.setMadeFolders(seen.dirs);
      this.error = '';
      if (changed.length) this.outside.forEach((f) => f(changed, texts));
    });
  }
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
