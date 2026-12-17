// The right-click menu: a drawing's, a table's, a formula's or the page's, and the keys that go
// through it; and the toolbar's files menu, which works the same way. Part of the Editor (see
// editor.svelte.ts).

import { MARK_KINDS } from '../marks';
import * as C from '../config';
import * as M from '../math/edit';
import type { CdEdit } from '../math/cd';
import { block, cmd, math, type Id } from '../model';
import * as F from '../files';
import { keepsNotes, oneNote, usesLibrary, vault } from '../vault.svelte';
import type { Editor } from '../editor.svelte';
import { type DrawingAction, TABLE_ACTIONS, TABLE_MENU, gridActions, cmpPos, round, MARK_VERB } from './shared';

/** Where the desktop app is downloaded (the web version is a preview of it). */
export const DESKTOP_URL = 'https://github.com/cat-ione/notex/releases/tag/release';

export class Menus {
  constructor(private ed: Editor) {}

  // ── right-click menu ──

  /** The open right-click menu, at a window position: a drawing's (`id`), or the page's. */
  menu = $state<{ id: Id | null; x: number; y: number; sel: number; table?: true; sketch?: true; files?: true; format?: true; image?: true; pin?: true } | null>(null);

  get menuItems(): DrawingAction[] {
    if (!this.menu) return [];
    if (this.menu.pin) return this.pinActions();
    if (this.menu.table) return this.tableActions();
    if (this.menu.files) return this.fileActions();
    if (this.menu.format) return this.ed.formatting.actions();
    if (this.menu.image) return this.imageActions();
    if (this.menu.sketch) return this.ed.sketch.actions();
    return this.menu.id ? this.ed.drawings.drawingActions(this.menu.id).filter((a) => a.menu !== false && !a.keyOnly) : this.pageActions();
  }

  /** What the page's menu offers: the clipboard, drawing on the selection, undo. */
  pageActions(): DrawingAction[] {
    const sel = !!this.ed.selection || !!this.ed.mathSelRange;
    const what = sel ? 'the selection' : 'something';
    const clip = (cmd: 'copy' | 'cut') => () => document.execCommand(cmd);
    // (on a word spelled wrong: its suggestions first)
    const spelling = this.ed.mode === 'text' ? this.ed.spell.menuActions() : [];
    return [
      ...spelling.map((a): DrawingAction => ({ ...a, keys: [''] })),
      { name: 'cut', desc: 'cut', keys: ['C-x'], run: clip('cut'), off: !sel, sep: spelling.length ? true : undefined },
      { name: 'copy', desc: 'copy', keys: ['C-c'], run: clip('copy'), off: !sel },
      { name: 'paste', desc: 'paste', keys: ['C-v'], run: () => void this.pasteFromClipboard() },
      { name: 'all', desc: this.ed.mode === 'math' ? 'select the formula' : 'select everything', keys: ['C-a'], run: () => this.runKey('C-a') },
      // what fits where the caret is: in math, math; in a table, its rows, columns and alignment; on selected text, styles
      ...(this.ed.mode === 'math' ? this.mathActions() : []),
      ...(this.ed.mode === 'text' && this.ed.tables.tableRow() ? this.tableActions() : []),
      // (the text's styles and the paragraph's alignment: the format menu, opened here)
      ...(this.ed.mode === 'text' ? [{ name: 'format', desc: 'format', keys: [''], more: 'styles, alignment', run: () => this.openFormatMenu(this.menuAt), sep: true } as DrawingAction] : []),
      ...(this.ed.mode === 'text' ? [{ name: 'formula', desc: 'insert math', keys: ['$'], run: () => this.runKey('$'), more: '$$ for display math', sep: true } as DrawingAction] : []),
      // (in a box: kept at the top of the screen, or not any more)
      ...(this.ed.mode === 'text' && this.ed.blk.box ? [{ name: 'pin', desc: this.ed.blk.box.pin ? 'unpin the box' : 'pin the box to the top', keys: ['A-p'], run: () => this.ed.lists.togglePin() } as DrawingAction] : []),
      // (annotations, unless the note turns them off)
      ...(!this.ed.config.allow.annotations
        ? []
        : [
            { name: 'arrow', desc: sel ? 'arrow from the selection' : 'draw an arrow', keys: ['\\arrow'], run: () => this.ed.drawings.startArrow(), more: 'or alt+drag', sep: true } as DrawingAction,
            ...MARK_KINDS.map((k): DrawingAction => ({ name: k, desc: `${MARK_VERB[k]} ${what}`, keys: [`\\${k}`], run: () => this.ed.drawings.startMark(k), more: k === this.ed.lastMarkKind ? 'or alt+shift+drag' : undefined })),
          ]),
      { name: 'undo', desc: 'undo', keys: ['C-z'], run: () => this.runKey('C-z'), sep: true },
      { name: 'redo', desc: 'redo', keys: ['C-y'], run: () => this.runKey('C-y') },
    ];
  }

  /** The pinned box's menu (a right-click on it, see PinnedBox.svelte). */
  openPinMenu(x: number, y: number) {
    this.menu = { id: null, x, y, sel: 0, pin: true };
  }

  /** What the pinned box's menu offers: back to the box, or unpinned from where you are. */
  pinActions(): DrawingAction[] {
    const p = this.ed.lists.pinned;
    if (!p) return [];
    return [
      { name: 'gotopin', desc: 'go to the box', keys: [''], run: () => this.ed.lists.goToPinned(), more: 'or click it', inPlace: true },
      { name: 'unpin', desc: 'unpin the box', keys: ['A-p'], run: () => this.ed.lists.togglePin(p[0]), inPlace: true },
    ];
  }

  // ── the files menu (the toolbar's top left) ──

  /** The files menu, under the toolbar's button. */
  openFilesMenu(under: DOMRect) {
    this.menu = { id: null, x: under.left, y: under.bottom + 2, sel: 0, files: true };
  }

  /** Where the menu last opened, for one opened from it in its place (the format menu). */
  menuAt = { x: 0, y: 0 };
  /**
   * A line asked for in a small field (see AskField.svelte), where it opens: an image's address,
   * a formula's tag. `done` gets what's typed when enter is pressed; esc or a click elsewhere closes it.
   */
  ask = $state<{ x: number; y: number; label: string; placeholder: string; hint: string; value?: string; url?: boolean; width?: number; done: (v: string) => void } | null>(null);

  /**
   * Where a field asked for from the palette opens: where the palette was, just under the caret
   * (in the page's window coordinates), or near the top of the page without one.
   */
  askPlace(): { x: number; y: number } {
    const c = this.ed.caret?.r, page = this.ed.page?.getBoundingClientRect();
    if (c && page) return { x: page.left + c.x, y: page.top + c.y + c.h + 6 };
    return page ? { x: page.left + 40, y: page.top + 80 } : { x: 120, y: 120 };
  }

  /** The format menu: under the toolbar's button, or where the right-click menu was. */
  openFormatMenu(at: { x: number; y: number } | DOMRect) {
    const x = 'left' in at ? at.left : at.x, y = 'bottom' in at ? at.bottom + 2 : at.y;
    this.menuAt = { x, y };
    this.menu = { id: null, x, y, sel: 0, format: true };
    this.menu.sel = Math.max(0, this.menuItems.findIndex((a) => !a.off));
  }

  /** The toolbar's image menu, under its button. */
  openImageMenu(under: DOMRect) {
    this.menu = { id: null, x: under.left, y: under.bottom + 2, sel: 0, image: true };
    this.menuAt = { x: under.left, y: under.bottom + 2 };
  }

  /** Where an image can come from: a file, a link, or a file into the line of text. */
  imageActions(): DrawingAction[] {
    const im = this.ed.images;
    return [
      { name: 'image', desc: 'image from a file…', keys: ['\\image'], run: () => void this.ed.clipboard.chooseImages(), more: 'or paste or drop one' },
      { name: 'imagelink', desc: 'image from a link…', keys: ['\\imagelink'], run: () => im.askLink(this.menuAt), more: 'or type ![caption](address)' },
      { name: 'inlineimage', desc: 'image in the line…', keys: ['\\inlineimage'], run: () => void im.chooseInline(), more: 'the height of the text' },
    ];
  }

  /** What the files menu offers: new, open, save, and the rest a note's file can do (no notes: they're in ctrl+o and the explorer). */
  fileActions(): DrawingAction[] {
    const desk = !keepsNotes(), web = !F.isDesktop(), f = this.ed.files, ws = this.ed.ws;
    const browser = (...as: DrawingAction[]) => (desk ? [] : as);
    return [
      { name: 'new', desc: 'new note…', keys: F.newNoteKeys(), run: () => void f.newNote() },
      ...browser({ name: 'newfolder', desc: 'new folder', keys: [''], run: () => ws.newFolder() }),
      { name: 'open', desc: desk ? 'open…' : 'recent notes…', keys: ['C-o'], run: () => void f.openNote() },
      ...browser({ name: 'openfile', desc: 'open a file…', keys: [''], run: () => void f.openFromDisk() }),
      { name: 'save', desc: web ? 'download' : desk ? 'save' : 'save to a file', keys: ['C-s'], run: () => void f.saveNote(), sep: true },
      ...(web ? [] : [{ name: 'saveas', desc: 'save as…', keys: ['C-S-s'], run: () => void f.saveNoteAs() }]),
      { name: 'copyas', desc: 'copy as…', keys: ['\\copyas'], run: () => (this.ed.setup = { mode: 'copy' }) },
      { name: 'markdown', desc: 'save as markdown…', keys: ['\\markdown'], run: () => void f.saveMarkdownCopy() },
      { name: 'latex', desc: 'save as LaTeX…', keys: ['\\latex'], run: () => void f.saveLatexCopy() },
      { name: 'pdf', desc: 'save as a PDF…', keys: ['C-p'], run: () => this.ed.paper.askPdf() },
      { name: 'pagesetup', desc: 'page setup…', keys: ['\\pagesetup'], run: () => (this.ed.setup = { mode: 'edit' }) },
      ...(vault.canPick() ? [{ name: 'notesfolder', desc: vault.on ? `notes folder: ${vault.name}…` : 'notes folder…', keys: ['\\notesfolder'], run: () => void f.chooseFolder(), sep: true as const }] : []),
      ...browser({ name: 'import', desc: 'import notes…', keys: ['\\importnotes'], run: () => void f.importNotes() }),
      ...(vault.canPick() ? [{ name: 'obsidian', desc: 'import an Obsidian vault…', keys: ['\\importobsidian'], run: () => void f.importObsidian() }] : []),
      ...browser({ name: 'export', desc: 'export all notes…', keys: ['\\exportnotes'], run: () => void f.exportNotes(), ...(vault.canPick() ? {} : { sep: true as const }) }),
      { name: 'history', desc: 'note history…', keys: ['\\history'], run: () => void this.ed.history.show(), ...(desk ? { sep: true as const } : {}) },
      // (the web version too: the notes it replaced)
      ...(usesLibrary() ? [{ name: 'deleted', desc: 'recently deleted…', keys: [''], run: () => ws.showDeleted(), ...(oneNote() ? { more: 'notes you replaced, kept for a while' } : {}) }] : []),
      { name: 'welcome', desc: 'the welcome note', keys: [''], run: () => void this.ed.openWelcome() },
      ...(web ? [{ name: 'desktop', desc: 'get the desktop app…', keys: [''], run: () => void F.openUrl(DESKTOP_URL), more: 'the web version is a preview: one note at a time, kept in this browser', sep: true as const }] : []),
    ];
  }

  /** A table's rows, columns and alignment, as menu entries. */
  tableActions(): DrawingAction[] {
    return TABLE_ACTIONS.filter(([, name]) => TABLE_MENU.has(name)).map(([what, name, desc], i): DrawingAction => ({ name, desc, keys: [`\\${name}`], run: () => this.ed.tables.tableCommand(what), ...(i === 0 || what === 'merge' || what === 'table-' ? { sep: true as const } : {}) }));
  }

  /** In a formula: the commonest structures (wrapping the selection, if any), and the rest of math's commands. */
  /** A row or column of the matrix the caret is in, added or taken away. */
  matrixCommand(what: M.GridEdit | `cd:${string}`) {
    // (a commutative diagram's arrow or loop)
    if (what.startsWith('cd:')) return void this.ed.mathEd.cdEdit(what.slice(3) as CdEdit);
    const item = this.ed.mathItem;
    if (!item || !M.gridAt(item.root, this.ed.mc)) return this.ed.flash('not in a matrix');
    this.ed.checkpoint();
    this.ed.msel = null;
    if (!M.gridEdit(item.root, this.ed.mc, what as M.GridEdit)) this.ed.flash(what === 'row-' ? 'a matrix needs at least one row' : 'a matrix needs at least one column');
  }

  private mathActions(): DrawingAction[] {
    const put = (name: string) => () => {
      this.ed.commands.openPalette('math');
      Object.assign(this.ed.palette!, { query: name, at: name.length });
      this.ed.commands.acceptPalette(undefined);
    };
    const acts: [string, string][] = this.ed.mathSelRange
      ? [['frac', 'a fraction over it'], ['sqrt', 'a square root of it'], ['hat', 'a hat on it'], ['bar', 'a bar over it'], ['boxed', 'a box round it']]
      : [['frac', 'fraction'], ['sqrt', 'square root'], ['sum', 'sum'], ['int', 'integral'], ['pmatrix', 'matrix']];
    const grid = this.ed.mathItem && M.gridAt(this.ed.mathItem.root, this.ed.mc)
      // (its brackets changed from the palette: the menu stays short)
      ? gridActions(M.gridAt(this.ed.mathItem!.root, this.ed.mc)!.node.name).filter(([what]) => !what.startsWith('kind:')).map(([what, name, desc], i): DrawingAction => ({ name, desc, keys: [`\\${name}`], run: () => this.matrixCommand(what), ...(i === 0 ? { sep: true as const } : {}) }))
      : [];
    // (in a blank, or beside one: it made longer or shorter)
    const blank = this.ed.mathItem && M.blankAt(this.ed.mathItem.root, this.ed.mc)
      ? [
          { name: 'longer', desc: 'a longer blank', keys: ['A-Right'], run: () => void this.runKey('A-Right'), sep: true as const },
          { name: 'shorter', desc: 'a shorter blank', keys: ['A-Left'], run: () => void this.runKey('A-Left') },
        ]
      : [];
    return [
      ...grid,
      ...blank,
      ...acts.map(([name, desc], i): DrawingAction => ({ name, desc, keys: [`\\${name}`], run: put(name), ...(i === 0 ? { sep: true as const } : {}) })),
      { name: 'mathcommands', desc: 'every math command', keys: ['\\'], run: () => this.ed.commands.openPalette('math') },
    ];
  }

  /** In a table, the toolbar's table button: the table's menu, under it. */
  openTableMenu(under: DOMRect): boolean {
    if (!this.inTable) return false;
    this.menu = { id: null, x: under.left, y: under.bottom + 2, sel: 0, table: true };
    return true;
  }

  /** Whether the caret is in a table's cell (as text, not in a formula). */
  get inTable(): boolean {
    return this.ed.mode === 'text' && !!this.ed.tables.tableRow();
  }

  /**
   * Right-click on the page: its menu. Outside the selection the caret moves to the click
   * first (inside it, the selection stays, for the menu to act on).
   */
  openPageMenu(e: MouseEvent) {
    e.preventDefault();
    // (the pen's side button selects: not a right-click)
    if (this.ed.sketch.barrelClick()) return;
    // a finger or pen held down (a long press is a right-click to the browser): the ring there
    const type = (e as PointerEvent).pointerType ?? '';
    if (type === 'touch' || type === 'pen' || (this.ed.pointer !== 'mouse' && !e.button && !type)) {
      this.ed.sketch.cancelGesture();
      // (the press still down: sliding it to an item and lifting chooses)
      const id = (e as PointerEvent).pointerId;
      this.ed.ring.open(e.clientX, e.clientY, typeof id === 'number' && id >= 0 ? id : undefined);
      this.ed.touch();
      return;
    }
    // drawing, or on a diagram: what can be done to the shape there (or what can be drawn)
    const svg = (e.target as Element | null)?.closest?.('svg.canvas');
    const canvas = svg ? ((svg.closest('[data-diagram]') as HTMLElement | null)?.dataset.diagram ?? null) : null;
    if (this.ed.mode === 'sketch' || canvas) {
      this.ed.withFrame(() => {
        if (canvas && !this.ed.sketch.isOn(canvas)) this.ed.sketch.enter({ kind: 'block', id: canvas }, { tool: 'select' });
        this.ed.sketch.pickAt(e);
        this.menu = { id: null, x: e.clientX, y: e.clientY, sel: 0, sketch: true };
        this.ed.touch();
      });
      return;
    }
    this.ed.withFrame(() => {
      if (this.ed.noteEd.note) this.ed.noteEd.commitNote();
      if (this.ed.mode === 'style' || this.ed.mode === 'pick' || this.ed.mode === 'hint') this.ed.drawings.endDrawing();
      if (this.ed.mode === 'palette') this.ed.commands.closePalette();
      const h = this.ed.mouse.hitTest(e.clientX, e.clientY);
      if (h && !h.math) h.pos = this.ed.tables.snapClick(h.pos, e.clientX, e.clientY);
      const s = this.ed.selection;
      const inSel = !!s && !!h && !h.math && cmpPos(h.pos, s.s) >= 0 && cmpPos(h.pos, s.e) <= 0;
      const inFormula = !!h?.math && this.ed.mode === 'math' && h.pos.b === this.ed.b && h.pos.o === this.ed.o && !!this.ed.mathSelRange;
      if (h && !h.math) this.ed.spell.menuAt(h.pos.b, h.pos.o);
      else this.ed.spell.word = null;
      if (h && !inSel && !inFormula) {
        this.ed.anchor = null;
        this.ed.msel = null;
        this.ed.b = h.pos.b;
        this.ed.o = h.pos.o;
        if (h.math) (this.ed.mc = this.ed.mouse.mathPos(h.math)), this.ed.setMode('math');
        else this.ed.setMode('text');
      }
      this.menuAt = { x: e.clientX, y: e.clientY };
      this.menu = { id: null, x: e.clientX, y: e.clientY, sel: Math.max(0, this.pageActions().findIndex((a) => !a.off)) };
      this.ed.touch();
    });
  }

  /** The page's menu under word `w` of block `b`, spelled wrong (F7 goes to it). */
  openSpellMenu(b: number, w: { s: number; e: number }) {
    const items = this.ed.doc.blocks[b]?.items;
    const r = items && this.ed.rectOfIds(items.slice(w.s, w.e).map((i) => i.id));
    if (!r) return;
    this.ed.spell.menuAt(b, w.s);
    this.menuAt = { x: r.x, y: r.y + r.h + 2 };
    this.menu = { id: null, x: r.x, y: r.y + r.h + 2, sel: 0 };
  }

  /** Paste from the clipboard (from the menu: there's no paste event to read it from). */
  private async pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      this.ed.withFrame(() => { this.ed.clipboard.pasteText(text); this.ed.touch(); });
    } catch {
      this.ed.flash("can't read the clipboard, use ctrl+v");
    }
  }

  /** Run a key as if it had been pressed (in the current mode). */
  runKey(k: string): boolean {
    if (this.ed.noteEd.note && (this.ed.mode === 'text' || this.ed.mode === 'math')) return this.ed.noteEd.noteKey(k);
    switch (this.ed.mode) {
      case 'text': return this.ed.typing.textKey(k);
      case 'math': return this.ed.mathEd.mathKey(k);
      case 'pick': return this.ed.drawings.pickKey(k);
      case 'style': return this.ed.drawings.styleKey(k);
      case 'hint': return this.ed.drawings.hintKey(k);
      case 'palette': return this.ed.commands.paletteKey(k);
      case 'sketch': return this.ed.sketch.key(k);
    }
  }

  /** Select a drawing and open its menu at (x, y), or under the drawing (from the keyboard). */
  openDrawingMenu(id: Id, x?: number, y?: number) {
    this.ed.withFrame(() => {
      if (this.ed.styling !== id || this.ed.mode !== 'style') this.ed.drawings.selectDrawing(id);
      if (x === undefined || y === undefined) {
        const r = this.ed.drawings.drawingRect(id), o = this.ed.page?.getBoundingClientRect();
        if (!r || !o) return;
        x = o.left + r.x;
        y = o.top + r.y + r.h + 4;
      }
      this.menu = { id, x, y, sel: 0 };
      this.ed.touch();
    });
  }

  closeMenu() {
    this.menu = null;
  }

  /** Run a menu entry (it closes first: the action may open something else). */
  runMenu(i: number) {
    const a = this.menuItems[i];
    if (a?.off) return;
    this.menu = null;
    this.ed.withFrame(() => {
      if (a?.inPlace) return this.ed.pageLayout.inPlace(() => a.run());
      a?.run();
      this.ed.touch();
    });
  }

  menuKey(k: string): boolean {
    const mn = this.menu!;
    const items = this.menuItems;
    switch (k) {
      case 'Escape': this.menu = null; return true;
      // (past entries that can't be used now)
      case 'Down': case 'j': case 'Tab': case 'C-n': mn.sel = this.menuStep(mn.sel, 1); return true;
      case 'Up': case 'k': case 'S-Tab': case 'C-p': mn.sel = this.menuStep(mn.sel, -1); return true;
      case 'Home': mn.sel = this.menuStep(-1, 1); return true;
      case 'End': mn.sel = this.menuStep(items.length, -1); return true;
      case 'Enter': case ' ': this.runMenu(mn.sel); return true;
    }
    // an entry's own key runs it straight away (any other key closes the menu and does its thing)
    const i = items.findIndex((a) => a.keys.includes(k));
    if (i >= 0) this.runMenu(i);
    else {
      this.menu = null;
      return this.runKey(k);
    }
    return true;
  }

  private menuStep(from: number, d: 1 | -1): number {
    const items = this.menuItems, n = items.length;
    for (let k = 1; k <= n; k++) {
      const i = (((from + d * k) % n) + n) % n;
      if (!items[i].off) return i;
    }
    return Math.max(0, from);
  }
}
