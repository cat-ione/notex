// Notes kept in the browser: saved as you type, listed with ctrl+o, renamed, deleted, and
// tied to files on disk where the browser can (the file pickers are stood in for by the
// browser's private file storage, which hands out real file handles).
import { test, expect, open, fresh, type, text, ed, saved } from './helpers';
import { zip } from '../../src/lib/zip';
import type { Page } from '@playwright/test';

type Kept = { id: string; name: string; title: string; file?: string; folder?: string };

/** The notes kept in the browser's database (not those deleted), newest first. */
function kept(page: Page): Promise<Kept[]> {
  return page.evaluate(
    () =>
      new Promise<Kept[]>((ok, fail) => {
        const r = indexedDB.open('notex');
        r.onupgradeneeded = () => r.result.createObjectStore('notes', { keyPath: 'id' });
        r.onerror = () => fail(r.error);
        r.onsuccess = () => {
          const all = r.result.transaction('notes', 'readonly').objectStore('notes').getAll();
          all.onsuccess = () => {
            r.result.close();
            ok((all.result as any[]).filter((n) => !n.deleted).sort((a, b) => b.updated - a.updated).map(({ id, name, title, file, folder }) => ({ id, name, title, file, folder })));
          };
        };
      }),
  );
}

/** File pickers that hand out files in the browser's private storage. */
async function fakePickers(page: Page) {
  await page.addInitScript(() => {
    const dir = () => navigator.storage.getDirectory();
    (window as any).showSaveFilePicker = async (o: { suggestedName: string }) => (await dir()).getFileHandle((window as any).__saveAs ?? o.suggestedName, { create: true });
    (window as any).showOpenFilePicker = async () => [await (await dir()).getFileHandle((window as any).__openName)];
  });
}

/** A file's text in the browser's private storage. */
function fileText(page: Page, name: string) {
  return page.evaluate(async (name) => {
    const h = await (await navigator.storage.getDirectory()).getFileHandle(name);
    return (await h.getFile()).text();
  }, name);
}

const panelRows = (page: Page) => page.locator('.panel .row .name');

test('the welcome note is kept only once it is edited', async ({ page }) => {
  await open(page, '', { welcome: true });
  await page.waitForTimeout(800);
  expect(await kept(page)).toEqual([]);
  await page.keyboard.press('Control+End');
  await type(page, ' and more');
  await saved(page);
  const notes = await kept(page);
  expect(notes).toHaveLength(1);
  expect(notes[0].name).toBe('welcome');
});

test('a new note is kept as you type and comes back after a reload', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'Group theory, lecture 1');
  await saved(page);
  expect((await kept(page)).map((n) => n.title)).toEqual(['Group theory, lecture 1']);
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  expect(await text(page)).toBe('Group theory, lecture 1');
});

test('ctrl+o lists the notes; untitled ones by their first line', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'first note');
  await saved(page);
  await fresh(page);
  await type(page, 'second note');
  await saved(page);
  await page.keyboard.press('Control+o');
  await expect(page.locator('.panel')).toBeVisible();
  await expect(panelRows(page)).toHaveText(['second note', 'first note', '+ new note', '+ new folder', 'open a file…', 'the welcome note', 'note history…', 'import notes…']);
  // the latest other note is picked: enter goes back to it
  await expect(page.locator('.panel .row.sel .name')).toHaveText('first note');
});

test('opening another note from the list, by keys', async ({ page }) => {
  await open(page, '', { welcome: true });
  await fresh(page);
  await type(page, 'alpha');
  await saved(page);
  await fresh(page);
  await type(page, 'beta');
  await saved(page);
  // ctrl+o, enter: back to the other note, and again
  await page.keyboard.press('Control+o');
  await page.keyboard.press('Enter');
  await expect(page.locator('.panel')).toHaveCount(0);
  expect(await text(page)).toBe('alpha');
  await page.keyboard.press('Control+o');
  await page.keyboard.press('Enter');
  expect(await text(page)).toBe('beta');
  // or pick by arrows: down from the other note is the next one (here: + new note)
  await page.keyboard.press('Control+o');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.panel .row.sel .name')).toHaveText('beta');
  await page.keyboard.press('Enter');
  expect(await text(page)).toBe('beta');
});

test('typing in the list filters it', async ({ page }) => {
  await open(page);
  for (const t of ['linear algebra', 'real analysis', 'algebraic topology']) {
    await fresh(page);
    await type(page, t);
    await saved(page);
  }
  await page.keyboard.press('Control+o');
  await page.keyboard.type('algebra');
  await expect(panelRows(page)).toHaveText(['algebraic topology', 'linear algebra', '+ new note', '+ new folder', 'open a file…', 'the welcome note', 'note history…', 'import notes…']);
  await page.keyboard.press('Enter');
  expect(await text(page)).toBe('algebraic topology');
});

test('renaming a note with F2, kept after a reload', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'notes from monday');
  await saved(page);
  await page.keyboard.press('Control+o');
  await expect(page.locator('.panel .row.sel .name')).toHaveText('notes from monday');
  await page.keyboard.press('F2');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Monday');
  await page.keyboard.press('Enter');
  await expect(page.locator('.panel .row.sel .name')).toHaveText('Monday');
  await page.keyboard.press('Escape');
  await expect(page.locator('.toolbar .note')).toContainText('Monday');
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  expect(await ed(page, (e) => e.file.name)).toBe('Monday');
  expect((await kept(page))[0].name).toBe('Monday');
});

test('deleting takes del twice; deleting the open note opens the next', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'keep me');
  await saved(page);
  await fresh(page);
  await type(page, 'delete me');
  await saved(page);
  await page.keyboard.press('Control+o');
  await page.keyboard.press('ArrowUp'); // the open note
  await expect(page.locator('.panel .row.sel .name')).toHaveText('delete me');
  await page.keyboard.press('Delete');
  await expect(page.locator('.panel .warn')).toBeVisible();
  expect(await kept(page)).toHaveLength(2);
  await page.keyboard.press('Delete');
  await expect(panelRows(page)).toHaveText(['keep me', '+ new note', '+ new folder', 'open a file…', 'the welcome note', 'note history…', 'import notes…', 'recently deleted…']);
  expect((await kept(page)).map((n) => n.title)).toEqual(['keep me']);
  expect(await text(page)).toBe('keep me');
});

test('escape cancels a pending delete', async ({ page }) => {
  await open(page, '', { welcome: true });
  await fresh(page);
  await type(page, 'precious');
  await saved(page);
  await page.keyboard.press('Control+o');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Escape');
  await expect(page.locator('.panel .warn')).toHaveCount(0);
  await expect(page.locator('.panel')).toBeVisible();
  expect(await kept(page)).toHaveLength(1);
});

test('+ new note in the list starts an empty note', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'old');
  await saved(page);
  await page.keyboard.press('Control+o');
  await page.locator('.panel .row', { hasText: '+ new note' }).click();
  await expect.poll(() => text(page)).toBe('');
  await type(page, 'new');
  await saved(page);
  expect((await kept(page)).map((n) => n.title)).toEqual(['new', 'old']);
});

test('a note from before notes were kept in the browser is kept', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    const doc = { blocks: [{ id: 'b1', kind: 'p', items: [...'an old note'].map((ch, i) => ({ t: 'c', ch, id: 'c' + i })) }], arrows: [], marks: [] };
    localStorage.setItem('notex.doc.v1', JSON.stringify(doc));
    localStorage.setItem('notex.file', JSON.stringify({ path: null, name: 'untitled', dirty: true }));
  });
  await open(page);
  expect(await text(page)).toBe('an old note');
  await expect.poll(async () => (await kept(page)).map((n) => n.title)).toEqual(['an old note']);
});

test('ctrl+s saves to a file, then every edit saves there too', async ({ page }) => {
  await fakePickers(page);
  await open(page);
  await fresh(page);
  await type(page, 'to disk');
  await page.evaluate(() => ((window as any).__saveAs = 'lecture.ntx'));
  await page.keyboard.press('Control+s');
  await expect.poll(() => fileText(page, 'lecture.ntx').catch(() => '')).toContain('to disk');
  expect(await ed(page, (e) => e.file.name)).toBe('lecture');
  await type(page, ' and back');
  await saved(page);
  await expect.poll(() => fileText(page, 'lecture.ntx')).toContain('to disk and back');
  expect((await kept(page))[0].file).toBe('lecture.ntx');
  await expect(page.locator('.toolbar .note')).toHaveAttribute('data-tip', 'your notes · saved in this browser and in lecture.ntx');
  // after a reload it still saves to the file
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  await page.keyboard.press('Control+End');
  await type(page, '!');
  await saved(page);
  await expect.poll(() => fileText(page, 'lecture.ntx')).toContain('to disk and back!');
});

test('opening a file from the list keeps it, and opening it again finds the same note', async ({ page }) => {
  await fakePickers(page);
  await open(page);
  // a file on disk, written by an earlier save
  await fresh(page);
  await type(page, 'from a file');
  await page.evaluate(() => ((window as any).__saveAs = 'old.ntx'));
  await page.keyboard.press('Control+s');
  await expect.poll(() => fileText(page, 'old.ntx').catch(() => '')).toContain('from a file');
  await fresh(page);
  await type(page, 'something else');
  await saved(page);
  await page.evaluate(() => ((window as any).__openName = 'old.ntx'));
  await page.keyboard.press('Control+o');
  await page.locator('.panel .row', { hasText: 'open a file' }).click();
  await expect.poll(() => text(page)).toBe('from a file');
  expect(await kept(page)).toHaveLength(2);
  await expect(page.locator('.panel')).toHaveCount(0);
});

test('without file pickers, ctrl+s downloads the note', async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as any).showSaveFilePicker;
    delete (window as any).showOpenFilePicker;
  });
  await open(page);
  await fresh(page);
  await type(page, 'download me');
  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const d = await download;
  expect(d.suggestedFilename()).toBe('untitled.ntx');
  // and it's kept in the browser all the same
  await saved(page);
  expect((await kept(page))[0].title).toBe('download me');
});

test('in the filter, del deletes text first, and only then the note', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'abc note');
  await saved(page);
  await page.keyboard.press('Control+o');
  await page.keyboard.type('abc');
  await page.keyboard.press('Home');
  await page.keyboard.press('Delete');
  await expect(page.locator('.panel input')).toHaveValue('bc');
  await expect(page.locator('.panel .warn')).toHaveCount(0);
  await page.keyboard.press('End');
  await page.keyboard.press('Delete');
  await expect(page.locator('.panel .warn')).toHaveText('del again to delete');
});

test('with the mouse: ✕ turns into a delete button, no key text; moving away cancels', async ({ page }) => {
  await open(page);
  for (const t of ['stays', 'goes']) {
    await fresh(page);
    await type(page, t);
    await saved(page);
  }
  await page.keyboard.press('Control+o');
  const row = page.locator('.panel .row', { hasText: 'goes' });
  await row.hover();
  await row.locator('.icon.danger').click();
  await expect(row.locator('.confirm')).toHaveText('delete');
  await expect(page.locator('.panel .warn')).toHaveCount(0);
  await expect(page.locator('.panel .foot')).toHaveCount(0);
  // away and back: it asks again
  await page.locator('.panel .title').hover();
  await expect(row.locator('.confirm')).toHaveCount(0);
  await row.hover();
  await row.locator('.icon.danger').click();
  await row.locator('.confirm').click();
  await expect(panelRows(page)).toHaveText(['stays', '+ new note', '+ new folder', 'open a file…', 'the welcome note', 'note history…', 'import notes…', 'recently deleted…']);
  expect((await kept(page)).map((n) => n.title)).toEqual(['stays']);
});

test('the keys are listed once keys are used, and not after the mouse', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Control+o');
  await expect(page.locator('.panel .foot')).toBeVisible();
  await page.locator('.panel .title').click();
  await expect(page.locator('.panel .foot')).toHaveCount(0);
  await expect(page.locator('.panel kbd')).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.panel .foot')).toBeVisible();
});

test('the welcome note can be brought back from the list', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'mine');
  await saved(page);
  await page.keyboard.press('Control+o');
  await page.locator('.panel .row', { hasText: 'the welcome note' }).click();
  await expect(page.locator('.panel')).toHaveCount(0);
  await expect(page.locator('.block.h1')).toContainText('notex');
  expect(await ed(page, (e) => e.file.name)).toBe('welcome');
  // the note before it is still kept
  expect((await kept(page)).map((n) => n.title)).toContain('mine');
});

/** Pick `files` in the file dialog that clicking `row` (in the list of notes) opens. */
async function pickFor(page: Page, row: string, files: { name: string; bytes: number[] }[]) {
  // (the dialog stood in for: the files handed to the input it would fill)
  await page.evaluate((files) => {
    const click = HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click = function (this: HTMLInputElement) {
      if (this.type !== 'file') return click.call(this);
      HTMLInputElement.prototype.click = click;
      const dt = new DataTransfer();
      for (const f of files) dt.items.add(new File([new Uint8Array(f.bytes)], f.name));
      this.files = dt.files;
      this.dispatchEvent(new Event('change'));
    };
  }, files);
  await page.locator('.panel .row', { hasText: row }).click();
}

const bytesOf = (s: string) => Array.from(new TextEncoder().encode(s));

test('importing a zip of notes (as older versions’ backups are) brings them in, in its folders, and again adds nothing', async ({ page }) => {
  await fakePickers(page);
  await open(page);
  // (a backup as older versions made: a zip of note files, named as the list named them)
  const note = (t: string) => JSON.stringify({ format: 'notex', version: 2, blocks: [{ kind: 'p', content: [t] }], arrows: [] });
  const zipped = Array.from(zip([{ name: 'first note.ntx', data: new TextEncoder().encode(note('first note')) }, { name: 'week 2/second note.ntx', data: new TextEncoder().encode(note('second note')) }]));
  await page.keyboard.press('Control+o');
  await pickFor(page, 'import notes…', [{ name: 'notes.zip', bytes: zipped }]);
  await expect.poll(() => ed(page, (e) => e.message)).toBe('2 notes imported');
  // (a note in a folder in the zip: in that folder here)
  expect((await kept(page)).map((n) => [n.title, n.folder]).sort()).toEqual([['first note', ''], ['second note', 'week 2']]);
  await pickFor(page, 'import notes…', [{ name: 'notes.zip', bytes: zipped }]);
  await expect.poll(() => ed(page, (e) => e.message)).toBe('0 notes imported, 2 already here');
  expect(await kept(page)).toHaveLength(2);
  // an imported note opens as it was
  await page.locator('.panel .row', { hasText: 'first note' }).click();
  await expect.poll(() => text(page)).toBe('first note');
});

test('importing takes markdown files too, each a note named after its file', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Control+o');
  await pickFor(page, 'import notes…', [{ name: 'groups.md', bytes: bytesOf('# Groups\n\nA group is a set.\n') }]);
  await expect.poll(() => ed(page, (e) => e.message)).toBe('1 note imported');
  expect((await kept(page)).map((n) => [n.name, n.title])).toEqual([['groups', 'Groups']]);
});

test('once a note is kept, the browser is asked to keep the notes for good', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__asked = 0;
    navigator.storage.persisted = async () => false;
    navigator.storage.persist = async () => ((window as any).__asked++, false);
  });
  await open(page);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as any).__asked)).toBe(0);
  await fresh(page);
  await type(page, 'worth keeping');
  await saved(page);
  await expect.poll(() => page.evaluate(() => (window as any).__asked)).toBe(1);
  // (when the browser said no, the list says so)
  await page.keyboard.press('Control+o');
  await expect(page.locator('.panel .title')).toContainText('which may clear them, so back them up');
});

/** A note made and kept, with this text. */
async function note(page: Page, t: string) {
  await fresh(page);
  await type(page, t);
  await saved(page);
}

/** In the open list of notes: a new folder, named `name`, in the folder shown. */
async function newFolder(page: Page, name: string) {
  await page.locator('.panel .row', { hasText: '+ new folder' }).click();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(page.locator('.panel .row .name.folder', { hasText: name })).toBeVisible();
}

test('folders: a new folder from the list, a note moved into it with ctrl+m, and the list opens in the open note’s folder', async ({ page }) => {
  await open(page);
  await note(page, 'Limits');
  await note(page, 'Groups');
  await page.keyboard.press('Control+o');
  await newFolder(page, 'calculus');
  await expect(panelRows(page)).toHaveText(['calculus', 'Groups', 'Limits', '+ new note', '+ new folder', 'open a file…', 'the welcome note', 'note history…', 'import notes…']);
  await expect(page.locator('.panel .row', { hasText: 'calculus' }).locator('.when')).toHaveText('empty');
  // ctrl+m on a note: the folders, to pick one; enter goes in, and "move here" puts it there
  await page.keyboard.type('Limits');
  await page.keyboard.press('Control+m');
  await expect(page.locator('.panel .title')).toContainText('move “Limits” to');
  await expect(panelRows(page)).toHaveText(['calculus', '+ new folder']);
  await page.keyboard.press('Enter');
  await expect(panelRows(page)).toHaveText(['‹ notes', 'move here', '+ new folder']);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(panelRows(page).nth(1)).toHaveText('Limits');
  expect((await kept(page)).find((n) => n.title === 'Limits')!.folder).toBe('calculus');
  // opened, a new note goes in its folder too, and the list opens there
  await page.keyboard.press('Enter');
  await expect.poll(() => text(page)).toBe('Limits');
  await note(page, 'Derivatives');
  expect((await kept(page)).find((n) => n.title === 'Derivatives')!.folder).toBe('calculus');
  await page.keyboard.press('Control+o');
  await expect(page.locator('.panel .title')).toContainText('calculus');
  await expect(panelRows(page).first()).toHaveText('‹ notes');
  await expect(page.locator('.panel .row.sel .name')).toHaveText('Limits');
  // backspace goes up, onto the folder come out of
  await page.keyboard.press('Backspace');
  await expect(page.locator('.panel .row.sel .name')).toHaveText('calculus');
  await expect(page.locator('.panel .row.sel .when')).toHaveText('2 notes');
  // the filter looks in every folder, and says where each note is
  await page.keyboard.type('deriv');
  await expect(panelRows(page).first()).toHaveText('Derivatives');
  await expect(page.locator('.panel .row.sel .where')).toHaveText('calculus');
});

test('folders: \\move puts the open note in another; F2 renames a folder, and del twice deletes it with its notes, which go back there when restored', async ({ page }) => {
  await open(page);
  await note(page, 'Rings');
  await page.keyboard.press('Control+o');
  await newFolder(page, 'algebra');
  await page.keyboard.press('Escape');
  await type(page, String.fromCharCode(92) + 'move');
  await page.keyboard.press('Enter');
  await expect(page.locator('.panel .title')).toContainText('move “Rings” to');
  await page.locator('.panel .row', { hasText: 'algebra' }).click();
  await page.locator('.panel .row', { hasText: 'move here' }).click();
  // (opened for the move: closed after it)
  await expect(page.locator('.panel')).toHaveCount(0);
  expect((await kept(page))[0].folder).toBe('algebra');
  expect(await ed(page, (e) => e.file.folder)).toBe('algebra');
  // renamed: its notes go with it, the open one too
  await page.keyboard.press('Control+o');
  await page.keyboard.press('Backspace');
  await expect(page.locator('.panel .row.sel .name')).toHaveText('algebra');
  await page.keyboard.press('F2');
  await page.keyboard.type('rings and fields');
  await page.keyboard.press('Enter');
  await expect(page.locator('.panel .row.sel .name')).toHaveText('rings and fields');
  expect((await kept(page))[0].folder).toBe('rings and fields');
  expect(await ed(page, (e) => e.file.folder)).toBe('rings and fields');
  // deleted with its note: the open note closed (a new one in its place), restored back into it
  await page.keyboard.press('Delete');
  await expect(page.locator('.panel .row.sel .warn')).toHaveText('del again to delete it and its 1 note');
  await page.keyboard.press('Delete');
  await expect(page.locator('.panel .row .name.folder')).toHaveCount(0);
  expect(await kept(page)).toEqual([]);
  expect(await text(page)).toBe('');
  await page.locator('.panel .row', { hasText: 'recently deleted…' }).click();
  await expect(page.locator('.panel .row.sel .where')).toHaveText('rings and fields');
  await page.keyboard.press('Enter');
  await expect.poll(() => text(page)).toBe('Rings');
  expect((await kept(page)).find((n) => n.title === 'Rings')!.folder).toBe('rings and fields');
});

test('folders: a note dragged onto a folder goes in it, and a folder onto another goes in that one', async ({ page }) => {
  await open(page);
  await note(page, 'Topology');
  await page.keyboard.press('Control+o');
  await newFolder(page, 'math');
  await newFolder(page, 'spaces');
  await page.locator('.panel .row', { hasText: 'Topology' }).dragTo(page.locator('.panel .row', { hasText: 'spaces' }));
  await expect.poll(async () => (await kept(page))[0].folder).toBe('spaces');
  await page.locator('.panel .row', { hasText: 'spaces' }).dragTo(page.locator('.panel .row', { hasText: 'math' }));
  await expect.poll(async () => (await kept(page))[0].folder).toBe('math/spaces');
  // (the list stays where it was)
  await expect(panelRows(page).first()).toHaveText('math');
  await expect(page.locator('.panel .row', { hasText: 'math' }).first().locator('.when')).toHaveText('1 note');
});

test('folders: [[a folder/a note]] opens the note in that folder, made there if there’s none', async ({ page }) => {
  await open(page);
  await note(page, 'Index');
  await ed(page, (e) => e.links.openNoteNamed('analysis/Sequences'));
  await expect.poll(() => ed(page, (e) => e.file.name)).toBe('Sequences');
  expect(await ed(page, (e) => e.file.folder)).toBe('analysis');
  await saved(page);
  expect((await kept(page)).find((n) => n.name === 'Sequences')!.folder).toBe('analysis');
});

test('a note’s history: versions kept as it’s edited; one chosen shows what it said, and restoring it is one undo step', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'first draft');
  await saved(page);
  // (a version as it's saved; the next only minutes later, or as the history's looked at)
  await type(page, ' and more');
  await saved(page);
  await type(page, String.fromCharCode(92) + 'history');
  await page.keyboard.press('Enter');
  const items = page.locator('.scrim .list li');
  await expect(items).toHaveCount(2);
  await expect(page.locator('.scrim .preview .text')).toContainText('first draft and more');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.scrim .preview .text')).toHaveText('first draft');
  await page.keyboard.press('Enter');
  await expect(page.locator('.scrim')).toHaveCount(0);
  await expect.poll(() => text(page)).toBe('first draft');
  await page.keyboard.press('Control+z');
  await expect.poll(() => text(page)).toBe('first draft and more');
});

test('a new note from a template: \\newlecture puts today’s date in, and the caret in its heading', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, String.raw`\newlecture`);
  await page.keyboard.press('Enter');
  await type(page, 'Groups');
  const today = await page.evaluate(() => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }));
  await expect.poll(() => text(page)).toBe(`# Groups\n${today} · #lecture\n## Summary`);
});

test('\\savetemplate keeps this note as a template, and its own \\new… command makes notes from it', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, '# Lab report');
  await page.keyboard.press('Enter');
  await type(page, 'Aim: ');
  await type(page, String.raw`\savetemplate`);
  await page.keyboard.press('Enter');
  await expect(page.locator('.status .msg, .toast')).toContainText('newlabreport');
  expect(await ed(page, (e) => e.globalConfig.templates['Lab report'])).toContain('# Lab report');
  await fresh(page);
  await type(page, String.raw`\newlabreport`);
  await page.keyboard.press('Enter');
  await expect.poll(() => text(page)).toBe('# Lab report\nAim:\n');
});

test('a deleted note waits under “recently deleted”: enter restores and opens it, del twice deletes it for good', async ({ page }) => {
  await open(page);
  for (const t of ['stays', 'oops', 'gone']) {
    await fresh(page);
    await type(page, t);
    await saved(page);
  }
  await page.keyboard.press('Control+o');
  for (const t of ['oops', 'gone']) {
    await page.locator('.panel input').fill(t);
    await page.keyboard.press('Delete');
    await page.keyboard.press('Delete');
    await expect(panelRows(page).first()).not.toHaveText(t);
  }
  await page.locator('.panel input').fill('');
  await expect(panelRows(page).last()).toHaveText('recently deleted…');
  await expect(page.locator('.panel .row').last()).toContainText('2 notes');
  await panelRows(page).last().click();
  await expect(page.locator('.panel .title')).toContainText('recently deleted');
  await expect(panelRows(page)).toHaveText(['gone', 'oops', '‹ back to the notes']);
  // del twice: gone for good
  await page.keyboard.press('Delete');
  await expect(page.locator('.panel .warn')).toHaveText('del again to delete for good');
  await page.keyboard.press('Delete');
  await expect(panelRows(page)).toHaveText(['oops', '‹ back to the notes']);
  // enter: back among the notes, and open
  await page.keyboard.press('Enter');
  await expect(page.locator('.panel')).toHaveCount(0);
  await expect.poll(() => text(page)).toBe('oops');
  expect((await kept(page)).map((n) => n.title).sort()).toEqual(['oops', 'stays']);
  await page.keyboard.press('Control+o');
  await expect(panelRows(page).last()).toHaveText('import notes…');
});

test('a note deleted more than 30 days ago is gone for good', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'old');
  await saved(page);
  await page.evaluate(async () => {
    const r = indexedDB.open('notex');
    await new Promise((ok) => (r.onsuccess = ok));
    const s = r.result.transaction('notes', 'readwrite').objectStore('notes');
    const all = s.getAll();
    await new Promise((ok) => (all.onsuccess = ok));
    for (const n of all.result as any[]) s.put({ ...n, deleted: Date.now() - 31 * 24 * 3600 * 1000 });
    await new Promise((ok) => (s.transaction.oncomplete = ok));
    r.result.close();
  });
  await fresh(page);
  await page.keyboard.press('Control+o');
  await expect(panelRows(page).last()).toHaveText('import notes…');
  const left = await page.evaluate(
    () =>
      new Promise<number>((ok) => {
        const r = indexedDB.open('notex');
        r.onsuccess = () => {
          const all = r.result.transaction('notes', 'readonly').objectStore('notes').getAll();
          all.onsuccess = () => (ok((all.result as any[]).filter((n) => n.title === 'old').length), r.result.close());
        };
      }),
  );
  expect(left).toBe(0);
});
