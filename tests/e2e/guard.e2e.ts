// The tests' own check that the page shows the note as it is (src/lib/guard.ts).
import { test, expect, open, type, text } from './helpers';

test('a page that differs from the note fails the test it happens in', async ({ page, errors }) => {
  await open(page);
  await type(page, 'abc **bold**');
  await expect.poll(() => text(page)).toBe('abc **bold**');
  // (the page changed behind the note's back: a character shown as another)
  await page.evaluate(() => (document.querySelector('.page .ch[data-nx]')!.textContent = 'z'));
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => errors.join(' ')).toContain('the page differs from the note');
  expect(errors.join(' ')).toContain('shows “z”');
  // (the error was the point here: not one for the test to fail on)
  errors.length = 0;
});

test('bold made and taken away again shows as the note has it', async ({ page, errors }) => {
  await open(page);
  await type(page, 'some words');
  await page.keyboard.press('Home');
  await type(page, '**');
  await page.keyboard.press('End');
  await type(page, '**');
  await expect(page.locator('.page .ch.b')).toHaveCount('some words'.length);
  await page.keyboard.press('Backspace');
  await expect(page.locator('.page .ch.b')).toHaveCount(0);
  // (the guard had a little while to look)
  await page.waitForTimeout(300);
  expect(errors).toEqual([]);
});
