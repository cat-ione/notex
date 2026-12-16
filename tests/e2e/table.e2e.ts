// Tables, as in a word processor: cells with walls you can't type on, select or delete;
// Tab goes from cell to cell, Enter adds a row; selecting across cells selects whole cells.
// Outside the editor they're markdown (files, the clipboard, LaTeX).
import { test, expect, open, fresh, type, ed, until } from './helpers';
import type { Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

/** The note: a table row as `H a | b` (header) or `  a | b`, other lines as their text. */
const view = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    (window as any).__nx.ed.doc.blocks.map((b: any) => {
      const t = (items: any[]) => items.map((i: any) => (i.t === 'c' ? i.ch : '§')).join('');
      if (b.kind !== 'tr') return t(b.items);
      const walls = b.items.flatMap((i: any, o: number) => (i.cell ? [o] : []));
      const cells = walls.slice(0, -1).map((w: number, k: number) => t(b.items.slice(w + 1, walls[k + 1])));
      return `${b.head ? 'H' : ' '} ${cells.join(' | ')}`;
    }),
  );
const caret = (page: Page) => ed(page, (e) => [e.b, e.o]);
/** The selected text, or '' (the caret alone). */
const selected = (page: Page) =>
  ed(page, (e) => {
    const s = e.selection;
    if (!s) return '';
    return e.doc.blocks[s.s.b].items.slice(s.s.o, s.e.o).map((i: any) => i.ch).join('');
  });
const paste = (page: Page, t: string) =>
  page.evaluate((t) => (window as any).__nx.ed.clipboard.paste({ clipboardData: { getData: (k: string) => (k === 'text/plain' ? t : ''), types: ['text/plain'], files: [] }, preventDefault() {} }), t);

/** Above, a table (a | b over 1 | 2 and 3 | 4), below; the caret in "a". */
async function table(page: Page) {
  await type(page, 'Above');
  await page.keyboard.press('Enter');
  await type(page, '| a | b |');
  await page.keyboard.press('Enter');
  await type(page, '| --- | --- |');
  await page.keyboard.press('Enter'); // the header and separator, typed out: a table
  await type(page, '1');
  await page.keyboard.press('Tab');
  await type(page, '2');
  await page.keyboard.press('Enter');
  await type(page, '3');
  await page.keyboard.press('Tab');
  await type(page, '4');
  await page.keyboard.press('ArrowDown'); // out of the table: a line under it
  await type(page, 'Below');
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('ArrowDown');
  expect(await view(page)).toEqual(['Above', 'H a | b', '  1 | 2', '  3 | 4', 'Below']);
}

// ── making one ──

test('\\table starts a table with its first header selected, and typing replaces it', async ({ page }) => {
  await type(page, '\\table');
  await page.keyboard.press('Enter');
  await expect(page.locator('.block.tr')).toHaveCount(2);
  expect(await selected(page)).toBe('column');
  await type(page, 'x');
  expect(await view(page)).toEqual(['H x | column', '   | ']);
});

test('a markdown table typed out becomes a table at the separator', async ({ page }) => {
  await type(page, '| name | value |');
  await page.keyboard.press('Enter');
  await expect(page.locator('.block.tr')).toHaveCount(0);
  await type(page, '| :-- | --: |');
  await page.keyboard.press('Enter');
  expect(await view(page)).toEqual(['H name | value', '   | ']);
  // the caret is in the new row's first cell, and the alignment is kept
  expect(await caret(page)).toEqual([1, 1]);
  expect(await ed(page, (e) => e.doc.blocks[0].aligns)).toEqual(['left', 'right']);
});

test('|x| at the start of a line is just text', async ({ page }) => {
  await type(page, '|x| is the size of x');
  await page.keyboard.press('Enter');
  await type(page, '|y| too');
  await page.keyboard.press('Enter');
  await expect(page.locator('.block.tr')).toHaveCount(0);
});

test('a markdown table pasted onto a line goes between its halves', async ({ page }) => {
  await type(page, 'before after');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
  await paste(page, '| a | b |\n| - | - |\n| 1 | 2 |');
  expect(await view(page)).toEqual(['before ', 'H a | b', '  1 | 2', 'after']);
});

test('cells pasted from a spreadsheet (Excel, Google Sheets) are a table, numbers at the right; into a table, its rows', async ({ page }) => {
  await type(page, 'before after');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
  await paste(page, 'Name\tScore\r\nAda\t92\r\n');
  expect(await view(page)).toEqual(['before ', 'H Name | Score', '  Ada | 92', 'after']);
  expect(await page.evaluate(() => (window as any).__nx.ed.doc.blocks[1].aligns)).toEqual([null, 'right']);
  await paste(page, 'Alan\t87\r\nGrace\t95\r\n');
  expect(await view(page)).toEqual(['before ', 'H Name | Score', '  Ada | 92', '  Alan | 87', '  Grace | 95', 'after']);
});

test('cells merged into one, their text where it sits, a line under them and a column dragged wider; kept, and in LaTeX', async ({ page }) => {
  await paste(page, 'Name\tScore\tNote\r\nAda\t92\tfirst\r\nAlan\t87\tsecond\r\nGrace\t95\tthird\r\n');
  const doc = () => page.evaluate(() => (window as any).__nx.ed.doc.blocks.filter((b: any) => b.kind === 'tr').map((b: any) => ({ cells: b.cells ?? null, widths: b.widths ?? null })));
  const C = String.fromCharCode(92);
  const command = async (name: string) => {
    await type(page, C + name);
    await page.keyboard.press('Enter');
  };
  // the header's last two cells merged: one cell across them, the one it takes in not there
  await ed(page, (e) => { const b = e.doc.blocks.findIndex((x: any) => x.head); const sp = e.tables.cellSpans(b); e.b = b; e.anchor = { b, o: sp[1][0] }; e.o = sp[2][1]; });
  await command('mergecells');
  await expect(page.locator('.status .msg, .toast')).toContainText('2 cells merged');
  expect((await doc())[0].cells).toEqual([null, { span: 1 }]);
  const head = page.locator('.block.tr.thead > .td');
  await expect(head.nth(1)).toHaveAttribute('colspan', '2');
  await expect(head.nth(2)).toBeHidden();
  expect(await head.nth(1).innerText()).toContain('Score Note');
  // (one cell: from its end, → goes on to the next row)
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowRight');
  expect(await ed(page, (e) => [e.b - e.doc.blocks.findIndex((x: any) => x.head), e.tables.cellAt(e.b, e.o)])).toEqual([1, 0]);
  // Ada's and Alan's names merged down: one cell two rows tall, its text at the top
  await ed(page, (e) => { const b = e.doc.blocks.findIndex((x: any) => x.head) + 1; const sp = e.tables.cellSpans(b), sq = e.tables.cellSpans(b + 1); e.b = b + 1; e.anchor = { b, o: sp[0][0] }; e.o = sq[0][1]; });
  await command('mergecells');
  await command('celltop');
  expect((await doc())[1].cells).toEqual([{ down: 1, v: 'top' }]);
  const ada = page.locator('.block.tr').nth(1).locator('.td').first();
  await expect(ada).toHaveAttribute('rowspan', '2');
  expect(await ada.getAttribute('style')).toContain('vertical-align: top');
  // (↓ from it: past both its rows, to Grace)
  await page.keyboard.press('ArrowDown');
  expect(await ed(page, (e) => e.b - e.doc.blocks.findIndex((x: any) => x.head))).toBe(3);
  await page.keyboard.press('ArrowUp');
  expect(await ed(page, (e) => [e.b - e.doc.blocks.findIndex((x: any) => x.head), e.tables.cellAt(e.b, e.o)])).toEqual([1, 0]);
  // a thick line under it (thick: the style lines are drawn in to start with), on Grace's cell too
  await command('linesbottom');
  expect((await doc())[1].cells).toEqual([{ down: 1, v: 'top', b: 'thick' }]);
  expect((await doc())[3].cells).toEqual([{ t: 'thick' }]);
  expect(await ada.getAttribute('style')).toContain('border-bottom: 2px solid');
  // the first column dragged 60px wider by its line in Grace's row; shift held, the table wider
  // (the others given the widths they had, as a word processor's columns all have one)
  const grace = page.locator('.block.tr').nth(3).locator('.td').first();
  const r = (await grace.boundingBox())!;
  await page.mouse.move(r.x + r.width - 1, r.y + r.height / 2);
  await expect(page.locator('.page.colresize')).toHaveCount(1);
  await page.keyboard.down('Shift');
  await page.mouse.down();
  await page.mouse.move(r.x + r.width + 59, r.y + r.height / 2, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  const w = (await doc())[0].widths[0];
  expect(Math.abs(w - (r.width + 60))).toBeLessThan(4);
  expect((await doc())[0].widths.every((x: number) => x > 20)).toBe(true);
  expect(Math.abs((await grace.boundingBox())!.width - w)).toBeLessThan(4);
  // undone, as it was before the drag
  await page.keyboard.press('Control+z');
  expect((await doc())[0].widths).toBeNull();
  await page.keyboard.press('Control+y');
  // in LaTeX
  const tex = await page.evaluate(() => (window as any).__nx.tex() as string);
  expect(tex).toContain('\\multicolumn{2}{r}{Score Note}');
  expect(tex).toContain('\\multirow{2}{*}{Ada Alan}');
  expect(tex).toMatch(/\\begin\{tabular\}\{>\{\\raggedright\\arraybackslash\}p\{\d+pt\} >\{\\raggedleft\\arraybackslash\}p\{\d+pt\} >\{\\raggedright\\arraybackslash\}p\{\d+pt\}\}/);
  expect(tex).toContain('\\cline{1-1}');
  // split again, into the rows it took in (the field asks, as it was to start with)
  await ed(page, (e) => { const b = e.doc.blocks.findIndex((x: any) => x.head) + 1; e.anchor = null; e.b = b; e.o = e.tables.cellSpans(b)[0][0]; });
  await command('splitcells');
  await expect(page.locator('.ask input')).toHaveValue('1 × 2');
  await page.keyboard.press('Enter');
  expect((await doc()).slice(1, 3).map((x: any) => x.cells)).toEqual([[{ v: 'top' }], [{ v: 'top', b: 'thick' }]]);
});

// ── typing in cells ──

test('anything can be typed in a cell: |, -, ---, and they stay text', async ({ page }) => {
  await table(page);
  await page.keyboard.press('End');
  await type(page, ' | --- - |x|');
  expect((await view(page))[1]).toBe('H a | --- - |x| | b');
  await expect(page.locator('.block.tr')).toHaveCount(3);
  await expect(page.locator('.block.tr').first().locator(':scope > .td')).toHaveCount(2);
  // and a whole row of dashes is a row like any other
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await type(page, '---');
  await page.keyboard.press('Tab');
  await type(page, '---');
  expect((await view(page)).slice(1, 4)).toEqual(['H a | --- - |x| | b', '  --- | ---', '  3 | 4']);
});

test('tab goes to the next cell, selecting it; shift+tab back; past the last cell a new row', async ({ page }) => {
  await table(page);
  await page.keyboard.press('Tab');
  expect(await selected(page)).toBe('b');
  await page.keyboard.press('Tab');
  expect(await selected(page)).toBe('1');
  await page.keyboard.press('Shift+Tab');
  expect(await selected(page)).toBe('b');
  await page.keyboard.press('Control+End');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('End'); // in "4"
  await page.keyboard.press('Tab');
  await type(page, '5');
  expect((await view(page)).slice(1, 5)).toEqual(['H a | b', '  1 | 2', '  3 | 4', '  5 | ']);
});

test('enter adds a row under this one', async ({ page }) => {
  await table(page);
  await page.keyboard.press('ArrowDown'); // in "1"
  await page.keyboard.press('Enter');
  await type(page, 'x');
  expect((await view(page)).slice(1, 5)).toEqual(['H a | b', '  1 | 2', '  x | ', '  3 | 4']);
});

test('the walls stay: backspace at a cell start and delete at its end do nothing', async ({ page }) => {
  await table(page);
  await page.keyboard.press('Home');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('End');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+Backspace');
  expect(await view(page)).toEqual(['Above', 'H  | b', '  1 | 2', '  3 | 4', 'Below']);
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+Delete');
  expect(await view(page)).toEqual(['Above', 'H  | b', '  1 | 2', '  3 | 4', 'Below']);
});

test('backspace on an empty last row takes the row away', async ({ page }) => {
  await table(page);
  await page.keyboard.press('Control+End');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(page.locator('.block.tr')).toHaveCount(4);
  await page.keyboard.press('Backspace');
  await expect(page.locator('.block.tr')).toHaveCount(3);
});

// ── the caret only in cells ──

test("right and left go from a cell's end to the next cell's start, and on to the next row", async ({ page }) => {
  await table(page);
  const seen: number[][] = [];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('ArrowRight');
    seen.push(await caret(page));
  }
  // row 1 is ‖a‖b‖: a at 1, its end 2; b's start 3, its end 4; then row 2's first cell
  expect(seen).toEqual([[1, 2], [1, 3], [1, 4], [2, 1]]);
  await page.keyboard.press('ArrowLeft');
  expect(await caret(page)).toEqual([1, 4]);
});

test("home and end go to the cell's start and end", async ({ page }) => {
  await table(page);
  await page.keyboard.press('Tab');
  await type(page, 'longer');
  await page.keyboard.press('Home');
  expect(await caret(page)).toEqual([1, 3]);
  await page.keyboard.press('End');
  expect(await caret(page)).toEqual([1, 9]);
});

test('a click in a cell lands in that cell, even an empty one and beside its text', async ({ page }) => {
  await table(page);
  await page.keyboard.press('Control+End');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter'); // an empty row
  const cells = page.locator('.block.tr').nth(3).locator(':scope > .td');
  for (let c = 0; c < 2; c++) {
    const box = (await cells.nth(c).boundingBox())!;
    // (not on its lines: those are dragged)
    for (const fx of [0.12, 0.5, 0.88]) {
      await page.mouse.click(box.x + box.width * fx, box.y + box.height / 2);
      expect(await ed(page, (e) => e.tables.cellAt(e.b, e.o)), `cell ${c} at ${fx}`).toBe(c);
      expect(await ed(page, (e) => e.b)).toBe(4);
    }
  }
  // far right of a cell with text: its end
  const b = (await page.locator('.block.tr').nth(1).locator(':scope > .td').nth(0).boundingBox())!;
  await page.mouse.click(b.x + b.width - 6, b.y + b.height / 2);
  expect(await caret(page)).toEqual([2, 2]);
});

test('there is no line between the header and the rows to click into', async ({ page }) => {
  await table(page);
  const head = (await page.locator('.block.tr.thead').boundingBox())!;
  const row = (await page.locator('.block.tr').nth(1).boundingBox())!;
  expect(Math.abs(row.y - (head.y + head.height))).toBeLessThan(2);
  await page.mouse.click(head.x + 20, head.y + head.height + 5);
  expect([1, 2]).toContain(await ed(page, (e) => e.b));
  expect(await ed(page, (e) => e.tables.cellAt(e.b, e.o))).toBeGreaterThanOrEqual(0);
});

// ── selecting cells ──

test('a selection from one cell into another selects whole cells, and delete empties them', async ({ page }) => {
  await table(page);
  await page.keyboard.press('ArrowDown'); // in "1"
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(page.locator('.td.csel')).toHaveCount(4);
  await page.keyboard.press('Delete');
  expect(await view(page)).toEqual(['Above', 'H a | b', '   | ', '   | ', 'Below']);
});

test('only the cells between the ends are selected (rows by columns)', async ({ page }) => {
  await table(page);
  await page.keyboard.press('Tab'); // "b"
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  const cs = await ed(page, (e) => e.tables.cellSelection);
  expect(cs.cols).toEqual([1, 1]);
  await page.keyboard.press('Backspace');
  expect(await view(page)).toEqual(['Above', 'H a | ', '  1 | ', '  3 | ', 'Below']);
});

test('typing over selected cells empties them and types in the first', async ({ page }) => {
  await table(page);
  await page.keyboard.press('Shift+ArrowDown');
  await type(page, 'Z');
  expect(await view(page)).toEqual(['Above', 'H Z | b', '   | 2', '  3 | 4', 'Below']);
});

test('a drag from one cell to another selects cells, not the walls between', async ({ page }) => {
  await table(page);
  const a = (await page.locator('.block.tr').nth(1).locator(':scope > .td').nth(0).boundingBox())!;
  const z = (await page.locator('.block.tr').nth(2).locator(':scope > .td').nth(1).boundingBox())!;
  await page.mouse.move(a.x + 10, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(z.x + z.width / 2, z.y + z.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('.td.csel')).toHaveCount(4);
  expect(await page.locator('.selrect').count()).toBe(0);
});

test('a selection within one cell is ordinary text', async ({ page }) => {
  await table(page);
  await page.keyboard.press('ArrowDown');
  await type(page, 'bcd');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(page.locator('.td.csel')).toHaveCount(0);
  expect(await selected(page)).toBe('cd');
});

test('copied cells paste as a markdown table, and into Word as a table', async ({ page }) => {
  await table(page);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  const copied = await page.evaluate(() => {
    const out: Record<string, string> = {};
    const ev = { clipboardData: { setData: (k: string, t: string) => (out[k] = t) }, preventDefault() {} };
    (window as any).__nx.ed.clipboard.copy(ev, false);
    return out;
  });
  expect(copied['text/plain']).toBe('| 1 | 2 |\n| --- | --- |\n| 3 | 4 |');
  expect(copied['text/html']).toContain('<tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></table>');
  // "2" and "4" merged: one cell two rows tall, for Word too
  await ed(page, (e) => { e.anchor = { b: 2, o: e.tables.cellSpans(2)[1][0] }; e.b = 3; e.o = e.tables.cellSpans(3)[1][1]; });
  await command(page, 'mergecells');
  await page.keyboard.press('Control+a');
  const html = await page.evaluate(() => {
    let out = '';
    (window as any).__nx.ed.clipboard.copy({ clipboardData: { setData: (k: string, t: string) => k === 'text/html' && (out = t) }, preventDefault() {} }, false);
    return out;
  });
  expect(html).toContain('<tr><td>1</td><td rowspan="2">2 4</td></tr><tr><td>3</td></tr>');
});

// ── around a table ──

test('a selection from the text above into the table: the text goes, its cells empty, nothing joins', async ({ page }) => {
  await table(page);
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Delete');
  expect(await view(page)).toEqual(['A', 'H  | ', '  1 | 2', '  3 | 4', 'Below']);
});

test('a selection over the whole table and around it takes the table too', async ({ page }) => {
  await table(page);
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Control+End');
  await page.keyboard.press('Shift+Home');
  await page.keyboard.press('Delete');
  expect(await view(page)).toEqual(['AboveBelow']);
});

test('backspace after a table and delete before one join nothing', async ({ page }) => {
  await table(page);
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Home');
  await page.keyboard.press('Backspace');
  expect(await view(page)).toEqual(['Above', 'H a | b', '  1 | 2', '  3 | 4', 'Below']);
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('End');
  await page.keyboard.press('Delete');
  expect(await view(page)).toEqual(['Above', 'H a | b', '  1 | 2', '  3 | 4', 'Below']);
});

test('alt+arrows: rows within the body, the header moves the table, lines go past it', async ({ page }) => {
  await table(page);
  await page.keyboard.press('Control+End');
  await page.keyboard.press('ArrowUp'); // in "3"
  await page.keyboard.press('Alt+ArrowUp');
  expect((await view(page)).slice(1, 4)).toEqual(['H a | b', '  3 | 4', '  1 | 2']);
  await page.keyboard.press('Alt+ArrowUp');
  expect((await view(page)).slice(1, 4)).toEqual(['H a | b', '  3 | 4', '  1 | 2']);
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Alt+ArrowDown');
  expect(await view(page)).toEqual(['H a | b', '  3 | 4', '  1 | 2', 'Above', 'Below']);
});

test('alt+arrows move rows a merge joins together, past the rows joined next to them', async ({ page }) => {
  await table(page);
  await ed(page, (e) => (e.b = 3));
  await command(page, 'addrow');
  await type(page, '5');
  // "3" and "5" merged down: those two rows go together
  await ed(page, (e) => { e.anchor = { b: 3, o: 1 }; e.b = 4; e.o = 1; });
  await command(page, 'mergecells');
  expect(await view(page)).toEqual(['Above', 'H a | b', '  1 | 2', '  3 5 | 4', '   | ', 'Below']);
  await page.keyboard.press('Alt+ArrowUp');
  expect(await view(page)).toEqual(['Above', 'H a | b', '  3 5 | 4', '   | ', '  1 | 2', 'Below']);
  expect(await looks(page)).toEqual([null, [{ down: 1 }], null, null]);
  // from "1": down past both
  await ed(page, (e) => { e.anchor = null; e.b = 4; e.o = 1; });
  await page.keyboard.press('Alt+ArrowUp');
  expect(await view(page)).toEqual(['Above', 'H a | b', '  1 | 2', '  3 5 | 4', '   | ', 'Below']);
});

test('a table pasted into a cell a merge joins to the rows under it goes in under them', async ({ page }) => {
  await table(page);
  await ed(page, (e) => { e.anchor = { b: 2, o: 1 }; e.b = 3; e.o = 1; });
  await command(page, 'mergecells');
  await ed(page, (e) => { e.anchor = null; e.b = 2; e.o = e.tables.cellSpans(2)[1][1]; });
  await paste(page, '| p | q |\n| - | - |\n| r | s |');
  expect(await view(page)).toEqual(['Above', 'H a | b', '  1 3 | 2', '   | 4', '  p | q', '  r | s', 'Below']);
});

test('pasting lines into a cell makes one line; a pasted table adds rows', async ({ page }) => {
  await table(page);
  await page.keyboard.press('ArrowDown');
  await paste(page, 'one\ntwo | three');
  expect((await view(page))[2]).toBe('  one two | three1 | 2');
  await page.keyboard.press('Control+z');
  await paste(page, '| x | y |\n| - | - |\n| 5 | 6 |');
  expect((await view(page)).slice(1, 6)).toEqual(['H a | b', '  1 | 2', '  x | y', '  5 | 6', '  3 | 4']);
});

// ── commands ──

test('rows and columns added and removed, columns aligned', async ({ page }) => {
  await table(page);
  const run = async (name: string) => {
    await type(page, '\\' + name);
    await page.keyboard.press('Enter');
  };
  await run('addcolumn');
  expect(await view(page)).toEqual(['Above', 'H a |  | b', '  1 |  | 2', '  3 |  | 4', 'Below']);
  await run('deletecolumn');
  expect(await view(page)).toEqual(['Above', 'H a | b', '  1 | 2', '  3 | 4', 'Below']);
  await page.keyboard.press('ArrowDown');
  await run('deleterow');
  expect(await view(page)).toEqual(['Above', 'H a | b', '  3 | 4', 'Below']);
  // (the caret stays in its column: the second)
  await run('aligncenter');
  expect(await ed(page, (e) => e.doc.blocks[1].aligns)).toEqual([null, 'center']);
  await expect(page.locator('.block.tr').nth(1).locator(':scope > .td').last()).toHaveCSS('text-align', 'center');
});

// ── outside the editor ──

test('kept and opened again, a table is the same table (with a typed |)', async ({ page }) => {
  await table(page);
  await page.keyboard.press('End');
  await type(page, ' | x');
  await expect.poll(() => ed(page, (e) => e.dirty)).toBe(false);
  await page.reload();
  await until(page, () => (window as any).__nx);
  expect(await view(page)).toEqual(['Above', 'H a | x | b', '  1 | 2', '  3 | 4', 'Below']);
});

test('a note opened again from the notes kept has the same table, before and after an edit', async ({ page }) => {
  await table(page);
  await expect.poll(() => ed(page, (e) => e.dirty)).toBe(false);
  const id = await ed(page, (e) => e.file.id);
  const again = async () => {
    await ed(page, (e) => e.files.newNote(undefined, false));
    await expect.poll(() => ed(page, (e) => e.file.id)).not.toBe(id);
    await page.evaluate((id) => (window as any).__nx.ed.files.openKept(id), id);
    await expect.poll(() => ed(page, (e) => e.file.id)).toBe(id);
  };
  await again();
  expect(await view(page)).toEqual(['Above', 'H a | b', '  1 | 2', '  3 | 4', 'Below']);
  await expect(page.locator('.block.tr').first().locator('.td')).toHaveCount(2);
  // (the note opens where its caret was left, in the table: to the first line)
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('End');
  await type(page, '!');
  await expect.poll(() => ed(page, (e) => e.dirty)).toBe(false);
  await again();
  expect(await view(page)).toEqual(['Above!', 'H a | b', '  1 | 2', '  3 | 4', 'Below']);
});

test('a table read from a note file keeps its cells', async ({ page }) => {
  const file = JSON.stringify({
    format: 'notex',
    version: 3,
    blocks: [
      { kind: 'p', content: ['before'] },
      { kind: 'tr', content: ['|a|b|'], head: 1, aligns: [null, null] },
      { kind: 'tr', content: ['|c|d|'] },
      { kind: 'p', content: ['after'] },
    ],
    arrows: [],
  });
  await page.evaluate((t) => (window as any).__nx.loadText(t, 'table'), file);
  await until(page, () => document.querySelectorAll('.block.tr').length === 2);
  expect(await view(page)).toEqual(['before', 'H a | b', '  c | d', 'after']);
  await expect(page.locator('.block.tr').first().locator('.td')).toHaveCount(2);
});

test('LaTeX export makes it a tabular', async ({ page }) => {
  await table(page);
  const tex: string = await page.evaluate(() => (window as any).__nx.tex());
  expect(tex).toContain(String.raw`\begin{tabular}{l l}`);
  expect(tex).toContain(String.raw`a & b \\ \hline`);
  expect(tex).toContain(String.raw`3 & 4 \\`);
});

test('the welcome note has a table, with formulas in it, columns lined up', async ({ page }) => {
  await page.evaluate(() => (window as any).__nx.ed.openWelcome());
  await expect(page.locator('.block.tr')).toHaveCount(4);
  expect(await page.locator('.block.tr .math .katex').count()).toBe(3);
  const second = await page.locator('.block.tr').evaluateAll((rows) => rows.map((r) => Math.round(r.querySelectorAll(':scope > .td')[1].getBoundingClientRect().left)));
  expect(new Set(second).size).toBe(1);
});

test('an arrow can go from one cell to another', async ({ page }) => {
  await table(page);
  const a = (await page.locator('.block.tr .ch', { hasText: '1' }).first().boundingBox())!;
  const b = (await page.locator('.block.tr .ch', { hasText: '4' }).first().boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  expect(await ed(page, (e) => e.doc.arrows.length)).toBe(1);
});

test('an arrow can go between two cells of one row, each cell its own end', async ({ page }) => {
  await table(page);
  const a = (await page.locator('.block.tr .ch', { hasText: '1' }).first().boundingBox())!;
  const b = (await page.locator('.block.tr .ch', { hasText: '2' }).first().boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  const ends = await ed(page, (e) => {
    const ar = e.doc.arrows[0];
    const chars = (ids: string[]) => ids.map((id) => e.doc.blocks.flatMap((b: any) => b.items).find((i: any) => i.id === id)?.ch).join('');
    return ar ? [chars(ar.from), chars(ar.to)] : null;
  });
  expect(ends).toEqual(['1', '2']);
});

test('right-click in a table: its rows, columns and alignment', async ({ page }) => {
  await table(page);
  const cell = (await page.locator('.block.tr').nth(1).locator(':scope > .td').nth(1).boundingBox())!;
  await page.mouse.click(cell.x + cell.width / 2, cell.y + cell.height / 2, { button: 'right' });
  await expect(page.locator('.dmenu')).toBeVisible();
  await page.locator('.dmenu .opt', { hasText: 'add a column after this one' }).click();
  expect(await view(page)).toEqual(['Above', 'H a | b | ', '  1 | 2 | ', '  3 | 4 | ', 'Below']);
});

test('tab outside a table still nests list items', async ({ page }) => {
  await type(page, '- item');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  expect(await ed(page, (e) => e.doc.blocks[1].indent)).toBe(1);
});

// ── words in a cell ──

test('ctrl+shift+right in a cell selects up to its last word and stops there (not the next row)', async ({ page }) => {
  await table(page);
  await page.keyboard.press('Tab');
  await type(page, 'two words');
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+Shift+ArrowRight');
  expect(await selected(page)).toBe('two ');
  await page.keyboard.press('Control+Shift+ArrowRight');
  expect(await selected(page)).toBe('two words');
  // at the cell's end: it stays (the last cell of the row: no next row taken)
  await page.keyboard.press('Control+Shift+ArrowRight');
  expect(await selected(page)).toBe('two words');
  expect(await ed(page, (e) => [e.b, e.tables.cellSelection])).toEqual([1, null]);
});

test('ctrl+right goes a word at a time in a cell, then on to the next cell', async ({ page }) => {
  await table(page);
  // (the cell: "x ya")
  await type(page, 'x y');
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+ArrowRight');
  expect(await caret(page)).toEqual([1, 3]);
  await page.keyboard.press('Control+ArrowRight');
  expect(await caret(page)).toEqual([1, 5]);
  // the cell's end: on to the next cell's start
  await page.keyboard.press('Control+ArrowRight');
  expect(await ed(page, (e) => [e.b, e.tables.cellAt(e.b, e.o)])).toEqual([1, 1]);
  await page.keyboard.press('Control+ArrowLeft');
  expect(await caret(page)).toEqual([1, 5]);
});

test('a double click on a cell’s only word selects the word, not the row; a triple click the cell', async ({ page }) => {
  await table(page);
  const word = page.locator('.block.tr').nth(1).locator(':scope > .td').nth(1).locator('.ch:not(.wall)').first();
  await word.dblclick();
  expect(await selected(page)).toBe('2');
  expect(await ed(page, (e) => e.tables.cellSelection)).toBeNull();
  await page.keyboard.press('Tab');
  await type(page, 'more words');
  // (tab: the next cell, the next row's first, its text replaced)
  const c = page.locator('.block.tr').nth(2).locator(':scope > .td').nth(0).locator('.ch:not(.wall)').nth(6);
  await c.click({ clickCount: 3 });
  expect(await selected(page)).toBe('more words');
});

test('\\ over text selected in a cell keeps it (the palette acts on it); a bracket wraps it', async ({ page }) => {
  await table(page);
  await page.locator('.block.tr').nth(1).locator(':scope > .td').nth(0).locator('.ch:not(.wall)').first().dblclick();
  expect(await selected(page)).toBe('1');
  await page.keyboard.press('Backslash');
  expect(await ed(page, (e) => e.mode)).toBe('palette');
  expect(await view(page)).toEqual(['Above', 'H a | b', '  1 | 2', '  3 | 4', 'Below']);
  await page.keyboard.press('Escape');
  expect(await selected(page)).toBe('1');
  await page.keyboard.type('(');
  expect(await view(page)).toEqual(['Above', 'H a | b', '  (1) | 2', '  3 | 4', 'Below']);
});

// ── deleting a whole table ──

test('selecting just the table, all its cells (by keys), and delete: the table goes, an empty line in its place', async ({ page }) => {
  await table(page);
  // from the first cell's start to the last cell's end
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  // (end: the cell's end; again: the row's)
  await page.keyboard.press('Shift+End');
  await page.keyboard.press('Shift+End');
  expect(await ed(page, (e) => e.tables.cellSelection)).not.toBeNull();
  await page.keyboard.press('Delete');
  expect(await view(page)).toEqual(['Above', '', 'Below']);
  expect(await ed(page, (e) => e.doc.blocks.map((b: any) => b.kind))).toEqual(['p', 'p', 'p']);
  // one undo brings it back
  await page.keyboard.press('Control+z');
  expect(await view(page)).toEqual(['Above', 'H a | b', '  1 | 2', '  3 | 4', 'Below']);
});

test('a drag over the whole table, then backspace: the table goes', async ({ page }) => {
  await table(page);
  const first = (await page.locator('.block.tr').nth(0).locator(':scope > .td').nth(0).boundingBox())!;
  const last = (await page.locator('.block.tr').nth(2).locator(':scope > .td').nth(1).boundingBox())!;
  await page.mouse.move(first.x + 2, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(last.x + last.width - 2, last.y + last.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press('Backspace');
  expect(await view(page)).toEqual(['Above', '', 'Below']);
});

test('a table at the very top of the note, selected and deleted, goes too', async ({ page }) => {
  await table(page);
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.press('Delete'); // "Above" gone
  await page.keyboard.press('Delete'); // the empty line gone: the table starts the note
  expect((await view(page))[0]).toBe('H a | b');
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  // (end: the cell's end; again: the row's)
  await page.keyboard.press('Shift+End');
  await page.keyboard.press('Shift+End');
  await type(page, 'x');
  expect(await view(page)).toEqual(['x', 'Below']);
});

test('\\deletetable (and the right-click menu in a table) deletes the table the caret is in', async ({ page }) => {
  await table(page);
  await page.keyboard.press('ArrowDown');
  await type(page, String.fromCharCode(92) + 'deletetable');
  await page.keyboard.press('Enter');
  expect(await view(page)).toEqual(['Above', '', 'Below']);
  await page.keyboard.press('Control+z');
  await page.locator('.block.tr').nth(1).locator(':scope > .td').nth(0).click({ button: 'right' });
  await page.locator('.dmenu .opt', { hasText: 'delete this table' }).click();
  expect(await view(page)).toEqual(['Above', '', 'Below']);
});

test('home and end, pressed again at a cell’s edge, go to the row’s start and end', async ({ page }) => {
  await table(page);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Home');
  expect(await ed(page, (e) => e.tables.cellAt(e.b, e.o))).toBe(1);
  await page.keyboard.press('Home');
  expect(await caret(page)).toEqual([1, 1]);
  await page.keyboard.press('End');
  await page.keyboard.press('End');
  expect(await caret(page)).toEqual([1, 4]);
});

test('up and down stay in the column: past a short cell, not into the next one over', async ({ page }) => {
  await table(page);
  // row 2's first cell much longer than the header's "a"
  await page.keyboard.press('ArrowDown');
  // (home: the cell's start, wherever in it; end: its end)
  await page.keyboard.press('Home');
  await page.keyboard.press('End');
  await type(page, ' and a much longer first cell');
  expect(await ed(page, (e) => [e.b, e.tables.cellAt(e.b, e.o)])).toEqual([2, 0]);
  for (const [key, row] of [['ArrowUp', 1], ['ArrowDown', 2], ['ArrowDown', 3], ['ArrowUp', 2], ['ArrowUp', 1]] as const) {
    await page.keyboard.press(key);
    expect(await ed(page, (e) => [e.b, e.tables.cellAt(e.b, e.o)]), `${key} to row ${row}`).toEqual([row, 0]);
  }
  // from the second column, it stays in the second
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowDown');
  expect(await ed(page, (e) => [e.b, e.tables.cellAt(e.b, e.o)])).toEqual([2, 1]);
});

// ── leaving a table ──

test('enter on an empty last row adds another (empty rows stay); down from the last row leaves the table', async ({ page }) => {
  await type(page, '| a | b |');
  await page.keyboard.press('Enter');
  await type(page, '| --- | --- |');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  expect(await view(page)).toEqual(['H a | b', '   | ', '   | ', '   | ']);
  // the table ends the note: down makes a line under it, and enter there is an ordinary enter
  await page.keyboard.press('ArrowDown');
  expect(await ed(page, (e) => [e.b, e.o, e.doc.blocks[e.b].kind])).toEqual([4, 0, 'p']);
  await page.keyboard.press('Enter');
  await type(page, 'text');
  expect(await view(page)).toEqual(['H a | b', '   | ', '   | ', '   | ', '', 'text']);
  // with a line under it already: down goes to it, nothing added
  await page.keyboard.press('Control+Home');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
  expect(await ed(page, (e) => [e.b, e.doc.blocks.length])).toEqual([4, 6]);
});

test('right from the last cell’s end, at the end of the note, leaves the table too', async ({ page }) => {
  await type(page, '| a | b |');
  await page.keyboard.press('Enter');
  await type(page, '| --- | --- |');
  await page.keyboard.press('Enter');
  await type(page, '1');
  await page.keyboard.press('Tab');
  await type(page, '2');
  await page.keyboard.press('ArrowRight');
  await type(page, 'after');
  expect(await view(page)).toEqual(['H a | b', '  1 | 2', 'after']);
});

// ── as a word processor's tables ──

/** Each row's cells' own looks (null: none). */
const looks = (page: Page) => ed(page, (e) => e.doc.blocks.filter((b: any) => b.kind === 'tr').map((b: any) => b.cells ?? null));
/** The palette's command `name` run. */
const command = async (page: Page, name: string) => {
  await type(page, String.fromCharCode(92) + name);
  await page.keyboard.press('Enter');
};

test('a cell split into columns: a new column, the cells over and under it across both', async ({ page }) => {
  await table(page);
  await page.keyboard.press('ArrowDown'); // in "1"
  await command(page, 'splitcells');
  await expect(page.locator('.ask input')).toHaveValue('2 × 1');
  await page.keyboard.press('Enter');
  expect(await view(page)).toEqual(['Above', 'H a |  | b', '  1 |  | 2', '  3 |  | 4', 'Below']);
  expect(await looks(page)).toEqual([[{ span: 1 }], null, [{ span: 1 }]]);
  await expect(page.locator('.block.tr').nth(0).locator(':scope > .td').first()).toHaveAttribute('colspan', '2');
  // tab: from "1" to the new cell beside it, then past the merged "3" to "4"
  await page.keyboard.press('Tab');
  expect(await ed(page, (e) => [e.b, e.tables.cellAt(e.b, e.o)])).toEqual([2, 1]);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  expect(await ed(page, (e) => [e.b, e.tables.cellAt(e.b, e.o)])).toEqual([3, 2]);
  // the column taken away again: the merges a column narrower, no merge left
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await command(page, 'deletecolumn');
  expect(await view(page)).toEqual(['Above', 'H a | b', '  1 | 2', '  3 | 4', 'Below']);
  expect(await looks(page)).toEqual([null, null, null]);
});

test('rows added inside a merge lengthen it, and rows taken away shorten it', async ({ page }) => {
  await table(page);
  // "a" and "1" merged down, then a row added under "b": inside the merge
  await ed(page, (e) => { e.anchor = { b: 1, o: 1 }; e.b = 2; e.o = 2; });
  await command(page, 'mergecells');
  expect(await looks(page)).toEqual([[{ down: 1 }], null, null]);
  await ed(page, (e) => { e.b = 1; e.o = e.tables.cellSpans(1)[1][0]; });
  await command(page, 'addrow');
  expect(await looks(page)).toEqual([[{ down: 2 }], null, null, null]);
  // (the caret in the new row: in its cell beside the merge)
  expect(await ed(page, (e) => [e.b, e.tables.cellAt(e.b, e.o)])).toEqual([2, 1]);
  await command(page, 'deleterow');
  expect(await looks(page)).toEqual([[{ down: 1 }], null, null]);
  // ↓ from the merged cell: past its rows, into "3"
  await ed(page, (e) => { e.anchor = null; e.b = 1; e.o = 1; });
  await page.keyboard.press('ArrowDown');
  expect(await ed(page, (e) => [e.b, e.tables.cellAt(e.b, e.o)])).toEqual([3, 0]);
});

test('the table bar: lines round the cells in the style picked, shading, and esc closes it', async ({ page }) => {
  await table(page);
  // its handle, at the table's corner
  await page.locator('.thandle').click();
  await expect(page.locator('.tbar')).toBeVisible();
  // double lines round the whole table: the cells selected from "a" to "4"
  await ed(page, (e) => { e.anchor = { b: 1, o: 1 }; e.b = 3; e.o = 4; });
  const bar = (label: string) => page.locator(`.tbar button[aria-label="${label}"]`);
  await bar('double lines').click();
  expect(await looks(page)).toEqual([null, null, null]);
  await bar('lines round the cells').click();
  const round = (s: string) => [[{ t: s, l: s }, { t: s, r: s }], [{ l: s }, { r: s }], [{ b: s, l: s }, { r: s, b: s }]];
  expect(await looks(page)).toEqual(round('double'));
  await expect(bar('lines round the cells')).toHaveClass(/\bon\b/);
  // again: they stay; a style picked draws those lines in it, thin as lines usually are
  await bar('lines round the cells').click();
  expect(await looks(page)).toEqual(round('double'));
  await bar('dashed lines').click();
  expect(await looks(page)).toEqual(round('dashed'));
  await bar('thin lines').click();
  expect(await looks(page)).toEqual([null, null, null]);
  await bar('no line').click();
  expect(await looks(page)).toEqual(round('none'));
  // (no line: a faint guide on screen, nothing on paper)
  const style = () => page.locator('.block.tr').nth(0).locator('.td').first().evaluate((td) => getComputedStyle(td).borderTopStyle);
  expect(await style()).toBe('dotted');
  await page.evaluate(() => document.documentElement.classList.add('nx-print'));
  expect(await style()).toBe('hidden');
  await page.evaluate(() => document.documentElement.classList.remove('nx-print'));
  await bar('no lines round or between the cells').click();
  await page.locator('.tbar button[aria-label="cyan shading"]').click();
  expect((await looks(page))[1]).toEqual([{ t: 'none', r: 'none', b: 'none', l: 'none', bg: '#80deea' }, { t: 'none', r: 'none', b: 'none', l: 'none', bg: '#80deea' }]);
  expect(await page.locator('.block.tr').nth(1).locator('.td').first().getAttribute('style')).toContain('background-color');
  const tex = await page.evaluate(() => (window as any).__nx.tex() as string);
  expect(tex).toContain('\\cellcolor[HTML]{80DEEA}1');
  // one step to undo each
  await page.keyboard.press('Control+z');
  expect((await looks(page))[1]).toEqual([{ t: 'none', r: 'none', b: 'none', l: 'none' }, { t: 'none', r: 'none', b: 'none', l: 'none' }]);
  await page.keyboard.press('Escape');
  await expect(page.locator('.tbar')).toHaveCount(0);
  await expect(page.locator('.thandle')).toBeVisible();
});

test('lines in LaTeX: down the columns where every row has them, across as \\hline, \\cline and \\hhline', async ({ page }) => {
  await table(page);
  await ed(page, (e) => { e.anchor = { b: 1, o: 1 }; e.b = 3; e.o = 4; });
  await command(page, 'linesall');
  let tex = await page.evaluate(() => (window as any).__nx.tex() as string);
  expect(tex).toContain('\\begin{tabular}{|l| l|}');
  expect(tex.match(/\\noalign\{\\hrule height 0\.8pt\}/g)?.length).toBe(4);
  // a double line under "3" alone
  await ed(page, (e) => { e.anchor = null; e.b = 3; e.o = 1; });
  await command(page, 'linestyle'); // thick → double
  await command(page, 'linesbottom');
  tex = await page.evaluate(() => (window as any).__nx.tex() as string);
  expect(tex).toContain('\\hhline{=-}');
  expect(tex).toContain('\\usepackage{hhline}');
});

test('a table’s lines dragged: any column’s, the next column narrower as it widens; a row’s, taller; double-clicked, they fit again', async ({ page }) => {
  await table(page);
  const cell = (r: number, c: number) => page.locator('.block.tr').nth(r).locator(':scope > .td').nth(c);
  const widths = () => ed(page, (e) => e.doc.blocks[1].widths ?? null);
  const a = (await cell(2, 0).boundingBox())!, b = (await cell(2, 1).boundingBox())!;
  // the line between the columns, in the last row: 12px to the right
  await page.mouse.move(a.x + a.width, a.y + a.height / 2);
  await expect(page.locator('.page.colresize')).toHaveCount(1);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width + 12, a.y + a.height / 2, { steps: 3 });
  await page.mouse.up();
  const [w0, w1] = (await widths())!;
  expect(Math.abs(w0 - (a.width + 12))).toBeLessThan(2);
  expect(Math.abs(w1 - (b.width - 12))).toBeLessThan(2);
  // the line under the first row: 30px lower
  const r = (await cell(1, 0).boundingBox())!;
  await page.mouse.move(r.x + 10, r.y + r.height);
  await expect(page.locator('.page.rowresize')).toHaveCount(1);
  await page.mouse.down();
  await page.mouse.move(r.x + 10, r.y + r.height + 30, { steps: 3 });
  await page.mouse.up();
  expect(Math.abs((await ed(page, (e) => e.doc.blocks[2].height)) - (r.height + 30))).toBeLessThan(4);
  expect(Math.abs((await cell(1, 0).boundingBox())!.height - (r.height + 30))).toBeLessThan(4);
  // double-clicked: the row and the column fit their text
  const r2 = (await cell(1, 0).boundingBox())!;
  await page.mouse.dblclick(r2.x + 10, r2.y + r2.height);
  expect(await ed(page, (e) => e.doc.blocks[2].height ?? null)).toBeNull();
  const a2 = (await cell(2, 0).boundingBox())!;
  await page.mouse.dblclick(a2.x + a2.width, a2.y + a2.height / 2);
  expect((await widths())![0]).toBeNull();
  // keys: alt+→ a column wider, alt+shift+↓ a row taller
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('ArrowDown');
  const before = (await cell(0, 0).boundingBox())!.width;
  await page.keyboard.press('Alt+ArrowRight');
  expect((await cell(0, 0).boundingBox())!.width).toBeGreaterThan(before + 3);
  await page.keyboard.press('Alt+Shift+ArrowDown');
  expect(await ed(page, (e) => e.doc.blocks[1].height)).toBeGreaterThan(20);
});

/** Where the caret is against the cell it's in: '' when it's shown inside that cell. */
const caretInCell = (page: Page) =>
  page.evaluate(() => {
    const e = (window as any).__nx.ed;
    if (!e.tables.tableRow()) return '';
    const c = e.tables.cellAt(e.b, e.o);
    const td = document.querySelector(`[data-bid="${e.doc.blocks[e.b].id}"] > .td[data-c="${c}"]`);
    if (!e.caret) return `no caret at ${e.b}:${e.o}`;
    if (!td || getComputedStyle(td).display === 'none') return `in a cell a merge takes in, at ${e.b}:${e.o}`;
    const p = document.querySelector('.page')!.getBoundingClientRect(), r = td.getBoundingClientRect();
    const x = e.caret.r.x + p.left, y = e.caret.r.y + p.top;
    return x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1 ? '' : `outside its cell at ${e.b}:${e.o}`;
  });

test('the caret shows in its cell everywhere in a table with merges: at a merged cell’s end, by arrows, by tab', async ({ page }) => {
  await table(page);
  await command(page, 'addcolumn');
  // "a" and "b" merged across; "1" and "3" merged down
  await ed(page, (e) => { e.anchor = { b: 1, o: 1 }; e.b = 1; e.o = e.tables.cellSpans(1)[1][1]; });
  await command(page, 'mergecells');
  expect(await caretInCell(page)).toBe('');
  await ed(page, (e) => { e.anchor = { b: 2, o: 1 }; e.b = 3; e.o = 2; });
  await command(page, 'mergecells');
  expect(await caretInCell(page)).toBe('');
  expect(await looks(page)).toEqual([[{ span: 1 }], [{ down: 1 }], null]);
  const walk = async (key: string, n: number) => {
    const seen: string[] = [];
    for (let k = 0; k < n && (await ed(page, (e) => !!e.tables.tableRow())); k++) {
      seen.push(await caretInCell(page));
      await page.keyboard.press(key);
    }
    return seen.filter(Boolean);
  };
  await ed(page, (e) => { e.anchor = null; e.b = 1; e.o = 1; e.touch(); });
  expect(await walk('ArrowRight', 40)).toEqual([]);
  await page.keyboard.press('ArrowLeft');
  expect(await walk('ArrowLeft', 40)).toEqual([]);
  for (const c of [0, 1, 2]) {
    await page.evaluate((c) => { const e = (window as any).__nx.ed; e.anchor = null; e.goalX = null; e.b = 1; e.o = e.tables.cellSpans(1)[c][0]; e.touch(); }, c);
    expect(await walk('ArrowDown', 6)).toEqual([]);
  }
  await ed(page, (e) => { e.anchor = null; e.b = 1; e.o = 1; e.touch(); });
  expect(await walk('Tab', 6)).toEqual([]);
});

test('every row of a table is a line tall at least, even one a merge covers all of', async ({ page }) => {
  await table(page);
  await command(page, 'addcolumn');
  await ed(page, (e) => (e.b = 3));
  await command(page, 'addrow');
  // "1" and "3" merged down, and "4" with the cells beside and under it: row "3" has no cell of its own
  await ed(page, (e) => { e.anchor = { b: 2, o: 1 }; e.b = 3; e.o = 2; });
  await command(page, 'mergecells');
  await ed(page, (e) => { e.anchor = { b: 3, o: e.tables.cellSpans(3)[1][0] }; e.b = 4; e.o = e.tables.cellSpans(4)[2][1]; });
  await command(page, 'mergecells');
  const heights = await page.locator('.ntable tr').evaluateAll((rows) => rows.map((r) => r.getBoundingClientRect().height));
  expect(Math.min(...heights)).toBeGreaterThan(heights[0] - 3);
});

test('a column dragged narrower than its longest word, the next one wider; the last line no further than the page; zoomed, the line under the pointer', async ({ page }) => {
  await table(page);
  await page.keyboard.press('End');
  await type(page, 'supercalifragilistic');
  const cell = (r: number, c: number) => page.locator('.block.tr').nth(r).locator(':scope > .td').nth(c);
  const lineAt = async () => {
    const a = (await cell(2, 0).boundingBox())!;
    return { x: a.x + a.width, y: a.y + a.height / 2 };
  };
  const dragLine = async (from: { x: number; y: number }, dx: number) => {
    await page.mouse.move(from.x - 1, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 1 + dx, from.y, { steps: 4 });
    await page.mouse.up();
  };
  const tableBox = async () => (await page.locator('.ntable').boundingBox())!;
  const t0 = await tableBox(), l0 = await lineAt();
  await dragLine(l0, -60);
  expect(Math.abs((await lineAt()).x - (l0.x - 60))).toBeLessThan(3);
  // (the table as wide: the next column gave way)
  expect(Math.abs((await tableBox()).width - t0.width)).toBeLessThan(3);
  expect(await ed(page, (e) => e.doc.blocks[1].widths.every((w: number) => w > 0))).toBe(true);
  // the table's right edge, far right: no wider than the page
  const last = (await cell(2, 1).boundingBox())!;
  await dragLine({ x: last.x + last.width, y: last.y + last.height / 2 }, 3000);
  const inner = await page.locator('.page').evaluate((p) => {
    const r = p.getBoundingClientRect(), css = getComputedStyle(p);
    return r.left + parseFloat(css.paddingLeft) + p.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
  });
  const t1 = await tableBox();
  expect(t1.x + t1.width).toBeLessThan(inner + 3);
  expect(t1.x + t1.width).toBeGreaterThan(inner - 30);
  // zoomed: a line dragged stays under the pointer
  await ed(page, (e) => e.setZoom(1.5));
  await page.waitForTimeout(200);
  const l1 = await lineAt();
  await dragLine(l1, 30);
  expect(Math.abs((await lineAt()).x - (l1.x + 30))).toBeLessThan(3);
});

test('selecting cells shows the table bar, unless the setting is off', async ({ page }) => {
  await table(page);
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('.tbar')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.tbar')).toHaveCount(0);
  await page.evaluate(() => (window as any).__nx.ed.config.ui.tableBar = false);
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('.tbar')).toHaveCount(0);
});

test('in a long table the table bar stays in view, over the rows at the top of the window', async ({ page }) => {
  await type(page, 'Above');
  await page.keyboard.press('Enter');
  await paste(page, ['n\tsquare', ...Array.from({ length: 80 }, (_, i) => `${i + 1}\t${(i + 1) ** 2}`)].join('\n'));
  // cells selected far down: the table's top is out of view, and its bottom too
  await ed(page, (e) => {
    const h = e.doc.blocks.findIndex((x: any) => x.head);
    e.anchor = { b: h + 40, o: 1 };
    e.b = h + 41;
    e.o = 1;
    e.touch();
  });
  await page.evaluate(() => {
    const e = (window as any).__nx.ed, h = e.doc.blocks.findIndex((x: any) => x.head);
    (e.page as HTMLElement).querySelector(`[data-bid="${e.doc.blocks[h + 40].id}"]`)!.scrollIntoView({ block: 'center' });
  });
  await expect(page.locator('.tbar')).toBeVisible();
  const inView = () =>
    page.evaluate(() => {
      const r = document.querySelector('.tbar')!.getBoundingClientRect(), v = (window as any).__nx.ed.page.parentElement.getBoundingClientRect();
      return r.top >= v.top - 1 && r.bottom <= v.bottom + 1;
    });
  await expect.poll(inView).toBe(true);
  // scrolled on, it follows
  await page.mouse.move(400, 400);
  await page.mouse.wheel(0, 300);
  await expect.poll(inView).toBe(true);
});

test('a pen drags a table’s line too, even when the pen draws, and draws in the cells', async ({ page }) => {
  await table(page);
  await ed(page, (e) => e.updateConfig({ sketch: { ...e.config.sketch, penDraws: true } }));
  const cell = (r: number, c: number) => page.locator('.block.tr').nth(r).locator(':scope > .td').nth(c);
  const a = (await cell(2, 0).boundingBox())!;
  const pen = (pts: [number, number][]) =>
    page.evaluate((pts) => {
      const ev = (type: string, [x, y]: [number, number], buttons: number) =>
        (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent(type, { pointerType: 'pen', pointerId: 7, isPrimary: true, clientX: x, clientY: y, pressure: buttons ? 0.5 : 0, buttons, button: type === 'pointermove' ? -1 : 0, bubbles: true, cancelable: true, composed: true }));
      ev('pointerdown', pts[0], 1);
      for (const p of pts.slice(1)) ev('pointermove', p, 1);
      ev('pointerup', pts[pts.length - 1], 0);
    }, pts);
  const y = a.y + a.height / 2, x = a.x + a.width;
  await pen([[x, y], [x + 6, y], [x + 12, y]]);
  expect(Math.abs((await ed(page, (e) => e.doc.blocks[1].widths[0])) - (a.width + 12))).toBeLessThan(2);
  expect(await ed(page, (e) => (e.doc.ink ?? []).length)).toBe(0);
  // (in the middle of a cell, the pen draws)
  await pen([[a.x + 6, y], [a.x + 16, y + 3], [a.x + 26, y]]);
  await until(page, () => ((window as any).__nx.ed.doc.ink ?? []).length > 0);
});

test('pressing a table’s line, or wobbling it a pixel, changes nothing; dragged, the header’s words stay whole, at any zoom', async ({ page }) => {
  await command(page, 'table');
  const heights = () => page.evaluate(() => [...document.querySelectorAll('.ntable tr.tr')].map((x) => Math.round(x.getBoundingClientRect().height)));
  const widths = () => ed(page, (e) => e.doc.blocks.find((b: any) => b.head).widths ?? null);
  for (const z of [1, 1.25, 1.5, 1.75]) {
    await page.evaluate((z) => (window as any).__nx.ed.setZoom(z), z);
    await page.waitForTimeout(200);
    const before = await heights();
    const td = (await page.locator('.ntable tr.thead > .td').first().boundingBox())!;
    const x = td.x + td.width, y = td.y + td.height / 2;
    // pressed, wobbled and let go: the table as it was
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 1, y);
    await page.mouse.move(x - 1, y);
    expect(await heights()).toEqual(before);
    await page.mouse.up();
    expect(await widths()).toBeNull();
    // dragged wider (the next column too: shift), the header still one line
    await page.keyboard.down('Shift');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 20, y, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    expect(await heights()).toEqual(before);
    expect(await widths()).not.toBeNull();
    await page.keyboard.press('Control+z');
    expect(await widths()).toBeNull();
  }
});
