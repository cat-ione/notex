# Checking the fixes after the review, 9 December 2026

This checks the work done after `docs/review-2026-12-08.md`: the 39 commits from 697e95f to adce333
on `dev`. I read the whole diff against AGENTS.md and README.md and ran the tests. Subagents
read the memory and speed work and the smaller findings. I checked every problem below myself
before it went in, with a test, a probe in the running app, or by reading the code; each one
says which.

No app code was changed. Added: this report, and 7 tests that fail now because of the problems
they show. They're marked `test.fail` / `it.fails`, so the run stays green, and each turns red
once its problem is fixed (make it a plain test then).

| File | Tests | Problems |
|---|---|---|
| `tests/e2e/review-check.e2e.ts` | 1 | RC-1 |
| `tests/e2e/review-check-data.e2e.ts` | 2 | RC-2, RC-6 |
| `tests/e2e/review-check-ux.e2e.ts` | 1 | RC-7 |
| `src/lib/review-check-data.test.ts` | 1 | RC-4 |
| `src/lib/review-check-text.test.ts` | 2 | RC-8 |

## Fixed since this check

Added after the check, on the owner's word to fix what should be fixed. The rest of this report
is as it was written. Each of the 7 failing tests above is now a plain test in its area's file
(`table`, `dataloss`, `desktopfiles`, `graph`, `history`, `markdown`), so the `review-check`
files are gone.

| | What was done | Test |
|---|---|---|
| RC-1 | A row's walls are marked before `block()` copies its characters. The unit tests now run the code as it's built for the browser (`tests/unit-env.ts`), where an existing table test catches this. | `table`: reopened from the notes kept, and read from a file |
| RC-2 | Rust lets the window use a `.ntx` file in the same folder as one it may use, only if it's there (`grant_beside`) | `desktopfiles`; `grants.rs` |
| RC-3 | 5315da3 reverted: graphs work out matrices again, as older notes need | `plot`, `definitions` |
| RC-4 | The newest of each hour and day come first, with room for up to 50 more from the last day | `history.test.ts` |
| RC-5 | "Start an empty note here" saves the note first. One saved nowhere offers "save it as a file", and asks before it's lost. | `dataloss` 23e |
| RC-6 | The notes open before a start that gave up are kept, with a bar offering to open them again or forget them | `dataloss` 23c, 23d |
| RC-7 | The graph window, like the settings, uses Tab itself (`data-own-tab`) | `graph` |
| RC-8 | A link's words and a `[[note\|label]]`'s label may hold a formula; an address or a note's name still can't | `markdown.test.ts`, `export.test.ts` |
| RC-9 | The page says at once that it heard the window being asked to close. If it doesn't within 10 s, Rust closes the window. | `desktopfiles` (the stand-in now has Tauri's events) |
| RC-10 | Leaving a note waits for it to be looked up, then saves it. A note that can't be shown once looked up doesn't stop saving. **Now confirmed:** the new test loses what was typed without the fix. | `dataloss` 16d |
| RC-11 | Rust reads old LaTeX and markdown as windows-1252 | `lib.rs` |
| RC-12 | A relative image address is kept but never loaded; `javascript:` and other schemes are still dropped | `mend.test.ts`, `linked.test.ts` |
| RC-13 | A late message about an older save is ignored. The folder scan sends a note to recently deleted only if its file is still the one found gone. | none of its own (a race between windows) |
| RC-14 | Only addresses on the internet are fetched: checked in the resolver, on redirects, and for an address written out | `lib.rs` |
| 23 | Deleting, renaming, restoring and moving notes and folders wait for the transaction, as saving does | the data-loss and folder tests |
| 50 | A `%` in a `\url{…}` with braces in it stays | `teximport.test.ts` |
| 55 | A dropped note file gets a note's long id | `notes` |
| 59 | The welcome note has Alt+Enter, cut and paste keeping structure, and images from links. F1 marks `\backlinks` as the desktop app's. AGENTS.md lists `labels.ts` and `escape.ts`. | |
| T1 | The unit tests run the browser build (see RC-1) | |
| T2 | Tables reopened from the notes kept | `table` |
| T3 | S1 checks that nothing of the note reached the page. With both safeguards off, it fails. | `regressions` S1 |
| T5 | The layout guard compares every flag of a character | every browser test |
| T6 | CI runs `cargo test` on Windows. The stand-in compares granted paths exactly, as Rust does. | `.github/workflows/check.yml` |
| T7 | Tests for 18 (a drawing's note), and 35 (PDF dialog, list of notes). Each fails without its fix. | `regressions` U7b, A2, A3 |

Both things listed below as suspected but not traced turned out real, and are fixed:

- **The needless "(changed elsewhere)" copy.** An older note file whose handwriting beside the
  text was only in its backup got such a copy on the first start of the new version. A file
  that's the same note but for that is no longer taken for another version (`dataloss` 26b).
- **A version moved while its pictures were tidied.** A version kept while a note's history moved
  to another name lost its pictures. It failed 3 times out of 3. Moving now copies the pictures
  kept meanwhile too, and lets go only of those no version there still uses (`notes`).

After the fixes, every check passes:

- `pnpm test`: 1151 passed, on the browser build.
- `pnpm check`: 0 errors.
- `pnpm test:e2e:quiet`: 757 of 757.
- `cargo test`: 15 passed.

Some things were left on purpose:

- 31's empty key password needs a new signing key, which only the owner can make.
- 56's images from links stay on by default. The setting turns them off.
- 57 (SvelteKit 3) is the owner's call.
- `knownLanguage` stays: its own tests use it.
- 17's other drags have no test of their own.

## In short

**Not safe to merge into main yet.** One new problem loses the structure of every table in a
note as soon as it's opened again from where it's kept, and the next save makes that permanent
(RC-1). Its fix is small. Apart from that, nearly all of the data-loss and security fixes hold
up when I tried to get round them, and the speed and memory claims hold when measured.

New problems by severity: **1 critical, 2 high, 5 medium, 6 low.** There are also 7 gaps in the
tests and a few leftovers in the docs.

## Results

| Check | Result |
|---|---|
| `pnpm install` | fine |
| `pnpm test` | 1148 passed (with the new files: 2 files, 3 expected failures more) |
| `pnpm check` | 0 errors, 0 warnings (504 files, the new tests too) |
| `pnpm test:e2e:quiet` | 742 of 742 effectively. 6 PDF tests failed with a missing trace file, because a test I ran beside the full run cleared `test-results/` under it. Run again on their own (`pdf`, `pdfpages`): 24 passed. The 4 new `test.fail` tests pass as expected failures. |
| `pnpm audit` | 5 advisories, all in SvelteKit's server side, which a static app doesn't run (finding 57, left for the owner) |
| `cargo check` | fine |
| `cargo test` | 11 passed. CI doesn't run it. |
| `cargo audit` | not installed, so not run |

No test is skipped, marked `.only`, or expected to fail apart from the 7 added here.

## The original findings

"Read" means I checked it by reading the code. A test named like DL 13 is in
`tests/e2e/dataloss.e2e.ts`, and U, A and P tests are in the review's own test files.

| # | Finding | Status | Notes |
|---|---|---|---|
| 1 | A large file note replaced by the welcome note at start | Fixed | DL 11; the backup goes to IndexedDB when too big, and is read back (`readBack`) |
| 2 | Start puts an old copy over a newer file | Fixed | DL 10, 10b, 10c |
| 3 | Renaming in capitals only deletes files | Fixed | DL 1, 2; also tried on a real Windows disk |
| 4 | Saving over a note not read yet | Fixed | `NoteDoc.waiting`; see RC-10 for what's left |
| 5 | The same note in two windows | Fixed | DL 13, 13b: both versions are kept, the other as "(changed elsewhere)". Nothing stops two desktop copies, but they'd keep both versions too. See RC-13 |
| 6 | Script from a note (no WebGL) | Fixed | The sanitizer is fixed and the web CSP blocks inline script. The test now passes because of the CSP alone (T3) |
| 7 | A big note in another pane comes back empty | Fixed | DL 12 |
| 8 | Web: a replaced note deleted for good | Fixed | DL 14, 15 |
| 9 | A sync tool holding a file | Fixed | DL 18 |
| 10 | Leaving an unsaved note without asking | Fixed | `persist()` says whether it worked and `leave()` asks (DL 16, 16b, 17). Left over: RC-5, RC-10 |
| 11 | Moving the notes folder sends notes to recently deleted | Fixed | DL 6, 6b, 6c |
| 12 | The same folder by another path | Fixed | DL 5 |
| 13 | Names that separate a note from its file | Fixed | `diskName` and Rust's `inside()`; tricks with `..` and trailing dots don't get out (DL 7, 8, 9) |
| 14 | One note that can't be drawn stops notex starting | Fixed, with new problems | Boundary per pane, three-start rule, `mendDoc` (DL 23, 23b, 23c). New: RC-5 and RC-6 |
| 15 | `$` over a selection deletes it | Fixed | U1. `$` still deletes the selection rather than wrapping it (unchanged) |
| 16 | Notes stop reaching the folder silently | Fixed | DL 19, 20 |
| 17 | End of a slow drag not saved | Fixed at the cause | `ed.changed()` in the sketcher, image corner, drawing note. Only erasing has a test |
| 18 | Opening a note while typing a drawing's note | Fixed | `commitNote` in `leave()`, opening, `saveAll`. U7 tests the typing; the drawing's note itself has no test |
| 19 | Edits shown but saved as before | Fixed | U2, U3 |
| 20 | Cut and paste keeps only text | Fixed | `clip.ts`, `clip.test.ts`; ids kept on a cut, new when already used |
| 21 | History drops old versions after a busy day | Fixed, with a new problem | A busy day no longer pushes out older versions, but a note edited on more than 100 days now loses its oldest daily ones: RC-4 |
| 22 | History of a note with slides fills the disk | Fixed | Pictures kept once (`nxpic:`), versions listed without the notes, versions of deleted notes dropped |
| 23 | A save the browser drops reported as saved | Partly fixed | `written()` waits for the transaction when a note is saved, but not when one is deleted, renamed, moved or restored (`library.ts`) |
| 24 | An older build strips what a newer one saved | Fixed | `NewerFile`: a note from a newer version is refused, not opened and stripped |
| 25 | A table in a code block becomes a table | Fixed | unit test |
| 26 | A note can restyle or blank the app | Fixed | `applyConfig` sets variables through `setProperty`; `css` isn't a note setting any more (read). The settings' own extra CSS is still written into the stylesheet as text, but a note can't set it |
| 27 | Typing slow in long notes, most of all untitled | Fixed | measured: untitled note 258 → 25 ms a key, on pages 118 → 18 |
| 28 | Handwriting slows as ink builds up | Fixed | measured with 2000 strokes: 1281 → 10.6 ms a key, opening 82 → 1.8 s |
| 29 | Images from links don't work in the desktop app | Fixed | fetched by Rust (`fetch_image`), shown as blob URLs, setting to turn them off. See RC-14 |
| 30 | Desktop commands take any path | Fixed, with a new problem | `grants.rs`: only picked files and folders. New: RC-2, links between note files |
| 31 | Signing key to the whole job, empty password, movable tags | Partly fixed | The key is given to one step only, and the actions are pinned to commits. The key still has an empty password |
| 32 | A crash loses more than it should | Fixed | autosave within 5 s while typing (DL 16c); `write_atomic` calls `sync_all`; big backups go to IndexedDB |
| 33 | Closing the desktop window has no handler | Fixed | `onWindowClose` saves every note and asks if one couldn't be saved. See RC-9 |
| 34 | Rename in another pane undone by its next save | Fixed | DL 21; `renameKept` changes the open note's name |
| 35 | Enter in a dialog ignores the focused button | Fixed | `pressesFocused` in History, PDF, notes list, explorer, setup. Only History has a test (A1) |
| 36 | A web update breaks open tabs | Fixed | the service worker keeps the previous cache (read) |
| 37 | A palm ends a long pen gesture | Fixed | read; no pen to try it with |
| 38 | A missed pen lift leaves the pen dead | Fixed | read; no pen |
| 39 | A pen can't select arrows or drawing notes | Fixed | read. A pen stroke starting on an arrow now selects it instead of drawing |
| 40 | Cancelled and two-finger gestures leave things behind | Fixed | read. The graph window now ignores a second finger |
| 41 | Duplicated pane, caret in a deleted fraction | Fixed | U8 |
| 42 | Undoing a new diagram leaves drawing mode on | Fixed | U5 |
| 43 | References keep old numbers | Fixed | U9. The note isn't marked changed, so the file keeps the old number text until the next edit (harmless: it's worked out again on reading) |
| 44 | About 8 KB of memory per character | Fixed, with a new problem | measured 7.81 → 1.50 KB a character, 507 → 97 MB for 11,000 words. The switch broke tables read from storage: RC-1 |
| 45 | Enter redraws every later paragraph | Fixed | measured under load: Enter 147 → 96 ms, undo 210 → 100 |
| 46 | Every autosave reads the whole library | Fixed | read; the 300 MB case wasn't measured |
| 47 | The word count never stops | Fixed | P1 |
| 48 | The explorer's button takes the keys | Fixed | P2 |
| 49 | PDF panes close on any error; damaged notes fail silently | Fixed | the pane says what's wrong and keeps the PDF |
| 50 | Imports lose text | Fixed, with one inconsistency | every row of "Imports in detail" is handled. New: RC-11. A `%` in a `\url` with braces inside is still read as a comment |
| 51 | Accessibility | Partly fixed, with a new problem | Alt+Enter opens links; dim text is now 4.6 to 4.9 to 1. Keeping Tab in dialogs broke the graph window: RC-7 |
| 52 | The editor and export read markdown differently | Fixed, with a new problem | both read a formula the same way now, which stops links holding a formula: RC-8. A formula in a heading also shows as … in page headers |
| 53 | The find bar ignores your keys | Fixed | |
| 54 | Copying into Word | Fixed | nested lists, ticks, tables, captions' pictures |
| 55 | Short ids, also for notes | Partly fixed | notes get long ids (`noteId()`), but a note file dropped on the page still gets a short one (`clipboard.svelte.ts:173`). Item ids unchanged, which the review allowed |
| 56 | Smaller hardening | Mostly fixed | web CSP, zip size limit (1 GB) and CRC check (damaged entries are named), `opener` narrowed. Images from links still load by default (the new setting is on), so whoever sent a note can still tell when it's opened |
| 57 | Dependencies (SvelteKit 3) | Not started | Reasonable: left for the owner, and the 5 advisories are in server code a static app doesn't run |
| 58 | Dead code | Partly fixed, with a change not asked for | `exitStructure` and `looksLikeLatex` removed; `openPath`, `allIds`, `vault_rename` used now. `knownLanguage` (`highlight.ts:76`) is still only used by tests. The matrix algebra, which the review left to the owner, was removed: RC-3 |
| 59 | Docs and wording | Partly fixed | every row of the table is done; what's left is under "Leftovers" |
| 60 | Large files | Fixed | `editor.svelte.ts` 1,937 lines (from 3,356), `NotePane.svelte` 2,089 (from 2,320); `size.test.ts` holds them under 2,000 and 2,100; `imports.test.ts` stops import loops |
| 61 | Duplicated logic | Fixed for the ones listed | the two left (segment distance, dialog styles) have reasons given, which are fair |

The review's own "What was fixed" section says 1 to 43, 45 to 56, 58 and 59 are fixed. That
overstates 23, 31, 51, 55, 58 and 59. It also says the memory switch "is on the `memory`
branch, for review before it goes into dev", but it's already in dev (adce333).

## New problems

Sorted by how much they matter. Within each severity, problems that lose data come first. None
lets a note run script; I found no way round the CSP, the sanitizer or the file grants.

### Critical

**RC-1. Tables come back as one cell per row whenever a note is opened, and the next save keeps them that way.**
`src/lib/format.ts:150-154`, `src/lib/items.svelte.ts:30-37`, `src/lib/model.ts:194`, from adce333. **Confirmed**: test, and
tried in the app (a table typed, another note opened, the first opened again from the notes list:
`|a|b|` came back as one cell holding "|a|b|").

- **Cause:** `block()` now copies the list it's given (`itemList` calls `$state.snapshot`), and
  `decode()` marks a row's `|` as cell walls on the list it gave `block()`, after the copy. The
  block's own characters never get `cell`, and the table tidying adds a wall at each end.
- **Where it happens:** a note opened from a `.ntx` file, from the notes list, the explorer or the
  notes folder, a version restored from history, a zip backup restored, and a pane read back
  because its backup was too big. Reloading from the session backup still works, which is why
  the table tests pass.
- **What it means for you:** every table in a note you reopen turns into one cell per row, and
  as soon as you type anything the broken table is saved. Restoring a version doesn't help
  until this is fixed, because restoring goes through the same reading.
- **Fix:** small (set `cell` on the characters before `block()` is called, or as `block()` makes
  them), risk low. Also add a browser test that reopens a table from the notes list (T2).
  Notes saved while the bug is in place need their tables put back by hand, or a version from
  before it restored after the fix.

### High

**RC-2. On the desktop with no notes folder, a `[[link]]` to another note file in the same folder says the note doesn't exist.**
`src/lib/editor/links.svelte.ts:103-110` with `src-tauri/src/grants.rs`, from 32d26d2. **Confirmed**: test.

- The window may use only files picked in a dialog. The link opens the file beside this one,
  which was never picked, so Rust refuses it, and the message says "no note called “series”
  next to this one" though it's there.
- **What it means for you:** links between note files, which the help describes, stop working
  for anyone on the desktop without a notes folder.
- **Fix:** medium. Let Rust open a `.ntx` file in the same folder as a file already picked
  (the same folder only, `.ntx` only), or ask with the file dialog the first time. Risk: low
  to medium, as it widens the grants a little.

**RC-3. Graphs in older notes that use a matrix, a determinant or a dot product now show an error.**
`math/read.ts`, commit 5315da3. **Confirmed** by reading, and the deleted test.

- The review said the matrix algebra left from the calculator was "your call", since graphs
  could still reach it. The commit removed it anyway, and deleted a passing plot test (`vmatrix`
  at x=2 gives 4) for one that expects an error.
- **What it means for you:** a graph of `y = det(...)` or one using a matrix defined in the note
  now says "matrices can't be plotted". It's in line with "no calculation", but it wasn't
  decided by you.
- **Fix:** keep it, or revert 5315da3 (small, low risk). Your decision.

### Medium

**RC-4. Version history keeps fewer old versions than before: a note edited on more than 100 different days loses its oldest daily versions.**
`src/lib/history.ts:108-121`, from c7eb6e6. **Confirmed**: unit test.

- The new rule keeps one version an hour for the last 8 days and one a day before that, but
  both together only up to half the room (100). The old rule kept up to 200.
- **What it means for you:** a note used all term keeps about the last 100 days of daily
  versions instead of about 200.
- **Fix:** small (let the daily ones use the room the last day doesn't), risk low.

**RC-5. "Start an empty note here" writes the empty note over the session backup without saving the note first.**
`src/lib/editor/files.svelte.ts:405-408`, called at `App.svelte:263`. **Confirmed** by reading.

- **What it means for you:** if a note fails as it's drawn and you press the button, its edits
  since the last save are gone. For a desktop note with no file and no notes folder, the
  backup is its only copy, so the whole note is gone.
- **Fix:** small (keep the note aside first, as `setAside` does, or under a backup key of its
  own), risk low.

**RC-6. After a start that gave up and opened an empty note, an unsaved desktop note is never brought back.**
`src/lib/workspace.svelte.ts:99-125`, from 8de3f36. **Confirmed**: test.

- The third start in a row that doesn't get going opens one empty pane and writes a new layout
  over the old one. The old panes' backups stay in storage, but nothing reads them again. The
  message says "Your saved notes are still there (ctrl+o)", which is true only for notes that
  were saved somewhere.
- **What it means for you:** rare (two crashes or hangs in a row, or the app killed twice within
  3 seconds of starting), but a desktop note not saved to a file or notes folder is lost.
- **Fix:** small to medium (keep the old layout, and offer the panes back on the next start
  that works), risk low.

**RC-7. In the graph window, Tab moves the focus to "done", so the next Enter closes the window instead of adding a row.**
`src/lib/components/keys.ts:11-24` (`keepTabIn`), from 4686f49. **Confirmed**: test, and checked
in the app.

- The graph window is marked as a modal dialog, so Tab is kept in it. But its formula takes keys
  through the note's own handler, with the focus outside the window, so Tab sends the focus to
  the first button. Tab to finish a command in the palette over a graph formula is probably hit
  too (suspected).
- **What it means for you:** typing `y = x^2`, Tab out of the power, and Enter closes the graph
  window.
- **Fix:** small (leave Tab alone while the focus isn't in the dialog, or skip the graph window),
  risk low.

**RC-8. A link whose words hold a formula, or a `[[note link]]` with a formula in its name, is no longer a link.**
`src/lib/markdown.ts:98`, from 4141dd7. **Confirmed**: unit tests.

- The page now reads a formula as the same stand-in character as the exports (finding 52), and
  a link's text may not hold that character.
- **What it means for you:** `[proof that $n^2$ is odd](https://…)` shows as plain text, and so
  does `[[limits of $f$]]`. No text is lost.
- **Fix:** small to medium (allow the stand-in inside a link's words, as before), risk low.

### Low

**RC-9. Closing the desktop window does nothing while the page hangs.**
`src/lib/files.ts:243-257`. **Suspected**: from how Tauri handles a close listener; not tried
in a real build. With a page listener, Tauri waits for the page to answer before closing. A hung
page never answers, so the window can only be ended from the task manager. Before, the window
closed. Fix: small (a timeout on the Rust side), risk low.

**RC-10. While a pane's note is being read back, saves are skipped and leaving doesn't ask.**
`src/lib/editor/files.svelte.ts:53`, `:85`, `:580`, `editor.svelte.ts:536`. **Suspected**, read.
That's a moment at start, or when a note opens in a new pane. `persist()` returns "saved" while
`waiting` is set. Something typed and a note switched within that moment is lost. If showing
the note read back throws, `waiting` stays set and that pane quietly stops saving. Fix: small
(clear `waiting` in a `finally`, and have `persist` return false while waiting), risk low.

**RC-11. The desktop app reads a LaTeX or markdown file that isn't UTF-8 as Latin-1, the web version as windows-1252.**
`src-tauri/src/lib.rs:25-28` against `src/lib/files.ts:30`. **Confirmed**, read. Curly quotes,
dashes and € from Windows-made files become invisible control characters on the desktop only.
Fix: tiny (map 0x80 to 0x9F as windows-1252 does), risk none.

**RC-12. An image whose address is a relative path loses the address when the note is read.**
`src/lib/mend.ts:77`. **Confirmed**: unit probe. A markdown import made by an older version can
hold `![fig](figs/one.png)`. It never showed in notex, but the address is dropped on the next
save and the markdown export writes `![fig]()`. Fix: tiny (keep the address, just don't load
it), risk none.

**RC-13. The in-memory list of notes can keep an older row when two windows save at nearly the same moment.**
`src/lib/library.ts:52-135`, used by the notes folder's scan (`vault.svelte.ts`). **Suspected**,
read. A message from another window about an older save can arrive after this window noted
its own newer one. The scan builds its "gone" list from that list without reading the row
again, so a stale `disk` could send a note to recently deleted. It needs two windows or two
desktop copies writing at once. Fix: small (keep the newer `updated`, read the row again in
the scan), risk low.

**RC-14. A note's images from links make the desktop app fetch any address, including ones on your own network.**
`src-tauri/src/lib.rs` (`fetch_image`). **Confirmed**, read. Opening a note someone sent you sends
GET requests to whatever its images point at, such as `http://192.168.1.1/…`. A browser's own
`<img>` does the same, and the response is only shown if it's an image, so this matters only
for devices that act on a plain GET. Fix: small (refuse private and loopback addresses), risk
low.

## Gaps in the tests

- **T1. The unit tests run a different runtime from the app.** Vitest runs Svelte's server
  build here, where `$state.snapshot` doesn't copy, so a block's items are the very objects it
  was given. RC-1 passes in a unit test and fails in the browser. `items.test.ts` and
  `model.test.ts` test behaviour the app doesn't have. **Confirmed.**
- **T2. No browser test opens a table from where it's kept.** "Kept and opened again" only
  reloads the session backup.
- **T3. The script-from-a-note test (S1) now passes because of the CSP**, so the sanitizer could
  break again without a test failing. A unit test of the sanitizer itself would catch it.
- **T4. Tests deleted or changed:**
  - The `vmatrix` plot test was replaced by one expecting an error (RC-3).
  - `vault.test.ts` lost its case for a free name taken in other capitals. The browser tests
    DL 1 and 2 still cover renames in capitals.
  - The panes test now waits (`expect.poll`) for a note opened in a new pane, which is now
    read in a moment later. That's reasonable.
- **T5. `guard.ts` compares only some of a character's flags** (marks, bold, italic, strike,
  highlight, links, colours), not footnotes, underline, superscript, subscript, code or `c`.
- **T6. CI never runs `cargo test`**, and the desktop stand-in (`tests/e2e/desktop.ts`) is less
  strict than Rust (it doesn't care about capitals or the canonical path). So the grants are
  tested against a copy of the rule, not the rule.
- **T7. Fixes with no test:**
  - 17 (apart from erasing)
  - the drawing's note in 18
  - 35 beyond History
  - 31 and 36
  - 37 to 40, which have only synthetic pointer events
  - 46

## Changes you'd notice

### Asked for by the review

- **Undo and saving:**
  - `$` and Ctrl+M over a selection can be undone.
  - A slow drag is saved to its end.
  - A drawing's note being typed is kept when another note opens.
- **Editing:**
  - Lines cut or copied in notex paste back with their structure.
  - A table in a code block stays code.
  - Enter or Space on a focused dialog button presses it.
- **Pen and touch:**
  - A palm doesn't end a long stroke, and a missed lift doesn't leave the pen dead.
  - The pen selects arrows and drawing notes, and resizes images. A stroke that starts on an
    arrow now selects or drags it instead of drawing.
  - Two fingers, or a cancelled gesture, leave nothing half drawn.
- **Small fixes:**
  - Undoing a new diagram leaves drawing.
  - References follow a numbering change.
  - The word count stops at rest.
  - The explorer's button no longer takes the keys.
- **Failures:**
  - A PDF pane that can't open its PDF stays open with a message.
  - A note that can't be drawn says so in its pane.
  - After three starts in a row that don't get going, the next one opens an empty note.
- **Imports** read more correctly. An HTML comment in imported markdown now shows as text unless
  it's notex's own.
- **New questions and messages:**
  - "couldn't be saved. Leave it anyway?"
  - a question when most notes vanish from the folder at once
  - closing the desktop window saves every note, and asks if one couldn't be saved
  - a note from a newer notex is refused
  - a zip over 1 GB is refused
  - a version that can't be kept is said
  - folder errors show in the status bar
- **Saving:**
  - Typing without a pause is saved every few seconds.
  - In the web version, a replaced note with anything in it goes to recently deleted.
  - Two windows saving the same note keep both versions.
- **Keys and looks:**
  - Alt+Enter opens the link at the caret.
  - Dim text is lighter in midnight and phosphor, darker in paper.
  - The find bar follows your own keys.
- **Wording** in help, settings and commands. The window title uses "·".
- **Images from links:** a new setting, on by default. They now show in the desktop app.
- **Copying into Word** keeps nested lists, ticks, tables and pictures with captions.
- **The outline** shows a formula in a heading as ….
- **The desktop app** can use only files and folders picked in its dialogs. Older versions'
  recent files and notes folder are handed over once.

### Not asked for

- **Graphs no longer work out matrices** (RC-3). The review left this to you.
- **Tab stays inside dialogs**, the graph window included, which caused RC-7. The review asked
  for dialogs to keep Tab, but not in the graph window, which isn't one.
- **Links holding a formula stop working** (RC-8), a side effect of finding 52.
- **Deleting whole lines** (from one line's start to another's) now leaves the line after the
  selection exactly as it was, kind included. Before, the first line's kind stayed
  (`editor.svelte.ts:1174`). It's what most editors do, but nobody asked.
- **The copy kept for pasting is shared by all panes** (`clipboard.svelte.ts:21`), so pasting
  into another pane keeps structure too. Harmless.
- **The LaTeX export** writes `^` and `~` in prose as themselves, not accents. This is a bug fix.
- **`\move`** lists the folders at once.
- **Page headers** show a formula in a heading as ….
- **A note opened in a new pane** shows a moment before its text is read in.
- **The "started with an empty note" message** says "Your saved notes are still there
  (ctrl+o)". On the web, Ctrl+O opens a file, the message ignores your own keys, and
  "what was open last time" is the kind of phrasing AGENTS.md asks to avoid.

## Data safety, security and speed: what I traced

- **Saving and leaving:** every path that replaces a note goes through `leave()` or
  `okToReplace()`. The exceptions are RC-5 and the moment covered by RC-10. Updates refuse to
  restart if a note couldn't be saved (`updates.ts:41`). Creating a note while the last one
  can't be saved keeps it open in a pane (DL 16b). That save wasn't there before either.
- **The notes folder:**
  - The scan skips rows not written yet.
  - It asks when more than half (and more than 2) of the notes are gone.
  - A rename or move made in the file manager is followed.
  - A damaged file is set aside as "(damaged).txt", not written over.
- **History:** pictures are kept once and tidied after 60 seconds, and versions move with
  pictures. I didn't trace the case where a version moves while its pictures are being tidied.
- **Old files and settings:**
  - `.ntx` version 3 is unchanged.
  - Older notes open, with ink pinned to characters and with BOMs.
  - Old settings load: a new key action (`openlink`) and a new setting, nothing renamed.
  - Exceptions: RC-1 (tables) and RC-12 (relative image addresses).
- **Security:**
  - Web CSP: own scripts only, no `eval`.
  - KaTeX `trust` allows only `\htmlData` and `\htmlClass` with notex's own `nx-` classes
    (`math/preview.ts:8`), so a note can't bring links or styles in through a formula.
  - Unknown commands in a note are replaced by what's in them (`mend.ts`).
  - Colours and shape fields are limited to known values.
  - Opacity is turned into a number before it's put in an SVG.
  - Desktop file grants are exact path matches, so a path that doesn't match fails closed.
  - The one-time hand-over of older paths (`grant_known`) is written down after its first use,
    so it can't be used again.
  - Capabilities are narrowed to what's used. `connect-src` gained `'self'` only.
  - The release key is in one step, and the actions are pinned.
  - Nothing was loosened to make a feature or test work.
  - What's left: the empty key password (31), images from links on by default (56), and RC-14.
- **Speed and memory** were measured by a subagent on builds of 697e95f and adce333, served side
  by side while the full browser suite ran, so absolute times are high: compare the columns.

| Claim | Old build | adce333 | Verdict |
|---|---|---|---|
| 7.8 → 1.5 KB JS a character; 507 → 97 MB for 11,000 words | 7.81 KB, 506.7 MB | 1.50 KB, 97.3 MB | holds |
| 0.8 to 1.2 → 0.5 KB in the page a character; 5.2 → 2.2 elements | 0.78 KB, 5.2 | 0.54 KB, 2.2 | holds |
| Opens in 2.9 → 1.0 s | 2.07 s | 1.13 s | holds (about twice as fast) |
| A key on a long note 14.0 → 9.4 ms | 29.9 | 23.7 | faster |
| Enter and undo 63 and 80 → 44 and 42 ms | 147, 210 | 96, 100 | faster |
| Untitled note (130 ms a key in the review) | 258 | 25 | holds |
| On pages (77 ms) | 118 | 18 | holds |
| One citation (55 ms a key, 42 an arrow key) | 57, 46 | 9.7, 6.0 | holds |
| 2000 strokes: a key 1 s → 17 ms | 1281 ms | 10.6 ms | holds |
| Among drawings 20.0 → 19.2 ms | 45.2 | 43.7 | about the same, as claimed |
| Nothing of a note held once another opens | 114 MB held | 11.7 MB held | not quite, but far better |

The caches that were checked are cleared on edit, undo, paste, replace, load and in duplicate
panes:

- citation numbers
- graph definitions
- the note's title
- ink as JSON
- block counts

Autosave after a pause loses no last edit. It writes 600 ms after the last key, at most 5 s
apart while typing, and on leaving and closing.

## Leftovers

- **Docs:**
  - F1 lists `\backlinks` without saying it's the desktop app's (`Help.svelte:46`).
  - The welcome note doesn't mention Alt+Enter, the images-from-links setting, or cut and paste
    keeping structure. AGENTS.md says new features go in it.
  - AGENTS.md's table of files doesn't list `labels.ts` or `escape.ts`.
  - The review's "What was fixed" section is out of date (see the end of "The original
    findings").
- **Code:**
  - Two doc comments are stacked at `sketch/sketcher.svelte.ts:515`: `exit()`'s now sits above
    `get gone()`.
  - The matrix removal left steps that do nothing in `math/read.ts:327`, `:372` and `:429`.
  - Some exports are used only in their own file: `diskName`, `VERSION`, `UNZIP_MAX` and
    `ZipEntry`.
- **Checked and clean:**
  - No debug code. The only `console.error` is in the note's error boundary.
  - New dependencies: `reqwest` and `rustls`, for images from links (already pulled in by the
    updater), and Playwright 1.65. Both are justified.

## What I didn't check

- **A real desktop build.** Desktop behaviour was checked with the browser tests' stand-in, by
  reading the Rust, and with `cargo test`. RC-9 especially needs a real window.
- **macOS and Linux:** paths, capitals and the system dialogs.
- **Real hardware:** pens and touch screens (37 to 40), and screen readers.
- **`cargo audit`**, which isn't installed.
- **The release workflow**, which wasn't run.
- **Speed figures I didn't take myself.** A subagent measured them (above). Finishing a pen
  stroke and the 300 MB slides autosave weren't measured.
- **Two desktop copies at once**, beyond what two browser tabs show (RC-13).
- **Two things I suspected but didn't trace to the end:**
  - An older note opened from a file with handwriting beside its text is marked changed at
    start. If its file also changed elsewhere, that might make a "(changed elsewhere)" copy no
    one needed.
  - A version moved to another note while its pictures are being tidied.
