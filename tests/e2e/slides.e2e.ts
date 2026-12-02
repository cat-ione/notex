// Lecture slides to write on: a PDF's pages put in a note, each a diagram with the page behind it
// (to draw on with the pen, highlighter and shapes), a line for notes after it.
import { test, expect, open, fresh, type, ed, saved } from './helpers';
import { jsPDF } from 'jspdf';
import type { Page } from '@playwright/test';

const B = String.fromCharCode(92);

/** A PDF of two slides, 400 × 300 points, as bytes. */
function twoSlides(): number[] {
  const d = new jsPDF({ unit: 'pt', format: [400, 300], orientation: 'landscape' });
  d.setFontSize(32);
  d.text('Slide one', 40, 80);
  d.addPage([400, 300], 'landscape');
  d.text('Slide two', 40, 80);
  return Array.from(new Uint8Array(d.output('arraybuffer')));
}

/** The next file picked (a file input's) is this one. */
async function willPick(page: Page, name: string, bytes: number[]) {
  await page.evaluate(
    ([name, bytes]) => {
      const click = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function (this: HTMLInputElement) {
        if (this.type !== 'file') return click.call(this);
        HTMLInputElement.prototype.click = click;
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array(bytes as number[])], name as string, { type: 'application/pdf' }));
        this.files = dt.files;
        this.dispatchEvent(new Event('change'));
      };
    },
    [name, bytes] as [string, number[]],
  );
}

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

test('\loadpdf puts a PDF’s pages in the note: each a slide to draw on, a line for notes after it, kept with the note', async ({ page }) => {
  await type(page, 'Lecture 3');
  await page.keyboard.press('Enter');
  await willPick(page, 'lecture.pdf', twoSlides());
  await type(page, B + 'loadpdf');
  await page.keyboard.press('Enter');
  await expect(page.locator('svg.canvas image.slide')).toHaveCount(2, { timeout: 20000 });
  const kinds = await ed(page, (e) => e.doc.blocks.map((b: any) => [b.kind, b.w ?? null, b.h ?? null, typeof b.src === 'string' && b.src.startsWith('data:image/jpeg')]));
  expect(kinds).toEqual([['p', null, null, false], ['diagram', 720, 540, true], ['p', null, null, false], ['diagram', 720, 540, true], ['p', null, null, false]]);
  // (the caret on the line after the first slide, to write notes)
  expect(await ed(page, (e) => e.b)).toBe(2);
  await type(page, 'the first slide says one');
  await saved(page);
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  await expect(page.locator('svg.canvas image.slide')).toHaveCount(2);
});

test('a slide is drawn on as a diagram is: a pen stroke on it stays with it', async ({ page }) => {
  await willPick(page, 'lecture.pdf', twoSlides());
  await type(page, B + 'loadpdf');
  await page.keyboard.press('Enter');
  await expect(page.locator('svg.canvas image.slide')).toHaveCount(2, { timeout: 20000 });
  const slide = (await page.locator('svg.canvas').first().boundingBox())!;
  // (a click into the slide: drawing on it, as on a diagram; the pen)
  await page.mouse.click(slide.x + 50, slide.y + 50);
  await expect.poll(() => ed(page, (e) => e.mode)).toBe('sketch');
  await page.keyboard.press('p');
  await page.mouse.move(slide.x + 60, slide.y + 60);
  await page.mouse.down();
  await page.mouse.move(slide.x + 200, slide.y + 120, { steps: 8 });
  await page.mouse.up();
  expect(await ed(page, (e) => e.doc.blocks.filter((b: any) => b.kind === 'diagram').map((b: any) => b.shapes.length))).toEqual([1, 0]);
});

