import { describe, expect, it } from 'vitest';
import { block, chars, type Block } from './model';
import { cellSpans, cellView, rowGroup, rowItems, tableGrid } from './tables';
import { addColumns, addRows, expandRect, mergeCells, removeColumn, removeRow, setEdges, shadeCells, splitCell } from './tablegrid';

/** A table of these rows of cells' text (the first its header). */
const table = (...rows: string[][]): Block[] =>
  rows.map((cells, r) => Object.assign(block(rowItems(cells.map((c) => chars(c))), 'tr'), r === 0 ? { head: true as const, aligns: cells.map(() => null) } : {}));
/** Each row's cells' text. */
const text = (blocks: Block[]) => blocks.map((b) => cellSpans(b.items).map(([s, e]) => b.items.slice(s, e).map((it) => (it.t === 'c' ? it.ch : '?')).join('')));
/** Each place's cell, as its owner's row and column ("rc"). */
const owners = (blocks: Block[]) => tableGrid(blocks, 0).owner.map((row) => row.map(([i, c]) => `${i}${c}`).join(' '));

describe('a table as a grid', () => {
  it('knows the cell each place belongs to, a merge taking in those across and under it', () => {
    const t = table(['a', 'b', 'c'], ['d', '', 'f'], ['g', 'h', 'i']);
    t[0].cells = [{ span: 1, down: 1 }];
    expect(owners(t)).toEqual(['00 00 02', '00 00 12', '20 21 22']);
    expect([cellView(t, 0, 0, { table: 0, aligns: [] }), cellView(t, 1, 1, { table: 0, aligns: [] })]).toEqual([
      { style: '', span: 2, down: 2, covered: false },
      { style: '', span: 1, down: 1, covered: true },
    ]);
  });
  it('stops a merge at the table’s edge and at another merge', () => {
    const t = table(['a', 'b', 'c'], ['d', 'e', 'f']);
    t[0].cells = [null, { span: 1 }];
    t[1].cells = [{ span: 5, down: 4 }];
    expect(owners(t)).toEqual(['00 01 01', '10 10 10']);
  });
  it('keeps rows a merge down joins together, and those joined to them', () => {
    const t = table(['a', 'b'], ['c', 'd'], ['e', 'f'], ['g', 'h'], ['i', 'j']);
    t[1].cells = [{ down: 1 }];
    t[2].cells = [null, { down: 1 }];
    const g = tableGrid(t, 0);
    expect([rowGroup(g, 0), rowGroup(g, 2), rowGroup(g, 3), rowGroup(g, 4)]).toEqual([[0, 0], [1, 3], [1, 3], [4, 4]]);
  });
  it('grows a selection until no merge sticks out of it', () => {
    const t = table(['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i']);
    t[1].cells = [null, { span: 1, down: 1 }];
    expect(expandRect(tableGrid(t, 0), { i0: 0, i1: 1, c0: 0, c1: 1 })).toEqual({ i0: 0, i1: 2, c0: 0, c1: 2 });
  });
});

describe('a table changed', () => {
  it('a column put in across a merge widens it; one beside it doesn’t', () => {
    const t = table(['a', 'b'], ['c', 'd']);
    t[0].cells = [{ span: 1 }];
    addColumns(t, 0, 1, 1);
    expect([text(t), t[0].cells, owners(t)]).toEqual([[['a', '', 'b'], ['c', '', 'd']], [{ span: 2 }], ['00 00 00', '10 11 12']]);
    addColumns(t, 0, 3, 1);
    expect([text(t)[1], t[0].cells, t[0].aligns]).toEqual([['c', '', 'd', ''], [{ span: 2 }], [null, null, null, null]]);
  });
  it('a column put in where columns have widths is as wide as the one before it (the first: after it)', () => {
    const t = table(['a', 'b'], ['c', 'd']);
    t[0].widths = [80, 120];
    addColumns(t, 0, 2, 2);
    addColumns(t, 0, 0, 1);
    expect(t[0].widths).toEqual([80, 80, 120, 120, 120]);
  });
  it('a column taken away: a merge starting in it starts in the next one, its text with it', () => {
    const t = table(['a', 'b', 'c'], ['d', 'e', 'f']);
    t[0].cells = [{ span: 1, bg: '#ffd54f' }];
    t[1].cells = [null, { span: 1 }];
    t[0].widths = [50, 60, 70];
    removeColumn(t, 0, 0);
    expect([text(t), t[0].cells, t[0].widths]).toEqual([[['a b', 'c'], ['e', 'f']], [{ bg: '#ffd54f' }], [60, 70]]);
    removeColumn(t, 0, 1);
    expect([text(t), t[1].cells, removeColumn(t, 0, 0)]).toEqual([[['a b'], ['e']], undefined, false]);
  });
  it('a row put in across a merge lengthens it, and one taken away shortens it', () => {
    const t = table(['a', 'b'], ['c', 'd'], ['e', 'f']);
    t[1].cells = [{ down: 1 }];
    addRows(t, 0, 2, 1);
    expect([t.length, t[1].cells, owners(t)]).toEqual([4, [{ down: 2 }], ['00 01', '10 11', '10 21', '10 31']]);
    removeRow(t, 0, 1);
    expect([text(t), t[1].cells, owners(t)]).toEqual([[['a', 'b'], ['c', ''], ['e', 'f']], [{ down: 1 }], ['00 01', '10 11', '10 21']]);
    expect(removeRow(t, 0, 0)).toBe(false);
  });
  it('merges the cells selected, and the whole of any merge it touches', () => {
    const t = table(['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i']);
    t[1].cells = [null, { down: 1 }];
    expect(mergeCells(t, 0, { i0: 1, i1: 1, c0: 0, c1: 1 })).toEqual({ i0: 1, i1: 2, c0: 0, c1: 1 });
    expect([text(t)[1][0], t[1].cells, owners(t)[2]]).toEqual(['d e g h', [{ span: 1, down: 1 }], '10 10 22']);
  });
  it('a merge keeps the lines round the cells it took in: at its right, the right one’s, under it, the lower one’s', () => {
    const t = table(['a', 'b'], ['c', 'd'], ['e', 'f']);
    t[1].cells = [{ t: 'thick', l: 'double', r: 'dashed', bg: '#ffd54f' }, { l: 'dashed', r: 'dotted' }];
    t[2].cells = [{ b: 'thick' }, { b: 'none', bg: '#80deea' }];
    mergeCells(t, 0, { i0: 1, i1: 2, c0: 0, c1: 1 });
    expect([t[1].cells, t[2].cells]).toEqual([[{ t: 'thick', l: 'double', r: 'dotted', b: 'thick', bg: '#ffd54f', span: 1, down: 1 }], undefined]);
  });
  it('splits a cell into columns: a new column, the cells over and under it growing over it', () => {
    const t = table(['a', 'b'], ['c', 'd']);
    t[0].widths = [100, null];
    splitCell(t, 0, 1, 0, 2, 1);
    expect([text(t), owners(t), t[0].widths]).toEqual([[['a', '', 'b'], ['c', '', 'd']], ['00 00 02', '10 11 12'], [50, 50, null]]);
  });
  it('splits a merged cell back into the cells it took in, or into as many as asked', () => {
    const t = table(['a', 'b', 'c'], ['d', 'e', 'f']);
    t[1].cells = [{ span: 2, bg: '#80deea' }];
    expect(splitCell(t, 0, 1, 0, 3, 1)).toEqual({ i0: 1, i1: 1, c0: 0, c1: 2 });
    expect([owners(t)[1], t[1].cells]).toEqual(['10 11 12', [{ bg: '#80deea' }, { bg: '#80deea' }, { bg: '#80deea' }]]);
    t[1].cells = [{ span: 2 }];
    splitCell(t, 0, 1, 0, 2, 1);
    expect(owners(t)[1]).toEqual('10 10 12');
  });
  it('splits a cell into rows and columns at once', () => {
    const t = table(['a', 'b'], ['c', 'd']);
    splitCell(t, 0, 1, 1, 2, 2);
    expect([text(t), owners(t)]).toEqual([[['a', 'b', ''], ['c', 'd', ''], ['', '', '']], ['00 01 01', '10 11 12', '10 21 22']]);
  });
});

describe('lines and shading', () => {
  it('draws the lines round the outside of the cells selected, on the cells beside them too', () => {
    const t = table(['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i']);
    expect(setEdges(t, 0, { i0: 1, i1: 1, c0: 0, c1: 1 }, 'outside', 'thick')).toBe('thick');
    expect(t[1].cells).toEqual([{ t: 'thick', b: 'thick', l: 'thick' }, { t: 'thick', r: 'thick', b: 'thick' }, { l: 'thick' }]);
    expect([t[0].cells, t[2].cells]).toEqual([[{ b: 'thick' }, { b: 'thick' }], [{ t: 'thick' }, { t: 'thick' }]]);
  });
  it('draws lines as asked, again and again (no line, then thin: as they were)', () => {
    const t = table(['a', 'b'], ['c', 'd']);
    expect(setEdges(t, 0, { i0: 1, i1: 1, c0: 0, c1: 0 }, 'bottom', 'thick')).toBe('thick');
    expect(setEdges(t, 0, { i0: 1, i1: 1, c0: 0, c1: 0 }, 'bottom', 'thick')).toBe('thick');
    expect(t[1].cells).toEqual([{ b: 'thick' }]);
    expect(setEdges(t, 0, { i0: 1, i1: 1, c0: 0, c1: 0 }, 'bottom', 'none')).toBe('none');
    expect(t[1].cells).toEqual([{ b: 'none' }]);
    setEdges(t, 0, { i0: 1, i1: 1, c0: 0, c1: 0 }, 'bottom', 'thin');
    expect(t[1].cells).toBeUndefined();
    expect(setEdges(t, 0, { i0: 0, i1: 1, c0: 0, c1: 1 }, 'none', 'thick')).toBe('none');
    expect(t[0].cells).toEqual([{ t: 'none', r: 'none', b: 'none', l: 'none' }, { t: 'none', r: 'none', b: 'none', l: 'none' }]);
    setEdges(t, 0, { i0: 0, i1: 1, c0: 0, c1: 1 }, 'all', 'thin');
    expect([t[0].cells, t[1].cells]).toEqual([undefined, undefined]);
    setEdges(t, 0, { i0: 0, i1: 1, c0: 0, c1: 1 }, 'insidev', 'double');
    expect([t[0].cells, t[1].cells]).toEqual([[{ r: 'double' }, { l: 'double' }], [{ r: 'double' }, { l: 'double' }]]);
  });
  it('shades whole merges, and draws a cell’s lines and shading', () => {
    const t = table(['a', 'b'], ['c', 'd']);
    t[0].cells = [{ down: 1 }];
    shadeCells(t, 0, { i0: 1, i1: 1, c0: 0, c1: 1 }, '#ffd54f');
    // (the merge reaches up into the header: its row is shaded too)
    expect([t[0].cells, t[1].cells]).toEqual([[{ down: 1, bg: '#ffd54f' }, { bg: '#ffd54f' }], [null, { bg: '#ffd54f' }]]);
    t[1].cells = [null, { b: 'dashed', bg: '#ffd54f' }];
    expect(cellView(t, 1, 1, { table: 0, aligns: [null, 'right'] }).style).toBe('text-align: right; border-bottom: 1px dashed var(--tline); background-color: color-mix(in srgb, #ffd54f 38%, transparent)');
  });
});
