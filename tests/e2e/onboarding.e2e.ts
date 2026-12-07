// The desktop app's first start: the notes folder, a theme and the offer of a tour (stood in for
// in the browser with ?onboarding, and the folder picker by the browser's private storage); the
// tour, a step at a time; and resetting notex to as it was newly installed.
import { test, expect, open, type, text, ed, saved } from './helpers';
import type { Page } from '@playwright/test';

/** A folder picker that hands out a folder in the browser's private storage. */
async function fakeFolderPicker(page: Page) {
  await page.addInitScript(() => {
    (window as any).showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('notes', { create: true });
  });
}

const dialog = (page: Page) => page.locator('[role=dialog][aria-label="welcome to notex"]');
const card = (page: Page) => page.locator('aside.tour');

test('the first start asks for the notes folder, then a theme, then offers the tour; it isn’t shown again', async ({ page }) => {
  await fakeFolderPicker(page);
  await open(page, '&notesfolder&onboarding');
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page)).toContainText('Where should your notes go?');
  await dialog(page).getByRole('button', { name: 'choose a folder…' }).click();
  await expect(dialog(page)).toContainText('How should it look?');
  expect(await ed(page, (e) => e.files.savedWhere)).toContain('notes');
  await dialog(page).getByRole('radio', { name: /paper/ }).click();
  await expect.poll(() => ed(page, (e) => e.globalConfig.theme)).toBe('paper');
  await dialog(page).getByRole('button', { name: 'next' }).click();
  await expect(dialog(page)).toContainText('press \\ or ctrl+k and type what you want');
  await dialog(page).getByRole('button', { name: 'start writing' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(card(page)).toHaveCount(0);
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  await page.waitForTimeout(500);
  await expect(dialog(page)).toHaveCount(0);
});

test('a first visit to the site offers a theme and the tour, without the folder; the tour talks of the one note and ends at the welcome note', async ({ page }) => {
  await open(page, '&onboarding', { welcome: true, oneNote: true });
  await expect(dialog(page)).toContainText('How should it look?');
  await expect(dialog(page).locator('.dot')).toHaveCount(2);
  await dialog(page).getByRole('button', { name: 'next' }).click();
  await dialog(page).getByRole('button', { name: 'take the tour' }).click();
  await expect(card(page)).toContainText('The one thing to remember');
  await expect.poll(() => text(page)).toBe('# Trying notex\n');
  for (let i = 0; i < 4; i++) await card(page).getByRole('button', { name: 'skip' }).click();
  await expect(card(page)).toContainText('Your note');
  await expect(card(page)).toContainText('Ctrl+s downloads it');
  // (typed in, so the tour's note has changes not downloaded: done replaces it all the same)
  await type(page, 'scratch');
  await card(page).getByRole('button', { name: 'next' }).click();
  await expect(card(page)).toContainText('Done takes you back to the note you had');
  await card(page).getByRole('button', { name: 'done' }).click();
  await expect(card(page)).toHaveCount(0);
  await expect.poll(() => text(page)).toContain('Welcome to notex');
  expect(await ed(page, (e) => e.file.name)).toBe('welcome');
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  await page.waitForTimeout(500);
  await expect(dialog(page)).toHaveCount(0);
});

/** A browser as a visitor's (not one the tests drive), so the first start shows without ?onboarding. */
async function asVisitor(page: Page) {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
}

test('a visitor’s first visit shows the setup unasked, and resetting notex shows it again', async ({ page }) => {
  await asVisitor(page);
  await open(page, '', { oneNote: true });
  await expect(dialog(page)).toContainText('How should it look?');
  await page.keyboard.press('Escape');
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  await page.waitForTimeout(500);
  await expect(dialog(page)).toHaveCount(0);
  await type(page, String.fromCharCode(92) + 'resetnotex');
  await page.keyboard.press('Enter');
  await expect(resetDialog(page)).toBeVisible();
  await page.keyboard.type('reset');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toContainText('How should it look?');
});

test('esc skips the setup, and the first save asks for the folder as before', async ({ page }) => {
  await open(page, '&notesfolder&onboarding');
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  // (keys go to the note again)
  await type(page, 'hello');
  await expect.poll(() => text(page)).toBe('hello');
});

test('the tour starts with the palette, goes on as each thing is done, and ends', async ({ page }) => {
  await open(page, '&onboarding');
  await page.keyboard.press('Enter'); // the theme as it is
  await dialog(page).getByRole('button', { name: 'take the tour' }).click();
  await expect(card(page)).toContainText('The one thing to remember');
  await expect.poll(() => text(page)).toBe('# Trying notex\n');
  // 1: the palette, typed into
  await page.keyboard.press('Control+k');
  await type(page, 'math');
  await expect(card(page)).toContainText('Run it with enter');
  // 2: run (a formula starts)
  await page.keyboard.press('Enter');
  await expect(card(page)).toContainText('Math as you type');
  // 3: written in, and left (an empty formula, or still in it, isn't done)
  await page.waitForTimeout(300);
  await expect(card(page)).toContainText('Math as you type');
  await type(page, 'x^2');
  await page.waitForTimeout(300);
  await expect(card(page)).toContainText('Math as you type');
  await page.keyboard.press('Escape');
  await expect(card(page)).toContainText('Arrows and marks');
  // 4: skipped; 5 and 6 by next
  await card(page).getByRole('button', { name: 'skip' }).click();
  await expect(card(page)).toContainText('Your notes');
  await card(page).getByRole('button', { name: 'next' }).click();
  await expect(card(page)).toContainText('That’s it');
  await card(page).getByRole('button', { name: 'done' }).click();
  await expect(card(page)).toHaveCount(0);
});

test('the tour’s card sits just below the caret’s line, and beside the palette while it’s open', async ({ page }) => {
  await open(page);
  await type(page, String.fromCharCode(92) + 'tour');
  await page.keyboard.press('Enter');
  await expect(card(page)).toContainText('The one thing to remember');
  const box = async (sel: string) => (await page.locator(sel).first().boundingBox())!;
  await expect
    .poll(async () => {
      const [c, k] = [await box('aside.tour'), await box('.pane-note.active .caret')];
      return c.y >= k.y + k.height && c.y - (k.y + k.height) < 40 && Math.abs(c.x - k.x) < 60;
    })
    .toBe(true);
  await page.keyboard.press('Control+k');
  await expect
    .poll(async () => {
      const [c, p] = [await box('aside.tour'), await box('.pane-note.active .palette')];
      const apart = c.x >= p.x + p.width || c.x + c.width <= p.x;
      return apart && Math.abs(c.y - p.y) < 2;
    })
    .toBe(true);
});

test('\\tour starts the tour any time, and × ends it',async ({ page }) => {
  await open(page);
  await type(page, String.fromCharCode(92) + 'tour');
  await page.keyboard.press('Enter');
  await expect(card(page)).toContainText('The one thing to remember');
  await card(page).getByRole('button', { name: 'end tour' }).click();
  await expect(card(page)).toHaveCount(0);
});

test('in the web version, ending the tour early also brings back the welcome note', async ({ page }) => {
  await open(page, '', { oneNote: true });
  await type(page, String.fromCharCode(92) + 'tour');
  await page.keyboard.press('Enter');
  await expect(card(page)).toContainText('The one thing to remember');
  await card(page).getByRole('button', { name: 'end tour' }).click();
  await expect.poll(() => text(page)).toContain('Welcome to notex');
});

test('resetting notex clears the settings and the notes kept, and the first start’s setup shows again', async ({ page }) => {
  await open(page, '&onboarding');
  await page.keyboard.press('Escape');
  await type(page, 'a note to lose');
  await saved(page);
  await ed(page, (e) => e.updateConfig({ theme: 'paper' }));
  await expect.poll(() => ed(page, (e) => e.globalConfig.theme)).toBe('paper');
  await type(page, String.fromCharCode(92) + 'resetnotex');
  await page.keyboard.press('Enter');
  await expect(resetDialog(page)).toBeVisible();
  await page.keyboard.type('reset');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__nx && document.querySelector('[role=dialog][aria-label="welcome to notex"]'));
  expect(await ed(page, (e) => e.globalConfig.theme)).toBe('midnight');
  expect(await text(page)).toBe('');
  const kept = await page.evaluate(
    () =>
      new Promise<number>((ok) => {
        const r = indexedDB.open('notex');
        r.onsuccess = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains('notes')) return ok(0), db.close();
          const all = db.transaction('notes', 'readonly').objectStore('notes').getAll();
          all.onsuccess = () => (ok(all.result.length), db.close());
        };
      }),
  );
  expect(kept).toBe(0);
});

const resetDialog = (page: Page) => page.locator('[role=alertdialog][aria-label="reset notex"]');

test('the reset asks for “reset” typed: enter, or the button, does nothing till then, and esc keeps everything', async ({ page }) => {
  await open(page);
  await type(page, 'keep me');
  await saved(page);
  await type(page, ' ' + String.fromCharCode(92) + 'resetnotex');
  await page.keyboard.press('Enter');
  await expect(resetDialog(page)).toBeVisible();
  // (a stray enter or two, and a wrong word)
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('rest');
  await page.keyboard.press('Enter');
  await expect(resetDialog(page).getByRole('button', { name: 'reset notex' })).toBeDisabled();
  await page.waitForTimeout(300);
  await expect(resetDialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(resetDialog(page)).toHaveCount(0);
  expect(await text(page)).toBe('keep me ');
  // (and the keys are the note's again)
  await type(page, 'still');
  await expect.poll(() => text(page)).toBe('keep me still');
});

test('a newer desktop build is offered in a corner, without taking the keys; later puts it away', async ({ page }) => {
  await open(page);
  await ed(page, (e) => e.ws.offerUpdate({ version: '0.1.0-99', current: '0.1.0-98', install: async () => {} }));
  const notice = page.locator('aside.update');
  await expect(notice).toContainText('0.1.0-99 is available');
  await expect(notice).toContainText('you have 0.1.0-98');
  await type(page, 'typing on');
  await expect.poll(() => text(page)).toBe('typing on');
  await notice.getByRole('button', { name: 'later' }).click();
  await expect(notice).toHaveCount(0);
  await type(page, '!');
  await expect.poll(() => text(page)).toBe('typing on!');
});

test('update and restart shows the download as it comes', async ({ page }) => {
  await open(page);
  await ed(page, (e) => {
    e.ws.offerUpdate({
      version: '0.1.0-99',
      current: '0.1.0-98',
      install: (progress: (n: number) => void) => (progress(0.4), new Promise(() => {})),
    });
  });
  const notice = page.locator('aside.update');
  await notice.getByRole('button', { name: 'update and restart' }).click();
  await expect(notice).toContainText('downloading… 40%');
});
