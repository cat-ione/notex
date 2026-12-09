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
import { type ArrowGeo } from './arrows';
import { INKS, lineIds, sideBrace, type MarkGeo } from './marks';
import { inlineItems } from './paste';
import { BOLD, CITE, CODE, FOOT, HIGHLIGHT, ITALIC, LINK, MARK, OBJ, STRIKE, SUB, SUP, UNDER, closesFence, contentsBlock, fenceOf, headingOf, pageBreakBlock, parseInline, ruleBlock, unnumberedOf } from './markdown';
import { rawInk, serialize, settingsOf, withMarkdown, type FileParts } from './format';
import { welcomeDoc } from './welcome';
import * as F from './files';
import { keepsNotes, usesLibrary } from './vault.svelte';
import * as L from './library';
import { cellSpans, findTables, isWall, wall } from './tables';
import * as C from './config';
import { inkRects, measure, relTo, union, type Rect, byLine, fromDOM } from './geom';
import * as M from './math/edit';
import { CMDS, MATH_PALETTE, MATRICES } from './math/defs';
import { definitions } from './math/definitions';
import { MATH_OF, TEXT_OPS, mathStart } from './math/automath';
import { label, relabel, resolve, type KeyCtx, type Said } from './keymap';
import { toLatex, type MCursor, type MSelRange, type Step } from './math/latex';
import { Sketcher, type Target, type Tool } from './sketch/sketcher.svelte';
import type { Workspace } from './workspace.svelte';
import { Palette } from './editor/palette.svelte';
import { Paper } from './editor/paper.svelte';
import { NoteFiles } from './editor/files.svelte';
import { PageLayout } from './editor/layout.svelte';
import { NoteTyping } from './editor/notes.svelte';
import { GraphEditing, type GraphState } from './editor/graph.svelte';
import { NoteHistory } from './editor/history.svelte';
import { PointerInput } from './editor/mouse.svelte';
import { MathTyping } from './editor/math.svelte';
import { Menus } from './editor/menus.svelte';
import { Drawings } from './editor/drawings.svelte';
import { Finder } from './editor/find.svelte';
import { Links } from './editor/links.svelte';
import { Sections } from './editor/sections.svelte';
import { Clipboard } from './editor/clipboard.svelte';
import { References } from './editor/refs.svelte';
import { Tables } from './editor/tables.svelte';
import { Formatting } from './editor/formatting.svelte';
import { NoteImages } from './editor/images.svelte';
import { ScreenReader } from './editor/reader.svelte';
import { Citations } from './editor/cites.svelte';
import { Sheets } from './editor/sheets.svelte';
import { InkList, isBox, labelled, strokePx, WIDTHS, type Placed, type Shape } from './sketch/shapes';
import { ringOf, RING_ITEMS, type RingContext, type RingId } from './sketch/ring';
import type { IconName } from './icons';
import { rememberRecent } from './recent';
import { block, ch, chars, cmd, isFigure, isListKind, isRefItem, itemAt, itemLines, MAX_INDENT, math, plainCopy, OWN_COUNT, sym, uid, type BoxKind, type Attach, type Char, type Block, type Mark, type MarkKind, type BlockKind, type Doc, type Id, type Item, type MathItem, type MCmd, type MRow } from './model';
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
/** The words (and their usual short forms) that start a box when a line starts with one and a full stop or colon: `Thm. `, `Proof: `. */
const BOX_WORDS: Record<string, BoxKind> = {
  theorem: 'theorem', thm: 'theorem', lemma: 'lemma', lem: 'lemma', proposition: 'proposition', prop: 'proposition',
  corollary: 'corollary', cor: 'corollary', definition: 'definition', def: 'definition', defn: 'definition',
  example: 'example', remark: 'remark', rem: 'remark', proof: 'proof', pf: 'proof', problem: 'problem', prob: 'problem', exercise: 'exercise',
};
const CLOSERS = ')]}"';
/** Typed around a selection (config typing.pairMarkdown). */
const MD_PAIRS = '*_`~';
/** Each style's markdown marker. */
const MARKER = { b: '**', i: '*', c: '`', s: '~~', h: '==', u: '++', sup: '^', sub: '~' } as const;

export type Loc =
  | { k: 'word'; b: number; s: number; e: number }
  | { k: 'item'; b: number; o: number }
  | { k: 'node'; b: number; o: number; path: Step[]; i: number; j: number }
  | { k: 'block'; b: number }
  | { k: 'ids'; b: number; ids: Id[] };

export type Pos = { b: number; o: number };

/** `tags`: words it's found by too, as a group (draw, table, box…), besides its description's. */
/** `short`: names it's known by in LaTeX (thm, defn), which find it first when typed whole. */
/** A command in the palette; `needs`: what a note must allow for it to be listed (else typing its name says it's off). */
export type PaletteEntry = { name: string; desc: string; run: () => void; draw?: boolean; keep?: true; tags?: string; short?: string[]; early?: string; needs?: C.AllowKey };
/** A choice on the ring menu: does `run`, or opens a ring of its own (`sub`). `color`: shown as a dot of it. */
/** An item of the ring menu: its icon (see icons.ts), or a colour's dot, or a line `width` wide; `bottom`: the ring turns to put it at the bottom. */
export type RadialItem = { label: string; icon: IconName | ''; run?: () => void; sub?: () => RadialItem[]; on?: boolean; off?: boolean; color?: string; width?: number; bottom?: boolean };

/** Which palette: text's commands, math's, drawing's, a drawing's actions, or what to refer to. */
export type PaletteCtx = 'math' | 'text' | 'draw' | 'style' | 'ref' | 'note' | 'cite' | 'folder';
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
/** (`on`: a choice that's in effect, ticked in the menu) */
export type DrawingAction = { name: string; desc: string; keys: string[]; run: (key?: string) => void; menu?: false; keyOnly?: true; more?: string; off?: boolean; on?: boolean; sep?: true };
/** (`tex`: what a math command makes, typeset beside it) */
export type PaletteItem = { name: string; desc: string; draw?: boolean; rule?: true; tex?: string; math?: true };
export type Spacer = { above?: number; below?: number };
type Hint = { label: string; rect: Rect; act: () => void };
/** An undo step: the document as it was, the caret then, and (`what`) what the step did, if it can't be seen. */
/** (`mc`: where the caret was in a formula, the caret in one then) */
type Snap = { doc: Doc; b: number; o: number; what?: string; mc?: MCursor };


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
  // (an array's only)
  ['align:l', 'alignleft', 'align this column left'],
  ['align:c', 'aligncenter', 'center this column'],
  ['align:r', 'alignright', 'align this column right'],
  // (a matrix's only, not cases or aligned)
  ['T', 'transpose', 'transpose the matrix'],
  ['kind:pmatrix', 'parens', 'round brackets ( )'],
  ['kind:bmatrix', 'brackets', 'square brackets [ ]'],
  ['kind:vmatrix', 'bars', 'determinant bars | |'],
  ['kind:Bmatrix', 'braces', 'curly braces { }'],
  ['kind:matrix', 'nobrackets', 'no brackets'],
] as const;
/** The matrix actions for the grid the caret is in (a matrix's own only in a matrix). */
export const gridActions = (name: string) =>
  MATRIX_ACTIONS.filter(([what]) => (what.startsWith('align:') ? name === 'array' : !(what === 'T' || what.startsWith('kind:')) || (MATRICES.includes(name) && what !== `kind:${name}`)));
/** A matrix of a chosen size (pmatrix3x3): found when typed, not listed with nothing typed. */
export const SIZED = /\dx\d$/;
/** A note's file; `folder`, in the browser, the folder it's kept in (none for the top). */
/**
 * Where a note is saved. `time`: when its file last changed (a kept note: when it was last saved),
 * in ms, as this window wrote or read it. Another time there: another program or window changed it.
 */
export type NoteFile = { path: string | null; name: string; id?: string; folder?: string; time?: number };
/** Most room (px) a line or formula is ever pushed by, so a feedback bug can't run away. */
export const MAX_ROOM = 400;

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
  set doc(v: Doc) { this.note.doc = v.ink ? { ...v, ink: InkList.keep(v.ink) } : v; }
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
  palette = $state<{ ctx: PaletteCtx; query: string; sel: number; at: number; mark: number | null; notes?: PaletteItem[]; open?: boolean | 'pane' } | null>(null);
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

  // ── the ring menu: round the pen or finger, what can be done there ──

  radial = $state<{ x: number; y: number; title: string; items: RadialItem[]; pointer?: number } | null>(null);
  /** Where the ring opened: a diagram there (for a tool chosen from it), else the note. */
  private radialCanvas: Id | null = null;
  /**
   * A graph being zoomed by the dial, or panned, from the ring (for a pen, with no wheel or
   * second finger): round (x, y) on the screen, where the ring was.
   */
  graphDial = $state<{ kind: 'zoom' | 'pan'; x: number; y: number; t: Target; id: Id } | null>(null);

  /**
   * The ring at (x, y) (client coordinates): on a selection, what can be done to it; on a
   * graph, zoom and pan; else the tools (choosing one starts drawing there: in the diagram under
   * it, or on the note); each as set (see ring.ts). `pointer`: the press that opened it (sliding it to an item and
   * lifting chooses).
   */
  openRadial(x: number, y: number, pointer?: number) {
    const sk = this.sketch;
    this.graphDial = null;
    if (this.palette) this.commands.closePalette();
    this.menus.menu = null;
    const el = document.elementFromPoint(x, y);
    this.radialCanvas = (el?.closest('[data-diagram]') as HTMLElement | null)?.dataset.diagram ?? null;
    const sel = sk.active ? sk.selected : [];
    const one = sel.length === 1 ? sel[0] : null;
    // (on a 2D graph, or one selected, wherever the ring is (beside it, from its ⋯): zoom and pan it, by the pen alone)
    const view = one?.k === 'plot' && sk.on ? sk.graphView2d(sk.on, one.id) : null;
    const g = one && view && sk.on ? { t: sk.on, id: one.id, view } : sk.graphAt(x, y);
    const ctx: RingContext = sel.length ? 'selection' : g ? 'graph' : 'tools';
    const colours = (): RadialItem[] =>
      INKS.map((c) => ({ label: c || 'text colour', icon: '', color: c ? `var(--ink-${c})` : 'var(--fg)', on: sk.color === c, run: () => sk.restyle({ color: c }) }));
    const tool = (t: Tool, label: string, icon: IconName): RadialItem => ({
      label, icon, on: sk.active && sk.tool === t,
      run: () => {
        if (!sk.active) sk.enter(this.radialCanvas ? { kind: 'block', id: this.radialCanvas } : { kind: 'free' }, { tool: t });
        else (sk.tool = t), (sk.sel = []);
      },
    });
    // (the style shown: what's selected has, else what new shapes get)
    const dash = sel.length ? sel.every((s) => s.dash) : sk.dash;
    const fill = sel.length ? sel.every((s) => isBox(s) && s.fill) : sk.fill;
    const TOOL_IDS: RingId[] = ['pen', 'marker', 'eraser', 'select', 'line', 'arrow', 'rect', 'ellipse', 'diamond', 'text', 'plot'];
    /** An item as set for the ring (see ring.ts), or null where it can't be used. */
    const make = (id: RingId): RadialItem | null => {
      const r = RING_ITEMS.find((x) => x.id === id)!;
      // (no tools on the note when it doesn't allow drawing on it; in a diagram they still are)
      if (TOOL_IDS.includes(id)) return !sk.active && !this.radialCanvas && !this.config.allow.drawing ? null : tool(id as Tool, r.label, r.icon);
      const it = (run: () => void, on?: boolean): RadialItem => ({ label: r.label, icon: r.icon, run, ...(on !== undefined ? { on } : {}) });
      switch (id) {
        case 'label':
          if (one && labelled(one)) return { ...it(() => sk.editLabel(one.id)), label: one.k === 'plot' ? 'edit graph' : one.k === 'text' ? 'edit text' : 'label' };
          // (on a graph, nothing selected: that graph, drawing on what it's in)
          return g && !sel.length
            ? { ...it(() => { if (JSON.stringify(sk.on) !== JSON.stringify(g.t)) sk.enter(g.t); sk.select([g.id]); sk.editLabel(g.id); }), label: 'edit graph' }
            : null;
        case 'duplicate': return sel.length ? it(() => void sk.key('C-d')) : null;
        case 'front': return sel.length ? it(() => sk.restack(1)) : null;
        case 'back': return sel.length ? it(() => sk.restack(-1)) : null;
        // (always at the bottom, out of the way of the rest, wherever it is in the order)
        case 'delete': return sel.length ? { ...it(() => sk.removeSelected()), bottom: true } : null;
        case 'zoom': return g ? it(() => (this.graphDial = { kind: 'zoom', x, y, t: g.t, id: g.id })) : null;
        case 'pan': return g ? it(() => (this.graphDial = { kind: 'pan', x, y, t: g.t, id: g.id })) : null;
        // (showing the colour now in use)
        case 'colour': return { label: r.label, icon: r.icon, color: sk.color ? `var(--ink-${sk.color})` : 'var(--fg)', sub: colours };
        case 'width': return { label: r.label, icon: r.icon, sub: () => WIDTHS.map((w) => ({ label: ['thin', 'normal', 'bold'][w - 1], icon: '', width: strokePx(w) * 1.6, on: sk.width === w, run: () => sk.restyle({ width: w }) })) };
        case 'dash': return it(() => sk.restyle({ dash: !dash }), dash);
        case 'fill': return it(() => sk.restyle({ fill: !fill }), fill);
        // (a pen or finger has no ctrl to hold: snapping to shapes is switched off here instead)
        case 'snap': return it(() => sk.toggleJoin(), sk.joining());
        case 'grid': return it(() => this.updateConfig({ sketch: { ...this.globalConfig.sketch, snap: !this.globalConfig.sketch.snap } }), this.config.sketch.snap);
        case 'undo': return it(() => this.undo());
        case 'redo': return it(() => this.redo());
        case 'done': return sk.active ? it(() => sk.exit()) : null;
      }
      return null;
    };
    const items = ringOf(this.config.sketch.ring, ctx).map(make).filter((x): x is RadialItem => !!x);
    // (what it is, in the middle: one shape's kind, or how many)
    const name = (s: Shape) =>
      s.k === 'ink' ? (s.hl ? 'highlight' : 'stroke') : s.k === 'line' ? (s.head === 'none' ? 'line' : 'arrow') : ({ rect: 'box', ellipse: 'ellipse', diamond: 'diamond', text: 'text', plot: 'graph' } as const)[s.k];
    const title = one ? name(one) : sel.length ? `${sel.length} selected` : g ? 'graph' : sk.active ? 'tools' : 'draw';
    this.radial = { x, y, title, items, ...(pointer !== undefined ? { pointer } : {}) };
  }

  closeRadial() {
    this.radial = null;
  }

  /** An item of the ring chosen: done (a ring of its own, for colours, opens where the pointer is, `at`). */
  pickRadial(it: RadialItem, at?: { x: number; y: number }) {
    const r = this.radial;
    if (it.sub && r) {
      this.radial = { ...r, ...(at ?? {}), title: it.label, items: it.sub(), pointer: undefined };
      return;
    }
    this.radial = null;
    it.run?.();
    this.touch();
  }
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
  constructor(
    readonly ws: Workspace,
    readonly paneId: string,
    opts: { restore?: 'pane' | 'old' } = {},
  ) {
    if (!opts.restore) {
      this.file = { path: null, name: 'untitled', ...(usesLibrary() ? { id: uid() } : {}) };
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
    if (this.edits !== this.touchedEdits) {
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
    if (this.b !== NOTE_B && this.doc.blocks[this.b]) this.sections.keepOutOfFolds(this.lastB);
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
    if (F.isDesktop()) void L.setMeta(this.backupKey, undefined).catch(() => {});
    try {
      localStorage.removeItem(`${this.backupKey}.doc`);
      localStorage.removeItem(`${this.backupKey}.file`);
    } catch {}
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
    const there = this.ws.paneWithNote(file, this);
    if (there) {
      this.ws.activate(there.id);
      return false;
    }
    // (a drawing's note still being typed: kept with the note being left, see NoteFiles.leave)
    if (this.noteEd.note) this.noteEd.commitNote();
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
    this.doc.blocks = s.doc.blocks.map((sb) => live.get(sb) ?? (structuredClone(sb) as Block));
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

  /** What a block's ink depends on: its size, its text, the fonts, and the pictures its text wraps round. */
  private inkSig(el: Element, box: DOMRect): string {
    const round = this.floats().filter((r) => r.y < box.bottom && r.y + r.h > box.top).map((r) => [r.x - box.left, r.y - box.top, r.w, r.h].map(Math.round).join());
    return `${Math.round(box.width)}x${Math.round(box.height)}|${this.fontEpoch}|${round.join()}|${el.textContent}`;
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
  private replaceSelection() {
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
    first.items.splice(r.s.o, Infinity, ...tail);
    if (r.e.b > r.s.b) this.spliceBlocks(r.s.b + 1, r.e.b - r.s.b);
    this.b = r.s.b;
    this.o = r.s.o;
    return true;
  }

  /**
   * Lines taken out and put in, as one change: `splice` on the note's own list tells everything
   * that reads it about each line after, one by one, which takes a while in a long note.
   */
  private spliceBlocks(at: number, gone: number, ...put: Block[]) {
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
    this.keys++;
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

  /**
   * Home / End: the start or end of the line the caret is on, as the paragraph wraps on the
   * page; pressed again there, the start or end of the whole paragraph.
   */
  private lineEdge(dir: 1 | -1): number {
    const items = this.blk.items, n = items.length, o = Math.min(this.o, n);
    const whole = dir === 1 ? n : 0;
    if (!n) return 0;
    // (the line: the character after the caret's, or at the paragraph's end the one before)
    const here = this.stopRect(this.b, o < n ? o : o - 1);
    if (!here) return whole;
    const mid = (r: DOMRect) => r.top + r.height / 2;
    // (one on the same line: either's middle within the other's height, so a tall formula counts;
    // a hidden one, as markdown's ** away from the caret, goes with the line it's in)
    const on = (k: number) => {
      const r = this.stopRect(this.b, k);
      return !r || (mid(r) > here.top && mid(r) < here.bottom) || (mid(here) > r.top && mid(here) < r.bottom);
    };
    let k = o;
    if (dir === -1) {
      while (k > 0 && on(k - 1)) k--;
    } else {
      while (k < n && on(k)) k++;
      // (wrapped after a space: the caret before it, as after it would be the next line's start)
      if (k < n && k > o && isSpace(items[k - 1])) k--;
    }
    return k === o ? whole : k;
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
      case 'Home': this.moveTo({ b: this.b, o: this.lineEdge(-1) }, shift); return true;
      case 'End': this.moveTo({ b: this.b, o: this.lineEdge(1) }, shift); return true;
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
        if (blk.kind === 'img') this.clipboard.setImageWidth(this.b, (blk.w ?? 400) * (k === 'A-Right' ? 1.1 : 1 / 1.1), true);
        return true;
      case 'C-a': this.selectAll(); return true;
      case 'C-z': this.undo(); return true;
      case 'C-y': case 'C-S-z': this.redo(); return true;
      case 'C-k': this.commands.openPalette('text'); return true;
      case 'C-m': this.replaceSelection(); this.insertMath(false); return true;
      case 'C-b': this.toggleStyle('b'); return true;
      case 'C-i': this.toggleStyle('i'); return true;
      case 'C-e': if (!this.noteEd.note) this.toggleStyle('c'); return true;
      case 'C-S-x': this.toggleStyle('s'); return true;
      case 'C-u': this.toggleStyle('u'); return true;
      case 'C-Enter': this.tickLines(); return true;
      case 'C-.': this.sections.toggleFold(); return true;
      case 'A-Enter': this.links.openAtCaret(); return true;
      case 'C-S-h': this.toggleStyle('h'); return true;
      case 'Enter': case 'S-Enter': {
        this.checkpoint();
        this.deleteSelection();
        const b = this.blk;
        if (b.kind === 'code' || b.kind === 'fence') return this.codeEnter(), true;
        if (this.tables.tableEnter() || this.tables.typedTable()) return true;
        const list = isListKind(b.kind);
        // Shift+Enter stays where it is: in a list, a line going on in the same item; in a box,
        // the next line, after an empty one too
        const stay = k === 'S-Enter';
        const head = this.doc.blocks[itemAt(this.doc.blocks, this.b)];
        // Enter on an empty line of an item: the next item
        if (list && !stay && head !== b && !b.items.length) {
          this.likeItem(b, head);
          return true;
        }
        // Enter on an empty item: out a level, then out of the list
        if (list && !stay && !b.items.length) {
          if (b.indent) this.nestItem(this.b, -1, false);
          else this.leaveList(this.b);
          return true;
        }
        // an empty line in a box: out of the box (what's after it in the box, a box of its own)
        if (b.box && !stay && !b.items.length) {
          delete b.box;
          this.splitBoxAfter(this.b);
          return true;
        }
        // at the end of a folded heading: it unfolds, the new line the first of its section
        if (b.fold && this.o === b.items.length) delete b.fold;
        const at = this.b + 1;
        const rest = b.items.splice(this.o);
        const nb = block(rest);
        if (list) this.likeItem(nb, head);
        if (list && stay) (nb.more = true), delete nb.check;
        // (a box to tick goes on, unticked; ticked, it goes with its text)
        else if (list && head === b && b.check !== undefined) {
          const moved = !b.items.length && rest.length > 0;
          nb.check = moved ? b.check : false;
          if (moved) b.check = false;
        }
        if (b.box) nb.box = { ...b.box };
        this.spliceBlocks(at, 0, nb);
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
        if (k === 'Backspace' && this.config.typing.takeBack && this.takeBackNow()) return true;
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
        } else if (itemAt(this.doc.blocks, this.b) !== this.b) {
          // a line going on in a list item: back onto the line above
          this.checkpoint();
          this.joinAbove();
        } else if (blk.kind === 'li' && blk.check !== undefined) {
          // at the start of an item with a box to tick: the box goes first
          this.checkpoint();
          delete blk.check;
        } else if (isListKind(blk.kind) && blk.indent) {
          // at the start of a nested item: out a level first
          this.checkpoint();
          this.nestItem(this.b, -1);
        } else if (isListKind(blk.kind)) {
          // (headings and code are their text: their line joins the one before, as any)
          this.checkpoint();
          this.leaveList(this.b);
        } else if (blk.box && this.boxStarts(this.b)) {
          // a box's first line: out of the box
          this.checkpoint();
          delete blk.box;
        } else if (this.b > 0) {
          this.checkpoint();
          this.joinAbove();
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
          blk.items.push(...this.doc.blocks[this.b + 1].items);
          this.spliceBlocks(this.b + 1, 1);
        }
        return true;
      // nest / un-nest a list item (anywhere in it); in code, indent
      case 'Tab': case 'S-Tab':
        if (this.tables.tableTab(k === 'Tab' ? 1 : -1)) return true;
        if (blk.kind === 'code') this.codeIndent(k === 'Tab' ? 1 : -1);
        // (a paragraph, or the paragraphs selected: indented as a whole)
        else if (blk.kind === 'p') this.formatting.indent(k === 'Tab' ? 1 : -1);
        else if (isListKind(blk.kind)) {
          const d = Math.max(0, Math.min(MAX_INDENT, (blk.indent ?? 0) + (k === 'Tab' ? 1 : -1)));
          if (d !== (blk.indent ?? 0)) {
            this.checkpoint();
            this.nestItem(itemAt(this.doc.blocks, this.b), k === 'Tab' ? 1 : -1);
          }
        }
        return true;
      // (in code, `$` and `\` are themselves)
      case '$':
        if (this.literal) break;
        this.replaceSelection();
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
    // [@: the sources to cite, listed (when there are any)
    if (k === '@' && this.charAt(this.o - 1) === '[' && !this.selection && !this.literal && this.config.suggestSources && this.b !== NOTE_B && this.cites.listed().length) {
      this.checkpoint('type');
      this.blk.items.splice(this.o, 0, ch(k));
      this.o++;
      this.commands.openPalette('cite');
      return true;
    }
    // [[: the notes to link to, listed
    if (k === '[' && this.charAt(this.o - 1) === '[' && !this.selection && !this.literal && this.config.suggestNotes && this.config.allow.links && this.b !== NOTE_B) {
      if (!this.pairKey(k)) {
        this.checkpoint('type');
        this.blk.items.splice(this.o, 0, ch(k));
        this.o++;
      }
      this.commands.openNotes(false);
      return true;
    }
    if (this.islandLeft && k.length === 1 && TEXT_OPS.test(k) && !this.selection && !this.literal && this.rejoinIsland(k)) return true;
    if (k.length === 1 && this.pairKey(k)) return true;
    if ((k === '^' || k === '_') && !this.selection && this.config.typing.autoMath && !this.literal && this.autoMath(k)) return true;
    if (k.length === 1) {
      const literal = this.literal;
      this.checkpoint('type');
      this.deleteSelection();
      // (typed on from coloured text: in its colour, as a word processor does)
      const c = ch(k), prev = this.blk.items[this.o - 1];
      if (prev?.t === 'c' && prev.k && !literal) c.k = prev.k;
      this.blk.items.splice(this.o, 0, c);
      this.o++;
      if (this.b !== NOTE_B) this.growAnchors(this.blk.items, this.o - 1);
      // a word typed is an undo step (not the whole run of typing since the last pause)
      if (k === ' ') this.lastKind = '';
      if (literal) return true; // code is typed as it is
      // (![caption](address) closed: an image)
      if (k === ')' && this.images.markdownAt(this.b, this.o)) return true;
      const back = this.lineNow();
      let made = k === ' ' && (this.markdownShortcut() || this.boxShortcut());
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
    if (steps && next === k) {
      this.moveTo({ b: this.b, o: this.o + 1 }, false);
      // (stepping over the ) that closes ![caption](address): an image)
      if (k === ')') this.images.markdownAt(this.b, this.o);
      return true;
    }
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
      if (!closed && this.config.typing.pairMarkdown) blocks.splice(at + 2, 0, block(chars('```')));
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
      if (ruleBlock(blk) || pageBreakBlock(blk) || contentsBlock(blk)) prefix = items.length;
    }
    const code = blk.kind === 'code' || blk.kind === 'fence';
    const flags = code ? null : parseInline(text).flags;
    for (let o = 0; o < items.length; o++) {
      const it = items[o];
      if (it.t !== 'c') continue;
      const f = !flags ? 0 : o < prefix || o >= suffix ? MARK : flags[o];
      const want = [!!(f & BOLD), !!(f & ITALIC), !!(f & CODE), !!(f & MARK), !!(f & STRIKE), !!(f & HIGHLIGHT), !!(f & LINK), !!(f & FOOT), !!(f & CITE), !!(f & UNDER), !!(f & SUP), !!(f & SUB)];
      const keys = ['b', 'i', 'c', 'm', 's', 'h', 'l', 'fn', 'cn', 'u', 'sup', 'sub'] as const;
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

  /** A formula made by auto-math: space (, ; :) at its end goes straight back to text. */
  island: Id | null = null;
  /** The formula auto-math made that a space just left, and at which key: an operator next goes back into it. */
  private islandLeft: { id: Id; key: number } | null = null;

  /** Leaving the auto-math formula by a space: an operator typed next carries it on (x^2 + 1). */
  leftIsland(id: Id) {
    this.islandLeft = { id, key: this.keys };
  }

  /**
   * Auto-math: `^` / `_` typed right after a word in text (`x^2`, `a_n`, having forgotten
   * the `$`) turns the word into a formula and carries on in it, with the math before it
   * (`f(x) = x^2`, not `f(x) = ` left in the text font); after a bracket, the bracket's
   * group (`(x+1)^2`). One undo step.
   */
  private autoMath(k: '^' | '_'): boolean {
    const items = this.blk.items;
    // (anything not a character, or not one UTF-16 unit, as a stand-in that's never math)
    const text = items.map((i) => (i.t === 'c' && i.ch.length === 1 ? i.ch : '￼')).join('');
    let s = this.o;
    while (s > 0 && /[A-Za-z0-9]/.test(text[s - 1])) s--;
    if (s === this.o) {
      if (text[s - 1] !== ')') return false;
      s = mathStart(text, s, M.isSubstitution, true);
      if (s === this.o) return false;
    } else {
      // a word of its own (not the tail of something like `e.g` or a URL)...
      const before = items[s - 1];
      if (before && !(before.t === 'c' && /[\s([{"'“‘]/.test(before.ch))) return false;
      // ...that looks like math: x, ab, 10, x1, pi, theta (not snake_case or a file_name)
      const w = text.slice(s, this.o);
      if (!(w.length <= 2 || /^\d+$/.test(w) || /^[A-Za-z]\d+$/.test(w) || /^[A-Za-z]+$/.test(w) && M.isSubstitution(w))) return false;
      s = mathStart(text, s, M.isSubstitution);
    }
    this.checkpoint();
    const back = this.lineNow(k);
    const m = math([], false);
    const cur: MCursor = { path: [], off: 0 };
    for (const c of text.slice(s, this.o)) this.typeAsMath(m.root, cur, c);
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

  /** A character of text typed into a formula: a space as one, → ≤ ≠ as their symbols. */
  private typeAsMath(root: MRow, cur: MCursor, c: string) {
    if (c === ' ') M.space(root, cur);
    else if (MATH_OF[c]) M.insertNode(root, cur, sym(MATH_OF[c]));
    else M.typeChar(root, cur, c);
  }

  /**
   * An operator typed after the formula auto-math made and the space that left it: back into
   * the formula, so `x^2 + 1` is all math. Backspace right after leaves it in the text.
   */
  private rejoinIsland(k: string): boolean {
    const left = this.islandLeft;
    this.islandLeft = null;
    const items = this.blk.items, f = items[this.o - 2], sp = items[this.o - 1];
    if (!left || this.keys - left.key > 1 || f?.t !== 'm' || f.id !== left.id || sp?.t !== 'c' || sp.ch !== ' ') return false;
    this.checkpoint();
    const back = this.lineNow(k);
    // (a copy carries on, the same formula to what's drawn on it: Backspace puts back the one before)
    const g = structuredClone($state.snapshot(f)) as MathItem;
    const cur: MCursor = { path: [], off: g.root.length };
    this.typeAsMath(g.root, cur, k);
    items.splice(this.o - 2, 2, g);
    this.o -= 2;
    this.anchor = null;
    this.mc = cur;
    this.setMode('math');
    this.island = g.id;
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
      if (ruleBlock(blk) || pageBreakBlock(blk) || contentsBlock(blk)) for (let k = 0; k < blk.items.length; k++) shown.add(k);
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
    // a list item moves with the lines going on in it
    const itemRun = (b: number) => {
      let a = b, z = b;
      while (itemAt(blocks, a) !== a) a--;
      while (itemAt(blocks, z + 1) !== z + 1) z++;
      return [a, z] as const;
    };
    first = Math.min(first, itemRun(first)[0]);
    last = Math.max(last, itemRun(last)[1]);
    if (d < 0 ? first === 0 : last === blocks.length - 1) return;
    // past the next line (a list item: all its lines), or past a whole table
    const [from, to] = itemRun(d < 0 ? first - 1 : last + 1);
    let span = to - from + 1;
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
  substituted(put: () => void) {
    this.takeBack = { put, at: this.caretKey(), edits: this.edits, key: this.keys };
  }
  /**
   * The substitution just made, taken back; false if there is none. (Backspace makes it an
   * undo step, so Ctrl+Z brings the substitution back; Ctrl+Z itself is that step.)
   */
  takeBackNow(step = true): boolean {
    const t = this.takeBack;
    this.takeBack = null;
    if (!t || t.edits !== this.edits || this.keys - t.key > 1 || t.at !== this.caretKey()) return false;
    if (step) this.checkpoint();
    else this.changed(), this.markDirty();
    t.put();
    this.touch();
    return true;
  }
  /** What puts the caret's line back as it is now, the caret in it as text, `typed` typed at the caret. */
  lineNow(typed = ''): () => void {
    const blk = this.blk, b = this.b, o = this.o;
    const was = { items: blk.items.slice(), kind: blk.kind, check: blk.check, box: blk.box, indent: blk.indent, marker: blk.marker, more: blk.more };
    return () => {
      blk.items.splice(0, blk.items.length, ...was.items);
      blk.kind = was.kind;
      for (const k of ['check', 'box', 'indent', 'marker', 'more'] as const) {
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
  takeListStyle(b: number) {
    const blk = this.doc.blocks[b], d = blk.indent ?? 0;
    if (blk.kind !== 'ol') return;
    for (let k = b - 1; k >= 0; k--) {
      const prev = this.doc.blocks[k], pd = prev.indent ?? 0;
      if (!isListKind(prev.kind) || pd < d) return;
      if (pd > d || prev.more) continue;
      if (prev.kind === 'ol' && prev.marker) blk.marker = prev.marker;
      else delete blk.marker;
      return;
    }
  }

  /** Line `blk` made an item like `item`: its kind, depth and style, and a box to tick (unticked) if it has one. */
  private likeItem(blk: Block, item: Block) {
    blk.kind = item.kind;
    delete blk.more;
    if (item.indent) blk.indent = item.indent;
    if (item.marker) blk.marker = item.marker;
    else delete blk.marker;
    if (item.kind === 'li' && item.check !== undefined) blk.check = false;
  }

  /** The list item at `b` nested a level more or less, with the lines going on in it. */
  private nestItem(b: number, d: 1 | -1, style = true) {
    for (const l of itemLines(this.doc.blocks, b)) {
      const blk = this.doc.blocks[l], n = (blk.indent ?? 0) + d;
      if (n) blk.indent = n;
      else delete blk.indent;
      if (style) this.takeListStyle(l);
      this.forgetBlock(blk);
    }
  }

  /** The list item at `b` a paragraph, and each line going on in it one too. */
  private leaveList(b: number) {
    for (const l of itemLines(this.doc.blocks, b)) {
      const blk = this.doc.blocks[l];
      blk.kind = 'p';
      delete blk.check;
      delete blk.more;
      this.forgetBlock(blk);
    }
  }

  /** The caret's line joined onto the end of the one above. */
  private joinAbove() {
    this.sections.unfoldTo(this.b - 1);
    const prev = this.doc.blocks[this.b - 1];
    this.o = prev.items.length;
    prev.items.push(...this.blk.items);
    this.spliceBlocks(this.b, 1);
    this.b--;
  }

  /** `- `, `1. `, `[ ] `, `> ` at a line's start: a list item, a box to tick, a quote; true if one was made. */
  private markdownShortcut(): boolean {
    if (this.noteEd.note || !this.config.typing.listShortcuts) return false; // (a note is no heading or list)
    const blk = this.blk;
    const typed = blk.items.slice(0, this.o).map((i) => (i.t === 'c' ? i.ch : '\0')).join('');
    const listable = blk.kind === 'p' || isListKind(blk.kind);
    // spaces before a list's marker nest the item, as in markdown: a level for every two, as
    // deep as one under the item above at most
    const lead = /^ */.exec(typed)![0].length, text = typed.slice(lead);
    const above = this.doc.blocks[this.b - 1];
    const depth = lead ? Math.min(MAX_INDENT, Math.floor(lead / 2), above && isListKind(above.kind) ? (above.indent ?? 0) + 1 : 0) : (blk.indent ?? 0);
    const nest = () => {
      if (!lead) return;
      if (depth) blk.indent = depth;
      else delete blk.indent;
    };
    // (in a list item, `- ` / `1. ` switch its kind instead of being typed)
    if ((text === '- ' || text === '* ') && listable) {
      blk.items.splice(0, this.o);
      blk.kind = 'li';
      delete blk.more;
      delete blk.check;
      delete blk.marker;
      nest();
      this.o = 0;
      return true;
    }
    // `1. `, `a) `, `(i) `…: a numbered item in that style, the first of a list (1, a, i) or the
    // next after an item numbered so just above (`b) ` under `a)`); the number itself is counted
    const item = this.doc.blocks[itemAt(this.doc.blocks, this.b - 1)];
    const prev = item?.kind === 'ol' && (item.indent ?? 0) === depth ? (item.marker ?? '1.') : undefined;
    const mk = listable && /^\S{2,5} $/.test(text) ? parseMarker(text.trim(), prev) : null;
    if (mk && (mk.n === 1 || (prev && (mk.marker ?? '1.') === prev))) {
      blk.items.splice(0, this.o);
      blk.kind = 'ol';
      delete blk.more;
      delete blk.check;
      if (mk.marker) blk.marker = mk.marker;
      else delete blk.marker;
      nest();
      this.o = 0;
      return true;
    }
    // `[ ] ` / `[x] ` (after `- `, or on a line of its own): a box to tick
    // (not with checklists off in this note: typed as it is)
    const task = /^(?:[-*] )?\[( |x|X)?\] $/.exec(text);
    if (task && this.config.allow.checklists && (blk.kind === 'p' || blk.kind === 'li')) {
      blk.items.splice(0, this.o);
      blk.kind = 'li';
      delete blk.more;
      blk.check = !!task[1]?.trim();
      nest();
      this.o = 0;
      return true;
    }
    // `> `: a quote (joining one just above)
    if (typed === '> ' && (blk.kind === 'p' || isListKind(blk.kind)) && !blk.box) {
      blk.items.splice(0, this.o);
      blk.box = above?.box?.k === 'quote' ? { ...above.box } : { k: 'quote', id: uid() };
      this.o = 0;
      return true;
    }
    return false;
  }

  /**
   * `Theorem. `, `Proof. `, `Def: `… at a line's start: the line goes in that box, as `\theorem`
   * puts it there (config typing.boxShortcuts). Only on a line of text not in a box already.
   */
  private boxShortcut(): boolean {
    if (this.noteEd.note || !this.config.typing.boxShortcuts) return false;
    const blk = this.blk;
    if (blk.kind !== 'p' || blk.box || blk.indent) return false;
    const typed = blk.items.slice(0, this.o).map((i) => (i.t === 'c' ? i.ch : '\0')).join('');
    const k = BOX_WORDS[/^([A-Za-z]+)[.:] $/.exec(typed)?.[1].toLowerCase() ?? ''];
    if (!k) return false;
    blk.items.splice(0, this.o);
    this.o = 0;
    // (a box of its own, even under another of its kind: Theorem. on the next line is the next theorem)
    blk.box = { k, id: uid() };
    this.learned('boxes');
    return true;
  }

  // ── boxes to tick ──

  /** Tick or untick a list item's box; on any other line, make it an item with a box to tick. */
  toggleCheck(b = this.b) {
    const blk = this.doc.blocks[itemAt(this.doc.blocks, b)];
    if (!blk || isFigure(blk.kind) || blk.kind === 'tr' || blk.kind === 'code' || blk.kind === 'fence') return;
    this.checkpoint();
    if (blk.kind === 'li' && blk.check !== undefined) blk.check = !blk.check;
    else if (blk.kind === 'p' || isListKind(blk.kind)) (blk.kind = 'li'), (blk.check = false);
    this.forgetBlock(blk);
  }

  /** The paragraphs and list items lines `a`..`z` are in (a line going on in an item: that item). */
  private tickable(a: number, z: number): Block[] {
    const at = new Set<number>();
    for (let b = a; b <= z; b++) at.add(itemAt(this.doc.blocks, b));
    return [...at].map((b) => this.doc.blocks[b]).filter((x) => x.kind === 'p' || isListKind(x.kind));
  }

  /** Lines `a`..`z` (or the caret's): each a list item with a box to tick, or not any more. */
  toggleTasks() {
    if (!this.allowed('checklists')) return;
    const sel = this.selection;
    const [a, z] = sel ? [sel.s.b, sel.e.b] : [this.b, this.b];
    const blocks = this.tickable(a, z);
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
    if (!this.allowed('checklists')) return;
    const sel = this.selection;
    const [a, z] = sel ? [sel.s.b, sel.e.b] : [this.b, this.b];
    const blocks = this.tickable(a, z);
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
    if (this.mode !== 'text' || this.literal) return;
    this.checkpoint();
    this.deleteSelection();
    this.blk.items.splice(this.o, 0, ...chars(s));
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
        const rest = blk.items.splice(this.o);
        const made = [block([m]), ...(rest.length ? [block(rest)] : [])];
        // (in a box, still in it)
        if (blk.box) for (const x of made) x.box = { ...blk.box };
        this.doc.blocks.splice(this.b + 1, 0, ...made);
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
    this.load(welcomeDoc(), { path: null, name: 'welcome', ...(usesLibrary() ? { id: uid() } : {}) });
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

  /** Focus mode on or off (see focus). */
  toggleFocus() {
    this.focus = !this.focus;
    this.flash(this.focus ? 'focus mode: ctrl+shift+f or \\focus to leave it' : 'focus mode off');
  }

  /** Screen reader support on or off (see ScreenReader). */
  toggleScreenReader() {
    const on = !this.globalConfig.ui.screenReader;
    this.updateConfig({ ui: { ...this.globalConfig.ui, screenReader: on } });
    this.flash(on ? 'screen reader support on: the caret’s line, word or letter is read as you move' : 'screen reader support off');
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
        // (a brace beside lines: at the brace, not where other drawings on them start)
        const g = sideBrace(m.kind) && this.markGeos[m.id]?.bounds;
        if (g) return [at({ x: g.x + g.w / 2, y: g.y + g.h / 2 }, m.id)];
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
    this.drawings.followLines();
    // (a brace beside lines that are all blank now has nothing to be beside)
    const blank = new Set(this.doc.blocks.filter((b) => !lineIds(b).length).map((b) => b.id));
    const marks = this.doc.marks.filter((m) => m.at.some((i) => ids.has(i) && !(sideBrace(m.kind) && blank.has(i))));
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

/** The characters of some items, with anything else as a NUL. */
export const plainText = (items: Item[]) => items.map((i) => (i.t === 'c' ? i.ch : '\0')).join('');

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

// (a key as the help shows it, `S-F10` → `shift+F10`: see keymap.ts)
export { keyLabel } from './keymap';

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

/** Browser keys (devtools, reload) the app lets through. */
const KEEP_BROWSER = /^(C-S-i|F12|C-S-r)$/;

/** The app's keys that work in the notes explorer too, the keys staying there or leaving it (see fromExplorer). */
const EXPLORER_STAYS = new Set(['C-S-o', 'C-S-f', 'A-S-z', 'C-=', 'C-+', 'C-S-+', 'C--', 'C-0']);
const EXPLORER_LEAVES = new Set(['C-o', 'C-p', 'C-,', 'F1', 'C-/', 'C-S-d', 'C-f', 'C-h', 'F3', 'S-F3', 'C-\\', 'C-S-\\', 'C-S-|', 'C-A-Left', 'C-A-Right']);

export function keyName(e: KeyboardEvent): string | null {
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

/** What a math command inserts, as LaTeX to typeset: its empty boxes drawn as boxes. */
export function inserterTex(name: string): string {
  const ins = MATH_PALETTE[name];
  // (plain boxes: not the editor's, coloured as the slot to type in)
  return toLatex('node' in ins ? [ins.node()] : ins.nodes()).replaceAll('{}', '{\\square}');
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
  ...['leftbrace', 'rightbrace'].map((n) => [n, 'side sidebrace lines']),
  ...['bold', 'italic', 'textunderline', 'superscript', 'subscript', 'inlinecode', 'strikethrough', 'texthighlight'].map((n) => [n, 'style format text']),
  ...['h1', 'h2', 'h3', 'p', 'li', 'ol', 'code', 'todo'].map((n) => [n, 'kind block line format']),
  ...['fold', 'foldall', 'unfoldall', 'outline'].map((n) => [n, 'fold section outline']),
  ...['save', 'saveas', 'open', 'new', 'markdown', 'copymarkdown', 'copylatex', 'latex', 'savepdf'].map((n) => [n, 'file export']),
  ...['number', 'ref', 'math', 'display'].map((n) => [n, 'math equation formula']),
  ...['diagram', 'graph', 'sketch', 'image', 'table'].map((n) => [n, 'insert']),
]);

export const BOX_DESC: Record<BoxKind, string> = {
  theorem: 'numbered theorem box (run it again to remove the box)',
  lemma: 'numbered lemma box',
  proposition: 'numbered proposition box',
  corollary: 'numbered corollary box',
  definition: 'numbered definition box',
  example: 'numbered example box',
  problem: 'problem box, numbered separately (start it with (4.12) to set the number)',
  exercise: 'exercise box, numbered separately (start it with (4.12) to set the number)',
  remark: 'remark box',
  proof: 'proof box, ending with ∎',
  quote: 'quote (or > at the start of a line)',
  abstract: 'abstract: a paper’s summary, at its top',
};

/** The boxes' short names, as amsthm environments are often called (\thm finds theorem, not theme). */
export const BOX_SHORT: Partial<Record<BoxKind, string[]>> = {
  theorem: ['thm'], lemma: ['lem'], proposition: ['prop'], corollary: ['cor'], definition: ['defn', 'def', 'dfn'],
  example: ['ex', 'eg'], exercise: ['exer'], remark: ['rem', 'rmk'], proof: ['pf'], abstract: ['summary'],
};

export const MARK_DESC: Record<MarkKind, string> = {
  box: 'draw a box around something',
  circle: 'circle something',
  underline: 'underline something, drawn on top',
  highlight: 'highlight something, drawn on top',
  brace: 'brace under something',
  leftbrace: 'brace on the left of something, or of several lines',
  rightbrace: 'brace on the right of something, or of several lines',
  strike: 'strike something out',
};
/** A shape's name as it's read (its command's name is one word). */
export const MARK_NAME: Record<MarkKind, string> = {
  box: 'box', circle: 'circle', underline: 'underline', highlight: 'highlight', brace: 'brace', leftbrace: 'left brace', rightbrace: 'right brace', strike: 'strike',
};
export const MARK_VERB: Record<MarkKind, string> = {
  box: 'box', circle: 'circle', underline: 'underline', highlight: 'highlight', brace: 'put a brace under', leftbrace: 'put a brace on the left of', rightbrace: 'put a brace on the right of', strike: 'strike out',
};

export const nextInk = (c: string | undefined) => INKS[(INKS.indexOf((c ?? '') as (typeof INKS)[number]) + 1) % INKS.length] || undefined;

/** Order-independent key for a set of anchor ids. */
export const idKey = (ids: Id[]) => [...ids].sort().join(' ');

/** Reading order of two locations (block, then first offset). */
export function cmpLoc(a: Loc, b: Loc): number {
  const off = (l: Loc) => (l.k === 'word' ? l.s : l.k === 'item' || l.k === 'node' ? l.o : 0);
  return a.b - b.b || off(a) - off(b);
}
