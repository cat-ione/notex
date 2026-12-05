// PDFs: the note is laid out for paper first (as wide as the screen shows its text, the PDF
// theme, page breaks that don't cut through a line or a formula), and put back afterwards.
import { test, expect, open, fresh, type, ed, text } from './helpers';
import type { Page } from '@playwright/test';

/** A long note: filler paragraphs, then the welcome note's drawings on later pages. */
async function longNote(page: Page) {
  await page.evaluate(() => {
    const e = (window as any).__nx.ed;
    let n = 0;
    const line = (t: string) => ({ id: 'f' + n++, kind: 'p', items: [...t].map((ch) => ({ t: 'c', ch, id: 'fc' + n++ })) });
    const filler = Array.from({ length: 30 }, (_, i) => line(`Filler paragraph ${i + 1}: ordinary lecture text, long enough to wrap onto a second line on screen and on paper, which is laid out as wide as the screen.`));
    e.doc.blocks.splice(1, 0, ...filler);
    e.touch();
  });
  await page.waitForTimeout(400);
}

/** Where every block lies in the paper layout, and the page height (CSS px). */
function blocksOnPaper(page: Page) {
  return page.evaluate(() => {
    const e = (window as any).__nx.ed;
    const height = e.paper.sheetHeight();
    const pg = document.querySelector('.page')!;
    const top = pg.getBoundingClientRect().top;
    const blocks = [...pg.children].filter((x) => x.classList.contains('block')).map((b) => {
      const r = b.getBoundingClientRect();
      return { top: r.top - top, bottom: r.bottom - top, tall: r.height > height };
    });
    return { height, blocks };
  });
}

test('laid out for paper: the PDF theme and the text as wide as on screen, then back as it was', async ({ page }) => {
  await open(page);
  const before = await page.evaluate(() => ({ theme: document.documentElement.dataset.theme, w: document.querySelector('.page')!.getBoundingClientRect().width }));
  // (the text's width on screen: the page less its padding)
  const shown = before.w - 64;
  await page.evaluate(() => (window as any).__nx.ed.paper.beginPrint());
  const during = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    w: document.querySelector('.page')!.getBoundingClientRect().width,
    printing: document.documentElement.classList.contains('nx-print'),
  }));
  expect(during).toEqual({ theme: 'paper', w: shown, printing: true });
  await expect(page.locator('.veil')).toBeVisible();
  await page.evaluate(() => (window as any).__nx.ed.paper.endPrint());
  const after = await page.evaluate(() => ({ theme: document.documentElement.dataset.theme, w: document.querySelector('.page')!.getBoundingClientRect().width }));
  expect(after).toEqual(before);
  await expect(page.locator('.veil')).toHaveCount(0);
  await expect(page.locator('.nx-page-push')).toHaveCount(0);
});

test('Letter paper and another theme, from the settings: the page shrunk to fit its width', async ({ page }) => {
  await open(page);
  const a4 = await ed(page, (e) => e.paper.scale);
  await page.evaluate(() => (window as any).__nx.ed.updateConfig({ pdf: { theme: 'midnight', paper: 'Letter' } }));
  const { scale, width } = await ed(page, (e) => ({ scale: e.paper.scale, width: e.paper.width }));
  expect(scale).toBeCloseTo(((8.5 - 1.4) * 96) / width, 5);
  expect(scale).toBeGreaterThan(a4);
  await page.evaluate(() => (window as any).__nx.ed.paper.beginPrint());
  const w = await page.evaluate(() => document.querySelector('.page')!.getBoundingClientRect().width);
  expect(w).toBe(width);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('midnight');
  await page.evaluate(() => (window as any).__nx.ed.paper.endPrint());
});

test('every line breaks on paper where it does on screen, zoomed or not; a narrow page isn’t grown to fit', async ({ page }) => {
  await open(page);
  await longNote(page);
  // where each block's lines start (its first character on each line), as shown
  const lines = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.page > .block')].slice(0, 12).map((b) => {
        const tops: number[] = [];
        let n = 0;
        for (const c of b.querySelectorAll(':scope > .ch')) {
          const t = Math.round(c.getBoundingClientRect().top);
          if (!tops.length || t > tops[tops.length - 1] + 2) tops.push(t), n++;
        }
        return n;
      }),
    );
  for (const zoom of [1, 1.5]) {
    await page.evaluate((z) => (window as any).__nx.ed.setZoom(z), zoom);
    await page.waitForTimeout(300);
    const screen = await lines();
    await page.evaluate(() => (window as any).__nx.ed.paper.beginPrint());
    expect(await lines(), `zoom ${zoom}`).toEqual(screen);
    await page.evaluate(() => (window as any).__nx.ed.paper.endPrint());
  }
  await page.evaluate(() => (window as any).__nx.ed.setZoom(1));
  // a window narrower than the paper: the text as narrow, at its size
  await page.setViewportSize({ width: 500, height: 700 });
  await page.waitForTimeout(300);
  expect(await ed(page, (e) => e.paper.scale)).toBe(1);
  const screen = await lines();
  await page.evaluate(() => (window as any).__nx.ed.paper.beginPrint());
  expect(await lines()).toEqual(screen);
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
  // (how to save it asked first: enter saves)
  await expect(page.locator('[role=dialog][aria-label="save as PDF"]')).toBeVisible();
  await page.keyboard.press('Enter');
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
  expect(await page.evaluate(() => (window as any).__prints)).toBe(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('nx-print'))).toBe(false);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('midnight');
});

test('saving a PDF asks its theme, paper and margins, as they were the last time; esc closes it unsaved', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'a short note');
  await page.evaluate(() => {
    delete (Window.prototype as any).showSaveFilePicker;
    delete (window as any).showSaveFilePicker;
  });
  const dialog = page.locator('[role=dialog][aria-label="save as PDF"]');
  const values = () => dialog.locator('.row .value').allInnerTexts();
  await page.keyboard.press('Control+p');
  await expect(dialog).toBeVisible();
  expect(await values()).toEqual(['paper', 'A4', '0.7 in (1.8 cm)']);
  // ↓ → : Letter; ↓ → : a wider margin (and the text's size on paper said)
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  expect(await values()).toEqual(['paper', 'Letter', '0.8 in (2 cm)']);
  await expect(dialog.locator('.note')).toContainText('%');
  const download = page.waitForEvent('download', { timeout: 60_000 });
  await page.keyboard.press('Enter');
  await download;
  await expect(dialog).toHaveCount(0);
  expect(await ed(page, (e) => e.globalConfig.pdf)).toMatchObject({ paper: 'Letter', margin: 0.8 });
  await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('nx-print'))).toBe(false);
  // the next time: as chosen then; esc closes it, nothing saved, nothing typed
  let saved = 0;
  page.on('download', () => saved++);
  await page.keyboard.press('Control+p');
  expect(await values()).toEqual(['paper', 'Letter', '0.8 in (2 cm)']);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(saved).toBe(0);
  expect(await text(page)).toBe('a short note');
  // (and no PDF rows in the settings any more)
  await page.keyboard.press('Control+,');
  await expect(page.locator('[role=dialog][aria-label=settings]')).toBeVisible();
  await expect(page.locator('[role=dialog][aria-label=settings]').getByText('PDF', { exact: true })).toHaveCount(0);
});

test('esc while a PDF is made stops it at once, even while the page is being copied', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, '', { welcome: true });
  await longNote(page);
  await page.evaluate(() => {
    delete (Window.prototype as any).showSaveFilePicker;
    delete (window as any).showSaveFilePicker;
  });
  let saved = 0;
  page.on('download', () => saved++);
  await page.keyboard.press('Control+p');
  await page.keyboard.press('Enter');
  // (a moment in, the sheets not drawn yet: the page is being copied)
  await expect(page.locator('.making')).toBeVisible();
  await page.waitForTimeout(1500);
  expect(await page.locator('.making .sheet.done').count()).toBe(0);
  // (timed from the key sent to the screen's layout back and drawn, the frame after: the page's
  // clock as the time of day, to be read against the test's)
  await page.evaluate(() => {
    const w = window as any;
    new MutationObserver(() => {
      if (!w.__back && !document.documentElement.classList.contains('nx-print'))
        requestAnimationFrame(() => {
          const ch = new MessageChannel();
          ch.port1.onmessage = () => (w.__back ??= performance.timeOrigin + performance.now());
          ch.port2.postMessage(0);
        });
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  });
  const sent = Date.now();
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => (window as any).__back ?? 0), { timeout: 5000 }).toBeGreaterThan(0);
  // (a fraction of that alone; other tests making PDFs at once slow it: before, it waited for the
  // whole page to be copied, many seconds)
  expect(await page.evaluate(() => (window as any).__back) - sent).toBeLessThan(1500);
  await expect(page.locator('.making')).toHaveCount(0);
  expect(await ed(page, (e) => e.message)).toBe('PDF cancelled');
  // (and it doesn't go on to save it)
  await page.waitForTimeout(3000);
  expect(saved).toBe(0);
  expect(await page.evaluate(() => document.documentElement.classList.contains('nx-print'))).toBe(false);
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
  await page.keyboard.press('Enter');
  expect((await download).suggestedFilename()).toBe('Filler paragraph 1 ordinary lecture text, long enough to w….pdf');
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
  // (said at once; the PDF then winds down)
  await expect.poll(() => page.evaluate(() => (window as any).__nx.ed.message)).toContain('cancelled');
  await made;
  await expect(page.locator('.making')).toHaveCount(0);
  expect(await Promise.race([download, new Promise((r) => setTimeout(() => r('none'), 1500))])).toBe('none');
  expect(await page.evaluate(() => document.documentElement.classList.contains('nx-print'))).toBe(false);
  expect(await text(page)).toBe(before);
});

test('printed by the system (as Windows’ app does): every line on the sheet the layout put it on, as high up it as there', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, '', { welcome: true });
  // paragraphs of one, two and three lines (each starting P1q, P2q…), past a dozen sheets
  await page.evaluate(() => {
    const e = (window as any).__nx.ed;
    let n = 0;
    const filler = Array.from({ length: 90 }, (_, i) => {
      const t = `P${i + 1}q ordinary lecture text that goes on long enough to wrap onto another line or two, so that some of it falls across a page break. `.repeat(1 + (i % 3));
      return { id: `pb${i}`, kind: 'p', items: [...t].map((ch) => ({ t: 'c', ch, id: `pc${n++}` })) };
    });
    e.doc.blocks.splice(1, 0, ...filler);
    e.touch();
  });
  await page.waitForTimeout(500);
  const laid = await page.evaluate(() => {
    const e = (window as any).__nx.ed;
    e.paper.beginPrint(true);
    const pg = e.page as HTMLElement, top = pg.getBoundingClientRect().top;
    const at: Record<string, number> = {};
    for (const b of pg.querySelectorAll('.block')) {
      const m = /^P\d+q/.exec(b.textContent ?? '');
      if (m) at[m[0]] = b.querySelector('.ch')!.getBoundingClientRect().top - top;
    }
    return { h: e.paper.sheetHeight(), scale: e.paper.scale, at };
  });
  // (Playwright's PDF is Chromium's print, as the app's is)
  await page.emulateMedia({ media: 'print' });
  const pdf = await page.pdf({ width: '8.27in', height: '11.69in', margin: { top: '0.7in', bottom: '0.7in', left: '0.7in', right: '0.7in' }, scale: laid.scale, printBackground: true });
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => (window as any).__nx.ed.paper.endPrint());
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf) }).promise;
  expect(doc.numPages).toBeGreaterThan(12);
  // each paragraph's first line: on its sheet, as far down it (its baseline, less the line's top in the layout) as on the others
  const off: number[] = [];
  const wrong: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const pg = await doc.getPage(p);
    const vh = pg.getViewport({ scale: 1 }).height;
    const lines = new Map<number, string>();
    for (const it of (await pg.getTextContent()).items as { str: string; transform: number[] }[]) lines.set(it.transform[5], (lines.get(it.transform[5]) ?? '') + it.str);
    for (const [base, str] of lines) {
      const m = /^P\d+q/.exec(str);
      if (!m || laid.at[m[0]] === undefined) continue;
      const want = laid.at[m[0]], sheet = Math.floor(want / laid.h) + 1;
      if (sheet !== p) wrong.push(`${m[0]} on sheet ${p}, laid out on ${sheet}`);
      off.push(((vh - base - 0.7 * 72) * 96) / 72 / laid.scale - (want - (sheet - 1) * laid.h));
    }
  }
  expect(wrong).toEqual([]);
  expect(off.length).toBe(90);
  // (the same everywhere, to a pixel: no sheet creeping on the next)
  expect(Math.max(...off) - Math.min(...off)).toBeLessThan(1.5);
});
