// Editor state and keyboard/mouse handling.
//
// Editing works like an ordinary editor: there is always a live caret, the
// mouse places it, Shift extends a selection, Ctrl+C/X/V work. Extra modes
// only exist for focused tasks:
//   text    — the default: typing prose; `$` starts inline math, `\` opens commands
//   math    — structural math editing inside one math item
//   pick    — choosing an arrow endpoint (arrow keys, or click)
//   style   — adjusting the arrow just drawn / selected
//   hint    — jump labels; type a label to jump (transient)
//   palette — command palette (transient)
//   label   — typing an arrow label (transient)
//
// Areas with much code of their own are parts in ./editor/ (tables, find, drawings, the
// right-click menu, a drawing's note, layout, the file, paper, the palette), each holding
// the editor as the Sketcher does.

import { tick, untrack } from 'svelte';
import type { ArrowGeo } from './arrows';
import { lineIds, sideBrace, type MarkGeo } from './marks';
import { BLANK, BOLD, CITE, CODE, FOOT, HIGHLIGHT, ITALIC, LINK, MARK, STRIKE, SUB, SUP, UNDER, closesFence, contentsBlock, contentsKind, fenceOf, headingOf, headingText, linesBlock, pageBreakBlock, parseInline, ruleBlock, tableCaptionOf, unnumberedOf } from './markdown';
import { rawInk, serialize, settingsOf, withMarkdown, type FileParts } from './format';
import { welcomeDoc } from './welcome';
import * as F from './files';
import { keepsNotes, usesLibrary } from './vault.svelte';
import * as L from './library';
import * as C from './config';
import { inkRects, measure, union, type Rect, byLine, fromDOM } from './geom';
import * as M from './math/edit';
import { label, relabel, resolve, type KeyCtx, type Said } from './keymap';
import type { MCursor, MSelRange } from './math/latex';
import { Sketcher } from './sketch/sketcher.svelte';
import type { Workspace } from './workspace.svelte';
import { Palette } from './editor/palette.svelte';
import { Paper } from './editor/paper.svelte';
import { NoteFiles } from './editor/files.svelte';
import { PageLayout } from './editor/layout.svelte';
import { NoteTyping } from './editor/notes.svelte';
import { GraphEditing } from './editor/graph.svelte';
import { NoteHistory } from './editor/history.svelte';
import { PointerInput } from './editor/mouse.svelte';
import { MathTyping } from './editor/math.svelte';
import { Menus } from './editor/menus.svelte';
import { Drawings } from './editor/drawings.svelte';
import { Finder } from './editor/find.svelte';
import { Links } from './editor/links.svelte';
import { Sections } from './editor/sections.svelte';
import { Study } from './editor/study.svelte';
import { Clipboard } from './editor/clipboard.svelte';
import { References } from './editor/refs.svelte';
import { Tables } from './editor/tables.svelte';
import { blockElements } from './tables';
import { Formatting } from './editor/formatting.svelte';
import { NoteImages } from './editor/images.svelte';
import { ScreenReader } from './editor/reader.svelte';
import { Citations } from './editor/cites.svelte';
import { Sheets } from './editor/sheets.svelte';
import { Tips } from './editor/tips.svelte';
import { Ring } from './editor/ring.svelte';
import { Lists } from './editor/lists.svelte';
import { Typing } from './editor/typing.svelte';
import { Spell } from './editor/spell.svelte';
import { InkList, type Placed } from './sketch/shapes';
import { rememberRecent } from './recent';
import { block, chars, cmd, isFigure, math, plainCopy, OWN_COUNT, noteId, type Attach, type Char, type Block, type Mark, type MarkKind, type BlockKind, type Doc, type Id, type Item, type MathItem, type MRow, spliceItems, appendItems, editItems, charWith, ItemList, itemList } from './model';
import { GIVEN, headingNumbers, isTableCaption, numberLabels, type Numbering } from './numbering';
import { EXPLORER_LEAVES, EXPLORER_STAYS, KEEP_BROWSER, MD_PAIRS, NOTE_B, PAIRS, STORAGE_KEY, ZOOM_MAX, ZOOM_MIN, cmpPos, keyName, plainText, readZoom, type Hint, type Loc, type Mode, type NoteFile, type PaletteCtx, type PaletteItem, type Pos, type Reveal, type Snap, type Spacer } from './editor/shared';

export * from './editor/shared';

/**
 * A note being edited: its text, its file, whether it's saved, its undo and redo, and what's
 * remembered of its blocks (their snapshots, ids, counts). An Editor's own, or shared by two
 * (a pane and its duplicate: see Workspace.duplicate), each with its own caret and page.
 */
export class NoteDoc {
  doc = $state<Doc>({ blocks: [block()], arrows: [], marks: [] });
  /** The note: its file (desktop), or its place among the notes kept in the browser (`id`). */
  file = $state<NoteFile>({ path: null, name: 'untitled' });
  /**
   * What the note is called: its name, or for an untitled one its first line, else New and the
   * preset it was made from (New Lecture Notes).
   */
  get shownName(): string {
    return this.file.name === 'untitled' ? this.title || 'untitled' : this.file.name;
  }
  /** What its text calls it (see titleOf), worked out again only when the line that names it changes. */
  title = $derived(L.titleOf(this.doc));
  /** That as a file's name: without the characters a file's name can't have. */
  get fileName(): string {
    return this.shownName.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'untitled';
  }
  dirty = $state(false);
  edits = 0;
  undoStack: Snap[] = [];
  redoStack: Snap[] = [];
  lastKind = '';
  lastTime = 0;
  /** The last snapshot of each live block, reused while the block is unchanged. */
  blockSnaps = new WeakMap<Block, Block>();
  /** Every id inside a live block (items and math nodes), until the block is edited. */
  idSets = new WeakMap<Block, Set<Id>>();
  /** Per-snapshot JSON, for autosave. */
  blockJSON = new WeakMap<Block, string>();
  /** Per-snapshot parts of the file, for autosave (see FileParts). */
  fileParts: FileParts = new WeakMap();
  /** Word / formula counts of a live block, until it is edited. */
  blockCounts = new WeakMap<Block, { words: number; maths: number }>();
  persistedEdits = -1;
  /**
   * Open last time, and not looked up yet where it's saved (see NoteFiles.readBack), so nothing
   * is saved over that till then. `read`: there's nothing of it here (no backup of it was kept);
   * `check`: its backup is here, which may be older than its file.
   */
  waiting: 'read' | 'check' | null = null;
  /** Its looking up where it's saved, while it's waiting (see NoteFiles.readBack). */
  reading: Promise<void> | null = null;
  /** Writes to its file, one at a time. */
  writing: Promise<unknown> = Promise.resolve();
  /** Id → the block it was last seen in. */
  idHome = new Map<Id, Block>();
  homeScanned = -1;
  /** Bumped by every edit, in whichever editor; and that editor (the others follow it: see Editor.followTwin). */
  changed = $state(0);
  changedBy: object | null = null;
}

export class Editor {
  /** The note: this editor's own, or shared with a duplicate (see NoteDoc). What follows reads it. */
  note = $state.raw(new NoteDoc());
  get doc(): Doc { return this.note.doc; }
  set doc(v: Doc) {
    // (each block's items a list of the note's own, see items.svelte.ts)
    for (const b of v.blocks) b.items = itemList(b.items);
    this.note.doc = v.ink ? { ...v, ink: InkList.keep(v.ink) } : v;
  }
  get file(): NoteFile { return this.note.file; }
  set file(v: NoteFile) { this.note.file = v; }
  get shownName(): string { return this.note.shownName; }
  get fileName(): string { return this.note.fileName; }
  get dirty(): boolean { return this.note.dirty; }
  set dirty(v: boolean) { this.note.dirty = v; }
  get edits(): number { return this.note.edits; }
  set edits(v: number) { this.note.edits = v; }
  private get undoStack(): Snap[] { return this.note.undoStack; }
  private set undoStack(v: Snap[]) { this.note.undoStack = v; }
  private get redoStack(): Snap[] { return this.note.redoStack; }
  private set redoStack(v: Snap[]) { this.note.redoStack = v; }
  get lastKind(): string { return this.note.lastKind; }
  set lastKind(v: string) { this.note.lastKind = v; }
  private get lastTime(): number { return this.note.lastTime; }
  private set lastTime(v: number) { this.note.lastTime = v; }
  private get blockSnaps(): WeakMap<Block, Block> { return this.note.blockSnaps; }
  private get idSets(): WeakMap<Block, Set<Id>> { return this.note.idSets; }
  private get blockJSON(): WeakMap<Block, string> { return this.note.blockJSON; }
  get fileParts(): FileParts { return this.note.fileParts; }
  private get blockCounts(): WeakMap<Block, { words: number; maths: number }> { return this.note.blockCounts; }
  get persistedEdits(): number { return this.note.persistedEdits; }
  set persistedEdits(v: number) { this.note.persistedEdits = v; }
  private get idHome(): Map<Id, Block> { return this.note.idHome; }
  private get homeScanned(): number { return this.note.homeScanned; }
  private set homeScanned(v: number) { this.note.homeScanned = v; }
  /** Drawing and diagramming (in a diagram block, or on top of the note). */
  sketch: Sketcher = new Sketcher(this);
  /** Its parts (see ./editor/): each holds the editor, as the Sketcher does. */
  tables = new Tables(this);
  finder = new Finder(this);
  links = new Links(this);
  sections = new Sections(this);
  study = new Study(this);
  clipboard = new Clipboard(this);
  refs = new References(this);
  drawings = new Drawings(this);
  menus = new Menus(this);
  formatting = new Formatting(this);
  images = new NoteImages(this);
  noteEd = new NoteTyping(this);
  graphEd = new GraphEditing(this);
  history = new NoteHistory(this);
  mouse = new PointerInput(this);
  mathEd = new MathTyping(this);
  pageLayout = new PageLayout(this);
  files = new NoteFiles(this);
  paper = new Paper(this);
  commands = new Palette(this);
  reader = new ScreenReader(this);
  cites = new Citations(this);
  sheets = new Sheets(this);
  tips = new Tips(this);
  ring = new Ring(this);
  lists = new Lists(this);
  typing = new Typing(this);
  spell = new Spell(this);
  mode = $state<Mode>('text');
  /** Block index and item offset of the text caret (0..items.length). */
  b = $state(0);
  o = $state(0);
  /** Selection anchor; the selection spans anchor..caret. */
  anchor = $state<Pos | null>(null);
  /**
   * Ordered selection range, or null when nothing is selected. Derived, so that
   * while nothing is selected it stays null as the caret moves and the per-character
   * `isSelected` checks don't all re-run on every keystroke.
   */
  selection = $derived.by((): { s: Pos; e: Pos } | null => {
    const a = this.anchor;
    if (!a || (a.b === this.b && a.o === this.o)) return null;
    const c = { b: this.b, o: this.o };
    return cmpPos(a, c) < 0 ? { s: a, e: c } : { s: c, e: a };
  });
  /** Math cursor (valid in math mode; the math item is items[o]). */
  mc = $state<MCursor>({ path: [], off: 0 });

  /** `draw` is the drawing menu (Ctrl+D), available from text and math. */
  /** The palette open: what for, what's typed, which is chosen; for notes, the notes listed, and (`open`) whether picking one opens it rather than linking to it. */
  /** (`at`: the caret in what's typed; `mark`: the other end of a selection in it, or null) */
  palette = $state<{ ctx: PaletteCtx; query: string; sel: number; at: number; mark: number | null; notes?: PaletteItem[]; open?: boolean | 'pane'; sizeFor?: { letters: string; name: string } } | null>(null);
  /** Choosing a target: for an arrow (two phases) or a mark (one). */
  pick = $state<{ phase: 'from' | 'to'; loc: Loc; from?: Loc; purpose: 'arrow' | MarkKind; edit?: { id: Id; end: 'from' | 'to' | 'at' } } | null>(null);
  styling = $state<Id | null>(null);
  hints = $state<{ list: Hint[]; typed: string } | null>(null);
  /** The label being typed for the selected drawing: caret offset and selection anchor. */
  label = $state<{ text: string; at: number; anchor: number | null } | null>(null);
  message = $state('');
  /** The settings in use: those for all notes, with what this note sets for itself over them. */
  config = $derived.by(() => {
    const c = C.forNote(this.globalConfig, this.doc?.settings);
    // (focus mode: the bars out of sight, their settings as they were)
    return this.focus ? { ...c, ui: { ...c.ui, toolbar: false, statusBar: false } } : c;
  });
  /**
   * Each citation's number by its key ([@rudin] shown as [1]): worked out again after an edit,
   * from the paragraphs with a citation in them.
   */
  citeNumbers = $derived.by(() => {
    void this.version;
    return untrack(() => this.cites.numbers());
  });

  /** The note's file (path is null for unsaved notes or in the browser). */

  /** Where the palette opens when it isn't at the caret (the toolbar's draw button); page coordinates. */
  paletteAt = $state.raw<Rect | null>(null);

  /** Bumped on every mutation so layout-dependent overlays recompute. */
  version = $state(0);

  // Layout results (page-relative), recomputed after each render.
  caret = $state<{ r: Rect; shape: 'bar' | 'math' } | null>(null);
  /** The text selection as rectangles, one per line (page-relative). */
  selRects = $state.raw<Rect[]>([]);
  /** Find (Ctrl+F): what's searched for and which match is current (see findMatches). */
  /** Find (Ctrl+F): what's searched for, the current match; `replace`: with a replace field (Ctrl+H). */
  find = $state<{ q: string; i: number; replace?: boolean; with?: string } | null>(null);
  /** The matches drawn on the page (page coordinates), the current one marked. */
  findRects = $state.raw<{ r: Rect; cur: boolean }[]>([]);
  /** Words spelled wrong, underlined (page coordinates). */
  spellRects = $state.raw<Rect[]>([]);
  /** The frame around the formula being edited (page coordinates). */
  mathFrame = $state.raw<Rect | null>(null);
  pickRects = $state<{ cur: Rect | null; from: Rect | null }>({ cur: null, from: null });
  // (raw: replaced wholesale on every layout, so deep proxies would be pure overhead)
  arrowGeos = $state.raw<Record<Id, ArrowGeo>>({});
  markGeos = $state.raw<Record<Id, MarkGeo>>({});
  /**
   * Room made for drawings, per item: how far (px) the invisible spacer after a
   * character / inline formula is raised (above) or lowered (below), or the
   * padding (px) of a display formula.
   */
  spacers = $state<Record<Id, Spacer>>({});
  /**
   * The same room as a plain object, for reading it all: the page looks up every
   * character in `spacers`, and the reactive object then keeps a key for each of them,
   * which listing its keys walks every time. Changed only through setRoom.
   */
  room: Record<Id, Spacer> = {};
  setRoom(next: Record<Id, Spacer>) {
    // (the items room is made after, or taken away from: drawn afresh)
    const keys = new Set<Id>();
    for (const k of Object.keys(this.room)) if (!(k in next)) delete this.spacers[k], keys.add(k);
    for (const [k, v] of Object.entries(next)) {
      const cur = this.room[k];
      if (!cur) keys.add(k);
      // (a copy: the page's object keeps its values apart from the one it was given)
      if (!cur || cur.above !== v.above || cur.below !== v.below) this.spacers[k] = { ...v };
    }
    this.room = next;
    if (!keys.size) return;
    this.roomKeys++;
    // (and the blocks they're in, which draw their characters afresh: only those)
    for (const blk of this.doc.blocks) if (blk.items.some((it) => keys.has(it.id))) this.roomRev[blk.id] = (this.roomRev[blk.id] ?? 0) + 1;
  }
  /** Bumped when room is first made after an item, or taken away (the item is drawn afresh). */
  roomKeys = $state(0);
  /** The same, by block: bumped for a block when room is made after one of its items or taken away. */
  roomRev = $state<Record<Id, number>>({});
  spacerPasses = 0;
  spacerVersion = -1;
  /** A layout waiting for blocks to be drawn (see makeRoom). */
  drawQueued = false;
  /** Text selection captured when a command was run from the palette. */
  cmdSel: { s: Pos; e: Pos } | null = null;
  /** Where to go back to after a drawing started from inside a formula. */
  drawReturn: { b: number; o: number; mc: MCursor } | null = null;

  page: HTMLElement | null = null;
  /** Setting up a note (NoteSetup.svelte): a new one (in `folder`), this one's setup, or a copy of it with another. */
  setup = $state<{ mode: 'new' | 'edit' | 'copy'; folder?: string } | null>(null);

  prevMode: Mode = 'text';
  pending = '';
  goalX: number | null = null;
  private msgTimer: ReturnType<typeof setTimeout> | undefined;
  dragging = false;

  // ── what all panes share: kept by the workspace (see workspace.svelte.ts) ──

  get globalConfig() { return this.ws.globalConfig; }
  /** Where the keys are now, for the keys you set (keymap.ts): the text, a formula, drawing, a drawing selected. */
  get keyCtx(): KeyCtx {
    switch (this.mode) {
      case 'text': case 'math': case 'sketch': case 'style': return this.mode;
      default: return 'other';
    }
  }
  /** One of the app's own keys as it's shown now: the key you set for its action, if you did. */
  keyShown(k: string, ctx: KeyCtx = this.keyCtx): string {
    return label(k, ctx, this.globalConfig.keys.bound);
  }
  /** Text naming the app's own keys (a hint, a tooltip, the help), said with yours (see relabel). */
  keysSaid(text: string, ctx: KeyCtx | 'all' = this.keyCtx, as: Said = 'prose'): string {
    return relabel(text, ctx, this.globalConfig.keys.bound, this.globalConfig.keys.drag, as);
  }
  set globalConfig(c: C.Config) { this.ws.globalConfig = c; }
  get showHelp() { return this.ws.showHelp; }
  set showHelp(v: boolean) { this.ws.showHelp = v; }
  get showSettings() { return this.ws.showSettings; }
  set showSettings(v: boolean) { this.ws.showSettings = v; }
  get settingsEditing() { return this.ws.settingsEditing; }
  set settingsEditing(v: boolean) { this.ws.settingsEditing = v; }
  get settingsView() { return this.ws.settingsView; }
  set settingsView(v: 'main' | 'subs' | 'ring') { this.ws.settingsView = v; }
  get settingsTab() { return this.ws.settingsTab; }
  set settingsTab(v: 'app' | 'note') { this.ws.settingsTab = v; }
  get showNotes() { return this.ws.showNotes; }
  set showNotes(v: boolean) { this.ws.showNotes = v; }
  get focus() { return this.ws.focus; }
  set focus(v: boolean) { this.ws.focus = v; }
  get input() { return this.ws.input; }
  set input(v: 'keys' | 'mouse') { this.ws.input = v; }
  get pointer() { return this.ws.pointer; }
  set pointer(v: 'mouse' | 'pen' | 'touch') { this.ws.pointer = v; }

  /**
   * An editor for pane `pane` of the workspace. `restore`: with the note it had open last
   * time, from the pane's backup (`pane`) or, the first time after panes came in, the one
   * backup there was then (`old`); else an empty note.
   */
  /** The scratchpad's editor (see Workspace.scratch): not one of your notes, kept only as its backup. */
  readonly scratch: boolean;

  constructor(
    readonly ws: Workspace,
    readonly paneId: string,
    opts: { restore?: 'pane' | 'old'; scratch?: true } = {},
  ) {
    this.scratch = !!opts.scratch;
    if (!opts.restore) {
      this.file = opts.scratch ? { path: null, name: 'scratchpad' } : { path: null, name: 'untitled', ...(usesLibrary() ? { id: noteId() } : {}) };
      this.derive(0, Infinity);
      return;
    }
    try {
      const [docKey, fileKey] = opts.restore === 'pane' ? [`${this.backupKey}.doc`, `${this.backupKey}.file`] : [STORAGE_KEY, 'notex.file'];
      const saved = localStorage.getItem(docKey);
      const j = JSON.parse(localStorage.getItem(fileKey) ?? 'null') as (NoteFile & { dirty?: boolean }) | null;
      if (saved) {
        const { inkFrom, ...d } = JSON.parse(saved);
        this.doc = withMarkdown({ marks: [], ...d, ...(d.ink ? { ink: rawInk({ ink: d.ink, inkFrom }) } : {}) });
      }
      // (no backup of it, too big for one: read from its file or the notes kept, see readBack; till
      // then the empty note here must not be saved as it)
      else if (j?.path || j?.id) this.note.waiting = 'read';
      // (nothing saved: the welcome note; or with ?blank, as the browser tests start, an empty one)
      else if (!/[?&]blank\b/.test(location.search)) (this.doc = welcomeDoc()), (this.file.name = 'welcome');
      this.derive(0, Infinity);
      this.sections.showOutline = localStorage.getItem('notex.outline') === '1';
      if (j) {
        // (a file whose time wasn't kept, by an older version: 0, so it's looked at again)
        this.file = { path: j.path ?? null, name: j.name ?? 'untitled', ...(j.id ? { id: j.id } : {}), ...(j.folder ? { folder: j.folder } : {}), ...(j.path ? { time: j.time ?? 0 } : j.time !== undefined ? { time: j.time } : {}) };
        // (from a version that didn't save what's drawn beside text with the note: here is the only
        // copy of it, so it's saved)
        const lines = new Set(this.doc.blocks.map((b) => b.id));
        this.dirty = !!j.dirty || (!!saved && j.time === undefined && !!this.doc.ink?.some((s) => !lines.has(s.at)));
        if (saved && (j.path || j.id)) this.note.waiting = 'check';
      }
    } catch {
      this.note.waiting = null;
      this.file = { path: null, name: 'untitled' };
      this.doc = welcomeDoc();
      this.derive(0, Infinity);
    }
  }

  // ───────────────────────── helpers ─────────────────────────

  get blk(): Block {
    return this.noteEd.blockAt(this.b);
  }
  get mathItem(): MathItem | null {
    const it = this.blk?.items[this.o];
    return it?.t === 'm' ? it : null;
  }

  touch() {
    // tables kept whole, whatever the action was (keys, the mouse, paste, undo)
    this.tables.tidyTables();
    // what's drawn on a block that went: on the one before it
    this.sketch.tidy(this.blockIndex);
    if (this.doc.ink?.length) this.blockIndex = new Map(this.doc.blocks.map((b, i) => [b.id, i]));
    // a selection's other end, still on the page (an edit may have taken text from under it)
    const a = this.anchor, ab = a && this.doc.blocks[a.b];
    if (a && a.b !== NOTE_B && (!ab || a.o > ab.items.length)) this.anchor = ab ? { b: a.b, o: ab.items.length } : null;
    // caret moves leave the blocks as they were: keep their snapshots
    const edited = this.edits !== this.touchedEdits;
    if (edited) {
      this.touchedEdits = this.edits;
      this.markDirty();
      this.derive();
      // (numbers may have moved: references say what they point at now)
      this.refs.relabelRefs();
      // (another view of this note: it follows)
      this.note.changedBy = this;
      this.note.changed++;
    } else if (this.frame) this.frame = { rects: new Map(), ink: new Map() };
    // the caret out of folded sections
    if (this.b !== NOTE_B && this.doc.blocks[this.b]) this.sections.keepOutOfFolds(this.lastB), this.study.keepOut(this.lastB, edited);
    this.lastB = this.b;
    // what shows of the markdown: set once an action is done (not followed live through
    // every write to the text, which would wake every character on the page each time)
    const rv = this.computeReveal(), old = this.reveal;
    const same = rv === old || (!!rv && !!old && rv.b === old.b && rv.hang === old.hang && rv.code?.first === old.code?.first && rv.code?.last === old.code?.last && rv.shown.size === old.shown.size && [...rv.shown].every((o) => old.shown.has(o)));
    if (!same) this.reveal = rv;
    if (this.b !== NOTE_B) this.caretBlock = this.doc.blocks[this.b]?.id ?? null;
    this.version++;
  }

  /** The caret's line, by id: where it stays when the note is edited in another view of it. */
  private caretBlock: Id | null = null;

  /**
   * The note edited in another view of it (a duplicate's pane): this one shows it as it is now,
   * its caret on the same line (wherever that went), as far along it as there's room.
   */
  followTwin() {
    if (this.note.changedBy === this || !this.doc.blocks.length) return;
    const at = this.caretBlock ? this.doc.blocks.findIndex((blk) => blk.id === this.caretBlock) : -1;
    if (this.b !== NOTE_B) {
      this.b = at >= 0 ? at : Math.min(this.b, this.doc.blocks.length - 1);
      this.o = Math.min(this.o, this.doc.blocks[this.b].items.length);
    }
    if (this.mode === 'math') {
      // (in a fraction that went: in what it was in)
      const mc = this.caretIn(this.blk.items[this.o], this.mc);
      if (!mc) this.setMode('text');
      else if (mc.path.length < this.mc.path.length || mc.off < this.mc.off) (this.msel = null), (this.mc = mc);
    }
    // (what changed is derived already, by the view it was edited in)
    this.touchedEdits = this.edits;
    this.touch();
  }
  private touchedEdits = 0;
  /** The caret's block after the last action (to tell which way it went into a fold). */
  private lastB = 0;
  /** Where each block was at the last action (for drawings on a block that's gone since). */
  private blockIndex = new Map<Id, number>();

  // ── snapshots (shared between undo states, autosave and lookups) ──

  /**
   * Forget the snapshots of the blocks around the caret and the selection anchor:
   * edits only ever happen there. Called before edits (checkpoint) and after every
   * action that edited (touch).
   */
  markDirty() {
    const blocks = this.doc.blocks;
    for (const b of [this.b - 1, this.b, this.b + 1, this.anchor ? this.anchor.b : -1]) {
      const blk = blocks[b];
      if (blk) {
        this.blockSnaps.delete(blk);
        this.idSets.delete(blk);
        this.blockCounts.delete(blk);
      }
    }
    if (this.frame) this.frame = { rects: new Map(), ink: new Map() };
  }

  /** The block's cached snapshot, if it has one (what it holds now: any change forgets it). */
  cachedSnap(blk: Block): Block | undefined {
    return this.blockSnaps.get(blk);
  }

  /** A plain snapshot of a block, shared while the block doesn't change. */
  private snapBlock(blk: Block): Block {
    let snap = this.blockSnaps.get(blk);
    // (a changed length always means a change, as a safety net)
    if (!snap || snap.items.length !== blk.items.length) {
      snap = plainCopy(blk);
      this.blockSnaps.set(blk, snap);
    }
    return snap;
  }

  /**
   * Fill the snapshot cache a few blocks at a time while the app is idle, so the
   * first edit of a freshly opened long note doesn't have to copy all of it.
   */
  private warmSnapshots() {
    const doc = this.doc;
    let i = 0;
    // idle callbacks get the whole idle period (up to ~50ms); timers as a fallback
    const later = (f: (d?: IdleDeadline) => void) =>
      typeof requestIdleCallback === 'function' ? requestIdleCallback(f, { timeout: 500 }) : setTimeout(f, 30);
    const step = (deadline?: IdleDeadline) => {
      if (this.doc !== doc) return;
      const end = performance.now() + Math.max(8, deadline?.timeRemaining() ?? 8);
      while (i < doc.blocks.length && performance.now() < end) this.snapBlock(doc.blocks[i++]);
      if (i < doc.blocks.length) later(step);
      else this.backupSoon();
    };
    later(step);
  }

  /** Write the session backup when the snapshots are warm. */
  private backupSoon() {
    this.writeBackup();
  }

  /** Where this pane's session backup is kept (its note and file: see writeBackup). */
  get backupKey() {
    return `notex.pane.${this.paneId}`;
  }

  /**
   * The session backup, which a reload or a crash comes back to: the note as it is and its
   * file (`fileOnly`: just the file, the note being as it was), under the pane's own keys.
   */
  writeBackup(fileOnly = false) {
    // (nothing here yet to back up: see NoteDoc.waiting)
    if (this.note.waiting === 'read') return;
    try {
      const doc = fileOnly ? null : this.docJSON(this.snapshot()), file = JSON.stringify({ ...this.file, dirty: this.dirty });
      // (every view of the note: they're saved as one, whichever is saved)
      for (const ed of [this, ...this.ws.twinsOf(this)]) {
        if (doc !== null) {
          try {
            localStorage.setItem(`${ed.backupKey}.doc`, doc);
          } catch {
            // (too big for the browser's room for it, as with large images: no backup rather
            // than an older one; the note is read back from where it's saved, see files.readBack)
            localStorage.removeItem(`${ed.backupKey}.doc`);
            // (saved nowhere, the desktop app with no notes folder: the backup is all there is of it)
            if (F.isDesktop() && !usesLibrary() && !this.file.path) void L.setMeta(ed.backupKey, serialize(this.snapshot(), this.fileParts)).catch(() => {});
          }
        }
        localStorage.setItem(`${ed.backupKey}.file`, file);
      }
    } catch {}
  }

  /** The session backup gone (the pane closed). */
  dropBackup() {
    dropBackupOf(this.paneId);
  }

  /** A plain snapshot of the document; unchanged blocks are shared with earlier snapshots. */
  snapshot(): Doc {
    return {
      blocks: this.doc.blocks.map((b) => this.snapBlock(b)),
      arrows: plainCopy(this.doc.arrows),
      marks: plainCopy(this.doc.marks),
      ...(this.doc.ink?.length ? { ink: this.doc.ink } : {}),
      ...settingsOf(this.doc.settings),
      ...(this.doc.kind ? { kind: this.doc.kind } : {}),
    };
  }

  /** Every id in a block (its items and math nodes). */
  itemIds(blk: Block): Set<Id> {
    return this.idsOf(blk);
  }

  private idsOf(blk: Block): Set<Id> {
    let ids = this.idSets.get(blk);
    // (a changed length always means a change, as a safety net)
    if (!ids || (ids as Set<Id> & { n?: number }).n !== blk.items.length) {
      // a cached snapshot is quickest to walk; else read the live block (cheaper than copying it)
      const cached = this.blockSnaps.get(blk);
      const snap = cached && cached.items.length === blk.items.length ? cached : blk;
      ids = new Set([snap.id]);
      const walk = (row: MRow) => {
        for (const n of row) {
          ids!.add(n.id);
          if (n.k === 'cmd') n.slots.forEach(walk);
        }
      };
      for (const it of snap.items) {
        ids.add(it.id);
        if (it.t === 'm') walk(it.root);
      }
      (ids as Set<Id> & { n?: number }).n = blk.items.length;
      this.idSets.set(blk, ids);
    }
    return ids;
  }

  /** Words, formulas and drawings in the document (cheap: counted per unchanged block once). */
  counts() {
    let words = 0, maths = 0;
    for (const blk of this.doc.blocks) {
      let c = this.blockCounts.get(blk);
      if (!c) {
        c = { words: 0, maths: 0 };
        let inWord = false;
        for (const it of blk.items) {
          if (it.t === 'm') (c.maths++, (inWord = false));
          else if (/\s/.test(it.ch)) inWord = false;
          else if (!inWord) (c.words++, (inWord = true));
        }
        this.blockCounts.set(blk, c);
      }
      words += c.words;
      maths += c.maths;
    }
    return { words, maths, drawings: this.doc.arrows.length + this.doc.marks.length };
  }

  /** What's drawn on the note, as JSON (the same list is the same drawings: see InkList). */
  private inkJSON: { ink: Placed[]; json: string } | undefined;

  /** The document as JSON (the in-memory form), built from cached per-block JSON. */
  docJSON(d: Doc): string {
    const parts = d.blocks.map((b) => {
      let j = this.blockJSON.get(b);
      if (j === undefined) this.blockJSON.set(b, (j = JSON.stringify(b)));
      return j;
    });
    // (placed from the text's edge: see rawInk)
    if (d.ink !== this.inkJSON?.ink) this.inkJSON = d.ink && { ink: d.ink, json: JSON.stringify(d.ink) };
    const ink = d.ink?.length ? `,"ink":${this.inkJSON!.json},"inkFrom":"text"` : '';
    const settings = d.settings ? `,"settings":${JSON.stringify(d.settings)}` : '';
    const kind = d.kind ? `,"kind":${JSON.stringify(d.kind)}` : '';
    return `{"blocks":[${parts.join(',')}],"arrows":${JSON.stringify(d.arrows)},"marks":${JSON.stringify(d.marks)}${ink}${settings}${kind}}`;
  }

  // ── tips (see editor/tips.svelte.ts) ──

  tip(id: string, text: string, after = 1) {
    this.tips.show(id, text, after);
  }
  tipLater(id: string, text: string, after = 1) {
    this.tips.later(id, text, after);
  }
  learned(id: string) {
    this.tips.learned(id);
  }

  flash(msg: string) {
    this.tips.text = '';
    this.message = msg;
    clearTimeout(this.msgTimer);
    this.msgTimer = setTimeout(() => (this.message = ''), 3500);
  }

  // ── zoom: the page bigger or smaller (ctrl+wheel, a pinch, ctrl+= / ctrl+- / ctrl+0) ──

  /** How much bigger the page is shown, on this device (text, page, images, diagrams, drawings). */
  private zoomLevel = $state(readZoom());
  /** The zoom as shown (printing: none). */
  get zoom(): number {
    return this.paper.printing ? 1 : this.zoomLevel;
  }

  /**
   * Zoom to `z`, keeping the point at `at` (a pointer, the middle of a pinch) where it is on
   * the screen; without one, the caret's line.
   */
  setZoom(z: number, at?: { clientX: number; clientY: number }) {
    z = Math.round(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z)) * 100) / 100;
    const old = this.zoomLevel;
    if (z === old) return;
    const sc = this.page?.parentElement;
    const view = sc?.getBoundingClientRect();
    // the point's place in the page, as a share of the page's height (which scales with the zoom)
    const y = at?.clientY ?? (this.caret ? (this.page?.getBoundingClientRect().top ?? 0) + this.caret.r.y : (view?.top ?? 0));
    const before = sc && view ? { off: y - view.top, at: sc.scrollTop + y - view.top, h: sc.scrollHeight } : null;
    this.zoomLevel = z;
    try {
      localStorage.setItem('notex.zoom', String(z));
    } catch {}
    this.flash(`zoom ${Math.round(z * 100)}%`);
    // once laid out at the new size: the same place under the point
    requestAnimationFrame(() => {
      if (sc && before) sc.scrollTop = (before.at * sc.scrollHeight) / Math.max(1, before.h) - before.off;
    });
  }

  /** A pinch going on: the page shown `k` times as big round where it started (not laid out again till it ends). */
  pinchPreview(k: number, at: { x: number; y: number }) {
    const page = this.page;
    if (!page) return;
    const z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, this.zoomLevel * k)) / this.zoomLevel;
    if (!page.style.transform) {
      const o = page.getBoundingClientRect();
      page.style.transformOrigin = `${at.x - o.left}px ${at.y - o.top}px`;
    }
    page.style.transform = `scale(${z})`;
  }

  /** A pinch done: the zoom it came to. */
  pinchEnd(k: number, at: { x: number; y: number }) {
    const page = this.page;
    if (page) (page.style.transform = ''), (page.style.transformOrigin = '');
    if (Math.abs(k - 1) > 0.02) this.setZoom(this.zoomLevel * k, { clientX: at.x, clientY: at.y });
  }

  /** The note replaced by another version of it (one restored from its history): one undo step. */
  replaceDoc(doc: Doc, kind = 'restore') {
    if (this.noteEd.note) this.noteEd.commitNote();
    // (followed from another window as it's typed there: one step for all of it)
    if (kind === 'restore' || this.lastKind !== kind) this.checkpoint(kind);
    this.showDoc(doc);
  }

  /** The note as it's saved, put in place of what's here (no undo step of its own). */
  showDoc(doc: Doc) {
    const { dropped: _, ...rest } = doc as Doc & { dropped?: string[] };
    this.doc = rest;
    this.derive(0, Infinity);
    this.b = 0;
    this.o = 0;
    this.anchor = null;
    this.pick = null;
    this.styling = null;
    this.sketch.exit();
    this.setMode('text');
    this.touch();
  }

  /** A note put in this editor, in place of the one it had. False: it's open in another pane, which is made active instead. */
  load(doc: Doc, file: NoteFile): boolean {
    // (a note opened from the scratchpad: in the window's pane, the scratchpad closed)
    if (this.scratch) return this.ws.closeScratch(), this.ws.ed.load(doc, file);
    const there = this.ws.paneWithNote(file, this);
    if (there) {
      this.ws.activate(there.id);
      return false;
    }
    // (a drawing's note still being typed: kept with the note being left, see NoteFiles.leave)
    if (this.noteEd.note) this.noteEd.commitNote();
    // (where the caret was in the note being left, for when it's opened again)
    this.files.keepPlace();
    // (a note shared with another view: that one keeps it, this one gets one of its own)
    if (this.ws.twinsOf(this).length) this.note = new NoteDoc();
    // (the note being left: a version of it kept, as it is)
    void this.history.keep(false);
    // (a file read in, LaTeX: what it left out said once it's open)
    const { dropped, ...rest } = doc as Doc & { dropped?: string[] };
    if (dropped?.length) setTimeout(() => this.flash(`opened without the ${dropped.join(' and ')} (notes can't hold them)`));
    this.doc = rest;
    this.derive(0, Infinity);
    this.file = file;
    this.note.waiting = null;
    this.files.loaded();
    // (for the files menu's recent notes)
    rememberRecent({ ...(file.id ? { id: file.id } : file.path ? { path: file.path } : {}), name: file.name }, this.config.files.recent);
    this.dirty = false;
    // nothing to autosave until it's edited; the session backup is written when idle
    this.persistedEdits = this.edits;
    this.warmSnapshots();
    this.undoStack = [];
    this.redoStack = [];
    this.b = 0;
    this.o = 0;
    this.lastB = 0;
    this.anchor = null;
    this.pick = null;
    this.styling = null;
    this.sketch.exit();
    this.setMode('text');
    this.files.backToPlace();
    return true;
  }

  checkpoint(kind = 'edit') {
    if (this.noteEd.note) return this.noteEd.noteCheckpoint(kind);
    this.pushUndo(kind);
  }

  /** The undo step last made, taken back: nothing it was for happened (see GraphEditing.close). */
  dropCheckpoint() {
    this.undoStack.pop();
    this.lastKind = '';
  }

  private pushUndo(kind: string) {
    this.drawings.followLines();
    this.drawings.followCells();
    // an edit follows: lookups made before it may not hold afterwards
    if (this.frame) this.frame.blockOfs = undefined;
    this.dirty = true;
    this.edits++;
    const now = Date.now();
    if (kind === 'type' && this.lastKind === 'type' && now - this.lastTime < 1000) {
      this.lastTime = now;
      return;
    }
    this.lastKind = kind;
    this.lastTime = now;
    this.markDirty();
    this.undoStack.push({ doc: this.snapshot(), b: this.b, o: this.o, ...this.caretInMath() });
    if (this.undoStack.length > 500) this.undoStack.shift();
    this.redoStack = [];
  }

  /** Where the caret is in a formula, for an undo step (none: it isn't in one). */
  private caretInMath(): { mc?: MCursor } {
    return this.mode === 'math' && this.mathItem ? { mc: { path: this.mc.path.map((st) => ({ ...st })), off: this.mc.off } } : {};
  }

  /**
   * A caret kept with an undo step, in the formula as it is now: its path as far as the formula
   * still has it, its place clamped to that row (null: the formula isn't one).
   */
  private caretIn(item: Item | undefined, mc: MCursor): MCursor | null {
    if (item?.t !== 'm') return null;
    const path: MCursor['path'] = [];
    let row = item.root;
    for (const st of mc.path) {
      const node = row[st.i];
      if (node?.k !== 'cmd' || !node.slots[st.s]) break;
      path.push({ ...st });
      row = node.slots[st.s];
    }
    return { path, off: path.length === mc.path.length ? Math.min(mc.off, row.length) : row.length };
  }

  private restore(from: Snap[], to: Snap[], what: string) {
    const s = from.pop();
    if (!s) return this.flash(`nothing to ${what}`);
    const before = this.snapshot();
    to.push({ doc: before, b: this.b, o: this.o, what: s.what, ...this.caretInMath() });
    // Keep the live blocks that are unchanged (same snapshot) so they don't re-render;
    // only the blocks that differ are replaced (by copies: snapshots stay pristine).
    const live = new Map<Block, Block>();
    for (const blk of this.doc.blocks) {
      const snap = this.blockSnaps.get(blk);
      if (snap) live.set(snap, blk);
    }
    this.doc.blocks = s.doc.blocks.map((sb) => live.get(sb) ?? Object.assign(structuredClone(sb) as Block, { items: itemList(sb.items) }));
    this.doc.arrows = structuredClone(s.doc.arrows);
    this.doc.marks = structuredClone(s.doc.marks);
    this.doc.ink = s.doc.ink;
    this.doc.settings = s.doc.settings ? { ...s.doc.settings } : undefined;
    this.doc.blocks.forEach((blk, i) => this.blockSnaps.set(blk, s.doc.blocks[i]));
    this.b = Math.min(s.b, this.doc.blocks.length - 1);
    this.o = Math.min(s.o, this.blk.items.length);
    this.anchor = null;
    this.lastKind = '';
    this.dirty = true;
    this.edits++;
    // (while drawing, undo keeps drawing; what's selected may be gone; typing in a formula, the
    // caret back where it was in it)
    const mc = s.mc && this.mode !== 'sketch' ? this.caretIn(this.blk.items[this.o], s.mc) : null;
    if (this.mode === 'sketch' && this.sketch.gone) this.sketch.exit();
    else if (this.mode === 'sketch') this.sketch.sel = this.sketch.sel.filter((id) => this.sketch.shapes().some((x) => x.id === id));
    else if (mc) {
      this.msel = null;
      this.mc = mc;
      if (this.mode !== 'math') this.setMode('math');
    } else this.setMode('text');
    this.touch();
    this.tellUndo(what === 'redo', before, s.doc, s.what);
  }

  /** What an undo (or a redo) just did, shown a moment when it may not be seen (see tellUndo). */
  undoNote = $state<{ text: string; redo: boolean; n: number } | null>(null);
  private undoNoteTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Say what an undo or redo changed when it may not show on the page: a note's own setting, a
   * change in a folded section, or one out of view. (A change in plain sight needs no words.)
   */
  private tellUndo(redo: boolean, before: Doc, after: Doc, what?: string) {
    const say = (text: string) => {
      this.undoNote = { text, redo, n: (this.undoNote?.n ?? 0) + 1 };
      clearTimeout(this.undoNoteTimer);
      this.undoNoteTimer = setTimeout(() => (this.undoNote = null), 3500);
    };
    if (what) return say(what);
    const settings = C.settingChanges(before.settings, after.settings);
    if (settings.length) return say(`this note’s ${settings.join(', ')}`);
    // the lines it changed (one that didn't is mostly the same snapshot, shared; else the same as it)
    const was = new Map(before.blocks.map((blk) => [blk.id, blk]));
    const same = (blk: Block) => {
      const w = was.get(blk.id);
      return w === blk || (!!w && JSON.stringify(w) === JSON.stringify(blk));
    };
    const changed = after.blocks.flatMap((blk, i) => (same(blk) ? [] : [i]));
    if (!changed.length) return;
    if (changed.every((i) => this.sections.folded[i])) {
      let h = changed[0];
      while (h > 0 && (this.sections.folded[h] || !this.doc.blocks[h].fold)) h--;
      const title = headingText(this.doc.blocks[h].items);
      return say(`a change in a folded section${title ? `: ${title}` : ''}`);
    }
    // out of view, once the page shows what it's undone to
    requestAnimationFrame(() => {
      const page = this.page, scroller = page?.parentElement;
      if (!page || !scroller) return;
      const view = scroller.getBoundingClientRect();
      const rects = changed.map((i) => page.querySelector(`[data-bid="${after.blocks[i].id}"]`)?.getBoundingClientRect()).filter((r) => !!r);
      if (!rects.length || rects.some((r) => r.bottom > view.top && r.top < view.bottom)) return;
      say(`a change ${rects[0].bottom <= view.top ? 'above' : 'below'}, out of view (line ${changed[0] + 1})`);
    });
  }
  undo = () => this.typing.takeBackNow(false) || (this.noteEd.note ? this.noteEd.noteUndo(-1) : this.restore(this.undoStack, this.redoStack, 'undo'));
  redo = () => (this.noteEd.note ? this.noteEd.noteUndo(1) : this.restore(this.redoStack, this.undoStack, 'redo'));

  setMode(m: Mode) {
    if (m !== 'hint' && m !== 'palette') this.prevMode = m;
    if ((m === 'text' || m === 'math') && m !== this.mode) this.message = '';
    if (m !== 'palette' && (m !== 'math' || this.mode !== 'math')) this.msel = null;
    this.mode = m;
    this.touch();
  }

  /**
   * The element for an id (a block, item or math node). Within a layout pass or an
   * input handler, lookups go through per-block maps built on first use, so a long
   * note isn't scanned for every id; `b` is the block, when the caller knows it.
   */
  el(id: Id, b?: number): Element | null {
    if (!this.page) return null;
    if (!this.frame) return this.page.querySelector(`[data-nx="${id}"]`);
    return this.els(id, b)[0] ?? null;
  }

  private els(id: Id, b?: number): Element[] {
    if (this.noteEd.note && (b === NOTE_B || b === undefined)) {
      const found = [...(this.noteEd.noteRoot()?.querySelectorAll(`[data-nx="${id}"]`) ?? [])];
      if (found.length || b === NOTE_B) return found;
    }
    const bi = b ?? this.blockOf(id);
    return bi < 0 ? [] : (this.blockMap(bi).get(id) ?? []);
  }

  blockEl(bi: number): Element | undefined {
    const f = this.frame!;
    // (children, not a ':scope > .block' query: that still walks every descendant; a table's rows in it)
    f.blockEls ??= blockElements(this.page!);
    return f.blockEls[bi];
  }

  /** Elements of one block by id (and its spacers / probes / end-of-line marker by key). */
  blockMap(bi: number): Map<string, Element[]> {
    const f = this.frame!;
    f.byBlock ??= new Map();
    let m = f.byBlock.get(bi);
    if (!m) {
      m = new Map();
      const root = this.blockEl(bi);
      if (root) {
        const add = (key: string, e: Element) => {
          const list = m!.get(key);
          if (list) list.push(e);
          else m!.set(key, [e]);
        };
        add((root as HTMLElement).dataset.nx!, root);
        for (const e of root.querySelectorAll('[data-nx], .nx-sp, .eol')) {
          const d = (e as HTMLElement).dataset;
          const key = d.nx ?? (d.pt ? `pt:${d.pt}` : d.pb ? `pb:${d.pb}` : d.sp ? `sp:${d.sp}` : d.eol ? 'eol' : null);
          if (key) add(key, e);
        }
      }
      f.byBlock.set(bi, m);
    }
    return m;
  }

  /** Index of the block containing an id (-1 if none). */
  blockOf(id: Id): number {
    const f = this.frame!;
    f.blockOfs ??= new Map();
    let bi = f.blockOfs.get(id);
    if (bi === undefined) f.blockOfs.set(id, (bi = this.findBlock(id)));
    return bi;
  }

  private findBlock(id: Id): number {
    const f = this.frame!;
    // most lookups are around the caret: try those blocks first
    for (const bi of [this.b, this.b - 1, this.b + 1]) {
      const blk = this.doc.blocks[bi];
      if (blk && this.idsOf(blk).has(id)) return bi;
    }
    f.blockIdx ??= new Map(this.doc.blocks.map((blk, bi) => [blk, bi]));
    // then the block the id was last seen in (kept across layouts, checked on use)
    const home = this.idHome.get(id);
    if (home) {
      const bi = f.blockIdx.get(home);
      if (bi !== undefined && this.idsOf(home).has(id)) return bi;
    }
    // unknown or moved: index the whole note again, at most once per edit
    if (this.homeScanned !== this.edits || this.homeDoc !== this.doc) {
      this.homeScanned = this.edits;
      this.homeDoc = this.doc;
      this.idHome.clear();
      for (const blk of this.doc.blocks) for (const x of this.idsOf(blk)) this.idHome.set(x, blk);
      return this.findBlock(id);
    }
    return -1;
  }
  private homeDoc: Doc | null = null;

  /** Run `fn` with per-block lookups (input handlers: the DOM doesn't change while they run). */
  withFrame<T>(fn: () => T): T {
    if (this.frame) return fn();
    this.frame = { rects: new Map(), ink: new Map() };
    try {
      return fn();
    } finally {
      this.frame = null;
    }
  }

  /** A line spacer or probe of an anchor item ('pt' | 'pb' | 'sp', with `<id>` or `<id>-<side>`). */
  spEl(kind: 'pt' | 'pb' | 'sp', anchor: Id, side?: string): Element | null {
    const key = `${kind}:${anchor}${side ? `-${side}` : ''}`;
    const bi = this.blockOf(anchor);
    return bi < 0 ? null : (this.blockMap(bi).get(key)?.[0] ?? null);
  }

  /** Measurements shared within one layout pass (the DOM doesn't change during it). */
  frame: {
    rects: Map<string, Rect[]>;
    ink: Map<Element, Rect[]>;
    blockEls?: Element[];
    floats?: Rect[];
    lines?: Map<Element, { lines: Rect[]; extras: Rect[] }>;
    byBlock?: Map<number, Map<string, Element[]>>;
    blockIdx?: Map<Block, number>;
    marks?: Mark[];
    /** blockOf answers */
    blockOfs?: Map<Id, number>;
  } | null = null;

  /** Plain copies of the marks being laid out in this pass (see layoutFrame). */
  get fMarks(): Mark[] {
    return this.frame?.marks ?? this.doc.marks;
  }
  /** Ink of each block relative to the block, kept while the block's size and text are unchanged. */
  private inkCache = new WeakMap<Element, { sig: string; rel: Rect[] }>();
  /** Bumped when fonts load (glyphs move without the text changing). */
  fontEpoch = 0;

  /** Ink boxes of a block (viewport coords), measured once per layout pass. */
  blockInk(el: Element): Rect[] {
    let r = this.frame?.ink.get(el);
    if (!r) {
      const box = el.getBoundingClientRect();
      const sig = this.inkSig(el, box);
      const hit = this.inkCache.get(el);
      if (hit && hit.sig === sig) r = hit.rel.map((q) => ({ ...q, x: q.x + box.left, y: q.y + box.top }));
      else {
        r = inkRects(el);
        this.inkCache.set(el, { sig, rel: r.map((q) => ({ ...q, x: q.x - box.left, y: q.y - box.top })) });
      }
      this.frame?.ink.set(el, r);
    }
    return r;
  }

  /**
   * What a block's ink depends on: its size, its text, the fonts (loaded, and its own: a theme
   * changes it without loading one, its lines often keeping their size), and the pictures its
   * text wraps round.
   */
  private inkSig(el: Element, box: DOMRect): string {
    const round = this.floats().filter((r) => r.y < box.bottom && r.y + r.h > box.top).map((r) => [r.x - box.left, r.y - box.top, r.w, r.h].map(Math.round).join());
    const cs = getComputedStyle(el);
    return `${Math.round(box.width)}x${Math.round(box.height)}|${this.fontEpoch}|${cs.font}|${cs.letterSpacing}|${round.join()}|${el.textContent}`;
  }

  /** The pictures text wraps round (viewport coordinates, with the space kept beside them). */
  floats(): Rect[] {
    const f = this.frame;
    if (f?.floats) return f.floats;
    const rs = [...this.page!.children].filter((e) => e.hasAttribute('data-float')).map((e) => fromDOM(e.getBoundingClientRect()));
    if (f) f.floats = rs;
    return rs;
  }

  private lineCache = new WeakMap<Element, { sig: string; lines: Rect[]; extras: Rect[] }>();
  /** A block's text line by line, one box each, and what else is on its lines: a formula's number, a proof's ∎, a fold's count (viewport coordinates). */
  blockLines(el: Element): { lines: Rect[]; extras: Rect[] } {
    const done = this.frame?.lines?.get(el);
    if (done) return done;
    const box = el.getBoundingClientRect(), sig = this.inkSig(el, box);
    const by = (rs: Rect[], k: 1 | -1) => rs.map((q) => ({ ...q, x: q.x + k * box.left, y: q.y + k * box.top }));
    let hit = this.lineCache.get(el);
    if (hit?.sig !== sig) {
      const extras = [...el.querySelectorAll('.eqn, .qed, .foldinfo')].map((e) => fromDOM(e.getBoundingClientRect())).filter((r) => r.w);
      const off = (r: Rect) => extras.some((x) => r.x >= x.x - 1 && r.x + r.w <= x.x + x.w + 1 && r.y + r.h / 2 >= x.y && r.y + r.h / 2 <= x.y + x.h);
      // (the end of line's marker is ink with no width, on a line of its own under a display formula)
      const ink = this.blockInk(el).filter((r) => r.w > 0.5 && !off(r));
      this.lineCache.set(el, (hit = { sig, lines: by(byLine(ink), -1), extras: by(extras, -1) }));
    }
    const r = { lines: by(hit.lines, 1), extras: by(hit.extras, 1) };
    if (this.frame) (this.frame.lines ??= new Map()).set(el, r);
    return r;
  }

  rectsOfIds(ids: Id[]): Rect[] {
    const key = ids.join(' ');
    const hit = this.frame?.rects.get(key);
    if (hit) return hit;
    const rs: Rect[] = [];
    for (const id of ids)
      (this.frame ? this.els(id) : (this.page?.querySelectorAll(`[data-nx="${id}"]`) ?? [])).forEach((e) => {
        if (!e.getClientRects().length) return; // (a hidden marker)
        const m = measure(e);
        if (m) rs.push(m);
      });
    this.frame?.rects.set(key, rs);
    return rs;
  }

  rectOfIds(ids: Id[]): Rect | null {
    return union(this.rectsOfIds(ids));
  }

  /** Viewport rect of the caret stop before item `o` of block `b` (or end of block). */
  stopRect(b: number, o: number): DOMRect | null {
    const e = this.pageLayout.stopEl(b, o);
    // (a hidden marker: no place on the page)
    return e && e.getClientRects().length ? e.getBoundingClientRect() : null;
  }

  // ───────────────────────── selection ─────────────────────────

  isSelected(b: number, o: number): boolean {
    const r = this.selection;
    if (!r) return false;
    const p = { b, o };
    return cmpPos(p, r.s) >= 0 && cmpPos(p, r.e) < 0;
  }

  /** Move the caret, extending the selection when `extend` is set. */
  moveTo(p: Pos, extend: boolean) {
    if (extend) this.anchor ??= { b: this.b, o: this.o };
    else this.anchor = null;
    this.b = p.b;
    this.o = p.o;
  }

  selectedItems(): Item[][] {
    const r = this.selection;
    if (!r) return [];
    const out: Item[][] = [];
    for (let b = r.s.b; b <= r.e.b; b++) {
      const items = this.noteEd.blockAt(b).items;
      out.push(items.slice(b === r.s.b ? r.s.o : 0, b === r.e.b ? r.e.o : items.length));
    }
    return out;
  }

  /** The selection deleted to put something in its place, as an undo step of its own (none selected: none). */
  replaceSelection() {
    if (!this.selection) return;
    this.checkpoint();
    this.deleteSelection();
  }

  /** Delete the selection (if any). Returns whether something was deleted. */
  deleteSelection(): boolean {
    const r = this.selection;
    const cells = this.tables.cellSelection;
    this.anchor = null;
    if (!r) return false;
    if (this.tables.clearCells(r, cells)) return true;
    const first = this.noteEd.blockAt(r.s.b);
    const last = this.noteEd.blockAt(r.e.b);
    // whole lines, from a line's start to another's: that one stays as it is
    if (r.e.b > r.s.b && !r.s.o && !r.e.o && last.items.length) {
      this.spliceBlocks(r.s.b, r.e.b - r.s.b);
      this.b = r.s.b;
      this.o = 0;
      return true;
    }
    const tail = last.items.slice(r.e.o);
    spliceItems(first, r.s.o, Infinity, tail);
    if (r.e.b > r.s.b) this.spliceBlocks(r.s.b + 1, r.e.b - r.s.b);
    this.b = r.s.b;
    this.o = r.s.o;
    return true;
  }

  /**
   * Lines taken out and put in, as one change: `splice` on the note's own list tells everything
   * that reads it about each line after, one by one, which takes a while in a long note.
   */
  spliceBlocks(at: number, gone: number, ...put: Block[]) {
    const blocks = [...this.doc.blocks];
    blocks.splice(at, gone, ...put);
    this.doc.blocks = blocks;
  }

  selectAll() {
    const last = this.doc.blocks.length - 1;
    this.anchor = { b: 0, o: 0 };
    this.b = last;
    this.o = this.doc.blocks[last].items.length;
    this.setMode('text');
  }

  /** \pagebreak: a page break after the caret's line (or in place of an empty one), and a line after it to go on typing. */
  insertPageBreak() {
    this.insertBlocks([block(chars('\\newpage')), block()]);
  }

  /** Blocks put in after the caret's (in place of an empty line), the caret on the first line after the first (one undo step). */
  insertBlocks(blocks: Block[]) {
    if (!blocks.length) return;
    this.withFrame(() => {
      if (this.mode === 'math') this.exitMath(true);
      if (this.mode !== 'text') this.setMode('text');
      this.checkpoint();
      const here = this.blk, at = !here.items.length && !isFigure(here.kind) && here.kind !== 'tr' ? this.b : this.b + 1;
      this.doc.blocks.splice(at, at === this.b ? 1 : 0, ...blocks);
      this.derive(at, at + blocks.length);
      const next = blocks.findIndex((b, k) => k > 0 && !isFigure(b.kind));
      this.b = at + (next < 0 ? 0 : next);
      this.o = 0;
      this.anchor = null;
      this.touch();
    });
  }

  /**
   * Put a figure block (a diagram) at the caret: on an empty line, there; at a line's start,
   * before it; otherwise the line is split round it. One undo step.
   */
  insertBlock(fig: Block) {
    this.withFrame(() => {
      if (this.mode === 'math') this.exitMath(true);
      if (this.mode !== 'text') this.setMode('text');
      this.checkpoint();
      this.deleteSelection();
      const blk = this.blk, blocks = this.doc.blocks;
      if (!blk.items.length && !isFigure(blk.kind) && blk.kind !== 'tr') blocks.splice(this.b, 1, fig, blk);
      else if (this.o === 0 && !isFigure(blk.kind) && blk.kind !== 'tr') blocks.splice(this.b, 0, fig);
      else if (isFigure(blk.kind) || blk.kind === 'tr') {
        // after a figure or a table (its last row): on a line of its own after it
        let e = this.b;
        while (blocks[e + 1]?.kind === 'tr' && blk.kind === 'tr') e++;
        blocks.splice(e + 1, 0, fig, ...(blocks[e + 2] ? [] : [block()]));
        this.b = e + 1;
      } else {
        const rest = spliceItems(blk, this.o, Infinity);
        blocks.splice(this.b + 1, 0, fig, block(rest));
        this.b++;
      }
      this.b = blocks.indexOf(fig);
      this.o = 0;
      this.anchor = null;
      this.touch();
    });
  }

  /** The caret to a place (no selection). */
  placeCaret(b: number, o: number) {
    this.b = Math.max(0, Math.min(b, this.doc.blocks.length - 1));
    this.o = Math.min(o, this.blk.items.length);
    this.anchor = null;
  }

  // ───────────────────────── mouse ─────────────────────────

  // ── notes and the mouse ──

  /** Where the selected shape's resize handles go (page coordinates). */
  markEnds = $state<{ id: Id; a: { x: number; y: number }; b: { x: number; y: number } } | null>(null);

  /** The drawing under the mouse (its outline or its note), highlighted with its note. */
  hovered = $state<Id | null>(null);
  /** The note being dragged (it follows the mouse directly, without easing). */
  draggedNote = $state<Id | null>(null);
  /** Something is being dragged (the toolbar steps aside). */
  dragBusy = $state(false);
  /** The shape Alt+Shift+drag draws: the last one drawn. */
  lastMarkKind: MarkKind = 'box';

  /** While an arrow end is dragged: where on the target under it it would attach. */
  dragEnd = $state<{ at?: Attach } | null>(null);

  /** Dragging a handle of the selected arrow. */
  handleDrag: { id: Id; part: 'from' | 'to' | 'bend' | 'start' | 'end'; fixed?: Loc } | null = null;

  // ───────────────────────── keyboard ─────────────────────────

  key(e: KeyboardEvent) {
    this.withFrame(() => this.keyInner(e));
  }

  private keyInner(e: KeyboardEvent) {
    if (e.isComposing) return;
    // laid out for paper, the note is the PDF's until it's made: no typing in it (esc stops)
    if (this.paper.printing) {
      if (e.key === 'Escape') this.paper.cancelPdf();
      e.preventDefault();
      return;
    }
    // a click leaves the anchor on the caret: that's no selection (an edit would make it one)
    if (this.anchor && this.anchor.b === this.b && this.anchor.o === this.o) this.anchor = null;
    // Text fields (settings, config editor) handle their own keys (not the one that takes a
    // touch keyboard's typing for the page: see NotePane.svelte, the keyboard's field)
    // (a graph's slider, dragged or tabbed to, keeps only the keys that move it: the rest are the note's)
    const range = e.target instanceof HTMLInputElement && e.target.type === 'range';
    if ((e.target instanceof HTMLTextAreaElement && !e.target.dataset.sink) || (e.target instanceof HTMLInputElement && !range)) return;
    if (range && /^(Arrow|Home|End|Page|Tab)/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) return;
    // (a button reached with tab: enter and space press it, as anywhere else; one just clicked
    // keeps the focus too, but typing after a click goes on into the note: see App's focusin)
    if (e.target instanceof HTMLButtonElement && !e.target.dataset.clicked && (e.key === 'Enter' || e.key === ' ')) return;
    const pressed = keyName(e);
    if (!pressed || this.ws.capturingKey) return;
    // (a key you set for an action, as the key the action has here: see keymap.ts)
    const k = resolve(pressed, this.keyCtx, this.globalConfig.keys.bound);
    if (k === null) return e.preventDefault();
    this.typing.keys++;
    // Let the browser fire copy/cut/paste events; those are handled separately.
    if (/^C-[cxv]$/.test(k)) return;
    // (and the focus goes with them, or the next arrow or enter would be the slider's; an undo
    // leaves it there, to go on moving it)
    if ((range || (e.target instanceof Element && e.target.matches('.pslider'))) && !/^(C-z|C-y|C-S-z|Tab|S-Tab)$/.test(k)) (e.target as HTMLElement | SVGElement).blur();
    const fileKeys: Record<string, () => unknown> = {
      'C-s': () => this.files.saveNote(),
      'C-S-s': () => this.files.saveNoteAs(),
      'C-o': () => this.files.openNote(),
      'C-n': () => this.files.newNote(),
      // (a browser's tab never passes ctrl+n on: alt+n works there)
      'A-n': () => this.files.newNote(),
      // (no printing: ctrl+p saves the PDF, rather than the browser's print dialog)
      'C-p': () => this.paper.askPdf(),
    };
    if (this.showNotes) return; // the list of notes listens for its own keys
    // and the notes explorer, when the keys are in it: but the app's own keys (ctrl+f, F1…) work there too
    if (this.ws.explorerFocused && !this.fromExplorer(k)) {
      // (no browser shortcut instead, as in the note)
      if ((e.ctrlKey || e.metaKey || e.altKey) && !KEEP_BROWSER.test(k)) e.preventDefault();
      return;
    }
    if (this.history.open) return; // and the note's history its own
    if (this.paper.asking) return; // and the PDF's choices
    if (this.setup) return; // and setting up a note
    if (this.ws.onboarding || this.ws.resetting) return; // and the first start's setup, and resetting notex
    if (fileKeys[k] && !this.noteEd.note) {
      e.preventDefault();
      fileKeys[k]();
      return;
    }
    if (k === 'C-,') {
      this.showSettings = !this.showSettings;
      this.settingsEditing = false;
      this.settingsView = 'main';
      e.preventDefault();
      return;
    }
    if (this.showSettings) return; // the settings panel listens for its own keys
    if (k === 'F1' || k === 'C-/') {
      this.showHelp = !this.showHelp;
      e.preventDefault();
      return;
    }
    if (this.showHelp && k === 'Escape') {
      this.showHelp = false;
      e.preventDefault();
      return;
    }
    // drawing: ctrl+shift+d draws in the diagram at the caret, or on the note (and stops)
    if (k === 'C-S-d') {
      e.preventDefault();
      if (this.mode === 'sketch') this.sketch.exit();
      else if (this.blk.kind === 'diagram' && this.mode === 'text') this.sketch.enter({ kind: 'block', id: this.blk.id });
      else if (this.mode === 'text' || this.mode === 'math') this.sketch.toggleFree();
      this.touch();
      return;
    }
    // put there by a pen: typing goes back to the text (Esc and undo stay with the drawing)
    if (this.mode === 'sketch' && this.sketch.auto && !/^(Escape|C-z|C-y|C-S-z|Delete|Backspace)$/.test(k) && !this.sketch.editing) this.sketch.exit();
    if (this.mode === 'sketch' && this.sketch.editing) return;
    if (k === 'C-d' && this.mode !== 'sketch' && this.openDrawMenu()) {
      e.preventDefault();
      return;
    }
    if (k === 'F7') {
      e.preventDefault();
      void this.spell.next();
      return;
    }
    if (k === 'C-f' || k === 'C-h' || k === 'F3' || k === 'S-F3') {
      e.preventDefault();
      if (k === 'C-f' || k === 'C-h' || !this.find) this.finder.openFind(k === 'C-h');
      else this.finder.findGo(k === 'F3' ? 1 : -1);
      return;
    }
    // panes: a note in a new one (ctrl+\, as in VS Code), and from one to the next
    if (k === 'C-\\') {
      e.preventDefault();
      this.commands.openNotes('pane');
      return;
    }
    // (and the same note again beside it: ctrl+shift+\, which a keyboard may call ctrl+|)
    if (k === 'C-S-|' || k === 'C-S-\\') {
      e.preventDefault();
      this.ws.duplicate();
      return;
    }
    if (k === 'C-A-Left' || k === 'C-A-Right') {
      e.preventDefault();
      this.ws.moveFocus(k === 'C-A-Left' ? -1 : 1);
      return;
    }
    if (k === 'C-S-e' && keepsNotes()) {
      e.preventDefault();
      // (shown, or the keys put in it if it is; ctrl+shift+e there hides it)
      if (this.ws.showExplorer) this.ws.explorerFocus++;
      else this.ws.toggleExplorer();
      return;
    }
    if (k === 'A-s') {
      e.preventDefault();
      this.ws.toggleScratch();
      return;
    }
    if (k === 'C-S-o') {
      e.preventDefault();
      this.sections.toggleOutline();
      this.touch();
      return;
    }
    if (k === 'C-S-f') {
      e.preventDefault();
      this.toggleFocus();
      return;
    }
    // (alt+shift+z: ctrl+alt is AltGr, which types letters on many keyboards; a Mac's alt types one too)
    if (k === 'A-S-z' || (e.altKey && e.shiftKey && !e.ctrlKey && e.code === 'KeyZ' && !this.globalConfig.keys.bound.screenreader)) {
      e.preventDefault();
      this.toggleScreenReader();
      return;
    }
    // zoom (as a browser's, but the page's: the toolbar and panels stay as they are)
    if (k === 'C-=' || k === 'C-+' || k === 'C-S-+' || k === 'C--' || k === 'C-0') {
      e.preventDefault();
      this.setZoom(k === 'C-0' ? 1 : this.zoom * (k === 'C--' ? 1 / 1.1 : 1.1));
      return;
    }
    // typing off in this note (page setup): keys that would change the text don't
    if ((this.mode === 'text' || this.mode === 'math') && !this.noteEd.note && !this.menus.menu && !this.config.allow.typing && k !== '\\' &&/^(.|(C-|S-|A-|C-S-)?(Backspace|Delete|Enter|Tab)|A-(S-)?(Up|Down))$/.test(k)) {
      e.preventDefault();
      this.allowed('typing');
      return;
    }
    const was = this.b;
    const inText = () => !this.menus.menu && this.mode === 'text' && !this.noteEd.note;
    // an edit over a selection touching a table: the selection goes first (see clearCells), then
    // the key acts where the caret is, in a cell as in a cell
    const sel = this.selection;
    // (but \: the palette, for what's selected; and a bracket or marker that wraps text in a cell)
    const t = this.config.typing;
    const wraps = k === '\\' || (!!sel && sel.s.b === sel.e.b && !this.tables.cellSelection && ((t.pairBrackets && !!PAIRS[k]) || (t.pairMarkdown && MD_PAIRS.includes(k))));
    if (inText() && sel && !wraps && (k.length === 1 || /^(C-)?(Backspace|Delete)$|^(S-|C-)?Enter$/.test(k))) {
      let touches = false;
      for (let b = sel.s.b; b <= sel.e.b; b++) if (this.tables.tableRow(b)) touches = true;
      if (touches) {
        this.checkpoint();
        this.deleteSelection();
        if (/Backspace|Delete/.test(k)) {
          e.preventDefault();
          this.tables.afterTableKey(k);
          this.touch();
          return;
        }
      }
    }
    const handled = inText() && (this.tables.tableKey(k) || this.tables.tableEdgeKey(k)) ? true : this.menus.menu ? this.menus.menuKey(k) : this.menus.runKey(k);
    if (inText()) this.tables.afterTableKey(k);
    // Swallow everything except a few browser/devtools keys.
    if (handled || !KEEP_BROWSER.test(k)) e.preventDefault();
    this.touch();
  }

  /**
   * A key pressed in the notes explorer that the editor answers all the same. The ones that open
   * something or go to a pane take the keys out of the explorer; zooming and the like leave them
   * there. Keys that edit the note (undo, bold…) don't work from it: you'd not be looking there.
   */
  private fromExplorer(k: string): boolean {
    if (EXPLORER_STAYS.has(k)) return true;
    const typing = this.mode === 'text' || this.mode === 'math';
    if (!EXPLORER_LEAVES.has(k) && !(typing && (k === 'C-k' || k === 'C-d'))) return false;
    this.ws.leaveExplorer();
    return true;
  }

  // ── text: what's read from it after an edit (see editor/typing.svelte.ts for the keys) ──

  /**
   * What the text means, as markdown: code blocks (the lines between ``` fences), headings
   * (`# `), and **bold** *italic* `code` (their markers are characters too, flagged as such).
   * The fences are read in every block, as they decide what's code; the rest in blocks
   * `from`..`to` and any edited since their last snapshot (or whose kind just changed).
   */
  derive(from = this.b - 1, to = this.b + 1) {
    const blocks = this.doc.blocks;
    const fenceable = (k: BlockKind) => k === 'p' || k === 'h1' || k === 'h2' || k === 'h3' || k === 'code' || k === 'fence';
    const ticks = (blk: Block) => blk.items[0]?.t === 'c' && (blk.items[0] as Char).ch === '`';
    let inCode = false;
    for (let bi = 0; bi < blocks.length; bi++) {
      const blk = blocks[bi];
      // (a block that came in with a plain list: one of the note's own, see items.svelte.ts)
      if (!(blk.items instanceof ItemList)) blk.items = itemList(blk.items);
      const was = blk.kind;
      if (fenceable(blk.kind)) {
        const t = ticks(blk) ? plainText(blk.items) : '';
        let lang: string | null = null;
        if (inCode && t && closesFence(t)) (blk.kind = 'fence'), (inCode = false);
        else if (inCode) blk.kind = 'code';
        else if (t && (lang = fenceOf(t)) !== null) (blk.kind = 'fence'), (inCode = true);
        else if (blk.kind === 'code' || blk.kind === 'fence') blk.kind = 'p';
        if (lang !== null) blk.lang = lang;
        else if (blk.lang !== undefined) delete blk.lang;
      }
      // (and a line `Table: …`, which is a caption or not as the lines next to it are a table or not)
      const edited = (bi >= from && bi <= to) || !this.blockSnaps.has(blk) || blk.kind !== was || ((blk.items[0] as Char | undefined)?.ch === 'T' && blk.kind === 'p');
      if (edited && this.deriveBlock(blk, this.givenAt(bi)) || blk.kind !== was) this.forget(blk);
    }
  }

  /** The lines the selection touches, first and last (the caret's line without one). */
  get lineRange(): [number, number] {
    const sel = this.selection;
    return sel ? [sel.s.b, sel.e.b] : [this.b, this.b];
  }

  /**
   * How many characters at the start of block `b` give a problem (or an exercise) its number,
   * `(4.12) ` on its box's first line: markers, as the box's name says the number. And a table's
   * caption's `Table: `, as its number says it.
   */
  givenAt(b: number): number {
    const blk = this.doc.blocks[b];
    if (isTableCaption(this.doc.blocks, b)) return tableCaptionOf(plainText(blk.items));
    if (!blk?.box || !OWN_COUNT.has(blk.box.k) || this.doc.blocks[b - 1]?.box?.id === blk.box.id) return 0;
    return GIVEN.exec(plainText(blk.items))?.[0].length ?? 0;
  }

  /** A block's headings and inline styles, from its text (true when that changed anything). */
  private deriveBlock(blk: Block, given = 0): boolean {
    const items = blk.items;
    const text = plainText(items);
    let changed = false, prefix = given, suffix = items.length;
    if (blk.kind === 'p' || blk.kind === 'h1' || blk.kind === 'h2' || blk.kind === 'h3') {
      const h = headingOf(text);
      const kind: BlockKind = h ? (['h1', 'h2', 'h3'] as const)[Math.min(h.level, 3) - 1] : 'p';
      if (kind !== blk.kind) (blk.kind = kind), (changed = true);
      prefix = h?.prefix ?? given;
      // (a heading's {-}, leaving it unnumbered: a marker too)
      if (h) suffix = Math.max(prefix, items.length - unnumberedOf(text));
      // (a horizontal line: all of it markers, a line drawn in their place)
      if (ruleBlock(blk) || pageBreakBlock(blk) || contentsBlock(blk) || linesBlock(blk)) prefix = items.length;
    }
    const code = blk.kind === 'code' || blk.kind === 'fence';
    const flags = code ? null : parseInline(text).flags;
    const keys = ['b', 'i', 'c', 'm', 's', 'h', 'l', 'fn', 'cn', 'u', 'sup', 'sub', 'bl'] as const;
    // (a character whose flags change is a new one, with the same id; all put in at once)
    const flagged: [number, Char][] = [];
    for (let o = 0; o < items.length; o++) {
      const it = items[o];
      if (it.t !== 'c') continue;
      const f = !flags ? 0 : o < prefix || o >= suffix ? MARK : flags[o];
      const want = [!!(f & BOLD), !!(f & ITALIC), !!(f & CODE), !!(f & MARK), !!(f & STRIKE), !!(f & HIGHLIGHT), !!(f & LINK), !!(f & FOOT), !!(f & CITE), !!(f & UNDER), !!(f & SUP), !!(f & SUB), !!(f & BLANK)];
      let patch: Partial<Char> | null = null;
      for (let k = 0; k < keys.length; k++) if (!!it[keys[k]] !== want[k]) (patch ??= {})[keys[k]] = want[k] ? true : undefined;
      if (patch) flagged.push([o, charWith(it, patch)]);
    }
    if (flagged.length) {
      changed = true;
      editItems(blk, (list) => flagged.forEach(([o, c]) => (list[o] = c)));
    }
    return changed;
  }

  /** Drop what's remembered of a block (it changed outside an edit's usual reach). */
  /** A block changed outside the text (a diagram's shapes): its cached copies are stale. */
  forgetBlock(blk: Block) {
    this.forget(blk);
    this.changed();
  }

  /** The note changed with no undo step of its own (a drag going on after the step it began with): it's to be saved again. */
  changed() {
    this.dirty = true;
    this.edits++;
  }

  forget(blk: Block) {
    this.blockSnaps.delete(blk);
    this.idSets.delete(blk);
    this.blockCounts.delete(blk);
    this.blockJSON.delete(blk);
  }

  /**
   * What shows of the markdown at the caret, as in Obsidian: the markers of the spans the
   * caret is in or at an edge of, a heading's #s while it's on the heading, and a code
   * block's fences while it's in the block. Everything else's markers are hidden.
   */
  reveal = $state.raw<Reveal | null>(null);

  /** reveal, worked out again (once an action is done: see touch). */
  private computeReveal(): Reveal | null {
    // (the palette opened over text keeps it as it was: the caret beside a heading's #s stays
    // where it is, and the palette opens there, not where hidden markers would put it)
    const overText = this.mode === 'text' || (this.mode === 'palette' && this.prevMode === 'text');
    if (!overText || this.b === NOTE_B) return null;
    const blk = this.blk, o = this.o, blocks = this.doc.blocks;
    const shown = new Set<number>();
    let hang = 0, code: Reveal['code'] = null;
    if (blk.kind === 'code' || blk.kind === 'fence') {
      const opens = (k: number) => blocks[k]?.kind === 'fence' && blocks[k].lang !== undefined;
      let first = this.b, last = this.b;
      if (!opens(first)) while (first > 0 && !opens(first) && (blocks[first - 1].kind === 'code' || blocks[first - 1].kind === 'fence')) first--;
      const closes = (k: number) => blocks[k]?.kind === 'fence' && blocks[k].lang === undefined;
      if (!closes(last) || last === first) {
        while (blocks[last + 1]?.kind === 'code') last++;
        if (closes(last + 1)) last++;
      }
      code = { first, last };
    } else {
      for (const s of parseInline(plainText(blk.items)).spans)
        if (s.start <= o && o <= s.end) {
          for (let k = 0; k < s.open; k++) shown.add(s.start + k);
          for (let k = 1; k <= s.close; k++) shown.add(s.end - k);
        }
      if (blk.kind === 'h1' || blk.kind === 'h2' || blk.kind === 'h3') {
        const text = plainText(blk.items);
        hang = headingOf(text)?.prefix ?? 0;
        for (let k = 0; k < hang; k++) shown.add(k);
        // (and its {-})
        for (let k = blk.items.length - unnumberedOf(text); k < blk.items.length; k++) shown.add(k);
      }
      // a problem's given number, (4.12)
      const given = this.givenAt(this.b);
      for (let k = 0; k < given; k++) shown.add(k);
      if (ruleBlock(blk) || pageBreakBlock(blk) || contentsBlock(blk) || linesBlock(blk)) for (let k = 0; k < blk.items.length; k++) shown.add(k);
    }
    if (!shown.size && !code) return null;
    return { b: this.b, shown, hang, code };
  }

  /** Does block `b` start / end its box? */
  boxStarts = (b: number) => !!this.doc.blocks[b]?.box && this.doc.blocks[b - 1]?.box?.id !== this.doc.blocks[b].box!.id;
  boxEnds = (b: number) => !!this.doc.blocks[b]?.box && this.doc.blocks[b + 1]?.box?.id !== this.doc.blocks[b].box!.id;

  // ── numbered formulas, numbered boxes and references to them ──

  /**
   * What each numbered thing is called, by id: a numbered display formula's `(3)`, a
   * numbered box's `Theorem 2` (theorems, lemmas… definitions and examples count together),
   * or `(2.5)` and `Theorem 2.3` when the note numbers within its headings.
   */
  // (figures and tables numbered when asked, or when the note lists them)
  labels = $derived(numberLabels(this.doc.blocks, this.config.numbering === 'heading', { figures: this.config.page.figureNumbers || this.doc.blocks.some((b) => (contentsKind(b) ?? 'toc') !== 'toc'), sections: this.config.headings, prefix: this.config.theorems?.prefix, suffix: this.config.theorems?.suffix }));

  /** How this note is numbered (its settings over the settings for all notes), for the exports. */
  get numbering(): Numbering {
    return { within: this.config.numbering === 'heading', headings: this.config.headings };
  }

  /** Each numbered heading's number, 2.1, when the note numbers its headings (none with {-}). */
  headingNums = $derived(this.config.headings ? headingNumbers(this.titled ? this.doc.blocks.slice(1) : this.doc.blocks) : new Map<Id, string>());

  /** The note's first block is its title (a # heading, with a title block shown): not a section, nor numbered as one. */
  get titled(): boolean {
    return this.config.page.titleBlock !== 'none' && this.doc.blocks[0]?.kind === 'h1';
  }

  /**
   * Whether this note allows typing in it, drawing on it, annotating it, links, checklists or
   * PDF pages (page setup can turn each off); when it doesn't, said so (unless `quiet`).
   */
  allowed(what: C.AllowKey, quiet = false): boolean {
    if (this.config.allow[what]) return true;
    const a = C.ALLOW_KEYS.find((a) => a.key === what)!;
    if (!quiet) this.flash(`${a.label} ${a.are ? 'are' : 'is'} turned off for this note. Turn ${a.are ? 'them' : 'it'} on in page setup (\\pagesetup).`);
    return false;
  }

  /**
   * Set one of the note's own settings (a dotted path, one of C.NOTE_KEYS), undone as an edit;
   * undefined: the note follows the setting for all notes again.
   */
  setNoteSetting(key: C.NoteKey, value: unknown) {
    this.checkpoint();
    const s = C.setPath(this.doc.settings ?? {}, key, value);
    this.doc.settings = Object.keys(s).length ? s : undefined;
    this.touch();
  }

  /** Replace all the note's own settings at once (page setup), one undo step. */
  setNoteSettings(s: Record<string, unknown> | undefined) {
    this.checkpoint();
    this.doc.settings = s && Object.keys(s).length ? s : undefined;
    this.touch();
  }

  /** Set the note's own substitutions (groups on or off, custom ones), undone as an edit. */
  setNoteSubs(subs: C.NoteSubs) {
    this.checkpoint();
    const s = C.withNoteSubs(this.doc.settings, subs);
    this.doc.settings = Object.keys(s).length ? s : undefined;
    this.touch();
  }

  /** Switch a note's setting to `value`: the note's own, unless that's what all notes have. */
  switchNoteSetting(key: C.NoteKey, value: unknown) {
    this.setNoteSetting(key, value === C.getPath(this.globalConfig, key) ? undefined : value);
  }

  /** Type `s` at the caret, the caret `back` characters before its end ([[|]]). */
  typeText(s: string, back = 0) {
    if (this.mode !== 'text' || this.typing.literal) return;
    this.checkpoint();
    this.deleteSelection();
    spliceItems(this.blk, this.o, 0, chars(s));
    this.o += s.length - back;
  }

  insertMath(display: boolean) {
    if (this.noteEd.note) display = false; // a note is one line
    this.checkpoint();
    this.anchor = null;
    const m = math([], display);
    if (display) {
      // Display math gets its own block.
      const blk = this.blk;
      if (blk.items.length) {
        const rest = spliceItems(blk, this.o, Infinity);
        const made = [block([m]), ...(rest.length ? [block(rest)] : [])];
        // (in a box, still in it)
        if (blk.box) for (const x of made) x.box = { ...blk.box };
        this.doc.blocks.splice(this.b + 1, 0, ...made);
        this.b++;
      } else appendItems(blk, [m]);
      this.o = 0;
    } else {
      spliceItems(this.blk, this.o, 0, [m]);
    }
    this.mc = { path: [], off: 0 };
    this.setMode('math');
  }

  enterMath(atEnd: boolean) {
    const m = this.mathItem;
    if (!m) return;
    this.anchor = null;
    // (a formula that's a blank: into the blank, to type the answer)
    const blank = m.root.length === 1 && m.root[0].k === 'cmd' && m.root[0].name === 'blank' ? m.root[0] : null;
    this.mc = blank ? { path: [{ i: 0, s: 0 }], off: atEnd ? blank.slots[0].length : 0 } : { path: [], off: atEnd ? m.root.length : 0 };
    this.setMode('math');
  }

  /** Leave math into text, before or after the item. */
  exitMath(after: boolean) {
    this.o += after ? 1 : 0;
    this.typing.island = null;
    this.setMode('text');
  }

  // ── math ──

  /** Anchor offset of a selection inside the formula (same row as the caret). */
  msel = $state<number | null>(null);

  get mathSelRange(): MSelRange | null {
    const inMath = this.mode === 'math' || (this.mode === 'palette' && this.prevMode === 'math');
    const item = this.mathItem;
    if (this.msel === null || !inMath || !item || this.msel === this.mc.off) return null;
    const row = M.rowAt(item.root, this.mc.path);
    const [s, e] = M.alignRange(row, Math.min(this.msel, this.mc.off), Math.max(this.msel, this.mc.off));
    return { path: this.mc.path, s, e };
  }

  // ── config ──

  /** (Re)load the config from disk and apply it. */
  /** The settings read again (the config file changed): every pane's. */
  loadConfig() {
    return this.ws.loadConfig();
  }

  private useConfig(c: C.Config) {
    this.globalConfig = c;
    for (const ed of this.ws.editors) ed.configChanged();
  }

  /** The settings in use changed (the page calls this whenever they do: another note too). */
  configChanged() {
    if (this.ws.ed === this) {
      C.applyConfig(this.config);
      this.applyTyping();
    }
    this.pageLayout.geoEpoch++; // sizes may have changed
    this.touch();
  }

  /** This note's typing settings in effect (the math editor's are shared by every pane: the active one's). */
  applyTyping() {
    const c = this.config;
    M.setMathSnippets(c.snippets.math);
    M.setLatexScripts(c.typing.latexScripts);
    M.setSubstitutions(c.typing.substitutions);
  }

  /** One setting for all notes changed, by its path ('sketch.snap'), applied right away and kept. */
  setConfig(path: string, value: unknown) {
    return this.updateConfig(C.setPath(this.globalConfig, path, value));
  }

  /** Change some settings for all notes, apply them right away and persist. */
  async updateConfig(patch: Partial<C.Config>) {
    this.useConfig({ ...this.globalConfig, ...patch });
    try {
      await C.saveConfig($state.snapshot(this.globalConfig) as C.Config);
    } catch (e) {
      this.flash(`couldn't save config: ${e}`);
    }
  }

  /** Replace the whole config from edited JSON text. Returns an error message on failure. */
  async setConfigText(text: string): Promise<string | null> {
    try {
      const c = C.parseConfig(text);
      await this.updateConfig(c);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }

  editConfig() {
    this.showSettings = true;
    this.settingsEditing = true;
  }

  cycleTheme(dir = 1) {
    const all = C.allThemes(this.globalConfig);
    const i = all.indexOf(this.globalConfig.theme);
    const theme = all[(i + dir + all.length) % all.length];
    this.updateConfig({ theme });
    this.flash(`theme set to ${theme}`);
  }

  async copyText(s: string, what: string) {
    try {
      await navigator.clipboard.writeText(s);
      this.flash(`copied ${what} to clipboard`);
    } catch {
      this.flash('clipboard unavailable');
    }
  }

  /** The draw menu (ctrl+d), from text or math: at the caret, or under `under` (a button). Whether it opened. */
  openDrawMenu(under?: DOMRect): boolean {
    if ((this.mode !== 'text' && this.mode !== 'math') || this.noteEd.note) return false;
    // (every drawing in it is an annotation: none to list)
    if (!this.allowed('annotations')) return true;
    this.commands.openPalette('draw');
    if (under && this.page) {
      const pr = this.page.getBoundingClientRect();
      this.paletteAt = { x: under.left - pr.left, y: under.bottom - pr.top - 4, w: under.width, h: 0 };
    }
    return true;
  }

  /** The welcome note, as it comes (a new copy: one made your own is kept as it is); `ask`: false
   * replaces the web version's one note without asking (an empty one, at the end of the first start). */
  async openWelcome({ ask = true } = {}) {
    if (ask && !(await this.files.okToReplace())) return;
    if (!ask) this.files.replaceQuietly();
    this.load(welcomeDoc(), { path: null, name: 'welcome', ...(usesLibrary() ? { id: noteId() } : {}) });
    this.showNotes = false;
    this.showHelp = false;
  }

  /** The palette from the toolbar's button, as \ or ctrl+k opens it (math's, in a formula), with a touch screen's keyboard up to type in it. */
  openCommands() {
    if (this.mode !== 'text' && this.mode !== 'math') return;
    this.commands.openPalette(this.mode);
    this.keyboard?.();
  }
  /** Brings up a touch screen's keyboard for the page (set by the note's pane: see NotePane). */
  keyboard: (() => void) | undefined;

  /** What's open over the page, by the toolbar button that opens it (null: nothing, or something else). */
  get openByToolbar(): 'commands' | 'draw' | 'table' | 'files' | 'format' | 'image' | 'settings' | 'help' | 'notes' | null {
    if (this.palette?.ctx === 'draw' && this.paletteAt) return 'draw';
    if ((this.palette?.ctx === 'text' || this.palette?.ctx === 'math') && !this.paletteAt) return 'commands';
    if (this.menus.menu?.table) return 'table';
    if (this.menus.menu?.files) return 'files';
    if (this.menus.menu?.format) return 'format';
    if (this.menus.menu?.image) return 'image';
    return this.showSettings ? 'settings' : this.showHelp ? 'help' : this.showNotes ? 'notes' : null;
  }

  /** Close every menu and panel (a toolbar button was clicked: it acts instead). */
  closeMenus() {
    if (this.mode === 'palette') this.commands.closePalette();
    this.menus.closeMenu();
    this.showSettings = false;
    this.settingsEditing = false;
    this.showHelp = false;
    this.showNotes = false;
  }

  /** Show or hide one of the bars around the page. */
  toggleBar(bar: 'toolbar' | 'statusBar') {
    this.setConfig(`ui.${bar}`, !this.globalConfig.ui[bar]);
  }

  /** Focus mode on or off (see focus). */
  toggleFocus() {
    this.focus = !this.focus;
    this.flash(this.focus ? 'focus mode: ctrl+shift+f or \\focus to leave it' : 'focus mode off');
  }

  /** Screen reader support on or off (see ScreenReader). */
  toggleScreenReader() {
    const on = !this.globalConfig.ui.screenReader;
    this.setConfig('ui.screenReader', on);
    this.flash(on ? 'screen reader support on: the caret’s line, word or letter is read as you move' : 'screen reader support off');
  }

  /** Remove arrows and marks whose targets were deleted. */
  pruneDrawings() {
    if (!this.doc.arrows.length && !this.doc.marks.length) return;
    const sets = this.doc.blocks.map((blk) => this.idsOf(blk));
    const ids = { has: (id: Id) => sets.some((set) => set.has(id)) };
    const keep = this.doc.arrows.filter((a) => a.from.some((i) => ids.has(i)) && a.to.some((i) => ids.has(i)));
    if (keep.length !== this.doc.arrows.length) this.doc.arrows = keep;
    this.drawings.followLines();
    this.drawings.followCells();
    // (a brace beside lines that are all blank now has nothing to be beside)
    const blank = new Set(this.doc.blocks.filter((b) => !lineIds(b).length).map((b) => b.id));
    // (and a bare note saying nothing, unless it's being worked on: nothing of it shows)
    const bare = (m: Mark) => m.kind === 'note' && !m.label && m.id !== this.styling && m.id !== this.noteEd.note?.id;
    const marks = this.doc.marks.filter((m) => m.at.some((i) => ids.has(i) && !(sideBrace(m.kind) && blank.has(i))) && !bare(m));
    if (marks.length !== this.doc.marks.length) this.doc.marks = marks;
  }

  async afterRender() {
    await tick();
    this.pageLayout.layout();
  }
}

/** Pane `paneId`'s session backup gone (see Editor.writeBackup). */
export function dropBackupOf(paneId: string) {
  const key = `notex.pane.${paneId}`;
  if (F.isDesktop()) void L.setMeta(key, undefined).catch(() => {});
  try {
    localStorage.removeItem(`${key}.doc`);
    localStorage.removeItem(`${key}.file`);
  } catch {}
}
