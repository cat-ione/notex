// The desktop app's first start: the notes folder, a theme and the slides of the basics, each with
// a small animation (stood in for in the browser with ?onboarding, and the folder picker by the
// browser's private storage); \tour, the slides again; and resetting notex to as it was newly
// installed.
import { test, expect, open, type, text, ed, saved } from './helpers';
import type { Page } from '@playwright/test';

/** A folder picker that hands out a folder in the browser's private storage. */
async function fakeFolderPicker(page: Page) {
  await page.addInitScript(() => {
    (window as any).showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('notes', { create: true });
  });
}

const dialog = (page: Page) => page.locator('[role=dialog][aria-label="welcome to notex"]');
const slides = (page: Page) => page.locator('[role=dialog][aria-label="the basics"]');
const B = String.fromCharCode(92);

async function reloaded(page: Page) {
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  await page.waitForTimeout(500);
}

test('the first start asks for the notes folder, then a theme, then shows the basics; it isn’t shown again', async ({ page }) => {
  await fakeFolderPicker(page);
  await open(page, '&notesfolder&onboarding');
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page)).toContainText('Where should your notes go?');
  await expect(dialog(page).locator('.dot')).toHaveCount(6);
  await dialog(page).getByRole('button', { name: 'choose a folder…' }).click();
  await expect(dialog(page)).toContainText('How should it look?');
  expect(await ed(page, (e) => e.files.savedWhere)).toContain('notes');
  await dialog(page).getByRole('radio', { name: /paper/ }).click();
  await expect.poll(() => ed(page, (e) => e.globalConfig.theme)).toBe('paper');
  await dialog(page).getByRole('button', { name: 'next' }).click();
  await expect(dialog(page)).toContainText(`Press ${B} or ctrl+k and type what you want.`);
  await dialog(page).getByRole('button', { name: 'skip' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await reloaded(page);
  await expect(dialog(page)).toHaveCount(0);
});

test('a first visit to the site shows a theme and the four slides, without the folder, and ends at the welcome note', async ({ page }) => {
  await open(page, '&onboarding', { welcome: true, oneNote: true });
  await expect(dialog(page)).toContainText('How should it look?');
  await expect(dialog(page).locator('.dot')).toHaveCount(5);
  await dialog(page).getByRole('button', { name: 'next' }).click();
  const titles = ['The one thing to remember', 'Draw on your notes', 'Pen and touch', 'Look at the bottom of the screen'];
  const demos = ['palette', 'shapes', 'pen', 'hints'];
  for (let i = 0; i < 4; i++) {
    await expect(dialog(page).locator('h2')).toHaveText(titles[i]);
    await expect(dialog(page).locator(`[data-demo=${demos[i]}]`)).toBeVisible();
    if (i < 3) await dialog(page).getByRole('button', { name: 'next' }).click();
  }
  await expect(dialog(page)).toContainText('Next is the welcome note');
  await dialog(page).getByRole('button', { name: 'start' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(() => text(page)).toContain('Welcome to notex');
  expect(await ed(page, (e) => e.file.name)).toBe('welcome');
  await reloaded(page);
  await expect(dialog(page)).toHaveCount(0);
});

test('each slide plays out what it says: the palette opens, “math” is typed, a formula comes', async ({ page }) => {
  await open(page, '&onboarding', { oneNote: true });
  await page.keyboard.press('Enter');
  const demo = dialog(page).locator('[data-demo=palette]');
  await expect(demo.locator('.pal')).toBeVisible({ timeout: 4000 });
  await expect(demo.locator('.pal .opt.sel')).toContainText('math');
  await expect(demo.locator('.f .katex')).toBeVisible({ timeout: 4000 });
  await expect(demo.locator('.bar .mode')).toHaveText('MATH');
  // (the status bar in it says what the real one says)
  await expect(demo.locator('.bar .hint')).toContainText('/ fraction');
  await page.keyboard.press('ArrowRight');
  await expect(dialog(page).locator('[data-demo=shapes] path.arrow')).toBeAttached({ timeout: 6000 });
});

test('enter and → go on, ← goes back, and esc skips the rest (to the welcome note)', async ({ page }) => {
  await open(page, '&onboarding', { oneNote: true });
  await page.keyboard.press('Enter');
  await expect(dialog(page).locator('h2')).toHaveText('The one thing to remember');
  await page.keyboard.press('ArrowRight');
  await expect(dialog(page).locator('h2')).toHaveText('Draw on your notes');
  await page.keyboard.press('ArrowLeft');
  await expect(dialog(page).locator('h2')).toHaveText('The one thing to remember');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(dialog(page).locator('h2')).toHaveText('Pen and touch');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(() => text(page)).toContain('Welcome to notex');
  // (keys go to the note again)
  await page.keyboard.press('Control+End');
  await type(page, 'hello');
  await expect.poll(() => text(page)).toContain('hello');
});

test('on a touch screen the slides tell of taps: \\ commands in the toolbar, a finger held for the ring menu', async ({ page }) => {
  await open(page, '&onboarding&touch', { oneNote: true });
  await expect(dialog(page)).toContainText('⚙ in the toolbar');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toContainText(`Tap ${B} commands in the toolbar and type what you want.`);
  await expect(dialog(page).locator('[data-demo=palette] .finger')).toBeVisible({ timeout: 4000 });
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toContainText('Hold a finger still on the note for the ring menu');
  await expect(dialog(page).locator('[data-demo=shapes] .ring .item')).toHaveCount(8, { timeout: 5000 });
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
  await reloaded(page);
  await expect(dialog(page)).toHaveCount(0);
  await type(page, B + 'resetnotex');
  await page.keyboard.press('Enter');
  await expect(resetDialog(page)).toBeVisible();
  await page.keyboard.type('reset');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toContainText('How should it look?');
});

test('a returning visitor’s own note stays where it is after the first start, and the last slide says how to find the welcome note', async ({ page }) => {
  await open(page, '', { oneNote: true });
  await type(page, 'my lecture');
  await saved(page);
  await page.goto(page.url() + '&onboarding');
  await page.waitForFunction(() => (window as any).__nx);
  await expect(dialog(page)).toBeVisible();
  for (let i = 0; i < 4; i++) await page.keyboard.press('Enter');
  await expect(dialog(page)).toContainText(`${B}welcome opens the welcome note`);
  await dialog(page).getByRole('button', { name: 'done' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(await text(page)).toBe('my lecture');
});

test('\\tour shows the slides again, without the setup, and leaves the note as it was', async ({ page }) => {
  await open(page);
  await type(page, 'keep me ');
  await type(page, B + 'tour');
  await page.keyboard.press('Enter');
  await expect(slides(page)).toBeVisible();
  await expect(slides(page).locator('.dot')).toHaveCount(4);
  await expect(slides(page).locator('h2')).toHaveText('The one thing to remember');
  for (let i = 0; i < 3; i++) await slides(page).getByRole('button', { name: 'next' }).click();
  await slides(page).getByRole('button', { name: 'done' }).click();
  await expect(slides(page)).toHaveCount(0);
  expect(await text(page)).toBe('keep me ');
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
