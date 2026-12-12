// Mouse and keys: menus opened by a click open where it was, everything in them can be
// clicked, and hints say what fits the last thing used (keys to press, or what to click).
import { test, expect, open, fresh, type, ed } from './helpers';

/** Wait until the menu has finished sliding in (the prompt's caret blinks on: not that). */
const settled = (page: import('@playwright/test').Page) =>
  expect.poll(() => page.locator('.palette').evaluate((e) => e.getAnimations({ subtree: true }).filter((x) => x.effect?.getTiming().iterations !== Infinity).length)).toBe(0);

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

test("the toolbar's draw opens its menu under the button", async ({ page }) => {
  await type(page, 'something to draw on');
  const b = (await page.locator('.toolbar .b-draw').boundingBox())!;
  await page.locator('.toolbar .b-draw').click();
  await settled(page);
  const p = (await page.locator('.palette').boundingBox())!;
  expect(Math.abs(p.x - b.x)).toBeLessThan(4);
  expect(p.y).toBeGreaterThanOrEqual(b.y + b.height - 2);
  expect(p.y).toBeLessThan(b.y + b.height + 14);
  // opened by a click, it says what it is instead of waiting for typing
  await expect(page.locator('.palette .prompt')).toContainText('draw');
  await expect(page.locator('.palette .blink')).toHaveCount(0);
});

test('ctrl+d still opens the draw menu at the caret', async ({ page }) => {
  await type(page, 'something');
  await page.keyboard.press('Control+d');
  await settled(page);
  const caret = (await page.locator('.caret').boundingBox())!;
  const p = (await page.locator('.palette').boundingBox())!;
  expect(Math.abs(p.x - caret.x)).toBeLessThan(6);
  expect(p.y).toBeGreaterThan(caret.y);
  await expect(page.locator('.palette .blink')).toHaveCount(1);
});

test('a menu item can be clicked', async ({ page }) => {
  await type(page, 'something');
  await page.locator('.toolbar .b-draw').click();
  const first = page.locator('.palette .opt').first();
  await first.hover();
  await expect(first).toHaveClass(/sel/);
  await first.click();
  await expect(page.locator('.palette')).toHaveCount(0);
  expect(await ed(page, (e) => e.mode)).not.toBe('palette');
});

test('a click on the page closes the menu', async ({ page }) => {
  await type(page, 'something');
  await page.locator('.toolbar .b-draw').click();
  await expect(page.locator('.palette')).toBeVisible();
  await page.mouse.click(700, 600);
  await expect(page.locator('.palette')).toHaveCount(0);
});

test('the command palette can be clicked too', async ({ page }) => {
  await type(page, '\\sett');
  const row = page.locator('.palette .opt', { hasText: 'settings' }).first();
  await row.click();
  await expect(page.locator('.scrim .panel')).toBeVisible();
});

test('the status bar shows keys after keys, and what to click after a click', async ({ page }) => {
  await type(page, 'words');
  await expect(page.locator('.status .keys')).toContainText('F1 help');
  await page.locator('.block').first().click();
  await expect(page.locator('.status .keys')).toContainText('right-click');
  await type(page, 'x');
  await expect(page.locator('.status .keys')).toContainText('F1 help');
});

test('holding alt (to draw) is not typing: the hints stay as they were', async ({ page }) => {
  await page.locator('.block').first().click();
  await page.keyboard.down('Alt');
  await page.keyboard.up('Alt');
  expect(await ed(page, (e) => e.input)).toBe('mouse');
});

test('settings: the keys footer and ⏎ only after keys', async ({ page }) => {
  await page.keyboard.press('Control+,');
  await page.keyboard.press('Shift+Tab'); // (the app's: substitutions, the config file)
  await expect(page.locator('.scrim .foot')).toBeVisible();
  await expect(page.locator('.scrim .hint').first()).toContainText('⏎');
  await page.locator('.scrim .title').click({ position: { x: 4, y: 4 } }); // (not on its tabs)
  await expect(page.locator('.scrim .foot')).toBeHidden();
  await expect(page.locator('.scrim .hint').first()).toContainText('›');
  await expect(page.locator('.scrim .hint').first()).not.toContainText('⏎');
});

test('help: how to close it fits, and the welcome note is a click away', async ({ page }) => {
  await page.keyboard.press('F1');
  await expect(page.locator('.help .foot')).toContainText('esc to close');
  await page.locator('.help .title').click();
  await expect(page.locator('.help .foot')).toContainText('click outside');
  await page.locator('.help .welcome').click();
  await expect(page.locator('.help')).toHaveCount(0);
  await expect(page.locator('.block.h1')).toContainText('notex');
  expect(await ed(page, (e) => e.file.name)).toBe('welcome');
});

test('help: typing finds a key, esc clears what was typed and then closes it, and typing goes on in the note', async ({ page }) => {
  await page.keyboard.press('F1');
  await type(page, 'fold section');
  const rows = page.locator('.help .row');
  await expect(rows.first()).toContainText('ctrl+.');
  for (const t of await rows.allTextContents()) expect(t.toLowerCase()).toContain('fold');
  // every word, anywhere in the row
  await page.keyboard.press('Control+a');
  await type(page, 'matrix backspace');
  await expect(rows.filter({ hasText: '\\addrow' })).toHaveCount(1);
  await type(page, 'zzz');
  await expect(rows).toHaveCount(0);
  await expect(page.locator('.help .none')).toBeVisible();
  // (the backslashes LaTeX names start with are shown)
  await page.keyboard.press('Escape');
  await expect(page.locator('.help .search input')).toHaveValue('');
  await expect(page.locator('.help')).toContainText('$$\\aligned');
  await page.keyboard.press('Escape');
  await expect(page.locator('.help')).toHaveCount(0);
  await type(page, 'after');
  expect(await ed(page, (e) => e.blk.items.map((i: any) => i.ch).join(''))).toBe('after');
});

test('\\welcome brings the welcome note back too', async ({ page }) => {
  await type(page, 'mine');
  await type(page, '\\welcome');
  await page.keyboard.press('Enter');
  await expect(page.locator('.block.h1')).toContainText('notex');
});

test('clicking past the end of a short line in a display formula puts the caret at its end, not in the longer line above', async ({ page }) => {
  await open(page);
  await fresh(page);
  const B = String.fromCharCode(92);
  await type(page, '$$');
  await page.evaluate((t) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', t);
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, `${B}begin{aligned}a & = b+c+d+e+f+g+h+i+j ${B}${B} & = k${B}end{aligned}`);
  await page.keyboard.press('Escape');
  // the k, and a point well to its right at its height (under the longer line's end)
  const k = await page.evaluate(() => {
    const els = [...document.querySelectorAll('.math [data-nx]')].filter((e) => e.textContent === 'k' && !e.querySelector('[data-nx]'));
    const r = els[0].getBoundingClientRect();
    return { x: r.right, y: r.top + r.height / 2 };
  });
  await page.mouse.click(k.x + 120, k.y);
  await page.keyboard.type('z');
  expect((await ed(page, () => (window as any).__nx.formulas()))[0]).toContain('=kz');
});
