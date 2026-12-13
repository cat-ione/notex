// Notes on paper and the new note's setup: sheets with margins, headers and footers, columns,
// title blocks, an infinite canvas, what a note allows, presets, page setup and copy as.
import { test, expect, open, type, text, ed, until } from './helpers';
import { readPdf, readPdfText } from './pdfread';
import type { Page } from '@playwright/test';

/** The note's own settings set straight away (as page setup would). */
const setNote = (page: Page, s: Record<string, unknown>) =>
  page.evaluate((s) => {
    const e = (window as any).__nx.ed;
    for (const [k, v] of Object.entries(s)) e.setNoteSetting(k, v);
  }, s);

/** Paragraphs enough to fill a few sheets. */
async function fill(page: Page, n = 18) {
  await page.evaluate((n) => {
    const e = (window as any).__nx.ed;
    let k = 0;
    const para = (t: string) => ({ id: `fb${k}`, kind: 'p', items: [...t].map((ch) => ({ t: 'c', ch, id: `fc${k++}` })) });
    e.doc.blocks = [
      { ...para('# Linear maps'), kind: 'h1' },
      ...Array.from({ length: n }, (_, i) => para(`Paragraph ${i + 1}: words that go on long enough to wrap onto a second line of the page, and then a third one too.`)),
    ];
    e.derive(0, Infinity);
    e.touch();
  }, n);
  await page.waitForTimeout(400);
}

/** Each block's top and bottom on its sheet, and the sheet's text area (CSS px from the sheet's top). */
const onSheets = (page: Page) =>
  ed(page, (e) => {
    const g = e.sheets.geo, pitch = e.sheets.pitch, top = (e.page as HTMLElement).getBoundingClientRect().top;
    return [...(e.page as HTMLElement).querySelectorAll('.block')].map((b) => {
      const r = b.getBoundingClientRect(), y = r.top - top, k = Math.floor(y / pitch);
      return { sheet: k, top: y - k * pitch, bottom: r.bottom - top - k * pitch, from: g.top, to: g.h - g.bottom };
    });
  });

/** Make the PDF (the browser's way: a download). */
async function makePdf(page: Page) {
  await page.evaluate(() => {
    const make = URL.createObjectURL;
    URL.createObjectURL = (b: Blob | MediaSource) => (((window as any).__blob = b), make(b));
  });
  await page.evaluate(() => (window as any).__nx.ed.paper.exportPdf());
}

test.beforeEach(async ({ page }) => {
  await open(page);
});

test('ctrl+n asks what kind of note: a problem set on Letter paper with the name, title and date filled in', async ({ page }) => {
  await page.keyboard.press('Control+n');
  await expect(page.locator('[role=dialog][aria-label="new note"]')).toBeVisible();
  // typing finds a preset; enter picks it
  await page.keyboard.type('problem');
  await page.keyboard.press('Enter');
  await expect(page.locator('.preset.on')).toHaveText('problem set');
  await page.getByPlaceholder('author').fill('Ada Lovelace');
  await page.getByPlaceholder('optional').fill('Homework 3');
  await page.keyboard.press('Enter');
  await expect(page.locator('[role=dialog]')).toHaveCount(0);
  await type(page, 'Show the kernel is a subspace.');
  expect(await text(page)).toBe('# Homework 3\nShow the kernel is a subspace.');
  expect(await ed(page, (e) => [e.config.page.size, e.config.page.titleBlock, e.config.details.author])).toEqual(['Letter', 'left', 'Ada Lovelace']);
  await expect(page.locator('.tdetails')).toContainText('Ada Lovelace');
  await expect(page.locator('.block.h1.title')).toHaveCSS('text-align', 'center');
  // remembered for the next note: the preset, and the name
  await page.keyboard.press('Control+n');
  await expect(page.locator('.preset.on')).toHaveText('problem set');
  await expect(page.getByPlaceholder('author')).toHaveValue('Ada Lovelace');
  await page.keyboard.press('Escape');
  await expect(page.locator('[role=dialog]')).toHaveCount(0);
});

test('the setup asks only for the details a preset shows, and remembers them for that preset alone', async ({ page }) => {
  await page.keyboard.press('Control+n');
  await page.keyboard.type('problem');
  await page.keyboard.press('Enter');
  const asked = () => page.locator('.details input').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).placeholder));
  expect(await asked()).toEqual(['author', 'course', 'date']);
  await page.getByPlaceholder('course').fill('Linear algebra');
  await page.keyboard.press('Enter');
  await expect(page.locator('[role=dialog]')).toHaveCount(0);
  // an exam asks for less, and starts without the problem set's course
  await page.keyboard.press('Control+n');
  await page.locator('.preset[data-preset=exam]').click();
  expect(await asked()).toEqual(['course', 'date']);
  await expect(page.getByPlaceholder('course')).toHaveValue('');
  // a lecture shows none
  await page.locator('.preset[data-preset=lecture]').click();
  await expect(page.locator('.details')).toHaveCount(0);
  await page.locator('.preset[data-preset=problemset]').click();
  await expect(page.getByPlaceholder('course')).toHaveValue('Linear algebra');
  // the title's details can be chosen in more page settings
  await page.getByRole('button', { name: /more page settings/ }).click();
  await page.getByRole('checkbox', { name: 'instructor' }).check();
  expect(await asked()).toEqual(['author', 'course', 'instructor', 'date']);
});

test('the preview shows text only where typing is on: a canvas has some, a whiteboard and a sketchbook only strokes', async ({ page }) => {
  await page.keyboard.press('Control+n');
  const shown = async (name: string) => {
    await page.locator(`.preset[data-preset=${name}]`).click();
    return [await page.locator('.preview .txt').count(), await page.locator('.preview .ink').count()];
  };
  const [text] = await shown('canvas');
  expect(text).toBeGreaterThan(0);
  for (const name of ['whiteboard', 'sketchbook']) {
    const [t, ink] = await shown(name);
    expect([t, ink > 0], name).toEqual([0, true]);
  }
});

test('what’s typed straight after enter goes into the new note, not the setup closing', async ({ page }) => {
  await page.keyboard.press('Control+n');
  await page.keyboard.press('Enter');
  await page.keyboard.type('quick words');
  expect(await text(page)).toBe('quick words');
});

test('ctrl+n always shows the new-note window, even where an older version was set not to ask', async ({ page }) => {
  await page.evaluate(() => {
    const c = JSON.parse(localStorage.getItem('notex.config') ?? '{}');
    localStorage.setItem('notex.config', JSON.stringify({ ...c, newNote: { ask: false, preset: 'cheatsheet' } }));
  });
  await page.reload();
  await until(page, () => (window as any).__nx);
  await page.keyboard.press('Control+n');
  await expect(page.locator('[role=dialog][aria-label="new note"]')).toBeVisible();
  await expect(page.locator('.preset.on')).toHaveText('cheat sheet');
  expect(await ed(page, (e) => 'ask' in e.globalConfig.newNote)).toBe(false);
});

test('on paper, no block straddles a page break: each is within a sheet’s margins', async ({ page }) => {
  await setNote(page, { 'page.size': 'Letter' });
  await fill(page, 24);
  const blocks = await onSheets(page);
  expect(Math.max(...blocks.map((b) => b.sheet))).toBeGreaterThan(0);
  for (const b of blocks) {
    expect(b.top).toBeGreaterThanOrEqual(b.from - 1);
    expect(b.bottom).toBeLessThanOrEqual(b.to + 1);
  }
  await expect(page.locator('.sheet-bg')).toHaveCount(await ed(page, (e) => e.sheets.count));
});

test('on paper, a long table goes on over the next sheets between its rows, rows a merge joins kept together', async ({ page }) => {
  await setNote(page, { 'page.size': 'Letter' });
  await fill(page, 6);
  const tsv = ['n\tsquare', ...Array.from({ length: 60 }, (_, i) => `${i + 1}\t${(i + 1) ** 2}`)].join('\r\n');
  await page.evaluate((t) => {
    const e = (window as any).__nx.ed;
    e.b = e.doc.blocks.length - 1;
    e.o = e.doc.blocks[e.b].items.length;
    e.clipboard.paste({ clipboardData: { getData: (k: string) => (k === 'text/plain' ? t : ''), types: ['text/plain'], files: [] }, preventDefault() {} });
  }, tsv);
  // rows 30 to 33 joined by a merge down their first column
  await ed(page, (e) => {
    const h = e.doc.blocks.findIndex((x: any) => x.head);
    e.doc.blocks[h + 30].cells = [{ down: 3 }];
    e.touch();
  });
  await page.waitForTimeout(600);
  const blocks = await onSheets(page);
  expect(Math.max(...blocks.map((b) => b.sheet))).toBeGreaterThan(1);
  for (const b of blocks) {
    expect(b.top).toBeGreaterThanOrEqual(b.from - 1);
    expect(b.bottom).toBeLessThanOrEqual(b.to + 1);
  }
  const rows = await ed(page, (e) => {
    const h = e.doc.blocks.findIndex((x: any) => x.head), pitch = e.sheets.pitch, top = (e.page as HTMLElement).getBoundingClientRect().top;
    return [h + 30, h + 33].map((b) => Math.floor(((e.page as HTMLElement).querySelector(`[data-bid="${e.doc.blocks[b].id}"]`)!.getBoundingClientRect().top - top) / pitch));
  });
  expect(rows[0]).toBe(rows[1]);
});

test('the header and footer fill in their fields on each sheet, none on the first when asked', async ({ page }) => {
  await setNote(page, { 'page.size': 'A4', 'details.author': 'Ada', 'page.header.right': '{author} · {section}', 'page.footer.center': 'page {page} of {pages}', 'page.firstHeader': false });
  await fill(page, 24);
  const n = await ed(page, (e) => e.sheets.count);
  expect(n).toBeGreaterThan(1);
  await expect(page.locator('.pagehead[data-head="0"]')).toHaveCount(0);
  await expect(page.locator('.pagehead[data-head="1"] span').nth(2)).toHaveText('Ada · Linear maps');
  await expect(page.locator('.pagehead.foot[data-foot="1"] span').nth(1)).toHaveText(`page 2 of ${n}`);
});

test('headers show the ## and ### headings a page is in, and some pages set up in page setup have a header of their own', async ({ page }) => {
  await setNote(page, { 'page.size': 'A4', 'page.breakHeadings': true, 'page.header.left': '{section}', 'page.header.right': '{subsubsection}' });
  await page.keyboard.type('# One\nfirst\n## Sub\n### Deep\ntext\n# Two\n## Two sub\nmore\n# Three\nend');
  await expect.poll(() => ed(page, (e) => e.sheets.count)).toBe(3);
  await expect(page.locator('.pagehead[data-head="0"] span').nth(0)).toHaveText('One');
  await expect(page.locator('.pagehead[data-head="0"] span').nth(2)).toHaveText('Deep');
  await expect(page.locator('.pagehead[data-head="1"] span').nth(0)).toHaveText('Two');
  // the second page with a header of its own
  await type(page, String.fromCharCode(92) + 'pagesetup');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /more page settings/ }).click();
  await page.getByRole('button', { name: '+ another header and footer for some pages' }).click();
  await page.getByLabel('run 1 from page').fill('2');
  await page.getByLabel('run 1 from page').press('Tab');
  await page.getByLabel('run 1 to page').fill('2');
  await page.getByLabel('run 1 to page').press('Tab');
  await page.getByLabel('run 1 header left').fill('appendix: {subsection}');
  await page.getByRole('button', { name: 'apply' }).click();
  expect(await ed(page, (e) => e.config.page.ranges.map((r: any) => [r.from, r.to, r.header.left]))).toEqual([[2, 2, 'appendix: {subsection}']]);
  await expect(page.locator('.pagehead[data-head="1"] span').nth(0)).toHaveText('appendix: Two sub');
  await expect(page.locator('.pagehead[data-head="2"] span').nth(0)).toHaveText('Three');
  await expect(page.locator('.pagehead[data-head="0"] span').nth(0)).toHaveText('One');
});

test('a continuous page shows a line at each page break, as many as there are sheets after the first', async ({ page }) => {
  await setNote(page, { 'page.size': 'Letter', 'page.view': 'continuous' });
  await fill(page, 24);
  const n = await ed(page, (e) => e.sheets.count);
  await expect(page.locator('.pageline')).toHaveCount(n - 1);
  await expect(page.locator('.sheet-bg')).toHaveCount(0);
});

test('# headings can start each page, and a heading at a page’s foot goes over with what follows it', async ({ page }) => {
  await setNote(page, { 'page.size': 'Index card', 'page.breakHeadings': true });
  await page.keyboard.type('# One\nfirst card\n# Two\nsecond card\n# Three\nthird card');
  await page.waitForTimeout(300);
  const blocks = await onSheets(page);
  expect(blocks.map((b) => b.sheet)).toEqual([0, 0, 1, 1, 2, 2]);
});

test('in columns the text fills one column, then the next; a click in the second column puts the caret there', async ({ page }) => {
  await setNote(page, { 'page.size': 'Letter', 'page.landscape': true, 'page.columns': 3, fontSize: 12 });
  await fill(page, 30);
  const xs = await ed(page, (e) => [...(e.page as HTMLElement).querySelectorAll('.block')].map((b) => Math.round(b.getBoundingClientRect().left)));
  const columns = [...new Set(xs)].sort((a, b) => a - b);
  expect(columns.length).toBe(3);
  // the title goes across them all
  await expect(page.locator('.block.h1')).not.toHaveClass(/title/);
  const second = page.locator('.block').filter({ has: page.locator(`.ch`) }).nth(xs.findIndex((x) => x === columns[1]));
  await second.locator('.ch').nth(3).click();
  const b = await ed(page, (e) => e.b);
  expect(xs[b]).toBe(columns[1]);
});

test('a title on a page of its own: the rest starts on the second sheet', async ({ page }) => {
  await setNote(page, { 'page.size': 'A4', 'page.titleBlock': 'page', 'details.author': 'Ada Lovelace' });
  await fill(page, 3);
  const blocks = await onSheets(page);
  expect(blocks[0].sheet).toBe(0);
  expect(blocks[0].top).toBeGreaterThan(200);
  expect(blocks[1].sheet).toBe(1);
  await expect(page.locator('.tdetails')).toHaveText('Ada Lovelace');
});

test('a PDF of a note on paper has its sheets, at its paper size, with the header in its text', async ({ page }) => {
  await setNote(page, { 'page.size': 'Letter', 'page.header.left': 'Lecture notes' });
  await fill(page, 24);
  const sheets = await ed(page, (e) => e.sheets.count);
  await makePdf(page);
  const pages = await readPdf(page);
  expect(pages.length).toBe(sheets);
  // (points: 72 an inch)
  expect(pages[0].box.slice(2).map(Math.round)).toEqual([612, 792]);
  const words = await readPdfText(page);
  const head = words[1].text.find((t) => t.text.includes('Lecture notes'));
  expect(head).toBeTruthy();
  expect(head!.y).toBeLessThan(72);
  // the text within the margins
  const body = words[1].text.filter((t) => t.text.startsWith('Paragraph'));
  for (const t of body) expect(t.y).toBeGreaterThan(72 - 4), expect(t.y).toBeLessThan(792 - 72);
});

test('an infinite canvas scrolls a pane’s size past the text every way, till only a strip of the text is left in view', async ({ page }) => {
  await type(page, 'Some text.');
  await setNote(page, { 'page.size': 'canvas' });
  await page.waitForTimeout(300);
  const edges = (to: 'left' | 'right' | 'top' | 'bottom') =>
    page.evaluate((to) => {
      const sc = document.querySelector('.scroller') as HTMLElement;
      if (to === 'left') sc.scrollLeft = 0;
      if (to === 'right') sc.scrollLeft = sc.scrollWidth;
      if (to === 'top') sc.scrollTop = 0;
      if (to === 'bottom') sc.scrollTop = sc.scrollHeight;
      const v = sc.getBoundingClientRect(), t = document.querySelector('.block')!.getBoundingClientRect();
      // (how much of the text is in view, on the side it's left at)
      return { left: v.right - t.left, right: t.right - v.left, top: v.bottom - t.top, bottom: t.bottom - v.top }[to];
    }, to);
  for (const to of ['left', 'right', 'top', 'bottom'] as const) {
    const shown = await edges(to);
    expect(shown, to).toBeGreaterThan(20);
    expect(shown, to).toBeLessThan(90);
  }
});

test('a new note is called New and its preset till it has a heading, which names it then', async ({ page }) => {
  await page.keyboard.press('Control+n');
  await page.keyboard.type('lecture');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.locator('[role=dialog]')).toHaveCount(0);
  expect(await ed(page, (e) => [e.shownName, e.fileName])).toEqual(['New Lecture Notes', 'New Lecture Notes']);
  await expect.poll(() => page.title()).toContain('New Lecture Notes');
  await type(page, 'Limits');
  expect(await ed(page, (e) => e.shownName)).toBe('Limits');
});

test('a new note nothing is typed in yet is listed by its preset, not as untitled', async ({ page }) => {
  await page.keyboard.press('Control+n');
  await page.keyboard.type('exam');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.locator('[role=dialog]')).toHaveCount(0);
  await page.keyboard.press('Control+o');
  await expect(page.locator('.name.current')).toHaveText('New Exam');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+E');
  await expect(page.locator('.explorer .row.current .name')).toHaveText('New Exam');
});

test('a new note made while another new note is still unedited keeps that note, a blank one too', async ({ page }) => {
  const newExam = async () => {
    await page.keyboard.press('Control+n');
    await page.keyboard.type('exam');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(page.locator('[role=dialog]')).toHaveCount(0);
  };
  await newExam();
  await newExam();
  await page.keyboard.press('Control+Shift+E');
  await expect(page.locator('.explorer .row .name', { hasText: 'New Exam' })).toHaveCount(2);
  const blanks = page.locator('.explorer .row .name', { hasText: /^untitled$/ });
  await ed(page, (e) => e.files.createNote({}));
  await ed(page, (e) => e.files.createNote({}));
  await expect(blanks).toHaveCount(2);
});

test('an IEEE paper sets its headings in Times like its text, and a note can set them back in the code font', async ({ page }) => {
  await fromPreset(page, 'IEEE');
  await type(page, 'Title');
  const font = () => page.locator('.block.h1').first().evaluate((el) => getComputedStyle(el).fontFamily);
  expect(await font()).toContain('Times New Roman');
  await setNote(page, { 'fonts.heading': '' });
  await expect.poll(font).not.toContain('Times');
});

test('on an infinite canvas, a stroke drawn left of the text stays, and the canvas grows to hold it', async ({ page }) => {
  await type(page, 'Some text.');
  await setNote(page, { 'page.size': 'canvas' });
  await page.waitForTimeout(300);
  const r = await page.locator('.block').first().boundingBox();
  const at = { x: r!.x - 120, y: r!.y + 10 };
  await page.evaluate(([x, y]) => {
    const el = document.elementFromPoint(x, y)!;
    const ev = (t: string, px: number, py: number) => el.dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: px, clientY: py, pointerType: 'pen', pointerId: 3, isPrimary: true, buttons: t === 'pointerup' ? 0 : 1, pressure: 0.5 }));
    ev('pointerdown', x, y);
    for (let i = 1; i <= 12; i++) ev('pointermove', x - i * 12, y + i * 4);
    ev('pointerup', x - 144, y + 48);
  }, [at.x, at.y]);
  await expect.poll(() => ed(page, (e) => e.doc.ink?.length ?? 0)).toBe(1);
  // the text didn't move on screen
  const after = await page.locator('.block').first().boundingBox();
  expect(Math.abs(after!.x - r!.x)).toBeLessThan(2);
  // (and the middle button drags the view)
  const before = await page.evaluate(() => document.querySelector('.scroller')!.scrollLeft);
  await page.mouse.move(600, 500);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(700, 500, { steps: 4 });
  await page.mouse.up({ button: 'middle' });
  expect(await page.evaluate(() => document.querySelector('.scroller')!.scrollLeft)).toBeLessThan(before - 50);
});

test('a note with typing off says so and keeps its text; with drawing off, the pen doesn’t draw', async ({ page }) => {
  await type(page, 'kept');
  await setNote(page, { 'allow.typing': false, 'allow.drawing': false, 'allow.annotations': false });
  await type(page, 'xyz');
  await page.keyboard.press('Backspace');
  expect(await text(page)).toBe('kept');
  await expect.poll(() => ed(page, (e) => e.message)).toContain('typing is turned off');
  await page.keyboard.press('Control+Shift+d');
  expect(await ed(page, (e) => e.mode)).toBe('text');
  await ed(page, (e) => e.drawings.startArrow());
  expect(await ed(page, (e) => e.mode)).toBe('text');
});

/** A new note from a preset, found by typing in the setup. */
async function fromPreset(page: Page, find: string) {
  await page.keyboard.press('Control+n');
  await page.keyboard.type(find);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.locator('[role=dialog]')).toHaveCount(0);
}

/** The commands the palette lists with nothing typed (closed again). */
async function listed(page: Page): Promise<string[]> {
  await type(page, String.fromCharCode(92));
  const names = await ed(page, (e) => e.commands.paletteItems.map((i: { name: string }) => i.name));
  await page.keyboard.press('Escape');
  return names;
}

const NOTEBOOK = ['sketch', 'arrow', 'circle', 'link', 'todo', 'loadpdf'];

test('an essay leaves out the notebook tools: not in the palette or the toolbar, and named, they say they’re off', async ({ page }) => {
  await fromPreset(page, 'essay');
  const names = await listed(page);
  for (const n of NOTEBOOK) expect(names, n).not.toContain(n);
  expect(names).toContain('diagram');
  await expect(page.locator('.toolbar .b-pen')).toHaveCount(0);
  await expect(page.locator('.toolbar .b-draw')).toHaveCount(0);
  await expect(page.locator('.toolbar .b-math')).toHaveCount(1);
  await type(page, String.fromCharCode(92) + 'loadpdf');
  await page.keyboard.press('Enter');
  await expect.poll(() => ed(page, (e) => e.message)).toContain('PDF slides are turned off for this note');
  await page.keyboard.press('Control+d');
  expect(await ed(page, (e) => e.mode)).toBe('text');
  await expect.poll(() => ed(page, (e) => e.message)).toContain('annotations are turned off for this note');
});

test('in an essay, [[ lists no notes and [ ] stays as typed', async ({ page }) => {
  await fromPreset(page, 'essay');
  await type(page, '[[');
  expect(await ed(page, (e) => e.palette)).toBeNull();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await type(page, '[ ] read the chapter');
  expect(await text(page)).toBe('[ ] read the chapter');
  expect(await ed(page, (e) => e.blk.check)).toBeUndefined();
  await page.keyboard.press('Control+Enter');
  expect(await ed(page, (e) => e.blk.check)).toBeUndefined();
});

test('with drawing off, a diagram can still be put in and drawn in', async ({ page }) => {
  await fromPreset(page, 'essay');
  await type(page, String.fromCharCode(92) + 'diagram');
  await page.keyboard.press('Enter');
  expect(await ed(page, (e) => [e.mode, e.sketch.on?.kind])).toEqual(['sketch', 'block']);
});

test('page setup turns links back on for an essay, and ctrl+z turns them off again', async ({ page }) => {
  await fromPreset(page, 'essay');
  await type(page, String.fromCharCode(92) + 'pagesetup');
  await page.keyboard.press('Enter');
  await page.getByRole('checkbox', { name: 'note links' }).check();
  await page.getByRole('button', { name: 'apply' }).click();
  expect(await listed(page)).toContain('link');
  await page.keyboard.press('Control+z');
  expect(await listed(page)).not.toContain('link');
});

test('a blank note keeps every tool, and a note saved before these settings allows them', async ({ page }) => {
  const names = await listed(page);
  for (const n of NOTEBOOK) expect(names, n).toContain(n);
  await expect(page.locator('.toolbar .b-pen')).toHaveCount(1);
  await setNote(page, { 'allow.typing': true });
  expect(await ed(page, (e) => e.config.allow)).toEqual({ typing: true, drawing: true, annotations: true, links: true, checklists: true, pdfpages: true });
});

test('page setup changes the open note, and ctrl+z undoes it', async ({ page }) => {
  await type(page, 'hello');
  await type(page, String.fromCharCode(92) + 'pagesetup');
  await page.keyboard.press('Enter');
  await expect(page.locator('[role=dialog][aria-label="page setup"]')).toBeVisible();
  await page.getByRole('radio', { name: 'pages' }).click();
  await page.getByLabel('page size').selectOption('A5');
  await page.getByRole('button', { name: 'apply' }).click();
  expect(await ed(page, (e) => e.config.page.size)).toBe('A5');
  await page.keyboard.press('Control+z');
  expect(await ed(page, (e) => e.config.page.size)).toBe('screen');
  expect(await text(page)).toBe('hello');
});

test('copy as makes a new note with the text, set up another way, and leaves the note as it was', async ({ page }) => {
  await type(page, 'lecture text');
  await page.waitForTimeout(300);
  const was = await ed(page, (e) => e.file.id);
  await type(page, String.fromCharCode(92) + 'copyas');
  await page.keyboard.press('Enter');
  await page.locator('.preset[data-preset=report]').click();
  await page.getByRole('button', { name: 'create copy' }).click();
  await expect.poll(() => ed(page, (e) => e.file.id)).not.toBe(was);
  expect(await text(page)).toBe('lecture text');
  expect(await ed(page, (e) => [e.config.page.size, e.config.page.breakHeadings, e.file.name])).toEqual(['A4', true, 'lecture text (copy)']);
});

test('a preset of your own is saved from the setup, listed under your presets, and can be deleted', async ({ page }) => {
  await page.keyboard.press('Control+n');
  await page.getByRole('radio', { name: 'infinite canvas' }).click();
  await page.getByRole('button', { name: 'save as preset…' }).click();
  await page.getByLabel('preset name').fill('physics board');
  await page.keyboard.press('Enter');
  await expect(page.locator('.preset.on .label')).toHaveText('physics board');
  expect(await ed(page, (e) => e.globalConfig.presets['physics board'].settings.page.size)).toBe('canvas');
  await page.getByRole('button', { name: 'delete the preset physics board' }).click();
  await page.getByRole('button', { name: 'delete the preset physics board' }).click();
  await expect(page.locator('.preset', { hasText: 'physics board' })).toHaveCount(0);
});
