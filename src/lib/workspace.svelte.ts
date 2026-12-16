// The window: panes side by side, each a note being edited (an Editor of its own) or a PDF's
// pages to read, one of them active; and what all of them share: the settings for all notes,
// the panels (settings, the notes, help), the toolbar and status bar (for the active pane),
// and which way things were last done (keys or the mouse; a mouse, pen or finger).

import * as C from './config';
import * as F from './files';
import { usesLibrary, vault } from './vault.svelte';
import type { UpdateOffer } from './updates';
import { forgetPdf, keepPdf, loadPdf } from './pdfstore';
import { getRow, loadNote, titleOf } from './library';
import { Editor, dropBackupOf } from './editor.svelte';
import { block } from './model';

/** The scratchpad's pane id (its backup's key: see Workspace.scratch). */
const SCRATCH = 'scratch';
import type { Page } from './slides';

/** A pane: a note's editor, or a PDF's pages (`pdf`: where they're kept, see pdfstore.ts). */
export type Pane = { id: string; width: number } & ({ kind: 'note'; ed: Editor } | { kind: 'pdf'; name: string; pages: Page[]; pdf?: string; failed?: string });

let n = 0;
export const paneId = () => `p${Date.now().toString(36)}${(n++).toString(36)}`;

export class Workspace {
  /** The panes, left to right. */
  panes = $state<Pane[]>([]);
  /** The pane keys go to. */
  activeId = $state('');
  /** The note pane last active: what the toolbar and status bar are for while a PDF is. */
  private noteId = $state('');

  /** The settings for all notes (what's saved in the config). */
  globalConfig = $state<C.Config>(C.DEFAULT_CONFIG);
  showHelp = $state(false);
  /** The first start's setup and slides of the basics (`first`), or the slides alone (`tour`, \tour), see onboarding.ts. */
  onboarding = $state<'first' | 'tour' | null>(null);
  /** A newer build of the desktop app, offered in a corner (UpdateNotice.svelte), see updates.ts. */
  update = $state<UpdateOffer | null>(null);
  /** Asking whether to reset notex (ResetDialog.svelte), see reset.ts. */
  resetting = $state(false);
  showSettings = $state(false);
  settingsEditing = $state(false);
  /** Which page of the settings panel: the main list, or the substitutions. */
  settingsView = $state<'main' | 'subs' | 'ring'>('main');
  /** Which settings the panel shows: the app's, those for all notes, or this note's own. */
  settingsTab = $state<'app' | 'note'>('app');
  /** Settings › keys is waiting for the key to set for an action (no one else hears it). */
  capturingKey = $state<string | null>(null);
  /** Browser: the list of notes is open (ctrl+o). */
  showNotes = $state(false);
  /** Browser: the notes explorer, a tree of the folders and notes down the left (ctrl+shift+e); kept across visits. */
  showExplorer = $state(readFlag('notex.explorer'));
  /** Typing (the toolbar, and the explorer with it, fade till the mouse moves: see Toolbar). */
  quiet = $state(false);
  /** The keys are in the explorer (not the note). */
  explorerFocused = $state(false);
  /** The explorer shown or hidden (`focus`: the keys go to it as it shows). */
  toggleExplorer(focus = true) {
    this.showExplorer = !this.showExplorer;
    if (this.showExplorer && focus) this.explorerFocus++;
    try {
      localStorage.setItem('notex.explorer', this.showExplorer ? '1' : '');
    } catch {}
  }
  /** The keys out of the explorer, to the note again. */
  leaveExplorer() {
    this.explorerFocused = false;
    // (a row clicked has the focus, not the explorer itself)
    const at = document.activeElement;
    if (at instanceof HTMLElement && at.closest('.explorer')) at.blur();
  }
  /** Bumped to put the keys in the explorer. */
  explorerFocus = $state(0);
  /** The list of notes to open on the notes deleted lately (the files menu's "recently deleted"), once. */
  notesDeleted = $state(false);
  /** The list of notes opened on the notes deleted lately. */
  showDeleted() {
    this.notesDeleted = true;
    this.showNotes = true;
  }
  /** A new folder to be named in the explorer (the files menu's "new folder"), once. */
  explorerNewFolder = $state(false);
  /** A new folder, named in the explorer (shown for it). */
  newFolder() {
    if (!this.showExplorer) this.toggleExplorer(false);
    this.explorerNewFolder = true;
  }
  /** Focus mode (ctrl+shift+f, \focus): the bars hidden, and (ui.focusFade) all but the caret's paragraph faded. */
  focus = $state(false);
  /** What was used last, keys or the mouse: hints show the way that fits (keys, or what to click). */
  input = $state<'keys' | 'mouse'>('keys');
  /** What the last press was made with: a mouse, a pen, a finger (a pen or finger gets bigger handles, the ⋯ on a selection). */
  pointer = $state<'mouse' | 'pen' | 'touch'>('mouse');

  /**
   * The panes as they were left (see saveLayout), each note's from its pane's backup and each
   * PDF read again from where it's kept; the first time, one pane with the note there was.
   */
  constructor() {
    // (starts that never got going, the note open last hanging or crashing the page: the third
    // try starts with an empty note. The panes that were open are kept aside, their backups too,
    // to be opened again when asked: see reopenBefore)
    const stuck = startTries(1) > 2;
    if (stuck) keepBefore(readLayout());
    this.before = notesIn(readBefore());
    const layout = stuck ? null : readLayout();
    if (layout) {
      this.addPanes(layout);
      const active = this.panes[layout.active] ?? this.panes[0];
      this.noteId = (this.panes.find((p) => p.id === active.id && p.kind === 'note') ?? this.panes.find((p) => p.kind === 'note'))!.id;
      this.activeId = active.id;
      return;
    }
    const id = paneId();
    const ed = new Editor(this, id, stuck ? {} : { restore: 'old' });
    this.panes = [{ id, width: 1, kind: 'note', ed }];
    this.activeId = this.noteId = id;
    // (kept the new way from now on: the old backup isn't written any more)
    ed.writeBackup();
    this.saveLayout();
  }

  /** The panes of a layout put in after those there are (each note from its pane's backup, each PDF read again): those put in. */
  private addPanes(layout: Layout): Pane[] {
    const from = this.panes.length;
    for (const p of layout.panes) {
      if (p.kind === 'note') {
        // (a duplicate: the note of the pane it shares it with, which comes before it)
        const of = p.twin ? this.panes.find((q) => q.id === p.twin) : undefined;
        const ed = new Editor(this, p.id, of?.kind === 'note' ? {} : { restore: 'pane' });
        if (of?.kind === 'note') (ed.note = of.ed.note), ed.touch();
        this.panes.push({ id: p.id, width: p.width, kind: 'note', ed });
      } else this.panes.push({ id: p.id, width: p.width, kind: 'pdf', name: p.name, pages: [], pdf: p.pdf });
    }
    const added = this.panes.slice(from);
    for (const p of added) if (p.kind === 'pdf') void this.readPdf(p.id);
    return added;
  }

  /** How many notes were open before a start that gave up (see the constructor), kept to be opened again. */
  before = $state(0);

  /** The panes open before a start that gave up, opened again: in place of the empty note it started with, if nothing's been written in it. */
  async reopenBefore() {
    const layout = takeBefore();
    this.before = 0;
    if (!layout) return;
    const only = this.panes.length === 1 ? this.panes[0] : undefined;
    if (only?.kind === 'note' && only.ed.files.isEmpty() && !only.ed.dirty && !only.ed.file.path) {
      this.panes = [];
      dropBackupOf(only.id);
    } else for (const p of [...this.panes, ...layout.panes]) p.width = 1;
    const added = this.addPanes(layout);
    const first = added.find((p) => p.kind === 'note') ?? added[0];
    if (first) this.activate(first.id);
    this.saveLayout();
    // (each looked up where it's saved, as at a start: see NoteFiles.readBack)
    const eds = added.flatMap((p) => (p.kind === 'note' ? [p.ed] : []));
    await Promise.all(eds.filter((e, k) => eds.findIndex((x) => x.note === e.note) === k).map((e) => e.files.readBack()));
  }

  /** The panes open before a start that gave up, let go of (asked first: a note saved nowhere is lost). */
  async forgetBefore() {
    if (!(await this.ed.files.ask(`Forget the ${this.before === 1 ? 'note' : 'notes'} open before? One that isn’t saved anywhere is lost.`, 'Forget'))) return;
    const layout = takeBefore();
    this.before = 0;
    for (const p of layout?.panes ?? []) {
      if (p.kind === 'note') dropBackupOf(p.id);
      else if (p.pdf) void forgetPdf(p.pdf).catch(() => {});
    }
  }

  /**
   * The panes kept for next time: which there are, how wide, which is active, and where each
   * PDF is kept (each note is in its pane's backup: see Editor.writeBackup).
   */
  saveLayout() {
    try {
      // (a duplicate: the pane it shares its note with)
      const twin = (ed: Editor) => this.panes.find((q) => q.kind === 'note' && q.ed !== ed && q.ed.note === ed.note)?.id;
      const panes = this.panes.map((p, k) => {
        if (p.kind === 'pdf') return { id: p.id, width: p.width, kind: 'pdf', name: p.name, pdf: p.pdf };
        const of = twin(p.ed), first = this.panes.findIndex((q) => q.id === of) < k;
        return { id: p.id, width: p.width, kind: 'note', ...(of && first ? { twin: of } : {}) };
      });
      localStorage.setItem(LAYOUT_KEY, JSON.stringify({ active: this.panes.findIndex((p) => p.id === this.activeId), panes }));
    } catch {}
  }

  /** A PDF pane's pages read again from where its file is kept (after a reload); the pane closed if it's gone. */
  private async readPdf(id: string) {
    const p = this.panes.find((q) => q.id === id);
    if (p?.kind !== 'pdf' || !p.pdf) return void this.close(id);
    try {
      const kept = await loadPdf(p.pdf);
      // (not there any more)
      if (!kept) return void this.close(id);
      const { pdfPages } = await import('./slides');
      const pages = await pdfPages(kept.bytes);
      const now = this.panes.find((q) => q.id === id);
      if (now?.kind === 'pdf') now.pages = pages;
    } catch (e) {
      // (kept still, so it may open next time)
      const now = this.panes.find((q) => q.id === id);
      if (now?.kind === 'pdf') now.failed = String(e);
    }
  }

  get activePane(): Pane | undefined {
    return this.panes.find((p) => p.id === this.activeId);
  }

  /** The note being edited: the active pane's, or (a PDF active) the note pane last active. */
  get ed(): Editor {
    const p = this.activePane;
    if (p?.kind === 'note') return p.ed;
    const last = this.panes.find((q) => q.id === this.noteId);
    return last?.kind === 'note' ? last.ed : (this.panes.find((q) => q.kind === 'note') as Extract<Pane, { kind: 'note' }>).ed;
  }

  /**
   * The scratchpad (alt+s, Scratchpad.svelte): a note of its own over the window, for working
   * something out on the side. Not one of your notes: it's kept only as its pane's session backup
   * (under the pane id `scratch`), so it comes back as it was till it's cleared.
   */
  scratch = $state<Editor | null>(null);
  showScratch = $state(false);

  /** Where the keys (and the clipboard) go: the scratchpad while it's open, else the note being edited. */
  get keysTo(): Editor {
    return this.showScratch && this.scratch ? this.scratch : this.ed;
  }

  toggleScratch() {
    if (this.showScratch) return this.closeScratch();
    this.ed.closeMenus();
    // (nothing kept yet: an empty one, not the welcome note a pane starts with)
    this.scratch ??= new Editor(this, SCRATCH, { scratch: true, ...(localStorage.getItem(`notex.pane.${SCRATCH}.doc`) ? { restore: 'pane' as const } : {}) });
    this.showScratch = true;
    this.scratch.applyTyping();
  }

  closeScratch() {
    const s = this.scratch;
    if (!s || !this.showScratch) return;
    if (s.noteEd.note) s.noteEd.commitNote();
    s.closeMenus();
    s.writeBackup();
    this.showScratch = false;
    this.ed.applyTyping();
  }

  /** The scratchpad emptied (one undo step, so ctrl+z brings it back while it's open). */
  clearScratch() {
    const s = this.scratch;
    if (!s) return;
    s.replaceDoc({ blocks: [block()], arrows: [], marks: [] });
    s.writeBackup();
  }

  /** Nothing open in the scratchpad that esc would close first (a selection, the palette, a menu, find): esc closes the scratchpad. */
  scratchIdle(): boolean {
    const s = this.scratch;
    return !!s && s.mode === 'text' && !s.anchor && !s.find && !s.menus.menu && !s.noteEd.note;
  }

  /** Every note pane's editor. */
  get editors(): Editor[] {
    return this.panes.flatMap((p) => (p.kind === 'note' ? [p.ed] : []));
  }

  offerUpdate(o: UpdateOffer) {
    this.update = o;
  }

  /** Something said in the active note's status bar. */
  flash(msg: string) {
    this.ed.flash(msg);
  }

  /** The slides of the basics again (\tour). */
  showTour() {
    this.ed.closeMenus();
    this.onboarding = 'tour';
  }

  /** The first start over: the welcome note, to look round in (already there for someone new; a
   * note of your own, in the web version's one note, stays). */
  async toWelcome() {
    const ed = this.ed;
    if (ed.file.name === 'welcome' || ed.dirty || !ed.files.isEmpty()) return;
    await ed.openWelcome({ ask: false });
  }

  /**
   * Every open note saved now, in the notes folder too (before the app closes, or restarts into an
   * update). False: one couldn't be. (One that couldn't be put in the folder is kept by notex, and
   * goes there once it can.)
   */
  async saveAll(): Promise<boolean> {
    for (const e of this.editors) if (e.noteEd.note) e.noteEd.commitNote(), e.touch();
    const ok = await Promise.all(this.editors.map((e) => e.files.persist()));
    await vault.settled();
    return ok.every(Boolean);
  }

  /** The pane an editor is in. */
  paneOf(ed: Editor): Pane | undefined {
    return this.panes.find((p) => p.kind === 'note' && p.ed === ed);
  }

  /** Keys to this pane from now on (its typing settings in effect: they're the math editor's, shared). */
  activate(id: string) {
    const p = this.panes.find((q) => q.id === id);
    if (!p || id === this.activeId) return;
    this.activeId = id;
    if (p.kind === 'note') {
      this.noteId = id;
      p.ed.applyTyping();
    }
    this.saveLayout();
  }

  // ── panes opened, closed and moved between ──

  /** A pane put in after the active one (or before or after pane `next`), and made active. */
  private add(p: Pane, next = this.activeId, before = false) {
    const at = this.panes.findIndex((q) => q.id === next);
    // (as wide as the one it's opened beside, which gives it half its room)
    const beside = this.panes[at];
    if (beside) p.width = beside.width = beside.width / 2;
    this.panes.splice(before ? Math.max(0, at) : at + 1, 0, p);
    this.activate(p.id);
    if (p.kind === 'note') p.ed.writeBackup();
    this.saveLayout();
  }

  /** A new note pane beside the active one, with an empty note: its editor. */
  newNotePane(): Editor {
    const id = paneId();
    const ed = new Editor(this, id);
    this.add({ id, width: 1, kind: 'note', ed });
    return ed;
  }

  /** The notes open last time looked up where they're saved (see NoteFiles.readBack), as notex starts. */
  async readBack() {
    const firsts = this.editors.filter((e, k, all) => all.findIndex((x) => x.note === e.note) === k);
    await Promise.all(firsts.map((e) => e.files.readBack()));
    await this.ed.files.initLibrary();
  }

  /** The other editors showing the same note as this one (a duplicate's). */
  twinsOf(ed: Editor): Editor[] {
    return this.editors.filter((e) => e !== ed && e.note === ed.note);
  }

  /**
   * \duplicate: the active note again, in a pane beside it: another view of it, its own caret
   * and scroll, to see one part of it while writing in another. Edits in either show in both.
   */
  duplicate() {
    const from = this.ed;
    const id = paneId();
    const ed = new Editor(this, id);
    ed.note = from.note;
    ed.b = from.b;
    ed.o = Math.min(from.o, from.doc.blocks[from.b]?.items.length ?? 0);
    this.add({ id, width: 1, kind: 'note', ed });
    ed.touch();
    from.flash('opened this note in a second pane');
  }

  /**
   * Notes changed in the notes folder by another program: where they're open (and not being
   * edited), shown as they are now, the caret near where it was (one undo step back).
   * `elsewhere`: saved in another window of notex, rather than in the folder.
   */
  async reloadChanged(ids: string[], texts = new Map<string, string>(), moved: string[] = [], elsewhere = false) {
    const done = new Set<object>();
    for (const e of this.editors) {
      const row = e.file.id && moved.includes(e.file.id) ? await getRow(e.file.id) : null;
      if (row) (e.file.name = row.name), (e.file.folder = row.folder);
    }
    for (const e of this.editors) {
      if (!e.file.id || !ids.includes(e.file.id) || done.has(e.note) || e.note.waiting) continue;
      done.add(e.note);
      if (e.dirty) {
        // (edited here too, and not saved yet: its next save writes over the other version, which
        // is kept as a note of its own)
        const t = texts.get(e.file.id);
        if (t === undefined) continue;
        void vault.keepCopy(e.file.id, t);
        const now = await getRow(e.file.id);
        if (now?.doc === t) e.file.time = now.updated;
        continue;
      }
      const row = await loadNote(e.file.id).catch(() => null);
      // (this window's own, or looked at already)
      if (!row || (elsewhere && row.updated === e.file.time)) continue;
      if ((row as { deleted?: number }).deleted) {
        e.flash(`“${e.file.name}” was deleted outside notex: it's under recently deleted, and editing it here keeps it`);
        continue;
      }
      // (as it was here, among its versions)
      if (!elsewhere) await e.history.keep(false);
      if (e.dirty || e.file.id !== row.id) continue;
      const { b, o } = e;
      e.replaceDoc(row.doc, elsewhere ? 'elsewhere' : undefined);
      e.file.name = row.name;
      e.file.time = row.updated;
      e.b = Math.min(b, e.doc.blocks.length - 1);
      e.o = Math.min(o, e.doc.blocks[e.b].items.length);
      e.touch();
      e.dirty = false;
      if (!elsewhere) e.flash(`“${e.file.name}” changed outside notex: shown as it is now (ctrl+z goes back)`);
    }
  }

  /** The note called `name` in a pane of its own beside this one (one made if there's none: see Links.openNoteNamed). */
  async openNoteInPane(name: string) {
    // a note open already (by its name, as a link names it): the one being written, another view
    // of it beside; one in another pane, that pane (no pane made just to be closed again)
    const want = name.replace(/#.*$/, '').trim().toLowerCase();
    const open = this.editors.find((e) => [e.file.name, e.file.name === 'untitled' ? titleOf(e.doc) : ''].some((n) => n && n.trim().toLowerCase() === want));
    if (open === this.ed) return this.duplicate();
    if (open) return void this.activate(this.paneOf(open)!.id);
    const ed = this.newNotePane();
    await ed.links.openNoteNamed(name);
    // (it was open already: that pane is active now, and the new one isn't wanted)
    if (this.activeId !== this.paneOf(ed)?.id) this.close(this.paneOf(ed)!.id);
  }

  /**
   * A kept note (dragged from the explorer) opened by pane `at`: in a new pane to its left or
   * right, or in it (`here`). One open in a pane already: to a side, another view of it there
   * (as \duplicate makes); in a pane, that pane made active.
   */
  async openKeptBy(id: string, at: string, side: 'left' | 'right' | 'here') {
    const there = this.panes.find((p) => p.kind === 'note' && p.ed.file.id === id);
    const target = this.panes.find((p) => p.id === at);
    if (side === 'here') {
      if (there) return void this.activate(there.id);
      if (target?.kind !== 'note') return;
      this.activate(at);
      return void (await target.ed.files.openKept(id));
    }
    const pid = paneId();
    const ed = new Editor(this, pid);
    if (there?.kind === 'note') ed.note = there.ed.note;
    this.add({ id: pid, width: 1, kind: 'note', ed }, at, side === 'left');
    if (there) ed.touch();
    else await ed.files.openKept(id);
  }

  /** A PDF's pages in a pane beside the active one. */
  openPdfPane(name: string, pages: Page[], pdf?: string) {
    this.add({ id: paneId(), width: 1, kind: 'pdf', name, pages, pdf });
  }

  /** \pdfpane: a PDF (picked now) in a pane beside the note. */
  async pickPdf() {
    const [file] = await F.pickBrowserFiles('.pdf,application/pdf');
    if (file) await this.openPdfFile(file);
  }

  /** A PDF file (picked, or dropped) read, and its pages put in a pane beside the note. False: it couldn't be read. */
  async openPdfFile(file: File): Promise<boolean> {
    const ed = this.ed;
    try {
      const { pdfPages } = await import('./slides');
      const bytes = await file.arrayBuffer();
      const pages = await pdfPages(bytes.slice(0), (k, n) => n > 2 && ed.flash(`reading page ${k} of ${n}`));
      // (kept, to come back after a reload; not kept, it's still open for now)
      const pdf = await keepPdf(file.name, bytes).catch(() => undefined);
      this.openPdfPane(file.name.replace(/\.pdf$/i, ''), pages, pdf);
      ed.flash(`opened ${file.name}`);
      return true;
    } catch (e) {
      ed.flash(`couldn't read that PDF: ${e}`);
      return false;
    }
  }

  /** The pane where this note is open, if one is (`but`: not that editor's). */
  paneWithNote(file: { id?: string; path: string | null }, but?: Editor): Pane | undefined {
    return this.panes.find((p) => p.kind === 'note' && p.ed !== but && ((file.id && p.ed.file.id === file.id) || (file.path && p.ed.file.path === file.path)));
  }

  /** A pane closed (its note saved first); the last note pane stays. */
  async close(id: string) {
    const at = this.panes.findIndex((p) => p.id === id);
    const p = this.panes[at];
    if (!p || (p.kind === 'note' && this.editors.length === 1)) return false;
    // (its note saved, or on the desktop, a note not saved to a file yet: asked first)
    if (p.kind === 'note') {
      // (another view has it still: nothing to ask)
      if (this.twinsOf(p.ed).length) await p.ed.files.persist();
      else if (!(await (usesLibrary() ? p.ed.files.leave() : p.ed.files.okToReplace()))) return false;
      p.ed.dropBackup();
      // (opened again later: where it was left)
      p.ed.files.keepPlace();
    } else if (p.pdf) void forgetPdf(p.pdf).catch(() => {});
    // (the rest share the room equally)
    const next = this.panes[at + 1] ?? this.panes[at - 1];
    this.panes.splice(at, 1);
    for (const q of this.panes) q.width = 1;
    if (this.activeId === id) this.activate(next.id);
    this.saveLayout();
    return true;
  }

  /** The pane to the left (-1) or right (1) of the active one made active. */
  moveFocus(dir: -1 | 1) {
    const at = this.panes.findIndex((p) => p.id === this.activeId);
    const to = this.panes[at + dir];
    if (to) this.activate(to.id);
  }

  /** The bar between panes `k` and `k + 1` dragged by `dx` pixels (of `total`, the two panes' width). */
  resize(k: number, dx: number, total: number) {
    const a = this.panes[k], b = this.panes[k + 1];
    if (!a || !b || total <= 0) return;
    const both = a.width + b.width, most = total - 220;
    const left = Math.max(220, Math.min(most, (a.width / both) * total + dx));
    a.width = (left / total) * both;
    b.width = both - a.width;
    this.saveLayout();
  }

  async loadConfig() {
    const { config, error } = await C.loadConfig();
    this.globalConfig = config;
    for (const ed of this.editors) ed.configChanged();
    if (error) this.ed.flash(error);
  }
}

/** (localStorage) How many starts in a row haven't got going yet. */
const STARTING = 'notex.starting';
/** One more start (1), or this one is going, or left in good order (0): how many there were in a row. */
export function startTries(more: 0 | 1): number {
  try {
    if (!more) return localStorage.removeItem(STARTING), 0;
    const n = (Number(localStorage.getItem(STARTING)) || 0) + 1;
    localStorage.setItem(STARTING, String(n));
    return n;
  } catch {
    return 0;
  }
}

/** What a note dragged from the explorer carries: its id. */
export const NOTE_DRAG = 'application/x-notex-note';

/** Where the panes are kept for next time (see Workspace.saveLayout). */
const LAYOUT_KEY = 'notex.panes';
type Layout = { active: number; panes: ({ id: string; width: number; kind: 'note'; twin?: string } | { id: string; width: number; kind: 'pdf'; name: string; pdf?: string })[] };

/** The panes open before a start that gave up (see Workspace.reopenBefore). */
const BEFORE_KEY = 'notex.panes.before';
/** The panes open at a start that gave up kept aside, after any kept at one before it. */
function keepBefore(layout: Layout | null) {
  if (!layout) return;
  const was = readBefore()?.panes ?? [];
  try {
    localStorage.setItem(BEFORE_KEY, JSON.stringify({ active: 0, panes: [...was, ...layout.panes.filter((p) => !was.some((q) => q.id === p.id))] }));
  } catch {}
}
const readBefore = () => readLayout(BEFORE_KEY);
/** The panes kept aside, no longer kept. */
function takeBefore(): Layout | null {
  const l = readBefore();
  try {
    localStorage.removeItem(BEFORE_KEY);
  } catch {}
  return l;
}
const notesIn = (l: Layout | null) => l?.panes.filter((p) => p.kind === 'note' && !p.twin).length ?? 0;

/** The panes as they were left, if they were kept (and there's a note among them). */
function readLayout(key = LAYOUT_KEY): Layout | null {
  try {
    const l = JSON.parse(localStorage.getItem(key) ?? 'null') as Layout | null;
    if (!l || !Array.isArray(l.panes) || !l.panes.some((p) => p.kind === 'note')) return null;
    return l;
  } catch {
    return null;
  }
}

/** A setting kept in the browser as '1' or '' (none kept, or none to keep it in: off). */
function readFlag(key: string): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}
