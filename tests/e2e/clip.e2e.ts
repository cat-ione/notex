// Copy, cut and paste of whole lines inside notex: what their text can't say comes with them.
import { test, expect, open, fresh, type, ed, text } from './helpers';
import type { Page } from '@playwright/test';

const B = String.fromCharCode(92);

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

/** Cut or copy what's selected, kept as the page's clipboard (the real one isn't the tests' to use). */
const take = (page: Page, cut: boolean) =>
  page.evaluate((cut) => {
    (window as any).__clip = '';
    (window as any).__nx.ed.clipboard.copy({ clipboardData: { setData: (k: string, v: string) => void (k === 'text/plain' && ((window as any).__clip = v)) }, preventDefault() {} }, cut);
  }, cut);
const paste = (page: Page) =>
  page.evaluate(() => (window as any).__nx.ws.ed.clipboard.paste({ clipboardData: { getData: (k: string) => (k === 'text/plain' ? (window as any).__clip : ''), types: ['text/plain'], files: [] }, preventDefault() {} }));
const lines = (page: Page) => ed(page, (e) => e.doc.blocks.map((b: any) => [b.kind, b.items.map((i: any) => i.ch ?? '$').join(''), b.check ?? null, b.box?.k ?? null]));

test('lines cut and pasted further down are the same list items, ticks and all, and the line after them stays as it was', async ({ page }) => {
  await type(page, '- one\ntwo\n\nafter\nend');
  await ed(page, (e) => { e.doc.blocks[0].check = true; e.forgetBlock(e.doc.blocks[0]); });
  expect((await lines(page)).map((l: any) => l[0])).toEqual(['li', 'li', 'p', 'p']);
  await page.keyboard.press('Control+Home');
  for (let k = 0; k < 2; k++) await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+Home');
  await take(page, true);
  expect(await lines(page)).toEqual([['p', 'after', null, null], ['p', 'end', null, null]]);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Home');
  await paste(page);
  expect(await lines(page)).toEqual([['p', 'after', null, null], ['li', 'one', true, null], ['li', 'two', null, null], ['p', 'end', null, null]]);
  await page.keyboard.press('Control+z');
  expect(await text(page)).toBe('after\nend');
});

test('a diagram cut with the lines round it comes back with its drawing, and can be pasted twice', async ({ page }) => {
  await type(page, 'above\n');
  await type(page, B + 'diagram');
  await page.keyboard.press('Enter');
  await ed(page, (e) => {
    const d = e.doc.blocks.find((b: any) => b.kind === 'diagram');
    d.shapes = [{ id: 'shape1', k: 'rect', x: 10, y: 10, w: 80, h: 40 }];
    e.forgetBlock(d);
  });
  await page.keyboard.press('Escape');
  await ed(page, (e) => void (e.selectAll(), e.touch()));
  await take(page, true);
  expect((await lines(page)).some((l: any) => l[0] === 'diagram')).toBe(false);
  await paste(page);
  await paste(page);
  const got = await ed(page, (e) => e.doc.blocks.filter((b: any) => b.kind === 'diagram').map((b: any) => ({ id: b.id, n: b.shapes.length })));
  expect(got.map((d: any) => d.n)).toEqual([1, 1]);
  expect(got[0].id).not.toBe(got[1].id);
  const ids = await ed(page, (e) => e.doc.blocks.flatMap((b: any) => [b.id, ...b.items.map((i: any) => i.id)]));
  expect(new Set(ids).size).toBe(ids.length);
});

test('what’s drawn on lines that are cut is on them again once they’re pasted', async ({ page }) => {
  await type(page, 'first\nsecond\nthird\nfourth');
  await ed(page, (e) => {
    e.doc.ink = [{ id: 'ink1', k: 'ink', pts: [0, 0, 5, 20, 20, 5], at: e.doc.blocks[2].id }];
    e.doc = e.doc;
    e.touch();
  });
  const on = () => ed(page, (e) => e.doc.blocks.find((b: any) => b.id === e.doc.ink[0].at)?.items.map((i: any) => i.ch).join(''));
  await ed(page, (e) => void ((e.anchor = { b: 1, o: 0 }), (e.b = 3), (e.o = 0), e.touch()));
  await take(page, true);
  expect(await on()).not.toBe('third');
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await paste(page);
  expect(await text(page)).toBe('first\nfourth\nsecond\nthird\n');
  expect(await on()).toBe('third');
});

test('lines copied in one pane and pasted in another note keep what they are', async ({ page }) => {
  await type(page, '- one\ntwo');
  await ed(page, (e) => void (e.selectAll(), e.touch()));
  await take(page, false);
  await page.evaluate(() => void (window as any).__nx.ws.newNotePane());
  await expect(page.locator('.pane')).toHaveCount(2);
  await paste(page);
  expect(await page.evaluate(() => (window as any).__nx.ws.ed.doc.blocks.map((b: any) => b.kind))).toEqual(['li', 'li']);
});

test('display formulas pasted from elsewhere into a list item stay in it', async ({ page }) => {
  await type(page, '- one\n');
  expect((await lines(page)).map((l: any) => l[0])).toEqual(['li', 'li']);
  await page.evaluate(() => ((window as any).__clip = '$$a+b$$\n$$c+d$$'));
  await paste(page);
  expect((await lines(page)).map((l: any) => l[0])).toEqual(['li', 'li', 'li']);
  expect(await ed(page, (e) => e.doc.blocks.slice(1).map((b: any) => [!!b.more, b.items.length]))).toEqual([[false, 1], [true, 1]]);
});

test('display formulas pasted after a list item’s text go on in it', async ({ page }) => {
  await type(page, '- one ');
  await page.evaluate(() => ((window as any).__clip = '$$a+b$$\n$$c+d$$'));
  await paste(page);
  expect((await lines(page)).map((l: any) => l[0])).toEqual(['li', 'li']);
  expect(await ed(page, (e) => e.doc.blocks.map((b: any) => !!b.more))).toEqual([false, true]);
});

test('lines of display formulas copied in notex and pasted into a list item stay in it', async ({ page }) => {
  await page.evaluate(() => ((window as any).__clip = '$$a+b$$\n$$c+d$$'));
  await paste(page);
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Shift+Control+End');
  await take(page, false);
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await type(page, '- one\n');
  await paste(page);
  expect((await lines(page)).map((l: any) => l[0])).toEqual(['p', 'p', 'li', 'li', 'li']);
  expect(await ed(page, (e) => e.doc.blocks.slice(3).map((b: any) => !!b.more))).toEqual([false, true]);
});
