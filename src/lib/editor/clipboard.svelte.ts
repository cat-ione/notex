// The clipboard, and what's brought in from outside: copy, cut and paste (formulas as LaTeX,
// table cells as a markdown table, our own copies back as they were), files dropped on the
// page, and images. Part of the Editor (see editor.svelte.ts).

import * as F from '../files';
import { usesLibrary } from '../vault.svelte';
import { imageSrc, pickImageFiles } from '../images';
import * as M from '../math/edit';
import { toLatex } from '../math/latex';
import { parseLatex } from '../math/parse';
import { block, chars, cloneRow, isFigure, uid, type Doc, type Item } from '../model';
import { parsePaste, type PastedBlock } from '../paste';
import { cellSpans, rowMarkdown, separatorLine } from '../tables';
import type { Editor } from '../editor.svelte';
import { NOTE_B } from '../editor.svelte';

export class Clipboard {
  constructor(private ed: Editor) {}

  /** Last internal copy, so pasting it back keeps math intact. */
  private clip: { text: string; blocks: Item[][] } | null = null;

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
    e.preventDefault();
    // (tables paste back from their markdown)
    const rows = cs || blocks.some((_, i) => this.ed.doc.blocks[r.s.b + i]?.kind === 'tr');
    this.clip = rows ? null : { text, blocks: $state.snapshot(blocks) as Item[][] };
    if (cut && this.ed.allowed('typing')) {
      this.ed.checkpoint();
      this.ed.deleteSelection();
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
      doc = await F.readDoc(f.name, await f.text());
    } catch (e) {
      return this.ed.flash(`couldn't open ${f.name}: ${e}`);
    }
    if (!(await this.ed.files.okToReplace())) return;
    this.ed.load(doc, { path: null, name: F.baseName(f.name), ...(usesLibrary() ? { id: uid() } : {}) });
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
    const got: { src: string; w: number }[] = [];
    for (const f of files) {
      try {
        got.push(await imageSrc(f));
      } catch {
        this.ed.flash("couldn't read that image");
      }
    }
    if (!got.length || this.ed.noteEd.note || !this.ed.allowed('typing')) return;
    this.ed.withFrame(() => {
      if (this.ed.mode === 'math') this.ed.exitMath(true);
      if (this.ed.mode !== 'text') this.ed.setMode('text');
      this.ed.checkpoint();
      this.ed.deleteSelection();
      const blk = this.ed.blk;
      const imgs = got.map(({ src, w }) => Object.assign(block([], 'img'), { src, w }));
      const blocks = this.ed.doc.blocks;
      if (!blk.items.length && !isFigure(blk.kind)) {
        // an empty line: the images, then the line to go on typing on
        blocks.splice(this.ed.b, 0, ...imgs);
        this.ed.b += imgs.length;
      } else if (this.ed.o === 0 && !isFigure(blk.kind)) {
        blocks.splice(this.ed.b, 0, ...imgs);
        this.ed.b += imgs.length;
      } else {
        const rest = blk.items.splice(this.ed.o);
        blocks.splice(this.ed.b + 1, 0, ...imgs, block(rest));
        this.ed.b += imgs.length + 1;
        this.ed.o = 0;
      }
      this.ed.o = 0;
      this.ed.anchor = null;
      this.ed.touch();
    });
  }

  /** Width of an image block, by hand (the mouse on its corner, or Alt+← →). */
  setImageWidth(b: number, w: number, step = false) {
    const blk = this.ed.doc.blocks[b];
    if (blk?.kind !== 'img') return;
    // (its width at no zoom: the page's too)
    const max = (this.ed.page?.clientWidth ?? 2000) / this.ed.zoom;
    this.ed.withFrame(() => {
      if (step) this.ed.checkpoint('style');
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
    if (this.ed.tables.tableRow()) return this.ed.tables.pasteInTable(text);
    if (this.ed.blk.kind === 'p' && this.ed.b !== NOTE_B && this.ed.tables.pasteTable(text)) return;
    // our own copy comes back as it was; anything else is read for its math and markdown
    const blocks: PastedBlock[] =
      this.ed.blk.kind === 'code'
        ? text.replace(/\r\n?/g, '\n').replace(/\t/g, '  ').split('\n').map((l) => ({ kind: 'p', items: chars(l) }))
        : this.clip && this.clip.text === text
          ? this.clip.blocks.map((items) => ({ kind: 'p', items: items.map(cloneItem) }))
          : parsePaste(text);
    const blk = this.ed.blk;
    // pasted onto an empty line: it takes the first pasted line's kind (a heading, a list item)
    if (!blk.items.length && blocks.length > 1 && this.ed.b !== NOTE_B) {
      blk.kind = blocks[0].kind;
      if (blocks[0].indent) blk.indent = blocks[0].indent;
      if (blocks[0].marker) blk.marker = blocks[0].marker;
    }
    const tail = blk.items.splice(this.ed.o);
    blk.items.push(...blocks[0].items);
    if (blocks.length === 1) {
      this.ed.o += blocks[0].items.length;
      blk.items.push(...tail);
    } else {
      const rest = blocks.slice(1).map((p) => Object.assign(block(p.items, p.kind), p.indent ? { indent: p.indent } : {}, p.marker ? { marker: p.marker } : {}));
      const last = rest[rest.length - 1];
      this.ed.o = last.items.length;
      last.items.push(...tail);
      this.ed.doc.blocks.splice(this.ed.b + 1, 0, ...rest);
      this.ed.b += rest.length;
    }
    this.ed.derive(this.ed.b - blocks.length, this.ed.b + 1);
    this.ed.touch();
  }
}

const cloneItem = (it: Item): Item => (it.t === 'c' ? { ...it, id: uid() } : { ...it, id: uid(), root: cloneRow(it.root) });

function itemsToText(items: Item[]): string {
  return items.map((it) => (it.t === 'c' ? it.ch : it.display ? `$$${toLatex(it.root)}$$` : `$${toLatex(it.root)}$`)).join('');
}
