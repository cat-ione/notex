// A note on paper, on screen: its sheets, each block pushed down so none straddles a page
// break (as it will print), the columns, the title's details, and each sheet's header and
// footer. The positions are worked out by page.ts; this measures the page and keeps the
// result for NotePane to draw. Part of the Editor (see editor.svelte.ts).

import { tick } from 'svelte';
import * as P from '../page';
import * as C from '../config';
import type { Editor } from '../editor.svelte';
import { headingText, pageBreakBlock } from '../markdown';
import { rowGroup, tableGrid } from '../tables';
import { boundsOf } from '../sketch/shapes';

/** How much of the text an endless canvas keeps in view at the most it scrolls away (CSS px). */
const KEEP = 48;

/** What each sheet shows above and below its text, its three parts each. */
export type Heads = { header: string[]; footer: string[] }[];

export class Sheets {
  constructor(private ed: Editor) {}

  get setup() {
    return this.ed.config.page;
  }
  /** On paper (a paper size, not fitting the screen nor an endless canvas). */
  get paged() {
    return P.isPaged(this.setup);
  }
  /** An endless canvas. */
  get canvas() {
    return this.setup.size === 'canvas';
  }
  /** Shown as sheets, one under another (printing always is; columns need them). */
  get asSheets() {
    return this.paged && (this.setup.view === 'pages' || this.ed.paper.printing || this.setup.columns > 1);
  }
  /** The sheet's sizes, at the page's zoom (null: not on paper). */
  get geo(): P.SheetGeo | null {
    return P.sheetGeo(this.setup, this.ed.zoom);
  }
  /** How far apart sheets are down the page: the paper's height, and on screen the room between them. */
  get pitch(): number {
    const g = this.geo;
    if (!g) return 0;
    if (this.ed.paper.printing) return this.ed.paper.sheetHeight();
    return g.h + (this.asSheets ? P.SHEET_GAP * this.ed.zoom : 0);
  }

  /**
   * The title block shown (its style), and whether the note's first block is its title (a #
   * heading). With none, only the details show.
   */
  get titleStyle() {
    const t = this.setup.titleBlock;
    return t === 'page' && !this.paged ? 'center' : t;
  }
  get titleIsFirst() {
    const b = this.ed.doc.blocks[0];
    return b?.kind === 'h1';
  }
  /** The details lines of the title block: author, course, instructor, date (those filled in). */
  get detailLines(): string[] {
    const d = this.ed.config.details;
    return C.titleDetailsOf(this.ed.config.page).map((k) => d[k].trim()).filter(Boolean);
  }

  /** How far each block (by id) is pushed down, and `details` for the title's details. */
  push = $state<Record<string, number>>({});
  /** Where each block in a column is moved (by id), from the one long column it's laid out in. */
  shift = $state<Record<string, { x: number; y: number }>>({});
  /** How many sheets there are. */
  count = $state(1);
  /** One long page: where each page after the first starts (its top on the page, CSS px). */
  breaks = $state<number[]>([]);
  /** The headings each sheet is in (for {section}, {subsection}, {subsubsection}). */
  sections = $state<P.Sections[]>([]);
  /** The sheet each heading is on (by id, from 0), for the contents. */
  pageOf = $state<Record<string, number>>({});
  /** Passes in a row that moved something (a safety net: see apply). */
  private passes = 0;

  /** Each sheet's header and footer, filled in. */
  get heads(): Heads {
    if (!this.paged) return [];
    const title = this.ed.note.title || this.ed.file.name;
    return P.headsOf(this.setup, this.count, P.noteFields(this.ed.config, title), (k) => this.sections[k] ?? { section: '', subsection: '', subsubsection: '' });
  }

  /** The block's move into its column, for its style (none: not in columns). */
  transformOf(id: string): string | undefined {
    const s = this.shift[id];
    return s && (s.x || s.y) ? `translate(${s.x}px, ${s.y}px)` : undefined;
  }
  /** Where across the page a block was moved to (its column), for what's drawn on it. */
  shiftX(id: string | undefined): number {
    return (id && this.shift[id]?.x) || 0;
  }

  /**
   * Work out where everything goes, from the page as laid out now (after each render: see
   * PageLayout.layout). Returns whether anything moved (the page is drawn again, then laid out).
   */
  paginate(): boolean {
    const page = this.ed.page, g = this.geo;
    if (!page || !g || !this.paged) return this.clear();
    const els = [...page.children].filter((e): e is HTMLElement => e instanceof HTMLElement && (e.classList.contains('block') || e.classList.contains('tdetails') || e.classList.contains('ntable')));
    const blocks = this.ed.doc.blocks;
    const byId = new Map(blocks.map((b, i) => [b.id, i]));
    const sheetsView = this.asSheets;
    // the units laid out down the page: each block, the details; a table's rows in groups (those
    // a merge down joins together, its header with the rows after it), a page breaking between
    // them; with columns, a whole table (its rows can't be moved apart)
    type U = P.Unit & { key: string; last: string; heading?: string; level?: string };
    const units: U[] = [];
    let pushed = 0;
    let breakNext = false;
    const headingsBreak = this.setup.breakHeadings;
    for (const el of els) {
      const key = el.dataset.bid ?? el.dataset.table ?? 'details';
      // (hidden, a folded line: nothing to place)
      if (!el.offsetParent) continue;
      const hb = el.classList.contains('ntable') && !(sheetsView && g.columns > 1) ? byId.get(key) : undefined;
      if (hb !== undefined) {
        const tg = tableGrid(blocks, hb), trs = [...(el.querySelector(':scope > tbody')?.children ?? [])].filter((r): r is HTMLElement => r instanceof HTMLElement && r.classList.contains('block'));
        for (let i = 0; i < tg.rows.length && trs[i]; ) {
          const j = Math.min(rowGroup(tg, i)[1], trs.length - 1);
          const rowKey = i ? blocks[tg.rows[i]].id : key;
          pushed += this.push[rowKey] ?? 0;
          // (to the fraction of a pixel, as rows' heights add up; the first and last with the
          // table's own edge, half its line outside them)
          const tt = el.getBoundingClientRect(), a = i ? trs[i].getBoundingClientRect().top : tt.top;
          const z = j === trs.length - 1 ? tt.bottom : trs[j].getBoundingClientRect().bottom;
          const top = el.offsetTop + (a - tt.top) - pushed, h = z - a;
          units.push({ key: rowKey, last: blocks[tg.rows[j]].id, top, h, breakBefore: !i && breakNext, keep: !i && j < tg.rows.length - 1 });
          i = j + 1;
        }
        breakNext = false;
        continue;
      }
      const own = this.push[key] ?? 0;
      pushed += own;
      const top = el.offsetTop - pushed, h = el.offsetHeight;
      const bi = byId.get(key);
      const blk = bi === undefined ? undefined : blocks[bi];
      const kind = blk?.kind ?? '';
      const heading = kind === 'h1' || kind === 'h2' || kind === 'h3';
      units.push({
        key,
        // (a table: to its last row, for what's drawn on its rows)
        last: el.classList.contains('ntable') ? ((el.querySelector(':scope > tbody > tr:last-child') as HTMLElement | null)?.dataset.bid ?? key) : key,
        top,
        h,
        breakBefore: breakNext || (headingsBreak && kind === 'h1'),
        keep: heading,
        ...(heading ? { heading: headingText(blk!.items), level: kind } : {}),
      });
      breakNext = !!blk && pageBreakBlock(blk);
    }
    // the title: the details and the first heading (when it's the title), at the top
    const style = this.titleStyle;
    let tg = 0;
    if (style !== 'none') {
      const isTitle = (u: U | undefined) => !!u && (u.key === 'details' || (this.titleIsFirst && u.key === blocks[0]?.id));
      while (tg < Math.min(2, units.length) && isTitle(units[tg])) tg++;
      if (tg) units[0].breakBefore = false;
      for (let i = 0; i < tg; i++) units[i].span = true;
    }
    const pitch = this.pitch;
    const geo = { pitch: sheetsView ? pitch : g.h, top: g.top, bottom: g.h - g.bottom, columns: sheetsView ? g.columns : 1 };
    const r = P.paginate(units, geo, { titleGroup: tg, titlePage: style === 'page' });
    const cols = geo.columns;
    // what's drawn on the note counts too: the sheets go down to its lowest point
    const inkBottom = this.ed.sketch.inkBottom * this.ed.zoom;
    const sheets = Math.max(r.sheets, inkBottom ? Math.ceil(inkBottom / geo.pitch) : 1);
    // the sheet each heading is on, for the contents
    const pageOf: Record<string, number> = {};
    units.forEach((u, i) => u.keep && (pageOf[u.key] = Math.floor(r.slot[i] / cols)));
    if (JSON.stringify(pageOf) !== JSON.stringify(this.pageOf)) this.pageOf = pageOf;
    // the headings each sheet is in: the last # heading on it or before it, the ## under that, the ### under that
    const sections: P.Sections[] = [];
    let cur: P.Sections = { section: '', subsection: '', subsubsection: '' };
    let ui = 0;
    for (let k = 0; k < sheets; k++) {
      // (the title is no section)
      for (; ui < units.length && Math.floor(r.slot[ui] / cols) <= k; ui++) {
        const u = units[ui];
        if (ui < tg || u.heading === undefined) continue;
        cur = u.level === 'h1' ? { section: u.heading, subsection: '', subsubsection: '' } : u.level === 'h2' ? { ...cur, subsection: u.heading, subsubsection: '' } : { ...cur, subsubsection: u.heading };
      }
      sections.push(cur);
    }
    if (!sheetsView) {
      // one long page: nothing moved, a line where each page starts
      const breaks: number[] = [];
      for (let s = 1; s < sheets; s++) {
        const u = units.findIndex((_, i) => r.slot[i] >= s);
        if (u >= 0) breaks.push(Math.max(0, units[u].top - 2));
      }
      return this.apply({}, {}, sheets, breaks, sections);
    }
    const push: Record<string, number> = {};
    const shift: Record<string, { x: number; y: number }> = {};
    const step = g.colW + g.colGap;
    units.forEach((u, i) => {
      if (r.push[i] > 0.5) push[u.key] = Math.round(r.push[i]);
      if (cols > 1 && !u.span) {
        const s = P.slotShift(r.slot[i], cols, pitch, step);
        if (s.x || s.y) {
          // (every row of a table)
          let at = byId.get(u.key);
          const end = byId.get(u.last) ?? at;
          if (at === undefined) shift[u.key] = s;
          else for (; at <= end!; at++) shift[blocks[at].id] = s;
        }
      }
    });
    return this.apply(push, shift, sheets, [], sections);
  }

  /** Keep what was worked out, if it differs (by more than a pixel's rounding) from what's kept. */
  private apply(push: Record<string, number>, shift: Record<string, { x: number; y: number }>, count: number, breaks: number[], sections: P.Sections[]): boolean {
    const near = (a: Record<string, number>, b: Record<string, number>) => {
      const ks = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const k of ks) if (Math.abs((a[k] ?? 0) - (b[k] ?? 0)) > 1.5) return false;
      return true;
    };
    const sameShift = JSON.stringify(shift) === JSON.stringify(this.shift);
    const changed = !near(push, this.push) || !sameShift || count !== this.count || JSON.stringify(breaks) !== JSON.stringify(this.breaks);
    if (JSON.stringify(sections) !== JSON.stringify(this.sections)) this.sections = sections;
    if (!changed) {
      this.passes = 0;
      return false;
    }
    if (!near(push, this.push)) this.push = push;
    if (!sameShift) this.shift = shift;
    this.count = count;
    this.breaks = breaks;
    // (laid out again once drawn: a few times at most, should it not settle)
    if (++this.passes < 6 && !this.ed.paper.printing) this.ed.pageLayout.again();
    return true;
  }

  private clear(): boolean {
    if (!Object.keys(this.push).length && !Object.keys(this.shift).length && this.count === 1 && !this.breaks.length) return false;
    this.push = {};
    this.shift = {};
    this.count = 1;
    this.breaks = [];
    this.sections = [];
    this.pageOf = {};
    return true;
  }

  // ── an endless canvas: room round the text to draw in, every way ──

  /**
   * How far the canvas reaches past the text to the left, the right, above and below it (CSS px
   * at the zoom): as far as the pane goes each way, so the view can go till only a strip of the
   * text is left at its edge (KEEP), and further past what's drawn. It grows as what's drawn
   * nears its edge, and doesn't shrink while the note is open (the view would jump). On paper
   * (printing), just what's drawn there.
   */
  reach = $state({ left: 0, right: 0, top: 0, bottom: 0 });
  /** The canvas's reach on paper: what's drawn past the text, no more (null: not printing). */
  printReach = $state<{ left: number; right: number; top: number; bottom: number } | null>(null);
  /** The reach as the page uses it now. */
  get reachNow() {
    return this.ed.paper.printing ? (this.printReach ?? { left: 0, right: 0, top: 0, bottom: 0 }) : this.reach;
  }

  /** The canvas's reach, from what's drawn now (after each layout). */
  reachOut() {
    const page = this.ed.page;
    if (!this.canvas || !page) {
      if (this.reach.left || this.reach.right || this.reach.top || this.reach.bottom) this.reach = { left: 0, right: 0, top: 0, bottom: 0 };
      return;
    }
    const z = this.ed.zoom;
    const ink = this.ed.sketch.shapes({ kind: 'free' });
    const b = ink.length ? boundsOf(ink) : null;
    const cs = getComputedStyle(page);
    const padL = parseFloat(cs.paddingLeft) || 0, padT = parseFloat(cs.paddingTop) || 0;
    const textR = page.clientWidth - (parseFloat(cs.paddingRight) || 0);
    // how far what's drawn goes past the text's edges (CSS px at the zoom)
    const past = b ? { left: Math.max(0, padL - b.x * z), right: Math.max(0, (b.x + b.w) * z - textR), top: Math.max(0, padT - b.y * z) } : { left: 0, right: 0, top: 0 };
    let next: { left: number; right: number; top: number; bottom: number };
    if (this.ed.paper.printing) {
      // (on paper: just what's drawn; the screen's room is kept for after)
      next = { left: Math.ceil(past.left), right: Math.ceil(past.right), top: Math.ceil(past.top), bottom: 0 };
      const pr = this.printReach;
      if (!pr || next.left !== pr.left || next.right !== pr.right || next.top !== pr.top) this.printReach = next;
      return;
    } else {
      // the pane's width (or height) past the text, less the strip of it kept in view and the
      // page's own padding (see NotePane's pageStyle); past what's drawn, in steps of half a pane
      const sc = page.parentElement;
      const W = Math.max(400, sc?.clientWidth || window.innerWidth), H = Math.max(300, sc?.clientHeight || window.innerHeight);
      const step = (v: number, s: number) => Math.ceil(v / (s / 2)) * (s / 2);
      const r = this.reach;
      next = {
        left: Math.max(r.left, step(past.left, W) + W - KEEP - 32),
        right: Math.max(r.right, step(past.right, W) + W - KEEP - 32),
        top: Math.max(r.top, step(past.top, H) + H - KEEP - 48),
        bottom: Math.max(r.bottom, H - KEEP),
      };
    }
    const r = this.reach;
    if (next.left !== r.left || next.right !== r.right || next.top !== r.top || next.bottom !== r.bottom) this.reach = next;
  }

  /** A key for what's worked out, to see when it's settled (see Paper.beginPrint). */
  get key() {
    return JSON.stringify([this.push, this.shift, this.count, this.printReach]);
  }
}
