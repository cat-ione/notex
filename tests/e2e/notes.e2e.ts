// Notes kept in the browser: saved as you type, listed with ctrl+o, renamed, deleted, imported
// and exported (the web version keeps no files of its own on disk: ctrl+s downloads the note).
import { test, expect, open, fresh, type, text, ed, saved, until } from './helpers';
import { unzip, zip } from '../../src/lib/zip';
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
  await until(page, () => (window as any).__nx);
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
  await expect(panelRows(page)).toHaveText(['second note', 'first note']);
  // the latest other note is picked: enter goes back to it
  await expect(page.locator('.panel .row.sel .name')).toHaveText('first note');
});

test('an untitled note’s formulas are in its name as plain text, as they’d be typed', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'Let $f(x) = x^2 + 1$ and $\\sqrt 2$ here');
  await saved(page);
  await fresh(page);
  await page.keyboard.press('Control+o');
  await expect(panelRows(page).filter({ hasText: 'Let' })).toHaveText('Let f(x)=x²+1 and √2 here');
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
  // (a note is opened once it's read: not at once)
  await expect.poll(() => text(page)).toBe('alpha');
  await page.keyboard.press('Control+o');
  await page.keyboard.press('Enter');
  await expect.poll(() => text(page)).toBe('beta');
  // or pick by arrows: down from the other note is the next one (here: + new note)
  await page.keyboard.press('Control+o');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.panel .row.sel .name')).toHaveText('beta');
  await page.keyboard.press('Enter');
  await expect.poll(() => text(page)).toBe('beta');
});

test('typing straight after ctrl+n goes into the new note, and the note left is kept as it was', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'first draft');
  // (no waiting for the save, or for the new note)
  await page.keyboard.press('Control+n');
  // (the new note's setup: Enter takes the preset chosen)
  await page.keyboard.press('Enter');
  await type(page, 'second');
  await expect.poll(() => text(page)).toBe('second');
  await saved(page);
  await expect.poll(async () => (await kept(page)).map((n) => n.title).sort()).toEqual(['first draft', 'second']);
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
  await expect(panelRows(page)).toHaveText(['algebraic topology', 'linear algebra']);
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
  expect(await ed(page, (e) => e.file.name)).toBe('Monday');
  await page.reload();
  await until(page, () => (window as any).__nx);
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
  await expect(panelRows(page)).toHaveText(['keep me']);
  expect((await kept(page)).map((n) => n.title)).toEqual(['keep me']);
  expect(await text(page)).toBe('keep me');
});

test('escape cancels a pending delete', async ({ page }) => {
  await open(page, '', { welcome: true });
  await fresh(page);
  await type(page, 'precious');
  await saved(page);
  await page.keyboard.press('Control+o');
  // (the list's rows in first: a delete before them has nothing to delete, and esc then closes the list)
  await expect(page.locator('.panel .row.sel')).toBeVisible();
  await page.keyboard.press('Delete');
  await expect(page.locator('.panel .warn')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.panel .warn')).toHaveCount(0);
  await expect(page.locator('.panel')).toBeVisible();
  expect(await kept(page)).toHaveLength(1);
});

/** An entry of the toolbar's file menu, clicked. */
async function fromFile(page: Page, entry: string) {
  await page.locator('.toolbar .b-files').click();
  await page.locator('.dmenu .opt', { hasText: entry }).first().click();
}

test('ctrl+o lists only the notes, the one opened last first', async ({ page }) => {
  await open(page);
  for (const t of ['first', 'second', 'third']) {
    await fresh(page);
    await type(page, t);
    await saved(page);
  }
  await page.keyboard.press('Control+o');
  await expect(page.locator('.panel .title')).toContainText('recent notes');
  await page.locator('.panel .row', { hasText: 'first' }).click();
  await expect.poll(() => text(page)).toBe('first');
  await page.keyboard.press('Control+o');
  await expect(panelRows(page)).toHaveText(['first', 'third', 'second']);
});

test('the file menu’s new note starts an empty note', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'old');
  await saved(page);
  await fromFile(page, 'new note');
  await page.keyboard.press('Enter');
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

test('opening a file from the file menu reads it in as a note kept in the browser', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'something else');
  await saved(page);
  await pickFor(page, 'open a file…', [{ name: 'old.md', bytes: bytesOf('# Old\n\nfrom a file\n') }]);
  await expect.poll(() => text(page)).toBe('# Old\nfrom a file');
  await saved(page);
  expect((await kept(page)).map((n) => n.name).sort()).toEqual(['old', 'untitled']);
});

test('ctrl+s downloads the note, which is kept in the browser all the same; the file menu has no save as', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'download me');
  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const d = await download;
  expect(d.suggestedFilename()).toBe('download me.ntx');
  await saved(page);
  expect((await kept(page))[0].title).toBe('download me');
  await page.locator('.toolbar .b-files').click();
  await expect(page.locator('.dmenu .opt', { hasText: 'download' })).toHaveCount(1);
  await expect(page.locator('.dmenu .opt', { hasText: 'save as…' })).toHaveCount(0);
  await expect(page.locator('.dmenu .opt', { hasText: 'notes folder' })).toHaveCount(0);
  await expect(page.locator('.dmenu .opt', { hasText: 'get the desktop app' })).toHaveCount(1);
});

test('ctrl+s downloads the note even with the keys in the explorer or a text field, never the page itself', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'focus elsewhere');
  // (in the explorer)
  await page.keyboard.press('Control+Shift+E');
  await expect(page.locator('.explorer')).toBeVisible();
  let download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  expect((await download).suggestedFilename()).toBe('focus elsewhere.ntx');
  // (in the filter of the notes list)
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+o');
  await page.locator('.panel input').first().focus();
  download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  expect((await download).suggestedFilename()).toBe('focus elsewhere.ntx');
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
  await expect(panelRows(page)).toHaveText(['stays']);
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

test('the welcome note can be brought back from the file menu', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'mine');
  await saved(page);
  await fromFile(page, 'the welcome note');
  await expect(page.locator('.block.h1')).toContainText('notex');
  expect(await ed(page, (e) => e.file.name)).toBe('welcome');
  // the note before it is still kept
  expect((await kept(page)).map((n) => n.title)).toContain('mine');
});

/** Pick `files` in the file dialog that clicking `row` (in the file menu) opens. */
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
  await fromFile(page, row);
}

const bytesOf = (s: string) => Array.from(new TextEncoder().encode(s));

test('importing a zip of notes (as older versions’ backups are) brings them in, in its folders, and again adds nothing', async ({ page }) => {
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
  await page.keyboard.press('Control+o');
  await page.locator('.panel .row', { hasText: 'first note' }).click();
  await expect.poll(() => text(page)).toBe('first note');
});

test('export all notes saves every note to one zip, in their folders, and importing it back finds them all there', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Control+o');
  await pickFor(page, 'import notes…', [{ name: 'a.md', bytes: bytesOf('first note') }, { name: 'week 2/b.md', bytes: bytesOf('second note') }]);
  await expect.poll(() => ed(page, (e) => e.message)).toBe('2 notes imported');
  // (what's downloaded, kept to look at)
  await page.evaluate(() => {
    const make = URL.createObjectURL;
    URL.createObjectURL = (b: Blob | MediaSource) => (((window as any).__blob = b), make(b));
  });
  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+o');
  await fromFile(page, 'export all notes…');
  const d = await download;
  expect(d.suggestedFilename()).toMatch(/^notex notes \d{4}-\d\d-\d\d\.zip$/);
  await expect.poll(() => ed(page, (e) => e.message)).toMatch(/^exported 2 notes to notex notes .*\.zip$/);
  const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await ((window as any).__blob as Blob).arrayBuffer())));
  expect((await unzip(new Uint8Array(bytes))).map((e) => e.name).sort()).toEqual(['a.ntx', 'week 2/b.ntx']);
  await pickFor(page, 'import notes…', [{ name: 'out.zip', bytes }]);
  await expect.poll(() => ed(page, (e) => e.message)).toBe('0 notes imported, 2 already here');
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
  const title = page.locator('.panel .title');
  await expect(title).toHaveText('recent notes · this browser may clear them, so export them now and then');
  // (that's a button: it exports every note, as the file menu's "export all notes" does)
  const download = page.waitForEvent('download');
  await title.getByRole('button', { name: 'export them' }).click();
  await expect(page.locator('.panel')).toHaveCount(0);
  expect((await download).suggestedFilename()).toMatch(/\.zip$/);
});

/** A note made and kept, with this text. */
async function note(page: Page, t: string) {
  await fresh(page);
  await type(page, t);
  await saved(page);
}

test('ctrl+o lists every folder’s notes, the latest first, each with its folder, and finds them by folder too', async ({ page }) => {
  await open(page);
  await note(page, 'Groups');
  await note(page, 'Limits');
  await ed(page, (e) => e.files.moveKept(e.file.id, 'calculus'));
  await page.keyboard.press('Control+o');
  await expect(panelRows(page)).toHaveText(['Limits', 'Groups']);
  await expect(page.locator('.panel .row', { hasText: 'Limits' }).locator('.where')).toHaveText('calculus');
  await expect(page.locator('.panel .row', { hasText: 'Groups' }).locator('.where')).toHaveCount(0);
  await page.keyboard.type('calc');
  await expect(panelRows(page).first()).toHaveText('Limits');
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

test('a note’s pictures are kept once in its history, older versions’ too, and come back with a version; a note deleted for good takes its history with it', async ({ page }) => {
  await open(page);
  await fresh(page);
  const pic = 'data:image/png;base64,' + 'iVBORw0KGgo'.repeat(2000);
  await type(page, 'one');
  await page.evaluate((pic) => { const e = (window as any).__nx.ed; e.doc.blocks.push({ id: 'pic1', kind: 'img', items: [], src: pic }); e.changed(); e.touch(); }, pic);
  /** Everything in one of the history's stores. */
  const rows = (db: string, store: string) =>
    page.evaluate(([db, store]) => new Promise<any[]>((ok) => {
      const r = indexedDB.open(db);
      r.onsuccess = () => { const q = r.result.transaction(store).objectStore(store).getAll(); q.onsuccess = () => (r.result.close(), ok(q.result)); };
    }), [db, store] as const);
  await ed(page, (e) => e.history.keep(false));
  const first = (await rows('notex-history', 'versions')).find((v) => v.pics.length);
  // (one as it was kept before: whole)
  await page.evaluate(([v, pic]) => new Promise<void>((ok) => {
    const r = indexedDB.open('notex-history');
    r.onsuccess = () => {
      const t = r.result.transaction('versions', 'readwrite');
      const { id: _, pics, ...old } = v as any;
      t.objectStore('versions').put({ ...old, id: v.id, at: v.at - 60_000, doc: v.doc.replace('nxpic:' + pics[0], pic) });
      t.oncomplete = () => (r.result.close(), ok());
    };
  }), [first, pic] as const);
  await page.reload();
  await until(page, () => (window as any).__nx);
  await page.keyboard.press('Control+Home');
  await type(page, 'two ');
  await ed(page, (e) => e.history.keep(false));
  const all = await rows('notex-history', 'versions');
  expect(all.filter((v) => v.pics?.length === 1).length).toBeGreaterThan(1);
  expect(Math.max(...all.map((v) => v.doc.length))).toBeLessThan(2000);
  expect(await rows('notex-pictures', 'pictures')).toHaveLength(1);
  await ed(page, async (e) => { await e.history.show(); await e.history.choose(e.history.list.findLastIndex((v: any) => v.pics?.length)); await e.history.restore(); });
  expect(await ed(page, (e) => e.doc.blocks.find((b: any) => b.kind === 'img').src)).toBe(pic);
  expect(await text(page)).not.toContain('two');
  await ed(page, (e) => e.files.forgetKept(e.file.id));
  expect((await rows('notex-history', 'versions')).filter((v) => v.note === first.note)).toEqual([]);
  expect(await rows('notex-pictures', 'pictures')).toEqual([]);
});

test('a note’s history goes with it when it’s kept under another name, its pictures too, and one kept as it moves is kept', async ({ page }) => {
  await open(page);
  await fresh(page);
  const pic = 'data:image/png;base64,' + 'iVBORw0KGgo'.repeat(2000), pic2 = 'data:image/png;base64,' + 'AAAAAAAAAAA'.repeat(2000);
  await type(page, 'one');
  await page.evaluate((pic) => { const e = (window as any).__nx.ed; e.doc.blocks.push({ id: 'pic1', kind: 'img', items: [], src: pic }); e.changed(); e.touch(); }, pic);
  await saved(page);
  await ed(page, (e) => e.history.keep(false));
  const rows = (db: string, store: string) =>
    page.evaluate(([db, store]) => new Promise<any[]>((ok) => {
      const r = indexedDB.open(db);
      r.onsuccess = () => { const q = r.result.transaction(store).objectStore(store).getAll(); q.onsuccess = () => (r.result.close(), ok(q.result)); };
    }), [db, store] as const);
  const from = await ed(page, (e) => e.history.key());
  // (kept under another name, as saving it to a file does; another picture kept for it as it moves)
  await page.evaluate(async ([from, pic2]) => {
    const e = (window as any).__nx.ed;
    e.doc.blocks.push({ id: 'pic2', kind: 'img', items: [], src: pic2 });
    const keeping = e.history.keep(false);
    e.file = { ...e.file, path: 'C:/x/moved.ntx' };
    await Promise.all([keeping, e.history.moved(from)]);
  }, [from, pic2] as const);
  const to = 'file:C:/x/moved.ntx';
  const versions = await rows('notex-history', 'versions'), pictures = await rows('notex-pictures', 'pictures');
  // (every version's pictures where it is)
  for (const v of versions) for (const h of v.pics ?? []) expect(pictures.some((p) => p.note === v.note && p.hash === h), `${v.note} ${h}`).toBe(true);
  expect(versions.filter((v) => v.note === to).length).toBeGreaterThan(0);
  expect(pictures.filter((p) => p.note === to).length).toBeGreaterThan(0);
});

test('a new note from the lecture preset puts today’s date in, and the caret in its heading', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Control+n');
  await page.keyboard.type('lecture');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.locator('[role=dialog]')).toHaveCount(0);
  // (the new note in, before typing in it)
  await expect.poll(() => text(page)).toContain('#lecture');
  await type(page, 'Groups');
  const today = await page.evaluate(() => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }));
  await expect.poll(() => text(page)).toBe(`# Groups\n${today} · #lecture\n## Summary`);
});

test('the savepreset command keeps the note’s text too, and a new note from that preset starts with it, the caret in its heading', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, '# Weekly log');
  await page.keyboard.press('Enter');
  await type(page, 'Done: ');
  await type(page, String.fromCharCode(92) + 'savepreset');
  await page.keyboard.press('Enter');
  await expect(page.locator('.status .msg, .toast')).toContainText('saved the preset “Weekly log”');
  const kept = await ed(page, (e) => e.globalConfig.presets['Weekly log'].text);
  expect(kept).toContain('# {{cursor}}');
  expect(kept).toContain('Done:');
  await page.keyboard.press('Control+n');
  await page.keyboard.type('weekly');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.locator('[role=dialog]')).toHaveCount(0);
  await expect.poll(() => text(page)).toContain('Done:');
  await type(page, 'Week 3');
  await expect.poll(() => text(page)).toMatch(/^# Week 3\nDone:/);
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
    await expect(page.locator('.panel .row', { hasText: t })).toHaveCount(0);
  }
  await page.keyboard.press('Escape');
  await fromFile(page, 'recently deleted…');
  await expect(page.locator('.panel .title')).toContainText('recently deleted');
  await expect(panelRows(page)).toHaveText(['gone', 'oops']);
  // del twice: gone for good
  await page.keyboard.press('Delete');
  await expect(page.locator('.panel .warn')).toHaveText('del again to delete for good');
  await page.keyboard.press('Delete');
  await expect(panelRows(page)).toHaveText(['oops']);
  // enter: back among the notes, and open
  await page.keyboard.press('Enter');
  await expect(page.locator('.panel')).toHaveCount(0);
  await expect.poll(() => text(page)).toBe('oops');
  expect((await kept(page)).map((n) => n.title).sort()).toEqual(['oops', 'stays']);
  await page.keyboard.press('Control+o');
  await expect(panelRows(page)).toHaveText(['oops', 'stays']);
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
  await expect(page.locator('.panel .row')).toHaveCount(1);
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

test('a note file dropped on the page opens as a note of its own, kept with an id of a note’s length', async ({ page }) => {
  await open(page);
  await fresh(page);
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([JSON.stringify({ format: 'notex', version: 3, blocks: [{ kind: 'p', content: ['dropped in'] }], arrows: [] })], 'dropped.ntx'));
    document.querySelector('.page')!.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await expect.poll(() => text(page)).toBe('dropped in');
  expect(await ed(page, (e) => e.file.id)).toMatch(/^n[0-9a-z]{14,}$/);
});

test('a note opened again has the caret where it was left, and is scrolled as it was', async ({ page }) => {
  await open(page);
  await fresh(page);
  for (let k = 1; k <= 80; k++) await page.keyboard.type(`line ${k}\n`);
  await page.keyboard.press('Control+Home');
  for (let k = 0; k < 60; k++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await saved(page);
  const id = await ed(page, (e) => e.file.id);
  const top = await ed(page, (e) => e.page.parentElement.scrollTop);
  expect(top).toBeGreaterThan(100);
  await fresh(page);
  await type(page, 'another note');
  await saved(page);
  const other = await ed(page, (e) => e.file.id);
  await page.evaluate((id) => (window as any).__nx.ed.files.openKept(id), id);
  await expect.poll(() => ed(page, (e) => e.file.id)).toBe(id);
  expect(await ed(page, (e) => [e.b, e.o])).toEqual([60, 'line 61'.length]);
  await expect.poll(() => ed(page, (e) => e.page.parentElement.scrollTop)).toBeCloseTo(top, -1);
  // (and the other note too, at the end of what was typed in it)
  await page.evaluate((id) => (window as any).__nx.ed.files.openKept(id), other);
  await expect.poll(() => ed(page, (e) => e.file.id)).toBe(other);
  expect(await ed(page, (e) => [e.b, e.o])).toEqual([0, 'another note'.length]);
});
