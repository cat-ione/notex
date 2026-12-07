// The web version, a preview of the desktop app: one note at a time, kept in the browser for the
// next visit. Starting or opening another replaces it, asked first while it has changes that
// weren't downloaded; there's no explorer and no list of notes.
import { test, expect, open, type, text, ed, saved } from './helpers';
import type { Page } from '@playwright/test';

/** The notes kept in the browser (not deleted), by their text's first line. */
function kept(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((ok) => {
        const r = indexedDB.open('notex');
        r.onsuccess = () => {
          const all = r.result.transaction('notes', 'readonly').objectStore('notes').getAll();
          all.onsuccess = () => {
            r.result.close();
            ok((all.result as any[]).filter((n) => !n.deleted).map((n) => n.title));
          };
        };
      }),
  );
}

/** A new note (Enter takes the preset chosen), answering `answer` if it asks to replace the note. */
async function newNote(page: Page, answer?: 'accept' | 'dismiss') {
  const asked: string[] = [];
  page.once('dialog', (d) => (asked.push(d.message()), answer === 'dismiss' ? d.dismiss() : d.accept()));
  await page.keyboard.press('Control+n');
  // (asked before the setup opens, when it asks)
  await expect.poll(() => page.locator('[role=dialog]').count().then((n) => n > 0 || (answer === 'dismiss' && asked.length > 0))).toBe(true);
  if (await page.locator('[role=dialog]').count()) await page.keyboard.press('Enter');
  return asked;
}

test.beforeEach(async ({ page }) => {
  await open(page, '', { oneNote: true });
});

test('there is no explorer or list of notes: ctrl+shift+e does nothing, and the file menu has none of them', async ({ page }) => {
  await expect(page.locator('.toolbar .b-explorer')).toHaveCount(0);
  await page.keyboard.press('Control+Shift+E');
  await expect(page.locator('.explorer')).toHaveCount(0);
  await page.locator('.toolbar .b-files').click();
  const menu = page.locator('.dmenu');
  for (const gone of ['recent notes', 'new folder', 'import notes', 'export all notes', 'recently deleted']) await expect(menu.locator('.opt', { hasText: gone })).toHaveCount(0);
  await expect(menu.locator('.opt', { hasText: 'download' })).toHaveCount(1);
});

test('the note comes back on the next visit', async ({ page }) => {
  await type(page, 'my one note');
  await saved(page);
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  await expect.poll(() => text(page)).toBe('my one note');
});

test('a note too big for the backup comes back on the next visit all the same, from the notes kept', async ({ page }) => {
  // (the backup as the browser refuses it when it's out of room)
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, k: string, v: string) {
      if (k.endsWith('.doc')) throw new DOMException('full', 'QuotaExceededError');
      return set.call(this, k, v);
    };
  });
  await type(page, 'a note with big images');
  await saved(page);
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  await expect.poll(() => text(page)).toBe('a note with big images');
});

test('a new note while the note has changes not downloaded asks first; no keeps it, yes replaces it and only the new one is kept', async ({ page }) => {
  await type(page, 'first');
  await saved(page);
  expect(await newNote(page, 'dismiss')).toEqual([expect.stringContaining('downloaded')]);
  await expect(page.locator('[role=dialog]')).toHaveCount(0);
  expect(await text(page)).toBe('first');
  await newNote(page, 'accept');
  await expect.poll(() => text(page)).toBe('');
  await type(page, 'second');
  await saved(page);
  await expect.poll(() => kept(page)).toEqual(['second']);
});

test('once the note is downloaded, a new note replaces it without asking', async ({ page }) => {
  await type(page, 'downloaded');
  await saved(page);
  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  expect((await download).suggestedFilename()).toBe('downloaded.ntx');
  expect(await newNote(page)).toEqual([]);
  await expect.poll(() => text(page)).toBe('');
  // (and typing after that asks again, till it's downloaded)
  await type(page, 'more');
  await saved(page);
  expect(await ed(page, (e) => e.files.undownloaded)).toBe(true);
});

test('ctrl+o opens a file from disk in place of the note', async ({ page }) => {
  await type(page, 'old');
  await saved(page);
  page.once('dialog', (d) => d.accept());
  // (the file dialog stood in for: the file handed to the input it would fill)
  await page.evaluate(() => {
    const click = HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click = function (this: HTMLInputElement) {
      if (this.type !== 'file') return click.call(this);
      HTMLInputElement.prototype.click = click;
      const dt = new DataTransfer();
      dt.items.add(new File(['# Groups\n\nA group is a set.\n'], 'groups.md'));
      this.files = dt.files;
      this.dispatchEvent(new Event('change'));
    };
  });
  await page.keyboard.press('Control+o');
  await expect.poll(() => text(page)).toBe('# Groups\nA group is a set.');
  await saved(page);
  await expect.poll(() => kept(page)).toEqual(['Groups']);
});

/** The tour started from the palette (\tour), with nothing asked on the way. */
async function startTour(page: Page) {
  page.on('dialog', (d) => {
    throw new Error(`asked: ${d.message()}`);
  });
  await type(page, String.fromCharCode(92) + 'tour');
  await page.keyboard.press('Enter');
  await expect(page.locator('aside.tour')).toContainText('The one thing to remember');
  await expect.poll(() => text(page)).toBe('# Trying notex\n');
}

test('the tour keeps the note aside and brings it back when it ends, still not downloaded; the tour’s note isn’t kept', async ({ page }) => {
  await type(page, 'my lecture');
  await saved(page);
  await startTour(page);
  await type(page, 'scratch');
  await saved(page);
  await page.locator('aside.tour').getByRole('button', { name: 'end tour' }).click();
  await expect.poll(() => text(page)).toBe('my lecture');
  expect(await ed(page, (e) => e.files.undownloaded)).toBe(true);
  await expect.poll(() => kept(page)).toEqual(['my lecture']);
});

test('a reload mid-tour brings back the note kept aside', async ({ page }) => {
  await type(page, 'my lecture');
  await saved(page);
  await startTour(page);
  await type(page, 'scratch');
  await saved(page);
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  await expect.poll(() => text(page)).toBe('my lecture');
  await expect.poll(() => kept(page)).toEqual(['my lecture']);
});
