// The note on paper: laying it out as it will be printed, and making the PDF (written by the
// Windows app, or in the browser sheet by sheet). Part of the Editor (see editor.svelte.ts).

import { settled3d } from '../sketch/render3d';
import { flushSync, tick } from 'svelte';
import { parseInline } from '../markdown';
import * as F from '../files';
import { hexColour, pdfOf, type PdfLink, type PdfRun } from '../pdf';
import { blockElements, rowGroup, wall } from '../tables';
import { sideBrace } from '../marks';
import * as C from '../config';
import * as P from '../page';
import { toLatex } from '../math/latex';
import { block, isRefItem } from '../model';
import type { Editor } from '../editor.svelte';
import { plainText, round } from './shared';

export class Paper {
  constructor(private ed: Editor) {}

  /**
   * The margin round the text on paper, in inches (the setting "PDF margins"). A note on paper
   * has its margins in its own layout (see Sheets): none round it.
   */
  private get margin() {
    if (this.ed.sheets.paged) return 0;
    return Math.min(2, Math.max(0.2, this.ed.config.pdf.margin || C.PAPER_MARGIN));
  }

  /** The paper's size, in inches: a note on paper's own (turned for landscape), else as chosen for the PDF. */
  get paper(): { w: number; h: number } {
    const g = P.sheetGeo(this.ed.config.page);
    if (g) return { w: g.w / P.DPI, h: g.h / P.DPI };
    return C.PAPERS[this.ed.config.pdf.paper] ?? C.PAPERS.A4;
  }
  /** How wide the text is on screen now, in CSS px at the page's zoom (kept by NotePane as the page is resized). */
  shownPx = $state(0);
  /** The text's width laid out for paper, kept while it is (the zoom is none then). */
  private printWidth = 0;
  /** The text's width on screen, measured afresh (the page resized). */
  measure(page: HTMLElement) {
    if (this.printing) return;
    const cs = getComputedStyle(page);
    this.shownPx = page.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  }
  /**
   * How wide the text is laid out for paper, in CSS px: as it's shown on screen (at no zoom), so
   * the PDF wraps every line where the screen does. What's drawn on the note past it is cut off.
   */
  get width() {
    if (this.printing) return this.printWidth;
    // (on paper: the sheet, as wide as the paper)
    const g = P.sheetGeo(this.ed.config.page);
    if (g) return g.w;
    return Math.floor(this.shownPx / this.ed.zoom) || Math.floor((this.paper.w - 2 * this.margin) * 96);
  }
  /** How far braces beside the text reach past the page's sides, into the paper's margin (CSS px). */
  private bleed(): number {
    const w = this.ed.page?.offsetWidth ?? 0;
    const past = this.ed.doc.marks.flatMap((m) => {
      const g = sideBrace(m.kind) ? this.ed.markGeos[m.id] : undefined;
      return (g?.parts ?? []).flatMap((b) => [-b.x, b.x + b.w - w]);
    });
    const most = Math.max(0, ...past);
    return most ? Math.min(Math.ceil(most) + 2, Math.floor((this.margin * 96) / this.scale)) : 0;
  }
  /** The paper's margin left and right, less what braces in it need (inches). */
  private get sideMargin() {
    return Math.max(0, this.margin - (this.bleed() * this.scale) / 96);
  }
  /** How much the page is shrunk to fit the paper's text width (never grown: a narrow page stays its size). */
  get scale() {
    // (an endless canvas: what's drawn beside the text too)
    const r = this.printing && this.ed.sheets.canvas ? this.ed.sheets.reachNow : null;
    return Math.min(1, ((this.paper.w - 2 * this.margin) * 96) / (this.width + (r ? r.left + r.right : 0)));
  }
  /**
   * How tall a sheet's worth of the page is, in CSS px (the paper's text height, shrunk as the
   * page is). Printed by the system (`system`, Windows' app), as Chromium pages it: in whole
   * pixels, the paper's height rounded up, less the margins, rounded up again. (A fraction of a
   * pixel off on every sheet adds up: a line pushed to the next sheet would start on the one
   * before, a sliver of it there, many sheets on.)
   */
  sheetHeight(system = this.system) {
    const s = this.scale, h = this.paper.h * 96, m = this.margin * 96;
    if (!system) return (h - 2 * m) / s;
    // (less a hair: a whole number a little over from rounding isn't rounded up past itself)
    return Math.ceil(Math.ceil(h / s - 1e-6) - (2 * m) / s - 1e-6);
  }
  /** Laid out to be printed by the system (see sheetHeight). */
  private system = false;

  /** Laid out for paper (see beginPrint); the screen shows a veil meanwhile. */
  printing = $state(false);
  /**
   * The PDF being made here, sheet by sheet (see PdfProgress.svelte): how many sheets, which
   * are being drawn, a small picture of each one done; the paper's shape (width over height),
   * its margin (a share of its width) and its colour; the screen's theme (`theme`: its colours,
   * as they were before the page took the PDF's).
   */
  pdfMaking = $state<{ count: number; drawing: number[]; pictures: string[]; paper: number; margin: number; bg: string; theme: string } | null>(null);
  /** Choosing how to save a PDF (PdfDialog.svelte): its theme, paper and margins. */
  asking = $state(false);
  /** Save as a PDF, its theme, paper and margins chosen first (ctrl+p, \savepdf, the toolbar). */
  askPdf() {
    if (!this.printing) this.asking = true;
  }
  /** Save as a PDF as chosen, kept for the next one. */
  savePdf(choice: { theme: string; paper?: C.Paper; margin?: number }) {
    this.asking = false;
    const { theme, paper = this.ed.globalConfig.pdf.paper, margin = this.ed.globalConfig.pdf.margin } = choice;
    this.ed.updateConfig({ pdf: { ...this.ed.globalConfig.pdf, theme, paper, margin } });
    void this.exportPdf();
  }

  /** Esc while the PDF is made: stop making it. */
  pdfCancel = false;
  /** Which PDF is being made (one stopped, still winding down, is no longer this one). */
  private pdfRun = 0;

  /**
   * Stop making the PDF: the screen back at once, the PDF left to stop where it next can (it
   * looks between the elements it copies, and between sheets).
   */
  cancelPdf() {
    this.pdfCancel = true;
    if (!this.pdfMaking) return;
    this.pdfMaking = null;
    this.endPrint();
    this.ed.flash('PDF cancelled');
  }

  private endPrinting: (() => void) | null = null;

  /**
   * Lay the note out as it will be printed: the paper's text width, the PDF theme and every
   * drawing placed. A block that would straddle a page break starts the next page instead
   * (the browser would move its lines there, but not the drawings measured here).
   */
  beginPrint(system = false) {
    if (this.endPrinting || !this.ed.page) return;
    this.system = system;
    const page = this.ed.page;
    const c = this.ed.config;
    const paper = this.paper;
    // (as wide as the screen shows the text, shrunk to fit the paper)
    const pageWidth = (this.printWidth = this.width);
    const height = this.sheetHeight();
    const theme = C.allThemes(c).includes(c.pdf.theme) ? c.pdf.theme : c.theme;
    C.applyConfig({ ...c, theme, pageWidth });
    const root = document.documentElement;
    root.classList.add('nx-print');
    // the theme's background over the whole sheet, margins too
    const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
    C.applyConfig({ ...c, theme, pageWidth }, `@page { size: ${paper.w}in ${paper.h}in; margin: ${this.margin}in; background: ${bg}; }`);
    this.ed.pageLayout.beginPaper();
    this.printing = true;
    // the room made for notes, settled afresh for paper (from none: settling from the screen's
    // room, a pixel either way counting as settled, would come out a little differently each time)
    const screenRoom = this.ed.room;
    this.ed.setRoom({});
    const settle = () => {
      // notes placed properly at once (not provisionally, as while typing), and room made
      // for them, which changes heights and moves drawings further down: till that stops
      // (a later pass, as the screen leaves for after a tick, would change the sheets as
      // they're drawn)
      this.ed.pageLayout.settled(() => {
        for (let i = 0; i < 12; i++) {
          // (on paper, where each block goes on its sheet too)
          const room = JSON.stringify(this.ed.room) + this.ed.sheets.key;
          this.ed.spacerPasses = 0;
          flushSync();
          this.ed.pageLayout.drawn();
          this.ed.pageLayout.relayoutAll();
          flushSync();
          if (i >= 2 && JSON.stringify(this.ed.room) + this.ed.sheets.key === room) break;
        }
      });
    };
    settle();
    // (on paper, every block is on its sheet already: see Sheets)
    const paged = this.ed.sheets.paged;
    // A block that would straddle a page break gets a spacer before it, up to the break.
    // (Not a margin: margins at a break are dropped in print.) A table's rows: those a merge
    // down joins together as one, the spacer an empty row.
    const els = blockElements(page);
    let spacers: HTMLElement[] = [];
    for (let round = 0; round < (paged ? 0 : 2); round++) {
      spacers.forEach((x) => x.remove());
      spacers = [];
      const top = page.getBoundingClientRect().top;
      for (const [bi, e] of els.entries()) {
        let last = e;
        const t = e.tagName === 'TR' ? this.ed.tables.grid(bi) : null;
        if (t) {
          // (a row a merge from a row over it reaches into goes with that row)
          const [i0, i1] = rowGroup(t.g, t.i);
          if (i0 < t.i) continue;
          last = els[t.g.rows[i1]] ?? e;
        }
        // a page break (\newpage): what follows starts the next page
        if (e.classList.contains('pagebreak')) {
          const b = e.getBoundingClientRect().bottom - top;
          const rest = Math.ceil(b / height) * height - b;
          if (rest < 1) continue;
          const sp = document.createElement('div');
          sp.className = 'nx-page-push';
          sp.style.height = `${rest}px`;
          e.after(sp);
          spacers.push(sp);
          continue;
        }
        // (a formula's limits can reach out of its block's box and its own, and glyphs a little beyond theirs)
        const rs = [e, last, ...e.querySelectorAll('.math'), ...e.querySelectorAll('.math.display .katex-html span')]
          .map((x) => x.getBoundingClientRect())
          .filter((r) => r.height > 0);
        const at = Math.max(0, Math.min(e.getBoundingClientRect().top - parseFloat(getComputedStyle(e).marginTop), ...rs.map((r) => r.top - 6)) - top);
        const b = Math.max(...rs.map((r) => r.bottom)) - top;
        if (b - at > height || Math.floor(at / height) === Math.floor((b - 1) / height)) continue;
        const sp = document.createElement(t ? 'tr' : 'div');
        sp.className = t ? 'nx-page-push tpush' : 'nx-page-push';
        const room = `${Math.ceil(at / height) * height - at}px`;
        if (t) sp.innerHTML = `<td colspan="${t.g.cols}" style="height: ${room}"></td>`;
        else sp.style.height = room;
        e.before(sp);
        spacers.push(sp);
      }
      settle();
    }
    // braces in the margin: the system cuts off what's past the paper's text, so that is wider
    // by as much as they need, and the page moved in by it (the text stays where it is)
    const bleed = this.bleed();
    let sides: HTMLStyleElement | null = null;
    if (bleed) {
      sides = document.createElement('style');
      sides.textContent = `@page { margin-left: ${this.sideMargin}in; margin-right: ${this.sideMargin}in; } html.nx-print { --bleed: ${bleed}px; }`;
      document.head.append(sides);
    }
    this.endPrinting = () => {
      sides?.remove();
      spacers.forEach((x) => x.remove());
      this.ed.setRoom(screenRoom);
      root.classList.remove('nx-print');
      this.ed.pageLayout.endPaper();
      this.ed.sheets.printReach = null;
      C.applyConfig(this.ed.config);
      this.printing = false;
      this.system = false;
      tick().then(() => this.ed.pageLayout.relayoutAll());
    };
  }

  endPrint() {
    this.endPrinting?.();
    this.endPrinting = null;
  }

  /**
   * Save the note as a PDF file, laid out for paper: on Windows' app, by the system straight to
   * the file; elsewhere (the browser, the app on other systems) made here, each sheet drawn.
   */
  async exportPdf() {
    if (!F.canSavePdf()) return this.pdfInBrowser();
    const path = await F.choosePdfPath(this.ed.file.path ?? this.ed.fileName);
    if (!path) return;
    this.beginPrint(true);
    this.pdfCancel = false;
    try {
      // (3D graphs drawn again in the PDF's theme first)
      await settled3d();
      // (esc meanwhile: stopped before it's printed; once the system prints it, it can't be)
      if (this.pdfCancel) return void this.ed.flash('PDF cancelled');
      await F.savePdf(path, this.paper, this.margin, this.scale, this.sideMargin);
      this.ed.flash(`saved ${path.split(/[\\/]/).pop()}`);
    } catch (e) {
      this.ed.flash(`could not save the PDF: ${e}`);
    } finally {
      this.endPrint();
    }
  }

  /**
   * The note's text as laid out for paper, for the PDF to have real text over its pictures
   * (selectable, searchable): a run for each line of each block (page coordinates, CSS px;
   * a formula its LaTeX, in $…$, as copying gives it), each drawing's note; and its links, web
   * addresses to open and references to go to (the y of what they refer to).
   */
  private paperText(): { runs: PdfRun[]; links: PdfLink[] } {
    const runs: PdfRun[] = [], links: PdfLink[] = [];
    const page = this.ed.page;
    if (!page) return { runs, links };
    const o = page.getBoundingClientRect();
    const rel = (r: DOMRect) => ({ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height });
    const size = (el: Element) => parseFloat(getComputedStyle(el).fontSize) || 16;
    return this.ed.withFrame(() => {
      this.ed.doc.blocks.forEach((blk, b) => {
        let run: PdfRun | null = null;
        const flush = () => {
          if (run && run.text.trim()) runs.push(run);
          run = null;
        };
        // where each item is (nothing for what isn't shown: a marker, a table's wall)
        const boxes = blk.items.map((it) => {
          const el = this.ed.el(it.id, b);
          const r = el?.getBoundingClientRect();
          return el && r && (r.width || r.height) && !(it.t === 'c' && it.cell) ? { el, r } : null;
        });
        blk.items.forEach((it, i) => {
          const at = boxes[i];
          if (!at) return flush();
          const q = rel(at.r);
          if (it.t === 'm') {
            flush();
            // (a display formula's box is the whole line: where its ink is, rather)
            const ink = it.display ? [...at.el.querySelectorAll('.katex-html > .katex-base, .katex-html > .base')].map((e) => e.getBoundingClientRect()).filter((r) => r.width) : [];
            const box = ink.length
              ? (() => {
                  const l = Math.min(...ink.map((r) => r.left)), t = Math.min(...ink.map((r) => r.top));
                  return rel(new DOMRect(l, t, Math.max(...ink.map((r) => r.right)) - l, Math.max(...ink.map((r) => r.bottom)) - t));
                })()
              : q;
            runs.push({ ...box, size: size(at.el), text: isRefItem(it) ? (it.root[0].say ?? it.root[0].v) : `$${toLatex(it.root)}$` });
            // its number, (1)
            const eqn = at.el.querySelector('.eqn');
            if (eqn?.textContent) runs.push({ ...rel(eqn.getBoundingClientRect()), size: size(eqn), text: eqn.textContent });
            return;
          }
          const sz = size(at.el);
          // (on the run's line, after it: the same run; else a new one)
          if (run && Math.abs(q.y - run.y) < 3 && q.x >= run.x + run.w - 2 && sz === run.size) {
            run.text += it.ch;
            run.xs!.push(q.x);
            run.w = q.x + q.w - run.x;
            run.h = Math.max(run.h, q.h);
          } else {
            flush();
            run = { ...q, size: sz, text: it.ch, xs: [q.x] };
          }
        });
        flush();
        // web addresses, a box over each line of one (not [[a note]]: there's nowhere to go)
        if (blk.kind !== 'code' && blk.kind !== 'fence')
          for (const l of parseInline(plainText(blk.items)).links) {
            if (l.note) continue;
            const lines: PdfLink[] = [];
            for (let i = l.start; i < l.end; i++) {
              const at = boxes[i];
              if (!at) continue;
              const q = rel(at.r), line = lines.find((x) => Math.abs(x.y - q.y) < 3);
              if (line) line.w = Math.max(line.w, q.x + q.w - line.x);
              else lines.push({ ...q, url: l.to });
            }
            links.push(...lines);
          }
        // references: to what they refer to
        blk.items.forEach((it, i) => {
          if (!isRefItem(it) || !boxes[i]) return;
          const target = this.ed.el(it.root[0].ref!);
          if (target) links.push({ ...rel(boxes[i]!.r), to: rel(target.getBoundingClientRect()).y });
        });
      });
      // each sheet's header and footer, and the title's details
      for (const el of page.querySelectorAll<HTMLElement>('.pagehead > span, .tdetails > div')) {
        // (where its words are: a part of the header is as wide as its third of it)
        const rg = document.createRange();
        rg.selectNodeContents(el);
        const r = rg.getBoundingClientRect();
        if (el.textContent?.trim() && r.width) runs.push({ ...rel(r), size: size(el), text: el.textContent.trim() });
      }
      // the notes on drawings, as they're written
      for (const el of page.querySelectorAll<HTMLElement>('.dlabel[data-id]')) {
        const d = this.ed.mouse.drawing(el.dataset.id!);
        const r = el.getBoundingClientRect();
        if (d?.label && (r.width || r.height)) runs.push({ ...rel(r), size: size(el), text: d.label.replace(/\s+/g, ' ') });
      }
      return { runs, links };
    });
  }

  /** The PDF made here: laid out for paper, each sheet drawn into a page of it. */
  private async pdfInBrowser() {
    const name = this.ed.fileName.replace(/\.[^.]+$/, '') || 'note';
    let save: ((b: Blob) => Promise<string>) | null;
    if (F.isDesktop()) {
      const path = await F.choosePdfPath(this.ed.file.path ?? this.ed.fileName);
      save = path ? async (b) => (await F.writeBytes(path, b), path.split(/[\\/]/).pop()!) : null;
    } else save = await F.browserSaveTarget(name, 'pdf');
    if (!save || !this.ed.page) return;
    // (the screen's colours, for showing it being made: the page takes the PDF's theme)
    const cs = getComputedStyle(document.documentElement);
    const theme = ['--bg', '--fg', '--muted', '--accent', '--panel', '--border', '--scrim'].map((v) => `${v}: ${cs.getPropertyValue(v).trim()}`).join('; ');
    this.beginPrint();
    this.pdfCancel = false;
    const run = ++this.pdfRun;
    const cancelled = () => this.pdfCancel || run !== this.pdfRun;
    try {
      const paper = this.paper;
      const bg = hexColour(getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#ffffff');
      const making = (this.pdfMaking = { count: 0, drawing: [], pictures: [], paper: paper.w / paper.h, margin: this.margin / paper.w, bg, theme });
      // (3D graphs drawn again in the PDF's theme first)
      await settled3d();
      const blob = await pdfOf(
        this.ed.page,
        { w: paper.w, h: paper.h, margin: this.margin, textHeight: this.sheetHeight(), scale: this.scale, bg, bleed: this.bleed() },
        {
          progress: (p) => {
            const m = this.pdfMaking ?? making;
            if ('count' in p) m.count = p.count;
            else if ('drawing' in p) m.drawing = p.drawing;
            else m.pictures[p.done] = p.picture;
          },
          cancelled,
          text: this.paperText(),
        },
      );
      // (stopped as it was finished: not saved)
      if (cancelled()) return;
      const name = await save(blob);
      // (every sheet in view a moment, done)
      if (this.pdfMaking) this.pdfMaking.drawing = [];
      await new Promise((r) => setTimeout(r, 400));
      this.ed.flash(`saved ${name}`);
    } catch (e) {
      // (stopped: said so when it was)
      if ((e as DOMException)?.name !== 'AbortError') this.ed.flash(`could not make the PDF: ${e}`);
    } finally {
      // (a PDF stopped has given the screen back already, perhaps to another being made since)
      if (run === this.pdfRun && !this.pdfCancel) {
        this.pdfMaking = null;
        this.endPrint();
      }
    }
  }
}
