// Bugs found in the review of 8 December 2026 (docs/review-2026-12-08.md): fixed
// since, and kept from coming back. (Ways to lose a note: dataloss.e2e.ts.)
import { test, expect, open, fresh, type, text, kinds, ed, saved, rectOfText, drag, until } from './helpers';
import type { Page } from '@playwright/test';

const B = String.fromCharCode(92);
const paste = (page: Page, t: string) =>
  page.evaluate((t) => (window as any).__nx.ed.clipboard.paste({ clipboardData: { getData: (k: string) => (k === 'text/plain' ? t : ''), types: ['text/plain'], files: [] }, preventDefault() {} }), t);
/** A note file someone sent, opened (as \importnotes or ctrl+o opens it). */
const openFile = (page: Page, file: object) =>
  page.evaluate(async (file) => {
    const e = (window as any).__nx.ed;
    const pick = HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click = function (this: HTMLInputElement) {
      HTMLInputElement.prototype.click = pick;
      const dt = new DataTransfer();
      dt.items.add(new File([JSON.stringify(file)], 'sent.ntx'));
      this.files = dt.files;
      this.dispatchEvent(new Event('change'));
    };
    await e.files.openFromDisk();
  }, file);
const reopened = async (page: Page) => {
  await page.reload();
  await until(page, () => (window as any).__nx);
  await page.waitForTimeout(300);
};

// ── notes from other people ──

test('S1 a note someone sent cannot run script through a 3D graph, with no WebGL', async ({ page }) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, k: string, ...a: any[]) {
      return /webgl/.test(k) ? null : (get as any).call(this, k, ...a);
    } as any;
  });
  await open(page);
  const opacity = '1"/><image href="x" onerror="window.__ran=1"/><path d="';
  await openFile(page, { format: 'notex', version: 3, arrows: [], blocks: [{ kind: 'diagram', content: [], h: 300, shapes: [{ id: 'g1', k: 'plot', x: 10, y: 10, w: 300, h: 260, label: 'z = x*y', opacity }] }] });
  await expect(page.locator('.plot.three')).toHaveCount(1);
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => (window as any).__ran)).toBeUndefined();
  // (nothing of it in the page at all: the security policy would stop the script anyway, so
  // this is what says the note was put right as it was read)
  expect(await page.evaluate(() => document.querySelectorAll('[onerror], image[href="x"]').length)).toBe(0);
});

test('S2 a note someone sent cannot restyle the app', async ({ page }) => {
  await open(page);
  await openFile(page, { format: 'notex', version: 3, arrows: [], blocks: [{ kind: 'p', content: ['hello'] }], settings: { fonts: { prose: 'x; } body { display: none } html:root[data-theme] { --q: 1' } } });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => getComputedStyle(document.body).display)).not.toBe('none');
});

test('S3 a formula KaTeX cannot read shows as text, not as HTML', async ({ page }) => {
  await open(page);
  await openFile(page, { format: 'notex', version: 3, arrows: [], blocks: [{ kind: 'p', content: [{ m: [{ k: 'sym', id: 'x1', v: B + 'htmlData{<u>ran</u>=1}{x}' }], id: 'm1' }] }] });
  await page.waitForTimeout(500);
  await expect(page.locator('.math')).toHaveCount(1);
  await expect(page.locator('.math u')).toHaveCount(0);
});

// ── undo and what's saved ──

test('U1 $ over selected text can be undone', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'hello world');
  await saved(page);
  await reopened(page);
  await page.keyboard.press('Control+a');
  await type(page, '$');
  await page.keyboard.press('Escape');
  for (let k = 0; k < 5; k++) await page.keyboard.press('Control+z');
  expect(await text(page)).toBe('hello world');
});

test('U2 a table column aligned from its second row or lower: undone, and kept after a reload', async ({ page }) => {
  await open(page);
  await fresh(page);
  await paste(page, '| a | b |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |');
  await saved(page);
  const aligns = () => ed(page, (e) => JSON.stringify(e.doc.blocks.find((b: any) => b.head).aligns));
  const row = await rectOfText(page, '4');
  await page.mouse.click(row.cx, row.cy);
  await type(page, B + 'aligncenter');
  await page.keyboard.press('Enter');
  await expect.poll(aligns).toContain('center');
  await page.waitForTimeout(900);
  await reopened(page);
  expect(await aligns()).toContain('center');
});

test('U3 lines pasted in the middle of a line are saved as they show', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'abcdef');
  await saved(page);
  for (let k = 0; k < 3; k++) await page.keyboard.press('ArrowLeft');
  await paste(page, 'xyz\none\ntwo\nthree');
  expect(await text(page)).toBe('abcxyz\none\ntwo\nthreedef');
  await page.waitForTimeout(900);
  await reopened(page);
  expect(await text(page)).toBe('abcxyz\none\ntwo\nthreedef');
});

test('U4 list items cut and pasted are still list items', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, '- one');
  await page.keyboard.press('Enter');
  await type(page, 'two');
  await page.keyboard.press('Enter');
  await type(page, 'three');
  expect(await kinds(page)).toEqual(['li', 'li', 'li']);
  await page.keyboard.press('Control+a');
  await page.evaluate(() => {
    const e = (window as any).__nx.ed;
    let t = '';
    e.clipboard.copy({ clipboardData: { setData: (k: string, v: string) => void (k === 'text/plain' && (t = v)) }, preventDefault() {} }, true);
    e.clipboard.paste({ clipboardData: { getData: (k: string) => (k === 'text/plain' ? t : ''), types: ['text/plain'], files: [] }, preventDefault() {} });
  });
  expect((await kinds(page)).filter((k) => k === 'li')).toHaveLength(3);
});

test('U5 undoing a new diagram gives the keys back to the text', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, B + 'diagram');
  await page.keyboard.press('Enter');
  await expect.poll(() => ed(page, (e) => e.mode)).toBe('sketch');
  await page.keyboard.press('Control+z');
  await type(page, 'hello');
  expect(await text(page)).toContain('hello');
});

test('U6 erasing a drawing on the note is saved, however long the eraser is held', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'text');
  await page.keyboard.press('Control+Shift+D');
  const at = (await page.locator('.page').first().boundingBox())!;
  const stroke = async (y: number) => {
    await page.mouse.move(at.x + 100, at.y + y);
    await page.mouse.down();
    for (let k = 1; k <= 12; k++) await page.mouse.move(at.x + 100 + k * 12, at.y + y + (k % 2 ? 14 : 0));
    await page.mouse.up();
  };
  await page.evaluate(() => ((window as any).__nx.ed.sketch.tool = 'pen'));
  await stroke(160);
  await stroke(260);
  await expect.poll(() => ed(page, (e) => e.doc.ink?.length)).toBe(2);
  await saved(page);
  await page.evaluate(() => ((window as any).__nx.ed.sketch.tool = 'eraser'));
  await page.mouse.move(at.x + 148, at.y + 150);
  await page.mouse.down();
  for (let k = 0; k <= 12; k++) await page.mouse.move(at.x + 148, at.y + 150 + k * 3);
  await expect.poll(() => ed(page, (e) => e.doc.ink?.length ?? 0)).toBe(1);
  await page.waitForTimeout(900);
  for (let k = 0; k <= 30; k++) await page.mouse.move(at.x + 148, at.y + 190 + k * 4);
  await page.mouse.up();
  await expect.poll(() => ed(page, (e) => e.doc.ink?.length ?? 0)).toBe(0);
  await page.waitForTimeout(900);
  await reopened(page);
  expect(await ed(page, (e) => e.doc.ink?.length ?? 0)).toBe(0);
});

test('U7 another note opened while a drawing’s note is being typed: what’s typed next is saved', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'other');
  await saved(page);
  const other = await ed(page, (e) => e.file.id);
  await fresh(page);
  await type(page, 'the start leads to the end');
  const a = await rectOfText(page, 'start'), b = await rectOfText(page, 'end');
  await drag(page, { x: a.cx, y: a.cy }, { x: b.cx, y: b.cy }, ['Alt']);
  await page.keyboard.press('l');
  await type(page, 'why');
  await page.evaluate((id) => (window as any).__nx.ed.files.openKept(id), other);
  await expect.poll(() => text(page)).toBe('other');
  await type(page, 'xyz');
  await page.waitForTimeout(1200);
  const shown = await text(page);
  await reopened(page);
  expect(shown).toContain('xyz');
  expect(await text(page)).toBe(shown);
});

test('U7b the note being typed on a drawing is kept, with the note, when another note is opened', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'other');
  await saved(page);
  const other = await ed(page, (e) => e.file.id);
  await fresh(page);
  await type(page, 'the start leads to the end');
  const first = await ed(page, (e) => e.file.id);
  const a = await rectOfText(page, 'start'), b = await rectOfText(page, 'end');
  await drag(page, { x: a.cx, y: a.cy }, { x: b.cx, y: b.cy }, ['Alt']);
  await page.keyboard.press('l');
  await type(page, 'why');
  await page.evaluate((id) => (window as any).__nx.ed.files.openKept(id), other);
  await expect.poll(() => text(page)).toBe('other');
  await page.evaluate((id) => (window as any).__nx.ed.files.openKept(id), first);
  await expect.poll(() => text(page)).toBe('the start leads to the end');
  expect(await ed(page, (e) => e.doc.arrows.map((x: any) => x.label))).toEqual(['why']);
});

test('U8 a duplicate’s caret in a fraction the other pane deleted: typing goes on', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, '$a/b');
  await page.evaluate(() => (window as any).__nx.ws.duplicate());
  await page.evaluate(() => {
    const ws = (window as any).__nx.ws, [one, two] = ws.editors;
    ws.activate(ws.panes[0].id);
    one.touch();
    // (the other view: the formula emptied, as backspace over all of it does)
    const it = two.doc.blocks[0].items[0];
    two.checkpoint();
    it.root.splice(0, it.root.length);
    two.touch();
  });
  expect(await ed(page, (e) => e.mode)).toBe('math');
  await type(page, 'x');
  expect(await ed(page, (e) => e.doc.blocks[0].items[0].root.length)).toBeGreaterThan(0);
});

test('U9 references follow when the numbering for all notes changes', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, '# One');
  await page.keyboard.press('Enter');
  await type(page, '$$x=1');
  await type(page, B + 'number');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await type(page, 'see ' + B + 'ref');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  const shown = () => page.locator('.nx-ref').first().innerText();
  const number = () => page.locator('.eqn').first().innerText();
  await expect.poll(shown).toBe(await number());
  await page.evaluate(() => (window as any).__nx.ed.updateConfig({ numbering: 'heading' }));
  await expect.poll(number).toContain('1.1');
  await page.waitForTimeout(300);
  expect(await shown()).toBe(await number());
});

// ── the rest ──

test('P1 the status bar stops counting words while nothing changes', async ({ page }) => {
  await open(page);
  await fresh(page);
  await page.waitForTimeout(500);
  const n = await page.evaluate(async () => {
    const set = window.setTimeout;
    let n = 0;
    (window as any).setTimeout = (f: any, ms: any, ...a: any[]) => (n++, set(f, ms, ...a));
    await new Promise((r) => set(r, 1500));
    (window as any).setTimeout = set;
    return n;
  });
  expect(n).toBeLessThan(20);
});

test('P2 the explorer opened with the toolbar’s button leaves the keys in the note', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'a');
  await page.keyboard.press('Control+Shift+E');
  await expect(page.locator('.explorer')).toBeVisible();
  await page.keyboard.press('Control+Shift+E');
  await expect(page.locator('.explorer')).toHaveCount(0);
  await page.locator('.toolbar .b-explorer').click();
  await expect(page.locator('.explorer')).toBeVisible();
  await type(page, 'b');
  expect(await text(page)).toBe('ab');
});

test('A1 Enter on a dialog’s close button closes it (the note’s history: it doesn’t restore a version)', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'first');
  await saved(page);
  await page.evaluate(() => (window as any).__nx.ed.history.keep(false));
  await type(page, ' second');
  await saved(page);
  await page.evaluate(() => (window as any).__nx.ed.history.show());
  await expect(page.locator('[role=dialog]')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.locator('[role=dialog] button', { hasText: 'close' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[role=dialog]')).toHaveCount(0);
  expect(await text(page)).toBe('first second');
});

test('A2 Enter on the PDF dialog’s cancel button cancels it, instead of saving the PDF', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'some text');
  await page.evaluate(() => (window as any).__nx.ed.paper.askPdf());
  const dialog = page.locator('[role=dialog][aria-label="save as PDF"]');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Shift');
  await dialog.locator('button', { hasText: 'cancel' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => { const p = (window as any).__nx.ed.paper; return [p.printing, !!p.pdfMaking]; })).toEqual([false, false]);
});

test('A3 Enter on a note’s rename button in the list of notes renames it, instead of opening the note picked', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'note A');
  await saved(page);
  await ed(page, (e) => e.files.newNote(undefined, false));
  await type(page, 'note B');
  await saved(page);
  const here = await ed(page, (e) => e.file.id);
  await page.keyboard.press('Control+o');
  const dialog = page.locator('[role=dialog][aria-label="recent notes"]');
  await expect(dialog).toBeVisible();
  // (the other note picked, then the keys on a rename button)
  await page.keyboard.press('ArrowDown');
  await dialog.locator('button[aria-label=rename]').first().focus();
  await page.keyboard.press('Enter');
  await expect(dialog.locator('input').nth(1)).toBeVisible();
  expect(await ed(page, (e) => e.file.id)).toBe(here);
});
