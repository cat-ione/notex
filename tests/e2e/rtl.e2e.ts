// Right-to-left text: a paragraph that starts in Hebrew or Arabic runs right to left, the caret
// and the arrow keys with it; a note can be set to run one way throughout.
import { test, expect, open, fresh, type as typeKeys, ed, text, rectOfText } from './helpers';
import type { Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

/**
 * Type `s` a key at a time, as a Hebrew or Arabic keyboard sends it: each letter a key of its own
 * (Playwright's typing puts in a letter a US keyboard hasn't without a key, and won't press one).
 */
const type = async (page: Page, s: string) => {
  for (const c of s)
    if (/[ -~]/.test(c)) await typeKeys(page, c);
    else
      await page.evaluate((key) => {
        const at = document.activeElement ?? document.body;
        for (const t of ['keydown', 'keyup']) at.dispatchEvent(new KeyboardEvent(t, { key, bubbles: true, cancelable: true }));
      }, c);
};

/** The caret comes to rest at `x` across the screen (it slides from place to place). */
const caretAt = (page: Page, x: number) =>
  expect.poll(async () => Math.abs((await page.locator('.caret').first().boundingBox())!.x - x), { timeout: 3000 }).toBeLessThan(3);
/** Where a character is on the screen (the `n`th of them in the note). */
const charBox = (page: Page, n: number) => page.locator('.page .ch').nth(n).boundingBox().then((b) => b!);

test('a paragraph typed in Hebrew runs right to left: at the right, the caret at the side the text runs to, and ← goes on through it', async ({ page }) => {
  await type(page, 'שלום עולם');
  expect(await text(page)).toBe('שלום עולם');
  const block = page.locator('.page > .block').first();
  await expect(block).toHaveAttribute('dir', 'rtl');
  // (its text against the right of the page)
  const [bb, first, last] = [(await block.boundingBox())!, await charBox(page, 0), await charBox(page, 8)];
  expect(first.x).toBeGreaterThan(last.x);
  expect(bb.x + bb.width - (first.x + first.width)).toBeLessThan(40);
  // the caret after the last letter: at its left
  await caretAt(page, last.x);
  // ← goes back through the text no more than → does in English: here to the start, where the caret is at the first letter's right
  await page.keyboard.press('Home');
  expect(await ed(page, (e) => e.o)).toBe(0);
  await caretAt(page, first.x + first.width);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  expect(await ed(page, (e) => e.o)).toBe(2);
  await page.keyboard.press('ArrowRight');
  expect(await ed(page, (e) => e.o)).toBe(1);
  // shift+← selects on through it
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  expect(await ed(page, (e) => e.doc.blocks[0].items.slice(e.selection.s.o, e.selection.e.o).map((i: any) => i.ch).join(''))).toBe('לום');
});

test('a click on a letter running right to left puts the caret at the side of it nearer the click', async ({ page }) => {
  await type(page, 'שלום עולם');
  const r = await rectOfText(page, 'עולם');
  // (the word's right edge is where it starts)
  await page.mouse.click(r.x + r.w - 1, r.cy);
  expect(await ed(page, (e) => e.o)).toBe(5);
  await page.mouse.click(r.x + 1, r.cy);
  expect(await ed(page, (e) => e.o)).toBe(9);
});

test('an English word in a Hebrew paragraph runs left to right inside it, and an empty line goes on the way of the one above', async ({ page }) => {
  await type(page, 'הפונקציה f היא');
  await page.keyboard.press('Enter');
  // (nothing typed yet: right to left, as the line above)
  await expect(page.locator('.page > .block').nth(1)).toHaveAttribute('dir', 'rtl');
  await type(page, 'Then the proof');
  await expect(page.locator('.page > .block').nth(1)).not.toHaveAttribute('dir', 'rtl');
  // (the English letter in it: left to right, the caret before it at its left)
  await page.keyboard.press('Control+Home');
  for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowLeft');
  expect(await ed(page, (e) => [e.b, e.o])).toEqual([0, 9]);
  const f = await charBox(page, 9);
  await caretAt(page, f.x);
  // (a letter typed at the very start decides which way the line runs)
  await page.keyboard.press('Home');
  await type(page, 'x');
  await expect(page.locator('.page > .block').first()).not.toHaveAttribute('dir', 'rtl');
});

test('a formula in a paragraph running right to left is still written left to right', async ({ page }) => {
  await type(page, 'אם ');
  await typeKeys(page, '$x+1');
  await page.keyboard.press('ArrowRight');
  await type(page, ' אז');
  expect(await text(page)).toBe('אם $x+1$ אז');
  await expect(page.locator('.page > .block').first()).toHaveAttribute('dir', 'rtl');
  const [x, one] = await page.evaluate(() => {
    const spans = [...document.querySelectorAll('.page .math .katex-html span')].filter((s) => !s.children.length);
    const at = (t: string) => spans.find((s) => s.textContent === t)!.getBoundingClientRect().left;
    return [at('x'), at('1')];
  });
  expect(x).toBeLessThan(one);
});

test('Arabic letters typed one by one join up as they do in a word', async ({ page }) => {
  await type(page, 'سلام');
  await expect(page.locator('.page > .block').first()).toHaveAttribute('dir', 'rtl');
  // (joined, the word is as wide as the same word written in one piece; letters on their own are wider)
  const [shown, whole] = await page.evaluate(() => {
    const chs = [...document.querySelectorAll('.page .ch')];
    const left = Math.min(...chs.map((c) => c.getBoundingClientRect().left)), right = Math.max(...chs.map((c) => c.getBoundingClientRect().right));
    const probe = Object.assign(document.createElement('span'), { textContent: 'سلام' });
    chs[0].parentElement!.append(probe);
    const w = probe.getBoundingClientRect().width;
    probe.remove();
    return [right - left, w];
  });
  expect(Math.abs(shown - whole)).toBeLessThan(1);
});

test('a list in Hebrew has its marker at the right, and a note set to run right to left has every paragraph so', async ({ page }) => {
  await type(page, '- פריט');
  const block = page.locator('.page > .block').first();
  await expect(block).toHaveAttribute('dir', 'rtl');
  // (the marker nearer the block's right than its left)
  const marker = await block.evaluate((el) => {
    const m = getComputedStyle(el, '::after');
    return { right: parseFloat(m.right), left: parseFloat(m.left) };
  });
  expect(marker.right).toBeLessThan(marker.left);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await type(page, 'Lemma 1');
  await expect(page.locator('.page > .block').last()).not.toHaveAttribute('dir', 'rtl');
  await ed(page, (e) => e.setNoteSetting('direction', 'rtl'));
  await expect(page.locator('.page > .block').last()).toHaveAttribute('dir', 'rtl');
});
