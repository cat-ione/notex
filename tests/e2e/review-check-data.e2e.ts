// Problems found by the review check of 9 December 2026 (docs/review-check-2026-12-09.md), in
// saving, files and the desktop app's file access. Each is marked `test.fail`: it fails now, which
// is what the check found, and passes once the problem is fixed (then make it a plain `test`).
import { test, expect, ed, text, type } from './helpers';
import { Disk, noteFile, openDesktop, ready } from './desktop';

// RC-D1: the desktop app lets the window use only files picked in its dialogs (grants.rs), and a
// [[link]] between file notes opens the file next to this one, which was never picked.
test.fail('a [[link]] between two note files in the same folder opens the other one (desktop, no notes folder)', async ({ page }) => {
  const disk = new Disk();
  disk.put('C:/docs/limits.ntx', noteFile('limits, see [[series]]'));
  disk.put('C:/docs/series.ntx', noteFile('the series note'));
  await openDesktop(page, disk);
  disk.pick = 'C:/docs/limits.ntx';
  await ed(page, (e) => e.files.openNote());
  await expect.poll(() => text(page)).toContain('limits');
  await ed(page, (e) => e.links.openNoteNamed('series'));
  await expect.poll(() => text(page), { timeout: 3000 }).toBe('the series note');
});

// RC-D3: after two starts that didn't get going (startTries in workspace.svelte.ts), the third
// starts with an empty note and writes a new layout over the old one. The old panes' backups stay
// in localStorage but are never read again, and for a desktop note not saved anywhere yet (no
// notes folder, no file) that backup is the only copy of it.
test.fail('a note not saved anywhere yet comes back after a start that gave up and opened an empty note (desktop, no notes folder)', async ({ page }) => {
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
  expect(await page.evaluate(() => Object.keys(localStorage).some((k) => /^notex\.pane\..*\.doc$/.test(k)))).toBe(true);
  await page.evaluate(() => sessionStorage.setItem('nx-stuck', 'arm'));
  await page.reload();
  await ready(page);
  // (the start that gave up: an empty note, as it says)
  expect(await text(page)).not.toContain('my unsaved');
  await page.waitForTimeout(3500);
  await page.reload();
  await ready(page);
  await expect.poll(() => text(page), { timeout: 3000 }).toContain('my unsaved lecture notes');
});
