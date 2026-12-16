// The scratchpad (alt+s): a note of its own over the window, kept till it's cleared, and not one
// of your notes.
import { test, expect, open, fresh, type, text, ed, saved, until } from './helpers';
import type { Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

const pad = (page: Page) => page.locator('.scrim .pad');
const padText = (page: Page) => page.evaluate(() => (window as any).__nx.ws.scratch.doc.blocks.map((b: any) => b.items.map((i: any) => i.ch ?? '$').join('')).join('\n'));

test('alt+s opens the scratchpad over the note; what’s typed goes into it, and the note stays as it was', async ({ page }) => {
  await type(page, 'my note');
  await page.keyboard.press('Alt+s');
  await expect(pad(page)).toBeVisible();
  await type(page, 'worked out on the side');
  expect(await padText(page)).toBe('worked out on the side');
  expect(await text(page)).toBe('my note');
  // (esc closes it, and the keys are the note's again)
  await page.keyboard.press('Escape');
  await expect(pad(page)).toBeHidden();
  await type(page, '!');
  expect(await text(page)).toBe('my note!');
});

test('the scratchpad opened again shows what was left in it, after a reload too, till it’s cleared', async ({ page }) => {
  await page.keyboard.press('Alt+s');
  await type(page, 'working');
  await page.keyboard.press('Alt+s');
  await expect(pad(page)).toBeHidden();
  await page.keyboard.press('Alt+s');
  expect(await padText(page)).toBe('working');
  await page.keyboard.press('Alt+s');
  await saved(page);
  await page.reload();
  await until(page, () => (window as any).__nx?.ws?.ed?.page);
  await page.keyboard.press('Alt+s');
  await expect(pad(page)).toBeVisible();
  expect(await padText(page)).toBe('working');
  // cleared: empty, and ctrl+z brings it back
  await pad(page).getByRole('button', { name: 'clear' }).click();
  expect(await padText(page)).toBe('');
  await page.keyboard.press('Control+z');
  expect(await padText(page)).toBe('working');
  await pad(page).getByRole('button', { name: 'clear' }).click();
  await pad(page).getByRole('button', { name: 'close the scratchpad' }).click();
  await page.keyboard.press('Alt+s');
  expect(await padText(page)).toBe('');
});

test('the scratchpad isn’t one of the notes, and a click outside it closes it', async ({ page }) => {
  await page.keyboard.press('Alt+s');
  await type(page, 'scratch');
  await page.mouse.click(5, 300);
  await expect(pad(page)).toBeHidden();
  const names = await page.evaluate(() => (window as any).__nx.ws.editors.map((e: any) => e.shownName));
  expect(names).not.toContain('scratchpad');
  expect(await ed(page, (e) => e.doc.blocks.map((b: any) => b.items.length))).toEqual([0]);
});
