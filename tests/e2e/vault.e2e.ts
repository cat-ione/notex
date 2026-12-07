// The notes folder: the first ctrl+s asks for a folder on disk, which then holds every note as a
// file, in folders as in notex; what another program does there shows up in notex. (The folder
// picker is stood in for by the browser's private file storage, which hands out real folders;
// the notes folder is the desktop app's, and `?notesfolder` lets the browser stand in for it.)
import { test, expect, open, fresh, type, text, ed, saved } from './helpers';
import type { Page } from '@playwright/test';

/** A folder picker that hands out a folder in the browser's private storage (`__pickDir`, else "notes"). */
async function fakeFolderPicker(page: Page) {
  await page.addInitScript(() => {
    (window as any).showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle((window as any).__pickDir ?? 'notes', { create: true });
  });
}

/** Every file in a folder of the private storage, with its text: { "calculus/Limits.ntx": "…" }. */
function filesIn(page: Page, dir = 'notes'): Promise<Record<string, string>> {
  return page.evaluate(async (dir) => {
    const out: Record<string, string> = {};
    const walk = async (d: any, rel: string) => {
      for await (const e of d.values()) {
        const path = rel ? `${rel}/${e.name}` : e.name;
        if (e.kind === 'directory') await walk(e, path);
        else out[path] = await (await e.getFile()).text();
      }
    };
    try {
      await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle(dir), '');
    } catch {}
    return out;
  }, dir);
}

/** The folders in a folder of the private storage, however deep. */
function foldersIn(page: Page, dir = 'notes'): Promise<string[]> {
  return page.evaluate(async (dir) => {
    const out: string[] = [];
    const walk = async (d: any, rel: string) => {
      for await (const e of d.values())
        if (e.kind === 'directory') {
          const path = rel ? `${rel}/${e.name}` : e.name;
          out.push(path);
          await walk(e, path);
        }
    };
    try {
      await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle(dir), '');
    } catch {}
    return out.sort();
  }, dir);
}

/** A file written in the notes folder, as another program would (a note with this one line), or taken away (`text` null). */
async function outside(page: Page, path: string, line: string | null) {
  // (a moment later than notex's own write: a time of its own)
  await page.waitForTimeout(30);
  await page.evaluate(
    async ({ path, line }) => {
      const parts = path.split('/');
      let d = await (await navigator.storage.getDirectory()).getDirectoryHandle('notes');
      for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
      if (line === null) return d.removeEntry(parts.at(-1)!);
      const w = await (await d.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
      await w.write(JSON.stringify({ format: 'notex', version: 2, blocks: [{ kind: 'p', content: [line] }], arrows: [] }));
      await w.close();
    },
    { path, line },
  );
}

/** notex looks at the folder again (as on coming back to the window). */
const look = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));

/** A note made and kept, with this text. */
async function note(page: Page, t: string) {
  await fresh(page);
  await type(page, t);
  await saved(page);
}

/** The notes folder picked with the first ctrl+s, and every note written there. */
async function pickFolder(page: Page) {
  await page.keyboard.press('Control+s');
  await expect.poll(() => ed(page, (e) => e.message)).toContain('your notes are saved in “notes” now');
}

test('the first ctrl+s asks for a notes folder: every note kept so far goes there, in its folders, and is saved there as it’s edited, after a reload too', async ({ page }) => {
  await fakeFolderPicker(page);
  await open(page, '&notesfolder');
  await note(page, 'Groups');
  await note(page, 'Limits');
  await ed(page, (e) => e.files.moveKept(e.file.id, 'calculus'));
  await pickFolder(page);
  await expect.poll(async () => Object.keys(await filesIn(page)).sort()).toEqual(['Groups.ntx', 'calculus/Limits.ntx']);
  expect((await filesIn(page))['calculus/Limits.ntx']).toContain('Limits');
  // edited: written there
  await page.keyboard.press('Control+End');
  await type(page, ' of sequences');
  await saved(page);
  await expect.poll(async () => (await filesIn(page))['calculus/Limits.ntx']).toContain('Limits of sequences');
  // ctrl+s now says where
  await page.keyboard.press('Control+s');
  await expect.poll(() => ed(page, (e) => e.message)).toBe('saved notes/calculus/Limits.ntx');
  // the explorer shows the folder's name
  await page.keyboard.press('Control+Shift+e');
  await expect(page.locator('.explorer .top .root')).toHaveText('notes');
  // after a reload: the same folder, still written to
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  await page.keyboard.press('Control+End');
  await type(page, '!');
  await saved(page);
  await expect.poll(async () => (await filesIn(page))['calculus/Limits.ntx']).toContain('Limits of sequences!');
});

test('renaming, moving and deleting a note, and making, renaming and deleting a folder, do the same in the notes folder', async ({ page }) => {
  await fakeFolderPicker(page);
  await open(page, '&notesfolder');
  await note(page, 'Rings');
  const id = await ed(page, (e) => e.file.id as string);
  await pickFolder(page);
  await expect.poll(async () => Object.keys(await filesIn(page))).toEqual(['Rings.ntx']);
  await ed(page, (e) => e.files.renameKept(e.file.id, 'Rings and ideals'));
  await expect.poll(async () => Object.keys(await filesIn(page))).toEqual(['Rings and ideals.ntx']);
  await ed(page, (e) => e.files.makeFolder('empty'));
  await expect.poll(() => foldersIn(page)).toEqual(['empty']);
  await ed(page, (e) => e.files.moveKept(e.file.id, 'algebra'));
  await expect.poll(async () => Object.keys(await filesIn(page))).toEqual(['algebra/Rings and ideals.ntx']);
  await ed(page, (e) => e.files.moveFolder('algebra', 'math/algebra'));
  await expect.poll(async () => Object.keys(await filesIn(page))).toEqual(['math/algebra/Rings and ideals.ntx']);
  // (the folder it left, taken away, being empty)
  await expect.poll(() => foldersIn(page)).toEqual(['empty', 'math', 'math/algebra']);
  await ed(page, (e) => e.files.deleteFolder('math'));
  await expect.poll(async () => Object.keys(await filesIn(page))).toEqual([]);
  await expect.poll(() => foldersIn(page)).toEqual(['empty']);
  // restored: back in its folder
  await page.evaluate((id) => (window as any).__nx.ed.files.restoreKept(id), id);
  await expect.poll(async () => Object.keys(await filesIn(page))).toEqual(['math/algebra/Rings and ideals.ntx']);
});

test('a note file added, changed or deleted in the folder by another program shows up when notex looks again', async ({ page }) => {
  await fakeFolderPicker(page);
  await open(page, '&notesfolder');
  await note(page, 'Groups');
  await note(page, 'Limits');
  await pickFolder(page);
  await expect.poll(async () => Object.keys(await filesIn(page)).sort()).toEqual(['Groups.ntx', 'Limits.ntx']);
  await page.keyboard.press('Control+Shift+e');
  // added, in a folder of its own
  await outside(page, 'topology/Compactness.ntx', 'Compact sets');
  // changed: the open one, shown as it is now
  await outside(page, 'Limits.ntx', 'Limits, rewritten elsewhere');
  // deleted
  await outside(page, 'Groups.ntx', null);
  await look(page);
  // (an untitled note is listed by its first line: the new one)
  await expect(page.locator('.explorer .row .name')).toHaveText(['topology', 'Limits, rewritten elsewhere']);
  await expect.poll(() => text(page)).toBe('Limits, rewritten elsewhere');
  await page.locator('.explorer .row', { hasText: 'topology' }).click();
  await page.locator('.explorer .row', { hasText: 'Compactness' }).click();
  await expect.poll(() => text(page)).toBe('Compact sets');
  expect(await ed(page, (e) => e.file.folder)).toBe('topology');
  // (the deleted one waits under recently deleted)
  await page.locator('.toolbar .b-files').click();
  await page.locator('.dmenu .opt', { hasText: 'recently deleted…' }).click();
  await expect(page.locator('.panel .row .name').first()).toHaveText('Groups');
});

test('a note file another program changed since notex wrote it is not written over: that version is kept as a note of its own beside it', async ({ page }) => {
  await fakeFolderPicker(page);
  await open(page, '&notesfolder');
  await note(page, 'Limits');
  await pickFolder(page);
  await expect.poll(async () => Object.keys(await filesIn(page))).toEqual(['Limits.ntx']);
  // (a sync tool brings another computer's version, and notex hasn't looked yet)
  await outside(page, 'Limits.ntx', 'Limits, rewritten elsewhere');
  await page.keyboard.press('Control+End');
  await type(page, ' of sequences');
  await saved(page);
  await expect.poll(async () => Object.keys(await filesIn(page)).sort()).toEqual(['Limits (changed elsewhere).ntx', 'Limits.ntx']);
  const files = await filesIn(page);
  expect(files['Limits.ntx']).toContain('Limits of sequences');
  expect(files['Limits (changed elsewhere).ntx']).toContain('Limits, rewritten elsewhere');
  await expect.poll(() => ed(page, (e) => e.message)).toContain('both versions are kept');
  await page.keyboard.press('Control+Shift+e');
  // (an untitled note is listed by its first line)
  await expect(page.locator('.explorer .row .name')).toHaveText(['Limits (changed elsewhere)', 'Limits of sequences']);
});

test('a note changed by another program while it has edits not saved yet keeps both versions too', async ({ page }) => {
  await fakeFolderPicker(page);
  await open(page, '&notesfolder');
  await note(page, 'Limits');
  await pickFolder(page);
  await expect.poll(async () => Object.keys(await filesIn(page))).toEqual(['Limits.ntx']);
  await page.keyboard.press('Control+End');
  await type(page, ' of sequences');
  // (before the edit is saved: notex looks, and finds the file changed)
  await outside(page, 'Limits.ntx', 'Limits, rewritten elsewhere');
  await look(page);
  await saved(page);
  await expect.poll(async () => Object.keys(await filesIn(page)).sort()).toEqual(['Limits (changed elsewhere).ntx', 'Limits.ntx']);
  expect(await text(page)).toBe('Limits of sequences');
  await expect.poll(async () => (await filesIn(page))['Limits.ntx']).toContain('Limits of sequences');
  expect((await filesIn(page))['Limits (changed elsewhere).ntx']).toContain('Limits, rewritten elsewhere');
});

test('picking another notes folder (the files menu) moves the notes over, out of the old one', async ({ page }) => {
  await fakeFolderPicker(page);
  await open(page, '&notesfolder');
  await note(page, 'Groups');
  await ed(page, (e) => e.files.moveKept(e.file.id, 'algebra'));
  await pickFolder(page);
  await expect.poll(async () => Object.keys(await filesIn(page))).toEqual(['algebra/Groups.ntx']);
  await page.evaluate(() => ((window as any).__pickDir = 'elsewhere'));
  page.once('dialog', (d) => void d.accept());
  await page.locator('.toolbar .b-files').click();
  await page.locator('.dmenu .opt', { hasText: 'notes folder: notes…' }).click();
  await expect.poll(async () => Object.keys(await filesIn(page, 'elsewhere'))).toEqual(['algebra/Groups.ntx']);
  await expect.poll(async () => Object.keys(await filesIn(page))).toEqual([]);
  await expect.poll(() => foldersIn(page)).toEqual([]);
  // and goes on saving there
  await type(page, ' and rings');
  await saved(page);
  await expect.poll(async () => (await filesIn(page, 'elsewhere'))['algebra/Groups.ntx']).toContain('and rings');
});

test('an Obsidian vault imported: each note in its folders under one named after the vault, links kept, pictures in the notes, and importing it again adds nothing', async ({ page }) => {
  await fakeFolderPicker(page);
  await open(page, '&notesfolder');
  await note(page, 'Mine');
  await pickFolder(page);
  // the vault, as Obsidian keeps it (its settings in .obsidian, left out)
  await page.evaluate(async () => {
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
    const files: Record<string, string | Uint8Array> = {
      'Home.md': '---\ntags: [start]\n---\n# Home\n\nSee [[Limits|limits]] %%a note to self%%\n\n![[dot.png]]',
      'math/Limits.md': '# Limits\n\n> [!theorem] Squeeze\n> If $a \le b \le c$ then so on.',
      'attachments/dot.png': png,
      '.obsidian/app.json': '{}',
    };
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('My Vault', { create: true });
    for (const [path, data] of Object.entries(files)) {
      const parts = path.split('/');
      let d = root;
      for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
      const w = await (await d.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
      await w.write(data as BlobPart);
      await w.close();
    }
    (window as any).__pickDir = 'My Vault';
  });
  const B = String.fromCharCode(92);
  await type(page, B + 'importobsidian');
  await page.keyboard.press('Enter');
  await expect.poll(() => ed(page, (e) => e.message)).toBe('2 notes imported into My Vault, 1 picture');
  await expect.poll(async () => Object.keys(await filesIn(page)).sort()).toEqual(['Mine.ntx', 'My Vault/Home.ntx', 'My Vault/math/Limits.ntx']);
  const files = await filesIn(page);
  expect(files['My Vault/Home.ntx']).toContain('[[Limits|limits]]');
  expect(files['My Vault/Home.ntx']).toContain('#start');
  expect(files['My Vault/Home.ntx']).not.toContain('a note to self');
  expect(files['My Vault/Home.ntx']).toContain('data:image/png');
  expect(files['My Vault/math/Limits.ntx']).toContain('theorem');
  // the link finds the note imported (not a new one of that name)
  await ed(page, (e) => e.links.openNoteNamed('Home'));
  await expect.poll(() => text(page)).toContain('See [[Limits|limits]]');
  await ed(page, (e) => e.links.openNoteNamed('Limits'));
  await expect.poll(() => text(page)).toContain('Squeeze');
  // again: nothing new
  await type(page, B + 'importobsidian');
  await page.keyboard.press('Enter');
  await expect.poll(() => ed(page, (e) => e.message)).toBe('0 notes imported into My Vault, 2 already here');
});
