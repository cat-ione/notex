// Keys you set yourself (settings › keys): any action's key, the drag that draws an arrow, and
// the help, hints, palette and tooltips saying the keys as you set them.
import { test, expect, open, fresh, type, ed, text, rectOfText, drag, until } from './helpers';
import type { Page } from '@playwright/test';

const B = String.fromCharCode(92);

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

const row = (page: Page, label: string) => page.locator('.scrim .row', { has: page.locator('.label', { hasText: new RegExp(`^${label}$`) }) });

/** In settings › keys, the action's row chosen, enter, and `key` pressed; the settings left open. */
async function setKey(page: Page, label: string, key: string) {
  if (!(await page.locator('.scrim').count())) await page.keyboard.press('Control+,');
  await row(page, label).click();
  await expect(row(page, label).locator('.hint')).toContainText('press a key');
  await page.keyboard.press(key);
}

test('a key set for an action does it, and the action’s own key does nothing then', async ({ page }) => {
  await setKey(page, 'bold', 'Control+Shift+B');
  await expect(row(page, 'bold').locator('.hint')).toContainText('ctrl+shift+b');
  expect(await ed(page, (e) => e.globalConfig.keys.bound)).toEqual({ bold: ['C-S-b'] });
  await page.keyboard.press('Escape');
  await type(page, 'some text');
  await page.keyboard.press('Shift+Home');
  await page.keyboard.press('Control+b');
  expect(await text(page)).toBe('some text');
  await page.keyboard.press('Control+Shift+B');
  expect(await text(page)).toBe('**some text**');
  // (kept after a reload)
  await page.reload();
  await until(page, () => (window as any).__nx);
  expect(await ed(page, (e) => e.globalConfig.keys.bound)).toEqual({ bold: ['C-S-b'] });
});

test('a key another action had is taken from it, and the message says so; del puts back an action’s own key', async ({ page }) => {
  await setKey(page, 'italic', 'Control+B');
  await expect(page.locator('.status .msg')).toHaveText('ctrl+b is italic now (it was bold)');
  await expect(row(page, 'bold').locator('.hint')).toContainText('none');
  await row(page, 'bold').hover();
  await page.keyboard.press('Delete');
  await expect(row(page, 'bold').locator('.hint')).toContainText('ctrl+b');
  // (and every key back at once)
  await row(page, 'put back every key').click();
  expect(await ed(page, (e) => e.globalConfig.keys.bound)).toEqual({});
});

test('where you type, a key needs ctrl or alt; esc keeps the key as it was; while drawing a letter will do', async ({ page }) => {
  await setKey(page, 'bold', 'b');
  await expect(row(page, 'bold').locator('.hint')).toContainText('types itself');
  await page.keyboard.press('Escape');
  await expect(row(page, 'bold').locator('.hint')).toContainText('ctrl+b');
  // (esc ended the waiting, not the settings)
  await expect(page.locator('.scrim')).toBeVisible();
  await setKey(page, 'pen', 'b');
  await expect(row(page, 'pen').locator('.hint')).toContainText('b');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+D');
  await page.keyboard.press('v');
  await page.keyboard.press('b');
  expect(await ed(page, (e) => e.sketch.tool)).toBe('pen');
});

test('the help, the palette and tooltips say the keys as set', async ({ page }) => {
  await setKey(page, 'bold', 'Control+Shift+B');
  await setKey(page, 'find', 'F6');
  await page.keyboard.press('Escape');
  await page.keyboard.press('F1');
  await expect(page.locator('.help .row', { hasText: 'bold, italic' }).locator('kbd')).toHaveText('ctrl+shift+b  ctrl+i');
  await expect(page.locator('.help .row', { hasText: 'find, find next' }).locator('kbd')).toHaveText('F6  F3  ctrl+h');
  await page.keyboard.press('Escape');
  await type(page, B + 'bold');
  await expect(page.locator('.palette .opt', { hasText: 'bold' }).first().locator('.desc')).toHaveText('bold  ctrl+shift+b');
  await page.keyboard.press('Escape');
  // a tooltip: the toolbar's find
  await page.locator('.toolbar .b-find').hover();
  await expect(page.locator('[role="tooltip"]')).toContainText('F6');
  // and the new key works anywhere it should
  await page.keyboard.press('F6');
  await expect(page.locator('.findbar')).toBeVisible();
});

test('ctrl+alt+drag draws an arrow when set (where alt+drag moves the window), and alt+drag then doesn’t', async ({ page }) => {
  await type(page, 'the start of it all leads to the end');
  await page.keyboard.press('Control+,');
  await row(page, 'draw by dragging with').locator('.value button').last().click();
  await expect(row(page, 'draw by dragging with').locator('.value')).toContainText('ctrl+alt+drag');
  await page.keyboard.press('Escape');
  const a = await rectOfText(page, 'start'), b = await rectOfText(page, 'end');
  await drag(page, { x: a.cx, y: a.cy }, { x: b.cx, y: b.cy }, ['Alt']);
  expect(await ed(page, (e) => e.doc.arrows.length)).toBe(0);
  await drag(page, { x: a.cx, y: a.cy }, { x: b.cx, y: b.cy }, ['Control', 'Alt']);
  expect(await ed(page, (e) => e.doc.arrows.length)).toBe(1);
  // (the hints say so)
  await page.keyboard.press('Escape');
  await page.mouse.click(a.cx, a.cy);
  await expect(page.locator('.status .keys')).toContainText('ctrl+alt+drag draws an arrow');
});

test('alt+enter opens the link at the caret: to a heading, a footnote and back, and says so when there’s none', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, '# Limits\nsee [[#Limits]]');
  await page.keyboard.press('Alt+Enter');
  expect(await ed(page, (e) => e.b)).toBe(0);
  await fresh(page);
  await type(page, 'so[^1]\n[^1]: because');
  await page.keyboard.press('Control+Home');
  for (let k = 0; k < 4; k++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Alt+Enter');
  expect(await ed(page, (e) => e.b)).toBe(1);
  await page.keyboard.press('End');
  await page.keyboard.press('Alt+Enter');
  await expect(page.locator('.status')).toContainText('no link here');
});

test('Tab stays in an open dialog, and Space presses the button it’s on', async ({ page }) => {
  await open(page);
  await fresh(page);
  await page.keyboard.press('Control+n');
  const dialog = page.locator('[role=dialog]');
  await expect(dialog).toBeVisible();
  const inside = () => page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'));
  for (const key of ['Tab', 'Shift+Tab']) for (let k = 0; k < 60; k++) {
    await page.keyboard.press(key);
    expect(await inside()).toBe(true);
  }
  await dialog.getByRole('button', { name: 'cancel' }).focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press(' ');
  await expect(dialog).toHaveCount(0);
});

test('Tab stays in the dialog that asks before resetting notex too', async ({ page }) => {
  await open(page);
  await type(page, String.fromCharCode(92) + 'resetnotex');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alertdialog', { name: 'reset notex' })).toBeVisible();
  const inside = () => page.evaluate(() => !!document.activeElement?.closest('[role=alertdialog]'));
  for (const key of ['Tab', 'Shift+Tab']) for (let k = 0; k < 12; k++) {
    await page.keyboard.press(key);
    expect(await inside()).toBe(true);
  }
});
