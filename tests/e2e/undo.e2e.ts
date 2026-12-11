// Undo and redo say what they did when it may not show: a note's setting, a change folded away
// or out of view.
import { test, expect, open, fresh, type, ed } from './helpers';
import type { Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

// (the newest: an older one may still be fading out)
const note = (page: Page) => page.locator('.undonote:not([inert])');

test('undoing a note’s own setting says which, and what it is again; redo too', async ({ page }) => {
  await page.keyboard.press('Control+,');
  await page.keyboard.press('Tab');
  await page.locator('.scrim .row', { has: page.locator('.label', { hasText: /^text size$/ }) }).locator('.value button').last().click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect(note(page)).toContainText('↶ undone');
  await expect(note(page)).toContainText('this note’s text size: 17px → same as all notes');
  await page.keyboard.press('Control+y');
  await expect(note(page)).toContainText('↷ redone');
  await expect(note(page)).toContainText('text size: same as all notes → 17px');
});

test('undoing what you just typed, in sight, says nothing', async ({ page }) => {
  await type(page, 'hello');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(100);
  await expect(note(page)).toHaveCount(0);
});

test('undoing a change out of view says where it was', async ({ page }) => {
  await type(page, '# A\nx\n# B\n' + 'line\n'.repeat(60));
  // fold A with the mouse, the caret staying at the end, then back there
  await page.evaluate(() => (document.querySelector('.scroller')!.scrollTop = 0));
  await page.locator('.block.h1 .foldbtn').first().dispatchEvent('mousedown', { button: 0 });
  await expect(page.locator('.block.h1 .foldbtn.folded')).toHaveCount(1);
  await page.evaluate(() => (document.querySelector('.scroller')!.scrollTop = 1e6));
  await page.keyboard.press('Control+z');
  await expect(note(page)).toContainText('a change above, out of view (line 1)');
});

test('undoing a change in a folded section names the section', async ({ page }) => {
  await type(page, '# A\nx\n# Notes\nkeep this\n');
  await page.keyboard.press('Control+Home');
  // a change in Notes, made while it's folded (as a drawing or a replace can be)
  await page.evaluate(() => {
    const e = (window as any).__nx.ed;
    e.doc.blocks[2].fold = true;
    e.forgetBlock(e.doc.blocks[2]);
    e.touch();
    e.checkpoint();
    // (a new list, as spliceItems gives a block: the page sees it, folded or not)
    const blk = e.doc.blocks[3];
    blk.items = blk.items.constructor.from(blk.items.slice(0, -1));
    e.forgetBlock(e.doc.blocks[3]);
    e.touch();
  });
  await expect(page.locator('.block.folded')).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect(note(page)).toContainText('a change in a folded section: Notes');
  expect(await ed(page, (e) => e.doc.blocks[3].items.length)).toBe('keep this'.length);
});

test('a new note over one still fading stays in the same place; the old one does not slide aside', async ({ page }) => {
  await page.keyboard.press('Control+,');
  await page.keyboard.press('Tab');
  const size = page.locator('.scrim .row', { has: page.locator('.label', { hasText: /^text size$/ }) }).locator('.value button').last();
  await size.click();
  await size.click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect(note(page)).toContainText('18px → 17px');
  await page.keyboard.press('Control+z');
  await expect(note(page)).toContainText('17px → same as all notes');
  // both in one place while the old one fades: the same middle
  const mids = await page.locator('.undonote').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().x + e.getBoundingClientRect().width / 2)));
  expect(new Set(mids).size).toBe(1);
});

test('undo while typing a formula puts the caret back where it was in it, and redo too', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, '$x^2');
  await page.keyboard.press('ArrowRight');
  await type(page, '+1');
  // (a pause: what's typed next is an undo step of its own)
  await page.waitForTimeout(1200);
  await type(page, '+y');
  const caret = () => ed(page, (e) => ({ mode: e.mode, path: e.mc.path.length, off: e.mc.off, tex: (window as any).__nx.formulas()[0] }));
  const before = await caret();
  expect(before).toMatchObject({ mode: 'math', path: 0, off: 6 });
  await page.keyboard.press('Control+z');
  // (the formula as it was, the caret where it was then: after the +1, still in the formula)
  expect(await caret()).toEqual({ mode: 'math', path: 0, off: 4, tex: 'x^{2}+1' });
  await page.keyboard.type('0');
  expect((await caret()).tex).toBe('x^{2}+10');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  expect(await caret()).toMatchObject({ mode: 'math', off: 5, tex: 'x^{2}+10' });
});
