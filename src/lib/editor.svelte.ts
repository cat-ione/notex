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

import { flushSync, tick, untrack } from 'svelte';
import { innerHeight, innerWidth } from 'svelte/reactivity/window';
import { arrowGeo, attachAt, curveThrough, defaultBend, nextSide, sideName, type ArrowGeo, type Outline } from './arrows';
import { INKS, MARK_KINDS, markGeo, type MarkGeo } from './marks';
import { rank } from './match';
import * as U from './usage';
import { besideNote, labelOffsetAt, layoutRow, measureLabel, noteItems, noteText, pinnedLeader, provisional, solves, type RowNote } from './labels';
import { docToLatex } from './export';
import { inlineItems, parsePaste, type PastedBlock } from './paste';
import { docToMarkdown } from './mdfile';
import { BOLD, CODE, HIGHLIGHT, ITALIC, LINK, MARK, OBJ, STRIKE, TAG, closesFence, fenceOf, headingOf, parseInline, ruleBlock, unnumberedOf, type Link, type Tag } from './markdown';
import { settingsOf, withMarkdown, type FileParts } from './format';
import { welcomeDoc } from './welcome';
import { imageSrc, pickImageFiles } from './images';
import * as F from './files';
import { hexColour, pdfOf, type PdfLink, type PdfRun } from './pdf';
import * as L from './library';
import { unzip, zip } from './zip';
import { cellSpans, emptyRow, findTables, isSeparator, isWall, markdownCells, rowItems, rowLike, rowMarkdown, separatorLine, structureTables, tableRowAt, wall } from './tables';
import * as C from './config';
import { byLine, fromDOM, inkRects, lineGroups, measure, relTo, releaseRange, sharedRange, union, type Rect } from './geom';
import * as M from './math/edit';
import { BIG_OPS, CMDS, GREEK_LEADER, MATH_PALETTE, MATRICES, OPENERS, SUB_GROUPS } from './math/defs';
import { parseLatex } from './math/parse';
import { define, definitions, evaluate, isValueTex, noDefs, valueTex } from './math/evaluate';
import type { Defs } from './math/read';
import { slotPath, toLatex, type MCursor, type MSelRange, type Step } from './math/latex';
import { Sketcher, type Tool } from './sketch/sketcher.svelte';
import { Palette } from './editor/palette.svelte';
import { Paper } from './editor/paper.svelte';
import { NoteFiles } from './editor/files.svelte';
import { PageLayout } from './editor/layout.svelte';
import { NoteTyping } from './editor/notes.svelte';
import { GraphEditing, type GraphState } from './editor/graph.svelte';
import { NoteHistory } from './editor/history.svelte';
import { Menus } from './editor/menus.svelte';
import { Drawings } from './editor/drawings.svelte';
import { Finder } from './editor/find.svelte';
import { Tables } from './editor/tables.svelte';
import { labelled } from './sketch/shapes';
import type { Placed } from './sketch/shapes';
import { allIds, block, BOX_KINDS, BOX_NAME, ch, chars, cloneRow, cmd, isFigure, isListKind, isRefItem, MAX_INDENT, math, plainCopy, NUMBERED_BOX, OWN_COUNT, sym, uid, type BoxKind, type MSym, type Attach, type NoteAt, type Char, type Arrow, type Block, type Mark, type MarkKind, type BlockKind, type Doc, type Id, type Item, type MathItem, type MCmd, type MNode, type MRow } from './model';
import { GIVEN, headingNumbers, numberLabels, parseMarker, type Numbering } from './numbering';

export type Mode = 'text' | 'math' | 'pick' | 'style' | 'hint' | 'palette' | 'sketch';

/** What's shown of the markdown at the caret (see Editor.reveal). */
export type Reveal = {
  b: number;
  /** The caret's paragraph's markers that show (item offsets): those of the spans it's in or at. */
  shown: Set<number>;
  /** A heading's prefix (its #s and space), shown hanging in the margin: how long it is. */
  hang: number;
  /** The code block the caret is in, its fences included. */
  code: { first: number; last: number } | null;
};
/** Typed in pairs (config typing.pairBrackets): opening → closing. */
const PAIRS: Record<string, string> = { '(': ')', '[': ']', '{': '}', '"': '"' };
const CLOSERS = ')]}"';
/** Typed around a selection (config typing.pairMarkdown). */
const MD_PAIRS = '*_`~';
/** Each style's markdown marker. */
const MARKER = { b: '**', i: '*', c: '`', s: '~~', h: '==' } as const;

export type Loc =
  | { k: 'word'; b: number; s: number; e: number }
  | { k: 'item'; b: number; o: number }
  | { k: 'node'; b: number; o: number; path: Step[]; i: number; j: number }
  | { k: 'block'; b: number }
  | { k: 'ids'; b: number; ids: Id[] };

export type Pos = { b: number; o: number };

/** `tags`: words it's found by too, as a group (draw, table, box…), besides its description's. */
export type PaletteEntry = { name: string; desc: string; run: () => void; draw?: boolean; keep?: true; tags?: string };
/** A choice on the ring menu: does `run`, or opens a ring of its own (`sub`). `color`: shown as a dot of it. */
export type RadialItem = { label: string; icon: string; run?: () => void; sub?: () => RadialItem[]; on?: boolean; off?: boolean; color?: string };

/** Which palette: text's commands, math's, drawing's, a drawing's actions, or what to refer to. */
export type PaletteCtx = 'math' | 'text' | 'draw' | 'style' | 'ref' | 'note';
/** A step of a note's undo history. */
/** (`graph`: a graph in its window, what's set there besides what's typed, see GraphEditing.state) */
export type NoteSnap = { items: Item[]; o: number; mode: 'text' | 'math'; mc: MCursor; anchor: Pos | null; graph?: GraphState };
/** The block index that stands for the note being typed (see Editor.blockAt). */
export const NOTE_B = -1;
/** A find match: characters [s, e) of block b, (math) the formula at s, or (note) a drawing's note. */
export type FindMatch = { b: number; s: number; e: number; math?: true; note?: Id };
/**
 * Something a menu entry, a key, a toolbar button or the palette can do. `more`: another
 * way to do it (for tooltips); `off`: not possible right now; `sep`: a menu rule before it.
 */
export type DrawingAction = { name: string; desc: string; keys: string[]; run: (key?: string) => void; menu?: false; keyOnly?: true; more?: string; off?: boolean; sep?: true };
export type PaletteItem = { name: string; desc: string; draw?: boolean; rule?: true };
export type Spacer = { above?: number; below?: number };
type Hint = { label: string; rect: Rect; act: () => void };
/** An undo step: the document as it was, the caret then, and (`what`) what the step did, if it can't be seen. */
type Snap = { doc: Doc; b: number; o: number; what?: string };


export const STORAGE_KEY = 'notex.doc.v1';

/** The math palette with nothing typed: the commonest first, and what wraps a selection with one. */
export const MATH_COMMON = ['frac', 'sqrt', 'sum', 'int', 'lim', 'pmatrix', 'cases', 'infty'];
export const MATH_WRAP = ['frac', 'sqrt', 'hat', 'bar', 'vec', 'boxed', 'cancel', 'abs'];

/** What can be done to a table (the palette, and the right-click menu in a table). */
export const TABLE_ACTIONS = [
  ['row+', 'addrow', 'add a row under this one'],
  ['row-', 'deleterow', 'delete this row'],
  ['col+', 'addcolumn', 'add a column after this one'],
  ['col-', 'deletecolumn', 'delete this column'],
  ['left', 'alignleft', 'align this column left'],
  ['center', 'aligncenter', 'center this column'],
  ['right', 'alignright', 'align this column right'],
  ['table-', 'deletetable', 'delete this table'],
] as const;
/** What can be done to a matrix (or cases, aligned…) the caret is in: the palette, and the right-click menu. */
export const MATRIX_ACTIONS = [
  ['row+', 'addrow', 'add a row under this one'],
  ['row-', 'deleterow', 'delete this row'],
  ['col+', 'addcolumn', 'add a column after this one'],
  ['col-', 'deletecolumn', 'delete this column'],
  // (a matrix's only, not cases or aligned)
  ['T', 'transpose', 'swap its rows and columns'],
  ['kind:pmatrix', 'parens', 'round brackets round it ( )'],
  ['kind:bmatrix', 'brackets', 'square brackets round it [ ]'],
  ['kind:vmatrix', 'bars', 'bars round it | |: a determinant'],
  ['kind:Bmatrix', 'braces', 'braces round it { }'],
  ['kind:matrix', 'nobrackets', 'no brackets round it'],
] as const;
/** The matrix actions for the grid the caret is in (a matrix's own only in a matrix). */
export const gridActions = (name: string) => MATRIX_ACTIONS.filter(([what]) => !(what === 'T' || what.startsWith('kind:')) || (MATRICES.includes(name) && what !== `kind:${name}`));
/** A matrix of a chosen size (pmatrix3x3): found when typed, not listed with nothing typed. */
export const SIZED = /\dx\d$/;
type NoteFile = { path: string | null; name: string; id?: string };
/** Most room (px) a line or formula is ever pushed by, so a feedback bug can't run away. */
export const MAX_ROOM = 400;

export class Editor {
  doc = $state<Doc>({ blocks: [block()], arrows: [], marks: [] });
  /** Drawing and diagramming (in a diagram block, or on top of the note). */
  sketch: Sketcher = new Sketcher(this);
  /** Its parts (see ./editor/): each holds the editor, as the Sketcher does. */
  tables = new Tables(this);
  finder = new Finder(this);
  drawings = new Drawings(this);
  menus = new Menus(this);
  noteEd = new NoteTyping(this);
  graphEd = new GraphEditing(this);
  history = new NoteHistory(this);
  pageLayout = new PageLayout(this);
  files = new NoteFiles(this);
  paper = new Paper(this);
  commands = new Palette(this);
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
  palette = $state<{ ctx: PaletteCtx; query: string; sel: number; notes?: PaletteItem[]; open?: boolean } | null>(null);
  /** Choosing a target: for an arrow (two phases) or a mark (one). */
  pick = $state<{ phase: 'from' | 'to'; loc: Loc; from?: Loc; purpose: 'arrow' | MarkKind; edit?: { id: Id; end: 'from' | 'to' | 'at' } } | null>(null);
  styling = $state<Id | null>(null);
  hints = $state<{ list: Hint[]; typed: string } | null>(null);
  /** The label being typed for the selected drawing: caret offset and selection anchor. */
  label = $state<{ text: string; at: number; anchor: number | null } | null>(null);
  message = $state('');
  showHelp = $state(false);
  /** The settings for all notes (what's saved in the config). */
  globalConfig = $state<C.Config>(C.DEFAULT_CONFIG);
  /** The settings in use: those for all notes, with what this note sets for itself over them. */
  config = $derived(C.forNote(this.globalConfig, this.doc?.settings));
  showSettings = $state(false);
  settingsEditing = $state(false);
  /** Which page of the settings panel: the main list, or the substitutions. */
  settingsView = $state<'main' | 'subs'>('main');
  /** Which settings the panel shows: the app's, those for all notes, or this note's own. */
  settingsTab = $state<'app' | 'all' | 'note'>('all');

  /** The note's file (path is null for unsaved notes or in the browser). */
  /** The note: its file (desktop), or its place among the notes kept in the browser (`id`). */
  file = $state<NoteFile>({ path: null, name: 'untitled' });
  /** Browser: the file on disk the note also saves to (picked with ctrl+s or opened). */
  handle = $state.raw<FileSystemFileHandle | null>(null);
  /** Browser: the list of notes is open (ctrl+o). */
  showNotes = $state(false);
  /** What the list of notes opens filtered by (a tag clicked: #calculus), once. */
  notesQuery = $state('');
  /** What was used last, keys or the mouse: hints show the way that fits (keys, or what to click). */
  input = $state<'keys' | 'mouse'>('keys');
  /** What the last press was made with: a mouse, a pen, a finger (a pen or finger gets bigger handles, the ⋯ on a selection). */
  pointer = $state<'mouse' | 'pen' | 'touch'>('mouse');

  // ── the ring menu: round the pen or finger, what can be done there ──

  radial = $state<{ x: number; y: number; title: string; items: RadialItem[]; pointer?: number } | null>(null);
  /** Where the ring opened: a diagram there (for a tool chosen from it), else the note. */
  private radialCanvas: Id | null = null;

  /**
   * The ring at (x, y) (client coordinates): on a selection, what can be done to it; else
   * the tools (choosing one starts drawing there: in the diagram under it, or on the note),
   * colours, undo and redo. `pointer`: the press that opened it (sliding it to an item and
   * lifting chooses).
   */
  openRadial(x: number, y: number, pointer?: number) {
    const sk = this.sketch;
    if (this.palette) this.commands.closePalette();
    this.menus.menu = null;
    const el = document.elementFromPoint(x, y);
    this.radialCanvas = (el?.closest('[data-diagram]') as HTMLElement | null)?.dataset.diagram ?? null;
    const sel = sk.active ? sk.selected : [];
    const colours = (): RadialItem[] =>
      INKS.map((c) => ({ label: c || 'text colour', icon: '', color: c ? `var(--ink-${c})` : 'var(--fg)', on: sk.color === c, run: () => sk.restyle({ color: c }) }));
    const common: RadialItem[] = [
      { label: 'colour', icon: '●', sub: colours },
      // (a pen or finger has no ctrl to hold: snapping to shapes is switched off here instead)
      ...(sk.active ? [{ label: 'snap to shapes', icon: '⌖', on: sk.joining(), run: () => sk.toggleJoin() }] : []),
      { label: 'undo', icon: '↶', run: () => this.undo() },
      { label: 'redo', icon: '↷', run: () => this.redo() },
    ];
    let items: RadialItem[], title: string;
    if (sel.length) {
      const one = sel.length === 1 ? sel[0] : null;
      title = sel.length === 1 ? 'this' : `these ${sel.length}`;
      items = [
        ...(one && labelled(one) ? [{ label: one.k === 'plot' ? 'edit graph' : one.k === 'text' ? 'edit text' : 'label', icon: 'Aa', run: () => sk.editLabel(one.id) }] : []),
        { label: 'duplicate', icon: '⧉', run: () => void sk.key('C-d') },
        { label: 'to front', icon: '⤒', run: () => sk.restack(1) },
        { label: 'to back', icon: '⤓', run: () => sk.restack(-1) },
        { label: 'dashed', icon: '┄', on: sel.every((s) => s.dash), run: () => sk.restyle({ dash: !sel.every((s) => s.dash) }) },
        { label: 'delete', icon: '✕', run: () => sk.removeSelected() },
        ...common,
      ];
    } else {
      title = sk.active ? 'tools' : 'draw';
      const tool = (t: Tool, label: string, icon: string): RadialItem => ({
        label, icon, on: sk.active && sk.tool === t,
        run: () => {
          if (!sk.active) sk.enter(this.radialCanvas ? { kind: 'block', id: this.radialCanvas } : { kind: 'free' }, { tool: t });
          else (sk.tool = t), (sk.sel = []);
        },
      });
      items = [
        tool('pen', 'pen', '✎'),
        tool('marker', 'highlighter', '▬'),
        tool('eraser', 'eraser', '⌫'),
        tool('select', 'lasso', '◌'),
        tool('arrow', 'arrow', '↗'),
        tool('rect', 'box', '▭'),
        tool('text', 'text', 'T'),
        tool('plot', 'graph', '∿'),
        ...common,
        ...(sk.active ? [{ label: 'done', icon: '✓', run: () => sk.exit() }] : []),
      ];
    }
    this.radial = { x, y, title, items, ...(pointer !== undefined ? { pointer } : {}) };
  }

  closeRadial() {
    this.radial = null;
  }

  /** An item of the ring chosen: done (a ring of its own, for colours, opens in its place). */
  pickRadial(it: RadialItem) {
    const r = this.radial;
    if (it.sub && r) {
      this.radial = { ...r, title: it.label, items: it.sub(), pointer: undefined };
      return;
    }
    this.radial = null;
    it.run?.();
    this.touch();
  }
  /** Where the palette opens when it isn't at the caret (the toolbar's draw button); page coordinates. */
  paletteAt = $state.raw<Rect | null>(null);
  dirty = $state(false);
  edits = 0;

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
    let keys = false;
    for (const k of Object.keys(this.room)) if (!(k in next)) delete this.spacers[k], (keys = true);
    for (const [k, v] of Object.entries(next)) {
      const cur = this.room[k];
      if (!cur) keys = true;
      // (a copy: the page's object keeps its values apart from the one it was given)
      if (!cur || cur.above !== v.above || cur.below !== v.below) this.spacers[k] = { ...v };
    }
    this.room = next;
    if (keys) this.roomKeys++;
  }
  /** Bumped when room is first made after an item, or taken away (the item is drawn afresh). */
  roomKeys = $state(0);
  spacerPasses = 0;
  spacerVersion = -1;
  /** A layout waiting for blocks to be drawn (see makeRoom). */
  drawQueued = false;
  /** Text selection captured when a command was run from the palette. */
  cmdSel: { s: Pos; e: Pos } | null = null;
  /** Where to go back to after a drawing started from inside a formula. */
  drawReturn: { b: number; o: number; mc: MCursor } | null = null;

  page: HTMLElement | null = null;

  prevMode: Mode = 'text';
  private pending = '';
  goalX: number | null = null;
  private undoStack: Snap[] = [];
  private redoStack: Snap[] = [];
  private lastKind = '';
  private lastTime = 0;
  private msgTimer: ReturnType<typeof setTimeout> | undefined;
  dragging = false;
  /** Last internal copy, so pasting it back keeps math intact. */
  private clip: { text: string; blocks: Item[][] } | null = null;

  constructor() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) this.doc = withMarkdown({ marks: [], ...JSON.parse(saved) });
      else (this.doc = welcomeDoc()), (this.file.name = 'welcome');
      this.derive(0, Infinity);
      this.showOutline = localStorage.getItem('notex.outline') === '1';
      const f = localStorage.getItem('notex.file');
      if (f) {
        const j = JSON.parse(f);
        this.file = { path: j.path ?? null, name: j.name ?? 'untitled', ...(j.id ? { id: j.id } : {}) };
        this.dirty = !!j.dirty;
      }
    } catch {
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
    if (this.edits !== this.touchedEdits) {
      this.touchedEdits = this.edits;
      this.markDirty();
      this.derive();
      // (numbers may have moved: references say what they point at now)
      this.relabelRefs();
    } else if (this.frame) this.frame = { rects: new Map(), ink: new Map() };
    // the caret out of folded sections
    if (this.b !== NOTE_B && this.doc.blocks[this.b]) this.keepOutOfFolds(this.lastB);
    this.lastB = this.b;
    // what shows of the markdown: set once an action is done (not followed live through
    // every write to the text, which would wake every character on the page each time)
    const rv = this.computeReveal(), old = this.reveal;
    const same = rv === old || (!!rv && !!old && rv.b === old.b && rv.hang === old.hang && rv.code?.first === old.code?.first && rv.code?.last === old.code?.last && rv.shown.size === old.shown.size && [...rv.shown].every((o) => old.shown.has(o)));
    if (!same) this.reveal = rv;
    this.version++;
  }
  private touchedEdits = 0;
  /** The caret's block after the last action (to tell which way it went into a fold). */
  private lastB = 0;
  /** Where each block was at the last action (for drawings on a block that's gone since). */
  private blockIndex = new Map<Id, number>();

  // ── snapshots (shared between undo states, autosave and lookups) ──

  /** The last snapshot of each live block, reused while the block is unchanged. */
  private blockSnaps = new WeakMap<Block, Block>();
  /** Every id inside a live block (items and math nodes), until the block is edited. */
  private idSets = new WeakMap<Block, Set<Id>>();
  /** Per-snapshot JSON, for autosave. */
  private blockJSON = new WeakMap<Block, string>();
  /** Per-snapshot parts of the file, for autosave (see FileParts). */
  fileParts: FileParts = new WeakMap();
  /** Word / formula counts of a live block, until it is edited. */
  private blockCounts = new WeakMap<Block, { words: number; maths: number }>();
  persistedEdits = -1;

  /**
   * Forget the snapshots of the blocks around the caret and the selection anchor:
   * edits only ever happen there. Called before edits (checkpoint) and after every
   * action that edited (touch).
   */
  private markDirty() {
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
    try {
      localStorage.setItem(STORAGE_KEY, this.docJSON(this.snapshot()));
      localStorage.setItem('notex.file', JSON.stringify({ ...this.file, dirty: this.dirty }));
    } catch {}
  }

  /** A plain snapshot of the document; unchanged blocks are shared with earlier snapshots. */
  snapshot(): Doc {
    return {
      blocks: this.doc.blocks.map((b) => this.snapBlock(b)),
      arrows: plainCopy(this.doc.arrows),
      marks: plainCopy(this.doc.marks),
      ...(this.doc.ink?.length ? { ink: plainCopy(this.doc.ink) } : {}),
      ...settingsOf(this.doc.settings),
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

  /** The document as JSON (the in-memory form), built from cached per-block JSON. */
  docJSON(d: Doc): string {
    const parts = d.blocks.map((b) => {
      let j = this.blockJSON.get(b);
      if (j === undefined) this.blockJSON.set(b, (j = JSON.stringify(b)));
      return j;
    });
    const ink = d.ink?.length ? `,"ink":${JSON.stringify(d.ink)}` : '';
    const settings = d.settings ? `,"settings":${JSON.stringify(d.settings)}` : '';
    return `{"blocks":[${parts.join(',')}],"arrows":${JSON.stringify(d.arrows)},"marks":${JSON.stringify(d.marks)}${ink}${settings}}`;
  }

  // ── tips ──

  /** A tip in the status bar, for a few seconds (see tip()). */
  tipText = $state('');
  private tipId = '';
  private tipTimer: ReturnType<typeof setTimeout> | undefined;
  private lastTip = -Infinity;
  /** How often each tip's moment came up this session (some wait for the second time). */
  private tipMoments: Record<string, number> = {};
  /** Each tip: times shown, and whether you've since done what it suggests (then never again). */
  private tipLog: Record<string, { shown?: number; learned?: true }> = (() => {
    try {
      return JSON.parse(localStorage.getItem('notex.tips') ?? '{}');
    } catch {
      return {};
    }
  })();

  private saveTips() {
    try {
      localStorage.setItem('notex.tips', JSON.stringify(this.tipLog));
    } catch {}
  }

  /**
   * The moment for a tip: show it, unless it's done its job (shown twice, or you've used
   * what it suggests), another tip was up in the last two minutes, a message is showing,
   * or this is before its `after`-th moment. Tips can be turned off in settings.
   */
  tip(id: string, text: string, after = 1) {
    const n = (this.tipMoments[id] = (this.tipMoments[id] ?? 0) + 1);
    const rec = this.tipLog[id] ?? {};
    if (!this.config.tips || n < after || rec.learned || (rec.shown ?? 0) >= 2 || this.message || performance.now() - this.lastTip < 120_000) return;
    this.tipLog[id] = { ...rec, shown: (rec.shown ?? 0) + 1 };
    this.saveTips();
    this.lastTip = performance.now();
    this.tipId = id;
    this.tipText = text;
    clearTimeout(this.tipTimer);
    this.tipTimer = setTimeout(() => (this.tipText = ''), 7000);
  }

  /** A tip for right after a message (the message goes first; the tip follows it). */
  tipLater(id: string, text: string, after = 1) {
    setTimeout(() => this.tip(id, text, after), 3600);
  }

  /** You've done what a tip suggests: it won't come up again. */
  learned(id: string) {
    if (this.tipLog[id]?.learned) return;
    this.tipLog[id] = { ...this.tipLog[id], learned: true };
    this.saveTips();
    if (this.tipId === id) this.tipText = '';
  }

  flash(msg: string) {
    this.tipText = '';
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
  replaceDoc(doc: Doc) {
    this.checkpoint('restore');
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

  load(doc: Doc, file: NoteFile, handle: FileSystemFileHandle | null = null) {
    // (the note being left: a version of it kept, as it is)
    void this.history.keep(false);
    // (a file read in, LaTeX: what it left out said once it's open)
    const { dropped, ...rest } = doc as Doc & { dropped?: string[] };
    if (dropped?.length) setTimeout(() => this.flash(`opened without its ${dropped.join(' and ')} (notes can't hold them)`));
    this.doc = rest;
    this.derive(0, Infinity);
    this.file = file;
    this.handle = handle;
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
    this.undoStack.push({ doc: this.snapshot(), b: this.b, o: this.o });
    if (this.undoStack.length > 500) this.undoStack.shift();
    this.redoStack = [];
  }

  private restore(from: Snap[], to: Snap[], what: string) {
    const s = from.pop();
    if (!s) return this.flash(`nothing to ${what}`);
    const before = this.snapshot();
    to.push({ doc: before, b: this.b, o: this.o, what: s.what });
    // Keep the live blocks that are unchanged (same snapshot) so they don't re-render;
    // only the blocks that differ are replaced (by copies: snapshots stay pristine).
    const live = new Map<Block, Block>();
    for (const blk of this.doc.blocks) {
      const snap = this.blockSnaps.get(blk);
      if (snap) live.set(snap, blk);
    }
    this.doc.blocks = s.doc.blocks.map((sb) => live.get(sb) ?? (structuredClone(sb) as Block));
    this.doc.arrows = structuredClone(s.doc.arrows);
    this.doc.marks = structuredClone(s.doc.marks);
    this.doc.ink = s.doc.ink ? structuredClone(s.doc.ink) : undefined;
    this.doc.settings = s.doc.settings ? { ...s.doc.settings } : undefined;
    this.doc.blocks.forEach((blk, i) => this.blockSnaps.set(blk, s.doc.blocks[i]));
    this.b = Math.min(s.b, this.doc.blocks.length - 1);
    this.o = Math.min(s.o, this.blk.items.length);
    this.anchor = null;
    this.lastKind = '';
    this.dirty = true;
    this.edits++;
    // (while drawing, undo keeps drawing; what's selected may be gone)
    if (this.mode === 'sketch') this.sketch.sel = this.sketch.sel.filter((id) => this.sketch.shapes().some((x) => x.id === id));
    else this.setMode('text');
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
    if (changed.every((i) => this.folded[i])) {
      let h = changed[0];
      while (h > 0 && (this.folded[h] || !this.doc.blocks[h].fold)) h--;
      const title = plainText(this.doc.blocks[h].items).replace(/^#+\s*/, '').trim();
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
  undo = () => this.takeBackNow(false) || (this.noteEd.note ? this.noteEd.noteUndo(-1) : this.restore(this.undoStack, this.redoStack, 'undo'));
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
    // (children, not a ':scope > .block' query: that still walks every descendant)
    f.blockEls ??= [...this.page!.children].filter((e) => e.classList.contains('block'));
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
  /** Id → the block it was last seen in. */
  private idHome = new Map<Id, Block>();
  private homeScanned = -1;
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
      const sig = `${Math.round(box.width)}x${Math.round(box.height)}|${el.textContent?.length}|${this.fontEpoch}`;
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

  private selectedItems(): Item[][] {
    const r = this.selection;
    if (!r) return [];
    const out: Item[][] = [];
    for (let b = r.s.b; b <= r.e.b; b++) {
      const items = this.noteEd.blockAt(b).items;
      out.push(items.slice(b === r.s.b ? r.s.o : 0, b === r.e.b ? r.e.o : items.length));
    }
    return out;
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
    const tail = last.items.slice(r.e.o);
    first.items.splice(r.s.o, Infinity, ...tail);
    if (r.e.b > r.s.b) this.doc.blocks.splice(r.s.b + 1, r.e.b - r.s.b);
    this.b = r.s.b;
    this.o = r.s.o;
    return true;
  }

  selectAll() {
    const last = this.doc.blocks.length - 1;
    this.anchor = { b: 0, o: 0 };
    this.b = last;
    this.o = this.doc.blocks[last].items.length;
    this.setMode('text');
  }

  // ───────────────────────── clipboard ─────────────────────────

  /** Handle a DOM copy/cut event. */
  copy(e: ClipboardEvent, cut: boolean) {
    if (this.mode === 'sketch') {
      if (this.sketch.editing) return;
      this.sketch.copy(e, cut);
      return this.touch();
    }
    const range = this.mathSelRange;
    if (this.mode === 'math' && range) {
      // Part of a formula: copy it as LaTeX, which pastes back as structure.
      const root = this.mathItem!.root;
      const nodes = M.rowAt(root, range.path).slice(range.s, range.e);
      e.clipboardData?.setData('text/plain', `$${toLatex(nodes)}$`);
      e.preventDefault();
      if (cut) {
        this.checkpoint();
        M.takeRange(root, this.mc, range.s, range.e);
        this.msel = null;
      }
      this.touch();
      return;
    }
    if (this.mode !== 'text' || !this.selection) return;
    const blocks = this.selectedItems();
    const r = this.selection;
    const cs = this.tables.cellSelection;
    const cellText = (items: Item[]) => itemsToText(items).replace(/\|/g, '\\|');
    let text: string;
    if (cs) {
      // cells: a markdown table of them
      const lines: string[] = [];
      for (let b = cs.rows[0]; b <= cs.rows[1]; b++) {
        const items = this.doc.blocks[b].items;
        const cells = cellSpans(items).slice(cs.cols[0], cs.cols[1] + 1);
        lines.push(`| ${cells.map(([s, e]) => cellText(items.slice(s, e))).join(' | ')} |`);
        if (b === cs.rows[0]) lines.push(separatorLine((this.doc.blocks[cs.table].aligns ?? []).slice(cs.cols[0], cs.cols[1] + 1), cells.length));
      }
      text = lines.join('\n');
    } else {
      // whole rows among other lines: their markdown (a header with its separator line)
      text = blocks
        .map((items, i) => {
          const blk = this.doc.blocks[r.s.b + i];
          if (blk?.kind !== 'tr' || r.s.b === r.e.b) return itemsToText(items);
          const line = rowMarkdown(blk.items, itemsToText);
          return blk.head ? `${line}\n${separatorLine(blk.aligns ?? [], cellSpans(blk.items).length)}` : line;
        })
        .join('\n');
    }
    e.clipboardData?.setData('text/plain', text);
    e.preventDefault();
    // (tables paste back from their markdown)
    const rows = cs || blocks.some((_, i) => this.doc.blocks[r.s.b + i]?.kind === 'tr');
    this.clip = rows ? null : { text, blocks: $state.snapshot(blocks) as Item[][] };
    if (cut) {
      this.checkpoint();
      this.deleteSelection();
    }
    this.touch();
  }

  /** Handle a DOM paste event. */
  paste(e: ClipboardEvent) {
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (this.mode === 'sketch' && this.sketch.editing) return;
    e.preventDefault();
    if (this.mode === 'sketch') return void (this.sketch.paste(text), this.touch());
    // an image (a screenshot, one copied from a page): as an image
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (files.length && !this.noteEd.note && this.mode !== 'math') return void this.insertImages(files);
    this.pasteText(text);
  }

  // ── images ──

  /** Files dropped on the page: images go where they were dropped. */
  dropFiles(e: DragEvent) {
    const all = [...(e.dataTransfer?.files ?? [])];
    // a note, a markdown or a LaTeX file dropped on the page: opened
    const note = all.find((f) => F.isForeign(f.name) || f.name.toLowerCase().endsWith(`.${F.EXT}`));
    if (note) {
      e.preventDefault();
      void this.openDropped(note);
      return;
    }
    const files = all.filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    this.withFrame(() => {
      if (this.noteEd.note) this.noteEd.commitNote();
      if (this.mode !== 'text') this.setMode('text');
      const h = this.hitTest(e.clientX, e.clientY);
      if (h) (this.b = h.pos.b), (this.o = h.pos.o), (this.anchor = null);
    });
    void this.insertImages(files);
  }

  /** A note, markdown or LaTeX file dropped on the page: opened as a note (kept in the browser, or unsaved on the desktop). */
  private async openDropped(f: File) {
    let doc: Doc;
    try {
      doc = F.readDoc(f.name, await f.text());
    } catch (e) {
      return this.flash(`couldn't open ${f.name}: ${e}`);
    }
    if (!(await this.files.okToReplace())) return;
    this.load(doc, { path: null, name: F.baseName(f.name), ...(F.isDesktop() ? {} : { id: uid() }) });
    if (!F.isDesktop()) await this.files.keepInBrowser();
  }

  /** \markdown: a copy of the note saved as a markdown file (drawings aren't in it: said so). */
  async saveMarkdownCopy() {
    const { text, lost } = docToMarkdown($state.snapshot(this.doc) as Doc, this.numbering);
    try {
      const where = await F.saveMarkdown(this.file.name, text);
      if (where) this.flash(`saved ${F.baseName(where)}.md${lost ? ` (without its ${lost === 1 ? 'drawing' : `${lost} drawings`}, which markdown can't hold)` : ''}`);
    } catch (e) {
      this.flash(`couldn't save: ${e}`);
    }
  }

  /** \image: choose image files to put in at the caret. */
  async chooseImages() {
    const files = await pickImageFiles();
    if (files.length) await this.insertImages(files);
  }

  /**
   * Put images in at the caret, each a block of its own (an empty line becomes them;
   * a line with text is split around them), and carry on typing after them.
   */
  async insertImages(files: Blob[]) {
    const got: { src: string; w: number }[] = [];
    for (const f of files) {
      try {
        got.push(await imageSrc(f));
      } catch {
        this.flash("couldn't read that image");
      }
    }
    if (!got.length || this.noteEd.note) return;
    this.withFrame(() => {
      if (this.mode === 'math') this.exitMath(true);
      if (this.mode !== 'text') this.setMode('text');
      this.checkpoint();
      this.deleteSelection();
      const blk = this.blk;
      const imgs = got.map(({ src, w }) => Object.assign(block([], 'img'), { src, w }));
      const blocks = this.doc.blocks;
      if (!blk.items.length && !isFigure(blk.kind)) {
        // an empty line: the images, then the line to go on typing on
        blocks.splice(this.b, 0, ...imgs);
        this.b += imgs.length;
      } else if (this.o === 0 && !isFigure(blk.kind)) {
        blocks.splice(this.b, 0, ...imgs);
        this.b += imgs.length;
      } else {
        const rest = blk.items.splice(this.o);
        blocks.splice(this.b + 1, 0, ...imgs, block(rest));
        this.b += imgs.length + 1;
        this.o = 0;
      }
      this.o = 0;
      this.anchor = null;
      this.touch();
    });
  }

  /**
   * Put a figure block (a diagram) at the caret: on an empty line, there; at a line's start,
   * before it; otherwise the line is split round it. One undo step.
   */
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
        const rest = blk.items.splice(this.o);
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

  /** Width of an image block, by hand (the mouse on its corner, or Alt+← →). */
  setImageWidth(b: number, w: number, step = false) {
    const blk = this.doc.blocks[b];
    if (blk?.kind !== 'img') return;
    // (its width at no zoom: the page's too)
    const max = (this.page?.clientWidth ?? 2000) / this.zoom;
    this.withFrame(() => {
      if (step) this.checkpoint('style');
      blk.w = Math.round(Math.max(40, Math.min(max, w)));
      this.touch();
    });
  }

  /** Start resizing an image by hand: the caret goes to it (one undo step for the drag). */
  beginImageResize(b: number) {
    this.withFrame(() => {
      if (this.noteEd.note) this.noteEd.commitNote();
      this.setMode('text');
      this.b = b;
      this.o = this.doc.blocks[b].items.length;
      this.anchor = null;
      this.checkpoint();
      this.touch();
    });
  }

  /** Paste text at the caret (into the formula or note being edited, if any). */
  pasteText(text: string) {
    // a note is one line
    if (this.noteEd.note) text = text.replace(/\s*\r?\n\s*/g, ' ');
    if (this.mode === 'math') {
      this.checkpoint();
      const range = this.mathSelRange;
      if (range) M.takeRange(this.mathItem!.root, this.mc, range.s, range.e);
      this.msel = null;
      M.insertParsed(this.mathItem!.root, this.mc, parseLatex(text));
      this.touch();
      return;
    }
    if (this.mode !== 'text') return;
    this.checkpoint();
    this.deleteSelection();
    if (this.tables.tableRow()) return this.tables.pasteInTable(text);
    if (this.blk.kind === 'p' && this.b !== NOTE_B && this.tables.pasteTable(text)) return;
    // our own copy comes back as it was; anything else is read for its math and markdown
    const blocks: PastedBlock[] =
      this.blk.kind === 'code'
        ? text.replace(/\r\n?/g, '\n').replace(/\t/g, '  ').split('\n').map((l) => ({ kind: 'p', items: chars(l) }))
        : this.clip && this.clip.text === text
          ? this.clip.blocks.map((items) => ({ kind: 'p', items: items.map(cloneItem) }))
          : parsePaste(text);
    const blk = this.blk;
    // pasted onto an empty line: it takes the first pasted line's kind (a heading, a list item)
    if (!blk.items.length && blocks.length > 1 && this.b !== NOTE_B) {
      blk.kind = blocks[0].kind;
      if (blocks[0].indent) blk.indent = blocks[0].indent;
      if (blocks[0].marker) blk.marker = blocks[0].marker;
    }
    const tail = blk.items.splice(this.o);
    blk.items.push(...blocks[0].items);
    if (blocks.length === 1) {
      this.o += blocks[0].items.length;
      blk.items.push(...tail);
    } else {
      const rest = blocks.slice(1).map((p) => Object.assign(block(p.items, p.kind), p.indent ? { indent: p.indent } : {}, p.marker ? { marker: p.marker } : {}));
      const last = rest[rest.length - 1];
      this.o = last.items.length;
      last.items.push(...tail);
      this.doc.blocks.splice(this.b + 1, 0, ...rest);
      this.b += rest.length;
    }
    this.derive(this.b - blocks.length, this.b + 1);
    this.touch();
  }

  // ───────────────────────── mouse ─────────────────────────

  /** Caret position nearest to a viewport point, or a math target if the point is on math. */
  /** The text or formula element at a point, looking through drawings (their click targets catch the pointer). */
  private under(x: number, y: number): Element | undefined {
    return document.elementsFromPoint(x, y).find((e) => !e.closest('svg.marks, svg.arrows, .dlabel'));
  }

  hitTest(x: number, y: number): { pos: Pos; math?: { item: MathItem; id: Id | null; after: boolean } } | null {
    if (!this.page) return null;
    const hit = this.under(x, y);
    const mel = hit?.closest('.math');
    if (hit && mel && this.page.contains(mel)) {
      const r = this.mathAt(mel, hit, x, y);
      if (r) return r;
    }
    return this.textAt(x, y);
  }

  /** On a formula (element `mel`, `hit` the element under the point): the node there. */
  mathAt(mel: Element, hit: Element, x: number, y: number): { pos: Pos; math: { item: MathItem; id: Id | null; after: boolean; slot?: Step[] } } | null {
    {
      const pos = this.findItem(mel.getAttribute('data-nx')!);
      if (pos) {
        // On a glyph (a letter, an operator, a delimiter): the node it belongs to. On
        // empty layout boxes, gaps and lines (between symbols, above short letters, a
        // fraction bar, KaTeX's stacked rows over a whole fraction): the nearest symbol,
        // not whatever structure happens to contain the point.
        let node = hit!.closest('[data-nx], [data-nxslot]');
        // (KaTeX's layout spans hold a zero-width space: that is not a glyph; and a glyph
        // only where its ink is: a matrix's row reaches, invisibly, over the row below)
        const inInk = () => {
          const rg = sharedRange();
          rg.selectNodeContents(hit!);
          return [...rg.getClientRects()].some((r) => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1);
        };
        const onGlyph = /[^\s\u200b\u2060\ufeff]/.test(hit!.textContent ?? '') && !hit!.querySelector('[data-nx]') && node !== mel && inInk();
        if (!onGlyph) {
          let nd = Infinity;
          for (const e of mel.querySelectorAll('[data-nx], [data-nxslot]')) {
            if (e.querySelector('[data-nx], [data-nxslot]')) continue;
            const r = e.getBoundingClientRect();
            if (!r.width && !r.height) continue;
            const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
            if (d < nd) (nd = d), (node = e);
          }
        }
        const item = this.noteEd.blockAt(pos.b).items[pos.o] as MathItem;
        // (an empty slot: into it)
        const slot = node?.getAttribute('data-nxslot');
        if (slot) return { pos, math: { item, id: null, after: false, slot: slotPath(slot) } };
        const id = node && node !== mel ? node.getAttribute('data-nx') : null;
        const r = node?.getBoundingClientRect();
        return { pos, math: { item, id, after: !r || x > r.left + r.width / 2 } };
      }
    }
    return null;
  }

  /** The caret stop nearest a point in the page's text. */
  private textAt(x: number, y: number): { pos: Pos } | null {
    if (!this.page) return null;
    // Find the block under (or nearest to) y, then the nearest caret stop on that line.
    const blocks = [...this.page.children].filter((e) => e.classList.contains('block'));
    let bi = 0, bd = Infinity;
    blocks.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      if (d < bd) (bd = d), (bi = i);
    });
    const items = this.doc.blocks[bi]?.items;
    if (!items) return null;
    let best = { o: items.length, d: Infinity };
    for (let o = 0; o <= items.length; o++) {
      const r = this.stopRect(bi, o);
      if (!r) continue;
      const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      const d = dy * 1000 + Math.abs(r.left - x);
      if (d < best.d) best = { o, d };
      // the right edge of the last item on a line is also a stop
      if (o < items.length) {
        const d2 = dy * 1000 + Math.abs(r.right - x);
        if (d2 < best.d) best = { o: o + 1, d: d2 };
      }
    }
    return { pos: { b: bi, o: best.o } };
  }

  findItem(id: Id): Pos | null {
    if (this.noteEd.note) {
      const o = this.noteEd.note.blk.items.findIndex((i) => i.id === id);
      if (o >= 0) return { b: NOTE_B, o };
    }
    for (let b = 0; b < this.doc.blocks.length; b++) {
      const o = this.doc.blocks[b].items.findIndex((i) => i.id === id);
      if (o >= 0) return { b, o };
    }
    return null;
  }

  mouseDown(e: MouseEvent) {
    this.withFrame(() => this.mouseDownInner(e));
  }

  /** A tap (a finger, when fingers don't reach the page by themselves): a click there. */
  tap(x: number, y: number) {
    // (a box to tick, a fold mark: as a click on them; a link or a reference: followed)
    const el = document.elementFromPoint(x, y);
    const tick = el?.closest('[data-tick]') as HTMLElement | null, fold = el?.closest('[data-fold]') as HTMLElement | null;
    if (tick) return this.toggleCheck(+tick.dataset.tick!), this.touch();
    if (fold) return this.toggleFold(+fold.dataset.fold!), this.touch();
    const follow = !!el?.closest('.ch.ln, .math.ref');
    const ev = { clientX: x, clientY: y, button: 0, detail: 1, shiftKey: false, altKey: false, ctrlKey: follow, preventDefault() {} } as unknown as MouseEvent;
    this.mouseDown(ev);
    this.mouseUp();
  }

  private mouseDownInner(e: MouseEvent) {
    // (the find bar stays open, but typing goes to the page again: its matches still
    // highlighted, Ctrl+F to go back to it)
    const a = document.activeElement;
    if (a instanceof HTMLInputElement && a.closest('.findbar')) a.blur();
    if (this.menus.menu) {
      this.menus.menu = null;
      e.preventDefault();
      return;
    }
    if (e.button !== 0) return;
    e.preventDefault();
    // a click on the text while drawing (outside the diagram): back to the text
    if (this.mode === 'sketch') this.sketch.exit();
    if (e.altKey && (this.mode === 'text' || this.mode === 'math' || this.mode === 'style') && this.beginAltDraw(e)) return;
    if (this.mode === 'pick') {
      const id = (this.under(e.clientX, e.clientY)?.closest('[data-nx]') as HTMLElement | null)?.dataset.nx;
      const loc = id ? this.drawings.locFromId(id) : null;
      if (loc) {
        this.pick!.loc = loc;
        this.drawings.pickKey('Enter');
      }
      this.touch();
      return;
    }
    const h = this.hitTest(e.clientX, e.clientY);
    if (!h) return;
    if (!h.math) h.pos = this.tables.snapClick(h.pos, e.clientX, e.clientY);
    if (this.mode === 'palette') this.commands.closePalette();
    // a reference: ctrl+click follows it; a click puts the caret beside it (it's one thing)
    if (h.math && isRefItem(h.math.item) && !e.shiftKey) {
      if (e.ctrlKey || e.metaKey) {
        this.followRef((h.math.item.root[0] as MSym).ref!);
        this.touch();
        return;
      }
      h.pos = { b: h.pos.b, o: h.pos.o + (h.math.after ? 1 : 0) };
      delete h.math;
    }
    // a link: ctrl+click opens it
    if (!h.math && (e.ctrlKey || e.metaKey) && !e.shiftKey && this.openLinkAt(h.pos)) return;
    // clicking away from a note being typed keeps it, as leaving a text field would
    if (this.noteEd.note) this.noteEd.commitNote();
    this.styling = null;
    this.hints = null;
    // clicking again on the spot selects more: a word, the paragraph, everything (in a
    // formula: the piece clicked, the formula, its paragraph)
    if (e.detail >= 2 && !e.shiftKey && this.multiClick(h, e.detail)) return;
    if (h.math && !e.shiftKey) {
      this.anchor = null;
      this.msel = null;
      this.b = h.pos.b;
      this.o = h.pos.o;
      this.mc = this.mathPos(h.math);
      this.setMode('math');
      // dragging from here selects inside the formula
      this.mathDrag = { b: h.pos.b, o: h.pos.o, from: { path: [...this.mc.path], off: this.mc.off } };
      this.dragging = true;
      return;
    }
    this.moveTo(h.pos, e.shiftKey);
    if (!e.shiftKey) this.anchor = { ...h.pos };
    this.dragging = true;
    this.goalX = null;
    this.setMode('text');
  }

  /** Select by repeated clicks (see mouseDownInner): `n` clicks at `h`. */
  private multiClick(h: { pos: Pos; math?: { item: MathItem; id: Id | null; after: boolean } }, n: number): boolean {
    const b = h.pos.b, blk = this.doc.blocks[b];
    if (!blk) return false;
    this.dragging = false;
    this.mathDrag = null;
    const select = (s: Pos, e: Pos) => {
      this.anchor = s;
      this.b = e.b;
      this.o = e.o;
      this.goalX = null;
      this.setMode('text');
    };
    const paragraph = () => select({ b, o: 0 }, { b, o: blk.items.length });
    if (h.math) {
      if (n >= 4) return paragraph(), true;
      const item = h.math.item;
      this.anchor = null;
      this.b = b;
      this.o = h.pos.o;
      if (n === 3) {
        this.mc = { path: [], off: item.root.length };
        this.setMode('math');
        this.msel = 0;
        return true;
      }
      // the piece clicked: its group (with its scripts) in its row
      const f = h.math.id ? findNode(item.root, h.math.id) : null;
      const cur = this.mathPos(h.math);
      const path = f ? f.path : cur.path, i = f ? f.i : Math.max(0, cur.off - 1);
      const g = groups(M.rowAt(item.root, path)).find(([s, e]) => i >= s && i <= e);
      if (!g) return false;
      this.mc = { path: [...path], off: g[1] + 1 };
      this.setMode('math');
      this.msel = g[0];
      return true;
    }
    if (n >= 4) {
      const last = this.doc.blocks.length - 1;
      return select({ b: 0, o: 0 }, { b: last, o: this.doc.blocks[last].items.length }), true;
    }
    if (n === 3) {
      // (in a table: the cell's text, not the whole row)
      const cell = this.tables.cellSpans(b)?.find(([s, e]) => h.pos.o >= s && h.pos.o <= e);
      return cell ? select({ b, o: cell[0] }, { b, o: cell[1] }) : paragraph(), true;
    }
    // the word (or the run of spaces) clicked; just past a word's end, that word (in a
    // table, within its cell: the walls are no part of it)
    const items = blk.items;
    const word = (it?: Item) => it?.t === 'c' && !isSpace(it) && !isWall(it);
    const space = (it?: Item) => !!it && isSpace(it);
    let a = h.pos.o;
    if (!word(items[a]) && word(items[a - 1])) a--;
    const kind = word(items[a]) ? word : space(items[a]) ? space : null;
    if (!kind) return false;
    let z = a;
    while (a > 0 && kind(items[a - 1])) a--;
    while (z < items.length && kind(items[z])) z++;
    select({ b, o: a }, { b, o: z });
    return true;
  }

  /** The caret position inside a formula for a hit. */
  mathPos(m: { item: MathItem; id: Id | null; after: boolean; slot?: Step[] }): MCursor {
    if (m.slot && M.rowAt(m.item.root, m.slot)) return { path: m.slot.map((p) => ({ ...p })), off: 0 };
    const found = m.id ? findNode(m.item.root, m.id) : null;
    if (!found) return { path: [], off: m.after ? m.item.root.length : 0 };
    // after a base means after its scripts too (not wedged between them)
    const row = M.rowAt(m.item.root, found.path);
    let off = found.i + (m.after ? 1 : 0);
    if (m.after) while (!M.isStop(row, off)) off++;
    const cur = { path: found.path, off };
    M.toStop(m.item.root, cur, 1); // at a script's left edge: into the script
    return cur;
  }

  /** A drag that started inside a formula: where, and the caret position it started at. */
  private mathDrag: { b: number; o: number; from: MCursor } | null = null;

  /**
   * Select from the drag's start to `to` inside the formula. Both ends are taken to
   * the deepest row containing both: an end inside a structure (a fraction, a root…)
   * there stands for the whole structure, as with Shift+arrows growing out of a box.
   */
  private dragMathSel(from: MCursor, to: MCursor) {
    const root = this.mathItem!.root;
    let d = 0;
    while (d < from.path.length && d < to.path.length && from.path[d].i === to.path[d].i && from.path[d].s === to.path[d].s) d++;
    const span = (c: MCursor): [number, number] => (c.path.length > d ? [c.path[d].i, c.path[d].i + 1] : [c.off, c.off]);
    const [a0, a1] = span(from), [b0, b1] = span(to);
    // same structure at the common row (both ends inside it): its parts' order decides
    // (numerator before denominator); offsets in different rows say nothing
    const forward = b0 !== a0 ? b0 > a0 : b1 !== a1 ? b1 > a1 : from.path.length > d && to.path.length > d ? to.path[d].s >= from.path[d].s : to.off >= from.off;
    const row = M.rowAt(root, from.path.slice(0, d));
    // a base takes its scripts along
    const grow = (e: number) => {
      while (e < row.length && row[e].k === 'cmd' && CMDS[(row[e] as MCmd).name]?.script) e++;
      return e;
    };
    this.mc = { path: from.path.slice(0, d), off: forward ? grow(Math.max(a1, b1)) : Math.min(a0, b0) };
    this.msel = forward ? Math.min(a0, b0) : grow(Math.max(a1, b1));
    if (this.msel === this.mc.off) this.msel = null;
  }

  // ── notes and the mouse ──

  /** Where the selected shape's resize handles go (page coordinates). */
  markEnds = $state<{ id: Id; a: { x: number; y: number }; b: { x: number; y: number } } | null>(null);

  /** The drawing under the mouse (its outline or its note), highlighted with its note. */
  hovered = $state<Id | null>(null);

  hover(id: Id, on: boolean) {
    if (on) this.hovered = id;
    else if (this.hovered === id) this.hovered = null;
  }

  /** A press on a note: a drag from it moves the note. */
  private noteDrag: { id: Id; x: number; y: number; moved: boolean; from?: NoteAt } | null = null;
  /** The note being dragged (it follows the mouse directly, without easing). */
  draggedNote = $state<Id | null>(null);

  /** The note element for a drawing (not the offscreen one notes are measured with). */
  noteEl(id: Id): HTMLElement | null {
    return this.page?.querySelector<HTMLElement>(`.dlabel[data-id="${id}"]`) ?? null;
  }

  /**
   * A press on a note. In the note being typed: place the caret there (Shift extends the
   * selection, a double press takes the word, a triple one everything). Otherwise: select
   * its drawing, and a drag from here moves the note.
   */
  noteDown(id: Id, e: MouseEvent) {
    if (e.button === 1) return this.deleteDrawing(id);
    this.withFrame(() => {
      this.menus.menu = null;
      if (this.noteEd.note?.id === id) {
        // in the note being typed: as a click on the page's text would
        const h = this.noteEd.noteHit(e.clientX, e.clientY);
        if (!h) return;
        const items = this.noteEd.note.blk.items;
        if (e.detail >= 3) {
          this.anchor = { b: NOTE_B, o: 0 };
          this.o = items.length;
          if (this.mode !== 'text') this.setMode('text');
        } else if (e.detail === 2 && !h.math) {
          let a = h.pos.o, z = h.pos.o;
          const word = (it?: Item) => it?.t === 'c' && !isSpace(it);
          while (a > 0 && word(items[a - 1])) a--;
          while (z < items.length && word(items[z])) z++;
          this.anchor = { b: NOTE_B, o: a };
          this.o = z;
        } else if (h.math && !e.shiftKey) {
          this.anchor = null;
          this.msel = null;
          this.o = h.pos.o;
          this.mc = this.mathPos(h.math);
          this.setMode('math');
          this.mathDrag = { b: NOTE_B, o: h.pos.o, from: { path: [...this.mc.path], off: this.mc.off } };
          this.dragging = true;
        } else {
          if (this.mode !== 'text') this.setMode('text');
          this.moveTo(h.pos, e.shiftKey);
          if (!e.shiftKey) this.anchor = { ...h.pos };
          this.dragging = true;
        }
        this.touch();
        return;
      }
      if (this.styling !== id || this.mode !== 'style') this.drawings.selectDrawing(id);
      this.noteDrag = { id, x: e.clientX, y: e.clientY, moved: false };
      this.touch();
    });
  }

  /** A drag on a drawing itself: a shape moves to what's under the mouse, an arrow bends. */
  private bodyDrag: { id: Id; x: number; y: number; moved: boolean; count: number; grab: number } | null = null;
  /** Something is being dragged (the toolbar steps aside). */
  dragBusy = $state(false);

  /**
   * A press on a drawing's outline: select it; a drag from there moves a shape onto
   * another word or symbol (keeping its size, held where it was grabbed) or bends an
   * arrow through the mouse. A middle press deletes it.
   */
  drawingDown(id: Id, e: MouseEvent) {
    if (e.button === 1) return this.deleteDrawing(id);
    if (e.button !== 0) return;
    this.withFrame(() => {
      this.menus.menu = null;
      if (this.styling !== id || this.mode !== 'style') this.drawings.selectDrawing(id);
      // which of the shape's pieces was grabbed: it stays under the mouse
      const m = this.doc.marks.find((x) => x.id === id);
      let count = 1, grab = 0;
      if (m) {
        const us = this.unitsOf(this.drawings.locForIds(m.at));
        count = us.length;
        let best = Infinity;
        us.forEach((u, k) => {
          const r = this.rectOfIds(this.drawings.anchorIds(u));
          const d = r ? Math.abs(r.x + r.w / 2 - e.clientX) : Infinity;
          if (d < best) (best = d), (grab = k);
        });
      }
      this.bodyDrag = { id, x: e.clientX, y: e.clientY, moved: false, count, grab };
      this.touch();
    });
  }

  /** The single targets (words, math groups) a range is made of. */
  private unitsOf(l: Loc): Loc[] {
    if (l.k === 'word') return this.drawings.wordsIn(l.b).filter((w) => w.s >= l.s && w.e <= l.e);
    if (l.k === 'node') {
      const gs = groups(M.rowAt((this.doc.blocks[l.b].items[l.o] as MathItem).root, l.path));
      return gs.filter(([i, j]) => i >= l.i && j <= l.j).map(([i, j]) => ({ ...l, i, j }));
    }
    return [l];
  }

  /** The targets alongside one: the words of its paragraph, the groups of its formula row. */
  private unitsAround(l: Loc): Loc[] {
    if (l.k === 'word') return this.drawings.wordsIn(l.b);
    if (l.k === 'node') return groups(M.rowAt((this.doc.blocks[l.b].items[l.o] as MathItem).root, l.path)).map(([i, j]) => ({ ...l, i, j }));
    return [l];
  }

  private dragBody(e: MouseEvent) {
    const bd = this.bodyDrag!;
    const m = this.doc.marks.find((x) => x.id === bd.id), a = this.doc.arrows.find((x) => x.id === bd.id);
    if (!m && !a) return void (this.bodyDrag = null);
    if (!bd.moved) {
      if (Math.hypot(e.clientX - bd.x, e.clientY - bd.y) < 4) return;
      bd.moved = true;
      this.dragBusy = true;
      this.checkpoint();
      if (m) this.learned('drag-shape');
    }
    if (a) {
      const fr = this.rectOfIds(a.from), tr = this.rectOfIds(a.to);
      if (fr && tr) this.setCurve(a, curveThrough(fr, tr, { x: e.clientX, y: e.clientY }, { from: a.fromAt, to: a.toAt }));
      return this.touch();
    }
    // the shape lands on what's under the mouse, the grabbed piece there, as many pieces as before
    const id = (this.under(e.clientX, e.clientY)?.closest('[data-nx]') as HTMLElement | null)?.dataset.nx;
    const t = id ? this.drawings.locFromId(id) : null;
    if (!t) return;
    const around = this.unitsAround(t);
    const ti = Math.max(0, around.findIndex((u) => this.drawings.sameLoc(u, t)));
    const start = Math.max(0, Math.min(ti - bd.grab, around.length - bd.count));
    const end = Math.min(around.length - 1, start + bd.count - 1);
    const span = start === end ? around[start] : (this.drawings.spanLoc(around[start], around[end]) ?? t);
    const ids = this.drawings.anchorIds(span);
    if (ids.length && ids.join() !== m!.at.join()) m!.at = ids;
    this.touch();
  }

  /** Remove a drawing (middle-click, the toolbar's ✕). */
  deleteDrawing(id: Id) {
    this.withFrame(() => {
      const ai = this.doc.arrows.findIndex((x) => x.id === id), mi = this.doc.marks.findIndex((x) => x.id === id);
      if (ai < 0 && mi < 0) return;
      this.checkpoint();
      if (ai >= 0) this.doc.arrows.splice(ai, 1);
      else this.doc.marks.splice(mi, 1);
      this.menus.menu = null;
      if (this.styling === id) this.drawings.endDrawing();
      this.touch();
    });
  }

  /** Change a shape's kind / a drawing's colour (the toolbar). */
  setMarkKind(id: Id, kind: MarkKind) {
    const m = this.doc.marks.find((x) => x.id === id);
    if (!m || m.kind === kind) return;
    this.withFrame(() => { this.checkpoint('style'); m.kind = kind; this.lastMarkKind = kind; this.touch(); });
  }

  setInk(id: Id, color: string) {
    const d = this.drawing(id);
    if (!d || (d.color ?? '') === color) return;
    this.withFrame(() => { this.checkpoint('style'); d.color = color || undefined; this.touch(); });
  }

  /** Run one of a drawing's actions by name (the toolbar). */
  runAction(id: Id, name: string) {
    this.withFrame(() => {
      if (this.styling !== id || this.mode !== 'style') this.drawings.selectDrawing(id);
      this.drawings.drawingActions(id).find((a) => a.name === name)?.run();
      this.touch();
    });
  }

  /**
   * The wheel near the selected drawing (anywhere around it, its note, what it marks, its
   * toolbar): a shape's kind, an arrow's bend; with Shift, the colour. Once started it goes
   * on until the mouse moves, even if the drawing changes from under it. Elsewhere the page
   * scrolls as usual.
   */
  private wheelAcc = 0;
  /** Where a wheel gesture on a drawing started (it holds while the mouse stays there). */
  private wheelLock: { id: Id; x: number; y: number } | null = null;
  wheel(e: WheelEvent) {
    // ctrl+wheel (a trackpad's pinch, too): zoom, round the pointer
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      this.setZoom(this.zoom * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.006), e);
      return;
    }
    // over a selected graph, while drawing: it zooms
    if (this.mode === 'sketch' && this.sketch.wheelGraph(e)) return;
    if (this.mode !== 'style' || !this.styling) return;
    const id = this.styling, lk = this.wheelLock;
    const held = !!lk && lk.id === id && Math.hypot(e.clientX - lk.x, e.clientY - lk.y) < 4;
    if (!held) {
      const z = this.drawingZone(id), o = this.page?.getBoundingClientRect();
      const x = e.clientX - (o?.left ?? 0), y = e.clientY - (o?.top ?? 0), M = 28;
      const near = !!z && x > z.x - M && x < z.x + z.w + M && y > z.y - M && y < z.y + z.h + M;
      if (!near && !(e.target as Element | null)?.closest?.('.dbar')) return;
      this.wheelLock = { id, x: e.clientX, y: e.clientY };
    }
    e.preventDefault();
    const d = this.drawing(id);
    if (!d) return;
    // (Shift turns the wheel sideways in some browsers)
    const delta = e.deltaY || e.deltaX;
    // one step per notch; a touchpad's many small deltas add up to one
    this.wheelAcc += delta;
    if (Math.abs(this.wheelAcc) < 40) return;
    this.learned('wheel');
    const dir = this.wheelAcc > 0 ? 1 : -1;
    this.wheelAcc = 0;
    this.withFrame(() => {
      this.checkpoint('style');
      if (e.shiftKey) d.color = INKS[(INKS.indexOf((d.color ?? '') as (typeof INKS)[number]) + dir + INKS.length) % INKS.length] || undefined;
      else if ('kind' in d) d.kind = MARK_KINDS[(MARK_KINDS.indexOf(d.kind) + dir + MARK_KINDS.length) % MARK_KINDS.length];
      else d.bend = round(d.bend - 0.1 * dir * (this.arrowGeos[d.id]?.dir ?? 1));
      this.touch();
    });
  }

  /**
   * Where the toolbar goes (page coordinates): above the selected drawing and its note,
   * or below them when there's no room above.
   */
  /** Where the selected drawing's bar goes (page coordinates: its middle), and where the page is in the window. */
  get barAt(): { x: number; y: number; below: boolean; pageLeft: number; pageTop: number } | null {
    if (this.mode !== 'style' || !this.styling || this.menus.menu || this.dragBusy) return null;
    // (measured again when the window changes size: the page may have moved in it)
    void innerWidth.current, innerHeight.current;
    const o = this.page?.getBoundingClientRect();
    const parts = this.drawingParts(this.styling);
    if (!parts.length || !o) return null;
    // clear of the drawing, its note and what it marks (a brace sits under its text)
    const d = this.drawing(this.styling);
    const r = union(parts)!;
    // ...and of the text, notes and shapes around it, if it can be: try further out above
    // and below, and take whichever side needed less (above when it's a tie)
    const W = 'at' in (d ?? {}) ? 360 : 330, H = 30, cx = r.x + r.w / 2;
    const around = [
      ...[...this.page!.querySelectorAll('.dlabel[data-id]')].map((e) => relTo(fromDOM(e.getBoundingClientRect()), o)),
      ...Object.values(this.markGeos).map((g) => g.bounds),
      ...parts.slice(2).flatMap((t) => {
        const blk = this.el(('at' in (d ?? {}) ? (d as Mark).at : (d as Arrow).from)[0])?.closest('.block');
        return blk ? this.blockInk(blk).map((q) => relTo(q, o)).filter((q) => q.y < t.y + t.h + 40 && q.y + q.h > t.y - 40) : [];
      }),
    ];
    const clear = (y: number) => !around.some((q) => q.x < cx + W / 2 && q.x + q.w > cx - W / 2 && q.y < y + H && q.y + q.h > y);
    const fits = (top: number) => o.top + top > 34;
    let best: { y: number; below: boolean; d: number } | null = null;
    for (let d = 0; d <= 60 && !best; d += 6) {
      const up = r.y - 8 - H - d, down = r.y + r.h + 8 + d;
      if (fits(up) && clear(up)) best = { y: up + H, below: false, d };
      else if (clear(down)) best = { y: down, below: true, d };
    }
    best ??= fits(r.y - 8 - H) ? { y: r.y - 8, below: false, d: 0 } : { y: r.y + r.h + 8, below: true, d: 0 };
    // (kept in the window by its own width: see DrawingBar)
    return { x: cx, y: best.y, below: best.below, pageLeft: o.left, pageTop: o.top };
  }

  /**
   * The pieces of a drawing on the page (page coordinates): the drawing, its note (when it
   * has one) and what it marks (an arrow: both ends).
   */
  private drawingParts(id: Id): Rect[] {
    const r0 = this.drawings.drawingRect(id), o = this.page?.getBoundingClientRect();
    if (!r0 || !o) return [];
    const parts = [r0];
    const el = this.noteEl(id);
    parts.push(el ? relTo(fromDOM(el.getBoundingClientRect()), o) : r0);
    const d = this.drawing(id);
    for (const ids of d ? ('at' in d ? [d.at] : [d.from, d.to]) : []) {
      const t = this.rectOfIds(ids);
      if (t) parts.push(relTo(t, o));
    }
    return parts;
  }

  /** All of a drawing's pieces in one box (page coordinates). */
  private drawingZone(id: Id): Rect | null {
    return union(this.drawingParts(id));
  }

  /** Double-click on a note: type in it, the caret where it was clicked. */
  noteDblClick(id: Id, e: MouseEvent) {
    if (this.noteEd.note?.id === id) return; // (a double press in it selects a word: noteDown)
    const at = labelOffsetAt(e.currentTarget as Element, e.clientX, e.clientY);
    this.withFrame(() => {
      if (this.styling !== id || this.mode !== 'style') this.drawings.selectDrawing(id);
      this.noteEd.editNote(at);
      this.touch();
    });
  }

  /** Double-click on a drawing: type its note (a new one, or at the end of the one it has). */
  editNoteOf(id: Id) {
    this.withFrame(() => {
      if (this.styling !== id || this.mode !== 'style') this.drawings.selectDrawing(id);
      this.noteEd.editNote();
      this.touch();
    });
  }

  drawing(id: Id): Arrow | Mark | undefined {
    return this.doc.arrows.find((x) => x.id === id) ?? this.doc.marks.find((x) => x.id === id);
  }

  /** A note's offset from the middle of its drawing as drawn now (placed by hand or not). */
  noteOffset(id: Id): NoteAt | null {
    const d = this.drawing(id);
    if (d?.note) return { ...d.note };
    const el = this.noteEl(id), o = this.page?.getBoundingClientRect();
    const g = this.markGeos[id], ag = this.arrowGeos[id];
    const c = g ? { x: g.bounds.x + g.bounds.w / 2, y: g.bounds.y + g.bounds.h / 2 } : ag?.mid;
    if (!el || !o || !c) return null;
    const r = el.getBoundingClientRect();
    return { dx: r.left + r.width / 2 - o.left - c.x, dy: r.top + r.height / 2 - o.top - c.y };
  }

  /** Dragging a note: once it has moved a few pixels it is placed by hand (one undo step). */
  private dragNote(e: MouseEvent) {
    const nd = this.noteDrag!;
    const d = this.drawing(nd.id);
    if (!d) return void (this.noteDrag = null);
    if (!nd.moved) {
      if (Math.hypot(e.clientX - nd.x, e.clientY - nd.y) < 3) return;
      const from = this.noteOffset(nd.id);
      if (!from) return void (this.noteDrag = null);
      nd.moved = true;
      nd.from = from;
      this.dragBusy = true;
      this.draggedNote = nd.id;
      this.checkpoint();
    }
    d.note = { dx: Math.round(nd.from!.dx + e.clientX - nd.x), dy: Math.round(nd.from!.dy + e.clientY - nd.y) };
    this.touch();
  }

  // ── drawing with the mouse ──

  /** An Alt+drag drawing: where it started, and whether it draws a shape (Alt+Shift). */
  private altDraw: { start: Loc; shape: boolean } | null = null;
  /** The shape Alt+Shift+drag draws: the last one drawn. */
  lastMarkKind: MarkKind = 'box';

  /**
   * Alt+drag from one thing to another draws an arrow; Alt+Shift+drag across a range
   * draws a shape around it (the kind drawn last). The pick highlights show it as it goes.
   */
  private beginAltDraw(e: MouseEvent): boolean {
    const id = (this.under(e.clientX, e.clientY)?.closest('[data-nx]') as HTMLElement | null)?.dataset.nx;
    const loc = id ? this.drawings.locFromId(id) : null;
    if (!loc) return false;
    if (this.noteEd.note) this.noteEd.commitNote();
    if (this.mode === 'style') this.setMode('text');
    this.styling = null;
    this.menus.menu = null;
    this.drawings.noteDrawReturn();
    this.anchor = null;
    this.msel = null;
    this.pick = e.shiftKey ? { phase: 'from', loc, purpose: this.lastMarkKind } : { phase: 'to', from: loc, loc, purpose: 'arrow' };
    this.altDraw = { start: loc, shape: e.shiftKey };
    this.setMode('pick');
    this.touch();
    return true;
  }

  private dragAltDraw(e: MouseEvent) {
    const ad = this.altDraw!, pk = this.pick;
    if (!pk) return void (this.altDraw = null);
    const id = (this.under(e.clientX, e.clientY)?.closest('[data-nx]') as HTMLElement | null)?.dataset.nx;
    const loc = id ? this.drawings.locFromId(id) : null;
    if (loc) pk.loc = ad.shape ? (this.drawings.spanLoc(ad.start, loc) ?? ad.start) : loc;
    this.touch();
  }

  private endAltDraw() {
    const ad = this.altDraw!, pk = this.pick;
    this.altDraw = null;
    this.learned(ad.shape ? 'alt-shift-drag' : 'alt-drag');
    if (!pk) return;
    // let go where it started: no arrow (a shape around the one thing is fine)
    if (!ad.shape && this.drawings.anchorIds(pk.loc).join() === this.drawings.anchorIds(ad.start).join()) {
      this.drawings.endDrawing();
      return;
    }
    this.withFrame(() => this.drawings.pickKey('Enter'));
  }

  /** Put an arrow's middle where `curveThrough` says (no skew left over when it's in the middle). */
  private setCurve(a: Arrow, c: { bend: number; skew: number }) {
    a.bend = c.bend;
    if (Math.abs(c.skew) < 0.03) delete a.skew;
    else a.skew = c.skew;
  }

  /** While an arrow end is dragged: where on the target under it it would attach. */
  dragEnd = $state<{ at?: Attach } | null>(null);

  /** Dragging a handle of the selected arrow. */
  handleDrag: { id: Id; part: 'from' | 'to' | 'bend' | 'start' | 'end'; fixed?: Loc } | null = null;

  beginHandleDrag(id: Id, part: 'from' | 'to' | 'bend') {
    const a = this.doc.arrows.find((x) => x.id === id);
    if (!a) return;
    this.handleDrag = { id, part };
    this.dragBusy = true;
    if (part === 'bend') this.checkpoint();
    else this.drawings.retarget(id, part);
  }

  /** Start dragging one end of the selected shape: the other end stays where it is. */
  beginMarkResize(id: Id, end: 'start' | 'end') {
    const m = this.doc.marks.find((x) => x.id === id);
    if (!m) return;
    const l = this.drawings.locForIds(m.at);
    if (l.k !== 'word' && l.k !== 'node') return this.flash("this shape can't be resized");
    this.checkpoint();
    this.dragBusy = true;
    this.handleDrag = { id, part: end, fixed: this.drawings.edgeUnit(l, end === 'end' ? 'start' : 'end') };
  }

  private dragHandle(e: MouseEvent) {
    const hd = this.handleDrag!;
    if (hd.part === 'start' || hd.part === 'end') {
      const m = this.doc.marks.find((x) => x.id === hd.id);
      const loc = hd.fixed ? this.drawings.resizeTargetAt(hd.fixed, e.clientX, e.clientY) : null;
      const span = m && loc && hd.fixed ? this.drawings.spanLoc(hd.fixed, loc) : null;
      if (m && span) {
        const ids = this.drawings.anchorIds(span);
        if (ids.join() !== m.at.join()) m.at = ids;
      }
      this.touch();
      return;
    }
    const a = this.doc.arrows.find((x) => x.id === hd.id);
    if (!a || !this.page) return;
    if (hd.part === 'bend') {
      const fr = this.rectOfIds(a.from), tr = this.rectOfIds(a.to);
      if (fr && tr) this.setCurve(a, curveThrough(fr, tr, { x: e.clientX, y: e.clientY }, { from: a.fromAt, to: a.toAt }));
    } else if (this.pick) {
      const id = (this.under(e.clientX, e.clientY)?.closest('[data-nx]') as HTMLElement | null)?.dataset.nx;
      const loc = id ? this.drawings.locFromId(id) : null;
      if (loc) this.pick.loc = loc;
      // where on that target it would attach (shown in the preview, kept on drop)
      const r = this.rectOfIds(this.drawings.anchorIds(this.pick.loc));
      this.dragEnd = { at: r ? attachAt({ x: r.x - 3, y: r.y - 3, w: r.w + 6, h: r.h + 6 }, { x: e.clientX, y: e.clientY }) : undefined };
    }
    this.touch();
  }

  mouseMove(e: MouseEvent) {
    const lk = this.wheelLock;
    if (lk && Math.hypot(e.clientX - lk.x, e.clientY - lk.y) >= 4) this.wheelLock = null;
    if (!this.handleDrag && !this.dragging && !this.noteDrag && !this.altDraw && !this.bodyDrag) return;
    this.withFrame(() => this.mouseMoveInner(e));
  }

  private mouseMoveInner(e: MouseEvent) {
    if (this.handleDrag) return this.dragHandle(e);
    if (this.noteDrag) return this.dragNote(e);
    if (this.altDraw) return this.dragAltDraw(e);
    if (this.bodyDrag) return this.dragBody(e);
    if (!this.dragging) return;
    const h = this.b === NOTE_B ? this.noteEd.noteHit(e.clientX, e.clientY) : this.hitTest(e.clientX, e.clientY);
    if (!h) return;
    if (!h.math && this.b !== NOTE_B) h.pos = this.tables.snapClick(h.pos, e.clientX, e.clientY);
    const md = this.mathDrag;
    if (md) {
      if (h.math && h.pos.b === md.b && h.pos.o === md.o) {
        // still inside the formula: select inside it
        this.dragMathSel(md.from, this.mathPos(h.math));
        this.touch();
        return;
      }
      // out of it: select text, the formula as a whole
      this.mathDrag = null;
      this.msel = null;
      const forward = cmpPos(h.pos, md) > 0;
      this.anchor = { b: md.b, o: forward ? md.o : md.o + 1 };
      this.setMode('text');
    }
    // Dragging over math selects the whole item.
    const forward = !this.anchor || cmpPos(h.pos, this.anchor) >= 0;
    const p = h.math ? { b: h.pos.b, o: h.pos.o + (forward ? 1 : 0) } : h.pos;
    this.b = p.b;
    this.o = p.o;
    this.touch();
  }

  mouseUp() {
    if (this.altDraw) this.endAltDraw();
    if (this.anchor && this.anchor.b === this.b && this.anchor.o === this.o) this.anchor = null;
    this.dragging = false;
    this.mathDrag = null;
    this.noteDrag = null;
    this.draggedNote = null;
    this.bodyDrag = null;
    this.dragBusy = false;
    const hd = this.handleDrag;
    this.handleDrag = null;
    const drop = this.dragEnd;
    this.dragEnd = null;
    if (hd && hd.part !== 'bend' && this.pick?.edit) {
      this.drawings.finishRetarget(this.pick.edit, this.drawings.anchorIds(this.pick.loc), drop ?? undefined);
      // dropped somewhere invalid: keep the arrow as it was
      if (this.pick) (this.pick = null), this.drawings.selectDrawing(hd.id);
    }
  }

  // ───────────────────────── keyboard ─────────────────────────

  key(e: KeyboardEvent) {
    this.withFrame(() => this.keyInner(e));
  }

  private keyInner(e: KeyboardEvent) {
    if (e.isComposing) return;
    // laid out for paper, the note is the PDF's until it's made: no typing in it (esc stops)
    if (this.paper.printing) {
      if (e.key === 'Escape') this.paper.pdfCancel = true;
      e.preventDefault();
      return;
    }
    // a click leaves the anchor on the caret: that's no selection (an edit would make it one)
    if (this.anchor && this.anchor.b === this.b && this.anchor.o === this.o) this.anchor = null;
    // Text fields (settings, config editor) handle their own keys (not the one that takes a
    // touch keyboard's typing for the page: see Editor.svelte, the keyboard's field)
    if ((e.target instanceof HTMLTextAreaElement && !e.target.dataset.sink) || e.target instanceof HTMLInputElement) return;
    const k = keyName(e);
    if (!k) return;
    this.keys++;
    // Let the browser fire copy/cut/paste events; those are handled separately.
    if (/^C-[cxv]$/.test(k)) return;
    const fileKeys: Record<string, () => unknown> = {
      'C-s': () => this.files.saveNote(),
      'C-S-s': () => this.files.saveNoteAs(),
      'C-o': () => this.files.openNote(),
      'C-n': () => this.files.newNote(),
      // (no printing: ctrl+p saves the PDF, rather than the browser's print dialog)
      'C-p': () => void this.paper.exportPdf(),
    };
    if (this.showNotes) return; // the list of notes listens for its own keys
    if (this.history.open) return; // and the note's history its own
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
    if (k === 'C-f' || k === 'C-h' || k === 'F3' || k === 'S-F3') {
      e.preventDefault();
      if (k === 'C-f' || k === 'C-h' || !this.find) this.finder.openFind(k === 'C-h');
      else this.finder.findGo(k === 'F3' ? 1 : -1);
      return;
    }
    if (k === 'C-S-o') {
      e.preventDefault();
      this.toggleOutline();
      this.touch();
      return;
    }
    // zoom (as a browser's, but the page's: the toolbar and panels stay as they are)
    if (k === 'C-=' || k === 'C-+' || k === 'C-S-+' || k === 'C--' || k === 'C-0') {
      e.preventDefault();
      this.setZoom(k === 'C-0' ? 1 : this.zoom * (k === 'C--' ? 1 / 1.1 : 1.1));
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
    if (handled || !/^(C-S-i|F12|C-S-r)$/.test(k)) e.preventDefault();
    this.touch();
  }

  // ── text ──

  wordPos(dir: 1 | -1): Pos {
    let { b, o } = this;
    const items = this.noteEd.blockAt(b).items;
    // (a table cell's wall is no part of a word)
    const word = (it: Item | undefined) => !!it && it.t === 'c' && !isSpace(it) && !isWall(it);
    if (dir === 1) {
      if (o >= items.length) return b !== NOTE_B && b < this.doc.blocks.length - 1 ? { b: b + 1, o: 0 } : { b, o };
      if (items[o].t === 'm' || isWall(items[o])) o++;
      else while (o < items.length && word(items[o])) o++;
      while (o < items.length && isSpace(items[o])) o++;
    } else {
      if (o === 0) return b > 0 ? { b: b - 1, o: this.doc.blocks[b - 1].items.length } : { b, o };
      while (o > 0 && isSpace(items[o - 1])) o--;
      if (o > 0 && (items[o - 1].t === 'm' || isWall(items[o - 1]))) o--;
      else while (o > 0 && word(items[o - 1])) o--;
    }
    return { b, o };
  }

  /** Position one visual line up/down, keeping a goal column. */
  private verticalPos(dir: 1 | -1): Pos {
    const nb = this.doc.blocks.length;
    const edge = dir === 1 ? { b: nb - 1, o: this.doc.blocks[nb - 1].items.length } : { b: 0, o: 0 };
    const cur = this.stopRect(this.b, Math.min(this.o, this.blk.items.length));
    if (!cur) return edge;
    if (this.goalX === null) this.goalX = cur.left;
    const gx = this.goalX;
    let line: { top: number; bottom: number } | null = null;
    let best: { b: number; o: number; d: number } | null = null;
    outer: for (let b = this.b; b >= 0 && b < nb; b += dir) {
      const n = this.doc.blocks[b].items.length + 1;
      const order = dir === 1 ? [...Array(n).keys()] : [...Array(n).keys()].reverse();
      for (const o of order) {
        if (b === this.b && (dir === 1 ? o <= this.o : o >= this.o)) continue;
        const r = this.stopRect(b, o);
        if (!r) continue;
        const mid = r.top + r.height / 2;
        if (!line) {
          if (dir === 1 ? mid > cur.bottom - 2 : mid < cur.top + 2) line = { top: r.top, bottom: r.bottom };
          else continue;
        }
        if (mid < line.top - 1 || mid > line.bottom + 1) {
          if (dir === 1 ? r.top > line.bottom : r.bottom < line.top) break outer;
          continue;
        }
        const d = Math.abs(r.left - gx);
        if (!best || d < best.d) best = { b, o, d };
      }
    }
    if (!best) return edge;
    // from a table's cell to the row above or below: the same column (the nearest place in
    // that row could be the next cell's start, its text shorter than the padding between)
    const from = this.tables.tableRow(this.b), to = this.tables.tableRow(best.b);
    if (from && to && from.table === to.table && best.b !== this.b) {
      const spans = this.tables.cellSpans(best.b)!;
      const [s, e] = spans[Math.min(Math.max(0, this.tables.cellAt(this.b, this.o)), spans.length - 1)];
      if (e === s) return { b: best.b, o: s };
      // each place in the cell, by its own characters (the place at its end: after its last
      // character, not the wall there); a cell over several lines: its line nearest where
      // the caret came from
      const stops: { o: number; r: { left: number; top: number; bottom: number } }[] = [];
      for (let o = s; o <= e; o++) {
        const r = this.stopRect(best.b, o < e ? o : e - 1);
        if (r) stops.push({ o, r: { left: o < e ? r.left : r.right, top: r.top, bottom: r.bottom } });
      }
      const edgeY = dir === 1 ? Math.min(...stops.map((x) => x.r.top)) : Math.max(...stops.map((x) => x.r.bottom));
      const onLine = stops.filter((x) => (dir === 1 ? x.r.top < edgeY + 2 : x.r.bottom > edgeY - 2));
      let pick: { o: number; d: number } | null = null;
      for (const { o, r } of onLine) {
        const d = Math.abs(r.left - gx);
        if (!pick || d < pick.d) pick = { o, d };
      }
      if (pick) return { b: best.b, o: pick.o };
    }
    return { b: best.b, o: best.o };
  }

  textKey(k: string): boolean {
    const blk = this.blk;
    const shift = k.startsWith('S-') || k.startsWith('C-S-');
    const bare = k.replace(/^(C-)?S-/, '$1');
    if (bare !== 'Up' && bare !== 'Down' && bare !== 'PageUp' && bare !== 'PageDown') this.goalX = null;

    switch (bare) {
      case 'Left': {
        const sel = this.selection;
        if (sel && !shift) return this.moveTo(sel.s, false), true;
        if (!shift && this.o > 0 && blk.items[this.o - 1].t === 'm' && !isRefItem(blk.items[this.o - 1])) {
          this.o--;
          this.enterMath(true);
          return true;
        }
        const p = this.o > 0 ? { b: this.b, o: this.o - 1 } : this.b > 0 ? { b: this.b - 1, o: this.doc.blocks[this.b - 1].items.length } : null;
        if (p) this.moveTo(p, shift);
        return true;
      }
      case 'Right': {
        const sel = this.selection;
        if (sel && !shift) return this.moveTo(sel.e, false), true;
        if (!shift && blk.items[this.o]?.t === 'm' && !isRefItem(blk.items[this.o])) {
          this.enterMath(false);
          return true;
        }
        const p = this.o < blk.items.length ? { b: this.b, o: this.o + 1 } : this.b !== NOTE_B && this.b < this.doc.blocks.length - 1 ? { b: this.b + 1, o: 0 } : null;
        if (p) this.moveTo(p, shift);
        return true;
      }
      case 'C-Left': this.moveTo(this.wordPos(-1), shift); return true;
      case 'C-Right': this.moveTo(this.wordPos(1), shift); return true;
      case 'Up': this.moveTo(this.verticalPos(-1), shift); return true;
      case 'Down': this.moveTo(this.verticalPos(1), shift); return true;
      case 'PageUp': case 'PageDown': {
        const start = { b: this.b, o: this.o };
        for (let i = 0; i < 12; i++) {
          const p = this.verticalPos(bare === 'PageUp' ? -1 : 1);
          this.b = p.b;
          this.o = p.o;
        }
        const end = { b: this.b, o: this.o };
        this.b = start.b;
        this.o = start.o;
        this.moveTo(end, shift);
        return true;
      }
      case 'Home': this.moveTo({ b: this.b, o: 0 }, shift); return true;
      case 'End': this.moveTo({ b: this.b, o: blk.items.length }, shift); return true;
      case 'C-Home': this.moveTo({ b: 0, o: 0 }, shift); return true;
      case 'C-End': {
        const l = this.doc.blocks.length - 1;
        this.moveTo({ b: l, o: this.doc.blocks[l].items.length }, shift);
        return true;
      }
    }

    switch (k) {
      case 'Escape': this.anchor = null; return true;
      case 'A-Up': case 'A-Down': this.moveBlocks(k === 'A-Up' ? -1 : 1); return true;
      case 'A-Left': case 'A-Right':
        if (blk.kind === 'img') this.setImageWidth(this.b, (blk.w ?? 400) * (k === 'A-Right' ? 1.1 : 1 / 1.1), true);
        return true;
      case 'C-a': this.selectAll(); return true;
      case 'C-z': this.undo(); return true;
      case 'C-y': case 'C-S-z': this.redo(); return true;
      case 'C-k': this.commands.openPalette('text'); return true;
      case 'C-m': this.deleteSelection(); this.insertMath(false); return true;
      case 'C-b': this.toggleStyle('b'); return true;
      case 'C-i': this.toggleStyle('i'); return true;
      case 'C-e': if (!this.noteEd.note) this.toggleStyle('c'); return true;
      case 'C-S-x': this.toggleStyle('s'); return true;
      case 'C-Enter': this.tickLines(); return true;
      case 'C-.': this.toggleFold(); return true;
      case 'C-S-h': this.toggleStyle('h'); return true;
      case 'Enter': case 'S-Enter': {
        this.checkpoint();
        this.deleteSelection();
        const b = this.blk;
        if (b.kind === 'code' || b.kind === 'fence') return this.codeEnter(), true;
        if (this.tables.tableEnter() || this.tables.typedTable()) return true;
        const list = isListKind(b.kind);
        // Enter on an empty item: out a level, then out of the list
        if (list && b.items.length === 0) {
          if (b.indent) b.indent--;
          else (b.kind = 'p'), delete b.check;
          return true;
        }
        // an empty line in a box: out of the box (what's after it in the box, a box of its own)
        if (b.box && !b.items.length) {
          delete b.box;
          this.splitBoxAfter(this.b);
          return true;
        }
        // at the end of a folded heading: it unfolds, the new line the first of its section
        if (b.fold && this.o === b.items.length) delete b.fold;
        const at = this.b + 1;
        const rest = b.items.splice(this.o);
        const nb = block(rest, list ? b.kind : 'p');
        if (list && b.indent) nb.indent = b.indent;
        if (list && b.marker) nb.marker = b.marker;
        // (a box to tick goes on, unticked; ticked, it goes with its text)
        if (list && b.check !== undefined) {
          const moved = !b.items.length && rest.length > 0;
          nb.check = moved ? b.check : false;
          if (moved) b.check = false;
        }
        if (b.box) nb.box = { ...b.box };
        this.doc.blocks.splice(at, 0, nb);
        this.b = at;
        this.o = 0;
        return true;
      }
      case 'Backspace': case 'C-Backspace': {
        if (this.selection) {
          this.checkpoint();
          this.deleteSelection();
          return true;
        }
        if (k === 'Backspace' && this.takeBackNow()) return true;
        if (this.o === 0 && this.imageEdge(-1)) return true;
        if (k === 'C-Backspace' && this.o > 0) {
          const p = this.wordPos(-1);
          this.checkpoint();
          blk.items.splice(p.o, this.o - p.o);
          this.o = p.o;
          return true;
        }
        if (this.o > 0) {
          const prev = blk.items[this.o - 1];
          if (prev.t === 'm' && !isRefItem(prev)) {
            this.o--;
            this.enterMath(true);
            return true;
          }
          this.checkpoint('type');
          // between an empty pair, both go
          const both = k === 'Backspace' && this.pairAround();
          blk.items.splice(this.o - 1, both ? 2 : 1);
          this.o--;
        } else if (blk.kind === 'li' && blk.check !== undefined) {
          // at the start of an item with a box to tick: the box goes first
          this.checkpoint();
          delete blk.check;
        } else if (isListKind(blk.kind) && blk.indent) {
          // at the start of a nested item: out a level first
          this.checkpoint();
          blk.indent--;
          this.takeListStyle(this.b);
        } else if (isListKind(blk.kind)) {
          // (headings and code are their text: their line joins the one before, as any)
          this.checkpoint();
          blk.kind = 'p';
        } else if (blk.box && this.boxStarts(this.b)) {
          // a box's first line: out of the box
          this.checkpoint();
          delete blk.box;
        } else if (this.b > 0) {
          this.checkpoint();
          this.unfoldTo(this.b - 1);
          const prev = this.doc.blocks[this.b - 1];
          this.o = prev.items.length;
          prev.items.push(...blk.items);
          this.doc.blocks.splice(this.b, 1);
          this.b--;
        }
        return true;
      }
      case 'Delete': case 'C-Delete':
        if (this.selection) {
          this.checkpoint();
          this.deleteSelection();
          return true;
        }
        if (this.o < blk.items.length) {
          this.checkpoint('type');
          const end = k === 'C-Delete' ? this.wordPos(1).o : this.o + 1;
          blk.items.splice(this.o, Math.max(1, end - this.o));
        } else if (this.imageEdge(1)) {
          // (an image's line isn't joined to the next)
        } else if (this.b < this.doc.blocks.length - 1) {
          this.checkpoint();
          if (blk.fold) delete blk.fold;
          blk.items.push(...this.doc.blocks.splice(this.b + 1, 1)[0].items);
        }
        return true;
      // nest / un-nest a list item (anywhere in it); in code, indent
      case 'Tab': case 'S-Tab':
        if (this.tables.tableTab(k === 'Tab' ? 1 : -1)) return true;
        if (blk.kind === 'code') this.codeIndent(k === 'Tab' ? 1 : -1);
        else if (isListKind(blk.kind)) {
          const d = Math.max(0, Math.min(MAX_INDENT, (blk.indent ?? 0) + (k === 'Tab' ? 1 : -1)));
          if (d !== (blk.indent ?? 0)) {
            this.checkpoint();
            if (d) blk.indent = d;
            else delete blk.indent;
            this.takeListStyle(this.b);
          }
        }
        return true;
      // (in code, `$` and `\` are themselves)
      case '$':
        if (this.literal) break;
        this.deleteSelection();
        {
          const back = this.lineNow('$');
          this.insertMath(false);
          this.substituted(back);
        }
        return true;
      case '\\':
        if (this.literal) break;
        this.commands.openPalette('text');
        return true;
    }
    // [[: the notes to link to, listed
    if (k === '[' && this.charAt(this.o - 1) === '[' && !this.selection && !this.literal && this.config.suggestNotes && this.b !== NOTE_B) {
      if (!this.pairKey(k)) {
        this.checkpoint('type');
        this.blk.items.splice(this.o, 0, ch(k));
        this.o++;
      }
      this.commands.openNotes(false);
      return true;
    }
    if (k.length === 1 && this.pairKey(k)) return true;
    if ((k === '^' || k === '_') && !this.selection && this.config.typing.autoMath && !this.literal && this.autoMath(k)) return true;
    if (k.length === 1) {
      const literal = this.literal;
      this.checkpoint('type');
      this.deleteSelection();
      this.blk.items.splice(this.o, 0, ch(k));
      this.o++;
      if (this.b !== NOTE_B) this.growAnchors(this.blk.items, this.o - 1);
      // a word typed is an undo step (not the whole run of typing since the last pause)
      if (k === ' ') this.lastKind = '';
      if (literal) return true; // code is typed as it is
      const back = this.lineNow();
      let made = k === ' ' && this.markdownShortcut();
      made = this.textSnippet() || made;
      if (made) this.substituted(back);
      return true;
    }
    return false;
  }

  /**
   * Backspace at a line's start (d = -1) / Delete at its end (1), where an image is
   * involved: an image with no caption goes (Backspace in its caption); an empty line
   * next to an image goes; otherwise the caret steps over rather than joining the lines.
   * True when it was handled.
   */
  private imageEdge(d: -1 | 1): boolean {
    const blocks = this.doc.blocks;
    const blk = this.blk, other = blocks[this.b + d];
    if (this.b === NOTE_B) return false;
    if (isFigure(blk.kind)) {
      if (d < 0 && !blk.items.length) {
        this.checkpoint();
        blocks.splice(this.b, 1);
        if (!blocks.length) blocks.push(block());
        if (this.b > 0) this.b--, (this.o = blocks[this.b].items.length);
        else this.o = 0;
        return true;
      }
      if (d > 0 || this.b === 0) return true;
      this.b--;
      this.o = blocks[this.b].items.length;
      return true;
    }
    if (!other || !isFigure(other.kind) || blk.kind !== 'p') return false;
    if (!blk.items.length) {
      this.checkpoint();
      blocks.splice(this.b, 1);
      if (d < 0) this.b--, (this.o = blocks[this.b].items.length);
      else this.o = 0;
      return true;
    }
    this.b += d;
    this.o = d < 0 ? blocks[this.b].items.length : 0;
    return true;
  }

  /** The character at o in the caret's paragraph ('' past either end, OBJ for math). */
  charAt(o: number): string {
    const it = this.blk.items[o];
    return !it ? '' : it.t === 'c' ? it.ch : OBJ;
  }

  /** The caret is between an empty pair it would have typed: `(|)`, `"|"`, `` `|` ``. */
  private pairAround(): boolean {
    const t = this.config.typing, a = this.charAt(this.o - 1), z = this.charAt(this.o);
    return (t.pairBrackets && !!a && PAIRS[a] === z) || (t.pairMarkdown && a === '`' && z === '`');
  }

  /**
   * Brackets, quotes and markdown typed in pairs (config typing.pairBrackets /
   * pairMarkdown), as in Obsidian: an opening one types its closing one too when nothing
   * follows the caret but space or punctuation; a closing one steps over the same one
   * after the caret; typed over a selection within one paragraph, the pair goes around
   * it (still selected). True when handled.
   */
  private pairKey(k: string): boolean {
    const t = this.config.typing;
    const close = t.pairBrackets ? PAIRS[k] : undefined;
    const md = t.pairMarkdown && MD_PAIRS.includes(k);
    if (!close && !md && !(t.pairBrackets && CLOSERS.includes(k))) return false;
    const sel = this.selection;
    if (sel) {
      if ((!close && !md) || sel.s.b !== sel.e.b) return false;
      const items = this.noteEd.blockAt(sel.s.b).items, back = this.anchor && cmpPos(this.anchor, { b: this.b, o: this.o }) > 0;
      this.checkpoint();
      items.splice(sel.e.o, 0, ch(close ?? k));
      items.splice(sel.s.o, 0, ch(k));
      this.anchor = { b: sel.s.b, o: back ? sel.e.o + 1 : sel.s.o + 1 };
      this.o = back ? sel.s.o + 1 : sel.e.o + 1;
      return true;
    }
    const prev = this.charAt(this.o - 1), next = this.charAt(this.o);
    const steps = (t.pairBrackets && CLOSERS.includes(k)) || (t.pairMarkdown && k === '`');
    if (steps && next === k) return this.moveTo({ b: this.b, o: this.o + 1 }, false), true;
    // pairs only before space, the line's end, a closing bracket or punctuation; a quote
    // or backtick not straight after a word (or another of itself: ``` is typed as it is)
    const free = next === '' || /[\s)\]}.,;:!?]/.test(next);
    const quote = k === '"' || k === '`';
    const pair = close ?? (k === '`' ? '`' : undefined);
    if (!pair || !free || (quote && (prev === k || /[\p{L}\p{N}]/u.test(prev)))) return false;
    this.checkpoint('type');
    this.blk.items.splice(this.o, 0, ch(k), ch(pair));
    this.o++;
    if (this.b !== NOTE_B) this.growAnchors(this.blk.items, this.o - 1);
    return true;
  }

  /** Typing in code (a code block, or between `backticks`): keys are the characters themselves. */
  private get literal(): boolean {
    const blk = this.blk;
    if (blk.kind === 'code' || blk.kind === 'fence') return true;
    const o = this.o;
    return parseInline(plainText(blk.items)).spans.some((s) => blk.items[s.start]?.t === 'c' && (blk.items[s.start] as Char).ch === '`' && s.start + s.open <= o && o <= s.end - s.close);
  }

  /**
   * Enter in a code block: a new line, indented as this one. After an opening fence
   * nothing closes yet, the closing one comes too (the caret between).
   */
  private codeEnter() {
    const b = this.blk, at = this.b;
    let lead = 0;
    if (b.kind === 'code') while (lead < this.o && b.items[lead].t === 'c' && (b.items[lead] as Char).ch === ' ') lead++;
    const rest = b.items.splice(this.o);
    const blocks = this.doc.blocks;
    blocks.splice(at + 1, 0, block([...chars(' '.repeat(lead)), ...rest]));
    if (b.kind === 'fence' && b.lang !== undefined) {
      let j = at + 2;
      while (blocks[j]?.kind === 'code') j++;
      const closed = blocks[j]?.kind === 'fence' && blocks[j].lang === undefined;
      if (!closed) blocks.splice(at + 2, 0, block(chars('```')));
    }
    this.b++;
    this.o = lead;
  }

  /** Tab / Shift+Tab in a code block: two spaces in at the caret, or every selected line in / out. */
  private codeIndent(d: 1 | -1) {
    const sel = this.selection;
    if (d > 0 && !sel) {
      this.checkpoint('type');
      this.blk.items.splice(this.o, 0, ...chars('  '));
      this.o += 2;
      return;
    }
    this.checkpoint();
    for (let b = sel ? sel.s.b : this.b; b <= (sel ? sel.e.b : this.b); b++) {
      const blk = this.doc.blocks[b];
      if (blk.kind !== 'code') continue;
      let n = 0;
      if (d > 0) blk.items.unshift(...chars('  ')), (n = 2);
      else {
        while (n < 2 && blk.items[0]?.t === 'c' && (blk.items[0] as Char).ch === ' ') blk.items.shift(), n++;
        n = -n;
      }
      if (this.b === b) this.o = Math.max(0, this.o + n);
      if (this.anchor?.b === b) this.anchor = { b, o: Math.max(0, this.anchor.o + n) };
    }
  }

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
      const edited = (bi >= from && bi <= to) || !this.blockSnaps.has(blk) || blk.kind !== was;
      if (edited && this.deriveBlock(blk, this.givenAt(bi)) || blk.kind !== was) this.forget(blk);
    }
  }

  /**
   * How many characters at the start of block `b` give a problem (or an exercise) its number,
   * `(4.12) ` on its box's first line: markers, as the box's name says the number.
   */
  givenAt(b: number): number {
    const blk = this.doc.blocks[b];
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
      if (ruleBlock(blk)) prefix = items.length;
    }
    const code = blk.kind === 'code' || blk.kind === 'fence';
    const flags = code ? null : parseInline(text).flags;
    for (let o = 0; o < items.length; o++) {
      const it = items[o];
      if (it.t !== 'c') continue;
      const f = !flags ? 0 : o < prefix || o >= suffix ? MARK : flags[o];
      const want = [!!(f & BOLD), !!(f & ITALIC), !!(f & CODE), !!(f & MARK), !!(f & STRIKE), !!(f & HIGHLIGHT), !!(f & LINK), !!(f & TAG)];
      const keys = ['b', 'i', 'c', 'm', 's', 'h', 'l', 'tg'] as const;
      for (let k = 0; k < keys.length; k++)
        if (!!it[keys[k]] !== want[k]) {
          changed = true;
          if (want[k]) it[keys[k]] = true;
          else delete it[keys[k]];
        }
    }
    return changed;
  }

  /** Drop what's remembered of a block (it changed outside an edit's usual reach). */
  /** A block changed outside the text (a diagram's shapes): its cached copies are stale. */
  forgetBlock(blk: Block) {
    this.forget(blk);
    this.dirty = true;
    this.edits++;
  }

  forget(blk: Block) {
    this.blockSnaps.delete(blk);
    this.idSets.delete(blk);
    this.blockCounts.delete(blk);
    this.blockJSON.delete(blk);
  }

  /** A formula made by auto-math: space (, ; :) at its end goes straight back to text. */
  island: Id | null = null;

  /**
   * Auto-math: `^` / `_` typed right after a word in text (`x^2`, `a_n`, having forgotten
   * the `$`) turns the word into a formula and carries on in it. One undo step.
   */
  private autoMath(k: '^' | '_'): boolean {
    const items = this.blk.items;
    let s = this.o;
    while (s > 0 && items[s - 1].t === 'c' && /[A-Za-z0-9]/.test((items[s - 1] as Char).ch)) s--;
    if (s === this.o) return false;
    // a word of its own (not the tail of something like `e.g` or a URL)...
    const before = items[s - 1];
    if (before && !(before.t === 'c' && /[\s([{"'“‘]/.test(before.ch))) return false;
    // ...that looks like math: x, ab, 10, x1, pi, theta (not snake_case or a file_name)
    const w = items.slice(s, this.o).map((i) => (i as Char).ch).join('');
    if (!(w.length <= 2 || /^\d+$/.test(w) || /^[A-Za-z]\d+$/.test(w) || /^[A-Za-z]+$/.test(w) && M.isSubstitution(w))) return false;
    this.checkpoint();
    const back = this.lineNow(k);
    const m = math([], false);
    const cur: MCursor = { path: [], off: 0 };
    for (const it of items.slice(s, this.o)) M.typeChar(m.root, cur, (it as Char).ch);
    M.typeChar(m.root, cur, k);
    items.splice(s, this.o - s, m);
    this.o = s;
    this.anchor = null;
    this.mc = cur;
    this.setMode('math');
    this.island = m.id;
    this.substituted(back);
    return true;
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
      if (ruleBlock(blk)) for (let k = 0; k < blk.items.length; k++) shown.add(k);
    }
    if (!shown.size && !code) return null;
    return { b: this.b, shown, hang, code };
  }

  /**
   * Ctrl+B / Ctrl+I / Ctrl+E: the markdown markers around the selection (taken off again
   * if they're already there), or a pair at the caret to type between.
   */
  toggleStyle(s: keyof typeof MARKER) {
    const m = MARKER[s], L = m.length;
    const sel = this.selection;
    this.checkpoint();
    if (!sel) {
      this.blk.items.splice(this.o, 0, ...chars(m + m));
      this.o += L;
      if (s === 'c') this.tipLater('md-code', 'you can also type `code`');
      else if (s === 's' || s === 'h') this.tipLater('md-strike', 'you can also type ~~struck~~ or ==highlighted==');
      else this.tipLater('md-bold', 'you can also type **bold** or *italic*');
      return;
    }
    if (sel.s.b !== sel.e.b) return this.flash('select within one paragraph');
    this.learned(s === 'c' ? 'md-code' : s === 's' || s === 'h' ? 'md-strike' : 'md-bold');
    const items = this.noteEd.blockAt(sel.s.b).items, a = sel.s.o, z = sel.e.o;
    const at = (i: number) => (i >= 0 && i + L <= items.length ? items.slice(i, i + L).map((x) => (x.t === 'c' ? x.ch : OBJ)).join('') : '');
    const back = this.anchor && cmpPos(this.anchor, { b: this.b, o: this.o }) > 0;
    let na = a, nz = z;
    if (at(a - L) === m && at(z) === m) {
      items.splice(z, L);
      items.splice(a - L, L);
      (na = a - L), (nz = z - L);
    } else if (z - a >= 2 * L && at(a) === m && at(z - L) === m) {
      items.splice(z - L, L);
      items.splice(a, L);
      nz = z - 2 * L;
    } else {
      items.splice(z, 0, ...chars(m));
      items.splice(a, 0, ...chars(m));
      (na = a + L), (nz = z + L);
    }
    // the same text selected, the caret at the same end
    this.anchor = { b: sel.s.b, o: back ? nz : na };
    this.o = back ? na : nz;
  }

  /**
   * A letter typed onto a word a drawing is on (before it, after it, or inside it, with no
   * space between) joins it: the shape or arrow end covers the longer word, not the old
   * edges. A space starts a new word, which drawings leave alone.
   */
  private growAnchors(items: Item[], o: number) {
    const c = items[o];
    if (c.t !== 'c' || isSpace(c)) return;
    const word = (it?: Item) => it?.t === 'c' && !isSpace(it);
    const prev = word(items[o - 1]) ? items[o - 1].id : null, next = word(items[o + 1]) ? items[o + 1].id : null;
    if (!prev && !next) return;
    const grow = (ids: Id[]): Id[] | null => {
      const pi = prev ? ids.indexOf(prev) : -1;
      if (pi >= 0) return [...ids.slice(0, pi + 1), c.id, ...ids.slice(pi + 1)];
      const ni = next ? ids.indexOf(next) : -1;
      return ni >= 0 ? [...ids.slice(0, ni), c.id, ...ids.slice(ni)] : null;
    };
    for (const m of this.doc.marks) {
      const r = grow(m.at);
      if (r) m.at = r;
    }
    for (const a of this.doc.arrows) {
      const f = grow(a.from), t = grow(a.to);
      if (f) a.from = f;
      if (t) a.to = t;
    }
  }

  /**
   * Alt+↑ / Alt+↓: move the paragraph (or the ones the selection touches) up / down past
   * its neighbour, the caret and selection with it; drawings on it come along (they're
   * on its words, not on places).
   */
  private moveBlocks(d: -1 | 1) {
    const s = this.selection;
    let first = s ? s.s.b : this.b, last = s ? s.e.b : this.b;
    const blocks = this.doc.blocks;
    const rows = findTables(blocks);
    // a table's extent [head, last row]
    const extent = (t: number) => {
      let e = t;
      while (rows.get(e + 1)?.table === t) e++;
      return [t, e] as const;
    };
    const inRange = [...Array(last - first + 1)].map((_, i) => rows.get(first + i)).filter((r) => !!r);
    if (inRange.length) {
      const t = inRange[0]!.table;
      // body rows: within the body
      if (inRange.length === last - first + 1 && inRange.every((r) => r!.role === 'body' && r!.table === t)) {
        const to = rows.get(d < 0 ? first - 1 : last + 1);
        if (to?.role !== 'body' || to.table !== t) return;
      } else {
        // the header or separator: the whole table (and what else is selected) moves
        for (const r of inRange) {
          const [a, z] = extent(r!.table);
          first = Math.min(first, a);
          last = Math.max(last, z);
        }
      }
    }
    if (d < 0 ? first === 0 : last === blocks.length - 1) return;
    // past the next line, or past a whole table
    let span = 1;
    const next = rows.get(d < 0 ? first - 1 : last + 1);
    if (next && !(inRange.length && inRange.every((r) => r!.role === 'body'))) {
      const [a, z] = extent(next.table);
      span = z - a + 1;
    }
    this.checkpoint();
    const moved = blocks.splice(first, last - first + 1);
    blocks.splice(first + d * span, 0, ...moved);
    this.b += d * span;
    if (this.anchor) this.anchor = { b: this.anchor.b + d * span, o: this.anchor.o };
  }

  // ── taking back a substitution ──

  /**
   * A substitution just made (`xx` → ×, `a/` → a fraction, `->` → →, `- ` → a list item, `x^`
   * in a sentence → a formula…): Backspace or Ctrl+Z puts back just what was typed, until
   * something else is typed or the caret moves. `put` does that; `at` is where the caret was
   * left, `edits` how many edits there had been.
   */
  private takeBack: { put: () => void; at: string; edits: number; key: number } | null = null;
  /** Keys pressed so far: a take-back is for the key right after the substitution. */
  private keys = 0;
  private caretKey(): string {
    return this.mode === 'math' ? `m${this.b}:${this.o}:${JSON.stringify($state.snapshot(this.mc.path))}:${this.mc.off}` : `${this.mode}${this.b}:${this.o}`;
  }
  /** A substitution was just made; `put` puts back what was typed. */
  private substituted(put: () => void) {
    this.takeBack = { put, at: this.caretKey(), edits: this.edits, key: this.keys };
  }
  /**
   * The substitution just made, taken back; false if there is none. (Backspace makes it an
   * undo step, so Ctrl+Z brings the substitution back; Ctrl+Z itself is that step.)
   */
  private takeBackNow(step = true): boolean {
    const t = this.takeBack;
    this.takeBack = null;
    if (!t || t.edits !== this.edits || this.keys - t.key > 1 || t.at !== this.caretKey()) return false;
    if (step) this.checkpoint();
    else (this.dirty = true), this.edits++, this.markDirty();
    t.put();
    this.touch();
    return true;
  }
  /** What puts the caret's line back as it is now, the caret in it as text, `typed` typed at the caret. */
  private lineNow(typed = ''): () => void {
    const blk = this.blk, b = this.b, o = this.o;
    const was = { items: blk.items.slice(), kind: blk.kind, check: blk.check, box: blk.box, indent: blk.indent, marker: blk.marker };
    return () => {
      blk.items.splice(0, blk.items.length, ...was.items);
      blk.kind = was.kind;
      for (const k of ['check', 'box', 'indent', 'marker'] as const) {
        if (was[k] === undefined) delete blk[k];
        else (blk as any)[k] = was[k];
      }
      this.b = b;
      this.o = o;
      this.anchor = null;
      this.setMode('text');
      if (typed) blk.items.splice(o, 0, ...chars(typed)), (this.o += typed.length);
    };
  }

  /** A text snippet at the caret expanded (`->` → →); true if one was. */
  private textSnippet(): boolean {
    const items = this.blk.items;
    let s = '';
    let best: { k: number; rep: string } | null = null;
    const snippets = this.config.snippets.text;
    for (let k = 1; k <= this.o && k <= 16; k++) {
      const it = items[this.o - k];
      if (it.t !== 'c') break;
      s = it.ch + s;
      if (snippets[s] !== undefined) best = { k, rep: snippets[s] };
    }
    if (!best) return false;
    const repl = textWithMath(best.rep);
    items.splice(this.o - best.k, best.k, ...repl);
    this.o += repl.length - best.k;
    return true;
  }

  /**
   * A numbered item moved in or out: numbered as the list it's now in (back out of (i) (ii),
   * it's 2. again), found in the item before it at its depth; with none, it stays as it was.
   */
  private takeListStyle(b: number) {
    const blk = this.doc.blocks[b], d = blk.indent ?? 0;
    if (blk.kind !== 'ol') return;
    for (let k = b - 1; k >= 0; k--) {
      const prev = this.doc.blocks[k], pd = prev.indent ?? 0;
      if (!isListKind(prev.kind) || pd < d) return;
      if (pd > d) continue;
      if (prev.kind === 'ol' && prev.marker) blk.marker = prev.marker;
      else delete blk.marker;
      return;
    }
  }

  /** `- `, `1. `, `[ ] `, `> ` at a line's start: a list item, a box to tick, a quote; true if one was made. */
  private markdownShortcut(): boolean {
    if (this.noteEd.note) return false; // (a note is no heading or list)
    const blk = this.blk;
    const text = blk.items.slice(0, this.o).map((i) => (i.t === 'c' ? i.ch : '\0')).join('');
    const listable = blk.kind === 'p' || isListKind(blk.kind);
    // (in a list item, `- ` / `1. ` switch its kind instead of being typed)
    if ((text === '- ' || text === '* ') && listable) {
      blk.items.splice(0, this.o);
      blk.kind = 'li';
      delete blk.check;
      delete blk.marker;
      this.o = 0;
      return true;
    }
    // `1. `, `a) `, `(i) `…: a numbered item in that style, the first of a list (1, a, i) or the
    // next after an item numbered so just above (`b) ` under `a)`); the number itself is counted
    const above = this.doc.blocks[this.b - 1];
    const prev = above?.kind === 'ol' && (above.indent ?? 0) === (blk.indent ?? 0) ? (above.marker ?? '1.') : undefined;
    const mk = listable && /^\S{2,5} $/.test(text) ? parseMarker(text.trim(), prev) : null;
    if (mk && (mk.n === 1 || (prev && (mk.marker ?? '1.') === prev))) {
      blk.items.splice(0, this.o);
      blk.kind = 'ol';
      delete blk.check;
      if (mk.marker) blk.marker = mk.marker;
      else delete blk.marker;
      this.o = 0;
      return true;
    }
    // `[ ] ` / `[x] ` (after `- `, or on a line of its own): a box to tick
    const task = /^(?:[-*] )?\[( |x|X)?\] $/.exec(text);
    if (task && (blk.kind === 'p' || blk.kind === 'li')) {
      blk.items.splice(0, this.o);
      blk.kind = 'li';
      blk.check = !!task[1]?.trim();
      this.o = 0;
      return true;
    }
    // `> `: a quote (joining one just above)
    if (text === '> ' && (blk.kind === 'p' || isListKind(blk.kind)) && !blk.box) {
      blk.items.splice(0, this.o);
      const above = this.doc.blocks[this.b - 1]?.box;
      blk.box = above?.k === 'quote' ? { ...above } : { k: 'quote', id: uid() };
      this.o = 0;
      return true;
    }
    return false;
  }

  // ── boxes to tick ──

  /** Tick or untick a list item's box; on any other line, make it an item with a box to tick. */
  toggleCheck(b = this.b) {
    const blk = this.doc.blocks[b];
    if (!blk || isFigure(blk.kind) || blk.kind === 'tr' || blk.kind === 'code' || blk.kind === 'fence') return;
    this.checkpoint();
    if (blk.kind === 'li' && blk.check !== undefined) blk.check = !blk.check;
    else if (blk.kind === 'p' || isListKind(blk.kind)) (blk.kind = 'li'), (blk.check = false);
    this.forgetBlock(blk);
  }

  /** Lines `a`..`z` (or the caret's): each a list item with a box to tick, or not any more. */
  toggleTasks() {
    const sel = this.selection;
    const [a, z] = sel ? [sel.s.b, sel.e.b] : [this.b, this.b];
    const blocks = this.doc.blocks.slice(a, z + 1).filter((x) => x.kind === 'p' || isListKind(x.kind));
    if (!blocks.length) return this.flash('no lines here to tick');
    this.checkpoint();
    const off = blocks.every((x) => x.kind === 'li' && x.check !== undefined);
    for (const x of blocks) {
      if (off) delete x.check;
      else if (x.kind !== 'li' || x.check === undefined) (x.kind = 'li'), (x.check = false);
      this.forgetBlock(x);
    }
  }

  /**
   * Ctrl+Enter: the lines at the caret (or selected) ticked, or unticked if they all are;
   * a line with no box to tick gets one first.
   */
  private tickLines() {
    const sel = this.selection;
    const [a, z] = sel ? [sel.s.b, sel.e.b] : [this.b, this.b];
    const blocks = this.doc.blocks.slice(a, z + 1).filter((x) => x.kind === 'p' || isListKind(x.kind));
    if (!blocks.length) return;
    this.checkpoint();
    const tasks = blocks.every((x) => x.kind === 'li' && x.check !== undefined);
    const all = tasks && blocks.every((x) => x.check);
    for (const x of blocks) {
      if (tasks) x.check = !all;
      else if (x.kind !== 'li' || x.check === undefined) (x.kind = 'li'), (x.check = false);
      this.forgetBlock(x);
    }
  }

  // ── boxes: theorems, definitions, proofs, quotes ──

  /**
   * The lines at the caret (or selected) in a box of kind `k`: a new box, or the box they're
   * in becoming that kind; already one, they come out of it (what's after them in it stays
   * a box of its own).
   */
  setBox(k: BoxKind) {
    const sel = this.selection;
    const [a, z] = sel ? [sel.s.b, sel.e.b] : [this.b, this.b];
    const blocks = this.doc.blocks;
    if (blocks.slice(a, z + 1).some((x) => x.kind === 'tr')) return this.flash('a table can’t go in a box');
    this.checkpoint();
    if (blocks.slice(a, z + 1).every((x) => x.box?.k === k)) {
      for (let i = a; i <= z; i++) delete blocks[i].box, this.forgetBlock(blocks[i]);
      this.splitBoxAfter(z);
      return;
    }
    // (a line already in a box: that whole box changes kind, and takes in the rest)
    const id = blocks.slice(a, z + 1).find((x) => x.box)?.box?.id ?? uid();
    for (let i = 0; i < blocks.length; i++)
      if ((i >= a && i <= z) || blocks[i].box?.id === id) (blocks[i].box = { k, id }), this.forgetBlock(blocks[i]);
    this.learned('boxes');
  }

  /** The blocks after `b` still in its box (now that `b` left it) become a box of their own. */
  private splitBoxAfter(b: number) {
    const blocks = this.doc.blocks;
    const old = blocks[b + 1]?.box;
    if (!old || blocks[b]?.box?.id === old.id) return;
    // (only if the box also goes on before `b`: else it's whole already)
    if (!blocks.slice(0, b).some((x) => x.box?.id === old.id)) return;
    const id = uid();
    for (let i = b + 1; blocks[i]?.box?.id === old.id; i++) (blocks[i].box = { k: old.k, id }), this.forgetBlock(blocks[i]);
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
  labels = $derived(numberLabels(this.doc.blocks, this.config.numbering === 'heading'));

  /** How this note is numbered (its settings over the settings for all notes), for the exports. */
  get numbering(): Numbering {
    return { within: this.config.numbering === 'heading', headings: this.config.headings };
  }

  /** Each numbered heading's number, 2.1, when the note numbers its headings (none with {-}). */
  headingNums = $derived(this.config.headings ? headingNumbers(this.doc.blocks) : new Map<Id, string>());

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

  /** Switch a note's setting to `value`: the note's own, unless that's what all notes have. */
  private switchNoteSetting(key: C.NoteKey, value: unknown) {
    this.setNoteSetting(key, value === C.getPath(this.globalConfig, key) ? undefined : value);
  }

  /** Number formulas and boxes within each # heading, (2.5) and Theorem 2.3, or through the note. */
  toggleNumbering() {
    const within = this.config.numbering !== 'heading';
    this.switchNoteSetting('numbering', within ? 'heading' : 'through');
    this.flash(within ? 'numbering restarts at each heading, like (2.5) and Theorem 2.3' : 'numbering runs through the whole note, like (1) and Theorem 1');
  }

  /** Number this note's headings, 2 and 2.1 ({-} at a heading's end leaves it out), or not. */
  toggleHeadingNumbers() {
    const on = !this.config.headings;
    this.switchNoteSetting('headings', on);
    this.flash(on ? 'headings numbered 1, 1.1, … (add {-} to a heading to skip it)' : 'headings not numbered');
  }

  /** References show what they point at now (a renumbering, or a target gone: ?). */
  private relabelRefs() {
    const labels = this.labels;
    for (const blk of this.doc.blocks) {
      // a block's cached snapshot is what it holds now (any change forgets it), and walking
      // it is far quicker than reading every character through the live block's proxies
      const snap = this.blockSnaps.get(blk);
      const items = snap && snap.items.length === blk.items.length ? snap.items : blk.items;
      for (let o = 0; o < items.length; o++)
        if (isRefItem(items[o])) {
          const s = (blk.items[o] as MathItem).root[0] as MSym;
          const want = labels.get(s.ref!) ?? (/^\(/.test(s.v) ? '(?)' : '??');
          if (s.v !== want) (s.v = want), this.forget(blk);
        }
    }
  }

  /** Number the display formula at the caret (or take its number off). */
  toggleEqNumber() {
    const m = this.mathItem ?? (this.blk.items[0]?.t === 'm' ? (this.blk.items[0] as MathItem) : null);
    if (!m || !m.display) return this.flash('put the caret on a display formula ($$) to number it');
    this.checkpoint();
    if (m.num) delete m.num;
    else m.num = true;
    this.forgetBlock(this.blk);
  }

  /** Everything a reference can point at, in the note's order: numbered boxes and display formulas. */
  refTargets(): { id: Id; name: string; desc: string; b: number }[] {
    const out: { id: Id; name: string; desc: string; b: number }[] = [];
    const labels = this.labels, seen = new Set<string>();
    const unique = (n: string) => {
      let k = n, i = 2;
      while (seen.has(k)) k = `${n} ${i++}`;
      seen.add(k);
      return k;
    };
    this.doc.blocks.forEach((blk, b) => {
      const box = blk.box;
      if (box && NUMBERED_BOX.has(box.k) && this.boxStarts(b))
        out.push({ id: box.id, name: unique(labels.get(box.id)!.toLowerCase()), desc: plainText(blk.items).replace(OBJ, '…').slice(0, 60), b });
      const m = blk.items[0];
      if (m?.t === 'm' && m.display && m.root.length) {
        const tex = toLatex(m.root).replace(/\s+/g, ' ').trim();
        out.push({ id: m.id, name: unique(labels.get(m.id) ?? 'formula'), desc: tex.slice(0, 60) + (m.num ? '' : '  (numbers it)'), b });
      }
    });
    return out;
  }

  /** A reference to `id` at the caret (an unnumbered formula gets its number). */
  insertRef(id: Id) {
    this.checkpoint();
    for (const blk of this.doc.blocks) {
      const m = blk.items[0];
      if (m?.t === 'm' && m.id === id && !m.num) (m.num = true), this.forgetBlock(blk);
    }
    const label = this.labels.get(id) ?? '?';
    this.deleteSelection();
    this.blk.items.splice(this.o, 0, math([{ k: 'sym', id: uid(), v: label, ref: id }]));
    this.o++;
  }

  /** Go to what a reference points at. */
  followRef(id: Id) {
    const b = this.doc.blocks.findIndex((x) => x.box?.id === id || x.items[0]?.id === id);
    if (b < 0) return this.flash('its target was deleted');
    this.unfoldTo(b);
    this.anchor = null;
    this.setMode('text');
    this.b = b;
    this.o = 0;
  }

  /**
   * What the note defines (a = 2, f(x) = …), for its graphs: worked out again after an edit,
   * only in a note with a graph, and the very same while the formulas that define things are
   * (so a graph isn't drawn again for every key typed elsewhere).
   */
  plotDefs = $derived.by((): Defs | null => {
    void this.version;
    return untrack(() => this.graphDefs());
  });
  private defsMemo: { edits: number; key: string; defs: Defs | null } | null = null;
  private graphDefs(): Defs | null {
    const memo = this.defsMemo;
    if (memo?.edits === this.edits) return memo.defs;
    const graphs = this.doc.blocks.some((b) => b.shapes?.some((s) => s.k === 'plot')) || !!this.doc.ink?.some((s) => s.k === 'plot');
    const fs: string[] = [];
    if (graphs)
      for (const blk of this.doc.blocks)
        for (const it of blk.items) if (it.t === 'm' && it.root.some((n) => n.k === 'sym' && n.v === '=')) fs.push(toLatex(it.root));
    const key = graphs ? fs.join('\n') : '';
    const defs = !graphs ? null : memo?.key === key && memo.defs ? memo.defs : definitions(fs);
    this.defsMemo = { edits: this.edits, key, defs };
    return defs;
  }

  /** The note's definitions (a = 2, f(x) = x^2…) from its formulas before `upTo` (all of them: none given). */
  definitionsBefore(upTo: MathItem | null): Defs {
    const before: string[] = [];
    outer: for (const blk of this.doc.blocks)
      for (const it of blk.items) {
        if (it === upTo) break outer;
        if (it.t === 'm' && it.root.some((n) => n.k === 'sym' && n.v === '=')) before.push(toLatex(it.root));
      }
    return definitions(before);
  }

  /**
   * Ctrl+enter in a formula: what it says worked out, with what the note defines before it
   * (a = 2, f(x) = x^2): `= value` put after it, or after an = it ends with. Again on one
   * worked out (2 + 3 = 5): brought up to date.
   */
  workOut() {
    const item = this.mathItem;
    if (!item) return;
    const root = item.root;
    const eqs = root.flatMap((n, k) => (n.k === 'sym' && n.v === '=' ? [k] : []));
    const after = (k: number) => (k < 0 ? 0 : eqs[k] + 1);
    // what to work out: after the last =, or (ending with =, or with a value worked out before) the part before it
    let from = after(eqs.length - 1), to = root.length;
    const onEq = eqs.length > 0 && (from === root.length || isValueTex(toLatex(root.slice(from))));
    if (onEq) (to = eqs.at(-1)!), (from = after(eqs.length - 2));
    const tex = toLatex(root.slice(from, to));
    const r = evaluate(tex, this.definitionsBefore(item));
    // (a = 2 itself: what it defines is for the formulas after it)
    if ('error' in r && onEq && eqs.length === 1 && define(toLatex(root), noDefs())) return this.flash('this formula defines a value that later formulas can use');
    if ('error' in r) return this.flash(r.error);
    this.checkpoint();
    this.msel = null;
    // (decimals in, decimals out: 0.1 + 0.2 is 0.3, not 3/10)
    const value = valueTex(r.value, /\d\.\d/.test(tex));
    if (onEq) root.splice(to + 1);
    const cur: MCursor = { path: [], off: root.length };
    M.insertParsed(root, cur, parseLatex(onEq ? value : `=${value}`));
    this.mc = { path: [], off: root.length };
  }

  /** Type `s` at the caret, the caret `back` characters before its end ([[|]]). */
  typeText(s: string, back = 0) {
    if (this.mode !== 'text' || this.literal) return;
    this.checkpoint();
    this.deleteSelection();
    this.blk.items.splice(this.o, 0, ...chars(s));
    this.o += s.length - back;
  }

  // ── the outline: headings and boxes, at the page's side ──

  showOutline = $state(false);

  toggleOutline() {
    this.showOutline = !this.showOutline;
    try {
      localStorage.setItem('notex.outline', this.showOutline ? '1' : '');
    } catch {}
  }

  /** What the outline lists: headings (by level) and numbered boxes (theorems…), with where they are. */
  outline = $derived.by(() => {
    const out: { b: number; level: number; text: string; box?: BoxKind; folded: boolean }[] = [];
    const labels = this.labels;
    this.doc.blocks.forEach((blk, b) => {
      const L = this.level(blk);
      if (L) {
        const words = plainText(blk.items).slice(0, blk.items.length - unnumberedOf(plainText(blk.items))).replace(/^#{1,6}\s+/, '').replace(new RegExp(OBJ, 'g'), '…').trim();
        const n = this.headingNums.get(blk.id);
        out.push({ b, level: L, text: (n ? n + ' ' : '') + (words || '(empty heading)'), folded: !!blk.fold });
      }
      else if (blk.box && NUMBERED_BOX.has(blk.box.k) && this.boxStarts(b)) {
        const words = plainText(blk.items).replace(new RegExp(OBJ, 'g'), '…').trim();
        out.push({ b, level: 4, text: `${labels.get(blk.box.id) ?? BOX_NAME[blk.box.k]}${words ? ' · ' + words.slice(0, 40) : ''}`, box: blk.box.k, folded: false });
      }
    });
    return out;
  });

  /** Go to block `b` (from the outline): unfolded, the caret at its start, in view. */
  goToBlock(b: number) {
    if (!this.doc.blocks[b]) return;
    this.unfoldTo(b);
    if (this.mode !== 'text') {
      this.palette = null;
      this.menus.menu = null;
      if (this.mode === 'sketch') this.sketch.exit();
      this.setMode('text');
    }
    this.anchor = null;
    this.b = b;
    this.o = 0;
    this.touch();
  }

  // ── links ──

  /** The link at a caret position, if any. */
  linkAt(pos: Pos): Link | null {
    const blk = this.doc.blocks[pos.b];
    if (!blk || blk.kind === 'code' || blk.kind === 'fence') return null;
    return parseInline(plainText(blk.items)).links.find((l) => l.start <= pos.o && pos.o <= l.end) ?? null;
  }

  /** Open the link at `pos`: a web address in the browser, [[a note]] by its name. False: none there. */
  openLinkAt(pos: Pos): boolean {
    const l = this.linkAt(pos);
    if (!l) return this.openTagAt(pos);
    if (l.note) void this.openNoteNamed(l.to);
    else void F.openUrl(l.to);
    return true;
  }

  /** The tag at a caret position (#calculus), if any. */
  tagAt(pos: Pos): Tag | null {
    const blk = this.doc.blocks[pos.b];
    if (!blk || blk.kind === 'code' || blk.kind === 'fence') return null;
    return parseInline(plainText(blk.items)).tags.find((t) => t.start <= pos.o && pos.o <= t.end) ?? null;
  }

  /**
   * A tag clicked: the notes with it (in the browser, the list of notes filtered by it; on the
   * desktop, where else it is in this note). False: no tag there.
   */
  openTagAt(pos: Pos): boolean {
    const t = this.tagAt(pos);
    if (!t) return false;
    this.showTag(t.name);
    return true;
  }

  /** The notes with a tag: the list of notes, filtered by it (on the desktop, finding it in this note). */
  showTag(name: string) {
    if (F.isDesktop()) return void this.finder.findText(`#${name}`);
    this.notesQuery = `#${name}`;
    this.showNotes = true;
  }

  /**
   * [[a note]]: the note of that name (in the browser, one kept here, made if there's none
   * yet; on the desktop, its file next to this note's).
   */
  async openNoteNamed(link: string) {
    // [[a note#a heading]]: that heading in it; [[#a heading]]: in this note
    const hash = link.indexOf('#'), name = hash < 0 ? link : link.slice(0, hash), heading = hash < 0 ? '' : link.slice(hash + 1).trim();
    if (!name.trim()) return void (heading && this.goToHeading(heading));
    const before = this.doc;
    await this.openNote(name);
    if (heading && this.doc !== before) this.goToHeading(heading);
  }

  /** Go to the heading called `name` (its words, without its #s), else say there's none. */
  goToHeading(name: string) {
    const want = name.trim().toLowerCase();
    const b = this.doc.blocks.findIndex((blk) => /^h[1-3]$/.test(blk.kind) && plainText(blk.items).replace(/^#+\s*/, '').replace(/\s*\{(?:-|\.unnumbered)\}\s*$/, '').trim().toLowerCase() === want);
    if (b < 0) return this.flash(`no heading called “${name.trim()}” here`);
    this.goToBlock(b);
  }

  private async openNote(name: string) {
    const want = name.trim().toLowerCase();
    if (F.isDesktop()) {
      if (!this.file.path) return this.flash('save this note first: [[links]] point to notes in the same folder');
      const path = F.siblingPath(this.file.path, name.trim());
      let doc: Doc;
      try {
        doc = await F.readNote(path);
      } catch {
        return this.flash(`no note called “${name}” next to this one`);
      }
      if (!(await this.files.okToReplace())) return;
      this.load(doc, { path, name: F.baseName(path) });
      return;
    }
    const notes = await L.listNotes();
    const hit = notes.find((n) => n.name.toLowerCase() === want) ?? notes.find((n) => L.shownName(n).toLowerCase() === want || n.title.toLowerCase() === want);
    if (hit) return void (await this.files.openKept(hit.id));
    await this.files.persist();
    this.load({ blocks: [block(chars('# ' + name.trim())), block()], arrows: [], marks: [] }, { path: null, name: name.trim(), id: uid() });
    this.b = 1;
    this.o = 0;
    this.touch();
    await this.files.keepInBrowser();
    this.flash(`a new note: ${name.trim()}`);
  }

  // ── folding: a heading's section out of sight ──

  /** Heading level of a block (0: not a heading). */
  private level = (blk: Block | undefined) => (blk?.kind === 'h1' ? 1 : blk?.kind === 'h2' ? 2 : blk?.kind === 'h3' ? 3 : 0);

  /** The end (exclusive) of heading `h`'s section: the next heading as high or higher. */
  sectionEnd(h: number): number {
    const blocks = this.doc.blocks, L = this.level(blocks[h]);
    let e = h + 1;
    while (e < blocks.length && !(this.level(blocks[e]) && this.level(blocks[e]) <= L)) e++;
    return e;
  }

  /** Which blocks are folded out of sight (in a folded heading's section). */
  folded = $derived.by(() => {
    const blocks = this.doc.blocks;
    const out = new Array<boolean>(blocks.length).fill(false);
    for (let h = 0; h < blocks.length; h++) {
      if (!blocks[h].fold || !this.level(blocks[h])) continue;
      const e = this.sectionEnd(h);
      for (let i = h + 1; i < e; i++) out[i] = true;
      h = e - 1;
    }
    return out;
  });

  /** How many lines heading `h` has folded away. */
  foldedCount = (h: number) => (this.doc.blocks[h]?.fold && this.level(this.doc.blocks[h]) ? this.sectionEnd(h) - h - 1 : 0);

  /** Fold or unfold heading `h` (the caret's section's heading by default). */
  toggleFold(h = this.headingOf(this.b)) {
    const blk = this.doc.blocks[h];
    if (h < 0 || !blk || !this.level(blk)) return this.flash('to fold, put the caret in a section');
    if (!blk.fold && this.sectionEnd(h) === h + 1) return this.flash('nothing under this heading to fold');
    this.checkpoint();
    if (blk.fold) delete blk.fold;
    else blk.fold = true;
    this.forgetBlock(blk);
    // (the caret, if it was in what's folded, goes to the heading)
    if (blk.fold && this.b > h && this.b < this.sectionEnd(h)) (this.b = h), (this.o = blk.items.length), (this.anchor = null);
  }

  /** Every heading folded (or, when all are, unfolded). */
  foldAll(on: boolean) {
    this.checkpoint();
    this.doc.blocks.forEach((blk, h) => {
      if (!this.level(blk) || !!blk.fold === on || (on && this.sectionEnd(h) === h + 1)) return;
      if (on) blk.fold = true;
      else delete blk.fold;
      this.forgetBlock(blk);
    });
    if (on && this.folded[this.b]) {
      const h = this.headingOf(this.b);
      (this.b = h), (this.o = this.doc.blocks[h].items.length), (this.anchor = null);
    }
  }

  /** The heading whose section block `b` is in (-1: none above it). */
  headingOf(b: number): number {
    for (let h = b; h >= 0; h--) if (this.level(this.doc.blocks[h])) return h;
    return -1;
  }

  /** Unfold whatever hides block `b`. */
  unfoldTo(b: number) {
    for (let h = b - 1; h >= 0 && this.folded[b]; h--) {
      const blk = this.doc.blocks[h];
      if (blk.fold && this.level(blk) && this.sectionEnd(h) > b) delete blk.fold, this.forgetBlock(blk);
    }
  }

  /** After an action: the caret never rests in what's folded (it went past it, or into it: open it). */
  private keepOutOfFolds(from: number) {
    if (!this.folded[this.b]) return;
    let h = this.b;
    while (h > 0 && (this.folded[h] || !this.doc.blocks[h].fold)) h--;
    const e = this.sectionEnd(h);
    // moving down from the heading: past its section; moving up into it: to the heading
    if (from <= h && e < this.doc.blocks.length) (this.b = e), (this.o = 0);
    else if (from >= e) (this.b = h), (this.o = this.doc.blocks[h].items.length);
    else this.unfoldTo(this.b);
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
        const rest = blk.items.splice(this.o);
        this.doc.blocks.splice(this.b + 1, 0, block([m]), ...(rest.length ? [block(rest)] : []));
        this.b++;
      } else blk.items.push(m);
      this.o = 0;
    } else {
      this.blk.items.splice(this.o, 0, m);
    }
    this.mc = { path: [], off: 0 };
    this.setMode('math');
  }

  private enterMath(atEnd: boolean) {
    const m = this.mathItem;
    if (!m) return;
    this.anchor = null;
    this.mc = { path: [], off: atEnd ? m.root.length : 0 };
    this.setMode('math');
  }

  /** Leave math into text, before or after the item. */
  exitMath(after: boolean) {
    this.o += after ? 1 : 0;
    this.island = null;
    this.setMode('text');
  }

  // ── math ──

  /**
   * The formula as it would be with `k` typed as itself (see takeBack): for a key that may
   * make something else (a `/` a fraction, a letter a symbol: `xx` ×, `pi` π), not for brackets
   * and scripts, which Backspace takes away as it is.
   */
  private mathLiteral(root: MRow, cur: MCursor, k: string): ((after: MRow) => { root: MRow; cur: MCursor }) | null {
    if (`^_"'()[]{}|`.includes(k) || OPENERS[k]) return null;
    const lit = { root: structuredClone($state.snapshot(root)) as MRow, cur: structuredClone($state.snapshot(cur)) as MCursor };
    const prev = M.rowAt(root, cur.path)[cur.off - 1];
    // (made once typed: a symbol the key took into a longer name is spelt out, `int` not ∈t)
    return (after) => {
      M.typeLiteral(lit.root, lit.cur, k, !!prev && !M.hasNode(after, prev.id));
      return lit;
    };
  }

  mathKey(k: string): boolean {
    const item = this.mathItem!;
    const root = item.root;
    const cur = this.mc;
    const leader = this.pending === ';';
    this.pending = '';
    // a key that isn't typing ends LaTeX-style scripts in progress (the caret may go anywhere)
    if (k.length !== 1 && cur.auto) cur.auto = undefined;

    if (leader && k.length === 1) {
      this.checkpoint('type');
      M.settleAuto(root, cur, '\\'); // a symbol: one thing of its own
      if (k === ';') M.insertNode(root, cur, sym(';'));
      else if (GREEK_LEADER[k]) M.insertNode(root, cur, sym('\\' + GREEK_LEADER[k]));
      else M.typeChar(root, cur, k);
      return true;
    }
    const text = M.inTextSlot(root, cur);

    // the end of a formula made by auto-math: space (, ; :) carries on in the text
    if (this.island === item.id && /^[ ,;:.!?]$/.test(k) && !this.mathSelRange) {
      // (out of a script it doesn't continue first: `x^2.` but `x^1.5`)
      M.settleAuto(root, cur, k);
      if (!cur.path.length) {
        this.exitMath(true);
        return this.textKey(k);
      }
    }
    if (this.island && this.island !== item.id) this.island = null;

    // Selection inside the formula.
    if (/^((C-)?S-(Left|Right)|S-(Up|Home|End)|C-a)$/.test(k)) {
      this.extendMathSel(k);
      return true;
    }
    const range = this.mathSelRange;
    if (range) {
      const { s, e } = range;
      const wrapper = text ? null : k === '/' ? cmd('frac', [[], []]) : OPENERS[k] ? cmd(OPENERS[k], [[]]) : null;
      if (k === '\\') return this.commands.openPalette('math'), true; // the chosen command wraps the selection
      this.msel = null;
      if (wrapper) {
        this.checkpoint();
        M.wrapRange(root, cur, s, e, wrapper);
        return true;
      }
      if (k === 'Escape') return true;
      if (k === 'Left' || k === 'Right') {
        cur.off = k === 'Left' ? s : e;
        return true;
      }
      if (k === 'Backspace' || k === 'Delete' || k.length === 1) {
        this.checkpoint();
        M.takeRange(root, cur, s, e);
        if (k.length !== 1) return true;
      }
    } else this.msel = null;

    switch (k) {
      case 'Escape': this.exitMath(true); return true;
      case 'Left': case 'A-h': if (!M.moveLeft(root, cur)) this.exitMath(false); return true;
      case 'Right': case 'A-l': if (!M.moveRight(root, cur)) this.exitMath(true); return true;
      case 'C-Left': if (!M.wordMove(root, cur, -1)) this.exitMath(false); return true;
      case 'C-Right': if (!M.wordMove(root, cur, 1)) this.exitMath(true); return true;
      case 'Up': case 'A-k': M.moveVert(root, cur, 'up'); return true;
      case 'Down': case 'A-j': M.moveVert(root, cur, 'down'); return true;
      case 'Home': cur.path = []; cur.off = 0; return true;
      case 'End': cur.path = []; cur.off = root.length; return true;
      case 'C-Enter': this.workOut(); return true;
      case 'Tab': if (!M.nextSlot(root, cur)) this.exitMath(true); return true;
      case 'S-Tab': if (!M.prevSlot(root, cur)) this.exitMath(false); return true;
      case 'C-z': this.undo(); return true;
      case 'C-y': case 'C-S-z': this.redo(); return true;
      case 'Backspace':
        if (this.takeBackNow()) return true;
        this.checkpoint('type');
        if (!M.backspace(root, cur)) {
          if (!root.length) { this.blk.items.splice(this.o, 1); this.setMode('text'); }
          else this.exitMath(false);
        }
        return true;
      case 'Delete': this.checkpoint('type'); M.deleteForward(root, cur); return true;
      // a whole piece (as Ctrl+arrows move); at the edge of a box, as Backspace / Delete
      case 'C-Backspace': case 'C-Delete': {
        const d = k === 'C-Delete' ? 1 : -1;
        const to = { path: [...cur.path], off: cur.off };
        if (cur.off === (d > 0 ? M.rowAt(root, cur.path).length : 0) || !M.wordMove(root, to, d)) return this.mathKey(d > 0 ? 'Delete' : 'Backspace');
        this.checkpoint();
        M.takeRange(root, cur, Math.min(cur.off, to.off), Math.max(cur.off, to.off));
        return true;
      }
      case 'Enter':
        if (M.gridNext(root, cur, 'row')) return true;
        this.exitMath(true);
        return true;
    }
    if (text && k.length === 1) {
      this.checkpoint('type');
      M.typeChar(root, cur, k);
      return true;
    }
    switch (k) {
      case '$':
        if (!root.length && !item.display && !this.noteEd.note) {
          // `$$` → display math
          this.blk.items.splice(this.o, 1);
          const back = this.lineNow('$$');
          this.insertMath(true);
          this.substituted(back);
        } else this.exitMath(true);
        return true;
      case ' ':
        M.space(root, cur);
        this.lastKind = ''; // (an undo step ends with the word)
        return true;
      case ';': this.pending = ';'; return true;
      case '\\': this.commands.openPalette('math'); return true;
      case '&': if (M.gridNext(root, cur, 'col')) return true; break;
    }
    if (k.length === 1) {
      this.checkpoint('type');
      const scripts = cur.auto?.length ?? 0;
      const asTyped = this.mathLiteral(root, cur, k);
      M.typeChar(root, cur, k);
      const literal = asTyped?.(root);
      if (literal && toLatex(literal.root) !== toLatex(root)) {
        const { b, o } = this;
        this.substituted(() => {
          item.root.splice(0, item.root.length, ...literal.root);
          this.b = b;
          this.o = o;
          this.mc = literal.cur;
          this.setMode('math');
        });
      }
      if (cur.auto?.some((a) => a.grouped)) this.learned('script-group');
      else if (/^[a-zA-Z0-9]$/.test(k) && (cur.auto?.length ?? 0) < scripts) this.tip('script-group', 'use x^(…) for a superscript longer than one character');
      if (/^[a-zA-Z]$/.test(k)) this.nameTip(root, cur);
      return true;
    }
    return false;
  }

  /** Typed a name that a switched-off substitution group knows (alpha, sqrt, sin): say how to get it. */
  private nameTip(root: MRow, cur: MCursor) {
    const r = M.rowAt(root, cur.path);
    let w = '';
    for (let i = cur.off - 1; i >= 0 && w.length <= 8; i--) {
      const n = r[i];
      if (n.k !== 'sym' || n.src || !/^[a-zA-Z]$/.test(n.v)) break;
      w = n.v + w;
    }
    if (w.length < 3 || M.isSubstitution(w)) return;
    const g = SUB_GROUPS.find((g) => !g.template && g.subs[w] !== undefined && !this.config.typing.substitutions[g.id]);
    if (g) this.tip('sub-names', `type \\${w} for the symbol, or turn on ${g.label} in settings › substitutions`, 2);
  }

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

  private extendMathSel(k: string) {
    const root = this.mathItem!.root;
    const cur = this.mc;
    if (k === 'C-a') {
      cur.path = [];
      this.msel = 0;
      cur.off = root.length;
      return;
    }
    if (this.msel === null) this.msel = cur.off;
    const row = M.rowAt(root, cur.path);
    const script = (i: number) => row[i]?.k === 'cmd' && !!CMDS[(row[i] as MCmd).name]?.script;
    // At the edge of a box, grow to the whole enclosing structure.
    const grow = (dir: 1 | -1) => {
      const st = cur.path[cur.path.length - 1];
      if (!st) return;
      cur.path = cur.path.slice(0, -1);
      const parent = M.rowAt(root, cur.path);
      let [s, e] = [st.i, st.i + 1];
      while (e < parent.length && parent[e].k === 'cmd' && CMDS[(parent[e] as MCmd).name]?.script) e++;
      [this.msel, cur.off] = dir === 1 ? [s, e] : [e, s];
    };
    switch (k) {
      case 'S-Left':
        if (cur.off === 0) return grow(-1);
        cur.off--;
        while (cur.off > 0 && script(cur.off)) cur.off--;
        return;
      case 'S-Right':
        if (cur.off === row.length) return grow(1);
        cur.off++;
        while (cur.off < row.length && script(cur.off)) cur.off++;
        return;
      // by whole pieces, as Ctrl+arrows move (out of the box at its edge)
      case 'C-S-Left': case 'C-S-Right': {
        const d = k === 'C-S-Right' ? 1 : -1;
        if (cur.off === (d > 0 ? row.length : 0)) return grow(d);
        const c = { path: [...cur.path], off: cur.off };
        M.wordMove(root, c, d);
        cur.off = c.off;
        return;
      }
      case 'S-Up': return grow(1);
      case 'S-Home': cur.off = 0; return;
      case 'S-End': cur.off = row.length; return;
    }
  }

  // ── config ──

  /** (Re)load the config from disk and apply it. */
  async loadConfig() {
    const { config, error } = await C.loadConfig();
    this.useConfig(config);
    if (error) this.flash(error);
  }

  private useConfig(c: C.Config) {
    this.globalConfig = c;
    this.applyConfig();
  }

  /** Put the settings in use into effect (the page calls this whenever they change: another note too). */
  applyConfig() {
    const c = this.config;
    C.applyConfig(c);
    M.setMathSnippets(c.snippets.math);
    M.setLatexScripts(c.typing.latexScripts);
    M.setSubstitutions(c.typing.substitutions);
    this.pageLayout.geoEpoch++; // sizes may have changed
    this.touch();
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
    this.flash(`theme: ${theme}`);
  }

  async copyText(s: string, what: string) {
    try {
      await navigator.clipboard.writeText(s);
      this.flash(`copied ${what} to clipboard`);
    } catch {
      this.flash('clipboard unavailable');
    }
  }

  async importJSON() {
    try {
      const d = JSON.parse(await navigator.clipboard.readText());
      if (!Array.isArray(d.blocks)) throw 0;
      this.checkpoint();
      this.doc = withMarkdown({ blocks: d.blocks, arrows: d.arrows ?? [], marks: d.marks ?? [], ...settingsOf(d.settings) });
      this.derive(0, Infinity);
      this.b = 0;
      this.o = 0;
      this.touch();
    } catch {
      this.flash("the clipboard doesn't contain a notex document");
    }
  }

  /** The draw menu (ctrl+d), from text or math: at the caret, or under `under` (a button). Whether it opened. */
  openDrawMenu(under?: DOMRect): boolean {
    if ((this.mode !== 'text' && this.mode !== 'math') || this.noteEd.note) return false;
    this.commands.openPalette('draw');
    if (under && this.page) {
      const pr = this.page.getBoundingClientRect();
      this.paletteAt = { x: under.left - pr.left, y: under.bottom - pr.top - 4, w: under.width, h: 0 };
    }
    return true;
  }

  /** The welcome note, as it comes (a new copy: one made your own is kept as it is). */
  async openWelcome() {
    if (!(await this.files.okToReplace())) return;
    this.load(welcomeDoc(), { path: null, name: 'welcome', ...(F.isDesktop() ? {} : { id: uid() }) });
    this.showNotes = false;
    this.showHelp = false;
  }

  /** What's open over the page, by the toolbar button that opens it (null: nothing, or something else). */
  get openByToolbar(): 'draw' | 'table' | 'settings' | 'help' | 'notes' | null {
    if (this.palette?.ctx === 'draw' && this.paletteAt) return 'draw';
    if (this.menus.menu?.table) return 'table';
    return this.showSettings ? 'settings' : this.showHelp ? 'help' : this.showNotes ? 'notes' : null;
  }

  /** Close every menu and panel (a toolbar button was clicked: it acts instead). */
  closeMenus() {
    if (this.mode === 'palette') this.commands.closePalette();
    this.menus.menu = null;
    this.showSettings = false;
    this.settingsEditing = false;
    this.showHelp = false;
    this.showNotes = false;
  }

  /** Show or hide one of the bars around the page. */
  toggleBar(bar: 'toolbar' | 'statusBar') {
    this.updateConfig({ ui: { ...this.globalConfig.ui, [bar]: !this.globalConfig.ui[bar] } });
  }

  // ───────────────────────── hints ─────────────────────────

  private showHints(targets: { rect: Rect; act: () => void }[]) {
    if (!targets.length || !this.page) return this.flash('nothing to select');
    const origin = this.page.getBoundingClientRect();
    const labels = hintLabels(targets.length);
    this.hints = { list: targets.map((t, n) => ({ label: labels[n], rect: relTo(t.rect, origin), act: t.act })), typed: '' };
    this.setMode('hint');
  }

  hintTargets() {
    const view = this.page?.parentElement?.getBoundingClientRect();
    const ts = this.drawings.level0()
      // punctuation-only words just add noise
      .filter((l) => l.k !== 'word' || this.doc.blocks[l.b].items.slice(l.s, l.e + 1).some((i) => i.t === 'c' && /[\p{L}\p{N}]/u.test(i.ch)))
      .map((l) => ({ l, r: this.rectOfIds(this.drawings.anchorIds(l)) }))
      .filter((t): t is { l: Loc; r: Rect } => !!t.r && (!view || (t.r.y + t.r.h > view.top && t.r.y < view.bottom)))
      .map(({ l, r }) => ({ rect: r, act: () => (this.pick!.loc = l) }));
    this.showHints(ts);
  }

  selectDrawingByHint() {
    if (!this.page) return;
    const origin = this.page.getBoundingClientRect();
    const at = (p: { x: number; y: number }, id: Id) => ({
      rect: { x: p.x + origin.left - 6, y: p.y + origin.top - 8, w: 12, h: 16 },
      act: () => this.drawings.selectDrawing(id),
    });
    const ts = [
      ...this.doc.arrows.filter((a) => this.arrowGeos[a.id]).map((a) => at(this.arrowGeos[a.id].mid, a.id)),
      ...this.doc.marks.flatMap((m) => {
        const r = this.rectOfIds(m.at);
        return r ? [at({ x: r.x - origin.left, y: r.y - origin.top }, m.id)] : [];
      }),
    ];
    if (!ts.length) return this.flash('no drawings yet');
    this.prevMode = 'text';
    this.showHints(ts);
  }

  hintKey(k: string): boolean {
    const h = this.hints!;
    if (k === 'Escape') { this.hints = null; this.mode = this.prevMode; return true; }
    if (k === 'Backspace') { h.typed = h.typed.slice(0, -1); return true; }
    if (k.length !== 1) return true;
    h.typed += k;
    const matches = h.list.filter((x) => x.label.startsWith(h.typed));
    if (!matches.length) { this.hints = null; this.mode = this.prevMode; return true; }
    if (matches.length === 1 && matches[0].label === h.typed) {
      this.hints = null;
      this.mode = this.prevMode;
      matches[0].act();
    }
    return true;
  }

  /** Remove arrows and marks whose targets were deleted. */
  pruneDrawings() {
    if (!this.doc.arrows.length && !this.doc.marks.length) return;
    const sets = this.doc.blocks.map((blk) => this.idsOf(blk));
    const ids = { has: (id: Id) => sets.some((set) => set.has(id)) };
    const keep = this.doc.arrows.filter((a) => a.from.some((i) => ids.has(i)) && a.to.some((i) => ids.has(i)));
    if (keep.length !== this.doc.arrows.length) this.doc.arrows = keep;
    const marks = this.doc.marks.filter((m) => m.at.some((i) => ids.has(i)));
    if (marks.length !== this.doc.marks.length) this.doc.marks = marks;
  }

  async afterRender() {
    await tick();
    this.pageLayout.layout();
  }
}

// ───────────────────────── utilities ─────────────────────────

/** Spacing commands in math (no ink, so no height to size the caret by). */
export const SPACES = new Set(['\\,', '\\:', '\\;', '\\!', '\\ ', '\\quad', '\\qquad', '\\enspace']);

export const isSpace = (it: { t: string; ch?: string }) => it.t === 'c' && /\s/.test(it.ch!);
export const cmpPos = (a: Pos, b: Pos) => a.b - b.b || a.o - b.o;

const cloneItem = (it: Item): Item => (it.t === 'c' ? { ...it, id: uid() } : { ...it, id: uid(), root: cloneRow(it.root) });

/** The characters of some items, with anything else as a NUL. */
export const plainText = (items: Item[]) => items.map((i) => (i.t === 'c' ? i.ch : '\0')).join('');

function itemsToText(items: Item[]): string {
  return items.map((it) => (it.t === 'c' ? it.ch : it.display ? `$$${toLatex(it.root)}$$` : `$${toLatex(it.root)}$`)).join('');
}

/** Plain text where `$...$` / `$$...$$` spans become math items. */
export const textWithMath = inlineItems;

/** Locate a node by id: the path to its row and its index there. */
export function findNode(row: MRow, id: Id, path: Step[] = []): { path: Step[]; i: number } | null {
  for (let i = 0; i < row.length; i++) {
    const n = row[i];
    if (n.id === id) return { path, i };
    if (n.k === 'cmd')
      for (let s = 0; s < n.slots.length; s++) {
        const f = findNode(n.slots[s], id, [...path, { i, s }]);
        if (f) return f;
      }
  }
  return null;
}
export const round = (n: number) => Math.round(n * 100) / 100;

/** A key as the help shows it: `S-F10` → `shift+f10`, `Delete` → `del`. */
export function keyLabel(k: string): string {
  const mods: Record<string, string> = { C: 'ctrl', S: 'shift', A: 'alt' };
  const parts = k.split('-');
  const key = parts.pop()!;
  const names: Record<string, string> = { Delete: 'del', Backspace: 'bksp', Escape: 'esc', Up: '↑', Down: '↓', Left: '←', Right: '→', ContextMenu: 'menu' };
  return [...parts.map((p) => mods[p] ?? p), names[key] ?? (key.length > 1 ? key.toLowerCase() : key)].join('+');
}

/** Group each node with the scripts that follow it. */
export function groups(row: MRow): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < row.length; i++) {
    let j = i;
    while (j + 1 < row.length && row[j + 1].k === 'cmd' && CMDS[(row[j + 1] as MCmd).name]?.script) j++;
    out.push([i, j]);
    i = j;
  }
  return out;
}

function keyName(e: KeyboardEvent): string | null {
  const k = e.key;
  if (k === 'Shift' || k === 'Control' || k === 'Alt' || k === 'Meta' || k === 'Dead' || k === 'Unidentified') return null;
  const named: Record<string, string> = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down' };
  const base = named[k] ?? k;
  const altGr = e.ctrlKey && e.altKey;
  if (base.length === 1 && !e.metaKey && (altGr || (!e.ctrlKey && !e.altKey))) return base;
  let mods = '';
  if (e.ctrlKey || e.metaKey) mods += 'C-';
  if (e.altKey) mods += 'A-';
  if (e.shiftKey) mods += 'S-';
  return mods + (base.length === 1 ? base.toLowerCase() : base);
}

export function describeInserter(name: string): string {
  const ins = MATH_PALETTE[name];
  const nodes = 'node' in ins ? [ins.node()] : ins.nodes();
  const n = nodes[0];
  // (a matrix: its size too)
  if (n.k === 'cmd' && CMDS[n.name]?.grid && n.cols) return `\\${n.name}  ${n.slots.length / n.cols}×${n.cols}`;
  if (name === 'slash') return '/  a slash, not a fraction';
  return n.k === 'sym' ? n.v : `\\${n.name}`;
}

const ZOOM_MIN = 0.5, ZOOM_MAX = 3;

/** The zoom kept on this device. */
function readZoom(): number {
  try {
    const z = parseFloat(localStorage.getItem('notex.zoom') ?? '');
    return z >= ZOOM_MIN && z <= ZOOM_MAX ? z : 1;
  } catch {
    return 1;
  }
}

/** Prefix-free labels that stay short (vimium-style): single letters first, then pairs. */
export function hintLabels(n: number): string[] {
  const alpha = 'asdfjklghqweruiopzxcvnmbty';
  const out = [''];
  let off = 0;
  while (out.length - off < n || out.length === 1) {
    const h = out[off++];
    for (const c of alpha) out.push(h + c);
  }
  return out.slice(off, off + n).sort();
}

/** The groups commands are found by, besides their names and descriptions (style finds bold…). */
export const TAGS: Record<string, string> = Object.fromEntries([
  ...['bold', 'italic', 'inlinecode', 'strikethrough', 'texthighlight'].map((n) => [n, 'style format text']),
  ...['h1', 'h2', 'h3', 'p', 'li', 'ol', 'code', 'todo'].map((n) => [n, 'kind block line format']),
  ...['fold', 'foldall', 'unfoldall', 'outline'].map((n) => [n, 'fold section outline']),
  ...['save', 'saveas', 'open', 'new', 'notes', 'markdown', 'copymarkdown', 'export', 'pdf', 'json', 'import'].map((n) => [n, 'file export']),
  ...['number', 'ref', 'math', 'display'].map((n) => [n, 'math equation formula']),
  ...['diagram', 'graph', 'sketch', 'image', 'table'].map((n) => [n, 'insert']),
]);

export const BOX_DESC: Record<BoxKind, string> = {
  theorem: 'a theorem: a numbered box (again: out of it)',
  lemma: 'a lemma: a numbered box',
  proposition: 'a proposition: a numbered box',
  corollary: 'a corollary: a numbered box',
  definition: 'a definition: a numbered box',
  example: 'an example: a numbered box',
  problem: 'a problem: Problem 1, 2… on their own; (4.12) first gives it that number',
  exercise: 'an exercise: Exercise 1, 2… on their own; (4.12) first gives it that number',
  remark: 'a remark',
  proof: 'a proof, ending with ∎',
  quote: 'a quote: > at a line’s start',
};

export const MARK_DESC: Record<MarkKind, string> = {
  box: 'draw a box around something',
  circle: 'circle something',
  underline: 'underline something',
  highlight: 'highlight something',
  brace: 'brace under something',
  strike: 'strike something out',
};
export const MARK_VERB: Record<MarkKind, string> = {
  box: 'box', circle: 'circle', underline: 'underline', highlight: 'highlight', brace: 'put a brace under', strike: 'strike out',
};

export const nextInk = (c: string | undefined) => INKS[(INKS.indexOf((c ?? '') as (typeof INKS)[number]) + 1) % INKS.length] || undefined;

/** Order-independent key for a set of anchor ids. */
export const idKey = (ids: Id[]) => [...ids].sort().join(' ');

/** Reading order of two locations (block, then first offset). */
export function cmpLoc(a: Loc, b: Loc): number {
  const off = (l: Loc) => (l.k === 'word' ? l.s : l.k === 'item' || l.k === 'node' ? l.o : 0);
  return a.b - b.b || off(a) - off(b);
}
