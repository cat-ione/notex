// Tables, as in a word processor: a table is a run of row blocks (kind 'tr'), the first its
// header (`head`, with the columns' alignment). A row's cells are separated by cell walls:
// '|' characters marked `cell`, which the editor never lets the caret onto or delete. A '|'
// typed in a cell is just a character. Outside the editor (files, the clipboard, LaTeX)
// tables are markdown: | a | b |, a separator line under the header, \| for a typed |.

import { block, ch, type Block, type CellLook, type Char, type Edge, type Item } from './model';
import { closesFence, fenceOf, itemsText } from './markdown';

export type Align = 'left' | 'center' | 'right' | null;
export type TableRow = {
  /** Which table (the index of its header's block). */
  table: number;
  role: 'head' | 'body';
  /** Its table's columns' alignment (kept on the header). */
  aligns: Align[];
  /** The last row of its table. */
  last: boolean;
};

/** A cell wall: the '|' between cells (never typed, never deleted). */
export const isWall = (it: Item | undefined): it is Char => it?.t === 'c' && !!it.cell;
export const wall = (): Char => Object.assign(ch('|'), { cell: true as const });

/** The rows of every table, by block index. */
export function findTables(blocks: Block[]): Map<number, TableRow> {
  const out = new Map<number, TableRow>();
  for (let b = 0; b < blocks.length; b++) {
    if (blocks[b].kind !== 'tr') continue;
    // a table: a header, then rows up to the next header or the first line that's no row
    let e = b + 1;
    while (blocks[e]?.kind === 'tr' && !blocks[e].head) e++;
    const aligns = blocks[b].aligns ?? [];
    for (let r = b; r < e; r++) out.set(r, { table: b, role: r === b ? 'head' : 'body', aligns, last: r === e - 1 });
    b = e - 1;
  }
  return out;
}

/** The table row block `b` is, if it is one (from its table only, not the whole note). */
export function tableRowAt(blocks: Block[], b: number): TableRow | null {
  if (blocks[b]?.kind !== 'tr') return null;
  let t = b;
  while (t > 0 && !blocks[t].head && blocks[t - 1]?.kind === 'tr') t--;
  let e = t + 1;
  while (blocks[e]?.kind === 'tr' && !blocks[e].head) e++;
  return { table: t, role: b === t ? 'head' : 'body', aligns: blocks[t].aligns ?? [], last: b === e - 1 };
}

/** A table's rows: the blocks from its header `head` to its last row. */
export function tableBlocks(blocks: Block[], head: number): number[] {
  const out = [head];
  while (blocks[out.at(-1)! + 1]?.kind === 'tr' && !blocks[out.at(-1)! + 1].head) out.push(out.at(-1)! + 1);
  return out;
}

/**
 * A table as a grid, as a word processor sees it: its rows (blocks), how many columns, and which
 * cell each place in it belongs to, `owner[i][c]` as [row's index, column] (a merge's first cell
 * for the places it takes in, else the place itself). A merge reaching past the table's edge, or
 * into one before it, stops short of it.
 */
export type Grid = { rows: number[]; cols: number; owner: [number, number][][] };
export function tableGrid(blocks: Block[], head: number): Grid {
  const rows = tableBlocks(blocks, head);
  const cols = Math.max(1, ...rows.map((b) => cellSpans(blocks[b].items).length));
  const owner = rows.map((_, i) => Array.from({ length: cols }, (_, c) => [i, c] as [number, number]));
  rows.forEach((b, i) =>
    (blocks[b].cells ?? []).forEach((look, c) => {
      if (!look || (!look.span && !look.down) || c >= cols || owner[i][c][0] !== i || owner[i][c][1] !== c) return;
      let c1 = Math.min(cols - 1, c + (look.span ?? 0));
      const i1 = Math.min(rows.length - 1, i + (look.down ?? 0));
      // (not over another merge: only as far as the places it can take)
      for (let k = c + 1; k <= c1; k++) if (owner[i][k][0] !== i || owner[i][k][1] !== k || blocks[b].cells?.[k]?.span || blocks[b].cells?.[k]?.down) c1 = Math.min(c1, k - 1);
      for (let r = i; r <= i1; r++) for (let k = c; k <= c1; k++) if ((r !== i || k !== c) && owner[r][k][0] === r && owner[r][k][1] === k) owner[r][k] = [i, c];
    }),
  );
  return { rows, cols, owner };
}

/** The places a cell takes in a grid: rows i0…i1 and columns c0…c1 (its own one alone, unless merged). */
export function cellRegion(g: Grid, i: number, c: number): { i0: number; i1: number; c0: number; c1: number } {
  const [i0, c0] = g.owner[i]?.[c] ?? [i, c];
  let i1 = i0, c1 = c0;
  while (i1 + 1 < g.rows.length && g.owner[i1 + 1][c0][0] === i0 && g.owner[i1 + 1][c0][1] === c0) i1++;
  while (c1 + 1 < g.cols && g.owner[i0][c1 + 1][0] === i0 && g.owner[i0][c1 + 1][1] === c0) c1++;
  return { i0, i1, c0, c1 };
}

/** Rows i0…i1 of a grid, grown to take in every merge across their edges: rows a merge down joins go together. */
export function rowGroup(g: Grid, i0: number, i1 = i0): [number, number] {
  for (let again = true; again; ) {
    again = false;
    for (let k = i0; k <= i1; k++)
      for (let c = 0; c < g.cols; c++) {
        const m = cellRegion(g, k, c);
        if (m.i0 < i0 || m.i1 > i1) (i0 = Math.min(i0, m.i0)), (i1 = Math.max(i1, m.i1)), (again = true);
      }
  }
  return [i0, i1];
}

/**
 * The cell of a table another cell's merge takes in (see CellLook's `span` and `down`): the
 * cell it's merged into, as [row block, column]; null if none does.
 */
export function mergedInto(blocks: Block[], b: number, c: number): [number, number] | null {
  const row = tableRowAt(blocks, b);
  if (!row) return null;
  const g = tableGrid(blocks, row.table), i = g.rows.indexOf(b), o = g.owner[i]?.[c];
  return o && (o[0] !== i || o[1] !== c) ? [g.rows[o[0]], o[1]] : null;
}

/** The narrowest a column is made (px): room for a letter beside the cell's padding. */
export const MIN_COLUMN = 32;

/**
 * How a cell's line on a side is drawn (see .ntable in app.css: `none` faint on screen and
 * hidden on paper, the styles drawn in one colour). The cell beside it has the same line.
 */
export const EDGE_CSS: Record<Edge, string> = {
  none: 'var(--tnone)',
  thin: '1px solid var(--border)',
  thick: '2px solid var(--tline)',
  double: '3px double var(--tline)',
  dashed: '1px dashed var(--tline)',
  dotted: '2px dotted var(--tline)',
};

/**
 * How cell `c` of row `b` is drawn: its style (its column's alignment, where its text sits, its
 * lines, its shading), how many columns and rows it takes (merged), and whether another's merge
 * takes it in (it isn't drawn then).
 */
export function cellView(blocks: Block[], b: number, c: number, row: { table: number; aligns: Align[] }, g = tableGrid(blocks, row.table)): { style: string; span: number; down: number; covered: boolean } {
  const i = g.rows.indexOf(b), o = g.owner[i]?.[c];
  if (o && (o[0] !== i || o[1] !== c)) return { style: '', span: 1, down: 1, covered: true };
  const own = blocks[b].cells?.[c];
  const r = i >= 0 ? cellRegion(g, i, c) : { i0: 0, i1: 0, c0: c, c1: c };
  const sides = (['t', 'r', 'b', 'l'] as const).flatMap((k) => (own?.[k] ? [`border-${{ t: 'top', r: 'right', b: 'bottom', l: 'left' }[k]}: ${EDGE_CSS[own[k]!]}`] : []));
  const style = [
    row.aligns[c] ? `text-align: ${row.aligns[c]}` : '',
    own?.v ? `vertical-align: ${own.v}` : '',
    ...sides,
    own?.bg ? `background-color: color-mix(in srgb, ${own.bg} 38%, transparent)` : '',
  ].filter(Boolean).join('; ');
  return { style, span: r.c1 - r.c0 + 1, down: r.i1 - r.i0 + 1, covered: false };
}

/**
 * The page's blocks' elements, in the note's order: its children that are blocks, and each table's
 * rows (a table is drawn as one, its rows in it). Index `b` is block `b`'s.
 */
export function blockElements(page: Element): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const e of page.children) {
    if (e.classList.contains('block')) out.push(e as HTMLElement);
    else if (e.classList.contains('ntable')) for (const r of e.querySelector(':scope > tbody')?.children ?? []) if (r.classList.contains('block')) out.push(r as HTMLElement);
  }
  return out;
}

/** A row's cells as item ranges [start, end): from after a wall to the next wall. */
export function cellSpans(items: Item[]): [number, number][] {
  const walls: number[] = [];
  items.forEach((it, o) => isWall(it) && walls.push(o));
  const out: [number, number][] = [];
  for (let k = 0; k + 1 < walls.length; k++) out.push([walls[k] + 1, walls[k + 1]]);
  return out;
}

/** A row from its cells' contents: walls around and between them. */
export function rowItems(cells: Item[][]): Item[] {
  const out: Item[] = [wall()];
  for (const c of cells) out.push(...c, wall());
  return out;
}

/** A new row block of `n` empty cells. */
export const emptyRow = (n: number) => block(rowItems(Array.from({ length: Math.max(1, n) }, () => [])), 'tr');

// ── markdown ──


/**
 * Cells copied from a spreadsheet (Excel, Google Sheets, LibreOffice), as their text is: rows of
 * cells between tabs, a cell with a tab, a line break or a quote in it in quotes (a quote in it
 * twice). As a markdown table, its first row the header, a column of numbers lined up at the
 * right; null if it isn't one (two rows and two columns at least, each row as many).
 */
export function tsvTable(text: string): string | null {
  if (!text.includes('\t')) return null;
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const s = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') (cell += '"'), i++;
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === '\t') row.push(cell), (cell = '');
    else if (c === '\n') row.push(cell), rows.push(row), (row = []), (cell = '');
    else cell += c;
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  while (rows.length && rows.at(-1)!.every((x) => !x.trim())) rows.pop();
  const n = rows[0]?.length ?? 0;
  if (rows.length < 2 || n < 2 || rows.some((r) => r.length !== n)) return null;
  const line = (r: string[]) => `| ${r.map((x) => x.replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim()).join(' | ')} |`;
  // (a column of numbers, as a spreadsheet shows it: at the right)
  const numeric = (c: number) => rows.slice(1).every((r) => !r[c].trim() || /^[-+−]?[\d.,\s]*\d[\d.,]*\s*%?$/.test(r[c].trim())) && rows.slice(1).some((r) => r[c].trim());
  return [line(rows[0]), `|${rows[0].map((_, c) => (numeric(c) ? ' ---: ' : ' --- ')).join('|')}|`, ...rows.slice(1).map(line)].join('\n');
}

/** A markdown row line: it starts with | (after spaces). */
export const rowLike = (text: string) => /^\s*\|/.test(text);

/** A markdown separator line: | --- | :--: | --: | (dashes, optional colons, between pipes). */
export const isSeparator = (text: string) => /^\s*\|(\s*:?-+:?\s*\|)+\s*$/.test(text) || /^\s*\|(\s*:?-+:?\s*\|)*\s*:?-+:?\s*$/.test(text);

/** A separator line's columns' alignment. */
export function aligns(text: string): Align[] {
  return text
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => {
      const s = c.trim();
      const l = s.startsWith(':'), r = s.endsWith(':');
      return l && r ? 'center' : r ? 'right' : l ? 'left' : null;
    });
}

/**
 * A markdown row line's cells (its items between the unescaped pipes, spaces trimmed; \| is
 * a typed |, without its backslash). Items keep their ids (drawings stay on them).
 */
export function markdownCells(items: Item[]): Item[][] {
  const isCh = (it: Item | undefined, c: string) => it?.t === 'c' && it.ch === c;
  const cells: Item[][] = [];
  let cur: Item[] | null = null;
  for (let o = 0; o < items.length; o++) {
    const it = items[o];
    if (isCh(it, '\\') && isCh(items[o + 1], '|')) {
      cur?.push(items[++o]);
      continue;
    }
    if (isCh(it, '|')) {
      if (cur) cells.push(cur);
      cur = [];
      continue;
    }
    if (cur) cur.push(it);
  }
  // (a row typed without its closing |: its last cell runs to the end)
  if (cur && cur.some((i) => i.t !== 'c' || i.ch.trim())) cells.push(cur);
  const space = (i: Item | undefined) => i?.t === 'c' && !i.ch.trim();
  return cells.map((c) => {
    let s = 0, e = c.length;
    while (s < e && space(c[s])) s++;
    while (e > s && space(c[e - 1])) e--;
    return c.slice(s, e);
  });
}

/**
 * Markdown tables among paragraph blocks (a row line, a separator line, row lines) made
 * tables: row blocks with cell walls, the header holding the alignment. The rest as it is.
 */
export function structureTables(blocks: Block[]): Block[] {
  const out: Block[] = [];
  const row = (b: number) => blocks[b]?.kind === 'p' && rowLike(itemsText(blocks[b].items));
  let code = false;
  for (let b = 0; b < blocks.length; b++) {
    // (between code fences: code, whatever it looks like)
    const first = blocks[b].items[0], text = first?.t === 'c' && first.ch === '`' ? itemsText(blocks[b].items) : '';
    if (code ? closesFence(text) : fenceOf(text) !== null) code = !code;
    if (code) {
      out.push(blocks[b]);
      continue;
    }
    if (!(row(b) && row(b + 1) && isSeparator(itemsText(blocks[b + 1].items)))) {
      out.push(blocks[b]);
      continue;
    }
    const al = aligns(itemsText(blocks[b + 1].items));
    const head = markdownCells(blocks[b].items);
    const n = Math.max(head.length, al.length, 1);
    const make = (src: Block, cells: Item[][]) => {
      while (cells.length < n) cells.push([]);
      return Object.assign(src, { kind: 'tr' as const, items: rowItems(cells) });
    };
    const h = make(blocks[b], head);
    h.head = true;
    h.aligns = Array.from({ length: n }, (_, c) => al[c] ?? null);
    out.push(h);
    let e = b + 2;
    // (up to a line that isn't a row, or the next table's header)
    while (row(e) && !(row(e + 1) && isSeparator(itemsText(blocks[e + 1].items)))) out.push(make(blocks[e], markdownCells(blocks[e].items))), e++;
    b = e - 1;
  }
  return out;
}

/** A row as a markdown line: | a | b |, a typed | as \|. */
export function rowMarkdown(items: Item[], text: (items: Item[]) => string): string {
  const cells = cellSpans(items).map(([s, e]) => text(items.slice(s, e)).replace(/\|/g, '\\|'));
  return `| ${cells.join(' | ')} |`;
}

/** The separator line for a header's alignment. */
export function separatorLine(al: Align[], n: number): string {
  const dash = (a: Align) => (a === 'center' ? ':-:' : a === 'right' ? '--:' : a === 'left' ? ':--' : '---');
  return `| ${Array.from({ length: Math.max(1, n) }, (_, c) => dash(al[c] ?? null)).join(' | ')} |`;
}
