// Problems found by the review check of 9 December 2026 (docs/review-check-2026-12-09.md), in
// saving, files and the desktop app's file access. Each is marked `test.fail`: it fails now, which
// is what the check found, and passes once the problem is fixed (then make it a plain `test`).
import { test, expect, ed, text } from './helpers';
import { Disk, noteFile, openDesktop } from './desktop';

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
