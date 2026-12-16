// The note's file: saving as you type (to its file, or among the notes kept in the browser and
// the notes folder), opening, saving as, picking the notes folder, and importing notes into the
// browser's. Part of the Editor (see editor.svelte.ts); the file itself is ed.file.

import * as F from '../files';
import * as L from '../library';
import * as H from '../history';
import { unzip, zip } from '../zip';
import { pdfPages, slideBlocks, slidesDoc, type Page } from '../slides';
import { block, noteId, type Doc, type NoteSettings } from '../model';
import { deserialize, serialize, settingsOf } from '../format';
import { copySettings, describeSetup, presetOf, withDetails } from '../presets';
import { docToMarkdown } from '../mdfile';
import { BrowserVault, DesktopVault, noteRow, readVault, type VaultSource } from '../obsidian';
import { imageSrc } from '../images';
import { fromStartText, longDate } from '../starttext';
import { titleOf } from '../library';
import { oneNote, usesLibrary, vault } from '../vault.svelte';
import { placeOf, rememberPlace } from '../places';
import type { Editor } from '../editor.svelte';

/** (localStorage) The id of the web version's note while it has changes that weren't downloaded. */
const UNDOWNLOADED = 'notex.undownloaded';
/** (localStorage) Set once the web version has told of the notes an older version kept. */
const TOLD_OLD = 'notex.toldOld';
/** (localStorage) The web version's note an older tour kept aside while it had a note of its own (see bringBack): its id, and whether it had changes not downloaded. */
const ASIDE = 'notex.tourAside';

/** Whether two note files say the same (one may be written by another version of notex); `drawn` false: what's drawn on them aside. */
function sameNote(a: string, b: string, drawn = true): boolean {
  const read = (s: string) => {
    const d = deserialize(s);
    if (!drawn) delete d.ink;
    return serialize(d);
  };
  try {
    return read(a) === read(b);
  } catch {
    return false;
  }
}

function aside(): { id: string; undownloaded: boolean } | null {
  try {
    return JSON.parse(localStorage.getItem(ASIDE) ?? 'null');
  } catch {
    return null;
  }
}

export class NoteFiles {
  constructor(private ed: Editor) {}

  /**
   * Session backup (survives reloads/crashes) plus autosave to where the note is saved, if it's
   * saved anywhere. False: it couldn't be saved.
   */
  async persist(): Promise<boolean> {
    if (this.ed.note.waiting) return true;
    // (the scratchpad: kept as its backup alone)
    if (this.ed.scratch) return this.ed.writeBackup(), true;
    // caret moves bump the version too: only write when something was edited (or the note is
    // new and not kept yet, or the last save failed)
    const unkept = this.leavingUnkept();
    const edited = this.ed.edits !== this.ed.persistedEdits;
    if (!unkept && !edited && !(this.ed.dirty && (this.ed.file.path || usesLibrary()))) return true;
    this.ed.persistedEdits = this.ed.edits;
    this.ed.writeBackup();
    let ok = true;
    if (this.ed.file.path && this.ed.dirty) ok = await this.writeTo(this.ed.file.path, true);
    // (only edits: opening a note doesn't make it the latest)
    else if (usesLibrary() && (this.ed.dirty || unkept)) ok = await this.keepInBrowser();
    // (once it's kept, and has its id)
    if (edited && oneNote()) this.undownloaded = true;
    // a version for its history, every few minutes as it's edited
    await this.ed.history.keep();
    return ok;
  }

  /**
   * The note saved before another takes its place. It can't be: asked whether to leave it all the
   * same. False: it stays.
   */
  async leave(): Promise<boolean> {
    // (a drawing's note still being typed: kept, and saved with the rest)
    if (this.ed.noteEd.note) this.ed.noteEd.commitNote(), this.ed.touch();
    // (being looked up where it's saved, as notex starts: what's typed meanwhile is saved once that's done)
    if (this.ed.note.waiting) await this.ed.note.reading;
    return (await this.persist()) || (await this.ask(`“${this.ed.shownName}” couldn't be saved. Leave it anyway? What you changed since it was last saved is lost.`, 'Leave'));
  }

  /** Save the note among the notes kept here (and in the notes folder, if there's one). False: it couldn't be. */
  keepInBrowser(): Promise<boolean> {
    const ed = this.ed, note = ed.note, file = ed.file;
    if (note.waiting) return Promise.resolve(true);
    // (all of it read now: another note may be open by the time it's written, see newNote)
    const edits = ed.edits, doc = ed.snapshot(), parts = ed.fileParts;
    const id = (file.id ??= noteId()), { name, folder } = file;
    const write = async () => {
      try {
        const { updated, other } = await L.saveNote({ id, name, doc, folder }, parts, file.time, oneNote());
        file.time = updated;
        if (vault.on) void vault.place(id);
        if (this.unkept === id) this.unkept = undefined;
        if (ed.note === note && ed.file === file) {
          if (edits === ed.edits) ed.dirty = false;
          ed.writeBackup(true);
        }
        if (other) {
          if (vault.on) void vault.place(other.id);
          ed.flash(`this note was also changed in another window, so both versions are kept: the other one is “${other.name}”${other.deleted ? ', under recently deleted in the file menu' : ''}`);
        }
        // (once there's a note to lose: asked once a visit, the browser answers by itself)
        if (!this.askedToKeep) (this.askedToKeep = true), void L.keepForGood();
        return true;
      } catch (e) {
        ed.flash(`couldn't save: ${e}`);
        return false;
      }
    };
    const next = note.writing.then(write, write);
    note.writing = next;
    return next;
  }
  private askedToKeep = false;

  /** The web version's one note has changes that weren't downloaded (kept across visits, as the note is). */
  get undownloaded() {
    try {
      return !!this.ed.file.id && localStorage.getItem(UNDOWNLOADED) === this.ed.file.id;
    } catch {
      return false;
    }
  }
  set undownloaded(v: boolean) {
    try {
      if (v && this.ed.file.id) localStorage.setItem(UNDOWNLOADED, this.ed.file.id);
      else if (!v) localStorage.removeItem(UNDOWNLOADED);
    } catch {}
  }
  /** The web version's one note, being replaced: put among the recently deleted once the next one is in (see loaded). */
  private leaving: string | undefined;
  /** The note being replaced is one nobody would want back (see replaceQuietly). */
  private leavingQuietly = false;
  /**
   * A note put in the editor: the one it replaced, in the web version, among the recently deleted
   * for a while, to be brought back (one with nothing written in it, or replaced quietly, gone).
   */
  loaded() {
    const gone = this.leaving, quietly = this.leavingQuietly;
    this.leaving = undefined;
    this.leavingQuietly = false;
    if (!gone || gone === this.ed.file.id || gone === aside()?.id) return;
    this.undownloaded = false;
    // (after the one being left was written, if it was: see createNote)
    void Promise.resolve(this.saving)
      .then(() => this.setAside(gone, quietly))
      .then(() => this.notesChanged++);
  }
  private saving: Promise<unknown> | undefined;

  private async setAside(id: string, quietly: boolean) {
    const row = await L.getRow(id);
    if (!row) return;
    // (with nothing in it, or only what its preset started it with)
    if (quietly || L.isBlank(deserialize(row.doc)) || (this.made?.id === id && sameNote(this.made.text, row.doc))) return L.forgetNote(id);
    await L.deleteNote(id);
    this.ed.flash(`“${L.shownName(row)}” is under recently deleted in the file menu for ${this.ed.config.files.keepDeletedDays} days`);
  }

  /** Where the caret is in this note and how far down it's scrolled, kept for when it's opened again (see places.ts). */
  keepPlace() {
    const f = this.ed.file;
    if (!f.id && !f.path) return;
    rememberPlace(f.id ?? f.path!, { b: this.ed.b, o: this.ed.o, top: this.ed.page?.parentElement?.scrollTop ?? 0 });
  }

  /** The caret put back where it was when this note was last left, and the view scrolled as it was. */
  backToPlace() {
    const f = this.ed.file, at = placeOf(f.id ?? f.path ?? undefined);
    // (the note changed elsewhere since, shorter: its last line)
    const b = at ? Math.min(at.b, this.ed.doc.blocks.length - 1) : -1;
    if (!at || b < 0) return;
    this.ed.b = b;
    this.ed.o = Math.min(at.o, this.ed.doc.blocks[b].items.length);
    this.ed.touch();
    // (once the page is laid out: the caret would be followed into view otherwise, at an edge of it)
    const scroll = () => {
      const sc = this.ed.page?.parentElement;
      if (sc) sc.scrollTop = at.top;
      this.ed.pageLayout.stay();
    };
    requestAnimationFrame(() => (scroll(), requestAnimationFrame(scroll)));
  }

  /** The web version's one note, replaced by the next one put in without asking (an empty one, or the tour's, which nobody downloads). */
  replaceQuietly() {
    this.leaving = this.ed.file.id;
    this.leavingQuietly = true;
    this.undownloaded = false;
  }

  /** The note an older version's tour kept aside, back in place of the tour's, if it was left mid-tour (false: none, and the note is as it was). */
  async bringBack(): Promise<boolean> {
    const a = aside();
    if (!a) return false;
    const row = await L.loadNote(a.id).catch(() => null);
    if (row) {
      this.replaceQuietly();
      this.ed.load(row.doc, this.keptFile(row));
    }
    try {
      localStorage.removeItem(ASIDE);
    } catch {}
    if (row && a.undownloaded) this.undownloaded = true;
    return !!row;
  }

  /**
   * A new note not kept yet: made on purpose, so kept when it's left even with nothing typed in
   * it (not as soon as it's made: what's typed straight after ctrl+n could be saved first, and then
   * written over by the empty note).
   */
  private unkept: string | undefined;
  /** The last note made here, as it was made. */
  private made: { id: string; text: string } | undefined;
  private leavingUnkept = () => usesLibrary() && !this.ed.file.path && !!this.ed.file.id && this.unkept === this.ed.file.id;

  /**
   * Lecture slides to write on, from a PDF (picked now): its pages after the caret, each a
   * diagram with the page behind it and a line for notes after (see slides.ts).
   */
  async insertSlides() {
    const [file] = await F.pickBrowserFiles('.pdf,application/pdf');
    if (!file) return;
    const pages = await this.readSlides(file);
    if (pages?.length) this.ed.insertBlocks(slideBlocks(pages));
  }

  /** A PDF's pages, read (what's done said as they're read), or null if it can't be. */
  private async readSlides(file: File): Promise<Page[] | null> {
    try {
      const pages = await pdfPages(await file.arrayBuffer(), (k, n) => n > 2 && this.ed.flash(`reading page ${k} of ${n}`));
      this.ed.flash(`added ${pages.length} page${pages.length === 1 ? '' : 's'} to write on`);
      return pages;
    } catch (e) {
      this.ed.flash(`couldn't read that PDF: ${e}`);
      return null;
    }
  }

  /** Browser: notes from files (a zip of them, as older versions' backups are, or .ntx and .md files), kept here as new notes. */
  async importNotes() {
    const picked = await F.pickBrowserFiles('.zip,application/zip,.ntx,.md,.markdown');
    if (!picked.length) return;
    await this.persist();
    try {
      const files: { name: string; text: string }[] = [], bad: string[] = [];
      const dec = new TextDecoder();
      for (const f of picked) {
        if (/\.zip$/i.test(f.name)) {
          for (const e of await unzip(new Uint8Array(await f.arrayBuffer())))
            if (/\.(ntx|md|markdown)$/i.test(e.name) && !/(^|\/)(__MACOSX|\.)/.test(e.name)) {
              if (e.bad) bad.push(e.name);
              else files.push({ name: e.name, text: dec.decode(e.data) });
            }
        } else files.push({ name: f.name, text: await f.text() });
      }
      if (!files.length && !bad.length) return this.ed.flash('no notes in that file');
      const r = await L.restoreFiles(files, F.readDoc);
      r.bad.push(...bad);
      const said = [`${r.added} note${r.added === 1 ? '' : 's'} imported`];
      if (r.same) said.push(`${r.same} already here`);
      if (r.bad.length) said.push(`couldn't read ${r.bad.join(', ')}`);
      this.ed.flash(said.join(', '));
      if (vault.on) void vault.placeMissing();
      this.notesChanged++;
    } catch (e) {
      this.ed.flash(`couldn't import: ${e}`);
    }
  }
  /** Browser: every note kept here saved to one zip of .ntx files, in their folders (\importnotes reads it back). */
  async exportNotes() {
    await this.persist();
    try {
      const files = await L.exportFiles();
      if (!files.length) return this.ed.flash('no notes to export yet');
      const save = await F.browserSaveTarget(`notex notes ${new Date().toISOString().slice(0, 10)}`, 'zip');
      if (!save) return;
      const enc = new TextEncoder();
      const name = await save(new Blob([zip(files.map((f) => ({ name: f.name, data: enc.encode(f.text) }))) as BlobPart], { type: 'application/zip' }));
      this.ed.flash(`exported ${files.length} note${files.length === 1 ? '' : 's'} to ${name}`);
    } catch (e) {
      this.ed.flash(`couldn't export: ${e}`);
    }
  }

  /**
   * Desktop: an Obsidian vault (a folder picked now) read in, each of its notes kept as a new
   * note in a folder named after the vault, its folders inside (see obsidian.ts). With no notes
   * folder yet, one is picked first, since that's where they go. Importing it again adds only
   * the notes that aren't here yet.
   */
  async importObsidian() {
    if (!vault.canPick()) return this.ed.flash('importing an Obsidian vault works in the desktop app');
    if (!vault.on && !(await this.chooseFolder())) return;
    let src: VaultSource | null;
    try {
      src = await this.pickVault();
    } catch (e) {
      return this.ed.flash(`couldn't open that folder: ${e}`);
    }
    if (!src) return;
    await this.persist();
    try {
      const folder = L.cleanPath(src.name) || 'Obsidian';
      const have = new Set((await L.listNotes()).map((n) => `${n.folder}\n${n.name}`.toLowerCase()));
      this.ed.flash(`reading “${src.name}”…`);
      const r = await readVault(src, {
        folder,
        skip: (f, name) => have.has(`${f}\n${name}`.toLowerCase()),
        picture: async (b) => (await imageSrc(b)).src,
        said: (k, n) => n > 20 && k % 10 === 0 && this.ed.flash(`reading note ${k + 1} of ${n}`),
      });
      if (!r.notes.length && !r.same && !r.bad.length) return this.ed.flash(`no notes in “${src.name}”: an Obsidian vault holds .md files`);
      for (const n of r.notes) await L.addRow(noteRow(n));
      const said = [`${r.notes.length} note${r.notes.length === 1 ? '' : 's'} imported into ${folder}`];
      if (r.pictures) said.push(`${r.pictures} picture${r.pictures === 1 ? '' : 's'}`);
      if (r.same) said.push(`${r.same} already here`);
      if (r.missing) said.push(`couldn't read ${r.missing} picture${r.missing === 1 ? '' : 's'}`);
      if (r.bad.length) said.push(`couldn't read ${r.bad.join(', ')}`);
      if (r.other) said.push(`${r.other} other file${r.other === 1 ? '' : 's'} left out`);
      this.ed.flash(said.join(', '));
      if (vault.on) void vault.placeMissing();
      this.notesChanged++;
    } catch (e) {
      this.ed.flash(`couldn't import: ${e}`);
    }
  }

  /** A vault's folder picked by the user, or null. */
  private async pickVault(): Promise<VaultSource | null> {
    if (F.isDesktop()) {
      const path = await F.pickFolder('an Obsidian vault to import');
      return typeof path === 'string' ? new DesktopVault(path) : null;
    }
    // (the browser tests, standing in for the desktop: see vault.svelte.ts)
    try {
      return new BrowserVault(await (window as unknown as { showDirectoryPicker(o: object): Promise<FileSystemDirectoryHandle> }).showDirectoryPicker({ id: 'notex-obsidian', mode: 'read' }));
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return null;
      throw e;
    }
  }

  /** Bumped when notes are added to those kept here by other means than typing (the list shows them). */
  notesChanged = $state(0);

  /**
   * The note open last time, looked up where it's saved: read from there if no backup of it was
   * kept (too big for one), or if its file was changed by another program since. Nothing is saved
   * over it till that's done (see NoteDoc.waiting); one that can't be read is left alone where it
   * is, and an empty note is here instead.
   */
  readBack(): Promise<void> {
    const note = this.ed.note;
    if (!note.waiting) return this.keepNew();
    return (note.reading ??= this.lookUp().finally(() => (note.reading = null)));
  }
  private async lookUp() {
    const ed = this.ed, note = ed.note, file = ed.file, read = note.waiting === 'read';
    const name = file.name;
    let doc: Doc | null = null, time = file.time, failed: unknown = null, unsaved = false;
    try {
      if (file.path) {
        const now = await F.noteTime(file.path);
        // (with changes of its own not saved yet: those are saved next, and the file's kept beside it, see writeTo)
        if (read || (now !== null && now !== time && !ed.dirty)) {
          const r = await F.openPath(file.path);
          (doc = r.doc), (time = r.file.time);
        }
      } else if (usesLibrary()) {
        const row = await L.loadNote(file.id!);
        if (row) file.folder = row.folder;
        // (saved since in another window: as it is there; changed here too, both are kept, see saveNote)
        if (row && (read || (time !== undefined && row.updated !== time && !ed.dirty))) doc = row.doc;
        if (row && (doc || time === undefined)) time = row.updated;
      }
      // (the desktop with no notes folder yet: its backup too big for localStorage, else its last version)
      else if (read) {
        const text = (await L.getMeta<string>(ed.backupKey)) ?? (await H.latest(`note:${file.id}`))?.doc;
        if (text) (doc = deserialize(text)), (unsaved = true);
      }
      if (read && !doc) failed = 'it isn’t there any more';
    } catch (e) {
      failed = e;
    }
    // (another note opened meanwhile)
    if (ed.note !== note || ed.file !== file) return;
    // (typed in meanwhile: that's saved next, as above)
    if (doc && (read || !ed.dirty)) {
      try {
        ed.showDoc(doc);
        ed.dirty = unsaved;
        for (const e of ed.ws.twinsOf(ed)) (e.b = 0), (e.o = 0), (e.anchor = null), e.touch();
      } catch (e) {
        // (one that can't be shown is left where it's saved; its backup here, shown as it was)
        (failed = e), (doc = null);
        if (!read) ed.flash(`couldn't show “${name}” as it's saved now: ${e}`);
      }
    }
    if (read && !doc) {
      ed.file = { path: null, name: 'untitled', ...(usesLibrary() ? { id: noteId() } : {}) };
      ed.dirty = false;
      note.waiting = null;
      return ed.flash(`couldn't open “${name}”: ${failed}`);
    }
    if (doc || file.time === undefined) file.time = time;
    note.waiting = null;
    ed.writeBackup();
    await this.keepNew();
    if (ed.dirty) await this.persist();
  }

  /** A note that isn't among those kept yet (from before notes were kept here), kept. */
  private async keepNew() {
    if (!usesLibrary() || this.ed.file.path) return;
    try {
      // (not the welcome note, or an empty one, till they're edited: nothing of the user's yet)
      if (!this.ed.dirty && (this.ed.file.name === 'welcome' || this.isEmpty())) return;
      if (!this.ed.file.id || !(await L.getRow(this.ed.file.id))) await this.keepInBrowser();
    } catch {}
  }

  /** The web version, as it starts: a note an older version's tour kept aside brought back, and the notes an older version kept told of. */
  async initLibrary() {
    if (!usesLibrary()) return;
    try {
      // (left mid-tour in an older version, by a reload: the note kept aside for it comes back)
      if (oneNote() && (await this.bringBack())) return;
      // (the web version holds one note: those an older version kept, out of sight now, told of once)
      if (oneNote() && !localStorage.getItem(TOLD_OLD) && (await L.listNotes()).some((n) => n.id !== this.ed.file.id)) {
        localStorage.setItem(TOLD_OLD, '1');
        this.ed.flash('notes from before are still kept in this browser: \\exportnotes saves them all to a zip');
      }
    } catch {}
  }

  /** The note isn't saved anywhere but in its pane's backup: the desktop app with no notes folder, and no file. */
  get savedNowhere(): boolean {
    return F.isDesktop() && !usesLibrary() && !this.ed.file.path;
  }

  /**
   * An empty note in place of one that can't be shown: that one saved first where it's saved
   * (what was typed last too), or asked about if it can't be, or isn't saved anywhere. False: it stays.
   */
  async startOver(): Promise<boolean> {
    const lost = !(await this.persist()) || (this.savedNowhere && !this.isEmpty());
    if (lost && !(await this.ask(`“${this.ed.shownName}” isn’t saved anywhere. Start an empty note in its place anyway? It will be lost.`, 'Start empty'))) return false;
    this.ed.load({ blocks: [block()], arrows: [], marks: [] }, { path: null, name: 'untitled', ...(usesLibrary() ? { id: noteId() } : {}) });
    this.ed.writeBackup();
    return true;
  }

  /** Nothing written in the note: a line, empty. */
  isEmpty() {
    const bs = this.ed.doc.blocks;
    return bs.length === 1 && !bs[0].items.length;
  }

  /** Browser: open one of the notes kept here. */
  async openKept(id: string) {
    if (id === this.ed.file.id) return void (this.ed.showNotes = false);
    if (!(await this.leave())) return;
    let row: Awaited<ReturnType<typeof L.loadNote>>;
    try {
      row = await L.loadNote(id);
    } catch (e) {
      return this.ed.flash(`couldn't open that note: ${e}`);
    }
    if (!row) return this.ed.flash('that note is gone');
    this.ed.load(row.doc, this.keptFile(row));
    this.ed.showNotes = false;
  }

  /** A kept note as the editor's file (see NoteFile). */
  private keptFile = (r: L.NoteMeta) => ({ path: null, name: r.name, id: r.id, folder: r.folder, time: r.updated });

  /** Browser: a note, markdown or LaTeX file from disk read in as a note kept here, in `folder` (a PDF: a note of its slides). */
  async openFromDisk(folder = this.ed.file.folder ?? '') {
    if (!(await this.leave())) return;
    if (oneNote() && !(await this.okToReplace())) return;
    try {
      const [file] = await F.pickBrowserFiles(`.${F.EXT},application/json,.md,.markdown,text/markdown,.tex,.pdf,application/pdf`);
      if (!file) return;
      if (/\.pdf$/i.test(file.name)) {
        const pages = await this.readSlides(file);
        if (!pages) return;
        this.ed.load(slidesDoc(pages), { path: null, name: F.baseName(file.name), id: noteId(), folder });
      } else this.ed.load(await F.readDoc(file.name, await F.textOf(file)), { path: null, name: F.baseName(file.name), id: noteId(), folder });
      this.ed.showNotes = false;
      await this.keepInBrowser();
    } catch (e) {
      this.ed.flash(`couldn't open: ${e}`);
    }
  }

  /** Browser: rename a kept note (the open one too). */
  async renameKept(id: string, name: string) {
    name = name.trim() || 'untitled';
    const open = this.openAt(id);
    if (open) {
      open.file.name = name;
      await open.files.keepInBrowser();
    } else {
      await L.renameNote(id, name);
      if (vault.on) await vault.place(id);
    }
  }

  /** The editor a kept note is open in (this pane's, or another's), if it is. */
  private openAt = (id: string) => this.ed.ws.editors.find((e) => e.file.id === id);

  /** Where these notes are open, what was typed in them saved (before they're moved or deleted as they're kept). */
  private async saveOpen(here: (e: Editor) => boolean) {
    for (const e of this.ed.ws.editors) if (e.file.id && !e.file.path && e.dirty && here(e)) await e.files.keepInBrowser();
  }

  /** Browser: delete a kept note; deleting the open one opens the next (or a new one). */
  async deleteKept(id: string) {
    await this.saveOpen((e) => e.file.id === id);
    await L.deleteNote(id);
    if (vault.on) await vault.unplace(id);
    this.ed.flash(`note deleted; you can restore it from recently deleted in the file menu for ${this.ed.config.files.keepDeletedDays} days`);
    await this.closeDeleted([id], this.ed.file.folder);
  }

  /**
   * Browser: the notes just deleted closed where they're open; this pane's, if one is, put in
   * its place the next (or a new one, in `folder`).
   */
  private async closeDeleted(ids: string[], folder?: string) {
    const gone = new Set(ids);
    for (const p of [...this.ed.ws.panes]) {
      if (p.kind !== 'note' || p.ed === this.ed || !p.ed.file.id || !gone.has(p.ed.file.id)) continue;
      // (saved as it was deleted: not again as it's closed, which would bring it back)
      p.ed.dirty = false;
      p.ed.persistedEdits = p.ed.edits;
      await this.ed.ws.close(p.id);
    }
    if (!this.ed.file.id || !gone.has(this.ed.file.id)) return;
    // (the next note not open in a pane already)
    const next = (await L.listNotes()).find((n) => !this.ed.ws.paneWithNote({ id: n.id, path: null }, this.ed));
    const row = next ? await L.loadNote(next.id) : null;
    if (row) this.ed.load(row.doc, this.keptFile(row));
    else this.ed.load({ blocks: [block()], arrows: [], marks: [] }, { path: null, name: 'untitled', id: noteId(), folder });
    this.ed.writeBackup();
  }

  /** Browser: a new folder, kept even while it's empty. */
  async makeFolder(path: string) {
    await L.makeFolder(path);
    if (vault.on) await vault.makeFolder(path);
  }

  /** Browser: a kept note put in another folder (where it's open, it's there now too). */
  async moveKept(id: string, folder: string) {
    // (the open note saved first, so the move isn't undone by saving it after)
    if (id === this.ed.file.id) await this.keepInBrowser();
    else await this.saveOpen((e) => e.file.id === id);
    await L.moveNote(id, folder);
    if (vault.on) await vault.place(id);
    for (const e of this.ed.ws.editors) if (e.file.id === id) e.file.folder = folder;
    this.ed.flash(`moved to ${folder || 'the top folder'}`);
  }

  /**
   * Browser: \move, the folders listed in the palette, to pick one for the open note. Listed at
   * once, so what's typed next goes there; the note is kept meanwhile (if it's new), and saved
   * again as it moves.
   */
  async moveThis() {
    if (!this.ed.file.id) return;
    await Promise.all([this.keepInBrowser(), this.ed.commands.openFolders()]);
  }

  /** Browser: a folder renamed or put in another, the notes in it with it. */
  async moveFolder(from: string, to: string) {
    await L.moveFolder(from, to);
    if (vault.on) await vault.folderMoved(from, to);
    for (const e of this.ed.ws.editors) if (e.file.folder && L.within(e.file.folder, from)) e.file.folder = to + e.file.folder.slice(from.length);
  }

  /** Browser: a folder deleted with every note in it (they can be restored from recently deleted). */
  async deleteFolder(path: string) {
    await this.saveOpen((e) => !!e.file.folder && L.within(e.file.folder, path));
    const gone = await L.deleteFolder(path);
    if (vault.on) {
      for (const id of gone) await vault.unplace(id);
      await vault.folderDeleted(path);
    }
    this.ed.flash(gone.length ? `folder deleted with its ${gone.length === 1 ? 'note' : `${gone.length} notes`}; you can restore them from recently deleted for ${this.ed.config.files.keepDeletedDays} days` : 'folder deleted');
    await this.closeDeleted(gone, L.parentOf(path));
  }

  /** Browser: a recently deleted note restored, and opened (in the web version, in place of the note, which is put where it was). */
  async restoreKept(id: string) {
    if (oneNote() && !(await this.okToReplace())) return;
    await L.restoreNote(id);
    if (vault.on) await vault.place(id);
    await this.openKept(id);
    this.ed.flash('restored');
    // (not downloaded since, as far as notex knows: leaving it asks first)
    if (oneNote()) this.undownloaded = true;
  }

  /** Browser: a recently deleted note (or one never written in) gone for good. */
  async forgetKept(id: string) {
    if (vault.on) await vault.unplace(id);
    await L.forgetNote(id);
    await H.dropVersions(`note:${id}`).catch(() => {});
  }

  /** Where the note is saved, for the status bar. */
  get savedWhere(): string {
    if (this.ed.file.path) return this.ed.file.path;
    if (vault.on && this.ed.file.id) return vault.needsAllow ? `in this browser (allow “${vault.name}” to save there too)` : `in “${vault.name}”${F.isDesktop() ? '' : ' and in this browser'}`;
    if (F.isDesktop()) return 'not saved';
    return 'in this browser';
  }

  /** The note written to a file (one write at a time, so one isn't taken for another program's). */
  private writeTo(path: string, quiet = false): Promise<boolean> {
    const ed = this.ed, note = ed.note, file = ed.file;
    if (note.waiting) return Promise.resolve(false);
    // (all of it read now: another note may be open by the time it's written)
    const edits = ed.edits, text = serialize(ed.snapshot(), ed.fileParts);
    const write = async () => {
      try {
        if (file.path === path && file.time !== undefined) await this.keepChanged(path, file.time, text);
        await F.writeText(path, text);
        const time = await F.noteTime(path);
        if (file.path === path) file.time = time ?? undefined;
        if (ed.note === note && ed.file === file) {
          if (edits === ed.edits) ed.dirty = false;
          // (saved, says the backup too: one that says it isn't is written over the file at the next start)
          ed.writeBackup(true);
        }
        if (!quiet) ed.flash(`saved ${F.baseName(path)}`);
        return true;
      } catch (e) {
        ed.flash(String(e));
        return false;
      }
    };
    const next = note.writing.then(write, write);
    note.writing = next;
    return next;
  }

  /**
   * The note's file changed by another program since notex wrote or read it (`time`), and about to
   * be written over with `text`: that version kept in a file beside it, so neither is lost.
   */
  private async keepChanged(path: string, time: number, text: string) {
    const now = await F.noteTime(path);
    if (now === null || now === time) return;
    const other = await F.readText(path);
    // (written by an older version, which kept no time, and didn't save what's drawn beside the
    // text with the note: the same note, but for that, is no other version)
    if (other === text || sameNote(other, text) || (time === 0 && sameNote(other, text, false))) return;
    // (named by the app, beside it: see keep_beside)
    const copy = await F.keepBeside(path, other);
    this.ed.flash(`“${F.baseName(path)}” was also changed outside notex, so both versions are kept: the other one is “${F.baseName(copy)}”`);
  }

  /**
   * Ctrl+S: to the note's file, if it has one; else to the notes folder, which the first time
   * is asked for (where this note and every other one are saved from then on). In the browser
   * (kept here already as it's typed), the note is downloaded as a file.
   */
  async saveNote() {
    if (this.ed.file.path) return this.writeTo(this.ed.file.path);
    if (vault.on) return this.saveToFolder();
    if (vault.canPick()) return this.chooseFolder();
    return this.saveNoteAs();
  }

  /** The note written to its file in the notes folder now (the folder allowed again first, if the browser asks). */
  private async saveToFolder() {
    if (!(await vault.allow())) return this.ed.flash(`notex can't save to “${vault.name}” till you allow it`), false;
    await this.keepInBrowser();
    await vault.place(this.ed.file.id!);
    const row = await L.getRow(this.ed.file.id!);
    this.ed.flash(vault.error || `saved ${vault.name}/${row?.disk ?? ''}`);
    return !vault.error;
  }

  /**
   * The notes folder picked: the first time a note's saved, or later from the files menu (or
   * \notesfolder), which moves the notes over to the new one. This note saved there too.
   */
  async chooseFolder() {
    const first = !vault.on;
    if (first) this.ed.flash('pick a folder for your notes: this note and every other one are saved there from now on');
    try {
      if (!(await vault.choose((msg) => this.ask(msg, 'Move')))) return false;
    } catch (e) {
      this.ed.flash(`couldn't use that folder: ${e}`);
      return false;
    }
    // (on the desktop, notes are kept by notex from now on: this one first, then what's open in the other panes)
    for (const e of new Set([this.ed, ...this.ed.ws.editors])) {
      if (e.file.path) continue;
      e.file.id ??= noteId();
      if (e !== this.ed && (e.note === this.ed.note || e.files.isEmpty() || (e.file.name === 'welcome' && !e.dirty))) continue;
      await e.files.keepInBrowser();
      await vault.place(e.file.id);
    }
    this.notesChanged++;
    this.ed.flash(vault.error || (first ? `your notes are saved in “${vault.name}” now` : `your notes are in “${vault.name}” now`));
    return true;
  }

  /** A question, yes (`ok`) or no. */
  async ask(msg: string, ok: string): Promise<boolean> {
    if (F.isDesktop()) {
      const { ask } = await import('@tauri-apps/plugin-dialog');
      return ask(msg, { title: 'notex', kind: 'warning', okLabel: ok, cancelLabel: 'Cancel' });
    }
    return confirm(msg);
  }

  async saveNoteAs() {
    if (!F.isDesktop()) {
      await this.persist();
      F.downloadNote(this.ed.fileName, this.ed.snapshot(), this.ed.fileParts);
      this.undownloaded = false;
      this.ed.flash(`downloaded ${this.ed.fileName}.${F.EXT}`);
      return true;
    }
    const path = await F.chooseSavePath(this.ed.fileName);
    if (!path) return false;
    if (!(await this.writeTo(path))) return false;
    const was = this.ed.history.key();
    const time = await F.noteTime(path).catch(() => null);
    this.ed.file = { path, name: F.baseName(path), ...(time === null ? {} : { time }) };
    this.ed.writeBackup(true);
    // (its history goes with it, to the file)
    void this.ed.history.moved(was);
    return true;
  }

  /** Untitled notes with changes would be lost; ask before replacing them. */
  async okToReplace(): Promise<boolean> {
    // (the web version's one note: replaced, once it's downloaded or the user says so)
    if (oneNote()) {
      // (already said yes, as ctrl+n asks before the note's setup)
      if (this.leaving && this.leaving === this.ed.file.id) return true;
      if (this.undownloaded && !(await this.ask(`“${this.ed.shownName}” has changes you haven't downloaded (ctrl+s downloads it). The web version holds one note at a time: replace it anyway? It stays under recently deleted in the file menu for ${this.ed.config.files.keepDeletedDays} days.`, 'Replace'))) return false;
      this.leaving = this.ed.file.id;
      return true;
    }
    // (every note is kept, in the browser or the notes folder: save this one and go)
    if (usesLibrary() || this.ed.file.path) return this.leave();
    if (!this.ed.dirty) return true;
    const msg = `"${this.ed.shownName}" has unsaved changes. Discard them?`;
    if (F.isDesktop()) {
      const { ask } = await import('@tauri-apps/plugin-dialog');
      return ask(msg, { title: 'notex', kind: 'warning', okLabel: 'Discard', cancelLabel: 'Keep' });
    }
    return confirm(msg);
  }

  /** Desktop: a note file opened by its path (a recent one). */
  async openPath(path: string) {
    if (!(await this.okToReplace())) return;
    try {
      const r = await F.openPath(path);
      this.ed.load(r.doc, r.file);
    } catch (e) {
      this.ed.flash(`couldn't open ${F.baseName(path)}: ${e}`);
    }
  }

  async openNote() {
    // (in the browser, or with a notes folder: the notes kept, and files from elsewhere)
    if (oneNote()) return this.openFromDisk();
    if (usesLibrary()) return void (this.ed.showNotes = true);
    if (!(await this.okToReplace())) return;
    try {
      const r = await F.openNote();
      if (r) this.ed.load(r.doc, r.file);
    } catch (e) {
      this.ed.flash(`couldn't open: ${e}`);
    }
  }

  /**
   * A new note (in the browser, in `folder`: the open note's, unless said): what kind of note
   * asked first (see NoteSetup.svelte); `ask` false makes one as the last was (the explorer's,
   * named where it's listed).
   */
  async newNote(folder = this.ed.file.folder, ask = true) {
    // (the web version: asked whether to replace its note before choosing the next)
    if (oneNote() && !(await this.okToReplace())) return;
    if (ask) return void (this.ed.setup = { mode: 'new', folder });
    const c = this.ed.globalConfig;
    const name = presetOf(c, c.newNote.preset) ? c.newNote.preset : 'blank';
    const p = presetOf(c, name)!;
    const settings = withDetails(c, name, copySettings(p.settings) as Record<string, unknown>, longDate(new Date()));
    await this.createNote({ settings: Object.keys(settings).length ? settings : undefined, text: p.text, folder, kind: p.label });
  }

  /**
   * Make a new note: with these settings of its own, and a preset's text (its date filled in,
   * the caret where it says), a title (its first heading), or a whole note to copy.
   */
  async createNote(o: { settings?: NoteSettings; text?: string; title?: string; doc?: Doc; name?: string; folder?: string; kind?: string }) {
    const folder = o.folder ?? this.ed.file.folder;
    let text = o.text;
    const title = o.title?.trim();
    if (title) {
      // (the title in the preset's first heading, where the caret would start; else a heading of its own)
      if (text && /^#\s+\{\{\s*cursor\s*\}\}/.test(text)) text = text.replace(/\{\{\s*cursor\s*\}\}/, title.replace(/\$/g, '$$$$'));
      else text = `# ${title}\n\n${text ?? ''}`;
    }
    const t = o.doc ? { doc: o.doc, b: 0, o: 0 } : text ? fromStartText(text) : { doc: { blocks: [block()], arrows: [], marks: [] } as Doc, b: 0, o: 0 };
    const doc: Doc = { ...t.doc, ...settingsOf(o.settings as NoteSettings | undefined) };
    if (!doc.settings) delete doc.settings;
    // (the preset it's made from: “New Lecture Notes” till it has a heading)
    if (o.kind) doc.kind = o.kind;
    const name = o.name ?? 'untitled';
    const place = () => {
      if (t.b || t.o) this.ed.placeCaret(t.b, t.o);
      this.ed.touch();
    };
    // (notes kept by notex: the one being left saved as it is now, and the new one there at
    // once, so what's typed straight after ctrl+n goes into it, not into the note being left)
    if (usesLibrary() && !this.ed.file.path) {
      if (oneNote() && !(await this.okToReplace())) return;
      this.ed.writeBackup();
      const left = { doc: this.ed.snapshot(), file: { ...this.ed.file } };
      const saving = !oneNote() && (this.ed.dirty || this.leavingUnkept()) ? this.keepInBrowser() : Promise.resolve(true);
      this.saving = saving;
      const id = noteId();
      this.ed.load(doc, { path: null, name, id, folder });
      place();
      this.unkept = id;
      if (oneNote()) this.made = { id, text: serialize(this.ed.snapshot()) };
      if (await saving) return;
      // (the one left couldn't be saved: back, in a pane of its own)
      const back = this.ed.ws.newNotePane();
      back.load(left.doc, left.file);
      back.dirty = true;
      return back.flash(`“${back.shownName}” couldn't be saved, so it's still open here`);
    }
    if (!(await this.okToReplace())) return;
    this.ed.load(doc, { path: null, name, ...(usesLibrary() ? { id: noteId(), folder } : {}) });
    if (o.doc) this.ed.dirty = true;
    place();
  }

  /** A copy of this note as a new note, with other settings (\copyas: another page, another kind of note). */
  async copyAs(settings: NoteSettings | undefined) {
    const snap = structuredClone($state.snapshot(this.ed.doc)) as Doc;
    delete snap.settings;
    const base = (this.ed.file.name === 'untitled' ? titleOf(this.ed.doc) || 'note' : this.ed.file.name).replace(/\.\w+$/, '');
    await this.createNote({ doc: snap, settings, name: `${base} (copy)` });
    this.ed.flash('a copy of the note, with its new setup');
  }

  /**
   * \savepreset: this note kept as a preset for new notes, named as the note is: its setup (not
   * its details) and its text to start with (its markdown: drawings aren't in it), the caret
   * where its first heading's words were, as the built-in presets have it.
   */
  saveAsPreset() {
    const name = (this.ed.file.name === 'untitled' ? titleOf(this.ed.doc) : this.ed.file.name).replace(/\.\w+$/, '').trim() || 'mine';
    const settings = copySettings(this.ed.doc.settings ?? {}) as Record<string, unknown>;
    delete settings.details;
    const md = docToMarkdown($state.snapshot(this.ed.doc) as Doc, this.ed.numbering);
    const text = md.text.trim() ? md.text.replace(/^#[ \t]+.*$/m, '# {{cursor}}') : undefined;
    const presets = this.ed.globalConfig.presets;
    const had = name in presets;
    this.ed.updateConfig({ presets: { ...presets, [name]: { desc: describeSetup(this.ed.config), settings, ...(text ? { text } : {}) } } });
    this.ed.flash(`${had ? 'updated' : 'saved'} the preset “${name}”: new notes can start from it${md.lost ? ' (presets don’t keep drawings)' : ''}`);
  }

  /** \latex: a copy of the note saved as a LaTeX file (.tex), a whole document that compiles as it is. */
  async saveLatexCopy() {
    const { docToLatex } = await import('../export');
    const text = docToLatex($state.snapshot(this.ed.doc) as Doc, this.ed.numbering, this.ed.config, true);
    try {
      const where = await F.saveTextFile(this.ed.fileName.replace(/\.\w+$/, '') || 'note', text, { ext: 'tex', label: 'LaTeX', mime: 'application/x-tex' });
      if (where) this.ed.flash(`saved ${F.baseName(where)}`);
    } catch (e) {
      this.ed.flash(`couldn't save: ${e}`);
    }
  }

  /** \markdown: a copy of the note saved as a markdown file (drawings aren't in it: said so). */
  async saveMarkdownCopy() {
    const { text, lost } = docToMarkdown($state.snapshot(this.ed.doc) as Doc, this.ed.numbering);
    try {
      const where = await F.saveMarkdown(this.ed.fileName, text);
      if (where) this.ed.flash(`saved ${F.baseName(where)}.md${lost ? ` (without ${lost === 1 ? 'the drawing' : `the ${lost} drawings`}, since markdown can't hold them)` : ''}`);
    } catch (e) {
      this.ed.flash(`couldn't save: ${e}`);
    }
  }
}
