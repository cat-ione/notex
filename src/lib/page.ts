// A note on paper: its sheets' sizes, where each block goes so none straddles a page break
// (and what goes in columns), and the header's and footer's fields. Plain functions: the
// editor's part that uses them is editor/sheets.svelte.ts.

import { PAPERS, type Config, type PageRange, type PageSetup } from './config';
import { roman } from './numbering';

/** CSS pixels in an inch. */
export const DPI = 96;
/** The room between sheets shown on screen (CSS px, before the zoom). */
export const SHEET_GAP = 28;
/** The room between columns (CSS px, before the zoom). */
export const COLUMN_GAP = 24;

/** Whether a note is laid out on paper (not fitting the screen, nor an endless canvas). */
export const isPaged = (p: PageSetup) => p.size !== 'screen' && p.size !== 'canvas';

/**
 * A sheet's sizes in CSS px at `zoom`: the paper (`w`, `h`), its margins, the text's width and
 * height between them, how wide a column is (`colW`) and the room between columns.
 */
export type SheetGeo = { w: number; h: number; top: number; right: number; bottom: number; left: number; textW: number; textH: number; columns: number; colW: number; colGap: number };

export function sheetGeo(p: PageSetup, zoom = 1): SheetGeo | null {
  if (!isPaged(p)) return null;
  const paper = PAPERS[p.size as keyof typeof PAPERS] ?? PAPERS.A4;
  const [pw, ph] = p.landscape ? [paper.h, paper.w] : [paper.w, paper.h];
  const k = DPI * zoom;
  const clampM = (v: number, room: number) => Math.max(0, Math.min(room * 0.4, Number.isFinite(v) ? v : 1));
  const m = { top: clampM(p.margins.top, ph), right: clampM(p.margins.right, pw), bottom: clampM(p.margins.bottom, ph), left: clampM(p.margins.left, pw) };
  const w = pw * k, h = ph * k;
  const top = m.top * k, right = m.right * k, bottom = m.bottom * k, left = m.left * k;
  const textW = w - left - right, textH = h - top - bottom;
  const columns = Math.max(1, Math.min(4, Math.round(p.columns) || 1));
  const colGap = columns > 1 ? COLUMN_GAP * zoom : 0;
  const colW = (textW - colGap * (columns - 1)) / columns;
  return { w, h, top, right, bottom, left, textW, textH, columns, colW, colGap };
}

/**
 * What's laid out down the page, in order (blocks, the title's details): where its top is with
 * nothing pushed down (CSS px from the page's top) and how tall it is. `breakBefore`: it starts
 * a new page (after \newpage, a # heading when they start pages); `keep`: it stays on the same
 * page as what follows (a heading); `span`: it goes across all the columns (the title).
 */
export type Unit = { top: number; h: number; breakBefore?: boolean; keep?: boolean; span?: boolean };

/**
 * Where everything goes. Down the page, sheets come one after another `pitch` apart (the
 * paper's height, and the room between sheets on screen); each has its text between `top` and
 * `bottom` (from the sheet's top). With columns, the page is laid out as one long column and
 * each sheet's worth of it ("slot") is moved beside the one before: slot j is on sheet
 * floor(j / columns), in column j % columns.
 *
 * `titleGroup`: the first so many units are the title. On a page of its own (`titlePage`) it's
 * a third of the way down the first page and what follows starts the next; otherwise, with
 * columns, it goes across them and the first sheet's other columns start below it.
 *
 * Returns how far each unit is pushed down (from where it was with nothing pushed), the slot
 * each ends up in, and how many sheets there are.
 */
export function paginate(
  units: Unit[],
  g: { pitch: number; top: number; bottom: number; columns?: number },
  opts: { titleGroup?: number; titlePage?: boolean } = {},
): { push: number[]; slot: number[]; sheets: number } {
  const n = units.length, cols = Math.max(1, g.columns ?? 1);
  const push = new Array<number>(n).fill(0), slot = new Array<number>(n).fill(0);
  const tg = Math.min(n, opts.titleGroup ?? 0);
  // (with columns and a title across them: how far below the first sheet's top its other columns start)
  let spanBottom = 0;
  // the slots' text tops (the first sheet's columns may start below the title)
  const topOf = (s: number) => (s > 0 && s < cols && spanBottom ? Math.min(spanBottom, g.bottom - 1) : g.top);
  const breaks = units.map((u) => !!u.breakBefore);
  let shift = 0;
  const shiftAt: number[] = [];
  let lastSlot = 0;
  for (let i = 0; i < n; i++) {
    shiftAt[i] = shift;
    const u = units[i];
    const y = u.top + shift;
    let s = Math.max(0, Math.floor(y / g.pitch));
    const local = y - s * g.pitch;
    let p = 0;
    const room = g.bottom - topOf(s);
    if (i === 0 && tg && opts.titlePage) {
      // the title a third of the way down the first page
      const groupH = units[tg - 1].top + units[tg - 1].h - u.top;
      p = Math.max(0, g.top + Math.max(0, (g.bottom - g.top - groupH) / 3) - local);
    } else if (u.h <= 0) {
      p = 0;
    } else if (local < topOf(s)) p = topOf(s) - local;
    else if (breaks[i] && i > 0 && local > topOf(s) + 1) p = nextTop(s) - y;
    else if (local + u.h > g.bottom && (u.h <= room || local > topOf(s) + 1)) p = nextTop(s) - y;
    // a heading at a page's foot: it goes to the next page with what follows it
    if (p > 0 && i > 0 && Math.floor((y + p) / g.pitch) > s && i - 1 >= tg && units[i - 1].keep && !breaks[i - 1] && slot[i - 1] === s) {
      const prevLocal = units[i - 1].top + shiftAt[i - 1] + push[i - 1] - s * g.pitch;
      if (prevLocal > topOf(s) + 1) {
        breaks[i - 1] = true;
        shift = shiftAt[i - 1];
        i -= 2;
        continue;
      }
    }
    push[i] = p;
    shift += p;
    s = Math.max(0, Math.floor((y + p) / g.pitch));
    slot[i] = s;
    lastSlot = Math.max(lastSlot, Math.floor((u.top + shift + Math.max(0, u.h - 1)) / g.pitch));
    if (i === tg - 1 && tg && cols > 1 && !opts.titlePage) spanBottom = u.top + shift + u.h + 8;
    if (i === tg - 1 && tg && opts.titlePage && i + 1 < n) breaks[i + 1] = true;
  }
  return { push, slot, sheets: Math.floor(lastSlot / cols) + 1 };

  function nextTop(s: number) {
    return (s + 1) * g.pitch + topOf(s + 1);
  }
}

/**
 * Where a slot's units are moved to, from where they are in the one long column: across by
 * whole columns, and up to their sheet (slot j is on sheet floor(j / columns)).
 */
export function slotShift(slot: number, columns: number, pitch: number, colStep: number): { x: number; y: number } {
  if (columns <= 1) return { x: 0, y: 0 };
  const sheet = Math.floor(slot / columns), col = slot % columns;
  return { x: col * colStep, y: (sheet - slot) * pitch };
}

/** The values a header or footer can show: {page} {pages} {title} {author} {course} {instructor} {date} {section} {today}. */
export type Fields = Record<string, string>;

/** The fields every page shares (the page's own number and section come with each page). */
export function noteFields(c: Config, title: string, now = new Date()): Fields {
  const today = now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  return { title, author: c.details.author, course: c.details.course, instructor: c.details.instructor, date: c.details.date || today, today };
}

/** A page's number as shown (the first page is `from`; i, ii in roman). */
export const pageNumber = (k: number, p: Pick<PageSetup, 'numberFrom' | 'numberStyle'>) => {
  const n = k + (Number.isFinite(p.numberFrom) ? p.numberFrom : 1);
  return p.numberStyle === 'roman' ? roman(n) : String(n);
};

/** A header's or footer's text with its fields filled in ({page} → 3); an unknown field stays as typed. */
export const fillFields = (text: string, f: Fields) => text.replace(/\{\s*(\w+)\s*\}/g, (all, k: string) => f[k.toLowerCase()] ?? all);

/** The fields there are, for the setup's hints. */
export const FIELD_NAMES = ['page', 'pages', 'title', 'author', 'course', 'instructor', 'date', 'today', 'section', 'subsection', 'subsubsection'];

/** The headings a page is in: the # heading, the ## heading under it, the ### under that ('' none yet). */
export type Sections = { section: string; subsection: string; subsubsection: string };

/** The run of pages with a header and footer of its own that sheet `page` (from 1) is in, if one is. */
export function rangeAt(p: PageSetup, page: number): PageRange | null {
  const rs = Array.isArray(p.ranges) ? p.ranges : [];
  return rs.find((r) => r && Number.isFinite(r.from) && page >= r.from && (!r.to || page <= r.to) && r.header && r.footer) ?? null;
}

/**
 * Each sheet's header and footer, its three parts each, filled in (empty where there's none): a
 * page in a run of its own (see `ranges`) has that run's, the first page none unless it's to.
 */
export function headsOf(p: PageSetup, sheets: number, f: Fields, sectionOf: (k: number) => Sections | string): { header: string[]; footer: string[] }[] {
  const out: { header: string[]; footer: string[] }[] = [];
  const parts = ['left', 'center', 'right'] as const;
  for (let k = 0; k < sheets; k++) {
    const range = rangeAt(p, k + 1);
    if (k === 0 && !p.firstHeader && !range) {
      out.push({ header: ['', '', ''], footer: ['', '', ''] });
      continue;
    }
    const s = sectionOf(k), secs = typeof s === 'string' ? { section: s, subsection: '', subsubsection: '' } : s;
    const pf = { ...f, page: pageNumber(k, p), pages: pageNumber(sheets - 1, p), ...secs };
    const hf = range ?? p;
    out.push({ header: parts.map((x) => fillFields(hf.header[x] ?? '', pf)), footer: parts.map((x) => fillFields(hf.footer[x] ?? '', pf)) });
  }
  return out;
}
