<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { mouseMoved } from '$lib/geom';
  import { keyName, type Editor } from '$lib/editor.svelte';
  import { bindKey, cannotBind, DRAG_KEYS, KEY_ACTIONS, KEY_GROUPS, keyAction, keyLabel, keysOf, resetKey } from '$lib/keymap';
  import { allThemes, configToText, DEFAULT_CONFIG, FONTS, getPath, LATEX_CLASSES, MATH_FONTS, SPACING_STEPS, NOTE_LABEL, noteSubs, openConfigExternally, PAPER_NAMES, showSetting, type NoteKey, type NoteSubs, type SnippetKind } from '$lib/config';
  import { describeSetup } from '$lib/presets';
  import { SUB_GROUPS } from '$lib/math/defs';
  import { SPELL_SETTINGS } from '$lib/spell';
  import { DIRECTIONS } from '$lib/bidi';
  import { isDesktop } from '$lib/files';
  import { canUpdate } from '$lib/updates';
  import { askReset } from '$lib/reset';
  import { CHANNEL } from '$lib/channel';
  import { ringOf, ringOptions, DEFAULT_RINGS, RING_CONTEXTS, RING_ITEMS, type RingContext, type RingId } from '$lib/sketch/ring';
  import Icon from './Icon.svelte';

  let { ed }: { ed: Editor } = $props();

  /**
   * A row: a setting to change (←→), or something to open (⏎); `own`: the note sets it itself
   * (`reset`: then follows all notes; `resetTip` says so otherwise). `sub`: a heading within
   * its category (the keys: where they work).
   */
  type Row = { label: string; tip: string; cat: Cat; sub?: string; value?: () => string; change?: (dir: 1 | -1) => void; act?: () => void; hint?: string | (() => string); own?: () => boolean; reset?: () => void; resetTip?: string; noteOnly?: boolean };

  /** The categories in the sidebar, in order. */
  const CATS = [
    { id: 'look', name: 'appearance' },
    { id: 'page', name: 'page & layout' },
    { id: 'typing', name: 'typing' },
    { id: 'math', name: 'math' },
    { id: 'numbers', name: 'numbering' },
    { id: 'drawing', name: 'drawing & pen' },
    { id: 'ui', name: 'interface' },
    { id: 'keys', name: 'keys' },
    { id: 'files', name: 'notes & files' },
    { id: 'advanced', name: 'advanced' },
  ] as const;
  type Cat = (typeof CATS)[number]['id'];

  const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
  const cycle = <T,>(all: readonly T[], v: T, d: number) => all[(all.indexOf(v) + d + all.length) % all.length];
  /** A step of `by` from `v`, kept between lo and hi (to a tenth: 2.1 + 0.1 is 2.2). */
  const stepBy = (v: number, d: number, by: number, lo: number, hi: number) => clamp(Math.round((v + d * by) * 10) / 10, lo, hi);
  /** The fonts to choose from, with one set in the config file among them. */
  const fontsWith = (list: string[], v: string) => (list.includes(v) ? list : [...list, v]);

  /** The substitutions row, for all notes or this note: how many groups are on and how many custom ones there are. */
  const subsRow = (note: boolean): Row => {
    const c = () => (note ? ed.config : ed.globalConfig);
    return {
      label: 'substitutions…',
      cat: 'typing',
      tip: note
        ? 'Text replaced as you type in this note, like -> with →. Switch groups of built-in substitutions on or off just for this note, or add ones of its own; the rest are the same as all notes.'
        : 'Text replaced as you type, like -> with →. Turn groups of built-in substitutions on or off, and add your own. A note can change these for itself (the "this note" tab).',
      act: () => openSubs(),
      hint: () => {
        const n = `${SUB_GROUPS.filter((g) => c().typing.substitutions[g.id]).length} on, ${Object.keys(c().snippets.math).length + Object.keys(c().snippets.text).length} custom`;
        const changed = note && Object.keys(ns.groups).length + Object.keys(ns.snippets.math).length + Object.keys(ns.snippets.text).length > 0;
        return changed ? `${n}, changed here` : n;
      },
    };
  };

  /** A setting a note can set for itself too: its next value either way (its name and how it shows: config.ts). */
  type Setting = { key: NoteKey; cat: Cat; tip: string; step: (v: any, d: 1 | -1) => unknown };
  const toggle = (key: NoteKey, cat: Cat, tip: string): Setting => ({ key, cat, tip, step: (v) => !v });

  /** A setting only for the app (no note sets it): on or off, at a dotted path into the config. */
  const flag = (label: string, cat: Cat, tip: string, path: string, words: [string, string] = ['on', 'off']): Row => ({
    label,
    cat,
    tip,
    value: () => (getPath(ed.globalConfig, path) ? words[0] : words[1]),
    change: () => ed.setConfig(path, !getPath(ed.globalConfig, path)),
  });
  /** A number only for the app, one of `steps` (shown with its unit). */
  const count = (label: string, cat: Cat, tip: string, path: string, steps: number[], unit: (n: number) => string): Row => ({
    label,
    cat,
    tip,
    value: () => unit(getPath(ed.globalConfig, path) as number),
    change: (d) => {
      const v = getPath(ed.globalConfig, path) as number;
      // (one set in the config file between the steps: to the next one either way)
      const next = d > 0 ? (steps.find((s) => s > v) ?? steps.at(-1)!) : (steps.findLast((s) => s < v) ?? steps[0]);
      ed.setConfig(path, next);
    },
  });
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

  /** Every setting, by category: a note's (`note`), the substitutions (`subs`), or the app's own (a row). */
  type Entry = { note: Setting } | { subs: true } | Row;
  const ENTRIES: Entry[] = [
    // appearance
    { note: { key: 'theme', cat: 'look', tip: 'Colour scheme: midnight, phosphor or paper. Define your own under "themes" in the config file.', step: (v, d) => cycle(allThemes(ed.globalConfig), v, d) } },
    { note: { key: 'fontSize', cat: 'look', tip: 'Font size of the note, in pixels.', step: (v, d) => clamp(v + d, 11, 28) } },
    { note: { key: 'lineHeight', cat: 'look', tip: 'The space each line of text takes, as a multiple of the text size. Smaller fits more on the screen; larger leaves room to write between the lines.', step: (v, d) => stepBy(v, d, 0.1, 1.4, 3) } },
    { note: { key: 'pageWidth', cat: 'look', tip: 'Maximum width of the page, in pixels. Wider pages fit more on a line.', step: (v, d) => clamp(v + d * 40, 480, 1600) } },
    { note: { key: 'spacing.h1', cat: 'look', tip: 'The room above and below # headings, in lines of text (as the page has it, or more, less, none). LaTeX files get it too.', step: (v, d) => cycle(SPACING_STEPS.heading, v, d) } },
    { note: { key: 'spacing.h2', cat: 'look', tip: 'The room above and below ## headings, in lines of text.', step: (v, d) => cycle(SPACING_STEPS.heading, v, d) } },
    { note: { key: 'spacing.h3', cat: 'look', tip: 'The room above and below ### headings, in lines of text.', step: (v, d) => cycle(SPACING_STEPS.heading, v, d) } },
    { note: { key: 'spacing.p', cat: 'look', tip: 'The room between paragraphs of text, in lines (\\spacebefore and \\spaceafter give one paragraph room of its own).', step: (v, d) => cycle(SPACING_STEPS.p, v, d) } },
    { note: { key: 'fonts.prose', cat: 'look', tip: 'The font for text: the theme’s own, a serif, a sans-serif or a monospace one. Any font installed can be set under "fonts" in the config file.', step: (v, d) => cycle(fontsWith(FONTS.prose, v), v, d) } },
    { note: { key: 'fonts.mono', cat: 'look', tip: 'The font for code and the interface’s monospace parts. Any font installed can be set under "fonts" in the config file.', step: (v, d) => cycle(fontsWith(FONTS.mono, v), v, d) } },
    { note: { key: 'fonts.heading', cat: 'look', tip: 'The font for headings: the code font, the same font as the text, or another one. Papers and reports set headings in the text font.', step: (v, d) => cycle(fontsWith(FONTS.heading, v), v, d) } },
    { note: toggle('highlightCode', 'look', 'Colour code blocks by their language: ```py, ```js, ```cpp, ```julia, ```r, ```matlab and more. A theme sets the colours (--code-kw, --code-str, …).') },
    flag('caret blinks', 'look', 'On: the caret blinks while it rests. Off: it stays solid.', 'ui.caretBlink'),
    flag('table bar', 'look', 'On: selecting cells of a table shows the table bar over it, for lines, shading, rows and columns. Off: only its handle at the table’s corner, or \celllines, shows it.', 'ui.tableBar'),
    flag('animations', 'look', 'On: menus, panels and drawings slide and fade in. Off: everything appears at once (the system’s "reduce motion" does this too).', 'ui.motion'),
    // page & layout
    {
      label: 'page setup…',
      cat: 'page',
      tip: 'Layout, page size, margins, header and footer, columns, the title, and which tools this note uses (typing, drawing, annotations, note links, checklists, PDF slides), all in one place, with a preview. Also \\pagesetup.',
      act: () => ((ed.showSettings = false), (ed.setup = { mode: 'edit' })),
      hint: () => describeSetup(ed.config),
      noteOnly: true,
    },
    { note: { key: 'page.size', cat: 'page', tip: 'Fits the screen: as wide as set, scrolling down (a PDF shrinks it to fit). Paper: laid out on that paper as it will print. Endless canvas: draw anywhere round the text.', step: (v, d) => cycle(['screen', 'canvas', ...PAPER_NAMES], v, d) } },
    { note: { key: 'page.landscape', cat: 'page', tip: 'On paper: the sheet upright, or on its side.', step: (v) => !v } },
    { note: { key: 'page.view', cat: 'page', tip: 'With pages: each page shown separately with its header and footer, or one continuous page with a line at each page break.', step: (v) => (v === 'pages' ? 'continuous' : 'pages') } },
    { note: { key: 'page.columns', cat: 'page', tip: 'On paper: the text in up to four columns, filling each before the next (the title goes across them).', step: (v, d) => clamp(v + d, 1, 4) } },
    { note: { key: 'page.titleBlock', cat: 'page', tip: 'The first # heading as the title, with the details (author, course, instructor, date) at the top left as in an essay, centred under it, or on a page of its own. Set the details in page setup.', step: (v, d) => cycle(['none', 'left', 'center', 'page'], v, d) } },
    { note: toggle('page.indent', 'page', 'A paragraph after a paragraph starts indented, as in books and many papers.') },
    { note: toggle('page.breakHeadings', 'page', 'On paper: each # heading starts a new page, for chapters (and index cards).') },
    { note: toggle('page.figureNumbers', 'page', 'Pictures with a caption are numbered: Figure 1, Figure 2.') },
    { note: toggle('allow.typing', 'page', 'Off: keys that would change the text do nothing, for a note just to draw on.') },
    { note: toggle('allow.drawing', 'page', 'Off: the pen and fingers don’t draw on this note, and the pen button and ctrl+shift+d are gone. Diagrams and graphs can still be drawn in.') },
    { note: toggle('allow.annotations', 'page', 'Off: no arrows, circles, boxes or other shapes on the text, and the draw button and menu are gone.') },
    { note: toggle('allow.links', 'page', 'Off: typing [[ doesn’t list your notes, \\link and \\backlinks are gone, and a link to another note doesn’t open. Links already in the text still show.') },
    { note: toggle('allow.checklists', 'page', 'Off: [ ] stays as typed, and \\todo and ctrl+enter are gone. Boxes already in the text still show.') },
    { note: toggle('allow.pdfpages', 'page', 'Off: \\loadpdf, which puts PDF pages in the note to write on, is gone.') },
    { note: { key: 'theorems.prefix', cat: 'page', tip: 'What goes before a theorem’s, lemma’s or definition’s number, as Theorem A.2 in an appendix (any text: \\theoremprefix). LaTeX files number them the same.', step: (v, d) => cycle(fontsWith(['', 'A.', 'B.', 'S'], v), v, d) } },
    { note: { key: 'theorems.suffix', cat: 'page', tip: 'What goes after a theorem’s number, as Lemma 3′ or Theorem 2* (any text: \\theoremsuffix).', step: (v, d) => cycle(fontsWith(['', '′', '*', 'a'], v), v, d) } },
    { note: { key: 'cites', cat: 'page', tip: 'Citations shown as numbers, [1], or by author and year, (Rudin 1976).', step: (v) => (v === 'numbers' ? 'author-year' : 'numbers') } },
    { note: { key: 'sourceStyle', cat: 'page', tip: 'How a source from your sources is written out when you cite it: short (W. Rudin. *Principles…*. McGraw-Hill, 1976.), APA or Chicago (author and date). \\rewritesources writes those already in the note the new way.', step: (v, d) => cycle(['plain', 'apa', 'chicago'], v, d) } },
    { note: { key: 'cdPackage', cat: 'page', tip: 'How commutative diagrams (\\cd) are written in a LaTeX file: with tikz-cd, or with xymatrix (the xy package) for a journal or a template that uses it.', step: (v) => (v === 'xymatrix' ? 'tikz-cd' : 'xymatrix') } },
    { note: { key: 'latexClass', cat: 'page', tip: 'The LaTeX document class the note is exported with: article, report (chapters), amsart, IEEEtran (two columns) or acmart.', step: (v, d) => cycle(LATEX_CLASSES, v, d) } },
    // typing
    { note: toggle('typing.autoMath', 'typing', 'Typing ^ or _ right after a word in text, like x^2 or a_n, turns it into math without typing $ first, along with the math around it, as in f(x) = x^2 + 1.') },
    { note: toggle('typing.pairBrackets', 'typing', 'Typing ( [ { or " adds the closing one after the caret. Typing the closing one steps over it, and Backspace between an empty pair removes both. With text selected, the brackets go around it.') },
    { note: toggle('typing.pairMarkdown', 'typing', 'Typing ` adds the closing backtick, and enter after ```py adds the closing ``` of the code block. Typing *, _, ` or ~ with text selected puts the marker on both sides of it, so selecting a word and typing ** makes it bold.') },
    { note: toggle('typing.listShortcuts', 'typing', 'On: typing - , 1. , a) , [ ]  or >  and a space at the start of a line makes a bullet, a numbered item, a box to tick or a quote. Off: they stay as typed (\\theorem and the other commands still work).') },
    { note: toggle('typing.boxShortcuts', 'typing', 'On: a line that starts with Theorem. , Lemma. , Definition. , Proof. , Example. , Remark. or Problem.  (or Thm. , Def. , Pf. , or a colon instead of the full stop) and a space goes in that box. Backspace right after puts back what you typed. Off: they stay as typed.') },
    flag('backspace takes back', 'typing', 'On: Backspace right after a substitution (-> made →, x^2 made math) puts back what you typed. Off: Backspace deletes as usual (ctrl+z still takes it back).', 'typing.takeBack'),
    { subs: true },
    { note: { key: 'direction', cat: 'typing', tip: 'Which way paragraphs run. By first letter, a paragraph that starts in Hebrew, Arabic or another script written right to left runs right to left, and one with no letters yet runs the way of the one above. Set right to left for a note in one of those languages whose lines often start with a formula or a word in English.', step: (v, d) => cycle(DIRECTIONS, v, d) } },
    { note: { key: 'spell.lang', cat: 'typing', tip: 'Words spelled wrong are underlined. Right-click one for suggestions or to add it to the dictionary, and F7 goes to the next one. System language checks in English as written where your computer is set (US or UK) and is off for other languages. Words of mathematics, formulas, code and links aren’t checked. Words you add are kept under "spell" in the config file.', step: (v, d) => cycle(SPELL_SETTINGS, v, d) } },
    flag('suggest notes', 'typing', 'Typing [[ in text lists your notes so you can link to one: keep typing to filter, and press enter to pick. A name with no note yet links to a new note.', 'suggestNotes'),
    flag('suggest sources', 'typing', 'Typing [@ in text lists the sources you can cite: the note’s own and those read from .bib files (\\importbib). Pick one and it’s written out under the note’s References.', 'suggestSources'),
    // math
    { note: toggle('typing.latexScripts', 'math', 'LaTeX-style: ^ and _ take the next character or (…) group, so x^2+1 keeps +1 on the line. End with space: everything typed stays in the script until you press space.') },
    { note: { key: 'formulas.align', cat: 'math', tip: 'Display formulas ($$) centred on the page, or at the left with a small indent, as some books and papers set them.', step: (v) => (v === 'left' ? 'center' : 'left') } },
    { note: { key: 'formulas.font', cat: 'math', tip: 'The typeface of letters and digits in formulas: KaTeX’s own (Computer Modern), Latin Modern, STIX Two, Fira or Libertinus (these come with notex), or Cambria Math where it’s installed. KaTeX still draws the symbols, big operators and brackets. LaTeX files get the package for it.', step: (v, d) => cycle(MATH_FONTS, v, d) } },
    { note: { key: 'formulas.numbers', cat: 'math', tip: 'Where a numbered formula’s number goes: at the right, as in most books, or at the left.', step: (v) => (v === 'left' ? 'right' : 'left') } },
    flag('copy as equations', 'math', 'On: text you copy pastes into Word and OneNote with its formulas as real equations, and with bold, headings and lists kept. Apps that take plain text, like Discord or Overleaf, still get the LaTeX. Turn it off if formulas paste badly somewhere.', 'copyEquations'),
    // numbering
    {
      note: {
        key: 'numbering',
        cat: 'numbers',
        tip: 'Through the note: one sequence for the whole note, like (12) and Theorem 7. Within headings: numbering restarts at each # heading, like (2.5) and Theorem 2.3 (\\numberwithin changes it for one note).',
        step: (v) => (v === 'heading' ? 'through' : 'heading'),
      },
    },
    { note: toggle('study', 'look', 'On: hints and solutions are hidden, each behind a button that shows it, so you can try a problem first. Saving a PDF leaves the hidden ones out (\\study changes it for one note).') },
    { note: toggle('headings', 'numbers', 'On: headings are numbered 1, 1.1, 1.1.1, kept up to date as you add or remove sections. {-} at the end of a heading leaves that one out (\\numberheadings changes it for one note).') },
    // drawing & pen
    { note: toggle('sketch.snap', 'drawing', 'On: shapes in a diagram go to a grid, and a line ending on a box meets its edge. Off: they go where you put them (a line ending on a box still moves with it). Hold Alt while drawing to do the opposite.') },
    { note: toggle('sketch.join', 'drawing', 'On: a line\'s end snaps to another line\'s end, onto a line or onto a box, and a shape you move snaps to the corners and ends of others. Lines that meet at a point stay joined: drag the point and they all follow. Off, or with ctrl held while dragging, everything goes exactly where you put it. Press s while drawing, or use the ring menu, to switch it.') },
    flag('pen on the note', 'drawing', 'Draws: putting a pen on the note starts drawing right away, and typing goes back to the text. Off: the pen only draws in drawing mode (ctrl+shift+d or the toolbar pen) and otherwise works like a mouse.', 'sketch.penDraws', ['draws', 'off']),
    {
      label: 'fingers while drawing',
      cat: 'drawing',
      tip: 'Auto: a finger draws until you use a pen, then it scrolls (and a resting palm is ignored). Draw and scroll always do that.',
      value: () => ed.globalConfig.sketch.touch,
      change: (d) => ed.setConfig('sketch.touch', cycle(['auto', 'draw', 'scroll'] as const, ed.globalConfig.sketch.touch, d)),
    },
    flag('page edge guides', 'drawing', 'On: while you draw on the note, dashed lines show the left and right edges of the text, and ink past them is faded, since a PDF cuts it off there. Off: no lines and no fading.', 'sketch.guides'),
    flag('pen pressure', 'drawing', 'On: pressing harder with the pen draws a thicker line. Off: the pen draws an even line, as a mouse does.', 'sketch.pressure'),
    flag('keep the tool', 'drawing', 'On: after you draw a shape, its tool stays, so you can draw the next one at once (the new shape stays selected, its handles to resize it). Off: you go back to select, the shape selected.', 'sketch.keepTool'),
    flag('hold to straighten', 'drawing', 'On: holding the pen still at the end of a rough line, box, circle or diamond straightens it. With the highlighter, the stroke straightens and stays a highlight. Off: what you draw stays as drawn.', 'sketch.straighten'),
    flag('scratch out to erase', 'drawing', 'On: scribbling quickly back and forth over a drawing with the pen erases the strokes it covers. A long stroke it only crosses stays, and so does a slow scribble or one over nothing. Off: a scribble is drawn like any other stroke.', 'sketch.scratch'),
    flag('finger taps undo', 'drawing', 'On: tapping two fingers undoes, and three fingers redoes, as in drawing apps. Off: taps do nothing.', 'sketch.fingerTaps'),
    flag('eraser taps undo', 'drawing', 'On: tapping the pen’s eraser button twice undoes, and each tap after that undoes once more. Off: a tap only goes back to the pen.', 'sketch.eraserTaps'),
    {
      label: 'ring menu…',
      cat: 'drawing',
      tip: 'Items in the ring menu (a tap of the pen’s side button, or a finger held still), in the order you choose: one ring with nothing selected, one on a graph and one on a selection. Any of the tools, colours, line widths, dashes, fill, snapping, undo and redo, and what can be done to a selection or a graph.',
      act: () => openRing(),
      hint: () => RING_CONTEXTS.map((c) => ringOf(ed.globalConfig.sketch.ring, c.id).length).join(', ') + ' items',
    },
    // interface
    { label: 'toolbar', cat: 'ui', tip: 'The bar along the top with notes, saving, math, drawing, find and PDF. When it’s hidden, everything is still available from the keyboard (F1) and the \\ commands.', value: () => (ed.globalConfig.ui.toolbar ? 'shown' : 'hidden'), change: () => ed.toggleBar('toolbar') },
    flag('toolbar while typing', 'ui', 'Fades: the toolbar (and the panes’ names) disappear while you type, the note showing where they were, and come back when the mouse moves. Stays: always there.', 'ui.fadeToolbar', ['fades', 'stays']),
    { label: 'status bar', cat: 'ui', tip: 'The bar along the bottom, showing the mode, its shortcuts and the word count. When it’s hidden, messages show briefly in the corner.', value: () => (ed.globalConfig.ui.statusBar ? 'shown' : 'hidden'), change: () => ed.toggleBar('statusBar') },
    flag('focus mode', 'ui', 'Focus mode (ctrl+shift+f or \\focus) hides both bars. Fades: the paragraphs you aren’t typing in are faded too. Bars only: just the bars.', 'ui.focusFade', ['fades', 'bars only']),
    flag('show tips', 'ui', 'Now and then, a short tip in the status bar about a faster way to do what you just did. Each tip shows at most twice.', 'tips'),
    flag('remember commands', 'ui', 'The \\ palette lists your most-used and recent commands first. \\forget clears this history.', 'rememberCommands'),
    {
      label: 'screen reader',
      cat: 'ui',
      tip: 'On: a screen reader is told what the caret moves over or lands on as you type (the letter, the word, the whole line, a formula in words) and which command is picked in the palette. Alt+shift+z or \\screenreader turns it on or off.',
      value: () => (ed.globalConfig.ui.screenReader ? 'on' : 'off'),
      change: () => ed.toggleScreenReader(),
    },
    // keys
    {
      label: 'draw by dragging with',
      cat: 'keys',
      tip: 'Hold this and drag from one word or symbol to another to draw an arrow, with shift too for the shape you drew last. Many Linux desktops (Cinnamon, XFCE, MATE) move the window on alt+drag: choose ctrl+alt there.',
      value: () => `${ed.globalConfig.keys.drag}+drag`,
      change: (d) => ed.setConfig('keys.drag', cycle(DRAG_KEYS, ed.globalConfig.keys.drag, d)),
    },
    {
      label: 'put back every key',
      cat: 'keys',
      tip: 'Every action back to its own keys, as notex came with them.',
      act: () => {
        if (!Object.keys(ed.globalConfig.keys.bound).length) return ed.flash('every key is already its own');
        ed.setConfig('keys.bound', {});
        ed.flash('every key is back to its own');
      },
      hint: () => (Object.keys(ed.globalConfig.keys.bound).length ? `${Object.keys(ed.globalConfig.keys.bound).length} changed` : 'none changed'),
    },
    ...KEY_ACTIONS.map((x): Row => {
      const where = KEY_GROUPS.find((g) => g.id === x.group)!.where;
      const own = x.keys.map(keyLabel).join(' or ');
      return {
        label: x.label,
        cat: 'keys',
        sub: where,
        tip: `${where[0].toUpperCase()}${where.slice(1)}: ${x.label}. Press enter, then the key to use instead (esc to keep it as it is). Delete puts back its own key, ${own}.`,
        act: () => startCapture(x.id),
        hint: () => (ed.ws.capturingKey === x.id ? captureError || 'press a key…' : keysOf(x.id, ed.globalConfig.keys.bound).map(keyLabel).join(' / ') || 'none'),
        own: () => !!ed.globalConfig.keys.bound[x.id],
        reset: () => ed.globalConfig.keys.bound[x.id] && ed.setConfig('keys.bound', resetKey(ed.globalConfig.keys.bound, x.id)),
        resetTip: `back to ${own}`,
      };
    }),
    // notes & files
    count('save a version every', 'files', 'While you edit a note, a past version is kept this often, to look back at or restore in note history (\\history).', 'files.historyMinutes', [1, 2, 5, 10, 15, 30, 60], (n) => plural(n, 'minute')),
    count('keep deleted notes', 'files', 'How long a deleted note stays in "recently deleted" (in the file menu) before it’s gone for good.', 'files.keepDeletedDays', [1, 7, 14, 30, 60, 90, 180, 365], (n) => plural(n, 'day')),
    flag('images from links', 'files', 'On: an image from a web address in a note is loaded and shown. Off: it isn’t loaded, so whoever sent you the note can’t tell you opened it. Images kept in the note always show.', 'linkImages'),
    count('recent notes', 'files', 'How many notes the recent list (the file menu’s "recent") holds.', 'files.recent', [5, 10, 15, 20, 30], (n) => `${n}`),
    ...(canUpdate()
      ? [
          {
            label: 'check for updates',
            cat: 'files',
            tip: `On: notex looks for a newer ${CHANNEL} build now and then, and asks before installing it. Off: it never looks; \\checkupdates still looks when you ask.`,
            value: () => (ed.globalConfig.files.updates ? 'on' : 'off'),
            change: () => ed.setConfig('files.updates', !ed.globalConfig.files.updates),
          } as Row,
        ]
      : []),
    // advanced
    { label: 'reset notex…', cat: 'advanced', tip: 'Reset notex to a fresh install: the settings, the notes kept by notex and their history, and the PDFs open in panes are cleared, and notex starts again. Note files on disk stay. Asked first.', act: () => askReset(ed.ws), hint: '' },
    { label: 'edit config file…', cat: 'advanced', tip: 'All settings as JSON, including custom themes, fonts, presets and extra CSS.', act: () => openEditor(), hint: 'themes, css' },
    ...(isDesktop()
      ? [{ label: 'open config in external editor', cat: 'advanced', tip: 'Open the config file in your default editor. Changes apply when you come back to notex.', act: async () => { const p = await openConfigExternally(); if (p) ed.flash(`opened ${p}`); }, hint: '' } as Row]
      : []),
  ];

  // the app: every setting; a note's as set for all notes (a note may set its own)
  const appRows: Row[] = ENTRIES.filter((e) => !('noteOnly' in e && e.noteOnly)).map((e): Row =>
    'note' in e
      ? {
          label: NOTE_LABEL[e.note.key],
          cat: e.note.cat,
          tip: `${e.note.tip} A note can set its own (the "this note" tab).`,
          value: () => showSetting(e.note.key, getPath(ed.globalConfig, e.note.key)),
          change: (d) => ed.setConfig(e.note.key, e.note.step(getPath(ed.globalConfig, e.note.key), d)),
        }
      : 'subs' in e
        ? subsRow(false)
        : e,
  );

  // this note: each setting the note's own (kept in it, undone as an edit), or as for all notes
  const own = (s: Setting) => getPath(ed.doc.settings, s.key);
  const noteRows: Row[] = ENTRIES.flatMap((e): Row[] =>
    'note' in e
      ? [
          {
            label: NOTE_LABEL[e.note.key],
            cat: e.note.cat,
            tip: `${e.note.tip} Set here, it's this note's own; del resets it to the setting for all notes.`,
            value: () => showSetting(e.note.key, getPath(ed.config, e.note.key)),
            own: () => own(e.note) !== undefined,
            change: (d) => ed.setNoteSetting(e.note.key, e.note.step(getPath(ed.config, e.note.key), d)),
            reset: () => own(e.note) !== undefined && ed.setNoteSetting(e.note.key, undefined),
          },
        ]
      : 'subs' in e
        ? [subsRow(true)]
        : e.noteOnly
          ? [e]
          : [],
  );
  const TABS = [
    { id: 'app', name: 'app', rows: appRows },
    { id: 'note', name: 'this note', rows: noteRows },
  ] as const;

  // ── finding a setting: what's typed matches its name, its category or what it does ──
  let query = $state('');
  let searchEl: HTMLInputElement | undefined = $state();
  const words = $derived(query.toLowerCase().split(/\s+/).filter(Boolean));
  const matches = (r: Row) => {
    const hay = `${r.label} ${CATS.find((c) => c.id === r.cat)!.name} ${r.sub ?? ''} ${r.tip} ${typeof r.hint === 'function' ? r.hint() : (r.hint ?? '')}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  };
  const rows = $derived(TABS.find((t) => t.id === ed.settingsTab)!.rows.filter(matches));
  /** The categories with a row shown, each with where its first row is. */
  const cats = $derived(CATS.flatMap((c) => {
    const at = rows.findIndex((r) => r.cat === c.id);
    return at < 0 ? [] : [{ ...c, at }];
  }));

  let sel = $state(0);
  let text = $state('');
  let error = $state('');
  let area: HTMLTextAreaElement | undefined = $state();

  // ── substitutions: for all notes, or this note's own over them ──
  type Kind = SnippetKind;
  /** A custom one; in a note, `own` it's the note's, else one for all notes (`off`: switched off in it). */
  type Mine = { kind: Kind; trigger: string; to: string; own?: boolean; off?: boolean };
  const forNoteOnly = $derived(ed.settingsTab === 'note');
  const ns = $derived(noteSubs(ed.doc.settings));
  const mine = $derived<Mine[]>(
    (['math', 'text'] as const).flatMap((kind) => {
      const all = ed.globalConfig.snippets[kind];
      if (!forNoteOnly) return Object.entries(all).map(([trigger, to]) => ({ kind, trigger, to }));
      const own = ns.snippets[kind];
      return [...new Set([...Object.keys(all), ...Object.keys(own)])].flatMap((trigger): Mine[] => {
        const v = own[trigger];
        if (typeof v === 'string') return [{ kind, trigger, to: v, own: true }];
        return all[trigger] === undefined ? [] : [{ kind, trigger, to: all[trigger], off: v === false }];
      });
    }),
  );
  /** A copy of the note's own substitutions, to change and set. */
  const nsCopy = (): NoteSubs => ({ groups: { ...ns.groups }, snippets: { math: { ...ns.snippets.math }, text: { ...ns.snippets.text } } });
  /** Whether a group is on in the substitutions shown (this note's, or all notes'). */
  const groupOn = (id: string) => !!(forNoteOnly ? ed.config : ed.globalConfig).typing.substitutions[id];
  // the list: the groups, your own, then the "add" line
  const subCount = $derived(SUB_GROUPS.length + mine.length + 1);
  let subSel = $state(0);
  /** The one being edited (null: adding a new one). */
  let editing = $state<Mine | null>(null);
  let form = $state<Mine>({ kind: 'math', trigger: '', to: '' });
  let formError = $state('');
  let triggerEl: HTMLInputElement | undefined = $state();
  let toEl: HTMLInputElement | undefined = $state();

  const same = (a: Mine | null, b: Mine) => !!a && a.kind === b.kind && a.trigger === b.trigger;

  function openSubs() {
    ed.settingsView = 'subs';
    subSel = 0;
  }

  function toggleGroup(id: string) {
    const s = ed.globalConfig.typing.substitutions;
    if (!forNoteOnly) return ed.setConfig('typing.substitutions', { ...s, [id]: !s[id] });
    // (the note's own, unless it's what all notes have)
    const n = nsCopy(), on = !groupOn(id);
    if (on === !!s[id]) delete n.groups[id];
    else n.groups[id] = on;
    ed.setNoteSubs(n);
  }

  /** In a note: a custom one for all notes switched off in it, or on again. */
  function toggleMine(m: Mine) {
    if (!forNoteOnly || m.own) return;
    const n = nsCopy();
    if (m.off) delete n.snippets[m.kind][m.trigger];
    else n.snippets[m.kind][m.trigger] = false;
    ed.setNoteSubs(n);
  }

  /** In a note: a group back to what all notes have. */
  function resetGroup(id: string) {
    if (!forNoteOnly || ns.groups[id] === undefined) return;
    const n = nsCopy();
    delete n.groups[id];
    ed.setNoteSubs(n);
  }

  /** Substitutions for all notes, or this note's own. */
  function showSubsFor(note: boolean) {
    ed.settingsTab = note ? 'note' : 'app';
    editing = null;
    subSel = Math.min(subSel, subCount - 1);
  }

  async function startForm(m: Mine | null) {
    editing = m;
    form = m ? { ...m } : { kind: form.kind, trigger: '', to: '' };
    formError = '';
    subSel = m ? SUB_GROUPS.length + mine.indexOf(m) : subCount - 1;
    await tick();
    (m ? toEl : triggerEl)?.focus();
  }

  function withoutOld(sn: typeof ed.globalConfig.snippets, m: Mine | null) {
    const out = { math: { ...sn.math }, text: { ...sn.text } };
    if (m) delete out[m.kind][m.trigger];
    return out;
  }

  function saveForm() {
    const trigger = form.trigger.trim();
    if (!trigger) return void ((formError = 'enter a trigger'), triggerEl?.focus());
    if (/\s/.test(trigger)) return void ((formError = "triggers can't contain spaces"), triggerEl?.focus());
    if (!form.to) return void ((formError = 'enter a replacement'), toEl?.focus());
    if (forNoteOnly) {
      // the note's own (a changed one for all notes too); the one it replaces goes if it was the note's
      const n = nsCopy();
      if (editing?.own) delete n.snippets[editing.kind][editing.trigger];
      if (ed.globalConfig.snippets[form.kind][trigger] === form.to) delete n.snippets[form.kind][trigger];
      else n.snippets[form.kind][trigger] = form.to;
      ed.setNoteSubs(n);
    } else {
      const sn = withoutOld(ed.globalConfig.snippets, editing);
      sn[form.kind][trigger] = form.to;
      ed.updateConfig({ snippets: sn });
    }
    ed.flash(forNoteOnly ? 'substitution saved in this note' : 'substitution saved');
    editing = null;
    form = { kind: form.kind, trigger: '', to: '' };
    formError = '';
    triggerEl?.focus();
  }

  /** Take one away: for all notes, or the note's own (one for all notes is switched off in it instead). */
  function remove(m: Mine) {
    if (forNoteOnly) {
      if (!m.own) return toggleMine(m);
      const n = nsCopy();
      delete n.snippets[m.kind][m.trigger];
      ed.setNoteSubs(n);
    } else ed.updateConfig({ snippets: withoutOld(ed.globalConfig.snippets, m) });
    if (same(editing, m)) editing = null;
    subSel = Math.min(subSel, subCount - 2);
  }

  function endForm() {
    editing = null;
    form = { kind: form.kind, trigger: '', to: '' };
    formError = '';
    (document.activeElement as HTMLElement | null)?.blur();
  }

  // ── the ring menu ──
  /** The ring being set: with nothing selected, on a graph, or on a selection. */
  let ringCtx = $state<RingContext>('tools');
  const ringIds = $derived(ringOf(ed.globalConfig.sketch.ring, ringCtx));
  // the list: what's in the ring, in its order, then the rest that can go in it, then "reset"
  const ringRows = $derived([...ringIds, ...ringOptions(ringCtx).map((r) => r.id).filter((id) => !ringIds.includes(id))]);
  let ringSel = $state(0);
  const ringItem = (id: RingId) => RING_ITEMS.find((r) => r.id === id)!;

  function openRing() {
    ed.settingsView = 'ring';
    ringSel = 0;
  }

  function showRing(c: RingContext) {
    ringCtx = c;
    ringSel = 0;
  }

  function setRing(ids: RingId[]) {
    const all = Object.fromEntries(RING_CONTEXTS.map((c) => [c.id, ringOf(ed.globalConfig.sketch.ring, c.id)])) as Record<RingContext, string[]>;
    ed.setConfig('sketch.ring', { ...all, [ringCtx]: ids });
  }

  /** Into the ring (at its end) or out of it; the selection stays on it, wherever it goes in the list. */
  function toggleRing(id: RingId) {
    const on = ringIds.includes(id);
    if (on && ringIds.length === 1) return ed.flash('the ring menu needs at least one item');
    setRing(on ? ringIds.filter((x) => x !== id) : [...ringIds, id]);
    ringSel = ringRows.indexOf(id);
  }

  /** An item in the ring one place earlier or later (round the ring, clockwise from the top). */
  function moveRing(id: RingId, d: 1 | -1) {
    const i = ringIds.indexOf(id), j = i + d;
    if (i < 0 || j < 0 || j >= ringIds.length) return;
    const ids = [...ringIds];
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setRing(ids);
    ringSel = j;
  }

  function ringKey(e: KeyboardEvent) {
    const n = ringRows.length + 1, id = ringRows[ringSel];
    switch (e.key) {
      case 'Escape': ed.settingsView = 'main'; break;
      case 'ArrowDown': if (e.altKey && id) moveRing(id, 1); else ringSel = (ringSel + 1) % n; break;
      case 'ArrowUp': if (e.altKey && id) moveRing(id, -1); else ringSel = (ringSel - 1 + n) % n; break;
      case 'ArrowLeft': case 'ArrowRight': case ' ': case 'Enter': if (id) toggleRing(id); else setRing([...DEFAULT_RINGS[ringCtx]]); break;
      case 'Tab': showRing(cycle(RING_CONTEXTS.map((c) => c.id), ringCtx, e.shiftKey ? -1 : 1)); break;
      default: return;
    }
    e.preventDefault();
  }

  // ── keys: the next key pressed set for an action ──
  let captureError = $state('');

  function startCapture(id: string) {
    ed.ws.capturingKey = id;
    captureError = '';
  }

  /** The key pressed while waiting for one: set (taken from what had it), or why it can't be. */
  function captureKey(e: KeyboardEvent) {
    e.preventDefault();
    e.stopPropagation();
    const k = keyName(e), id = ed.ws.capturingKey!, x = keyAction(id)!;
    // (a modifier on its own: the key is still to come)
    if (!k) return;
    if (k === 'Escape') return void (ed.ws.capturingKey = null);
    const why = cannotBind(id, k);
    if (why) return void (captureError = why);
    const { bound, took } = bindKey(ed.globalConfig.keys.bound, id, k);
    ed.setConfig('keys.bound', bound);
    ed.ws.capturingKey = null;
    ed.flash(`${keyLabel(k)} is ${x.label} now${took.length ? ` (it was ${took.map((t) => t.label).join(', ')})` : ''}`);
  }

  // ── the config text ──
  async function openEditor() {
    text = configToText($state.snapshot(ed.globalConfig) as typeof ed.globalConfig);
    error = '';
    ed.settingsEditing = true;
    await tick();
    area?.focus();
  }

  async function saveText() {
    const err = await ed.setConfigText(text);
    if (err) error = err;
    else {
      ed.settingsEditing = false;
      ed.flash('config saved');
    }
  }

  function close() {
    ed.ws.capturingKey = null;
    ed.showSettings = false;
    ed.settingsEditing = false;
    ed.settingsView = 'main';
  }

  function subsKey(e: KeyboardEvent) {
    const typing = e.target instanceof HTMLInputElement;
    if (typing) {
      if (e.key === 'Escape') endForm();
      else if (e.key === 'Enter' && e.target === triggerEl && !form.to) toEl?.focus();
      else if (e.key === 'Enter') saveForm();
      else return;
      e.preventDefault();
      return;
    }
    const g = SUB_GROUPS[subSel];
    const m = mine[subSel - SUB_GROUPS.length];
    switch (e.key) {
      case 'Escape': ed.settingsView = 'main'; break;
      case 'ArrowDown': subSel = (subSel + 1) % subCount; break;
      case 'ArrowUp': subSel = (subSel - 1 + subCount) % subCount; break;
      case 'ArrowLeft': case 'ArrowRight': case ' ': if (g) toggleGroup(g.id); else if (m) toggleMine(m); break;
      case 'Enter': g ? toggleGroup(g.id) : startForm(m ?? null); break;
      case 'Delete': case 'Backspace': if (g) resetGroup(g.id); else if (m) remove(m); break;
      case 'a': case 'n': startForm(null); break;
      case 'Tab': showSubsFor(!forNoteOnly); break;
      default: return;
    }
    e.preventDefault();
  }

  let panel: HTMLDivElement | undefined = $state();
  /** The settings' list (it scrolls by itself, beside the categories). */
  let list: HTMLDivElement | undefined = $state();
  /** The row chosen with the keys, scrolled into sight (the first: the top, its heading too). */
  async function reveal() {
    await tick();
    const box = ed.settingsView === 'main' && list ? list : panel;
    const row = box?.querySelector<HTMLElement>('.row.sel');
    if (!row || !box) return;
    if (row === box.querySelector('.row')) box.scrollTop = 0;
    else row.scrollIntoView({ block: 'nearest' });
  }

  function onKey(e: KeyboardEvent) {
    if (!ed.showSettings) return;
    if (ed.settingsEditing) {
      if (e.key === 'Escape') { ed.settingsEditing = false; e.preventDefault(); }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { saveText(); e.preventDefault(); }
      return;
    }
    if (ed.ws.capturingKey) return captureKey(e);
    reveal();
    if (ed.settingsView === 'subs') return subsKey(e);
    if (ed.settingsView === 'ring') return ringKey(e);
    const r = rows[Math.min(sel, rows.length - 1)];
    // (letters find a setting; with something typed, space and backspace edit it too)
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key !== ' ' || query)) return typeQuery(e);
    if (e.key === 'Backspace' && query) return typeQuery(e);
    switch (e.key) {
      case 'Escape': if (query) setQuery(''); else close(); break;
      case 'ArrowDown': if (e.ctrlKey) toCat(1); else sel = (sel + 1) % rows.length; break;
      case 'ArrowUp': if (e.ctrlKey) toCat(-1); else sel = (sel - 1 + rows.length) % rows.length; break;
      case 'PageDown': toCat(1); break;
      case 'PageUp': toCat(-1); break;
      case 'ArrowLeft': r?.change?.(-1); break;
      case 'ArrowRight': r?.change?.(1); break;
      case 'Enter': case ' ': if (r) r.act ? r.act() : r.change?.(1); break;
      case 'Delete': case 'Backspace': r?.reset?.(); break;
      case 'Tab': showTab(nextTab(e.shiftKey ? -1 : 1)); break;
      default: return;
    }
    e.preventDefault();
  }

  /** A key for the search field (wherever the focus is): it goes there and does as it would. */
  function typeQuery(e: KeyboardEvent) {
    if (document.activeElement === searchEl) return;
    e.preventDefault();
    setQuery(e.key === 'Backspace' ? query.slice(0, -1) : query + e.key);
    searchEl?.focus();
  }

  function setQuery(q: string) {
    query = q;
    sel = 0;
  }

  /** The category the chosen row is in. */
  const catNow = $derived(rows[Math.min(sel, rows.length - 1)]?.cat);

  /** To a category: its first row chosen, and its heading at the top. */
  function showCat(id: Cat) {
    const c = cats.find((x) => x.id === id);
    if (!c) return;
    sel = c.at;
    tick().then(() => list?.querySelector<HTMLElement>(`[data-cat="${id}"]`)?.scrollIntoView({ block: 'start' }));
  }

  /** The next category (or the one before). */
  function toCat(d: 1 | -1) {
    const i = cats.findIndex((c) => c.id === catNow);
    const c = cats[clamp(i + d, 0, cats.length - 1)];
    if (c) showCat(c.id);
  }

  /** The tab after this one (or before it), round. */
  const nextTab = (d: 1 | -1) => cycle(TABS.map((t) => t.id), ed.settingsTab, d);

  function showTab(t: (typeof TABS)[number]['id']) {
    // (in the same category, if this tab has it)
    const c = catNow;
    ed.settingsTab = t;
    const at = rows.findIndex((r) => r.cat === c);
    sel = at >= 0 ? at : Math.min(sel, rows.length - 1);
  }

  onMount(() => {
    window.addEventListener('keydown', onKey);
    if (ed.settingsEditing) openEditor();
    return () => {
      window.removeEventListener('keydown', onKey);
      ed.ws.capturingKey = null;
    };
  });
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="scrim" onmousedown={(e) => e.target === e.currentTarget && close()}>
  <div class="panel" bind:this={panel} role="dialog" aria-modal="true" aria-label="settings" data-own-tab class:wide={ed.settingsEditing} class:mid={!ed.settingsEditing && ed.settingsView === 'subs'} class:main={!ed.settingsEditing && ed.settingsView === 'main'} transition:fly={{ y: 8, duration: 180, easing: cubicOut }}>
    {#if ed.settingsEditing}
      <div class="title">config</div>
      <textarea bind:this={area} bind:value={text} spellcheck="false"></textarea>
      {#if error}<div class="error" transition:fly={{ y: -4, duration: 150 }}>{error}</div>{/if}
      <div class="actions">
        <button onclick={() => (text = configToText(DEFAULT_CONFIG))}>reset to defaults</button>
        <span class="spacer"></span>
        <button onclick={() => (ed.settingsEditing = false)}>cancel{#if ed.input === 'keys'} <kbd>esc</kbd>{/if}</button>
        <button class="primary" onclick={saveText}>save{#if ed.input === 'keys'} <kbd>ctrl+⏎</kbd>{/if}</button>
      </div>
    {:else if ed.settingsView === 'ring'}
      <div class="title tabs">
        <button class="back" onclick={() => (ed.settingsView = 'main')} data-tip="back to settings" aria-label="back to settings">‹</button>
        ring menu
        <span class="tab-row" role="tablist">
          {#each RING_CONTEXTS as c (c.id)}
            <button role="tab" class="tab" class:on={ringCtx === c.id} aria-selected={ringCtx === c.id} data-tip={c.desc} onclick={() => showRing(c.id)}>{c.label}</button>
          {/each}
        </span>
      </div>
      {#each ringRows as id, i (id)}
        {@const r = ringItem(id)}
        {@const on = i < ringIds.length}
        {#if i === 0}<div class="section">in the ring <span>· {ringIds.includes('delete') ? 'clockwise, delete always at the bottom' : 'clockwise from the top'}</span></div>{/if}
        {#if i === ringIds.length}<div class="section">not in the ring</div>{/if}
        <div class="row ringrow" class:sel={i === ringSel} data-tip={r.desc} onmousemove={(e) => mouseMoved(e) && (ringSel = i)} onclick={() => toggleRing(id)}>
          <span class="ricon"><Icon name={r.icon} /></span>
          <span class="label">{r.label}</span>
          {#if on}
            <span class="moves">
              <button tabindex="-1" disabled={i === 0} data-tip="earlier in the ring" aria-label="{r.label}: earlier" onclick={(e) => { e.stopPropagation(); moveRing(id, -1); }}>↑</button>
              <button tabindex="-1" disabled={i === ringIds.length - 1} data-tip="later in the ring" aria-label="{r.label}: later" onclick={(e) => { e.stopPropagation(); moveRing(id, 1); }}>↓</button>
            </span>
          {/if}
          <span class="switch" class:on>{on ? 'on' : 'off'}</span>
        </div>
      {/each}
      <div class="row" class:sel={ringSel === ringRows.length} onmousemove={(e) => mouseMoved(e) && (ringSel = ringRows.length)} onclick={() => setRing([...DEFAULT_RINGS[ringCtx]])}>
        <span class="label">reset to the default</span>
        <span class="hint">{ed.input === 'mouse' ? '›' : '⏎'}</span>
      </div>
      <div class="foot" class:hidden={ed.input === 'mouse'}>↑↓ choose · ←→ in or out · alt+↑↓ move · tab {RING_CONTEXTS.find((c) => c.id === cycle(RING_CONTEXTS.map((x) => x.id), ringCtx, 1))!.label} · esc back</div>
    {:else if ed.settingsView === 'subs'}
      <div class="title tabs">
        <button class="back" onclick={() => (ed.settingsView = 'main')} data-tip="back to settings" aria-label="back to settings">‹</button>
        substitutions
        <span class="tab-row" role="tablist">
          <button role="tab" class="tab" class:on={!forNoteOnly} aria-selected={!forNoteOnly} data-tip="Substitutions in every note" onclick={() => showSubsFor(false)}>app</button>
          <button role="tab" class="tab" class:on={forNoteOnly} aria-selected={forNoteOnly} data-tip="Substitutions in this note only, saved with it" onclick={() => showSubsFor(true)}>this note</button>
        </span>
      </div>
      {#if forNoteOnly}<div class="intro">Changes here apply only to this note and are saved with it. Faded ones are the same as all notes.</div>{/if}
      <div class="section">built-in <span>· math</span></div>
      {#each SUB_GROUPS as g, i}
        {@const on = groupOn(g.id)}
        {@const own = forNoteOnly && ns.groups[g.id] !== undefined}
        <div class="row" class:sel={i === subSel} class:inherited={forNoteOnly && !own} data-tip={g.desc} onmouseenter={() => (subSel = i)} onclick={() => toggleGroup(g.id)}>
          <span class="label">{g.label}</span>
          <span class="example">{g.example}</span>
          {#if own}<button class="reset" tabindex="-1" data-tip="use the setting for all notes" aria-label="{g.label}: use the setting for all notes" onclick={(e) => { e.stopPropagation(); resetGroup(g.id); }}>↺</button>{/if}
          <span class="switch" class:on>{on ? 'on' : 'off'}</span>
        </div>
      {/each}
      <div class="section">custom</div>
      {#each mine as m, j (m.kind + m.trigger)}
        {@const i = SUB_GROUPS.length + j}
        {@const shared = forNoteOnly && !m.own}
        <div
          class="row"
          class:sel={i === subSel}
          class:editing={same(editing, m)}
          class:inherited={shared}
          data-tip={(m.kind === 'math' ? 'In math, typing this inserts the LaTeX on the right.' : 'In text, typing this inserts the text on the right.') + (shared ? ' Set for all notes: click to change it for this note, or switch it off here.' : ' Click to edit.')}
          onmouseenter={() => (subSel = i)}
          onclick={() => startForm(m)}
        >
          <span class="kind">{m.kind}</span>
          <span class="trigger" class:off={m.off}>{m.trigger}</span>
          <span class="to" class:off={m.off}>{m.to}</span>
          {#if shared}
            <button class="switch" class:on={!m.off} tabindex="-1" data-tip={m.off ? 'switch on in this note' : 'switch off in this note'} aria-label="{m.trigger}: {m.off ? 'switch on' : 'switch off'} in this note" onclick={(e) => { e.stopPropagation(); toggleMine(m); }}>{m.off ? 'off' : 'on'}</button>
          {:else}
            <button class="del" tabindex="-1" data-tip="remove" aria-label="remove" onclick={(e) => { e.stopPropagation(); remove(m); }}>×</button>
          {/if}
        </div>
      {/each}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <div class="row form" class:sel={subSel === subCount - 1} onmouseenter={() => (subSel = subCount - 1)}>
        <button
          class="kind toggle"
          tabindex="-1"
          data-tip={form.kind === 'math' ? 'math: the replacement is LaTeX, and # marks where the cursor goes' : 'text: plain text replacement'}
          onclick={() => (form.kind = form.kind === 'math' ? 'text' : 'math')}>{form.kind}</button
        >
        <input class="trigger" bind:this={triggerEl} bind:value={form.trigger} placeholder="trigger" data-tip="What you type to trigger it, without spaces" spellcheck="false" onfocus={() => (subSel = subCount - 1)} />
        <span class="arrow">→</span>
        <input class="to" bind:this={toEl} bind:value={form.to} placeholder="replacement" data-tip={form.kind === 'math' ? 'LaTeX to insert; # marks where the cursor goes' : 'Text to insert; may contain $math$'} spellcheck="false" />
        <button class="save" tabindex="-1" onclick={saveForm}>{editing ? 'save' : 'add'}</button>
      </div>
      {#if formError}<div class="error inset" transition:fly={{ y: -4, duration: 150 }}>{formError}</div>{/if}
      <div class="foot" class:hidden={ed.input === 'mouse'}>
        {#if subSel < SUB_GROUPS.length}↑↓ choose · ←→ switch{#if forNoteOnly} · del same as all notes{/if} · a add · tab {forNoteOnly ? 'app' : 'this note'} · esc back
        {:else if subSel < subCount - 1 && forNoteOnly && !mine[subSel - SUB_GROUPS.length]?.own}↑↓ choose · ←→ switch · ⏎ change here · tab app · esc back
        {:else if subSel < subCount - 1}↑↓ choose · ⏎ edit · del remove · tab {forNoteOnly ? 'app' : 'this note'} · esc back
        {:else}⏎ add · esc done{/if}
      </div>
    {:else}
      <div class="title tabs">
        settings
        <span class="tab-row" role="tablist">
          {#each TABS as t (t.id)}
            <button role="tab" class="tab" class:on={ed.settingsTab === t.id} aria-selected={ed.settingsTab === t.id} onclick={() => showTab(t.id)}>{t.name}</button>
          {/each}
        </span>
        <input class="search" bind:this={searchEl} value={query} oninput={(e) => setQuery(e.currentTarget.value)} placeholder="find a setting" aria-label="find a setting" spellcheck="false" />
      </div>
      {#if ed.settingsTab === 'note'}<div class="intro">Settings changed here apply only to this note and are saved with it. Faded ones are the same as all notes.</div>{/if}
      <div class="body">
        <nav class="cats" aria-label="categories">
          {#each cats as c (c.id)}
            <button class="cat" class:on={c.id === catNow} tabindex="-1" onclick={() => showCat(c.id)}>{c.name}</button>
          {/each}
        </nav>
        <div class="list" bind:this={list}>
          {#each rows as r, i}
            {#if i === 0 || rows[i - 1].cat !== r.cat}<div class="section" data-cat={r.cat}>{CATS.find((c) => c.id === r.cat)!.name}</div>{/if}
            {#if r.sub && (i === 0 || rows[i - 1].sub !== r.sub)}<div class="sub">{r.sub}</div>{/if}
            <div class="row" class:sel={i === sel} data-tip={r.tip} onmousemove={(e) => mouseMoved(e) && (sel = i)} onclick={() => (r.act ? r.act() : r.change?.(1))}>
              <span class="label">{r.label}</span>
              {#if r.value}
                <span class="value" class:inherited={r.own && !r.own()}>
                  {#if r.own?.()}<button class="reset" tabindex="-1" data-tip={r.resetTip ?? 'use the setting for all notes'} aria-label={r.resetTip ?? 'use the setting for all notes'} onclick={(e) => { e.stopPropagation(); r.reset?.(); }}>↺</button>{/if}
                  <button tabindex="-1" aria-label="{r.label}: previous" onclick={(e) => { e.stopPropagation(); r.change?.(-1); }}>‹</button>
                  {r.value()}
                  <button tabindex="-1" aria-label="{r.label}: next" onclick={(e) => { e.stopPropagation(); r.change?.(1); }}>›</button>
                </span>
              {:else}
                <span class="hint" class:waiting={!!r.sub && ed.ws.capturingKey !== null && i === sel} class:changed={r.own?.()}>
                  {#if r.own?.()}<button class="reset" tabindex="-1" data-tip={r.resetTip} aria-label={r.resetTip} onclick={(e) => { e.stopPropagation(); r.reset?.(); }}>↺</button>{/if}
                  {typeof r.hint === 'function' ? r.hint() : r.hint} {ed.input === 'mouse' ? '›' : '⏎'}
                </span>
              {/if}
            </div>
          {:else}
            <div class="none">no setting matches “{query}”</div>
          {/each}
        </div>
      </div>
      <div class="foot" class:hidden={ed.input === 'mouse'}>
        {#if ed.ws.capturingKey}press the key to use · esc keep it as it is
        {:else if catNow === 'keys'}↑↓ choose · enter then a key sets it · del its own key · pgup pgdn category · type to find · esc close
        {:else}↑↓ choose · ←→ change{#if ed.settingsTab === 'note'} · del same as all notes{/if} · pgup pgdn category · type to find · tab {TABS.find((t) => t.id === nextTab(1))!.name} · esc close{/if}
      </div>
    {/if}
  </div>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 30;
    display: grid;
    place-items: center;
    background: var(--scrim);
    font-family: var(--mono);
    font-size: 12.5px;
    /* what you type, as typed: -> not an arrow ligature */
    font-variant-ligatures: none;
  }
  .panel {
    width: min(460px, 92vw);
    max-height: 88vh;
    overflow-y: auto;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 16px 0 10px;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
    transition: width 220ms cubic-bezier(0.2, 0.9, 0.3, 1);
  }
  .panel.mid { width: min(600px, 94vw); }
  /* the settings themselves: the categories at the left, the list beside them scrolling by itself */
  .panel.main {
    width: min(780px, 94vw);
    height: min(640px, 88vh);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .body { flex: 1; min-height: 0; display: flex; }
  .cats {
    flex: none;
    width: 150px;
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 4px 8px 0 10px;
    border-right: 1px solid var(--border);
    overflow-y: auto;
  }
  .cat {
    background: none;
    border: none;
    border-left: 2px solid transparent;
    color: var(--muted);
    font: inherit;
    text-align: left;
    padding: 4px 8px;
    cursor: pointer;
    border-radius: 0 4px 4px 0;
  }
  .cat:hover { color: var(--accent); }
  .cat.on { color: var(--fg); border-left-color: var(--accent); background: var(--sel-bg); }
  .list { flex: 1; min-width: 0; overflow-y: auto; padding-bottom: 8px; }
  .list .section:first-child { padding-top: 4px; }
  .none { color: var(--muted); padding: 10px 18px; }
  .search {
    margin-left: auto;
    width: 19ch;
    min-width: 0;
    background: var(--bg);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 2px 8px;
    font: inherit;
    font-size: 12px;
    font-weight: 400;
    outline: none;
  }
  .search:focus { border-color: var(--accent); }
  .search::placeholder { color: var(--muted); opacity: 0.7; }
  /* a narrow window: the categories in a row over the list */
  @media (max-width: 600px) {
    .body { flex-direction: column; }
    .cats { width: auto; flex-direction: row; overflow-x: auto; border-right: none; border-bottom: 1px solid var(--border); padding: 0 10px 6px; }
    .cat { white-space: nowrap; border-left: none; border-bottom: 2px solid transparent; border-radius: 4px 4px 0 0; }
    .cat.on { border-bottom-color: var(--accent); }
    .search { width: auto; flex: 1; min-width: 6ch; }
  }
  .panel.wide {
    width: min(760px, 94vw);
    padding: 16px 16px 12px;
  }
  .title {
    color: var(--accent);
    font-weight: 700;
    font-size: 14px;
    padding: 0 18px 10px;
  }
  .wide .title { padding: 0 2px 10px; }
  .title span { color: var(--muted); font-weight: 400; font-size: 11.5px; }
  .back {
    background: none;
    border: none;
    color: var(--muted);
    font: inherit;
    cursor: pointer;
    padding: 0 6px 0 0;
  }
  .back:hover { color: var(--accent); }
  .section {
    color: var(--muted);
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 10px 18px 4px;
  }
  .section span { text-transform: none; letter-spacing: 0; }
  .row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding: 6px 18px;
    cursor: pointer;
    color: var(--fg);
    border-left: 2px solid transparent;
    transition: background-color 100ms ease, border-color 100ms ease;
  }
  .row.sel {
    background: var(--sel-bg);
    border-left-color: var(--accent);
  }
  .row.sel .label { color: var(--accent); }
  .row.editing { opacity: 0.45; }
  /* (in a note: one that's the same as all notes) */
  .row.inherited:not(.sel) .label, .row.inherited .trigger, .row.inherited .to, .row.inherited .switch.on { color: var(--muted); }
  .off { text-decoration: line-through; }
  button.switch { background: none; border: none; font: inherit; cursor: pointer; padding: 0; }
  .label { white-space: nowrap; }
  .example { flex: 1; color: var(--muted); text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .switch { width: 3ch; text-align: right; color: var(--muted); }
  .ringrow { justify-content: flex-start; }
  .ringrow .label { flex: 1; }
  .ricon { color: var(--muted); }
  .row.sel .ricon { color: var(--accent); }
  .moves { display: flex; gap: 2px; visibility: hidden; }
  .row.sel .moves { visibility: visible; }
  .moves button { background: none; border: none; color: var(--muted); font: inherit; cursor: pointer; padding: 0 4px; }
  .moves button:hover:not(:disabled) { color: var(--accent); }
  .moves button:disabled { opacity: 0.3; cursor: default; }
  .switch.on { color: var(--accent); }
  .kind { width: 4ch; color: var(--muted); font-size: 11px; }
  .trigger { width: 12ch; color: var(--accent); }
  .to { flex: 1; color: var(--fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .arrow { color: var(--muted); }
  .del {
    background: none;
    border: none;
    color: var(--muted);
    font: inherit;
    cursor: pointer;
    opacity: 0;
    transition: opacity 100ms ease;
  }
  .row.sel .del { opacity: 1; }
  .del:hover { color: var(--danger); }
  .form { cursor: default; }
  .form input {
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 3px 6px;
    font: inherit;
    outline: none;
    min-width: 0;
  }
  .form input:focus { border-color: var(--accent); }
  .form input::placeholder { color: var(--muted); opacity: 0.7; }
  .form .trigger { flex: none; }
  .toggle {
    background: none;
    border: 1px dashed var(--border);
    border-radius: 4px;
    font: inherit;
    font-size: 11px;
    cursor: pointer;
    padding: 2px 0;
    width: 5ch;
  }
  .toggle:hover { color: var(--accent); border-color: var(--accent); }
  .save {
    background: none;
    border: 1px solid var(--border);
    color: var(--fg);
    border-radius: 4px;
    padding: 2px 10px;
    font: inherit;
    cursor: pointer;
  }
  .save:hover { border-color: var(--accent); color: var(--accent); }
  .value { display: flex; align-items: center; gap: 8px; white-space: nowrap; }
  .value button {
    background: none;
    border: none;
    color: var(--muted);
    font: inherit;
    cursor: pointer;
    padding: 0 4px;
  }
  .value button:hover { color: var(--accent); }
  /* (a substitution group the note sets itself: back to all notes) */
  .row > .reset { background: none; border: none; color: var(--muted); font: inherit; cursor: pointer; padding: 0 4px; }
  .row > .reset:hover { color: var(--accent); }
  /* this note: a setting it doesn't set itself, as all notes have it (faded) */
  .value.inherited { color: var(--muted); }
  /* the tabs: all notes, this note */
  .title.tabs { display: flex; align-items: baseline; gap: 14px; }
  .tab-row { display: flex; gap: 2px; }
  .tab {
    background: none;
    border: none;
    border-bottom: 1px solid transparent;
    color: var(--muted);
    font: inherit;
    font-size: 12px;
    font-weight: 400;
    cursor: pointer;
    padding: 0 6px 2px;
  }
  .tab.on { color: var(--fg); border-bottom-color: var(--accent); }
  .tab:hover { color: var(--accent); }
  .intro { color: var(--muted); font-size: 11.5px; padding: 0 18px 8px; }
  .hint { color: var(--muted); }
  /* a key you set; and the row waiting for its key */
  .hint.changed { color: var(--fg); }
  .hint.waiting { color: var(--accent); }
  .sub {
    color: var(--muted);
    font-size: 11px;
    padding: 8px 18px 2px;
    opacity: 0.8;
  }
  .foot { color: var(--muted); padding: 10px 18px 0; font-size: 11px; }
  textarea {
    width: 100%;
    height: min(60vh, 520px);
    resize: vertical;
    background: var(--bg);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 10px 12px;
    font: 12.5px/1.55 var(--mono);
    outline: none;
    tab-size: 2;
  }
  textarea:focus { border-color: var(--accent); }
  .error { color: var(--danger); padding: 6px 2px 0; }
  .error.inset { padding: 4px 18px 0; }
  .actions { display: flex; gap: 8px; padding-top: 10px; align-items: center; }
  .spacer { flex: 1; }
  .actions button {
    background: none;
    border: 1px solid var(--border);
    color: var(--fg);
    border-radius: 4px;
    padding: 4px 10px;
    font: inherit;
    cursor: pointer;
    transition: border-color 120ms ease, color 120ms ease;
  }
  .actions button:hover { border-color: var(--accent); color: var(--accent); }
  .actions .primary { border-color: var(--accent); color: var(--accent); }
  kbd { font: inherit; color: var(--muted); margin-left: 4px; }
  /* (the keys, for those using keys: with the mouse the rows are clicked) */
  .foot.hidden { visibility: hidden; }
</style>
