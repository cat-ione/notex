# AGENTS.md

How to work on notex, for coding agents (and anyone new to the code). What it does is in
`README.md` and the F1 help; this is the how.

## The project

A math notetaking app: prose and formulas in one flow, drawings attached to what they point
at, a pen and touch screen as good as a keyboard. Svelte 5 (runes) + SvelteKit as a static
SPA + Tauri 2 for the desktop, KaTeX for rendering, pnpm. It is also a PWA on GitHub Pages.

What matters to the owner:

- **Typing at lecture speed.** Nothing should make you stop to fix formatting; markdown is
  read from the text as you type, never a separate mode.
- **Customizable.** Behaviour that someone might not want is a setting (`src/lib/config.ts`,
  shown in `Settings.svelte`), with a sensible default.
- **Terminal-modern look**: mono UI font, quiet panels, keys shown beside actions.
- **Pen and touch first-class**: everything reachable from where the pen is (the ring menu),
  not only from bars.
- **Plain wording** in the UI, help and docs: short, concrete, no em dashes in prose. Write
  the way a person would say it, with the ordinary word for a thing: "ranges", "zoom to fit",
  "edit graph", "pan", "more actions", "unknown letter “q”". Avoid roundabout "what it…"
  phrases ("what it shows", "what to plot", "what to do with it", "back to what all notes
  have") and colon shorthand ("(shift: by 10)", "Hidden, it…", "a “)” missing"); write
  "(shift moves by 10)", "When it's hidden…", "missing “)”". Name a thing with a plain noun
  instead of describing it with "its…" or "this note's…": "note history" and "past versions
  of this note", not "this note's history" and "its versions, kept as you edit it". The code
  comments' own style doesn't carry over into what the user reads.

## Commands

```sh
pnpm install            # (core-js's install script is denied in pnpm-workspace.yaml: that's fine)
pnpm dev                # the browser version, http://localhost:1420
pnpm test               # unit tests (vitest), src/**/*.test.ts
pnpm check              # svelte-check: must be 0 errors
pnpm test:e2e           # browser tests (Playwright): builds, then serves on :4173
pnpm test:e2e:quiet     # the same with a quarter of the cores, at the lowest priority
pnpm test:e2e:quiet table sketch         # some of them, by file name
pnpm test:quiet                          # the unit tests, the same way
node tools/quiet.mjs pnpm check          # any command, the same way
```

Someone is usually working on the machine while tests run: use the quiet forms for every run,
even a few tests, so the build and the browsers don't slow everything else down.

`CHROME=<path to chrome.exe> pnpm exec playwright test` uses a Chrome you have instead of
Playwright's own. The browser tests reuse a server already on :4173, so after changing
`src/` stop that server (or let the run build afresh) or you are testing old code.

The web version is a preview holding one note at a time (`oneNote()` in `vault.svelte.ts`);
many notes kept, listed and in folders are the desktop app's. The browser tests stand in for the
desktop with `?library` (the `open` helper adds it; `open(page, '', { oneNote: true })` tests the
web version as it is) and `?notesfolder` for the notes folder.

Opening the app with `?lab` exposes the editor as `window.__nx` (`src/lib/dev.ts`): `__nx.ed`
is the Editor, `__nx.tex()` the LaTeX export, `__nx.formulas()` each formula's LaTeX. The
browser tests drive the app through real keys and pointer events and read the state there.
They also open it with `?guard` (`src/lib/guard.ts`), which checks after each layout that the
page shows the note as it is, and fails the test if it doesn't.

## Where things are

| | |
|---|---|
| `src/lib/model.ts`, `items.svelte.ts` | the document: blocks of items (a character or a formula), arrows, marks, ink; a block's list of items, which Svelte doesn't wrap |
| `src/lib/editor.svelte.ts` | the Editor class: every key, mode, typing in text and math, the mouse, undo |
| `src/lib/editor/` | the Editor's parts, each a class holding the editor (`ed.mouse` for clicks, drags and the wheel, `ed.mathEd` for keys in a formula, `ed.tables`, `ed.finder`, `ed.drawings`, `ed.menus`, `ed.noteEd`, `ed.graphEd` for a graph's window, `ed.history` for a note's versions, `ed.pageLayout`, `ed.files`, `ed.paper`, `ed.commands` for the palette, `ed.clipboard` for copy, paste and dropped files, `ed.images`, `ed.formatting` for alignment, spacing and colour, `ed.sheets` for a note on pages, `ed.links` for links between notes, `ed.sections` for folding and the outline, `ed.refs` for numbering and references, `ed.reader` for screen reader support, `ed.cites` for citations and sources, `ed.typing` for keys typed in text, `ed.lists` for lists, boxes to tick and theorem boxes, `ed.ring` for the ring menu, `ed.tips` for the status bar's tips) |
| `src/lib/editor/shared.ts` | the types and small helpers the Editor and its parts share |
| `src/lib/workspace.svelte.ts` | the window's panes (each a note's Editor, or a PDF), the active one, and what they share: the settings, the panels |
| `src/lib/components/App.svelte` | the window: toolbar, status bar, panels, the panes side by side; keys to the active pane |
| `src/lib/components/NotesPanel.svelte`, `Explorer.svelte` | the notes kept in the browser, in folders: the ctrl+o list, and the tree at the left (ctrl+shift+e) |
| `src/lib/components/NotePane.svelte` | a note's pane: blocks, caret, selection, menus, the touch keyboard's field; the pointer's gestures that start in it |
| `src/lib/teximport.ts`, `zip.ts` | a LaTeX file read in as a note; zip files (backups of the browser's notes) |
| `src/lib/markdown.ts` | inline markdown (bold, links…), headings, fences, horizontal lines |
| `src/lib/clip.ts`, `paste.ts`, `copyhtml.ts` | lines cut or copied in notex kept as they are; text from elsewhere read in; what Word gets |
| `src/lib/mend.ts` | a note put right as it's read (a damaged file, one made by hand) |
| `src/lib/labels.ts` | the notes on drawn shapes: drawn, measured, and laid out along a line |
| `src/lib/escape.ts` | text made safe to put in HTML or a regular expression |
| `src/lib/bib.ts`, `sources.svelte.ts` | BibTeX read in and written out as a source; the sources you cite from, kept in the browser |
| `src/lib/math/` | the formula tree: typing in it (`edit.ts`), commands (`defs.ts`), LaTeX out (`latex.ts`) and in (`parse.ts`) |
| `src/lib/sketch/` | diagrams and ink: shapes, the Sketcher (pointer gestures, tools), graphs (`plot.ts`; 3D drawn by WebGL in `gl3d.ts`/`render3d.ts`, finely in `solid.worker.ts`; tracing in `trace.ts`), shape recognition, TikZ |
| `src/lib/tables.ts` | table rows: cells between wall characters |
| `src/lib/format.ts` | the `.ntx` file format (only what can't be read from the text is stored) |
| `src/lib/export.ts`, `mdfile.ts`, `pdf.ts` | LaTeX, markdown, PDF (in the browser) |
| `src/lib/files.ts`, `library.ts` | files on desktop (every command through `desk()`) and in the browser; notes kept in the browser |
| `src/lib/linked.svelte.ts` | images from a web address as the page shows them: fetched by the desktop app, not at all with the setting off |
| `src/lib/vault.svelte.ts` | the notes folder on disk (picked on the first ctrl+s): each note a file in it, kept in step with the notes kept in the browser both ways; `usesLibrary()` says whether notes are kept (the browser, or a desktop with a notes folder) |
| `src/lib/config.ts` | settings, their defaults, themes |
| `src/lib/keymap.ts` | every action's keys, and the ones you set yourself |
| `src/lib/presets.ts`, `starttext.ts` | the new note dialog's presets, and the text a preset starts with |
| `src/lib/obsidian.ts` | an Obsidian vault read in |
| `src/lib/updates.ts`, `reset.ts`, `onboarding.ts` | the desktop app's updates; resetting notex; the first start |
| `src/lib/pdfstore.ts` | the PDFs open in panes, kept in the browser so they come back after a reload |
| `src/lib/history.ts` | each note's versions (IndexedDB), and which to keep; a note's pictures are kept once, apart from its versions |
| `src/lib/slides.ts` | a PDF's pages as slides to write on (pdf.js, loaded when used) |
| `src/lib/welcome.ts` | the welcome note: shows every feature, so new features go in it |
| `src-tauri/` | the desktop app (Rust): file access, only to files and folders picked in its own dialogs (`grants.rs`; the browser tests' stand-in, `tests/e2e/desktop.ts`, checks the same), images from links fetched, saving a PDF (by the system on Windows) |
| `tests/e2e/` | browser tests, one file per area |
| `tools/` | performance and layout tools (see README) |

## How the editor thinks

- **Markdown is read from the text.** A block's kind (heading, code) and each character's
  flags (bold, mark, link…) come from `Editor.derive` / `deriveBlock` after an edit. Don't
  store what the text already says; do store what it can't (a list item's tick, a box, a
  fold).
- **Panes**: the window (`Workspace`) holds panes side by side, each a note's `Editor` or a
  PDF. Keys go to the active pane (`ws.ed`); a pane answers only to pointer gestures that start
  in it. The note itself (text, file, undo, caches) is a `NoteDoc`: an editor's own, or shared
  with a duplicate's (`\duplicate`), whose view follows the other's edits (`followTwin`). Each
  pane keeps its own session backup (`writeBackup`), and the layout is kept beside them.
- **Undo snapshots are cached per block** (`blockSnaps`). Any change to a block that isn't the
  one being typed in (a diagram's shapes, a tick, a box) must call `forget(blk)` /
  `forgetBlock(blk)`, or undo restores a stale copy.
- **A change with no undo step of its own** (a drag going on after the step it began with) calls
  `ed.changed()`, or it isn't saved.
- **A block's items change only through `spliceItems`, `appendItems`, `setItem` and
  `editItems`** (`model.ts`), never the list's own methods, and a changed character is a new
  object with the same id (`charWith`), never changed in place. Svelte doesn't watch the list
  (`items.svelte.ts`), so a change made any other way doesn't show. `items.test.ts` checks the first.
- **Drawings anchor to ids**, never positions, so they follow the text as it's edited.
- **What's drawn on a note is an `InkList`** (`sketch/shapes.ts`), which Svelte doesn't wrap, so
  thousands of strokes stay quick. Its shapes are never changed in place: put a new one in.
- **Modes**: `text`, `math`, `palette`, `style` (a drawing selected), `pick` (choosing an
  arrow's ends), `sketch` (drawing). `touch()` after an action recomputes what depends on it.
- **The palette** (`\` or Ctrl+K, `ed.commands`) lists commands for a context (`math`, `text`, `draw`,
  `style`, `ref`); a command's `tags` and the `TAGS` map let a group word find it.
- **Pointers**: `ed.pointer` is the last kind used (mouse, pen, touch). The Sketcher takes
  pen and finger gestures; the pen's side button selects; a tap of it, or a finger held,
  opens the ring menu (`RadialMenu.svelte`).
- **Free ink is stored unzoomed**; the zoom (`--zoom`) is applied when drawing it.
- **Parts of the Editor** (`src/lib/editor/`, and the Sketcher) are classes built with the
  editor (`constructor(private ed: Editor)`) that reach the rest through `this.ed`. The state
  the page reads mostly stays on the Editor (`ed.find`, `ed.palette`, `ed.file`); a part keeps
  what only it uses. An area with a few hundred lines of its own goes in a part, not the class. `size.test.ts`
  keeps `editor.svelte.ts` and `NotePane.svelte` from growing.

## Conventions

- **Match the surrounding code**: its comment density, naming and idiom. Comments say why,
  in plain sentences; a parenthetical aside is common, as `// (a closed loop: not a tap)`.
- **Small, focused commits** as work goes on; the message says what changed for the user.
- **Tests with every change**: a unit test for logic in a plain module, a browser test for
  anything you'd check by using the app. Test names read as a sentence of what happens.
- **Docs move with features**: F1 help (`Help.svelte`), `README.md` (core features only), the
  welcome note, and the status bar's hints (`StatusLine.svelte`).
- **No new dependency** without a good reason; load heavy ones only when used (`import()`).
- **Don't break files**: `format.ts` must keep opening notes saved by older versions.

## Branches

Work on `dev`; every push there runs the tests and the type-check in CI. `main` is what the
site and releases are built from: merge into it only when asked.

## Gotchas

- On Windows, shell heredocs can mangle backslashes and non-ASCII characters (`\`, `’`).
  Write scripts and test strings to a file with an editor tool, or build them with
  `String.raw` / `String.fromCharCode(92)` in tests.
- Playwright counts zero-size elements as hidden: the ring menu's root is 0×0, so check one
  of its parts (`.radial .middle`).
- An SVG captured for the browser PDF loses the page's stylesheet; `pdf.ts` writes the
  computed styles onto it for the capture. The capture (html-to-image) lays a copy of the page
  out again, and anything that moves it moves the text away from the drawings: it shrinks
  font sizes, fixes every box's height (so margins don't collapse through it) and rounds
  borders to another pixel ratio. `pdf.ts` works round these; prefer padding to margins and
  avoid inset shadows in the paper layout (`html.nx-print`). `tests/e2e/pdfpages.e2e.ts`
  reads the PDF back (`pdfread.ts`) and compares each sheet with the screen.
- The page is copied once for the whole PDF, and only the CSS properties in `PAPER_STYLES`
  (`pdf.ts`) are copied, and only where they differ from what the copy would have anyway:
  copying is nearly all the time a PDF takes. Styling the paper layout with a property not in
  that list fails a test in `pdfpages.e2e.ts`; add it there. `patches/` holds a small speed fix
  to html-to-image (see `pnpm-workspace.yaml`).
- The web version has a security policy (`csp` in `svelte.config.js`; the desktop app's is in
  `src-tauri/tauri.conf.json`): only its own scripts, and nothing evaluated from a string. So in a
  browser test `page.waitForFunction` fails; use `until(page, () => …)` from the helpers.
- Pointer tests send synthetic `PointerEvent`s; real pens and touch screens differ (a long
  press is also a `contextmenu`, the side button a right-click), so handle both.
