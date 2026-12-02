// PDFs: the note is laid out for paper first (its width, the PDF theme, page
// breaks that don't cut through a line or a formula), and put back afterwards.
import { test, expect, open, fresh, type, ed, text } from './helpers';
import type { Page } from '@playwright/test';

/** A long note: filler paragraphs, then the welcome note's drawings on later pages. */
async function longNote(page: Page) {
  await page.evaluate(() => {
    const e = (window as any).__nx.ed;
    let n = 0;
    const line = (t: string) => ({ id: 'f' + n++, kind: 'p', items: [...t].map((ch) => ({ t: 'c', ch, id: 'fc' + n++ })) });
    const filler = Array.from({ length: 30 }, (_, i) => line(`Filler paragraph ${i + 1}: ordinary lecture text, long enough to wrap onto a second line on paper.`));
    e.doc.blocks.splice(1, 0, ...filler);
    e.touch();
  });
  await page.waitForTimeout(400);
}

/** Where every block lies in the paper layout, and the page height (CSS px). */
function blocksOnPaper(page: Page) {
  return page.evaluate(() => {
    const e = (window as any).__nx.ed;
    const paper = e.config.pdf.paper === 'Letter' ? { h: 11 } : { h: 11.69 };
    const height = (paper.h - 2 * 0.7) * 96;
    const pg = document.querySelector('.page')!;
    const top = pg.getBoundingClientRect().top;
    const blocks = [...pg.children].filter((x) => x.classList.contains('block')).map((b) => {
      const r = b.getBoundingClientRect();
      return { top: r.top - top, bottom: r.bottom - top, tall: r.height > height };
    });
    return { height, blocks };
  });
}

test('laid out for paper: the PDF theme and the paper width, then back as it was', async ({ page }) => {
  await open(page);
  const before = await page.evaluate(() => ({ theme: document.documentElement.dataset.theme, w: document.querySelector('.page')!.getBoundingClientRect().width }));
  await page.evaluate(() => (window as any).__nx.ed.paper.beginPrint());
  const during = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    w: document.querySelector('.page')!.getBoundingClientRect().width,
    printing: document.documentElement.classList.contains('nx-print'),
  }));
  expect(during).toEqual({ theme: 'paper', w: Math.floor((8.27 - 1.4) * 96), printing: true });
  await expect(page.locator('.veil')).toBeVisible();
  await page.evaluate(() => (window as any).__nx.ed.paper.endPrint());
  const after = await page.evaluate(() => ({ theme: document.documentElement.dataset.theme, w: document.querySelector('.page')!.getBoundingClientRect().width }));
  expect(after).toEqual(before);
  await expect(page.locator('.veil')).toHaveCount(0);
  await expect(page.locator('.nx-page-push')).toHaveCount(0);
});

test('Letter paper and another theme, from the settings', async ({ page }) => {
  await open(page);
  await page.evaluate(() => (window as any).__nx.ed.updateConfig({ pdf: { theme: 'midnight', paper: 'Letter' } }));
  await page.evaluate(() => (window as any).__nx.ed.paper.beginPrint());
  const w = await page.evaluate(() => document.querySelector('.page')!.getBoundingClientRect().width);
  expect(w).toBe(Math.floor((8.5 - 1.4) * 96));
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('midnight');
  await page.evaluate(() => (window as any).__nx.ed.paper.endPrint());
});

test('no line or formula is cut by a page break', async ({ page }) => {
  await open(page);
  await longNote(page);
  await page.evaluate(() => (window as any).__nx.ed.paper.beginPrint());
  const { height, blocks } = await blocksOnPaper(page);
  const cut = blocks.filter((b) => !b.tall && Math.floor(b.top / height) !== Math.floor((b.bottom - 1) / height));
  expect(cut).toEqual([]);
  // and some did have to move to the next page
  expect(await page.locator('.nx-page-push').count()).toBeGreaterThan(0);
  await page.evaluate(() => (window as any).__nx.ed.paper.endPrint());
});

test('drawings stay on their words in the paper layout', async ({ page }) => {
  await open(page);
  await longNote(page);
  await page.evaluate(() => (window as any).__nx.ed.paper.beginPrint());
  const off = await ed(page, (e) => {
    const origin = e.page.getBoundingClientRect();
    const out: string[] = [];
    for (const a of e.doc.arrows) {
      const g = e.arrowGeos[a.id];
      const els = a.to.map((id: string) => document.querySelector(`[data-nx="${id}"]`)!.getBoundingClientRect());
      const left = Math.min(...els.map((r: DOMRect) => r.left)) - origin.left;
      const top = Math.min(...els.map((r: DOMRect) => r.top)) - origin.top;
      if (Math.abs(g.to.x - left) > 5 || Math.abs(g.to.y - top) > 5) out.push(a.label || a.id);
    }
    return out;
  });
  expect(off).toEqual([]);
  await page.evaluate(() => (window as any).__nx.ed.paper.endPrint());
});

test('a PDF comes out, several A4 pages long', async ({ page }) => {
  await open(page);
  await longNote(page);
  await page.evaluate(() => (window as any).__nx.ed.paper.beginPrint());
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  await page.evaluate(() => (window as any).__nx.ed.paper.endPrint());
  const s = pdf.toString('latin1');
  expect(s.startsWith('%PDF-')).toBe(true);
  const pages = s.match(/\/Type\s*\/Page[^s]/g)?.length ?? 0;
  expect(pages).toBeGreaterThanOrEqual(3);
  // A4: 595 × 842 points
  expect(s).toMatch(/\/MediaBox\s*\[\s*0 0 59[45]\.\d* 84[12]\.\d*\s*\]/);
});

test('ctrl+p saves the PDF (there is no printing), and puts the screen back after', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'a short note');
  await page.evaluate(() => {
    (window as any).__prints = 0;
    window.print = () => void (window as any).__prints++;
    delete (Window.prototype as any).showSaveFilePicker;
    delete (window as any).showSaveFilePicker;
  });
  const download = page.waitForEvent('download', { timeout: 60_000 });
  await page.keyboard.press('Control+p');
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
  expect(await page.evaluate(() => (window as any).__prints)).toBe(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('nx-print'))).toBe(false);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('midnight');
});

test('\\savepdf in the browser saves a PDF file (not the print dialog): every sheet a page of it', async ({ page }) => {
  // (a long note's PDF takes a while to draw)
  test.setTimeout(120_000);
  await open(page);
  await fresh(page);
  await longNote(page);
  await page.evaluate(() => {
    (window as any).__prints = 0;
    window.print = () => void (window as any).__prints++;
    delete (Window.prototype as any).showSaveFilePicker;
    delete (window as any).showSaveFilePicker;
    const make = URL.createObjectURL;
    URL.createObjectURL = (b: Blob | MediaSource) => (((window as any).__blob = b), make(b));
  });
  const download = page.waitForEvent('download', { timeout: 60_000 });
  await type(page, '\\savepdf');
  await page.keyboard.press('Enter');
  expect((await download).suggestedFilename()).toBe('untitled.pdf');
  const pdf: string = await page.evaluate(() => (window as any).__blob.text());
  expect(pdf.startsWith('%PDF-')).toBe(true);
  // (the 30 paragraphs: more than one sheet, each its own page)
  const pages = (pdf.match(/\/Type \/Page\b/g) ?? []).length;
  expect(pages).toBeGreaterThan(1);
  expect(await page.evaluate(() => (window as any).__prints)).toBe(0);
  await expect(page.locator('.nx-page-push')).toHaveCount(0);
});

test('the editing marks (caret, selection, markers) are not printed', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'some **bold** text');
  await page.keyboard.press('Shift+Home');
  await page.evaluate(() => (window as any).__nx.ed.paper.beginPrint());
  await page.emulateMedia({ media: 'print' });
  for (const sel of ['.caret', '.selrect', '.ch.mk']) {
    const shown = await page.locator(sel).evaluateAll((els) => els.filter((e) => getComputedStyle(e).display !== 'none').length);
    expect(shown, sel).toBe(0);
  }
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => (window as any).__nx.ed.paper.endPrint());
});

/** A new note of plain lines, a few sheets of them (quick to draw, even with other tests making PDFs). */
async function plainNote(page: Page, lines = 80) {
  await fresh(page);
  await page.evaluate((lines) => {
    const e = (window as any).__nx.ed;
    let n = 0;
    e.doc.blocks = Array.from({ length: lines }, (_, i) => ({ id: 'q' + i, kind: 'p', items: [...`Line ${i + 1} of a plain note.`].map((ch) => ({ t: 'c', ch, id: 'qc' + n++ })) }));
    e.touch();
  }, lines);
  await page.waitForTimeout(300);
}

/** Make the PDF the browser's way (a download), not waiting for it; the download, if any comes. */
async function startPdf(page: Page) {
  await page.evaluate(() => {
    delete (Window.prototype as any).showSaveFilePicker;
    delete (window as any).showSaveFilePicker;
  });
  const download = page.waitForEvent('download', { timeout: 200_000 }).catch(() => null);
  const made = page.evaluate(() => (window as any).__nx.ed.paper.exportPdf());
  return { download, made };
}

test('while the PDF is made, its sheets show as they are made: each one’s picture, and how many are done', async ({ page }) => {
  // (slow when other tests make PDFs at the same time)
  test.setTimeout(240_000);
  await open(page);
  await plainNote(page);
  // (the most sheets shown done, kept by the page: it's only a moment before it goes)
  await page.evaluate(() => {
    (window as any).__done = 0;
    new MutationObserver(() => {
      (window as any).__done = Math.max((window as any).__done, document.querySelectorAll('.making .sheet.done img').length);
    }).observe(document.body, { childList: true, subtree: true });
  });
  const { download, made } = await startPdf(page);
  await expect(page.locator('.making')).toBeVisible();
  // a panel, as settings is, in the screen's theme (midnight: dark), not the PDF's (paper: light)
  const panel = page.locator('.making .panel');
  await expect(panel).toBeVisible();
  // (its colour and width read together, in the page: no moment between for it to change)
  const { bg, width } = await panel.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor.match(/[\d.]+/g)!.slice(0, 3).map(Number), width: el.getBoundingClientRect().width }));
  expect(bg[0] + bg[1] + bg[2]).toBeLessThan(200);
  expect(width).toBeLessThan(page.viewportSize()!.width / 2);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('paper');
  // every sheet there from the start, filling in
  await expect.poll(() => page.locator('.making .sheet').count(), { timeout: 60_000 }).toBeGreaterThan(2);
  const count = await page.locator('.making .sheet').count();
  await expect(page.locator('.making .sheet.done img').first()).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('.making .count')).toContainText(`/ ${count} sheets`);
  await made;
  expect(await page.evaluate(() => (window as any).__done)).toBe(count);
  expect(await download).not.toBeNull();
  await expect(page.locator('.making')).toHaveCount(0);
});

test('esc stops making the PDF: no file, and the note as it was', async ({ page }) => {
  // (esc is heard after the sheets being drawn: slow when other tests make PDFs at the same time)
  test.setTimeout(240_000);
  await open(page);
  // (more sheets than are drawn at once: esc lands before the last)
  await plainNote(page, 250);
  const before = await text(page);
  const { download, made } = await startPdf(page);
  // (drawing sheets keeps the page busy: give it time to answer)
  await expect(page.locator('.making .sheet').first()).toBeVisible({ timeout: 60_000 });
  // (keys while it's made don't reach the note)
  await page.keyboard.type('xyz');
  await page.keyboard.press('Escape');
  await made;
  await expect(page.locator('.making')).toHaveCount(0);
  expect(await Promise.race([download, new Promise((r) => setTimeout(() => r('none'), 1500))])).toBe('none');
  expect(await page.evaluate(() => document.documentElement.classList.contains('nx-print'))).toBe(false);
  expect(await page.evaluate(() => (window as any).__nx.ed.message)).toContain('cancelled');
  expect(await text(page)).toBe(before);
});
