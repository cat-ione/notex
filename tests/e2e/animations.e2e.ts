// How much moves: "animations" in settings, none, subtle, normal or extra.
import { test, expect, open, fresh, ed, type } from './helpers';
import type { CDPSession, Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

const row = (page: Page, label: string) => page.locator('.scrim .row', { has: page.locator('.label', { hasText: new RegExp(`^${label}$`) }) });
const level = (page: Page) => page.evaluate(() => document.documentElement.dataset.anim);
const animations = (page: Page, a: string) =>
  page.evaluate((a) => {
    const e = (window as any).__nx.ed;
    e.updateConfig({ ui: { ...e.globalConfig.ui, animations: a } });
  }, a);
/** How long the palette's slide in takes, as set going in (slowed right down while it opens, so it's still going when it's read). */
async function paletteTime(page: Page, cdp: CDPSession) {
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.01 });
  await page.keyboard.press('Control+k');
  await expect(page.locator('.palette')).toBeVisible();
  const ms = await page.evaluate(() => Math.max(0, ...document.querySelector('.palette')!.getAnimations().map((a) => Number(a.effect?.getTiming().duration) || 0)));
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 });
  await page.keyboard.press('Escape');
  await expect(page.locator('.palette')).toHaveCount(0);
  return ms;
}

test('animations go round none, subtle, normal and extra in settings, and the page follows', async ({ page }) => {
  expect(await level(page)).toBe('normal');
  await page.keyboard.press('Control+,');
  await row(page, 'animations').hover();
  await page.keyboard.press('ArrowRight');
  await expect(row(page, 'animations').locator('.value')).toContainText('extra');
  await expect.poll(() => level(page)).toBe('extra');
  await page.keyboard.press('ArrowRight');
  await expect(row(page, 'animations').locator('.value')).toContainText('none');
  await expect.poll(() => level(page)).toBe('none');
  expect(await page.evaluate(() => document.documentElement.classList.contains('nx-still'))).toBe(true);
  await page.keyboard.press('ArrowRight');
  await expect(row(page, 'animations').locator('.value')).toContainText('subtle');
  expect(await page.evaluate(() => document.documentElement.classList.contains('nx-still'))).toBe(false);
  expect(await ed(page, (e) => e.globalConfig.ui.animations)).toBe('subtle');
});

test('a menu slides in quicker when subtle, at once with none, and slower when extra', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Animation.enable');
  await type(page, 'a');
  const normal = await paletteTime(page, cdp);
  expect(normal).toBeGreaterThan(0);
  await animations(page, 'subtle');
  expect(await paletteTime(page, cdp)).toBeCloseTo(normal * 0.6);
  await animations(page, 'none');
  expect(await paletteTime(page, cdp)).toBe(0);
  await animations(page, 'extra');
  expect(await paletteTime(page, cdp)).toBeGreaterThan(normal);
});

test('extra: letters typed throw sparks, and a ticked box throws confetti', async ({ page }) => {
  await animations(page, 'extra');
  await type(page, '[ ] milk');
  await expect(page.locator('.nx-candy .nx-spark').first()).toBeAttached();
  // (they go once they've flown)
  await expect(page.locator('.nx-candy .nx-spark')).toHaveCount(0, { timeout: 5000 });
  await page.locator('.tick').dispatchEvent('mousedown', { button: 0 });
  await expect.poll(() => page.locator('.nx-candy .nx-spark').count()).toBeGreaterThan(10);
  expect(await ed(page, (e) => e.blk.check)).toBe(true);
});

test('no sparks at the other levels', async ({ page }) => {
  await type(page, '[ ] milk');
  await page.locator('.tick').dispatchEvent('mousedown', { button: 0 });
  await expect(page.locator('.tick.on')).toHaveCount(1);
  await expect(page.locator('.nx-spark')).toHaveCount(0);
});

test('the animations command goes on to the next level, and says which', async ({ page }) => {
  await page.keyboard.press('Control+k');
  await type(page, 'animations');
  await page.keyboard.press('Enter');
  await expect.poll(() => level(page)).toBe('extra');
  await expect(page.locator('.status .msg')).toHaveText('animations: extra');
});
