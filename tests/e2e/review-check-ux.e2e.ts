// Problems found in checking the fixes made after the review of 8 December 2026
// (docs/review-check-2026-12-09.md). Each test says what should happen, and is marked
// `test.fail` while it doesn't: make it a plain `test` once it's fixed.
import { test, expect, open, fresh, type, ed } from './helpers';

const B = String.fromCharCode(92);
const plots = (page: import('@playwright/test').Page) => ed(page, (e) => e.doc.blocks.flatMap((b: any) => (b.shapes ?? []).filter((s: any) => s.k === 'plot').map((s: any) => s.label ?? '')));

// keepTabIn (components/keys.ts) takes the graph's window for a dialog to keep Tab in, and moves
// the focus to its "done" button, though the formula being typed has the keys (the note's own).
test.fail('Tab in a graph’s formula leaves the keys in the formula: Enter after it is a new row, not the done button', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, B + 'graph');
  await page.keyboard.press('Enter');
  await expect(page.locator('.graph-ed .win')).toBeVisible();
  // (the caret in the power, then Tab out of it)
  await page.keyboard.type('y = x^2');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.matches('.graph-ed button') ?? false)).toBe(false);
  await page.keyboard.type('+1');
  await page.keyboard.press('Enter');
  await expect(page.locator('.graph-ed .win')).toBeVisible();
  await page.keyboard.type('y = 2');
  await page.keyboard.press('Escape');
  expect(await plots(page)).toEqual(['$y=x^{2}+1$\n$y=2$']);
});
