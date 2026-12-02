// What a screen reader is told: the buttons that only show a symbol have names, buttons that
// switch something on say whether it is, and the panels say what they are.
import { test, expect, open, fresh, type, rectOfText, drag } from './helpers';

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
