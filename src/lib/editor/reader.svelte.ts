// Screen reader support (a setting, alt+shift+z): what a key did, said aloud. The note is drawn
// letter by letter, not a text field a screen reader can read, so after each key this says
// what the caret passed or landed on, as a screen reader would in a text field: the character
// or word moved over, the line moved to (a heading, a list item, a formula in words), what a
// backspace took away, what's selected, the command picked in the palette. Part of the Editor
// (see editor.svelte.ts); App.svelte puts `said` in a live region.

import type { Editor } from '../editor.svelte';
import { type Mark, BOX_NAME, itemAt, type Block, type Id, type Item, type MNode, type MRow } from '../model';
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
    if (itemAt(this.ed.doc.blocks, b) !== b) parts.push('same item');
    else if (blk.kind === 'li') parts.push(blk.check === undefined ? 'bullet' : blk.check ? 'ticked' : 'not ticked');
    else if (blk.kind === 'ol') parts.push('item');
    else if (blk.kind === 'tr') parts.push(blk.head ? 'table header' : 'table row');
    else if (KIND_NAMES[blk.kind]) parts.push(KIND_NAMES[blk.kind]!);
    if (blk.fold) parts.push('folded');
    const text = blk.kind === 'diagram' ? diagramWords(blk).replace(/^diagram,? ?/, '') : blk.kind === 'tr' ? this.cellsWords(blk.items) : this.itemsWords(blk.items);
    parts.push(text || 'blank');
    const drawn = this.drawingsWords(blk);
    return parts.join(', ') + (drawn ? `. ${drawn}` : '');
  }

  /** The marks and arrows on a line, said: "boxed: x squared, note: key step", "arrow from a to b". */
  private drawingsWords(blk: Block): string {
    const doc = this.ed.doc, ids = new Set<Id>();
    const walk = (row: MRow) => row.forEach((n) => (ids.add(n.id), n.k === 'cmd' && n.slots.forEach(walk)));
    for (const it of blk.items) (ids.add(it.id), it.t === 'm' && walk(it.root));
    const here = doc.blocks.indexOf(blk), lines = new Map(doc.marks.map((m) => [m.id, this.ed.drawings.bracedLines(m)]));
    const marks = doc.marks.filter((m) => {
      const ls = lines.get(m.id);
      return ls ? ls[0] <= here && here <= ls[1] : m.at.some((x) => ids.has(x));
    });
    const arrows = doc.arrows.filter((a) => a.from.some((x) => ids.has(x)) || a.to.some((x) => ids.has(x)));
    if (!marks.length && !arrows.length) return '';
    const MARKED: Record<string, string> = { box: 'boxed', circle: 'circled', underline: 'underlined', highlight: 'highlighted', brace: 'braced', leftbrace: 'braced on the left', rightbrace: 'braced on the right', strike: 'struck out' };
    const note = (label: string) => (label.trim() ? `, note: ${label.trim()}` : '');
    // (a brace beside several lines: which of them this is, not all they say)
    const said = (m: Mark) => {
      const ls = lines.get(m.id), n = ls ? ls[1] - ls[0] + 1 : 1;
      return n > 1 ? `line ${here - ls![0] + 1} of ${n} ${MARKED[m.kind]}` : `${MARKED[m.kind] ?? m.kind}: ${this.idsWords(ls ? this.ed.drawings.targetFor('box', m.at) : m.at)}`;
    };
    return [
      ...marks.map((m) => `${said(m)}${note(m.label)}`),
      ...arrows.map((a) => `arrow from ${this.idsWords(a.from)} to ${this.idsWords(a.to)}${note(a.label)}`),
    ].join('. ');
  }

  /** What some ids are, said: the characters, the formulas or the parts of formulas they name. */
  private idsWords(want: Id[]): string {
    const set = new Set(want), found: string[] = [];
    const walk = (row: MRow) => {
      for (const n of row) {
        if (set.has(n.id)) found.push(speak(toLatex([n])).trim());
        else if (n.k === 'cmd') n.slots.forEach(walk);
      }
    };
    let text = '';
    for (const blk of this.ed.doc.blocks)
      for (const it of blk.items) {
        if (set.has(it.id)) text += it.t === 'c' ? it.ch : ` ${this.itemWords(it)} `;
        else if (it.t === 'm') walk(it.root);
      }
    return [text.replace(/\s+/g, ' ').trim(), ...found].filter(Boolean).join(' ') || 'something';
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

/** A diagram said: its kind and the words on its shapes (for its picture's label too). */
export function diagramWords(blk: Block): string {
  if (blk.src) return 'slide';
  const words = (blk.shapes ?? []).flatMap((sh) => ('label' in sh && sh.label?.trim() ? [sh.label.trim()] : []));
  return words.length ? `diagram, ${words.join(', ')}` : 'diagram';
}
