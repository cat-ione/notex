# notex

A note-taking app for math. You type text and formulas together, fast enough to keep up
with a lecture, and you can draw arrows, boxes and notes directly on parts of an equation.

![notex](docs/screenshot.png)

**Try it in your browser:** https://cat-ione.github.io/notex/

## Features

- **Math as you type.** Press `$` to start a formula. Fractions, exponents and subscripts work
  the way you'd write them (`a/b`, `x^2`, `a_n`), and any LaTeX command is available with `\`.
  Formulas are rendered with KaTeX as you type.
- **Drawings that stay attached.** Draw arrows between symbols, or circle, box, underline and
  annotate parts of your notes. Drawings stay attached to what they point at while you keep
  editing.
- **Markdown.** Headings, lists, checklists, bold, italic, links, quotes, footnotes, citations
  and code blocks with syntax highlighting, written as plain markdown.
- **Citations.** Read in a BibTeX file and cite with `[@key]` (`[@key, p. 12]` for a page). The
  sources you cite are written out under References and become a bibliography in LaTeX.
- **Built for lecture notes.** Theorem, definition and proof boxes, numbered equations, and
  references that keep their numbers up to date. Fold sections, see an outline, and search
  across all your notes. Keep notes in folders, link them with `[[a note]]`, and open notes
  and PDFs (a problem set) in panes side by side.
- **Tables, diagrams and graphs.** Markdown tables that work like a spreadsheet, simple
  diagrams and flowcharts whose lines snap together and stay joined, and graphs of the functions, equations and inequalities you type in,
  parametric and polar curves too, in 2D or 3D. A graph is edited in a big window, like a
  graphing calculator: a formula a row, its sliders and ranges beside the graph, tables of
  points with curve fitting, and coordinates traced along a curve.
- **Pen and touch.** Write and draw with a pen on a tablet, with a tool menu that opens where
  the pen is. Open a PDF (lecture slides, a paper) to draw and highlight on each page, with your
  notes under it.
- **Export and import.** Save a note as a PDF, copy it as LaTeX (drawings included), or save it as
  markdown. Open markdown and LaTeX files as notes.
- **Make it yours.** Themes, fonts, text size, your own snippets and custom CSS.
- **Screen readers.** Alt+Shift+Z turns on screen reader support: the caret's letter, word or line
  is read as you move, formulas in words, and every button and panel has a name.

## Getting started

The quickest way is the [browser version](https://cat-ione.github.io/notex/). Notes are saved
in your browser as you type, and once loaded it also works offline and can be installed as an
app.

There's no release of the desktop app yet, for Windows, macOS or Linux, but every update builds
its installers: open the newest run of
[the desktop workflow](https://github.com/cat-ione/notex/actions/workflows/release.yml) and
download yours under "Artifacts" (you need to be signed in to GitHub). It isn't signed yet, so
the first time Windows asks you to choose "More info" and then "Run anyway", and on a Mac you
right-click the app and choose "Open". You can also build it from source (see
[Development](#development)).

## Basics

| Key | What it does |
|---|---|
| `$` / `$$` | Start an inline / display formula |
| `\` or Ctrl+K | Command palette |
| Esc | Leave a formula |
| Alt+drag | Draw an arrow |
| Alt+Shift+drag | Draw a shape |
| Ctrl+B / Ctrl+I | Bold / italic |
| Ctrl+F / Ctrl+H | Find / find and replace |
| Ctrl+S / Ctrl+O / Ctrl+N | Save / open / new note (Alt+N in a browser tab) |
| Ctrl+P | Save as PDF |
| Ctrl+, | Settings |
| F1 | Help, with every shortcut |

## Files

Every note is kept automatically, in folders: the explorer at the left (Ctrl+Shift+E, or ☰ in
the toolbar) shows them as a tree, where you make, rename and move them. Ctrl+O lists your recent
notes and finds any note as you type, and a deleted note waits 30 days under "recently deleted"
(in the file menu) in case you want it back. Each note also keeps a
history: `\history` shows the versions saved every few minutes as you edit it, and restores one.

The first time you press Ctrl+S, notex asks for a folder on disk for your notes. From then on
every note is a `.ntx` file in it, in folders as in the explorer, saved as you type; a note
added, changed or deleted there by another program (a sync tool, say) shows up in notex too.
The file menu's "notes folder" picks another folder and moves your notes there. In a browser
that can't pick folders (Firefox), Ctrl+S saves the note to a file of its own instead, and keeps
saving to it. `\importnotes` brings notes in from files.

Notes are saved as `.ntx` files (compact JSON). Markdown (`.md`) and LaTeX (`.tex`) files open
as notes too: a LaTeX file's sections, lists, theorems, numbered equations and references
become the note's own.

## Settings

Ctrl+, opens the settings and the config file. On the desktop app, the file is `config.json`
in the app's config folder, and you can edit it in any editor. For example:

```jsonc
{
  "theme": "midnight",                  // or phosphor, paper, or your own
  "fontSize": 16,
  "fonts": { "prose": "", "mono": "" },
  "snippets": {
    "math": { "norm": "\\left\\| # \\right\\|" },   // # is where the cursor goes
    "text": { "->": "→" }
  },
  "themes": {
    "ember": { "base": "midnight", "colors": { "accent": "#ff9e64" } }
  },
  "css": ".block.h1 { letter-spacing: 0.02em; }"
}
```

## Development

Built with Svelte 5, SvelteKit and Tauri 2, using KaTeX for math and pnpm for packages.

```sh
pnpm install
pnpm dev           # browser version at http://localhost:1420
pnpm tauri dev     # desktop app
pnpm check         # type-check
pnpm test          # unit tests
pnpm test:e2e      # browser tests (set CHROME=<path> to use your own Chrome)
pnpm test:e2e:quiet   # the same, slower but lighter on the machine
pnpm tauri build   # desktop installer
```

`AGENTS.md` explains how the code is organised and how to work on it.

**Performance tools.** `node tools/perf/perf.mjs` measures editing speed on large notes, and
`node tools/label-lab/lab.mjs` checks how notes on drawings are laid out. Run them against a
production build (`pnpm build && pnpm preview`, then `URL=http://127.0.0.1:4173/?lab`) for
realistic numbers.

**Branches and releases.** Work happens on `dev`, where every push runs the tests. `main` is
what the website is built from: every push to it updates the browser version and builds the
desktop installers (kept with the run, not released). For a desktop release, `pnpm release 0.2.0` sets that version everywhere it's written, commits it and tags it
`v0.2.0`; pushing the tag (`git push origin HEAD v0.2.0`) runs the tests and builds the
installers for Windows, macOS and Linux into a draft release, to look over and publish.

## License

MIT
