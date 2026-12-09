// The notes explorer (ctrl+shift+e): the folders and notes kept in the browser, as a tree down
// the left of the window.
import { test, expect, open, fresh, type, text, ed, saved, until } from './helpers';
import type { Page } from '@playwright/test';

/** A note made and kept, with this text. */
async function note(page: Page, t: string) {
  await fresh(page);
  await type(page, t);
  await saved(page);
}

const rows = (page: Page) => page.locator('.explorer .row .name');

test('ctrl+shift+e shows the folders and notes as a tree, the open note marked; a click opens a note, and the keys go to it', async ({ page }) => {
  await open(page);
  await note(page, 'Groups');
  await note(page, 'Limits');
  await ed(page, (e) => e.files.moveKept(e.file.id, 'calculus'));
  await page.keyboard.press('Control+Shift+e');
  // (the open note's folder opened, to show it)
  await expect(rows(page)).toHaveText(['calculus', 'Limits', 'Groups']);
  await expect(page.locator('.explorer .row.current .name')).toHaveText('Limits');
  await expect(page.locator('.explorer .row.folder .count')).toHaveText('1');
  await page.locator('.explorer .row', { hasText: 'Groups' }).click();
  await expect.poll(() => text(page)).toBe('Groups');
  await expect(page.locator('.explorer .row.current .name')).toHaveText('Groups');
  await page.keyboard.press('Control+End');
  await type(page, ' and rings');
  await expect.poll(() => text(page)).toBe('Groups and rings');
  // a folder clicked closes; closed, it's kept so after a reload, the explorer too
  await page.locator('.explorer .row', { hasText: 'calculus' }).click();
  await expect(rows(page)).toHaveText(['calculus', 'Groups and rings']);
  await saved(page);
  await page.reload();
  await until(page, () => (window as any).__nx);
  await expect(rows(page)).toHaveText(['calculus', 'Groups and rings']);
});

test('with the keys in the explorer: arrows pick, enter opens, F2 renames, esc goes back to the note; ctrl+shift+e there hides it', async ({ page }) => {
  await open(page);
  await note(page, 'alpha');
  await note(page, 'beta');
  await page.keyboard.press('Control+Shift+e');
  await expect(page.locator('.explorer .row.sel .name')).toHaveText('beta');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.explorer .row.sel .name')).toHaveText('alpha');
  await page.keyboard.press('F2');
  await page.keyboard.type('first');
  await page.keyboard.press('Enter');
  await expect(page.locator('.explorer .row.sel .name')).toHaveText('first');
  await page.keyboard.press('Enter');
  await expect.poll(() => text(page)).toBe('alpha');
  // (opened: the keys in the note)
  await page.keyboard.press('Control+End');
  await type(page, '!');
  await expect.poll(() => text(page)).toBe('alpha!');
  expect(await ed(page, (e) => e.file.name)).toBe('first');
  // back in it, and out with esc
  await page.keyboard.press('Control+Shift+e');
  await expect(page.locator('.explorer')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await type(page, '?');
  await expect.poll(() => text(page)).toBe('alpha!?');
  await page.keyboard.press('Control+Shift+e');
  await page.keyboard.press('Control+Shift+e');
  await expect(page.locator('.explorer')).toHaveCount(0);
});

test('a new folder from the explorer, a note dragged into it, and the folder deleted with ✕ twice', async ({ page }) => {
  await open(page);
  await note(page, 'Topology');
  await page.keyboard.press('Control+Shift+e');
  await page.locator('.explorer .foot button', { hasText: '+ folder' }).click();
  await page.keyboard.type('spaces');
  await page.keyboard.press('Enter');
  await expect(rows(page)).toHaveText(['spaces', 'Topology']);
  await page.locator('.explorer .row', { hasText: 'Topology' }).dragTo(page.locator('.explorer .row', { hasText: 'spaces' }));
  await expect(rows(page)).toHaveText(['spaces', 'Topology']);
  await expect(page.locator('.explorer .row.note')).toHaveCSS('padding-left', '18px');
  expect(await ed(page, (e) => e.file.folder)).toBe('spaces');
  const folder = page.locator('.explorer .row.folder');
  await folder.hover();
  await folder.locator('.icon.danger').click();
  await folder.locator('.confirm', { hasText: 'delete with 1 note' }).click();
  // (the note open in it closed: a new one in its place)
  await expect(rows(page)).toHaveText(['untitled']);
  expect(await ed(page, (e) => e.file.folder)).toBe('');
});

test('the toolbar’s ☰ shows and hides the explorer, and its files menu lists no notes (they’re in ctrl+o and the explorer)', async ({ page }) => {
  await open(page);
  await note(page, 'Rings');
  await note(page, 'Fields');
  await page.locator('.toolbar .b-explorer').click();
  await expect(rows(page)).toHaveText(['Fields', 'Rings']);
  await page.locator('.toolbar .b-files').click();
  const menu = page.locator('.dmenu .opt .name');
  await expect(menu.first()).toHaveText('new note…');
  await expect(menu).toContainText(['recent notes…', 'download']);
  await expect(menu.filter({ hasText: /^(Rings|Fields)$/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.locator('.toolbar .b-explorer').click();
  await expect(page.locator('.explorer')).toHaveCount(0);
});

test('the files menu’s "new folder" names one in the explorer, \move puts the open note in it, and F2 renames it there', async ({ page }) => {
  await open(page);
  await note(page, 'Rings');
  await page.locator('.toolbar .b-files').click();
  await page.locator('.dmenu .opt', { hasText: 'new folder' }).click();
  await expect(page.locator('.explorer .rename')).toBeFocused();
  await page.keyboard.type('algebra');
  await page.keyboard.press('Enter');
  await expect(rows(page)).toHaveText(['algebra', 'Rings']);
  // \move: the folders, in the palette
  await page.locator('.explorer .row', { hasText: 'Rings' }).click();
  await type(page, String.fromCharCode(92) + 'move');
  await page.keyboard.press('Enter');
  await expect(page.locator('.palette .opt .name')).toHaveText(['algebra']);
  await page.keyboard.press('Enter');
  await expect.poll(() => ed(page, (e) => e.file.folder)).toBe('algebra');
  await expect(rows(page)).toHaveText(['algebra', 'Rings']);
  await expect(page.locator('.explorer .row.note')).toHaveCSS('padding-left', '18px');
  // a folder typed that isn't there: made
  await type(page, String.fromCharCode(92) + 'move');
  await page.keyboard.press('Enter');
  await page.keyboard.type('rings and fields');
  await page.keyboard.press('Enter');
  await expect.poll(() => ed(page, (e) => e.file.folder)).toBe('rings and fields');
  // renamed with F2: its note goes with it
  await page.locator('.explorer .row', { hasText: 'rings and fields' }).click();
  await page.keyboard.press('F2');
  await page.keyboard.type('fields');
  await page.keyboard.press('Enter');
  await expect.poll(() => ed(page, (e) => e.file.folder)).toBe('fields');
});

test('a folder deleted with its notes: they wait under “recently deleted” (the files menu), and go back into it restored', async ({ page }) => {
  await open(page);
  await note(page, 'Rings');
  await ed(page, (e) => e.files.moveKept(e.file.id, 'algebra'));
  // (a new note goes in the open note's folder: this one back at the top)
  await note(page, 'Other');
  await ed(page, (e) => e.files.moveKept(e.file.id, ''));
  await page.keyboard.press('Control+Shift+e');
  await expect(page.locator('.explorer')).toBeFocused();
  await expect(rows(page)).toHaveText(['algebra', 'Other']);
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.explorer .row.sel .name')).toHaveText('algebra');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Delete');
  await expect(rows(page)).toHaveText(['Other']);
  await page.locator('.toolbar .b-files').click();
  await page.locator('.dmenu .opt', { hasText: 'recently deleted…' }).click();
  await expect(page.locator('.panel .title')).toContainText('recently deleted');
  await expect(page.locator('.panel .row', { hasText: 'Rings' }).locator('.where')).toHaveText('algebra');
  await page.locator('.panel .row', { hasText: 'Rings' }).click();
  await expect.poll(() => text(page)).toBe('Rings');
  await expect(rows(page)).toHaveText(['algebra', 'Rings', 'Other']);
});

test('a press in the explorer closes an open menu (the files menu too)', async ({ page }) => {
  await open(page);
  await note(page, 'Rings');
  await page.locator('.toolbar .b-explorer').click();
  await page.locator('.toolbar .b-files').click();
  await expect(page.locator('.dmenu')).toBeVisible();
  // (at the explorer's left edge: the menu covers the rest of it)
  await page.locator('.explorer .list').click({ position: { x: 8, y: 200 } });
  await expect(page.locator('.dmenu')).toHaveCount(0);
  // (the files button again: closed, as it was opened)
  await page.locator('.toolbar .b-files').click();
  await expect(page.locator('.dmenu')).toBeVisible();
  await page.locator('.toolbar .b-files').click();
  await expect(page.locator('.dmenu')).toHaveCount(0);
});

/** The panes: each one's text, and which is active. */
const panes = (page: Page) =>
  page.evaluate(() =>
    (window as any).__nx.ws.panes.map((p: any) => ({
      text: p.kind === 'note' ? p.ed.doc.blocks.map((b: any) => b.items.map((i: any) => i.ch ?? '$').join('')).join('\n') : p.name,
      active: p.id === (window as any).__nx.ws.activeId,
    })),
  );

/** A note in the explorer dragged onto a pane, at a share of its width (0 its left edge, 1 its right). */
async function dragOnto(page: Page, name: string, pane: number, x: number) {
  const target = page.locator('.pane').nth(pane);
  const box = (await target.boundingBox())!;
  await page.locator('.explorer .row', { hasText: name }).dragTo(target, { targetPosition: { x: box.width * x, y: box.height / 2 } });
}

test('a note dragged from the explorer onto a pane’s right or left side opens in a new pane there; onto its middle, in that pane', async ({ page }) => {
  await open(page);
  for (const t of ['Alpha', 'Beta', 'Gamma']) await note(page, t);
  await page.locator('.toolbar .b-explorer').click();
  await dragOnto(page, 'Alpha', 0, 0.9);
  await expect.poll(() => panes(page)).toEqual([
    { text: 'Gamma', active: false },
    { text: 'Alpha', active: true },
  ]);
  await dragOnto(page, 'Beta', 0, 0.1);
  await expect.poll(() => panes(page)).toEqual([
    { text: 'Beta', active: true },
    { text: 'Gamma', active: false },
    { text: 'Alpha', active: false },
  ]);
  // onto a middle, a note open in a pane already: that pane, made active
  await dragOnto(page, 'Gamma', 2, 0.5);
  await expect.poll(() => panes(page)).toEqual([
    { text: 'Beta', active: false },
    { text: 'Gamma', active: true },
    { text: 'Alpha', active: false },
  ]);
  expect(await page.locator('.pane .dropzone').count()).toBe(0);
});

test('a note dragged onto the middle of a pane opens there; the open note dragged to a side opens a second view of it', async ({ page }) => {
  await open(page);
  for (const t of ['Alpha', 'Beta']) await note(page, t);
  await page.locator('.toolbar .b-explorer').click();
  await dragOnto(page, 'Alpha', 0, 0.5);
  await expect.poll(() => panes(page)).toEqual([{ text: 'Alpha', active: true }]);
  await dragOnto(page, 'Alpha', 0, 0.9);
  await expect.poll(() => panes(page)).toEqual([
    { text: 'Alpha', active: false },
    { text: 'Alpha', active: true },
  ]);
  // (the same note: typing in one shows in both)
  await page.keyboard.press('Control+End');
  await type(page, '!');
  await expect.poll(() => panes(page)).toEqual([
    { text: 'Alpha!', active: false },
    { text: 'Alpha!', active: true },
  ]);
});

test('closing one of three panes shares the room equally between the two left', async ({ page }) => {
  await open(page);
  for (const t of ['Alpha', 'Beta', 'Gamma']) await note(page, t);
  await page.locator('.toolbar .b-explorer').click();
  await dragOnto(page, 'Alpha', 0, 0.9);
  await dragOnto(page, 'Beta', 1, 0.9);
  await expect(page.locator('.pane')).toHaveCount(3);
  await page.locator('.pane').nth(1).locator('.phead .close').click();
  await expect(page.locator('.pane')).toHaveCount(2);
  const [a, b] = await page.locator('.pane').evaluateAll((ps) => ps.map((p) => p.getBoundingClientRect().width));
  expect(Math.abs(a - b)).toBeLessThan(2);
});

test('the explorer fades with the toolbar while typing, and comes back when the mouse moves', async ({ page }) => {
  await open(page);
  await note(page, 'Alpha');
  await page.locator('.toolbar .b-explorer').click();
  await type(page, ' more');
  await expect(page.locator('.explorer.quiet')).toHaveCount(1);
  await expect(page.locator('.toolbar.quiet')).toHaveCount(1);
  await page.mouse.move(400, 300);
  await page.mouse.move(420, 320);
  await expect(page.locator('.explorer.quiet')).toHaveCount(0);
});

test('a double click on the explorer’s empty space makes a note and names it; enter goes on to write in it', async ({ page }) => {
  await open(page);
  await note(page, 'Alpha');
  await page.locator('.toolbar .b-explorer').click();
  await page.locator('.explorer .list').dblclick({ position: { x: 100, y: 300 } });
  await expect(page.locator('.explorer .rename')).toBeFocused();
  // (nothing picked as words by the double click)
  expect(await page.evaluate(() => String(getSelection()))).toBe('');
  await page.keyboard.type('Beta');
  await page.keyboard.press('Enter');
  await expect.poll(() => ed(page, (e) => e.file.name)).toBe('Beta');
  await expect(rows(page)).toHaveText(['Alpha', 'Beta']);
  await type(page, 'written');
  await expect.poll(() => text(page)).toBe('written');
});

test('after typing in the explorer, a click in the note sends the keys there again', async ({ page }) => {
  await open(page);
  await note(page, 'Alpha');
  await page.keyboard.press('Control+Shift+e');
  await expect(page.locator('.explorer')).toBeFocused();
  // renaming, then a click in the note (the name kept)
  await page.keyboard.press('F2');
  await page.keyboard.type('First');
  const at = (await page.locator('.block').first().boundingBox())!;
  await page.mouse.click(at.x + at.width - 5, at.y + at.height / 2);
  await expect.poll(() => ed(page, (e) => e.file.name)).toBe('First');
  await type(page, '!');
  await expect.poll(() => text(page)).toBe('Alpha!');
  // the keys in the explorer (arrows), then a click in the note
  await page.keyboard.press('Control+Shift+e');
  await page.keyboard.press('ArrowUp');
  await page.mouse.click(at.x + at.width - 5, at.y + at.height / 2);
  await type(page, '?');
  await expect.poll(() => text(page)).toBe('Alpha!?');
});

test('a note made by a double click and left unnamed (a click elsewhere, or esc) is dropped, and the note before it opened again', async ({ page }) => {
  await open(page);
  await note(page, 'Alpha');
  await page.locator('.toolbar .b-explorer').click();
  await page.locator('.explorer .list').dblclick({ position: { x: 100, y: 300 } });
  await expect(page.locator('.explorer .rename')).toBeFocused();
  await expect(page.locator('.explorer .row')).toHaveCount(2);
  // a click in the note
  const at = (await page.locator('.block').first().boundingBox())!;
  await page.mouse.click(at.x + 5, at.y + at.height / 2);
  await expect(rows(page)).toHaveText(['Alpha']);
  await expect.poll(() => text(page)).toBe('Alpha');
  // esc
  await page.locator('.explorer .list').dblclick({ position: { x: 100, y: 300 } });
  await expect(page.locator('.explorer .rename')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(rows(page)).toHaveText(['Alpha']);
  await expect.poll(() => text(page)).toBe('Alpha');
  expect((await page.evaluate(() => (window as any).__nx.ws.panes.length))).toBe(1);
});

test('the app’s shortcuts work with the keys in the explorer; ones that edit the note don’t', async ({ page }) => {
  await open(page);
  await note(page, 'Alpha');
  const explorer = page.locator('.explorer');
  const back = async () => {
    await page.keyboard.press('Control+Shift+e');
    await expect(explorer).toBeFocused();
  };
  await back();
  // zoom, the outline and focus mode: the keys stay in the explorer
  await page.keyboard.press('Control+=');
  expect(await ed(page, (e) => e.zoom)).toBeCloseTo(1.1);
  await page.keyboard.press('Control+0');
  expect(await ed(page, (e) => e.zoom)).toBe(1);
  await page.keyboard.press('Control+Shift+o');
  expect(await ed(page, (e) => e.sections.showOutline)).toBe(true);
  await page.keyboard.press('Control+Shift+f');
  expect(await ed(page, (e) => e.focus)).toBe(true);
  await page.keyboard.press('Control+Shift+f');
  await expect(explorer).toBeFocused();
  // undo and typing don't reach the note
  await page.keyboard.press('Control+z');
  await page.keyboard.press('x');
  expect(await text(page)).toBe('Alpha');
  // help and settings open, and esc closes them
  for (const [key, shown] of [['F1', '.help'], ['Control+,', '[role=dialog][aria-label=settings]']]) {
    await page.keyboard.press(key);
    await expect(page.locator(shown).first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator(shown)).toHaveCount(0);
    await back();
  }
  // find, typed into at once
  await page.keyboard.press('Control+f');
  await expect(page.locator('.findbar input').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await back();
  // the list of notes, and the palette
  await page.keyboard.press('Control+o');
  await expect.poll(() => ed(page, (e) => e.showNotes)).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => ed(page, (e) => e.showNotes)).toBe(false);
  await back();
  await page.keyboard.press('Control+k');
  await expect.poll(() => ed(page, (e) => e.mode)).toBe('palette');
  await page.keyboard.press('Escape');
  await back();
  // the same note in a second pane
  await page.keyboard.press('Control+Shift+Backslash');
  await expect(page.locator('[data-pane]')).toHaveCount(2);
  await expect(explorer).not.toBeFocused();
});

/** Every note read at once, text and all, counted (window.__fullReads). */
function countFullReads() {
  const real = IDBObjectStore.prototype.getAll;
  (window as any).__fullReads = 0;
  IDBObjectStore.prototype.getAll = function (this: IDBObjectStore, ...a: unknown[]) {
    if (this.name === 'notes') (window as any).__fullReads++;
    return real.apply(this, a as Parameters<typeof real>);
  };
}
const fullReads = (page: Page) => page.evaluate(() => (window as any).__fullReads as number);
const listed = (page: Page, name: string) => page.locator('.explorer .row .name', { hasText: name });

test('saving as you type reads only the note saved: the explorer keeps up without reading every note again', async ({ page }) => {
  await page.addInitScript(countFullReads);
  await open(page);
  await note(page, 'Groups');
  await note(page, 'Limits');
  await page.keyboard.press('Control+Shift+e');
  await expect(listed(page, 'Groups')).toBeVisible();
  await expect(listed(page, 'Limits')).toBeVisible();
  const before = await fullReads(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+End');
  await type(page, ' and series');
  await saved(page);
  await expect(listed(page, 'Limits and series')).toBeVisible();
  await note(page, 'Rings');
  await expect(listed(page, 'Rings')).toBeVisible();
  await ed(page, (e) => e.files.moveKept(e.file.id, 'algebra'));
  await expect(listed(page, 'algebra')).toBeVisible();
  expect(await fullReads(page)).toBe(before);
});

test('another window keeps its list of notes right as this one saves, renames, moves and deletes them, without reading every note again', async ({ page, context }) => {
  await context.addInitScript(countFullReads);
  await open(page);
  await note(page, 'Groups');
  const other = await context.newPage();
  await open(other);
  await other.keyboard.press('Control+Shift+e');
  await expect(listed(other, 'Groups')).toBeVisible();
  const before = await fullReads(other);
  await page.bringToFront();
  await note(page, 'Limits');
  await expect(listed(other, 'Limits')).toBeVisible();
  const id = await ed(page, (e) => e.file.id);
  await page.evaluate((id) => (window as any).__nx.ed.files.renameKept(id, 'Sequences'), id);
  await expect(listed(other, 'Sequences')).toBeVisible();
  await page.evaluate((id) => (window as any).__nx.ed.files.moveKept(id, 'calculus'), id);
  await expect(listed(other, 'calculus')).toBeVisible();
  await page.evaluate((id) => (window as any).__nx.ed.files.deleteKept(id), id);
  await expect(listed(other, 'calculus')).toHaveCount(0);
  await expect(listed(other, 'Groups')).toBeVisible();
  expect(await fullReads(other)).toBe(before);
});
