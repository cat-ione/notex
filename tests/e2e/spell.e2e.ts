// Spell check: words spelled wrong underlined once the caret has left them, suggestions on
// right-click, words added to the dictionary, F7 going from one mistake to the next; formulas,
// code and the words of mathematics left alone.
import { test, expect, open, fresh, type, text, ed, rectOfText, until } from './helpers';
import type { Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

/** How many underlines there are once the checker has answered. */
const marks = (page: Page) => page.locator('.spellbad');
/** The words underlined, read from the editor (block by block). */
const wrongWords = (page: Page) =>
  ed(page, (e) => e.doc.blocks.flatMap((_: unknown, b: number) => e.spell.wrong(b).map((w: { w: string }) => w.w)));

test('a word spelled wrong is underlined once the caret leaves it, a word spelled right is not', async ({ page }) => {
  await type(page, 'the theorm');
  // (the word being typed waits)
  await page.waitForTimeout(400);
  expect(await wrongWords(page)).toEqual([]);
  await type(page, ' holds');
  await expect.poll(() => wrongWords(page)).toEqual(['theorm']);
  await expect(marks(page)).toHaveCount(1);
  const r = await rectOfText(page, 'theorm');
  const m = await marks(page).first().boundingBox();
  expect(m!.x).toBeCloseTo(r.x, 0);
  expect(m!.width).toBeCloseTo(r.w, 0);
  // (under the word, not over the next line)
  expect(m!.y).toBeGreaterThan(r.y + r.h / 2);
  expect(m!.y).toBeLessThan(r.y + r.h + 4);
});

test('right-clicking a word spelled wrong offers what was meant, and choosing it puts it right', async ({ page }) => {
  await type(page, 'the theorm holds');
  await expect(marks(page)).toHaveCount(1);
  const r = await rectOfText(page, 'theorm');
  await page.mouse.click(r.cx, r.cy, { button: 'right' });
  await expect(page.locator('.dmenu')).toBeVisible();
  const opt = page.locator('.dmenu .opt', { hasText: /^theorem$/ });
  await expect(opt).toBeVisible();
  await expect(page.locator('.dmenu .opt').first()).toHaveText(/theor/);
  await opt.click();
  await expect.poll(() => text(page)).toBe('the theorem holds');
  await expect(marks(page)).toHaveCount(0);
  // (the letters that stayed are the same characters, so what's drawn on them stays)
  const ids = await rectOfText(page, 'theorem');
  expect(ids.ids[0]).toBe(r.ids[0]);
  expect(ids.ids.at(-1)).toBe(r.ids.at(-1));
  // one step to undo
  await page.keyboard.press('Control+z');
  await expect.poll(() => text(page)).toBe('the theorm holds');
});

test('a word added to the dictionary is no longer underlined, in this note or any other', async ({ page }) => {
  await type(page, 'the Grothendieck topology ');
  await expect.poll(() => wrongWords(page)).toEqual(['Grothendieck']);
  const r = await rectOfText(page, 'Grothendieck');
  await page.mouse.click(r.cx, r.cy, { button: 'right' });
  await page.locator('.dmenu .opt', { hasText: 'add “Grothendieck” to the dictionary' }).click();
  await expect(marks(page)).toHaveCount(0);
  expect(await ed(page, (e) => e.globalConfig.spell.words)).toEqual(['Grothendieck']);
  await fresh(page);
  await type(page, 'Grothendieck again ');
  await page.waitForTimeout(500);
  expect(await wrongWords(page)).toEqual([]);
});

test('F7 goes to the next mistake, selects it and offers suggestions', async ({ page }) => {
  await type(page, 'one teh');
  await page.keyboard.press('Enter');
  await type(page, 'two recieve three ');
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('F7');
  await expect(page.locator('.dmenu .opt', { hasText: /^the$/ })).toBeVisible();
  expect(await ed(page, (e) => [e.selection.s.b, e.selection.s.o, e.selection.e.o])).toEqual([0, 4, 7]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('F7');
  await expect(page.locator('.dmenu .opt', { hasText: /^receive$/ })).toBeVisible();
  expect(await ed(page, (e) => [e.selection.s.b, e.selection.s.o])).toEqual([1, 4]);
  // Enter takes the first suggestion
  await page.keyboard.press('Enter');
  await expect.poll(() => text(page)).toBe('one teh\ntwo receive three ');
});

test('formulas, code, links and the words of mathematics are not checked', async ({ page }) => {
  await type(page, 'an injective homomorphism of $xyzw');
  await page.keyboard.press('Escape');
  await type(page, ' and `fooo` with Lipschitz bounds ');
  await page.waitForTimeout(800);
  expect(await wrongWords(page)).toEqual([]);
  await expect(marks(page)).toHaveCount(0);
});

test('spell check turned off takes the underlines away, and turned on brings them back', async ({ page }) => {
  await type(page, 'teh end ');
  await expect(marks(page)).toHaveCount(1);
  await type(page, '\\spellcheck');
  await page.keyboard.press('Enter');
  await expect(marks(page)).toHaveCount(0);
  expect(await ed(page, (e) => e.globalConfig.spell.lang)).toBe('off');
  await type(page, '\\spellcheck');
  await page.keyboard.press('Enter');
  await expect(marks(page)).toHaveCount(1);
});

test('a note can be checked in British English', async ({ page }) => {
  await type(page, 'the colour and the color ');
  await expect.poll(() => wrongWords(page)).toEqual(['colour']);
  await ed(page, (e) => e.setNoteSetting('spell.lang', 'en-GB'));
  await until(page, () => (window as any).__nx.ed.spell.wrong(0).map((w: { w: string }) => w.w).join() === 'color');
});

test('a long press on a word spelled wrong puts its suggestions in the ring menu', async ({ page }) => {
  await type(page, 'the theorm holds');
  await expect(marks(page)).toHaveCount(1);
  const r = await rectOfText(page, 'theorm');
  // (a long press is a right-click from a touch screen)
  await page.evaluate(([x, y]) => document.elementFromPoint(x, y)!.dispatchEvent(new PointerEvent('contextmenu', { pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true })), [r.cx, r.cy]);
  const item = page.locator('.radial .item[aria-label="spelling"]');
  await expect(item).toBeVisible();
  await item.click();
  const fix = page.locator('.radial .item[aria-label="theorem"]');
  await expect(fix).toBeVisible();
  await fix.click();
  await expect.poll(() => text(page)).toBe('the theorem holds');
});
