// Screen reader support (a setting, alt+shift+z): what a key did, said aloud. The note is drawn
// letter by letter, not a text field a screen reader can read, so after each key this says
// what the caret passed or landed on, as a screen reader would in a text field: the character
// or word moved over, the line moved to (a heading, a list item, a formula in words), what a
// backspace took away, what's selected, the command picked in the palette. Part of the Editor
// (see editor.svelte.ts); App.svelte puts `said` in a live region.

import type { Editor } from '../editor.svelte';
import { BOX_NAME, type Block, type Item, type MNode, type MRow } from '../model';
import { isWall } from '../tables';
import * as M from '../math/edit';
import { toLatex } from '../math/latex';
import { speak } from '../math/speech';

/** What's said for a character on its own (the rest are said as they are). */
const CHAR_NAMES: Record<string, string> = { ' ': 'space', '\t': 'tab', '.': 'dot', ',': 'comma', '|': 'bar', '-': 'dash', '#': 'hash', '*': 'star', '_': 'underscore', '$': 'dollar' };
const KIND_NAMES: Partial<Record<Block['kind'], string>> = { h1: 'heading 1', h2: 'heading 2', h3: 'heading 3', code: 'code', fence: 'code', img: 'image', diagram: 'diagram' };
const MODE_NAMES: Record<string, string> = { sketch: 'drawing', style: 'drawing selected', pick: 'choose where the arrow goes' };

/** What the editor was like before a key, to tell what it changed. */
type Before = { b: number; o: number; mode: string; blk: Block; items: Item[]; path: string; off: number; row: MNode[]; sel: string; palette: string };

export class ScreenReader {
  constructor(private ed: Editor) {}

  /** What was said last, in two live regions taken in turn (the same words twice are still said). */
  said = $state<[string, string]>(['', '']);
  private turn = 0;
  private was: Before | null = null;

  get on(): boolean {
    return this.ed.config.ui.screenReader;
  }

  say(text: string) {
    if (!text) return;
    this.turn ^= 1;
    this.said = this.turn ? ['', text] : [text, ''];
  }

  /** Before a key: the caret, the line and the formula as they are. */
  before() {
    if (!this.on) return;
    const ed = this.ed, m = this.mathRow();
    this.was = {
      b: ed.b, o: ed.o, mode: ed.mode, blk: ed.blk, items: ed.blk.items.slice(),
      path: JSON.stringify(ed.mc.path), off: ed.mc.off, row: m ? m.slice() : [],
      sel: this.selectionText(), palette: this.paletteText(),
    };
  }

  /** After a key (`k` as keyName has it): what it did, said. */
  after(k: string | null) {
    const was = this.was;
    this.was = null;
    if (!this.on || !was || !k) return;
    const ed = this.ed;
    // the palette: the command picked
    if (ed.palette) {
      const p = this.paletteText();
      if (p !== was.palette || was.mode !== 'palette') this.say(p || 'no commands match');
      return;
    }
    if (ed.mode !== was.mode) {
      if (ed.mode === 'math') return this.say(`formula, ${this.formulaWords()}`);
      if (was.mode === 'math' && ed.mode === 'text') return this.say(`out of formula, ${this.itemWords(ed.blk.items[ed.o])}`);
      if (MODE_NAMES[ed.mode]) return this.say(MODE_NAMES[ed.mode]);
      if (ed.mode === 'text') return this.say(this.lineWords(ed.blk, ed.b));
      return;
    }
    if (ed.mode === 'math') return this.afterMath(k, was);
    if (ed.mode !== 'text') return;
    const sel = this.selectionText();
    if (sel && sel !== was.sel) return this.say(`${sel}, selected`);
    if (!sel && was.sel && !/Backspace|Delete/.test(k)) this.say('unselected');
    const items = ed.blk.items;
    // a character or more taken away on the line
    if (/Backspace|Delete/.test(k) && ed.blk === was.blk && items.length < was.items.length) {
      const from = Math.min(ed.o, was.o);
      return this.say(`${this.itemsWords(was.items.slice(from, from + was.items.length - items.length), true)}, deleted`);
    }
    if (ed.b !== was.b || /^(S-)?(Up|Down|PageUp|PageDown)$|^C-(S-)?(Home|End)$|^C-(z|y|S-z)$/.test(k)) return this.say(this.lineWords(ed.blk, ed.b));
    if (sel) return;
    if (/^(S-)?Home$/.test(k)) return this.say('start of line');
    if (/^(S-)?End$/.test(k)) return this.say('end of line');
    // moved along the line: what was passed (a word with ctrl), or what's after the caret
    if (ed.o !== was.o && /Left|Right/.test(k)) {
      const [a, z] = [Math.min(ed.o, was.o), Math.max(ed.o, was.o)];
      const passed = this.itemsWords(items.slice(a, z), z - a === 1);
      return this.say(/^C-/.test(k) ? passed : this.itemsWords(items.slice(ed.o, ed.o + 1), true) || 'end of line');
    }
  }

  private afterMath(k: string, was: Before) {
    const ed = this.ed, row = this.mathRow();
    if (!row) return;
    if (/Backspace|Delete/.test(k) && row.length < was.row.length && JSON.stringify(ed.mc.path) === was.path) {
      const from = Math.min(ed.mc.off, was.off);
      return this.say(`${this.nodesWords(was.row.slice(from, from + was.row.length - row.length))}, deleted`);
    }
    if (!/Left|Right|Up|Down|Home|End|Tab/.test(k)) return;
    const path = JSON.stringify(ed.mc.path);
    if (path !== was.path) {
      // into a box or out of one: where the caret is now
      const deeper = ed.mc.path.length > JSON.parse(was.path).length;
      const here = this.nodesWords(row);
      return this.say(deeper ? `in ${here || 'empty box'}` : `out, ${this.nodesWords(row.slice(ed.mc.off, ed.mc.off + 1)) || 'end of formula'}`);
    }
    if (ed.mc.off === was.off) return;
    const [a, z] = [Math.min(ed.mc.off, was.off), Math.max(ed.mc.off, was.off)];
    this.say(this.nodesWords(row.slice(a, z)) || 'space');
  }

  /** The row the formula's caret is in (null: not in a formula). */
  private mathRow(): MRow | null {
    const item = this.ed.mathItem;
    if (this.ed.mode !== 'math' || !item) return null;
    try {
      return M.rowAt(item.root, this.ed.mc.path);
    } catch {
      return null;
    }
  }

  private formulaWords(): string {
    const item = this.ed.mathItem;
    return item && item.root.length ? speak(toLatex(item.root)) : 'empty';
  }

  private nodesWords(nodes: MNode[]): string {
    return nodes.length ? speak(toLatex(nodes as MRow)).trim() : '';
  }

  /** An item said: a character by name if it's on its own, a formula in words. */
  private itemWords(it: Item | undefined): string {
    if (!it) return '';
    if (it.t === 'm') return `formula ${it.root.length ? speak(toLatex(it.root)) : 'empty'}`;
    if (it.cell) return 'next cell';
    return CHAR_NAMES[it.ch] ?? it.ch;
  }

  /** Items said in a row: one alone by name, several as text, formulas in words. */
  private itemsWords(items: Item[], one = false): string {
    if (one && items.length === 1) return this.itemWords(items[0]);
    let out = '';
    for (const it of items) out += it.t === 'c' && !it.cell ? it.ch : ` ${this.itemWords(it)}, `;
    return out.replace(/\s+/g, ' ').trim();
  }

  /** A line said whole: what kind it is (a heading, a ticked item, a theorem's first line), then its text. */
  lineWords(blk: Block, b: number): string {
    const parts: string[] = [];
    const prev = this.ed.doc.blocks[b - 1];
    if (blk.box && prev?.box?.id !== blk.box.id) parts.push(BOX_NAME[blk.box.k] || 'quote');
    if (blk.kind === 'li') parts.push(blk.check === undefined ? 'bullet' : blk.check ? 'ticked' : 'not ticked');
    else if (blk.kind === 'ol') parts.push('item');
    else if (blk.kind === 'tr') parts.push(blk.head ? 'table header' : 'table row');
    else if (KIND_NAMES[blk.kind]) parts.push(KIND_NAMES[blk.kind]!);
    if (blk.fold) parts.push('folded');
    const text = blk.kind === 'tr' ? this.cellsWords(blk.items) : this.itemsWords(blk.items);
    parts.push(text || 'blank');
    return parts.join(', ');
  }

  private cellsWords(items: Item[]): string {
    const cells: Item[][] = [[]];
    for (const it of items) if (isWall(it)) cells.push([]); else cells.at(-1)!.push(it);
    return cells.map((c) => this.itemsWords(c) || 'empty').join(', ');
  }

  private selectionText(): string {
    const ed = this.ed, sel = ed.selection;
    if (!sel) return '';
    const blocks = ed.doc.blocks, out: string[] = [];
    for (let b = sel.s.b; b <= sel.e.b; b++) {
      const items = blocks[b].items;
      out.push(this.itemsWords(items.slice(b === sel.s.b ? sel.s.o : 0, b === sel.e.b ? sel.e.o : items.length), true));
    }
    const text = out.join(', ');
    return text.length > 300 ? `${sel.e.b - sel.s.b + 1} lines` : text;
  }

  private paletteText(): string {
    const p = this.ed.palette;
    if (!p) return '';
    const item = this.ed.commands.paletteItems[p.sel];
    return item ? `${item.name}, ${item.desc}` : '';
  }
}
