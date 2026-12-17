# notex

A note-taking app for math. Write text and formulas together at lecture speed, then draw
arrows, boxes and annotations directly on the parts of an equation you want to point at.

![notex](docs/screenshot.png)

**[Try it in your browser](https://cat-ione.github.io/notex/)**. No account or install needed.

## Features

- **Fast math input.** Type `$` to start a formula. Fractions, powers and subscripts work the
  way you'd write them (`a/b`, `x^2`, `a_n`), every LaTeX command is available, and formulas
  render as you type.
- **Annotations that stay attached.** Draw arrows between symbols, or circle, box, underline
  and label any part of a formula or sentence, or write a note on it with no shape at all.
  Annotations follow the text as you edit it.
- **Markdown built in.** Headings, lists, checklists, tables (merged cells, lines and shading,
  as in a word processor), links, footnotes and code blocks
  with syntax highlighting. Formatting is read from what you type, so there's no separate
  editing mode. The format menu adds underline, superscript, subscript, and any colour for text
  and highlights, and aligns, indents and spaces paragraphs, images and tables. A paragraph in
  Hebrew or Arabic runs right to left. Images come from a file, a link or
  `![caption](address)`, on their own line, in a line of text, or with the text wrapping round.
- **Spell check.** Words spelled wrong are underlined, with suggestions on right-click (F7 goes
  to the next one). Formulas, code and the words of mathematics are left alone.
- **Structured lecture notes.** Theorem, definition and proof boxes, numbered equations (or
  tagged ones), captions on figures and tables, and references to any of them that stay up to
  date. Problems with hints and solutions that stay hidden until you want them, and a problem
  pinned to the top of the screen while you write its solution. Cite sources from a BibTeX file.
- **Diagrams and graphs.** Sketch flowcharts and figures whose lines snap together, and plot
  functions, equations, inequalities, and parametric or polar curves in 2D and 3D.
- **Pen and touch support.** Write and draw with a stylus, open tools from a menu that appears
  where your pen is, and annotate PDFs such as lecture slides.
- **Organized notes.** Folders, links between notes, full-text search, version history, and
  panes for viewing notes and PDFs side by side.
- **Notes of every kind.** A new note starts from a preset (lecture notes, a problem set, an
  MLA essay, an APA paper, an IEEE paper, a report, a cheat sheet, index cards, a
  whiteboard) or your own, and any part can be changed. A note can be pageless, laid out on
  pages (A4, Letter and more, with margins, a header and footer, page numbers and columns),
  or an infinite canvas. Typing, drawing, annotations, note links, checklists and PDF slides
  can each be turned off, and essays, papers and reports start with the notebook tools
  turned off, so only what writing needs is offered.
- **Import and export.** Export to PDF, LaTeX (drawings included) or Markdown. Open Markdown
  and LaTeX files as notes, or import a whole Obsidian vault in the desktop app.
- **Customizable.** Themes, fonts, text size, snippets, custom CSS, your own keys for any
  action, and settings for almost every behavior.
- **Accessible.** Screen reader support reads formulas aloud in words.

## Getting started

### Browser

Open **[cat-ione.github.io/notex](https://cat-ione.github.io/notex/)** to try notex. The web
version is a preview: it holds one note at a time, saved in your browser and there again on your
next visit. To keep many notes, in folders, as files on disk, you need the desktop app. After the
first visit notex works offline, and you can install it as an app from your browser's menu.

### Desktop

Download the installer for your system from the
[latest release build](https://github.com/cat-ione/notex/releases/tag/release). It's rebuilt
whenever the main branch changes, and the app offers each new build as an update (turn that off
with **check for updates** in the settings; `\checkupdates` looks when you ask).

The [nightly build](https://github.com/cat-ione/notex/releases/tag/nightly) has the newest
changes from the dev branch, rebuilt whenever its tests pass. It installs as its own app,
**notex nightly**, beside notex, with notes and settings of its own, and updates to each new
nightly. Its browser version is at
**[cat-ione.github.io/notex/nightly](https://cat-ione.github.io/notex/nightly/)**.

The builds aren't code-signed yet. On Windows, choose **More info** and then **Run anyway** the
first time. On macOS, try to open the app once (macOS blocks it), then open **System Settings**,
go to **Privacy & Security**, and click **Open Anyway** next to notex. You only need to do this once.

You can also [build it from source](#development).

### First steps

The first time the desktop app opens, it asks where to keep your notes (a folder on your
computer, so saving never has to ask later) and lets you pick a theme. Then a few short slides,
each with a small animation, show the basics: the command palette, drawing on your notes, the
pen, and the hints at the bottom of the screen. The first visit to the web version does the
same, without the folder. The one thing worth remembering: when you don't know how to do
something, press **`\`** or **Ctrl+K** (or **`\` commands** in the toolbar) and type what you
want. `\tour` shows the slides again any time.

After the slides comes a welcome note that walks through every feature. You can edit it freely and
bring it back at any time with `\welcome`.

1. Press **Ctrl+N** to start a new note and type as you normally would.
2. Type **`$`** to write a formula, and **Esc** to go back to text.
3. Hold **Alt** and drag from one word or symbol to another to draw an arrow.
4. Press **`\`** or **Ctrl+K** to search every command.
5. Press **F1** to see all keyboard shortcuts.

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `$` / `$$` | Inline / display formula |
| Esc | Leave a formula |
| `\` or Ctrl+K | Command palette |
| Alt+drag | Draw an arrow |
| Alt+Shift+drag | Draw a shape |
| Ctrl+Shift+D | Draw freely on the note |
| Ctrl+B / Ctrl+I | Bold / italic |
| Ctrl+F / Ctrl+H | Find / find and replace |
| Ctrl+N | New note (Alt+N in a browser tab) |
| Ctrl+O | Open a note (in the browser, a file in place of the note) |
| Ctrl+Shift+E | Show the notes explorer (desktop) |
| Alt+S | The scratchpad, a note on the side kept till you clear it |
| Ctrl+S | Save to a folder on disk (in the browser, download the note) |
| Ctrl+P | Export as PDF |
| Ctrl+, | Settings |
| F1 | Help and every shortcut |

Any of these can be changed in **settings › keys**: choose an action, press Enter, then the key to
use. On Linux desktops that move the window on Alt+drag (Cinnamon, XFCE, MATE), set the drag
there to Ctrl+Alt.

## Saving your notes

Notes are saved automatically as you type. `\history` shows past versions of the current note
and lets you restore one.

**Desktop app.** The explorer (**Ctrl+Shift+E**) shows your notes in folders, and deleted notes
stay in **Recently deleted** in the file menu for 30 days. Press **Ctrl+S** on your first note to
choose a notes folder; every note is saved there from then on as a `.ntx` file, in the same
folders as in the explorer, so you can back them up or sync them with any tool you like, and
changes made to the folder by other programs show up in notex. If a sync tool changes a note
while you're editing it here, notex keeps both versions: the other one becomes a note of its own,
named "(changed elsewhere)". A note you open from a file is saved back to that file. Until you
choose a folder, a new note isn't saved to disk: closing its pane asks first, and closing notex
keeps it for the next time you open the app.

**Browser.** The web version holds one note, kept in the browser's storage and there again on
your next visit. **Ctrl+S** downloads it as a `.ntx` file, and **Ctrl+O** opens a file in its
place. Starting or opening another note replaces it, so download it first; notex asks while it
has changes you haven't downloaded. The note it replaces waits under **Recently deleted** in the
file menu for 30 days. Clearing the site's data, or browsing in a private window, loses the notes
kept there.

`.ntx` files are compact JSON. Markdown (`.md`) and LaTeX (`.tex`) files open as notes too. In
the desktop app, `\importnotes` imports a batch of notes from files or a zip, such as one
`\exportnotes` made, and `\importobsidian` imports an Obsidian vault: every note in it, in a
folder named after the vault, with its folders, links and pictures.

## Configuration

Press **Ctrl+,** to open the settings. They're sorted into categories (appearance, typing,
math, numbering, drawing and pen, interface, keys, notes and files) in a sidebar, and typing
finds one by name. Everything there is also stored in a config file (`config.json` in the
app's config folder on desktop), which you can edit directly:

```jsonc
{
  "theme": "midnight",                  // midnight, phosphor, paper, or your own
  "fontSize": 16,
  "lineHeight": 2.1,
  "fonts": { "prose": "Georgia, serif", "mono": "" },   // any installed font
  "snippets": {
    "math": { "norm": "\\left\\| # \\right\\|" },   // # marks where the cursor goes
    "text": { "->": "→" }
  },
  "themes": {
    "ember": { "base": "midnight", "colors": { "accent": "#ff9e64" } }
  },
  "css": ".block.h1 { letter-spacing: 0.02em; }",
  "keys": { "bound": { "bold": ["C-S-b"] }, "drag": "ctrl+alt" }   // your own keys
}
```

Settings for how a note looks and reads (theme, text size, line spacing, fonts, numbering,
display formulas, substitutions…) can also be set for a single note,
in the "this note" tab. They're saved with the note.

**Reset notex** (in the settings' advanced category, or `\resetnotex`) returns the app to how it
was newly installed: settings, the notes notex keeps and their history, and open PDFs are
cleared. Note files on disk stay.

## Development

notex is built with [Svelte 5](https://svelte.dev), [SvelteKit](https://kit.svelte.dev) and
[Tauri 2](https://tauri.app), with [KaTeX](https://katex.org) for rendering math. It uses
[pnpm](https://pnpm.io).

```sh
pnpm install
pnpm dev              # browser version at http://localhost:1420
pnpm tauri dev        # desktop app
pnpm check            # type-check
pnpm test             # unit tests
pnpm test:e2e         # browser tests (set CHROME=<path> to use your own Chrome)
pnpm test:e2e:quiet   # browser tests using fewer cores
pnpm tauri build      # desktop installer
pnpm local --install  # Windows: install "notex local", built from this folder
```

**notex local** is a separate app with its own notes and settings. Each time you open it from the
Start menu, it rebuilds first if the source has changed, including uncommitted changes.

See [`AGENTS.md`](AGENTS.md) for how the code is organized and the conventions it follows.

### Branches

Development happens on `dev`, where every push runs the tests and type-check. `main` is what the
website is built from: every push to it deploys the browser version and builds the desktop
installers.

### Releasing

`pnpm release 0.2.0` sets the version everywhere it appears, commits the change and tags it
`v0.2.0`. Pushing the tag (`git push origin HEAD v0.2.0`) runs the tests and builds installers
for Windows, macOS and Linux into a draft GitHub release, ready to review and publish.

### Performance tools

`node tools/perf/perf.mjs` measures editing speed on large notes,
`node tools/perf/memory.mjs` the memory a long note takes per character, and
`node tools/label-lab/lab.mjs` checks how annotation labels are laid out. For realistic numbers,
run them against a production build (`pnpm build && pnpm preview`, then
`URL=http://127.0.0.1:4173/?lab`; the memory tool uses that address unless told otherwise).

## License

[MIT](LICENSE)
