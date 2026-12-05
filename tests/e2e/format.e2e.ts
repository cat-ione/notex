// Formatting as in a word processor: the format menu (the toolbar's, and the right-click
// menu's), a paragraph's alignment, an image's and a table's place across the page.
import { test, expect, open, fresh, type, ed } from './helpers';
import type { Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

const B = String.fromCharCode(92);
/** A block's text-align, as the page shows it. */
const alignOf = (page: Page, n = 0) => page.locator('.page > .block').nth(n).evaluate((el) => getComputedStyle(el).textAlign);
/** Choose an entry of the menu that's open. */
const choose = (page: Page, name: string) => page.locator('.dmenu .opt', { hasText: new RegExp(`^${name}`) }).click();

/** A 40 × 20 PNG put in at the caret, as a paste or a drop would. */
async function image(page: Page) {
  await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 40, height: 20 });
    c.getContext('2d')!.fillRect(0, 0, 40, 20);
    const blob = await new Promise<Blob>((ok) => c.toBlob((b) => ok(b!), 'image/png'));
    await (window as any).__nx.ed.clipboard.insertImages([blob]);
  });
  await expect(page.locator('.figure img')).toHaveCount(1);
}

test('the toolbar’s format menu centres a paragraph, ticks the choice, and ctrl+z puts it back', async ({ page }) => {
  await type(page, 'a title in the middle');
  await page.locator('.toolbar .b-format').click();
  await expect(page.locator('.dmenu .opt', { hasText: 'bold' })).toBeVisible();
  await choose(page, 'centre');
  expect(await alignOf(page)).toBe('center');
  await page.locator('.toolbar .b-format').click();
  await expect(page.locator('.dmenu .opt', { hasText: /^centre/ }).locator('.on')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  expect(await alignOf(page)).toMatch(/^(left|start)$/);
});

test('the palette aligns every paragraph the selection touches, and justifies', async ({ page }) => {
  await type(page, 'one');
  await page.keyboard.press('Enter');
  await type(page, 'two');
  await page.keyboard.press('Shift+ArrowUp');
  await type(page, B + 'flushright');
  await page.keyboard.press('Enter');
  expect([await alignOf(page, 0), await alignOf(page, 1)]).toEqual(['right', 'right']);
  await page.keyboard.press('ArrowDown');
  await type(page, B + 'justify');
  await page.keyboard.press('Enter');
  expect(await ed(page, (e) => e.doc.blocks.map((b: any) => b.align))).toEqual(['right', 'justify']);
});

test('right-click, format: the format menu opens where the menu was', async ({ page }) => {
  await type(page, 'some words');
  const box = (await page.locator('.page > .block').first().boundingBox())!;
  await page.mouse.click(box.x + 20, box.y + box.height / 2, { button: 'right' });
  await choose(page, 'format');
  await expect(page.locator('.dmenu .opt', { hasText: /^align right/ })).toBeVisible();
  await choose(page, 'align right');
  expect(await alignOf(page)).toBe('right');
});

test('an image goes in the middle; the format menu puts it at the left, then the right', async ({ page }) => {
  await image(page);
  await page.keyboard.press('ArrowUp');
  expect(await ed(page, (e) => e.blk.kind)).toBe('img');
  const left = async () => {
    const [img, block] = await Promise.all([page.locator('.figure img').boundingBox(), page.locator('.block.img').boundingBox()]);
    return Math.round(img!.x - block!.x);
  };
  expect(await left()).toBeGreaterThan(50);
  await page.locator('.toolbar .b-format').click();
  await choose(page, 'image at the left');
  expect(await left()).toBe(0);
  await type(page, B + 'flushright');
  await page.keyboard.press('Enter');
  const [img, block] = await Promise.all([page.locator('.figure img').boundingBox(), page.locator('.block.img').boundingBox()]);
  expect(Math.round(block!.x + block!.width - img!.x - img!.width)).toBeLessThanOrEqual(1);
});

test('a table can be put in the middle of the page or at its right, its rows together', async ({ page }) => {
  await type(page, B + 'table');
  await page.keyboard.press('Enter');
  await type(page, 'a');
  const rows = page.locator('.block.tr');
  const pageBox = async () => {
    const p = (await page.locator('.page').boundingBox())!;
    const pad = await page.locator('.page').evaluate((el) => [parseFloat(getComputedStyle(el).paddingLeft), parseFloat(getComputedStyle(el).paddingRight)]);
    return { left: p.x + pad[0], right: p.x + p.width - pad[1] };
  };
  await type(page, B + 'tablecenter');
  await page.keyboard.press('Enter');
  const { left, right } = await pageBox();
  await expect.poll(async () => {
    const r = (await rows.first().boundingBox())!;
    return Math.round(r.x - left - (right - r.x - r.width));
  }).toBeLessThanOrEqual(2);
  const xs = await rows.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().x)));
  expect(new Set(xs).size).toBe(1);
  await page.locator('.toolbar .b-format').click();
  await choose(page, 'table at the right');
  await expect.poll(async () => {
    const r = (await rows.first().boundingBox())!;
    return Math.round(right - r.x - r.width);
  }).toBeLessThanOrEqual(1);
  // (typing in it still goes where the caret shows)
  await type(page, 'bc');
  expect(await ed(page, (e) => e.doc.blocks.find((b: any) => b.kind === 'tr').items.filter((i: any) => !i.cell).map((i: any) => i.ch).join(''))).toMatch(/^abc/);
});

test('tab indents a paragraph a step, shift+tab takes it back, and its text moves with it', async ({ page }) => {
  await type(page, 'an aside');
  const x = () => page.locator('.page > .block').first().locator('.ch').first().evaluate((el) => Math.round(el.getBoundingClientRect().x));
  const at = await x();
  await page.keyboard.press('Tab');
  expect(await ed(page, (e) => e.blk.indent)).toBe(1);
  expect(await x()).toBeGreaterThan(at + 10);
  await page.keyboard.press('Shift+Tab');
  expect(await ed(page, (e) => e.blk.indent)).toBeUndefined();
  expect(await x()).toBe(at);
});

test('space before steps through half a line, one and two, then back to the usual', async ({ page }) => {
  await type(page, 'one');
  await page.keyboard.press('Enter');
  await type(page, 'two');
  const pad = () => page.locator('.page > .block').nth(1).evaluate((el) => parseFloat(getComputedStyle(el).paddingTop));
  const lh = await page.locator('.page > .block').nth(1).evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
  const step = async () => {
    await page.locator('.toolbar .b-format').click();
    await page.locator('.dmenu .opt', { hasText: /^space before/ }).click();
  };
  await step();
  expect(Math.round(await pad())).toBe(Math.round(lh / 2));
  await step();
  expect(Math.round(await pad())).toBe(Math.round(lh));
  await page.locator('.toolbar .b-format').click();
  await expect(page.locator('.dmenu .opt', { hasText: /^space before: 1 line/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await step();
  await step();
  expect(await ed(page, (e) => e.blk.before)).toBeUndefined();
  expect(await pad()).toBe(0);
});
