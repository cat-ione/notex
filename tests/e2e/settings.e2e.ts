// Settings for all notes and a note's own: the two tabs of the settings panel.
import { test, expect, open, fresh, ed } from './helpers';
import type { Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

const row = (page: Page, label: string) => page.locator('.scrim .row', { has: page.locator('.label', { hasText: new RegExp(`^${label}$`) }) });
const fontSize = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--font-size').trim());

test('this note’s own text size: set in its tab, over all notes’; del puts it back to theirs', async ({ page }) => {
  await page.keyboard.press('Control+,');
  await page.keyboard.press('Tab');
  await expect(page.locator('.scrim .tab.on')).toHaveText('this note');
  // (as all notes have it: faded)
  await expect(row(page, 'text size').locator('.value')).toHaveClass(/inherited/);
  await row(page, 'text size').hover();
  await page.keyboard.press('ArrowRight');
  await expect(row(page, 'text size').locator('.value')).toContainText('17px');
  await expect(row(page, 'text size').locator('.value')).not.toHaveClass(/inherited/);
  expect(await fontSize(page)).toBe('17px');
  expect(await ed(page, (e) => [e.doc.settings, e.globalConfig.fontSize])).toEqual([{ fontSize: 17 }, 16]);
  await page.keyboard.press('Delete');
  await expect(row(page, 'text size').locator('.value')).toHaveClass(/inherited/);
  expect(await fontSize(page)).toBe('16px');
  expect(await ed(page, (e) => e.doc.settings)).toBeUndefined();
});

test('a change for all notes leaves what a note sets itself as it is', async ({ page }) => {
  await page.keyboard.press('Control+,');
  await page.locator('.scrim .tab', { hasText: 'this note' }).click();
  await row(page, 'close brackets').click();
  await page.locator('.scrim .tab', { hasText: 'all notes' }).click();
  await row(page, 'close brackets').click();
  await row(page, 'close brackets').click();
  await row(page, 'text size').locator('.value button').last().click();
  expect(await ed(page, (e) => [e.globalConfig.typing.pairBrackets, e.config.typing.pairBrackets, e.globalConfig.fontSize, e.config.fontSize])).toEqual([true, false, 17, 17]);
});

test('a note’s own setting is undone as an edit, and opening another note follows all notes again', async ({ page }) => {
  await page.keyboard.press('Control+,');
  // (the panel's keys are its own once it's open)
  await expect(page.locator('.scrim .tab.on')).toBeVisible();
  await page.keyboard.press('Tab');
  await row(page, 'text size').locator('.value button').last().click();
  await page.keyboard.press('Escape');
  // (each as it settles: the page's style follows a moment after, slower when the machine's busy)
  await expect.poll(() => fontSize(page)).toBe('17px');
  await page.keyboard.press('Control+z');
  await expect.poll(() => fontSize(page)).toBe('16px');
  await page.keyboard.press('Control+y');
  await expect.poll(() => fontSize(page)).toBe('17px');
  await fresh(page);
  await expect.poll(() => fontSize(page)).toBe('16px');
});

test('three tabs: the app, all notes, this note; tab goes round them, shift+tab back', async ({ page }) => {
  await page.keyboard.press('Control+,');
  await expect(page.locator('.scrim .tab.on')).toHaveText('all notes');
  await page.keyboard.press('Tab');
  await expect(page.locator('.scrim .tab.on')).toHaveText('this note');
  await page.keyboard.press('Tab');
  await expect(page.locator('.scrim .tab.on')).toHaveText('app');
  // the app's own: the bars, the pen, the config file; no note setting there
  await expect(row(page, 'toolbar')).toHaveCount(1);
  await expect(row(page, 'edit config file…')).toHaveCount(1);
  await expect(row(page, 'text size')).toHaveCount(0);
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('.scrim .tab.on')).toHaveText('this note');
  await expect(row(page, 'toolbar')).toHaveCount(0);
});
