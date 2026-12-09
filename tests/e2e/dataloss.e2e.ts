// Ways to lose a note found in the review of 8 December 2026 (docs/review-2026-12-08.md): fixed
// since, and kept from coming back.
import { test, expect, open, fresh, type, text, ed, saved } from './helpers';
import { Disk, noteFile, openDesktop, ready } from './desktop';
import type { Page } from '@playwright/test';

const B = String.fromCharCode(92);
const look = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));

/** The notes kept (not those deleted): each one's name as it's listed. */
const kept = (page: Page, deleted = false): Promise<string[]> =>
  page.evaluate(
    (deleted) =>
      new Promise<string[]>((ok) => {
        const r = indexedDB.open('notex');
        r.onsuccess = () => {
          const all = r.result.transaction('notes', 'readonly').objectStore('notes').getAll();
          all.onsuccess = () => {
            r.result.close();
            ok((all.result as any[]).filter((n) => !!n.deleted === deleted).map((n) => (n.name === 'untitled' ? n.title : n.name)).sort());
          };
        };
      }),
    deleted,
  );

/** A note typed and saved to the notes folder. */
async function note(page: Page, disk: Disk, t: string) {
  await fresh(page);
  await type(page, t);
  await saved(page);
  await expect.poll(() => disk.names().some((n) => n.endsWith(`/${t}.ntx`))).toBe(true);
}
/** notex has looked at the folder since (what it looks at is done one at a time). */
async function looked(page: Page) {
  await look(page);
  await page.waitForTimeout(400);
}

test('1 a note renamed only in its capitals stays in the notes folder', async ({ page }) => {
  const disk = new Disk();
  await openDesktop(page, disk, 'C:/notes');
  await note(page, disk, 'limits');
  await ed(page, (e) => e.files.renameKept(e.file.id, 'Limits'));
  await looked(page);
  expect(disk.names()).toEqual(['C:/notes/Limits.ntx']);
  expect(await kept(page)).toContain('Limits');
});

test('2 a folder renamed only in its capitals keeps its notes', async ({ page }) => {
  const disk = new Disk();
  await openDesktop(page, disk, 'C:/notes');
  await note(page, disk, 'limits');
  await ed(page, (e) => e.files.moveKept(e.file.id, 'math'));
  await ed(page, (e) => e.files.moveFolder('math', 'Math'));
  await looked(page);
  expect(disk.names().map((n) => n.toLowerCase())).toEqual(['c:/notes/math/limits.ntx']);
  expect(await kept(page)).toContain('limits');
});

test('3 a new note does not write over a file of that name another program just put in the folder', async ({ page }) => {
  const disk = new Disk();
  await openDesktop(page, disk, 'C:/notes');
  await fresh(page);
  // (a sync tool brings it; notex hasn't looked yet)
  disk.put('C:/notes/Lecture 5.ntx', noteFile('from the other computer'));
  await type(page, 'Lecture 5');
  await saved(page);
  await page.waitForTimeout(400);
  expect(disk.names().map((n) => disk.text(n)).join()).toContain('from the other computer');
});

test('4 picking another notes folder does not write over the notes already there', async ({ page }) => {
  const disk = new Disk();
  await openDesktop(page, disk, 'C:/notes');
  await note(page, disk, 'Groups');
  disk.put('C:/other/Groups.ntx', noteFile('a different note called Groups'));
  disk.pick = 'C:/other';
  await ed(page, (e) => void e.files.chooseFolder());
  await expect.poll(() => ed(page, (e) => e.message)).toContain('your notes are in');
  expect(disk.names().map((n) => disk.text(n)).join()).toContain('a different note called Groups');
});

test('5 picking the same notes folder by another path keeps the notes', async ({ page }) => {
  const disk = new Disk();
  await openDesktop(page, disk, 'C:/notes');
  await note(page, disk, 'Groups');
  await note(page, disk, 'Rings');
  disk.pick = 'C:/Notes/';
  await ed(page, (e) => void e.files.chooseFolder());
  await expect.poll(() => ed(page, (e) => e.message)).toMatch(/your notes are in|couldn/);
  expect(disk.names()).toHaveLength(2);
  expect(await kept(page)).toContain('Groups');
});

test('6 the notes folder moved in the file manager: editing a note does not delete the others', async ({ page }) => {
  const disk = new Disk();
  await openDesktop(page, disk, 'C:/notes');
  await note(page, disk, 'Groups');
  await note(page, disk, 'Rings');
  disk.moveDir('C:/notes', 'D:/notes');
  await type(page, ' and ideals');
  await saved(page);
  await page.waitForTimeout(300);
  await looked(page);
  expect(await kept(page, true)).toEqual([]);
});

test('6b most of the notes gone from the folder at once: asked about, and put back', async ({ page }) => {
  const disk = new Disk();
  await openDesktop(page, disk, 'C:/notes');
  for (const t of ['Groups', 'Rings', 'Fields']) await note(page, disk, t);
  // (an empty folder where the notes were: a drive that isn't there, a sync gone wrong)
  for (const n of disk.names()) disk.files.delete(n.toLowerCase());
  await looked(page);
  expect(await kept(page, true)).toEqual([]);
  await expect(page.locator('.status')).toContainText('3 notes are gone');
  await page.keyboard.press('Control+Shift+e');
  await page.getByRole('button', { name: 'put them back' }).click();
  await expect.poll(() => disk.names()).toEqual(['C:/notes/Fields.ntx', 'C:/notes/Groups.ntx', 'C:/notes/Rings.ntx']);
  await expect(page.locator('.status')).not.toContainText('are gone');
  // one deleted there by hand is deleted here
  disk.files.delete('c:/notes/rings.ntx');
  await looked(page);
  expect(await kept(page, true)).toEqual(['Rings']);
});

test('6c a note renamed, or its folder moved, in the file manager is the same note', async ({ page }) => {
  const disk = new Disk();
  await openDesktop(page, disk, 'C:/notes');
  for (const t of ['Groups', 'Rings', 'Fields']) await note(page, disk, t);
  const id = await ed(page, (e) => e.file.id);
  disk.invoke('vault_rename', { root: 'C:/notes', from: 'Fields.ntx', to: 'Galois.ntx' });
  disk.makeDirs('C:/notes/algebra');
  for (const t of ['Groups', 'Rings']) disk.invoke('vault_rename', { root: 'C:/notes', from: `${t}.ntx`, to: `algebra/${t}.ntx` });
  await looked(page);
  expect(await kept(page, true)).toEqual([]);
  expect(await kept(page)).toEqual(['Galois', 'Groups', 'Rings']);
  expect(await ed(page, (e) => [e.file.id, e.file.name])).toEqual([id, 'Galois']);
  await type(page, '!');
  await saved(page);
  await expect.poll(() => disk.text('C:/notes/Galois.ntx')).toContain('Fields!');
  expect(disk.names()).toHaveLength(3);
});

test('6d moving to another notes folder that fills up halfway leaves the notes where they were', async ({ page }) => {
  const disk = new Disk();
  await openDesktop(page, disk, 'C:/notes');
  for (const t of ['Groups', 'Rings', 'Fields']) await note(page, disk, t);
  disk.pick = 'D:/stick';
  disk.full = 'the disk is full';
  // (the check that it isn't the same folder, and one note)
  disk.room = 2;
  await ed(page, (e) => void e.files.chooseFolder());
  await expect.poll(() => ed(page, (e) => e.message)).toContain('the disk is full');
  disk.full = '';
  await looked(page);
  expect(disk.names()).toEqual(['C:/notes/Fields.ntx', 'C:/notes/Groups.ntx', 'C:/notes/Rings.ntx']);
  expect(await kept(page, true)).toEqual([]);
});

test('7 a folder whose name ends in a dot keeps its notes', async ({ page }) => {
  const disk = new Disk();
  await openDesktop(page, disk, 'C:/notes');
  await note(page, disk, 'limits');
  const id = await ed(page, (e) => e.file.id);
  await ed(page, (e) => e.files.moveKept(e.file.id, 'Calc III.'));
  await looked(page);
  expect(await kept(page, true)).toEqual([]);
  expect(await ed(page, (e) => e.file.id)).toBe(id);
});

test('8 a folder whose name starts with a dot keeps its notes', async ({ page }) => {
  const disk = new Disk();
  await openDesktop(page, disk, 'C:/notes');
  await note(page, disk, 'limits');
  await ed(page, (e) => e.files.moveKept(e.file.id, '.drafts'));
  await looked(page);
  expect(await kept(page, true)).toEqual([]);
});

test('9 a note with a backslash in its name stays the same note', async ({ page }) => {
  const disk = new Disk();
  await openDesktop(page, disk, 'C:/notes');
  await note(page, disk, 'limits');
  await page.evaluate((name) => ((e) => e.files.renameKept(e.file.id, name))((window as any).__nx.ed), `A ${B} B`);
  await looked(page);
  expect(await kept(page, true)).toEqual([]);
});

test('10 starting notex does not write over a file changed elsewhere while it was closed', async ({ page }) => {
  const disk = new Disk();
  disk.put('C:/docs/essay.ntx', noteFile('draft one'));
  await openDesktop(page, disk);
  disk.grant('C:/docs/essay.ntx'); // (opened before: it's in the recent list)
  await ed(page, (e) => e.files.openPath('C:/docs/essay.ntx'));
  await page.keyboard.press('Control+End');
  await type(page, '!');
  await saved(page);
  expect(disk.text('C:/docs/essay.ntx')).toContain('draft one!');
  // (edited on another computer, and synced back)
  await page.goto('about:blank');
  disk.put('C:/docs/essay.ntx', noteFile('draft two, from the laptop'));
  await page.goto('/?lab&blank');
  await ready(page);
  await page.waitForTimeout(1500);
  expect(disk.text('C:/docs/essay.ntx')).toContain('draft two, from the laptop');
});

test('10b a file changed elsewhere while it is edited here: both versions are kept', async ({ page }) => {
  const disk = new Disk();
  disk.put('C:/docs/essay.ntx', noteFile('draft one'));
  await openDesktop(page, disk);
  disk.grant('C:/docs/essay.ntx'); // (opened before: it's in the recent list)
  await ed(page, (e) => e.files.openPath('C:/docs/essay.ntx'));
  await page.keyboard.press('Control+End');
  await type(page, '!');
  await saved(page);
  disk.put('C:/docs/essay.ntx', noteFile('draft two, from the laptop'));
  await type(page, '?');
  await saved(page);
  expect(disk.text('C:/docs/essay.ntx')).toContain('draft one!?');
  expect(disk.text('C:/docs/essay (changed elsewhere).ntx')).toContain('draft two, from the laptop');
  // (saved again: its own writes aren't taken for another program's)
  await type(page, '.');
  await page.keyboard.press('Control+s');
  await saved(page);
  await page.waitForTimeout(800);
  expect(disk.names()).toHaveLength(2);
});

test('10c a file that is gone when notex starts is not written over later', async ({ page }) => {
  const disk = new Disk();
  disk.put('C:/docs/slides.ntx', noteFile('my lecture'));
  await openDesktop(page, disk);
  disk.grant('C:/docs/slides.ntx'); // (opened before: it's in the recent list)
  await ed(page, (e) => e.files.openPath('C:/docs/slides.ntx'));
  await page.waitForTimeout(900);
  // (no backup of it, and its drive isn't there this time)
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith('.doc')).forEach((k) => localStorage.removeItem(k)));
  disk.moveDir('C:/docs', 'D:/docs');
  await page.goto('/?lab');
  await ready(page);
  await expect.poll(() => ed(page, (e) => e.message)).toContain('open “slides”');
  disk.moveDir('D:/docs', 'C:/docs');
  await type(page, 'something else');
  await page.waitForTimeout(1000);
  expect(disk.text('C:/docs/slides.ntx')).toContain('my lecture');
});

test('11 a file too big for the session backup is not replaced by the welcome note on the next start', async ({ page }) => {
  const disk = new Disk();
  disk.put('C:/docs/slides.ntx', noteFile('my lecture'));
  await openDesktop(page, disk);
  // (the backup as the browser refuses it when it's out of room: a note with big pictures)
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k.endsWith('.doc')) throw new DOMException('full', 'QuotaExceededError');
      set.call(this, k, v);
    };
  });
  await page.goto('/?lab&blank');
  await ready(page);
  disk.grant('C:/docs/slides.ntx'); // (opened before: it's in the recent list)
  await ed(page, (e) => e.files.openPath('C:/docs/slides.ntx'));
  await page.keyboard.press('Control+End');
  await type(page, '!');
  await saved(page);
  // (as the app starts: without ?blank)
  await page.goto('/?lab');
  await ready(page);
  await page.waitForTimeout(1500);
  expect(disk.text('C:/docs/slides.ntx')).toContain('my lecture!');
});

test('12 a big note in a pane that is not the active one comes back after a reload', async ({ page }) => {
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k.endsWith('.doc') && v.includes('"ch":"Z"')) throw new DOMException('full', 'QuotaExceededError');
      set.call(this, k, v);
    };
  });
  await open(page);
  await fresh(page);
  await type(page, 'Z is a big note');
  await saved(page);
  await page.evaluate(() => (window as any).__nx.ws.newNotePane());
  await type(page, 'small');
  await saved(page);
  await page.reload();
  await ready(page);
  await page.waitForTimeout(1000);
  const first = await page.evaluate(() => (window as any).__nx.ws.panes[0].ed.doc.blocks[0].items.map((i: any) => i.ch).join(''));
  expect(first).toBe('Z is a big note');
});

test('13 the same note open in two windows: typing in one keeps what was typed in the other', async ({ page, context }) => {
  await open(page, '', { oneNote: true });
  await type(page, 'start.');
  await saved(page);
  const other = await context.newPage();
  await open(other, '', { oneNote: true });
  await expect.poll(() => text(other)).toBe('start.');
  await other.keyboard.press('Control+End');
  await type(other, ' An hour of notes.');
  await saved(other);
  // (back to the first window)
  await page.bringToFront();
  await page.keyboard.press('Control+End');
  await type(page, '!');
  await saved(page);
  await page.reload();
  await ready(page);
  expect(await text(page)).toContain('An hour of notes.');
});

test('13b the same note changed in two windows that have not heard from each other: both versions are kept', async ({ page, context }) => {
  // (as when one was asleep)
  await context.addInitScript(() => delete (window as any).BroadcastChannel);
  await open(page);
  await fresh(page);
  await type(page, 'start.');
  await saved(page);
  const other = await context.newPage();
  await open(other);
  await expect.poll(() => text(other)).toBe('start.');
  await other.keyboard.press('Control+End');
  await type(other, ' An hour of notes.');
  await saved(other);
  await page.bringToFront();
  await type(page, '!');
  await saved(page);
  await expect.poll(() => ed(page, (e) => e.message)).toContain('also changed in another window');
  expect(await text(page)).toBe('start.!');
  const other_ = await page.evaluate(() => new Promise<string>((ok) => {
    const r = indexedDB.open('notex');
    r.onsuccess = () => {
      const all = r.result.transaction('notes', 'readonly').objectStore('notes').getAll();
      all.onsuccess = () => (r.result.close(), ok((all.result as any[]).map((n) => n.doc).join()));
    };
  }));
  expect(other_).toContain('An hour of notes.');
  // (typed on: not taken for a change elsewhere again)
  await type(page, '?');
  await saved(page);
  expect((await kept(page)).filter((n) => n.includes('changed elsewhere'))).toHaveLength(1);
});

test('14 the web version: a note with writing in it but no title yet is kept under recently deleted when it is replaced', async ({ page }) => {
  await open(page, '', { oneNote: true });
  // (lecture notes, as the preset starts them; the title left for later)
  await ed(page, (e) => e.files.createNote({ text: ['# {{cursor}}', '{{date}} · #lecture', '## Summary', ''].join(String.fromCharCode(10, 10)), kind: 'lecture notes' }));
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await type(page, 'a page of writing');
  await saved(page);
  page.once('dialog', (d) => void d.accept());
  await ed(page, (e) => void e.files.createNote({}));
  await expect.poll(() => text(page)).toBe('');
  await page.waitForTimeout(400);
  expect(await kept(page, true)).toHaveLength(1);
});

test('15 the web version: a note that is only drawn on is kept under recently deleted when it is replaced', async ({ page }) => {
  await open(page, '', { oneNote: true });
  await type(page, B + 'diagram');
  await page.keyboard.press('Enter');
  await expect.poll(() => ed(page, (e) => e.doc.blocks.some((b: any) => b.kind === 'diagram'))).toBe(true);
  const at = (await page.locator('[data-sketch], .diagram').first().boundingBox())!;
  await page.keyboard.press('r');
  await page.mouse.move(at.x + 60, at.y + 40);
  await page.mouse.down();
  await page.mouse.move(at.x + 160, at.y + 110, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => ed(page, (e) => e.doc.blocks.some((b: any) => b.shapes?.length))).toBe(true);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await saved(page);
  page.once('dialog', (d) => void d.accept());
  await ed(page, (e) => void e.files.createNote({}));
  await expect.poll(() => ed(page, (e) => e.doc.blocks.length)).toBe(1);
  await page.waitForTimeout(400);
  expect(await kept(page, true)).toHaveLength(1);
});

test('16 a note whose save failed is saved, or asked about, before another takes its place', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'other');
  await saved(page);
  const other = await ed(page, (e) => e.file.id);
  await fresh(page);
  await type(page, 'mine');
  await saved(page);
  const mine = await ed(page, (e) => e.file.id);
  // (one save fails, as when the browser is out of room for a moment)
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    (window as any).__mend = () => (IDBObjectStore.prototype.put = put);
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('no room', 'QuotaExceededError');
    };
  });
  await type(page, ' and more');
  await expect.poll(() => ed(page, (e) => e.message)).toContain("couldn't save");
  await page.evaluate(() => (window as any).__mend());
  await page.evaluate((id) => (window as any).__nx.ed.files.openKept(id), other);
  await page.evaluate((id) => (window as any).__nx.ed.files.openKept(id), mine);
  expect(await text(page)).toBe('mine and more');
});

test('16b a new note made while the last one cannot be saved: the last one stays open in a pane of its own', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'mine');
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('no room', 'QuotaExceededError');
    };
  });
  await page.keyboard.press('Control+n');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => (window as any).__nx.ws.panes.map((p: any) => p.ed.doc.blocks[0].items.map((i: any) => i.ch).join('')))).toEqual(['', 'mine']);
});

test('16c what is typed without a pause is saved every few seconds', async ({ page }) => {
  await open(page);
  await fresh(page);
  for (let k = 0; k < 24; k++) {
    await type(page, 'ab');
    await page.waitForTimeout(250);
  }
  expect(await page.evaluate(() => Object.keys(localStorage).some((k) => k.endsWith('.doc') && localStorage.getItem(k)!.includes('"ch":"b"')))).toBe(true);
});

test('16d what is typed while notex is still looking up the note as it starts is saved when another note is opened', async ({ page }) => {
  const disk = new Disk();
  disk.put('C:/docs/essay.ntx', noteFile('draft one'));
  disk.put('C:/docs/other.ntx', noteFile('the other note'));
  await openDesktop(page, disk);
  disk.pick = 'C:/docs/essay.ntx';
  await ed(page, (e) => e.files.openNote());
  await expect.poll(() => text(page)).toBe('draft one');
  // (a slow disk: the note is looked up for a while after the next start)
  disk.slow.set('note_time', 2000);
  await page.reload();
  await ready(page);
  await page.keyboard.press('Control+End');
  await type(page, ', more');
  disk.pick = 'C:/docs/other.ntx';
  await ed(page, (e) => e.files.openNote());
  await expect.poll(() => text(page)).toBe('the other note');
  expect(disk.text('C:/docs/essay.ntx')).toContain('draft one, more');
});

test('17 a pane with an unsaved note keeps it when a notes folder is picked from the other pane', async ({ page }) => {
  const disk = new Disk();
  await openDesktop(page, disk);
  await type(page, 'first pane');
  await page.waitForTimeout(900);
  await page.evaluate(() => (window as any).__nx.ws.newNotePane());
  await type(page, 'second pane');
  await page.waitForTimeout(900);
  await page.keyboard.press('Control+s');
  await expect.poll(() => ed(page, (e) => e.message)).toContain('your notes are saved in');
  // the first pane closed: its note was never in a file
  await page.evaluate(() => (window as any).__nx.ws.close((window as any).__nx.ws.panes[0].id));
  await page.waitForTimeout(300);
  expect(disk.names().map((n) => disk.text(n)).join()).toContain('first pane');
});

test('18 the folder written to by a sync tool that still holds the file: what was typed here is not replaced', async ({ page }) => {
  const disk = new Disk();
  await openDesktop(page, disk, 'C:/notes');
  await note(page, disk, 'Limits');
  disk.put('C:/notes/Limits.ntx', noteFile('from the other computer'));
  disk.full = 'the file is used by another process';
  await type(page, ' of sequences');
  await saved(page);
  await page.waitForTimeout(300);
  await looked(page);
  disk.full = '';
  await looked(page);
  expect([await text(page), ...disk.names().map((n) => disk.text(n))].join()).toContain('Limits of sequences');
});

test('19 a damaged file in the folder does not stop its note from being saved there', async ({ page }) => {
  const disk = new Disk();
  await openDesktop(page, disk, 'C:/notes');
  await note(page, disk, 'Limits');
  // (cut short by a sync tool or a power cut)
  disk.put('C:/notes/Limits.ntx', '{"format":"notex","ver');
  await type(page, ' of sequences');
  await saved(page);
  await page.waitForTimeout(300);
  await looked(page);
  expect(disk.names().map((n) => disk.text(n)).join()).toContain('Limits of sequences');
});

test('20 a note that could not be written to the notes folder says so, with the explorer closed', async ({ page }) => {
  const disk = new Disk();
  await openDesktop(page, disk, 'C:/notes');
  await note(page, disk, 'Limits');
  disk.full = 'the disk is full';
  await type(page, ' of sequences');
  await saved(page);
  await page.waitForTimeout(500);
  await expect(page.locator('body')).toContainText('the disk is full', { timeout: 2000 });
});

test('21 a note renamed from another pane keeps its new name when it is edited', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'one');
  await saved(page);
  const id = await ed(page, (e) => e.file.id);
  await page.evaluate(() => (window as any).__nx.ws.newNotePane());
  await page.evaluate((id) => (window as any).__nx.ed.files.renameKept(id, 'Renamed'), id);
  await page.evaluate(() => (window as any).__nx.ws.activate((window as any).__nx.ws.panes[0].id));
  await type(page, '!');
  await saved(page);
  expect(await kept(page)).toContain('Renamed');
});

test('22 a note saved to the browser but not yet to the folder when notex closed is written there on the next start', async ({ page }) => {
  const disk = new Disk();
  await openDesktop(page, disk, 'C:/notes');
  await note(page, disk, 'Limits');
  // (closed between the two: the write to the folder never comes back)
  await page.evaluate(() => {
    const t = (window as any).__TAURI_INTERNALS__, invoke = t.invoke;
    t.invoke = (cmd: string, args: unknown) => (cmd === 'vault_write' ? new Promise(() => {}) : invoke(cmd, args));
  });
  await type(page, ' of sequences');
  await saved(page);
  await page.waitForTimeout(200);
  await page.goto('/?lab&blank');
  await ready(page);
  await page.waitForTimeout(1500);
  await looked(page);
  expect(disk.text('C:/notes/Limits.ntx')).toContain('Limits of sequences');
});

test('23 a note that cannot be drawn does not stop notex from opening again', async ({ page }) => {
  await open(page);
  // (two formulas with one id, as a merged or hand-edited file can have)
  await page.evaluate(() => {
    const click = HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click = function (this: HTMLInputElement) {
      HTMLInputElement.prototype.click = click;
      const dt = new DataTransfer();
      dt.items.add(new File([JSON.stringify({ format: 'notex', version: 3, arrows: [], blocks: [{ kind: 'p', content: ['a', { m: [], id: 'm1' }, { m: [], id: 'm1' }] }] })], 'sent.ntx'));
      this.files = dt.files;
      this.dispatchEvent(new Event('change'));
    };
    return (window as any).__nx.ed.files.openFromDisk();
  });
  await page.waitForTimeout(900);
  await page.reload();
  await expect(page.locator('.pane')).toHaveCount(1, { timeout: 4000 });
});

test('23b a note that fails as it is drawn: said in its pane, and an empty one can be started there', async ({ page, errors }) => {
  await open(page);
  await fresh(page);
  await type(page, 'fine');
  await saved(page);
  // (something in it no check knows of)
  await page.evaluate(() => {
    const d = (window as any).__nx.ed.doc;
    d.blocks.push({ ...d.blocks[0], id: 'bad', kind: 'diagram', items: [], w: 300, h: 200, shapes: [{ id: 'z', k: 'ink', pts: null }] });
  });
  await expect(page.locator('.failed')).toContainText('can’t be shown');
  await page.getByRole('button', { name: 'start an empty note here' }).click();
  await expect(page.locator('.pane .page')).toHaveCount(1);
  errors.length = 0;
});

test('23c two starts that never got going: the third starts with an empty note, and the next is as usual', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'the note that hangs');
  await saved(page);
  await page.goto('about:blank');
  await page.addInitScript(() => {
    if (location.protocol.startsWith('http') && !sessionStorage.getItem('once')) sessionStorage.setItem('once', '1'), localStorage.setItem('notex.starting', '2');
  });
  await page.goto('/?lab&blank&library');
  await ready(page);
  expect(await text(page)).toBe('');
  await expect(page.locator('.before')).toContainText('opened an empty note');
  expect(await kept(page)).toContain('the note that hangs');
  await type(page, 'on we go');
  await saved(page);
  await page.reload();
  await ready(page);
  expect(await text(page)).toBe('on we go');
});

test('23d a note saved nowhere yet comes back when asked, after a start that gave up (desktop, no notes folder)', async ({ page }) => {
  const disk = new Disk();
  // (the start after this is armed is the third in a row that "didn't get going")
  await page.addInitScript(() => {
    if (sessionStorage.getItem('nx-stuck') !== 'arm') return;
    sessionStorage.setItem('nx-stuck', 'done');
    localStorage.setItem('notex.starting', '2');
  });
  await openDesktop(page, disk);
  await type(page, 'my unsaved lecture notes');
  // (its session backup written: the only copy of it there is)
  await page.waitForTimeout(1500);
  await page.evaluate(() => sessionStorage.setItem('nx-stuck', 'arm'));
  await page.reload();
  await ready(page);
  expect(await text(page)).toBe('');
  // (kept through the starts after it, till it's asked for)
  await page.waitForTimeout(3500);
  await page.reload();
  await ready(page);
  await page.locator('.before').getByRole('button', { name: 'open it again' }).click();
  await expect.poll(() => text(page)).toBe('my unsaved lecture notes');
  await expect(page.locator('.before')).toHaveCount(0);
  await expect(page.locator('.pane')).toHaveCount(1);
  // (and it's the pane's for good: there after the next start, with nothing more to ask)
  await page.waitForTimeout(3500);
  await page.reload();
  await ready(page);
  expect(await text(page)).toBe('my unsaved lecture notes');
  await expect(page.locator('.before')).toHaveCount(0);
});

test('23e a note saved nowhere that fails as it is drawn: saving it is offered, and starting an empty one asks first (desktop, no notes folder)', async ({ page, errors }) => {
  const disk = new Disk();
  await openDesktop(page, disk);
  await type(page, 'only here');
  await page.evaluate(() => {
    const d = (window as any).__nx.ed.doc;
    d.blocks.push({ ...d.blocks[0], id: 'bad', kind: 'diagram', items: [], w: 300, h: 200, shapes: [{ id: 'z', k: 'ink', pts: null }] });
  });
  await expect(page.locator('.failed')).toContainText('isn’t saved anywhere');
  await expect(page.locator('.failed').getByRole('button', { name: 'save it as a file' })).toBeVisible();
  disk.answer = false;
  await page.getByRole('button', { name: 'start an empty note here' }).click();
  await expect.poll(() => disk.asked.length).toBe(1);
  expect(disk.asked[0]).toContain('isn’t saved anywhere');
  // (said no: it stays, and so does its backup)
  await expect(page.locator('.failed')).toBeVisible();
  expect(await text(page)).toContain('only here');
  expect(await page.evaluate(() => Object.keys(localStorage).some((k) => /^notex\.pane\..*\.doc$/.test(k)))).toBe(true);
  errors.length = 0;
});

test('24 a save the browser could not finish says so', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'mine');
  await saved(page);
  // (the write asked for goes through, and the browser then drops the lot, as when it's out of room)
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...a: any[]) {
      const r = (put as any).apply(this, a) as IDBRequest, tx = this.transaction;
      r.addEventListener('success', () => tx.abort());
      return r;
    } as any;
  });
  await type(page, ' and more');
  await expect.poll(() => ed(page, (e) => e.message), { timeout: 2500 }).toContain("couldn't save");
});

test('25 handwriting beside text is still there when the note is opened again', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'some text to write beside');
  await page.keyboard.press('Control+Shift+D');
  await page.evaluate(() => ((window as any).__nx.ed.sketch.tool = 'pen'));
  const at = (await page.locator('.page').first().boundingBox())!, line = (await page.locator('.block').first().boundingBox())!;
  await page.mouse.move(at.x + 300, line.y + 4);
  await page.mouse.down();
  for (let k = 1; k <= 12; k++) await page.mouse.move(at.x + 300 + k * 10, line.y + 4 + (k % 2 ? 12 : 0));
  await page.mouse.up();
  await expect.poll(() => ed(page, (e) => e.doc.ink?.length ?? 0)).toBe(1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await saved(page);
  const id = await ed(page, (e) => e.file.id);
  await fresh(page);
  await type(page, 'another note');
  await saved(page);
  await page.evaluate((id) => (window as any).__nx.ed.files.openKept(id), id);
  await expect.poll(() => text(page)).toBe('some text to write beside');
  expect(await ed(page, (e) => e.doc.ink?.length ?? 0)).toBe(1);
});

test('26b handwriting an older version kept only in the backup of a file note is saved to the file as notex starts, and no copy of the file is made', async ({ page }) => {
  const disk = new Disk();
  disk.put('C:/docs/essay.ntx', noteFile('some text to write beside'));
  await openDesktop(page, disk);
  disk.pick = 'C:/docs/essay.ntx';
  await ed(page, (e) => e.files.openNote());
  await expect.poll(() => text(page)).toBe('some text to write beside');
  await page.waitForTimeout(300);
  // (as an older version left it: the file without it, the backup with it and no time)
  await ed(page, (e) => {
    const key = e.backupKey, d = JSON.parse(localStorage.getItem(`${key}.doc`)!), f = JSON.parse(localStorage.getItem(`${key}.file`)!);
    d.ink = [{ id: 's', k: 'ink', at: d.blocks[0].items[3].id, pts: [300, 4, 0.5, 320, 12, 0.5, 340, 4, 0.5] }];
    d.inkFrom = 'text';
    delete f.time;
    sessionStorage.setItem('was', JSON.stringify([key, d, f]));
  });
  await page.addInitScript(() => {
    const was = sessionStorage.getItem('was');
    if (!was) return;
    sessionStorage.removeItem('was');
    const [key, d, f] = JSON.parse(was);
    localStorage.setItem(`${key}.doc`, JSON.stringify(d));
    localStorage.setItem(`${key}.file`, JSON.stringify(f));
  });
  await page.reload();
  await ready(page);
  await expect.poll(() => disk.text('C:/docs/essay.ntx') ?? '').toContain('"ink"');
  expect(disk.names()).toEqual(['C:/docs/essay.ntx']);
});

test('26 handwriting an older version kept only in its session backup is saved with the note as notex starts', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'some text to write beside');
  await saved(page);
  await page.waitForTimeout(300);
  // (as an older version left it: the note saved without it, the backup with it and no time)
  const id = await ed(page, (e) => {
    const key = e.backupKey, d = JSON.parse(localStorage.getItem(`${key}.doc`)!), f = JSON.parse(localStorage.getItem(`${key}.file`)!);
    d.ink = [{ id: 's', k: 'ink', at: d.blocks[0].items[3].id, pts: [300, 4, 0.5, 320, 12, 0.5, 340, 4, 0.5] }];
    d.inkFrom = 'text';
    delete f.time;
    return (sessionStorage.setItem('was', JSON.stringify([key, d, f])), e.file.id) as string;
  });
  await page.addInitScript(() => {
    const was = sessionStorage.getItem('was');
    if (!was) return;
    sessionStorage.removeItem('was');
    const [key, d, f] = JSON.parse(was);
    localStorage.setItem(`${key}.doc`, JSON.stringify(d));
    localStorage.setItem(`${key}.file`, JSON.stringify(f));
  });
  await page.reload();
  await ready(page);
  await saved(page);
  await fresh(page);
  await page.evaluate((id) => (window as any).__nx.ed.files.openKept(id), id);
  await expect.poll(() => text(page)).toBe('some text to write beside');
  expect(await ed(page, (e) => e.doc.ink?.length ?? 0)).toBe(1);
});
