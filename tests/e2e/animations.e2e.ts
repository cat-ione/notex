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

/** Animations slowed right down, so what an action starts is still going when it's looked at. */
async function slowed(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Animation.enable');
  return {
    cdp,
    // (once what's already going has finished: else it's counted with what comes next)
    slow: async () => {
      await page.waitForFunction(() => !document.getAnimations().some((a) => !(a instanceof CSSTransition) && a.effect?.getTiming().iterations !== Infinity && a.playState === 'running'));
      await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.01 });
    },
    fast: () => cdp.send('Animation.setPlaybackRate', { playbackRate: 1 }),
  };
}

/**
 * What's animating on the page that an edit started: each as its element's class (and pseudo
 * element). Not transitions (a hover's colour), nor what goes round for ever (a blinking caret).
 */
const playing = (page: Page) =>
  page.evaluate(() =>
    document
      .querySelector('.page')!
      .getAnimations({ subtree: true })
      .filter((a) => !(a instanceof CSSTransition) && a.effect?.getTiming().iterations !== Infinity && a.playState === 'running')
      .map((a) => {
        const fx = a.effect as KeyframeEffect;
        return `${(fx.target as Element).className.split(' ')[0]}${fx.pseudoElement ?? ''}`;
      })
      .sort(),
  );

/** How long the palette's slide in takes, as set going in. */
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

test('a menu slides in quicker when subtle and at once with none; extra takes as long as normal', async ({ page }) => {
  const { cdp } = await slowed(page);
  await type(page, 'a');
  const normal = await paletteTime(page, cdp);
  expect(normal).toBeGreaterThan(0);
  await animations(page, 'subtle');
  expect(await paletteTime(page, cdp)).toBeCloseTo(normal * 0.6);
  await animations(page, 'none');
  expect(await paletteTime(page, cdp)).toBe(0);
  await animations(page, 'extra');
  expect(await paletteTime(page, cdp)).toBe(normal);
});

test('the system asking for less motion is the same as none, even asked while notex is open', async ({ page }) => {
  await animations(page, 'extra');
  await expect.poll(() => level(page)).toBe('extra');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => level(page)).toBe('none');
  const s = await slowed(page);
  await s.slow();
  await type(page, '[ ] a');
  expect(await playing(page)).toEqual([]);
});

// ── what an edit puts in, and only that ──

test('a new line fades in; lines joined, moved, unfolded or opened in another note don’t', async ({ page }) => {
  await type(page, '# Part\none\ntwo\nthree');
  const s = await slowed(page);
  await s.slow();
  await page.keyboard.press('Enter');
  expect(await playing(page)).toEqual(['block']);
  await s.fast();
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Home');
  await s.slow();
  // (three joined to two: no line made, no letter typed; then moved up past one)
  await page.keyboard.press('Backspace');
  expect(await playing(page)).toEqual([]);
  await page.keyboard.press('Alt+ArrowUp');
  expect(await playing(page)).toEqual([]);
  await s.fast();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Control+.');
  await expect(page.locator('.foldbtn.folded')).toHaveCount(1);
  await s.slow();
  await page.keyboard.press('Control+.');
  await expect(page.locator('.foldbtn.folded')).toHaveCount(0);
  expect((await playing(page)).filter((a) => a !== 'foldbtn::after')).toEqual([]);
  await s.fast();
  await page.keyboard.press('Control+n');
  await s.slow();
  await page.keyboard.press('Control+z');
  expect((await playing(page)).filter((a) => a === 'block')).toEqual([]);
});

test('a line made by enter in the middle of another fades in too, but its letters, moved, don’t rise (extra)', async ({ page }) => {
  await animations(page, 'extra');
  await type(page, 'one two');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  const s = await slowed(page);
  await s.slow();
  await page.keyboard.press('Enter');
  expect(await playing(page)).toEqual(['block']);
});

test('a line made a list item has its bullet pop in, and a box to tick its box; one made by enter doesn’t', async ({ page }) => {
  const s = await slowed(page);
  await type(page, 'milk');
  await page.keyboard.press('Home');
  await s.slow();
  await type(page, '- ');
  expect(await playing(page)).toContain('block::after');
  await s.fast();
  await page.keyboard.press('End');
  await s.slow();
  await page.keyboard.press('Enter');
  expect(await playing(page)).toEqual(['block']);
  await s.fast();
  await fresh(page);
  await type(page, 'eggs');
  await page.keyboard.press('Home');
  await s.slow();
  await type(page, '[ ] ');
  expect(await playing(page)).toContain('tick');
});

test('a box gives as it’s ticked, by key as by click, and its mark pops in; subtle only fades the mark', async ({ page }) => {
  await type(page, '[ ] milk');
  const s = await slowed(page);
  await s.slow();
  await ed(page, (e) => (e.toggleCheck(e.b), e.touch()));
  expect(await playing(page)).toEqual(['tick', 'tick::after']);
  await s.fast();
  await ed(page, (e) => (e.toggleCheck(e.b), e.touch()));
  await animations(page, 'subtle');
  await s.slow();
  await page.locator('.tick').dispatchEvent('mousedown', { button: 0 });
  expect(await playing(page)).toEqual(['tick::after']);
});

test('extra: a letter typed rises into place, but not one moved by joining lines', async ({ page }) => {
  await animations(page, 'extra');
  await type(page, 'ab\ncd');
  const s = await slowed(page);
  await s.slow();
  await type(page, 'e');
  expect(await playing(page)).toContain('ch');
  await s.fast();
  await page.keyboard.press('Home');
  await s.slow();
  await page.keyboard.press('Backspace');
  expect(await playing(page)).toEqual([]);
});

test('extra: a ticked box sends out a ring; unticked, none', async ({ page }) => {
  await animations(page, 'extra');
  await type(page, '[ ] milk');
  await page.locator('.tick').dispatchEvent('mousedown', { button: 0 });
  await expect(page.locator('.nx-candy .nx-ring')).toHaveCount(1);
  await expect(page.locator('.nx-candy .nx-ring')).toHaveCount(0);
  await page.locator('.tick').dispatchEvent('mousedown', { button: 0 });
  await expect(page.locator('.tick.on')).toHaveCount(0);
  await expect(page.locator('.nx-candy .nx-ring')).toHaveCount(0);
});

// ── the highlight gliding (extra) ──

/** The glide box of a list, and whether it's where its row is (and was put there by gliding). */
async function boxAt(page: Page, list: string, row: string) {
  return page.evaluate(
    ([list, row]) => {
      const box = document.querySelector<HTMLElement>(`${list} > .nx-glide`)!, r = document.querySelector<HTMLElement>(`${list} > ${row}`)!;
      return { there: box.style.transform === `translate(${r.offsetLeft}px, ${r.offsetTop}px)` && box.style.height === `${r.offsetHeight}px`, glided: !box.classList.contains('jump') };
    },
    [list, row],
  );
}

/** Settings open, and each highlight settled on its row (the panel's opening done: a move in the same frame as it would jump). */
async function settings(page: Page) {
  await page.keyboard.press('Control+,');
  await expect.poll(() => boxAt(page, '.scrim .list', '.row.sel').then((b) => b.there)).toBe(true);
  await expect.poll(() => boxAt(page, '.scrim .tab-row', '.tab.on').then((b) => b.there)).toBe(true);
  await page.waitForFunction(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(true)))));
}

test('extra: the settings’ highlight glides to the row under the pointer, and the row keeps its look', async ({ page }) => {
  await page.keyboard.press('Control+,');
  await expect(row(page, 'text size')).toBeVisible();
  const look = await row(page, 'theme').evaluate((el) => {
    const s = getComputedStyle(el);
    return [s.backgroundColor, s.borderLeftColor];
  });
  await page.keyboard.press('Escape');
  await animations(page, 'extra');
  await settings(page);
  await expect(page.locator('.scrim .list > .nx-glide')).toHaveCount(1);
  await row(page, 'text size').hover();
  await expect(row(page, 'text size')).toHaveClass(/sel/);
  await expect.poll(() => boxAt(page, '.scrim .list', '.row.sel')).toEqual({ there: true, glided: true });
  const box = await page.locator('.scrim .list > .nx-glide').evaluate((el) => {
    const s = getComputedStyle(el);
    return [s.backgroundColor, s.borderLeftColor];
  });
  expect(box).toEqual(look);
});

test('extra: a category picked far down jumps the highlight there, and the sidebar’s own highlight glides', async ({ page }) => {
  await animations(page, 'extra');
  await settings(page);
  await expect(page.locator('.scrim .cats > .nx-glide')).toHaveCount(1);
  await page.locator('.scrim .cat', { hasText: 'advanced' }).click();
  await expect.poll(() => boxAt(page, '.scrim .list', '.row.sel')).toEqual({ there: true, glided: false });
  await expect.poll(() => boxAt(page, '.scrim .cats', '.cat.on')).toEqual({ there: true, glided: true });
});

test('extra: the tabs’ underline glides from one tab to the other', async ({ page }) => {
  await animations(page, 'extra');
  await settings(page);
  await expect(page.locator('.scrim .tab-row > .nx-glide')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(page.locator('.scrim .tab.on')).toHaveText('this note');
  await expect.poll(() => boxAt(page, '.scrim .tab-row', '.tab.on')).toEqual({ there: true, glided: true });
  expect(await page.locator('.scrim .tab-row > .nx-glide').evaluate((el) => getComputedStyle(el).borderBottomWidth)).toBe('1px');
});

test('extra: typing to find a setting jumps the highlight, rather than gliding over rows that come and go', async ({ page }) => {
  await animations(page, 'extra');
  await settings(page);
  await row(page, 'page width').hover();
  await type(page, 'font');
  await expect.poll(() => boxAt(page, '.scrim .list', '.row.sel')).toEqual({ there: true, glided: false });
});

test('no ring and no gliding at the other levels', async ({ page }) => {
  await type(page, '[ ] milk');
  await page.locator('.tick').dispatchEvent('mousedown', { button: 0 });
  await expect(page.locator('.tick.on')).toHaveCount(1);
  await expect(page.locator('.nx-ring')).toHaveCount(0);
  await page.keyboard.press('Control+,');
  await expect(page.locator('.scrim .row.sel').first()).toBeVisible();
  await expect(page.locator('.nx-glide')).toHaveCount(0);
});

test('the animations command goes on to the next level, and says which', async ({ page }) => {
  await page.keyboard.press('Control+k');
  await type(page, 'animations');
  await page.keyboard.press('Enter');
  await expect.poll(() => level(page)).toBe('extra');
  await expect(page.locator('.status .msg')).toHaveText('animations: extra');
});
