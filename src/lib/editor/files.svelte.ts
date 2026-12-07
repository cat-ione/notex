// The note's file: saving as you type (to its file, or among the notes kept in the browser and
// the notes folder), opening, saving as, picking the notes folder, and importing notes into the
// browser's. Part of the Editor (see editor.svelte.ts); the file itself is ed.file.

import * as F from '../files';
import * as L from '../library';
import { unzip, zip } from '../zip';
import { pdfPages, slideBlocks, slidesDoc, type Page } from '../slides';
import { block, uid, type Doc, type NoteSettings } from '../model';
import { settingsOf } from '../format';
import { copySettings, describeSetup, presetOf, withDetails } from '../presets';
import { docToMarkdown } from '../mdfile';
import { BrowserVault, DesktopVault, noteRow, readVault, type VaultSource } from '../obsidian';
import { imageSrc } from '../images';
import { fromTemplate, longDate, templateCommand } from '../templates';
import { titleOf } from '../library';
import { oneNote, usesLibrary, vault } from '../vault.svelte';
import type { Editor } from '../editor.svelte';

/** (localStorage) The id of the web version's note while it has changes that weren't downloaded. */
const UNDOWNLOADED = 'notex.undownloaded';
/** (localStorage) Set once the web version has told of the notes an older version kept. */
const TOLD_OLD = 'notex.toldOld';
/** (localStorage) The web version's note kept aside while the tour has its own (see setAside): its id, and whether it had changes not downloaded. */
const ASIDE = 'notex.tourAside';

function aside(): { id: string; undownloaded: boolean } | null {
  try {
    return JSON.parse(localStorage.getItem(ASIDE) ?? 'null');
  } catch {
    return null;
  }
}

export class NoteFiles {
  constructor(private ed: Editor) {}

  /** Session backup (survives reloads/crashes) plus autosave to the note's file if it has one. */
  async persist() {
    // caret moves bump the version too: only write when something was edited (or the note is
    // new and not kept yet)
    const unkept = this.leavingUnkept();
    const edited = this.ed.edits !== this.ed.persistedEdits;
    if (!unkept && !edited && !(this.ed.file.path && this.ed.dirty)) return;
    this.ed.persistedEdits = this.ed.edits;
    this.ed.writeBackup();
    if (this.ed.file.path && this.ed.dirty) await this.writeTo(this.ed.file.path, true);
    // (only edits: opening a note doesn't make it the latest)
    else if (usesLibrary() && (this.ed.dirty || unkept)) await this.keepInBrowser();
    // (once it's kept, and has its id)
    if (edited && oneNote()) this.undownloaded = true;
    // a version for its history, every few minutes as it's edited
    await this.ed.history.keep();
  }

  /** Save the note among the notes kept here (and in the notes folder, if there's one), and to its own file if it has one. */
  async keepInBrowser() {
    // (all of it read now: another note may be open by the time it's written, see newNote)
    const edits = this.ed.edits;
    const doc = this.ed.snapshot();
    const id = (this.ed.file.id ??= uid());
    const parts = this.ed.fileParts;
    try {
      await L.saveNote({ id, name: this.ed.file.name, doc, folder: this.ed.file.folder }, parts);
      if (vault.on) void vault.place(id);
      if (edits === this.ed.edits) this.ed.dirty = false;
      if (this.unkept === id) this.unkept = undefined;
      this.ed.writeBackup(true);
      // (once there's a note to lose: asked once a visit, the browser answers by itself)
      if (!this.askedToKeep) (this.askedToKeep = true), void L.keepForGood();
    } catch (e) {
      this.ed.flash(`couldn't save: ${e}`);
    }
  }
  private askedToKeep = false;
  /** The note's backup was too big to keep: it's read back from the notes kept (see initLibrary). */
  fromKept = false;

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
  /** The web version's one note, being replaced: taken out of the browser once the next one is in (see loaded). */
  private leaving: string | undefined;
  /** A note put in the editor: the one it replaced, in the web version, taken out of the browser. */
  loaded() {
    const gone = this.leaving;
    this.leaving = undefined;
    if (!gone || gone === this.ed.file.id || gone === aside()?.id) return;
    this.undownloaded = false;
    // (after the one being left was written, if it was: see createNote)
    void Promise.resolve(this.saving).then(() => L.forgetNote(gone)).then(() => this.notesChanged++);
  }
  private saving: Promise<unknown> | undefined;

  /** The web version's one note, replaced by the next one put in without asking (the tour's, which nobody downloads). */
  replaceQuietly() {
    this.leaving = this.ed.file.id;
    this.undownloaded = false;
  }

  /**
   * The web version's one note, kept aside in the browser while the tour has a note of its own
   * (it holds one note), to come back when the tour ends. Not the welcome note as it came: nothing
   * of the user's, so the tour ends at a new one.
   */
  async setAside() {
    await this.persist();
    const id = this.ed.file.id;
    if (!id || !(await L.getRow(id))) return;
    try {
      localStorage.setItem(ASIDE, JSON.stringify({ id, undownloaded: this.undownloaded }));
    } catch {
      return;
    }
    this.replaceQuietly();
  }

  /** The note kept aside for the tour, back in place of the tour's (false: none, and the note is as it was). */
  async bringBack(): Promise<boolean> {
    const a = aside();
    if (!a) return false;
    const row = await L.loadNote(a.id).catch(() => null);
    if (row) {
      this.replaceQuietly();
      this.ed.load(row.doc, { path: null, name: row.name, id: row.id, folder: row.folder });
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
      const files: { name: string; text: string }[] = [];
      const dec = new TextDecoder();
      for (const f of picked) {
        if (/\.zip$/i.test(f.name)) {
          for (const e of await unzip(new Uint8Array(await f.arrayBuffer())))
            if (/\.(ntx|md|markdown)$/i.test(e.name) && !/(^|\/)(__MACOSX|\.)/.test(e.name)) files.push({ name: e.name, text: dec.decode(e.data) });
        } else files.push({ name: f.name, text: await f.text() });
      }
      if (!files.length) return this.ed.flash('no notes in that file');
      const r = await L.restoreFiles(files, F.readDoc);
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
      const path = await (await import('@tauri-apps/plugin-dialog')).open({ directory: true, multiple: false, title: 'an Obsidian vault to import' });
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

  /** Browser: pick up where the last visit left off (the open note's folder), and keep a note from before notes were kept here. */
  async initLibrary() {
    if (!usesLibrary()) return;
    try {
      // (left mid-tour, by a reload: the tour's over, and the note kept aside for it comes back)
      if (oneNote() && (await this.bringBack())) return;
      const row = this.ed.file.id ? await L.loadNote(this.ed.file.id) : null;
      if (row && this.fromKept) {
        this.fromKept = false;
        const dirty = this.ed.dirty;
        this.ed.load(row.doc, { ...this.ed.file, folder: row.folder });
        this.ed.dirty = dirty;
      } else if (row) this.ed.file.folder = row.folder;
      // (not the welcome note, or an empty one, till they're edited: nothing of the user's yet)
      else if (this.ed.dirty || (this.ed.file.name !== 'welcome' && !this.empty())) await this.keepInBrowser();
      // (the web version holds one note: those an older version kept, out of sight now, told of once)
      if (oneNote() && !localStorage.getItem(TOLD_OLD) && (await L.listNotes()).some((n) => n.id !== this.ed.file.id)) {
        localStorage.setItem(TOLD_OLD, '1');
        this.ed.flash('notes from before are still kept in this browser: \\exportnotes saves them all to a zip');
      }
    } catch {}
  }

  /** Nothing written in the note: a line, empty. */
  private empty() {
    const bs = this.ed.doc.blocks;
    return bs.length === 1 && !bs[0].items.length;
  }

  /** Browser: open one of the notes kept here. */
  async openKept(id: string) {
    if (id === this.ed.file.id) return void (this.ed.showNotes = false);
    await this.persist();
    const row = await L.loadNote(id);
    if (!row) return this.ed.flash('that note is gone');
    this.ed.load(row.doc, { path: null, name: row.name, id, folder: row.folder });
    this.ed.showNotes = false;
  }

  /** Browser: a note, markdown or LaTeX file from disk read in as a note kept here, in `folder` (a PDF: a note of its slides). */
  async openFromDisk(folder = this.ed.file.folder ?? '') {
    await this.persist();
    if (oneNote() && !(await this.okToReplace())) return;
    try {
      const [file] = await F.pickBrowserFiles(`.${F.EXT},application/json,.md,.markdown,text/markdown,.tex,.pdf,application/pdf`);
      if (!file) return;
      if (/\.pdf$/i.test(file.name)) {
        const pages = await this.readSlides(file);
        if (!pages) return;
        this.ed.load(slidesDoc(pages), { path: null, name: F.baseName(file.name), id: uid(), folder });
      } else this.ed.load(await F.readDoc(file.name, await file.text()), { path: null, name: F.baseName(file.name), id: uid(), folder });
      this.ed.showNotes = false;
      await this.keepInBrowser();
    } catch (e) {
      this.ed.flash(`couldn't open: ${e}`);
    }
  }

  /** Browser: rename a kept note (the open one too). */
  async renameKept(id: string, name: string) {
    name = name.trim() || 'untitled';
    if (id === this.ed.file.id) {
      this.ed.file.name = name;
      await this.keepInBrowser();
    } else {
      await L.renameNote(id, name);
      if (vault.on) await vault.place(id);
    }
  }

  /** Browser: delete a kept note; deleting the open one opens the next (or a new one). */
  async deleteKept(id: string) {
    await L.deleteNote(id);
    if (vault.on) await vault.unplace(id);
    this.ed.flash(`note deleted; you can restore it from recently deleted (ctrl+o) for ${this.ed.config.files.keepDeletedDays} days`);
    await this.closeDeleted([id], this.ed.file.folder);
  }

  /**
   * Browser: the notes just deleted closed where they're open; this pane's, if one is, put in
   * its place the next (or a new one, in `folder`).
   */
  private async closeDeleted(ids: string[], folder?: string) {
    const gone = new Set(ids);
    for (const p of [...this.ed.ws.panes]) if (p.kind === 'note' && p.ed !== this.ed && p.ed.file.id && gone.has(p.ed.file.id)) await this.ed.ws.close(p.id);
    if (!this.ed.file.id || !gone.has(this.ed.file.id)) return;
    // (the next note not open in a pane already)
    const next = (await L.listNotes()).find((n) => !this.ed.ws.paneWithNote({ id: n.id, path: null }, this.ed));
    const row = next ? await L.loadNote(next.id) : null;
    if (row) this.ed.load(row.doc, { path: null, name: row.name, id: row.id, folder: row.folder });
    else this.ed.load({ blocks: [block()], arrows: [], marks: [] }, { path: null, name: 'untitled', id: uid(), folder });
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
    await L.moveNote(id, folder);
    if (vault.on) await vault.place(id);
    for (const e of this.ed.ws.editors) if (e.file.id === id) e.file.folder = folder;
    this.ed.flash(`moved to ${folder || 'the top folder'}`);
  }

  /** Browser: \move, the folders listed in the palette, to pick one for the open note (kept first, if it's new). */
  async moveThis() {
    if (!this.ed.file.id) return;
    await this.keepInBrowser();
    await this.ed.commands.openFolders();
  }

  /** Browser: a folder renamed or put in another, the notes in it with it. */
  async moveFolder(from: string, to: string) {
    await L.moveFolder(from, to);
    if (vault.on) await vault.folderMoved(from, to);
    for (const e of this.ed.ws.editors) if (e.file.folder && L.within(e.file.folder, from)) e.file.folder = to + e.file.folder.slice(from.length);
  }

  /** Browser: a folder deleted with every note in it (they can be restored from recently deleted). */
  async deleteFolder(path: string) {
    const gone = await L.deleteFolder(path);
    if (vault.on) {
      for (const id of gone) await vault.unplace(id);
      await vault.folderDeleted(path);
    }
    this.ed.flash(gone.length ? `folder deleted with its ${gone.length === 1 ? 'note' : `${gone.length} notes`}; you can restore them from recently deleted for ${this.ed.config.files.keepDeletedDays} days` : 'folder deleted');
    await this.closeDeleted(gone, L.parentOf(path));
  }

  /** Browser: a recently deleted note restored, and opened. */
  async restoreKept(id: string) {
    await L.restoreNote(id);
    if (vault.on) await vault.place(id);
    await this.openKept(id);
    this.ed.flash('restored');
  }

  /** Browser: a recently deleted note (or one never written in) gone for good. */
  async forgetKept(id: string) {
    if (vault.on) await vault.unplace(id);
    await L.forgetNote(id);
  }

  /** Where the note is saved, for the status bar. */
  get savedWhere(): string {
    if (this.ed.file.path) return this.ed.file.path;
    if (vault.on && this.ed.file.id) return vault.needsAllow ? `in this browser (allow “${vault.name}” to save there too)` : `in “${vault.name}”${F.isDesktop() ? '' : ' and in this browser'}`;
    if (F.isDesktop()) return 'not saved';
    return 'in this browser';
  }

  private async writeTo(path: string, quiet = false) {
    const edits = this.ed.edits;
    try {
      await F.writeNote(path, this.ed.snapshot(), this.ed.fileParts);
      if (edits === this.ed.edits) this.ed.dirty = false;
      if (!quiet) this.ed.flash(`saved ${F.baseName(path)}`);
      return true;
    } catch (e) {
      this.ed.flash(String(e));
      return false;
    }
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
    // (on the desktop, notes are kept by notex from now on: this one first)
    if (!this.ed.file.path) {
      this.ed.file.id ??= uid();
      await this.keepInBrowser();
      await vault.place(this.ed.file.id);
    }
    this.notesChanged++;
    this.ed.flash(vault.error || (first ? `your notes are saved in “${vault.name}” now` : `your notes are in “${vault.name}” now`));
    return true;
  }

  /** A question, yes (`ok`) or no. */
  private async ask(msg: string, ok: string): Promise<boolean> {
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
    this.ed.file = { path, name: F.baseName(path) };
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
      if (this.undownloaded && !(await this.ask(`“${this.ed.shownName}” has changes you haven't downloaded (ctrl+s downloads it). The web version holds one note at a time: replace it anyway?`, 'Replace'))) return false;
      this.leaving = this.ed.file.id;
      return true;
    }
    // (every note is kept, in the browser or the notes folder: save this one and go)
    if (usesLibrary() && !this.ed.file.path) return await this.persist(), true;
    if (!this.ed.dirty || this.ed.file.path) return true;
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
      this.ed.load(await F.readNote(path), { path, name: F.baseName(path) });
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
      if (r) this.ed.load(r.doc, { path: r.path, name: r.name });
    } catch (e) {
      this.ed.flash(`couldn't open: ${e}`);
    }
  }

  /**
   * A new note (in the browser, in `folder`: the open note's, unless said): what kind of note
   * asked first (see NoteSetup.svelte), unless the settings say to make one as the last was.
   */
  async newNote(folder = this.ed.file.folder, ask = this.ed.globalConfig.newNote.ask) {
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
   * Make a new note: with these settings of its own, and a template's text (its date filled in,
   * the caret where it says), a title (its first heading), or a whole note to copy.
   */
  async createNote(o: { settings?: NoteSettings; text?: string; title?: string; doc?: Doc; name?: string; folder?: string; kind?: string }) {
    const folder = o.folder ?? this.ed.file.folder;
    let text = o.text;
    const title = o.title?.trim();
    if (title) {
      // (the title in the template's first heading, where the caret would start; else a heading of its own)
      if (text && /^#\s+\{\{\s*cursor\s*\}\}/.test(text)) text = text.replace(/\{\{\s*cursor\s*\}\}/, title.replace(/\$/g, '$$$$'));
      else text = `# ${title}\n\n${text ?? ''}`;
    }
    const t = o.doc ? { doc: o.doc, b: 0, o: 0 } : text ? fromTemplate(text) : { doc: { blocks: [block()], arrows: [], marks: [] } as Doc, b: 0, o: 0 };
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
      const saving = (this.saving = !oneNote() && (this.ed.dirty || this.leavingUnkept()) ? this.keepInBrowser() : Promise.resolve());
      this.ed.load(doc, { path: null, name, id: uid(), folder });
      place();
      this.unkept = this.ed.file.id;
      return void (await saving);
    }
    if (!(await this.okToReplace())) return;
    this.ed.load(doc, { path: null, name, ...(usesLibrary() ? { id: uid(), folder } : {}) });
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

  /** \savepreset: this note's setup kept as a preset for new notes, named as the note is (not its text, nor its details). */
  saveAsPreset() {
    const name = (this.ed.file.name === 'untitled' ? titleOf(this.ed.doc) : this.ed.file.name).replace(/\.\w+$/, '').trim() || 'mine';
    const settings = copySettings(this.ed.doc.settings ?? {}) as Record<string, unknown>;
    delete settings.details;
    const presets = this.ed.globalConfig.presets;
    const had = name in presets;
    this.ed.updateConfig({ presets: { ...presets, [name]: { desc: describeSetup(this.ed.config), settings } } });
    this.ed.flash(`${had ? 'updated' : 'saved'} the preset “${name}”: new notes can start from it`);
  }

  /** \latex: a copy of the note saved as a LaTeX file (.tex). */
  async saveLatexCopy() {
    const { docToLatex } = await import('../export');
    const text = docToLatex($state.snapshot(this.ed.doc) as Doc, this.ed.numbering, this.ed.config);
    try {
      const where = await F.saveTextFile(this.ed.fileName.replace(/\.\w+$/, '') || 'note', text, { ext: 'tex', label: 'LaTeX', mime: 'application/x-tex' });
      if (where) this.ed.flash(`saved ${F.baseName(where)}`);
    } catch (e) {
      this.ed.flash(`couldn't save: ${e}`);
    }
  }

  /** A new note from a template (\newlecture): today's date in it, the caret where the template says. */
  async newFromTemplate(name: string) {
    const text = this.ed.config.templates[name];
    if (text === undefined || !(await this.okToReplace())) return;
    const t = fromTemplate(text);
    this.ed.load(t.doc, { path: null, name: 'untitled', ...(usesLibrary() ? { id: uid(), folder: this.ed.file.folder } : {}) });
    this.ed.placeCaret(t.b, t.o);
    this.ed.touch();
  }

  /** \savetemplate: this note as a template, named as the note is (its markdown: drawings aren't in it). */
  saveAsTemplate() {
    const name = (this.ed.file.name === 'untitled' ? titleOf(this.ed.doc) : this.ed.file.name).replace(/\.\w+$/, '').trim() || 'mine';
    const { text, lost } = docToMarkdown($state.snapshot(this.ed.doc) as Doc, this.ed.numbering);
    const had = name in this.ed.globalConfig.templates;
    this.ed.updateConfig({ templates: { ...this.ed.globalConfig.templates, [name]: text } });
    this.ed.flash(`${had ? 'updated' : 'saved'} the template “${name}”; \\${templateCommand(name)} starts a new note from it${lost ? ' (templates don’t keep drawings)' : ''}`);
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
