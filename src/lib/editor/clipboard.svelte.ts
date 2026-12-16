// The clipboard, and what's brought in from outside: copy, cut and paste (formulas as LaTeX,
// table cells as a markdown table, our own copies back as they were), files dropped on the
// page, and images. Part of the Editor (see editor.svelte.ts).

import * as F from '../files';
import { usesLibrary } from '../vault.svelte';
import { pickImageFiles } from '../images';
import * as M from '../math/edit';
import { toLatex } from '../math/latex';
import { parseLatex } from '../math/parse';
import { block, chars, isFigure, isListKind, itemAt, noteId, uid, type Block, type Doc, type Item, spliceItems, appendItems } from '../model';
import { likeLine, linesFor, standsAlone, takeLines, type Clip } from '../clip';
import { InkList } from '../sketch/shapes';
import { parsePaste, type PastedBlock } from '../paste';
import { blocksHtml, itemsHtml, mathML, type HtmlLine } from '../copyhtml';
import { cellRegion, cellSpans, rowMarkdown, separatorLine, tsvTable } from '../tables';
import type { Editor } from '../editor.svelte';
import { NOTE_B } from './shared';

/** The last copy made in this window, in any pane, so pasting it keeps what its text can't say. */
let clip: Clip | null = null;

export class Clipboard {
  constructor(private ed: Editor) {}

  /** Handle a DOM copy/cut event. */
  copy(e: ClipboardEvent, cut: boolean) {
    if (this.ed.mode === 'sketch') {
      if (this.ed.sketch.editing) return;
      this.ed.sketch.copy(e, cut);
      return this.ed.touch();
    }
    // (what's selected in the palette's query)
    if (this.ed.mode === 'palette') {
      const text = this.ed.commands.queryCopy(cut);
      if (text) e.clipboardData?.setData('text/plain', text);
      return void e.preventDefault();
    }
    const range = this.ed.mathSelRange;
    if (this.ed.mode === 'math' && range) {
      // Part of a formula: copy it as LaTeX, which pastes back as structure.
      const root = this.ed.mathItem!.root;
      const nodes = M.rowAt(root, range.path).slice(range.s, range.e);
      e.clipboardData?.setData('text/plain', `$${toLatex(nodes)}$`);
      if (this.ed.config.copyEquations) e.clipboardData?.setData('text/html', mathML(nodes));
      e.preventDefault();
      if (cut) {
        this.ed.checkpoint();
        M.takeRange(root, this.ed.mc, range.s, range.e);
        this.ed.msel = null;
      }
      this.ed.touch();
      return;
    }
    if (this.ed.mode !== 'text' || !this.ed.selection) return;
    const blocks = this.ed.selectedItems();
    const r = this.ed.selection;
    const cs = this.ed.tables.cellSelection;
    const cellText = (items: Item[]) => itemsToText(items).replace(/\|/g, '\\|');
    let text: string;
    if (cs) {
      // cells: a markdown table of them
      const lines: string[] = [];
      for (let b = cs.rows[0]; b <= cs.rows[1]; b++) {
        const items = this.ed.doc.blocks[b].items;
        const cells = cellSpans(items).slice(cs.cols[0], cs.cols[1] + 1);
        lines.push(`| ${cells.map(([s, e]) => cellText(items.slice(s, e))).join(' | ')} |`);
        if (b === cs.rows[0]) lines.push(separatorLine((this.ed.doc.blocks[cs.table].aligns ?? []).slice(cs.cols[0], cs.cols[1] + 1), cells.length));
      }
      text = lines.join('\n');
    } else {
      // whole rows among other lines: their markdown (a header with its separator line)
      text = blocks
        .map((items, i) => {
          const blk = this.ed.doc.blocks[r.s.b + i];
          if (blk?.kind !== 'tr' || r.s.b === r.e.b) return itemsToText(items);
          const line = rowMarkdown(blk.items, itemsToText);
          return blk.head ? `${line}\n${separatorLine(blk.aligns ?? [], cellSpans(blk.items).length)}` : line;
        })
        .join('\n');
    }
    e.clipboardData?.setData('text/plain', text);
    // (for Word, OneNote, an email: formatted, formulas as equations; part of a line, as it is in the line)
    if (this.ed.config.copyEquations) {
      const lines = blocks.map((items, i): HtmlLine => {
        const b = r.s.b + i, blk = this.ed.doc.blocks[b];
        if (!blk) return { kind: 'p', items };
        if (blk.kind !== 'tr') return { kind: blk.kind, items, more: itemAt(this.ed.doc.blocks, b) !== b, indent: blk.indent, check: blk.check, src: blk.src, ...(this.ed.formatting.dirOf(b) === 'rtl' ? { rtl: true } : {}) };
        const [from, to] = cs ? [cs.cols[0], cs.cols[1] + 1] : [0, undefined];
        // (cells from the middle of a table: lined up as its columns are)
        const top = cs && !i ? this.ed.doc.blocks[cs.table] : blk;
        // (each cell's merge, within the rows copied, and its shading; a place a merge from a
        // row not copied takes in: a cell of its own)
        const t = this.ed.tables.grid(b), row = (p: number, or: number) => (t?.g.rows.includes(p) ? t.g.rows.indexOf(p) : or);
        const first = t ? row(r.s.b, 0) : 0, last = t ? row(r.e.b, t.g.rows.length - 1) : 0;
        const looks = cellSpans(blk.items).map((_, c) => {
          const o = t?.g.owner[t.i]?.[c];
          if (!t || !o || o[0] < first) return { span: 1, down: 1, covered: false };
          const m = cellRegion(t.g, t.i, c);
          return { span: m.c1 - m.c0 + 1, down: Math.min(m.i1, last) - m.i0 + 1, covered: o[0] !== t.i || o[1] !== c, bg: blk.cells?.[c]?.bg };
        });
        return { kind: 'tr', items, head: blk.head, aligns: top.aligns?.slice(from, to), looks: looks.slice(from, to), cells: cellSpans(blk.items).slice(from, to).map(([s, e]) => blk.items.slice(s, e)) };
      });
      e.clipboardData?.setData('text/html', lines.length === 1 && !cs ? itemsHtml(lines[0].items) : blocksHtml(lines));
    }
    e.preventDefault();
    cut &&= this.ed.allowed('typing');
    // (cells paste back from their markdown, and a note on a drawing is only text)
    const doc = r.s.b === NOTE_B ? { blocks: [block(blocks[0])], arrows: [], marks: [] } : this.ed.doc;
    clip = cs ? null : takeLines(doc, r.s.b === NOTE_B ? { s: { b: 0, o: 0 }, e: { b: 0, o: blocks[0].length } } : r, text, cut);
    if (cut) {
      this.ed.checkpoint();
      this.ed.deleteSelection();
      // (a figure cut with the lines after it: its line is left, a plain one)
      const left = this.ed.blk;
      if (clip?.whole && isFigure(clip.lines[0].kind) && left.id === clip.lines[0].id) likeLine(left, block());
    }
    this.ed.touch();
  }

  /** Handle a DOM paste event. */
  paste(e: ClipboardEvent) {
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (this.ed.mode === 'sketch' && this.ed.sketch.editing) return;
    e.preventDefault();
    if (this.ed.mode === 'sketch') return void (this.ed.sketch.paste(text), this.ed.touch());
    // (into the palette's query, on one line)
    if (this.ed.mode === 'palette') return void this.ed.commands.queryType(text.replace(/\s*\r?\n\s*/g, ' ').trim());
    if (!this.ed.noteEd.note && !this.ed.allowed('typing')) return;
    // an image (a screenshot, one copied from a page): as an image
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (files.length && !this.ed.noteEd.note && this.ed.mode !== 'math') return void this.insertImages(files);
    this.pasteText(text);
  }

  // ── files dropped on the page, and images ──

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
    // a .bib file: its sources, to cite
    const bibs = all.filter((f) => /\.(bib|bibtex)$/i.test(f.name));
    if (bibs.length) {
      e.preventDefault();
      void this.ed.cites.importBib(bibs);
      return;
    }
    // a PDF: its pages in a pane beside the note
    const pdf = all.find((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
    if (pdf) {
      e.preventDefault();
      void this.ed.ws.openPdfFile(pdf);
      return;
    }
    const files = all.filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    this.ed.withFrame(() => {
      if (this.ed.noteEd.note) this.ed.noteEd.commitNote();
      if (this.ed.mode !== 'text') this.ed.setMode('text');
      const h = this.ed.mouse.hitTest(e.clientX, e.clientY);
      if (h) (this.ed.b = h.pos.b), (this.ed.o = h.pos.o), (this.ed.anchor = null);
    });
    void this.insertImages(files);
  }

  /** A note, markdown or LaTeX file dropped on the page: opened as a note (kept in the browser, or unsaved on the desktop). */
  private async openDropped(f: File) {
    let doc: Doc;
    try {
      doc = await F.readDoc(f.name, await F.textOf(f));
    } catch (e) {
      return this.ed.flash(`couldn't open ${f.name}: ${e}`);
    }
    if (!(await this.ed.files.okToReplace())) return;
    this.ed.load(doc, { path: null, name: F.baseName(f.name), ...(usesLibrary() ? { id: noteId() } : {}) });
    if (usesLibrary()) await this.ed.files.keepInBrowser();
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
    await this.ed.images.insert(files);
  }

  /** Width of an image block, by hand (the mouse on its corner, or Alt+← →). */
  setImageWidth(b: number, w: number, step = false) {
    const blk = this.ed.doc.blocks[b];
    if (blk?.kind !== 'img') return;
    // (its width at no zoom: the page's too)
    const max = (this.ed.page?.clientWidth ?? 2000) / this.ed.zoom;
    this.ed.withFrame(() => {
      if (step) this.ed.checkpoint('style');
      else this.ed.changed();
      blk.w = Math.round(Math.max(40, Math.min(max, w)));
      this.ed.touch();
    });
  }

  /** Start resizing an image by hand: the caret goes to it (one undo step for the drag). */
  beginImageResize(b: number) {
    this.ed.withFrame(() => {
      if (this.ed.noteEd.note) this.ed.noteEd.commitNote();
      this.ed.setMode('text');
      this.ed.b = b;
      this.ed.o = this.ed.doc.blocks[b].items.length;
      this.ed.anchor = null;
      this.ed.checkpoint();
      this.ed.touch();
    });
  }

  /** Paste text at the caret (into the formula or note being edited, if any). */
  pasteText(text: string) {
    // a note is one line
    if (this.ed.noteEd.note) text = text.replace(/\s*\r?\n\s*/g, ' ');
    if (this.ed.mode === 'math') {
      this.ed.checkpoint();
      const range = this.ed.mathSelRange;
      if (range) M.takeRange(this.ed.mathItem!.root, this.ed.mc, range.s, range.e);
      this.ed.msel = null;
      M.insertParsed(this.ed.mathItem!.root, this.ed.mc, parseLatex(text));
      this.ed.touch();
      return;
    }
    if (this.ed.mode !== 'text') return;
    this.ed.checkpoint();
    this.ed.deleteSelection();
    // (cells copied from a spreadsheet: a table)
    const sheet = this.ed.blk.kind !== 'code' && !(clip && clip.text === text) ? tsvTable(text) : null;
    if (sheet) text = sheet;
    if (this.ed.tables.tableRow()) return this.ed.tables.pasteInTable(text);
    // our own copy comes back as it was; anything else is read for its math and markdown
    if (clip && clip.text === text && this.ed.blk.kind !== 'code') return this.pasteLines(clip);
    if (this.ed.blk.kind === 'p' && this.ed.b !== NOTE_B && this.ed.tables.pasteTable(text)) return;
    const blocks: PastedBlock[] =
      this.ed.blk.kind === 'code'
        ? text.replace(/\r\n?/g, '\n').replace(/\t/g, '  ').split('\n').map((l) => ({ kind: 'p', items: chars(l) }))
        : parsePaste(text);
    const blk = this.ed.blk;
    // (in a list item, plain lines pasted go on in it: display formulas, paragraphs)
    if (this.ed.b !== NOTE_B) inItem(blk, blocks);
    // pasted onto an empty line: it takes the first pasted line's kind (a heading, a list item)
    if (!blk.items.length && blocks.length > 1 && this.ed.b !== NOTE_B) {
      blk.kind = blocks[0].kind;
      delete blk.more;
      if (blocks[0].more) blk.more = true;
      if (blocks[0].indent) blk.indent = blocks[0].indent;
      if (blocks[0].marker) blk.marker = blocks[0].marker;
      if (blocks[0].start !== undefined) blk.start = blocks[0].start;
    }
    const tail = spliceItems(blk, this.ed.o, Infinity);
    appendItems(blk, blocks[0].items);
    if (blocks.length === 1) {
      this.ed.o += blocks[0].items.length;
      appendItems(blk, tail);
    } else {
      const rest = blocks.slice(1).map((p) => Object.assign(block(p.items, p.kind), p.indent ? { indent: p.indent } : {}, p.marker ? { marker: p.marker } : {}, p.start !== undefined ? { start: p.start } : {}, p.more ? { more: true as const } : {}));
      const last = rest[rest.length - 1];
      this.ed.o = last.items.length;
      appendItems(last, tail);
      this.ed.doc.blocks.splice(this.ed.b + 1, 0, ...rest);
      // (the caret ends up in the last line pasted, away from this one)
      this.ed.forgetBlock(blk);
      this.ed.b += rest.length;
    }
    this.ed.derive(this.ed.b - blocks.length, this.ed.b + 1);
    // (![caption](address) pasted: an image)
    if (text.includes('![')) this.ed.images.markdownIn(this.ed.b - blocks.length + 1, this.ed.b);
    this.ed.touch();
  }

  /** Lines copied in notex put in at the caret, as they were (see clip.ts). */
  private pasteLines(from: Clip) {
    const ed = this.ed, doc = ed.doc, blk = ed.blk, at = ed.b;
    // the line a cut left behind has the id of the first line cut: that goes with the line
    const old = from.lines[0].id, left = from.cut && from.whole && blk.id !== old ? doc.blocks.find((b) => b.id === old && !b.items.length) : undefined;
    const empty = !blk.items.length && !standsAlone(blk) && at !== NOTE_B;
    if (left && empty) {
      left.id = uid();
      ed.forgetBlock(left);
      const cut = new Set(from.ink.map(([id]) => id));
      if (doc.ink?.some((s) => s.at === old)) doc.ink = InkList.keep(doc.ink.map((s) => (s.at === old && !cut.has(s.id) ? { ...s, at: left.id } : s)));
    }
    const got = linesFor(doc, from);
    // (in a list item, plain lines pasted go on in it, as from elsewhere)
    if (at !== NOTE_B) inItem(blk, got.lines);
    const [first, ...rest] = got.lines;
    // whole lines put in at a line's start: before it, which stays as it is
    const before = from.whole && !ed.o && at !== NOTE_B && !standsAlone(blk) && !rest.at(-1)!.items.length && !standsAlone(rest.at(-1)!);
    const tail = before ? [] : spliceItems(blk, ed.o, Infinity);
    if (before) {
      rest.pop();
      rest.unshift(first);
    } else if (from.whole && empty) {
      const was = blk.id, box = blk.box;
      likeLine(blk, first);
      if (box) blk.box = box;
      // (nothing is drawn on this line: it can be the one that was cut, for what points at it)
      if (first.id === old && !doc.ink?.some((s) => s.at === was)) blk.id = old;
      appendItems(blk, first.items);
    } else if (from.whole && standsAlone(first)) rest.unshift(first);
    else appendItems(blk, first.items);
    // (lines pasted in a box are in it)
    if (blk.box) for (const b of rest) if (b.kind !== 'tr') b.box = { ...blk.box };
    const last = before ? blk : (rest.at(-1) ?? blk);
    if (!before) ed.o = last.items.length;
    if (tail.length && rest.length && standsAlone(last)) rest.push(block(tail));
    else appendItems(last, tail);
    if (before) {
      doc.blocks.splice(at, 0, ...rest);
      ed.b = at + rest.length;
    } else if (rest.length) {
      doc.blocks.splice(at + 1, 0, ...rest);
      ed.forgetBlock(blk);
      ed.b = at + 1 + rest.indexOf(last);
    }
    doc.arrows.push(...got.arrows);
    doc.marks.push(...got.marks);
    // what was drawn on lines that were cut goes back on them
    const pins = new Map(got.ink);
    if (pins.size && doc.ink) doc.ink = InkList.keep(doc.ink.map((s) => (pins.has(s.id) ? { ...s, at: pins.get(s.id)! } : s)));
    if (at !== NOTE_B) ed.derive(at - 1, at + rest.length + 1);
    ed.touch();
  }
}

/**
 * Lines pasted into a list item: the plain ones at their start (up to a heading, a fence, a list
 * or anything else of its own) made lines of that item, so the item isn't turned into a
 * paragraph and what's pasted stays in the list. The first is the item's own line (where the
 * caret is), the rest go on in it. Changed in place.
 */
function inItem(blk: Block, lines: (PastedBlock | Block)[]) {
  if (!isListKind(blk.kind)) return;
  for (const [k, l] of lines.entries()) {
    const f = l.items[0], lead = f?.t === 'c' ? f.ch : '';
    if (l.kind !== 'p' || lead === '#' || lead === '`' || ('box' in l && l.box) || ('align' in l && l.align)) break;
    l.kind = blk.kind;
    if (blk.indent) l.indent = blk.indent;
    if (blk.marker) l.marker = blk.marker;
    if (blk.bullet) Object.assign(l, { bullet: blk.bullet });
    if (k > 0 || blk.more) l.more = true;
  }
}

function itemsToText(items: Item[]): string {
  // (an image in the line as markdown's, which pasting turns back into one)
  return items.map((it) => (it.t === 'c' ? (it.src ? `![](${it.src})` : it.ch) : it.display ? `$$${toLatex(it.root)}$$` : `$${toLatex(it.root)}$`)).join('');
}
