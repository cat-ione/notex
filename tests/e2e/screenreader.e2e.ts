// What a screen reader is told: the buttons that only show a symbol have names, buttons that
// switch something on say whether it is, and the panels say what they are.
import type { Page } from '@playwright/test';
import { test, expect, open, fresh, type, text, ed, rectOfText, drag } from './helpers';

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

test("find's buttons are named by what they do, and replace says whether it's on", async ({ page }) => {
  await type(page, 'one two one');
  await page.keyboard.press('Control+f');
  await expect(page.getByRole('textbox', { name: 'find' })).toBeVisible();
  for (const name of ['previous match', 'next match', 'close find']) await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  const replace = page.getByRole('button', { name: 'find and replace', exact: true });
  await expect(replace).toHaveAttribute('aria-pressed', 'false');
  await replace.click();
  await expect(replace).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('textbox', { name: 'replace with' })).toBeVisible();
});

test('a selected arrow’s buttons are named by what they do, and those that are on say so', async ({ page }) => {
  await type(page, 'from here to there');
  const a = await rectOfText(page, 'from');
  const b = await rectOfText(page, 'there');
  await drag(page, { x: a.cx, y: a.cy }, { x: b.cx, y: b.cy }, ['Alt']);
  // (every button in the bar has a name, none of them a bare symbol)
  const bar = page.locator('.dbar');
  await expect(bar).toBeVisible();
  const names = await bar.getByRole('button').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim() ?? ''));
  expect(names.length).toBeGreaterThan(5);
  for (const n of names) expect(n, names.join(' · ')).toMatch(/[a-z]{3}/);
  const dash = bar.getByRole('button', { name: 'dashed line', exact: true });
  await expect(dash).toHaveAttribute('aria-pressed', 'false');
  await dash.click();
  await expect(dash).toHaveAttribute('aria-pressed', 'true');
});

test('settings, help and the list of notes are dialogs named for what they are', async ({ page }) => {
  await page.keyboard.press('Control+,');
  const settings = page.getByRole('dialog', { name: 'settings' });
  await expect(settings).toBeVisible();
  // (a setting's ‹ and › are named by the setting)
  await expect(settings.getByRole('button', { name: /: next$/ }).first()).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();

  await page.keyboard.press('F1');
  await expect(page.getByRole('dialog', { name: 'keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+o');
  await expect(page.getByRole('dialog', { name: 'notes' })).toBeVisible();
});

const said = (page: Page) => ed(page, (e) => e.reader.said.join(''));

test('screen reader support is off at first; alt+shift+z turns it on, and typing goes to a field named for the note', async ({ page }) => {
  await expect(page.locator('.reader')).toHaveCount(0);
  await page.keyboard.press('Alt+Shift+z');
  await expect.poll(() => ed(page, (e) => e.config.ui.screenReader)).toBe(true);
  await expect(page.getByRole('textbox', { name: 'note' })).toBeFocused();
  await type(page, 'abc def');
  expect(await text(page)).toBe('abc def');
  await page.keyboard.press('Alt+Shift+z');
  await expect.poll(() => ed(page, (e) => e.config.ui.screenReader)).toBe(false);
});

test('with screen reader support, moving the caret says the letter, the word or the line it reaches, and backspace what it took', async ({ page }) => {
  await page.keyboard.press('Alt+Shift+z');
  await type(page, '# Title\n- [ ] milk\nhello world');
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => said(page)).toBe('d');
  await page.keyboard.press('Control+ArrowLeft');
  await expect.poll(() => said(page)).toBe('worl');
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => said(page)).toBe('not ticked, milk');
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => said(page)).toMatch(/^heading 1, .*Title$/);
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Backspace');
  await expect.poll(() => said(page)).toBe('d, deleted');
  await page.keyboard.press('Shift+Home');
  await expect.poll(() => said(page)).toBe('hello worl, selected');
});

test('with screen reader support, a formula is said in words as the caret goes in, along and out', async ({ page }) => {
  await page.keyboard.press('Alt+Shift+z');
  await type(page, 'so $x^2+1');
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => said(page)).toBe('1');
  await page.keyboard.press('Escape');
  await expect.poll(() => said(page)).toMatch(/^out of formula/);
  // (back into it from the right)
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => said(page)).toBe('formula, x squared plus 1');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => said(page)).toBe('so formula x squared plus 1,');
});

test('with screen reader support, the palette says the command picked', async ({ page }) => {
  await page.keyboard.press('Alt+Shift+z');
  await type(page, String.fromCharCode(92));
  await expect.poll(() => said(page)).not.toBe('');
  const first = await said(page);
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => said(page)).not.toBe(first);
  await type(page, 'screenreader');
  await expect.poll(() => said(page)).toMatch(/^screenreader, screen reader support/);
});

test('a button only a screen reader finds turns its support on, and goes once it is', async ({ page }) => {
  const turnOn = page.getByRole('button', { name: /turn on screen reader support/ });
  await expect(turnOn).toHaveCSS('opacity', '0');
  await turnOn.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => ed(page, (e) => e.config.ui.screenReader)).toBe(true);
  await expect(turnOn).toHaveCount(0);
});

test('with screen reader support, a line says the marks and arrows drawn on it, with their notes', async ({ page }) => {
  await page.keyboard.press('Alt+Shift+z');
  await type(page, 'from here to there');
  const a = await rectOfText(page, 'from');
  const b = await rectOfText(page, 'there');
  await drag(page, { x: a.cx, y: a.cy }, { x: b.cx, y: b.cy }, ['Alt']);
  await page.keyboard.press('Escape');
  await ed(page, (e) => (e.doc.arrows[0].label = 'key step'));
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => said(page)).toBe('from here to there. arrow from from to there, note: key step');
});
