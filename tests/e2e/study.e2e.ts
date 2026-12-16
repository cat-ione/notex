// Exercises: hints and solutions, and study mode hiding them.
import { test, expect, open, fresh, type, ed } from './helpers';
import type { Page } from '@playwright/test';

const B = String.fromCharCode(92);

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

/** Run a text command from the palette. */
async function command(page: Page, name: string) {
  await type(page, B + name);
  await page.keyboard.press('Enter');
}
const boxes = (page: Page): Promise<(string | null)[]> => ed(page, (e) => e.doc.blocks.map((b: any) => b.box?.k ?? null));

/** A problem with a hint and a solution of two lines (each typed on a new line of the box before), and a line after them. */
async function exercise(page: Page) {
  await type(page, 'Problem. Add 1 to 10.\nHint. Pair them up.\nSolution. It is 55.\nTen pairs of 11, halved.\n\nafter');
}

test('Hint. and Solution. typed on a new line of a problem start its hint and its solution, boxes of their own', async ({ page }) => {
  await exercise(page);
  expect(await boxes(page)).toEqual(['problem', 'hint', 'solution', 'solution', null]);
  await expect(page.locator('.boxhead')).toHaveText(['Problem 1.', 'Hint.', 'Solution.']);
  // (only in a problem: in a theorem, a line that starts so is a line of it)
  await type(page, '\nTheorem. Big.\nSolution. no');
  expect((await boxes(page)).slice(-2)).toEqual(['theorem', 'theorem']);
});

test('\\study hides hints and solutions behind a button that shows them; the caret goes past them, and \\study again shows them all', async ({ page }) => {
  await exercise(page);
  await command(page, 'study');
  expect(await ed(page, (e) => e.doc.settings)).toEqual({ study: true });
  const reveal = page.locator('.reveal');
  await expect(reveal).toHaveText(['show', 'show']);
  await expect(page.locator('.block.unseen')).toHaveCount(3);
  // (their names stay, their lines don't)
  await expect(page.locator('.boxhead')).toHaveText(['Problem 1.', 'Hint.', 'Solution.']);
  await expect(page.locator('.block.unseen .ch').first()).toBeHidden();
  await expect(page.locator('.block.unseen').last()).toBeHidden();
  // ↑ from the line after goes past them to the problem, ↓ back
  await page.keyboard.press('ArrowUp');
  expect(await ed(page, (e) => e.b)).toBe(0);
  await page.keyboard.press('ArrowDown');
  expect(await ed(page, (e) => e.b)).toBe(4);
  // the solution shown: ↑ goes into it; hidden again, past it
  await reveal.nth(1).click();
  await expect(reveal).toHaveText(['show', 'hide']);
  await expect(page.locator('.block.unseen')).toHaveCount(1);
  await page.keyboard.press('ArrowUp');
  expect(await ed(page, (e) => e.b)).toBe(3);
  await reveal.nth(1).click();
  await expect(page.locator('.block.unseen')).toHaveCount(3);
  expect(await ed(page, (e) => e.b)).toBe(0);
  // on paper (a PDF), what's hidden is left out, and so are the buttons
  await page.evaluate(() => document.documentElement.classList.add('nx-print'));
  await expect(page.locator('.block.unseen').first()).toBeHidden();
  await expect(reveal.first()).toBeHidden();
  await page.evaluate(() => document.documentElement.classList.remove('nx-print'));
  // off again: all shown, no buttons
  await page.keyboard.press('Control+End');
  await command(page, 'study');
  await expect(reveal).toHaveCount(0);
  await expect(page.locator('.block.unseen')).toHaveCount(0);
  expect(await ed(page, (e) => e.doc.settings)).toBeUndefined();
});

test('a hidden hint hides its formulas with its words, on its first line as on the rest', async ({ page }) => {
  await type(page, 'Problem. Add 1 to 10.\nHint. Pair $n$ with $11-n$.\nThere are $5$ pairs.\n\nafter');
  expect(await boxes(page)).toEqual(['problem', 'hint', 'hint', null]);
  const math = page.locator('.block[data-box="hint"] .math');
  await expect(math).toHaveCount(3);
  await command(page, 'study');
  await expect(page.locator('.boxhead')).toHaveText(['Problem 1.', 'Hint.']);
  for (const m of await math.all()) await expect(m).toBeHidden();
  // (shown again, they're all back)
  await page.locator('.reveal').click();
  for (const m of await math.all()) await expect(m).toBeVisible();
});

test('a search for words in a hidden solution shows it', async ({ page }) => {
  await exercise(page);
  await command(page, 'study');
  await page.keyboard.press('Control+f');
  // (in one go: typed a letter at a time, h finds the hint first, and shows it)
  await page.keyboard.insertText('halved');
  await page.keyboard.press('Enter');
  await expect(page.locator('.reveal')).toHaveText(['show', 'hide']);
  await expect(page.locator('.block.unseen')).toHaveCount(1);
});

test('hints and solutions go to LaTeX each in a switch, \\hintsfalse and \\solutionsfalse, that leaves them out', async ({ page }) => {
  await exercise(page);
  const tex: string = await page.evaluate(() => (window as any).__nx.tex());
  expect(tex).toContain(B + 'ifhints\n' + B + 'begin{hint}');
  expect(tex).toContain(B + 'newif' + B + 'ifsolutions');
});
