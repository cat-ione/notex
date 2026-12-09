// The desktop app's files: the window may use only the files and folders picked in notex's own
// dialogs (src-tauri/src/grants.rs), so a script that somehow ran in it couldn't reach any other
// file. And images from links, which the window can't load itself: the app fetches them.
import { test, expect, type, ed, saved, text } from './helpers';
import { Disk, closeWindow, noteFile, openDesktop } from './desktop';
import type { Page } from '@playwright/test';

/** A 1×1 GIF's bytes. */
const GIF = [...atob('R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs=')].map((c) => c.charCodeAt(0));
const URL_ = 'https://pictures.example/dot.gif';

/** A command sent to the app from the page, as a script in it could: what came back, or the error. */
const send = (page: Page, cmd: string, args: Record<string, unknown>) =>
  page.evaluate(([cmd, args]) => (window as any).__TAURI_INTERNALS__.invoke(cmd, args).then((ok: unknown) => ({ ok }), (error: unknown) => ({ error: String(error) })), [cmd, args] as const);

test('the app is handed the notes folder and the files an older notex had open, once; any other file is refused', async ({ page }) => {
  const disk = new Disk();
  disk.put('C:/notes/limits.ntx', noteFile('limits'));
  disk.put('C:/docs/essay.ntx', noteFile('my essay'));
  disk.put('C:/Users/me/secrets.txt', 'the password');
  await page.addInitScript(() => {
    if (localStorage.getItem('notex.recent')) return;
    localStorage.setItem('notex.recent', JSON.stringify([{ path: 'C:/docs/essay.ntx', name: 'essay' }]));
  });
  await openDesktop(page, disk, 'C:/notes');
  await expect.poll(() => disk.fresh).toBe(false);
  expect((await send(page, 'read_note', { path: 'C:/docs/essay.ntx' })).ok).toContain('my essay');
  expect((await send(page, 'vault_read', { root: 'C:/notes', path: 'limits.ntx' })).ok).toContain('limits');
  // (anything else: a file beside one opened, one elsewhere, a folder above the notes folder, a way out of it)
  for (const path of ['C:/docs/other.ntx', 'C:/Users/me/secrets.txt', 'C:/notes/../Users/me/secrets.txt']) expect((await send(page, 'read_note', { path })).error).toContain("can't use");
  expect((await send(page, 'list_tree', { root: 'C:/' })).error).toContain("can't use");
  expect((await send(page, 'write_note', { path: 'C:/Users/me/secrets.txt', contents: 'gone' })).error).toContain("can't use");
  expect(disk.text('C:/Users/me/secrets.txt')).toBe('the password');
  // (handing over again does nothing: only the first start may)
  expect((await send(page, 'grant_known', { files: ['C:/Users/me/secrets.txt'], dirs: [] })).ok).toBe(false);
  expect((await send(page, 'read_note', { path: 'C:/Users/me/secrets.txt' })).error).toContain("can't use");
});

test('a file picked to open is read and saved from then on, and a copy kept beside it when it changed elsewhere', async ({ page }) => {
  const disk = new Disk();
  disk.put('C:/docs/essay.ntx', noteFile('draft one'));
  await openDesktop(page, disk);
  disk.pick = 'C:/docs/essay.ntx';
  await ed(page, (e) => e.files.openNote());
  await expect.poll(() => text(page)).toBe('draft one');
  await page.keyboard.press('Control+End');
  await type(page, '!');
  await saved(page);
  expect(disk.text('C:/docs/essay.ntx')).toContain('draft one!');
  disk.put('C:/docs/essay.ntx', noteFile('draft two, from the laptop'));
  await type(page, '?');
  await saved(page);
  expect(disk.text('C:/docs/essay (changed elsewhere).ntx')).toContain('draft two, from the laptop');
  expect(disk.refused).toEqual([]);
});

test('a [[link]] between two note files in the same folder opens the other one, which is saved from then on; nothing else beside it can be reached', async ({ page }) => {
  const disk = new Disk();
  disk.put('C:/docs/limits.ntx', noteFile('limits, see [[series]]'));
  disk.put('C:/docs/series.ntx', noteFile('the series note'));
  disk.put('C:/docs/secrets.txt', 'not a note');
  disk.put('C:/docs/inner/deep.ntx', noteFile('deeper'));
  await openDesktop(page, disk);
  disk.pick = 'C:/docs/limits.ntx';
  await ed(page, (e) => e.files.openNote());
  await expect.poll(() => text(page)).toContain('limits');
  // (none there by that name: said so, and nothing made)
  await ed(page, (e) => e.links.openNoteNamed('nothing'));
  await expect.poll(() => ed(page, (e) => e.message)).toContain('no note called “nothing”');
  expect(disk.text('C:/docs/nothing.ntx')).toBeUndefined();
  await ed(page, (e) => e.links.openNoteNamed('series'));
  await expect.poll(() => text(page)).toBe('the series note');
  await page.keyboard.press('Control+End');
  await type(page, '!');
  await saved(page);
  expect(disk.text('C:/docs/series.ntx')).toContain('the series note!');
  for (const beside of ['C:/docs/secrets.txt', 'C:/docs/inner/deep.ntx', 'C:/docs/inner/../series.ntx', 'C:/elsewhere/series.ntx'])
    expect((await send(page, 'grant_beside', { path: 'C:/docs/limits.ntx', beside })).error).toContain("can't use");
  expect((await send(page, 'grant_beside', { path: 'C:/other/x.ntx', beside: 'C:/other/y.ntx' })).error).toContain("can't use");
});

test('closing the window saves what was typed last before it closes, and tells the app it heard', async ({ page }) => {
  const disk = new Disk();
  disk.put('C:/docs/essay.ntx', noteFile('draft one'));
  await openDesktop(page, disk);
  disk.pick = 'C:/docs/essay.ntx';
  await ed(page, (e) => e.files.openNote());
  await expect.poll(() => text(page)).toBe('draft one');
  await page.keyboard.press('Control+End');
  await type(page, ', last words');
  await closeWindow(page);
  await expect.poll(() => disk.closed).toBe(true);
  expect(disk.heard).toBe(1);
  expect(disk.text('C:/docs/essay.ntx')).toContain('draft one, last words');
});

test('closing the window with a note that can’t be saved asks first, and no keeps it open', async ({ page }) => {
  const disk = new Disk();
  disk.put('C:/docs/essay.ntx', noteFile('draft one'));
  await openDesktop(page, disk);
  disk.pick = 'C:/docs/essay.ntx';
  await ed(page, (e) => e.files.openNote());
  await expect.poll(() => text(page)).toBe('draft one');
  disk.full = 'the disk is full';
  disk.answer = false;
  await type(page, '!');
  await closeWindow(page);
  await expect.poll(() => disk.asked.some((q) => q.includes("couldn't be saved"))).toBe(true);
  await page.waitForTimeout(300);
  expect(disk.closed).toBe(false);
  expect(disk.heard).toBe(1);
});

test('save as asks where, adds .ntx, and the note is saved there from then on', async ({ page }) => {
  const disk = new Disk();
  await openDesktop(page, disk);
  await type(page, 'a new note');
  disk.pick = 'C:/docs/new one';
  await ed(page, (e) => e.files.saveNoteAs());
  await expect.poll(() => disk.text('C:/docs/new one.ntx') ?? '').toContain('a new note');
  await type(page, ', edited');
  await saved(page);
  expect(disk.text('C:/docs/new one.ntx')).toContain('a new note, edited');
  expect(disk.refused).toEqual([]);
});

/** A note with an image from a link, as a figure. */
const withLinkedImage = (page: Page, src = URL_) =>
  page.evaluate((src) => {
    const e = (window as any).__nx.ed;
    e.doc.blocks = [{ id: 'im', kind: 'img', items: [], src }, { id: 'p1', kind: 'p', items: [] }];
    e.b = 1;
    e.o = 0;
    e.touch();
  }, src);

test('an image from a link is fetched by the app and shown; with images from links off it isn’t fetched at all', async ({ page }) => {
  const disk = new Disk();
  disk.web.set(URL_, { type: 'image/gif', bytes: GIF });
  await openDesktop(page, disk);
  await withLinkedImage(page);
  const img = page.locator('.figure img');
  await expect(img).toHaveAttribute('src', /^blob:/);
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
  // off: not shown, another not fetched, and it says what it is
  await ed(page, (e) => e.updateConfig({ linkImages: false }));
  await expect(img).not.toHaveAttribute('src', /./);
  const other = 'https://pictures.example/other.gif';
  disk.web.set(other, { type: 'image/gif', bytes: GIF });
  await withLinkedImage(page, other);
  await page.waitForTimeout(300);
  await expect(img).not.toHaveAttribute('src', /./);
  await expect(img).toHaveAttribute('alt', 'image from a link, not loaded');
  expect(disk.fetched).toEqual([URL_]);
});

test('an image link typed in the desktop app is fetched by the app and kept in the note', async ({ page }) => {
  const disk = new Disk();
  disk.web.set(URL_, { type: 'image/gif', bytes: GIF });
  await openDesktop(page, disk);
  await type(page, `![a dot](${URL_})`);
  await expect.poll(() => ed(page, (e) => e.doc.blocks[0].src)).toMatch(/^data:image\/gif/);
});
