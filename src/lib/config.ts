// User configuration: themes, sizes, fonts, snippets and custom CSS.
//
// Desktop: <app config dir>/config.json (written with defaults on first run so
// there is something to edit). Browser: localStorage.

import { DEFAULT_RINGS, type RingContext } from './sketch/ring';
import { isDesktop } from './files';
import { SUB_DEFAULTS, SUB_GROUPS } from './math/defs';
import { cleanBound, DRAG_KEYS, type Bound, type DragKey } from './keymap';
import { SPELL_LANGS, SPELL_SETTINGS, type SpellSetting } from './spell';
import { DIRECTIONS, DIRECTION_NAMES, type Direction } from './bidi';

export type ThemeDef = { base?: string; colors: Record<string, string> };

export type Config = {
  /** A built-in theme (midnight, phosphor, paper) or one defined under `themes`. */
  theme: string;
  fontSize: number;
  pageWidth: number;
  /** The space a line of text takes, as a multiple of the text size. */
  lineHeight: number;
  /** The fonts for prose and for code (a CSS font list; empty: the theme's), and for headings
   *  (empty: the code font; 'body': the prose one). */
  fonts: { prose: string; mono: string; heading: string };
  /** Display formulas: centred or at the left (indented), and their numbers at the right or the left. */
  /** (`font`: the typeface of formulas' letters and digits, see MATH_FONTS; '' KaTeX's own) */
  formulas: { align: 'center' | 'left'; numbers: 'right' | 'left'; font: MathFont };
  /** The room above and below each kind of paragraph, as `before/after` in lines of text ('' as the page has it; see SPACINGS). */
  spacing: { h1: string; h2: string; h3: string; p: string };
  /** What goes before and after a theorem's (lemma's, definition's…) number: Theorem A.2, Lemma 3′. */
  theorems: { prefix: string; suffix: string };
  /**
   * Your own substitutions, made as you type their trigger (they win over the built-in ones).
   * math: trigger → LaTeX (`#` marks where the caret goes).
   * text: trigger → replacement text (may contain $math$).
   */
  snippets: { math: Record<string, string>; text: Record<string, string> };
  /** Custom themes: CSS variable overrides on top of a built-in base theme. */
  themes: Record<string, ThemeDef>;
  /** Extra CSS appended to the page. */
  css: string;
  /** Now and then, a one-line tip in the status bar when it's useful (each at most twice). */
  tips: boolean;
  typing: {
    /** Math: `^` / `_` take one thing (`x^2+1`), as in LaTeX; off: stay in the script until space. */
    latexScripts: boolean;
    /** Text: `x^2` or `a_n` typed in prose turns into math. */
    autoMath: boolean;
    /** Text: `(` types `()` with the caret between, `)` steps over one already there; quotes likewise. */
    pairBrackets: boolean;
    /** Text: `` ` `` types a pair; `*`, `_`, `` ` `` and `~` typed over a selection go around it. */
    pairMarkdown: boolean;
    /** Text: `- `, `1. `, `[ ] ` and `> ` at a line's start make a list item, a box to tick, a quote. */
    listShortcuts: boolean;
    /** Text: `Theorem. `, `Proof. `, `Def: `… at a line's start put the line in that box. */
    boxShortcuts: boolean;
    /** Backspace right after a substitution (or x^2 made math) puts back what was typed. */
    takeBack: boolean;
    /** Built-in math substitutions, by group (see SUB_GROUPS): `alpha` → α only if `greek` is on. */
    substitutions: Record<string, boolean>;
  };
  /**
   * PDFs: the theme the page is printed in, the paper size, and the margin round the text
   * (inches); chosen as a PDF is saved, and kept for the next one (see PdfDialog.svelte).
   */
  pdf: { theme: string; paper: Paper; margin: number };
  /** Colour code blocks by their language (```py, ```cpp …); the colours are --code-* in a theme. */
  highlightCode: boolean;
  /** The palette puts the commands you pick most (and lately) first. */
  rememberCommands: boolean;
  /** Typing [[ lists the notes to link to (and the notes that link here are a command away). */
  suggestNotes: boolean;
  /** Typing [@ lists the sources to cite (the note's, and those read from .bib files). */
  suggestSources: boolean;
  /**
   * Spell check: the language words are checked in (`auto`: the system's, when it's English;
   * `off`: none), and the words you've added to the dictionary.
   */
  spell: { lang: SpellSetting; words: string[] };
  /** Which way paragraphs run: each by its first letter (Hebrew or Arabic, right to left), or all one way. */
  direction: Direction;
  /** Colours you've chosen for text and highlights in the colour picker, the latest first. */
  recentColours: string[];
  /** Copying gives apps that read formatted text (Word, OneNote) the formulas as equations (MathML), as well as the plain text. */
  copyEquations: boolean;
  /** Images from a web address in a note are loaded and shown (off: a note someone sends can't tell them you opened it). */
  linkImages: boolean;
  /**
   * Keys you set (settings › keys): for an action (see KEY_ACTIONS in keymap.ts), its keys, as
   * `{ "bold": ["C-S-b"] }`; the rest have their own. `drag`: held while dragging across text
   * to draw an arrow (with shift, a shape), alt or ctrl+alt.
   */
  keys: { bound: Bound; drag: DragKey };
  /**
   * The bars around the page: the toolbar (and whether it fades while you type) and the status
   * bar; and whether focus mode (ctrl+shift+f) fades the paragraphs but the one being typed in.
   */
  ui: { toolbar: boolean; fadeToolbar: boolean; statusBar: boolean; focusFade: boolean; screenReader: boolean; caretBlink: boolean; motion: boolean; tableBar: boolean };
  /**
   * Drawing: a pen put on the note draws on it (else only while drawing, ctrl+shift+d);
   * a finger draws (`draw`), scrolls (`scroll`), or draws until a pen has been used (`auto`).
   * `scratch`: a stroke scratched back and forth over a drawing erases what it goes over.
   * `straighten`: the pen held still at a stroke's end makes it a straight line, box or circle.
   * `pressure`: how hard the pen presses sets the width of its line.
   * `fingerTaps`: two fingers tapped undo, three redo. `eraserTaps`: the pen's eraser button
   * tapped twice undoes.
   */
  /**
   * `snap`: in diagrams, to the grid, and a line's end to a box's edge (alt: the other way).
   * `join`: lines and shapes snap to other shapes, and lines meeting at a point move together there (ctrl: not).
   * `ring`: what the ring menu holds in each place it opens, in order (see sketch/ring.ts).
   * `guides`: while drawing on the note, lines at the paper's edges (what's past them is cut off in a PDF).
   * `keepTool`: after a shape is drawn, its tool stays for the next one (else: back to select).
   */
  sketch: {
    penDraws: boolean; touch: 'auto' | 'draw' | 'scroll'; scratch: boolean; straighten: boolean; pressure: boolean; fingerTaps: boolean; eraserTaps: boolean;
    snap: boolean; join: boolean; guides: boolean; keepTool: boolean; ring: Record<RingContext, string[]>;
  };
  /**
   * Notes kept: a past version saved every `historyMinutes` while editing, deleted notes kept
   * `keepDeletedDays`, and how many notes the recent list holds. `updates`: the desktop app
   * looks for a newer build of its channel (nightly or release) and asks to install it.
   */
  files: { historyMinutes: number; keepDeletedDays: number; recent: number; updates: boolean };
  /**
   * Numbers: formulas and numbered boxes counted `through` the note or again within each #
   * heading (`heading`: (2.5), Theorem 2.3); `headings`: headings numbered, 1 and 1.1.
   */
  numbering: 'through' | 'heading';
  headings: boolean;
  /** Study mode: hints and solutions hidden, each until it's tapped (see editor/study.svelte.ts). */
  study: boolean;
  /** How a note is laid out: on screen, an endless canvas or sheets of paper (see page.ts). */
  page: PageSetup;
  /** The note's details, for its title block and its header and footer (the title is its first # heading). */
  details: { author: string; course: string; instructor: string; date: string };
  /**
   * What can be done in a note: type in it, draw on it, annotate its text (arrows, circles,
   * boxes…), link to other notes, tick checklists, put in PDF pages to write on. What's off is
   * left out of the palette, the toolbar and the ring menu (see ALLOW_KEYS).
   */
  allow: Record<AllowKey, boolean>;
  /** Citations shown as numbers, [1], or by author and year, (Rudin 1976). */
  cites: 'numbers' | 'author-year';
  /** How a source from your sources is written out in the note: notex's short form, APA's or Chicago's (author-date). */
  sourceStyle: 'plain' | 'apa' | 'chicago';
  /** The LaTeX document class a note is exported with. */
  latexClass: LatexClass;
  /** How commutative diagrams are written in a LaTeX file: with tikz-cd, or xymatrix (the xy package). */
  cdPackage: 'tikz-cd' | 'xymatrix';
  /**
   * New notes: whether the setup dialog opens (else the preset last used, at once), that
   * preset, and the details last filled in for each preset (your name, course, instructor).
   */
  newNote: { preset: string; detailsBy?: Record<string, Partial<Record<DetailKey, string>>> };
  /** Your own presets for new notes, by name (see presets.ts). */
  presets: Record<string, NotePreset>;
};

export type Paper = 'A4' | 'Letter' | 'Legal' | 'A5' | 'A3' | 'B5' | 'Tabloid' | 'Index card';
/** Paper sizes, in inches. */
export const PAPERS: Record<Paper, { w: number; h: number }> = {
  A4: { w: 8.27, h: 11.69 },
  Letter: { w: 8.5, h: 11 },
  Legal: { w: 8.5, h: 14 },
  A5: { w: 5.83, h: 8.27 },
  A3: { w: 11.69, h: 16.54 },
  B5: { w: 6.93, h: 9.84 },
  Tabloid: { w: 11, h: 17 },
  'Index card': { w: 5, h: 3 },
};
export const PAPER_NAMES = Object.keys(PAPERS) as Paper[];
/** The margin round the text of a PDF of a note that isn't on paper, in inches. */
export const PAPER_MARGIN = 0.7;

/**
 * A note's page. `size`: `screen`, a column as wide as set that scrolls down (a PDF shrinks it
 * to fit); `canvas`, endless in every direction; or a paper size, laid out as it prints.
 * The rest is for paper: `view` shows it as sheets or as one long page; margins in inches;
 * the header's and footer's three parts, with fields ({page}, {title}…, see page.ts).
 */
/** A run of pages with a header and a footer of their own (see PageSetup's `ranges`). */
export type PageRange = { from: number; to: number; header: { left: string; center: string; right: string }; footer: { left: string; center: string; right: string } };
export type PageSetup = {
  size: 'screen' | 'canvas' | Paper;
  landscape: boolean;
  view: 'pages' | 'continuous';
  margins: { top: number; right: number; bottom: number; left: number };
  header: { left: string; center: string; right: string };
  footer: { left: string; center: string; right: string };
  /** Header and footer on the first page too (off: a title page, or a first page without them). */
  firstHeader: boolean;
  /** Headers and footers of their own for some pages: pages `from` to `to` (0: to the last), the first that has a page. */
  ranges: PageRange[];
  /** Page numbers as 1, 2, 3 or i, ii, iii, counted from `numberFrom` on the first page. */
  numberStyle: 'arabic' | 'roman';
  numberFrom: number;
  columns: number;
  /** A paragraph after a paragraph starts indented. */
  indent: boolean;
  /** How the title and details show: not at all, at the top left (as an essay), centred, or on a page of their own. */
  titleBlock: 'none' | 'left' | 'center' | 'page';
  /** The details under the title, in order, by name (`author instructor course date`, as MLA has them). */
  titleDetails: string;
  /** Each # heading starts a new page. */
  breakHeadings: boolean;
  /** Pictures with a caption numbered: Figure 1. */
  figureNumbers: boolean;
};
/** The parts of the app a note can turn off (page setup), each with what it's called and whether that takes “is” or “are”. */
export const ALLOW_KEYS = [
  { key: 'typing', label: 'typing', are: false },
  { key: 'drawing', label: 'drawing', are: false },
  { key: 'annotations', label: 'annotations', are: true },
  { key: 'links', label: 'note links', are: true },
  { key: 'checklists', label: 'checklists', are: true },
  { key: 'pdfpages', label: 'PDF slides', are: true },
] as const;
export type AllowKey = (typeof ALLOW_KEYS)[number]['key'];

/** A note's details, as the title block, header and footer can show them. */
export const DETAIL_KEYS = ['author', 'course', 'instructor', 'date'] as const;
export type DetailKey = (typeof DETAIL_KEYS)[number];
const isDetail = (k: string): k is DetailKey => (DETAIL_KEYS as readonly string[]).includes(k);

/** The details under the title, in their order (none without a title block). */
export function titleDetailsOf(p: PageSetup): DetailKey[] {
  if (p.titleBlock === 'none') return [];
  return [...new Set(p.titleDetails.split(/[\s,]+/).filter(isDetail))];
}

/** The details a note shows somewhere: under its title, or in its header or footer. */
export function detailsUsed(p: PageSetup): DetailKey[] {
  const heads = [...Object.values(p.header), ...Object.values(p.footer)].join(' ');
  const inHeads = new Set([...heads.matchAll(/\{\s*(\w+)\s*\}/g)].map((m) => m[1].toLowerCase()));
  const under = titleDetailsOf(p);
  return DETAIL_KEYS.filter((k) => under.includes(k) || inHeads.has(k));
}

export type LatexClass = 'article' | 'report' | 'amsart' | 'IEEEtran' | 'acmart';
export const LATEX_CLASSES: LatexClass[] = ['article', 'report', 'amsart', 'IEEEtran', 'acmart'];

/** A preset for new notes: its settings (a note's own, as NoteSettings), and text to start with (markdown, see starttext.ts). */
export type NotePreset = { desc?: string; settings: Record<string, unknown>; text?: string };

export const DEFAULT_PAGE: PageSetup = {
  size: 'screen',
  landscape: false,
  view: 'pages',
  margins: { top: 1, right: 1, bottom: 1, left: 1 },
  header: { left: '', center: '', right: '' },
  footer: { left: '', center: '{page}', right: '' },
  firstHeader: true,
  ranges: [],
  numberStyle: 'arabic',
  numberFrom: 1,
  columns: 1,
  indent: false,
  titleBlock: 'none',
  titleDetails: 'author course instructor date',
  breakHeadings: false,
  figureNumbers: false,
};

export const BUILTIN_THEMES = ['midnight', 'phosphor', 'paper'];

export const DEFAULT_CONFIG: Config = {
  theme: 'midnight',
  fontSize: 16,
  pageWidth: 820,
  lineHeight: 2.1,
  fonts: { prose: '', mono: '', heading: '' },
  formulas: { align: 'center', numbers: 'right', font: '' },
  spacing: { h1: '', h2: '', h3: '', p: '' },
  theorems: { prefix: '', suffix: '' },
  snippets: {
    math: {},
    text: {
      '->': '→',
      '=>': '⇒',
      '<-': '←',
    },
  },
  themes: {
    ember: {
      base: 'midnight',
      colors: { accent: '#ff9e64', caret: '#ff9e64', 'mode-text': '#ff9e64', arrow: '#7dcfff', 'hint-bg': '#7dcfff' },
    },
  },
  css: '',
  tips: true,
  typing: { latexScripts: true, autoMath: true, pairBrackets: true, pairMarkdown: true, listShortcuts: true, boxShortcuts: true, takeBack: true, substitutions: { ...SUB_DEFAULTS } },
  pdf: { theme: 'paper', paper: 'A4', margin: PAPER_MARGIN },
  ui: { toolbar: true, fadeToolbar: true, statusBar: true, focusFade: true, screenReader: false, caretBlink: true, motion: true, tableBar: true },
  highlightCode: true,
  rememberCommands: true,
  suggestNotes: true,
  suggestSources: true,
  spell: { lang: 'auto', words: [] },
  direction: 'auto',
  recentColours: [],
  copyEquations: true,
  linkImages: true,
  keys: { bound: {}, drag: 'alt' },
  files: { historyMinutes: 5, keepDeletedDays: 30, recent: 10, updates: true },
  sketch: { penDraws: true, touch: 'auto', scratch: true, straighten: true, pressure: true, fingerTaps: true, eraserTaps: true, snap: false, join: true, guides: true, keepTool: true, ring: { tools: [...DEFAULT_RINGS.tools], graph: [...DEFAULT_RINGS.graph], selection: [...DEFAULT_RINGS.selection] } },
  numbering: 'through',
  headings: false,
  study: false,
  page: DEFAULT_PAGE,
  details: { author: '', course: '', instructor: '', date: '' },
  allow: { typing: true, drawing: true, annotations: true, links: true, checklists: true, pdfpages: true },
  cites: 'numbers',
  sourceStyle: 'plain',
  latexClass: 'article',
  cdPackage: 'tikz-cd',
  newNote: { preset: 'blank' },
  presets: {},
};

const LOCAL_KEY = 'notex.config';

/** Fill in anything missing from a (possibly partial or old) user config. */
export function withDefaults(user: Partial<Config> | null | undefined): Config {
  // (templates, as older versions kept them: presets now, see ownPresets)
  const { templates, ...u } = (user ?? {}) as Partial<Config> & { templates?: unknown };
  return {
    ...DEFAULT_CONFIG,
    ...u,
    fonts: { ...DEFAULT_CONFIG.fonts, ...(u.fonts ?? {}) },
    formulas: { ...DEFAULT_CONFIG.formulas, ...(u.formulas ?? {}) },
    spacing: { ...DEFAULT_CONFIG.spacing, ...(u.spacing ?? {}) },
    theorems: { ...DEFAULT_CONFIG.theorems, ...(u.theorems ?? {}) },
    files: { ...DEFAULT_CONFIG.files, ...(u.files ?? {}) },
    snippets: {
      math: oldDefaults(u.snippets?.math) ? {} : (u.snippets?.math ?? DEFAULT_CONFIG.snippets.math),
      text: u.snippets?.text ?? DEFAULT_CONFIG.snippets.text,
    },
    themes: u.themes ?? DEFAULT_CONFIG.themes,
    typing: {
      ...DEFAULT_CONFIG.typing,
      ...(u.typing ?? {}),
      substitutions: { ...SUB_DEFAULTS, ...(u.typing?.substitutions ?? {}) },
    },
    pdf: { ...DEFAULT_CONFIG.pdf, ...(u.pdf ?? {}) },
    ui: { ...DEFAULT_CONFIG.ui, ...(u.ui ?? {}) },
    keys: { bound: cleanBound(u.keys?.bound), drag: DRAG_KEYS.includes(u.keys?.drag as DragKey) ? (u.keys!.drag as DragKey) : 'alt' },
    sketch: { ...DEFAULT_CONFIG.sketch, ...(u.sketch ?? {}) },
    page: {
      ...DEFAULT_PAGE,
      ...(u.page ?? {}),
      margins: { ...DEFAULT_PAGE.margins, ...(u.page?.margins ?? {}) },
      header: { ...DEFAULT_PAGE.header, ...(u.page?.header ?? {}) },
      footer: { ...DEFAULT_PAGE.footer, ...(u.page?.footer ?? {}) },
    },
    details: { ...DEFAULT_CONFIG.details, ...(u.details ?? {}) },
    spell: {
      lang: SPELL_SETTINGS.includes(u.spell?.lang as SpellSetting) ? (u.spell!.lang as SpellSetting) : 'auto',
      words: Array.isArray(u.spell?.words) ? u.spell!.words.filter((w): w is string => typeof w === 'string') : [],
    },
    direction: DIRECTIONS.includes(u.direction as Direction) ? (u.direction as Direction) : 'auto',
    recentColours: Array.isArray(u.recentColours) ? u.recentColours.filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/.test(c)).slice(0, 8) : [],
    allow: { ...DEFAULT_CONFIG.allow, ...(u.allow ?? {}) },
    // (an older version's “ask when making a note”: the new-note window always shows now)
    newNote: (({ ask: _ask, ...n }: Config['newNote'] & { ask?: boolean }) => ({ ...DEFAULT_CONFIG.newNote, ...n }))(u.newNote ?? DEFAULT_CONFIG.newNote),
    presets: ownPresets(u.presets, templates),
  };
}

/** The templates older versions started with (no need to keep them: the built-in presets have them). */
const OLD_TEMPLATES: Record<string, string> = {
  lecture: '# {{cursor}}\n\n{{date}} · #lecture\n\n## Summary\n\n',
  problemset: '# {{cursor}}\n\n{{date}} · #problems\n\n> [!problem]\n> \n',
};

/** Your own presets, with the templates of an older version made presets of their text, so none are lost. */
function ownPresets(presets: unknown, templates: unknown): Record<string, NotePreset> {
  const own: Record<string, NotePreset> = presets && typeof presets === 'object' && !Array.isArray(presets) ? { ...(presets as Record<string, NotePreset>) } : {};
  if (templates && typeof templates === 'object')
    for (const [name, text] of Object.entries(templates)) {
      if (typeof text !== 'string' || OLD_TEMPLATES[name] === text || name in own) continue;
      own[name] = { desc: 'your template, as a preset', settings: {}, text };
    }
  return own;
}

/** The math snippets configs used to start with, now the built-in `shorthands` group (off). */
const OLD_DEFAULT_MATH = ['TT', 'dd', 'eps', 'inv', 'norm', 'pd'];
const oldDefaults = (m: Record<string, string> | undefined) =>
  !!m && Object.keys(m).sort().join(' ') === OLD_DEFAULT_MATH.join(' ') && m.eps === '\\varepsilon' && m.TT === '^{\\top}';

export const configToText = (c: Config) => JSON.stringify(c, null, 2) + '\n';

export function parseConfig(text: string): Config {
  const data = JSON.parse(text);
  if (typeof data !== 'object' || !data || Array.isArray(data)) throw new Error('config must be a JSON object');
  return withDefaults(data);
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>) {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

/** Load the config, creating the file with defaults on first run. */
export async function loadConfig(): Promise<{ config: Config; error?: string }> {
  try {
    const text = isDesktop() ? await invoke<string | null>('load_config') : localStorage.getItem(LOCAL_KEY);
    if (text == null) {
      await saveConfig(DEFAULT_CONFIG);
      return { config: DEFAULT_CONFIG };
    }
    return { config: parseConfig(text) };
  } catch (e) {
    return { config: DEFAULT_CONFIG, error: `config: ${e instanceof Error ? e.message : e}` };
  }
}

export async function saveConfig(c: Config) {
  const text = configToText(c);
  if (isDesktop()) await invoke('save_config', { contents: text });
  else localStorage.setItem(LOCAL_KEY, text);
}

export async function openConfigExternally(): Promise<string | null> {
  if (!isDesktop()) return null;
  return invoke<string>('open_config');
}

/** A theme's built-in base (a custom one's own), and the variables these settings set. */
export function themeVars(c: Config): { base: string; vars: [string, string][] } {
  const custom = c.themes[c.theme];
  const base = BUILTIN_THEMES.includes(c.theme) ? c.theme : (custom?.base ?? 'midnight');
  const vars: [string, string][] = [['--font-size', `${c.fontSize}px`], ['--page-width', `${c.pageWidth}px`], ['--line-height', String(c.lineHeight)]];
  // (at the left, indented: past the numbers when they're at the left too)
  if (c.formulas.align === 'left') vars.push(['--display-align', 'left'], ['--display-indent', c.formulas.numbers === 'left' ? '4em' : '2em']);
  if (c.formulas.numbers === 'left') vars.push(['--eqn-left', '0'], ['--eqn-right', 'auto']);
  // (room above and below each kind of paragraph, in lines of the text)
  for (const kind of ['h1', 'h2', 'h3', 'p'] as const) {
    const sp = spaceOf(c.spacing?.[kind]);
    if (!sp) continue;
    if (sp.before !== undefined) vars.push([`--${kind}-before`, `${+(sp.before * c.lineHeight * c.fontSize).toFixed(1)}px`]);
    if (sp.after !== undefined) vars.push([`--${kind}-after`, `${+(sp.after * c.lineHeight * c.fontSize).toFixed(1)}px`]);
  }
  const mathFont = MATH_FONT_STACK[c.formulas.font];
  if (mathFont) vars.push(['--math-font', mathFont]);
  if (c.fonts.prose) vars.push(['--prose', c.fonts.prose]);
  if (c.fonts.mono) vars.push(['--mono', c.fonts.mono]);
  if (c.fonts.heading) vars.push(['--heading-font', c.fonts.heading === 'body' ? 'var(--prose)' : c.fonts.heading]);
  for (const [k, v] of Object.entries(custom?.colors ?? {})) vars.push([`--${k.replace(/^--/, '')}`, v]);
  return { base, vars };
}

/**
 * A pane's own look, from its note's settings (theme, text size, page width), over the
 * window's: set on the pane's element. Null: as the window's (laid out for paper, say).
 */
export function applyPaneConfig(el: HTMLElement, c: Config | null) {
  for (const name of [...el.style].filter((p) => p.startsWith('--') && p !== '--zoom')) el.style.removeProperty(name);
  if (!c) return void delete el.dataset.theme;
  const { base, vars } = themeVars(c);
  el.dataset.theme = base;
  for (const [k, v] of vars) el.style.setProperty(k, v);
}

/** Apply the visual parts of a config to the document. */
export function applyConfig(c: Config, extraCss = '') {
  const root = document.documentElement;
  const { base, vars: pairs } = themeVars(c);
  root.dataset.theme = base;
  stillPage(!c.ui.motion);

  let el = document.getElementById('nx-user-style') as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = 'nx-user-style';
    document.head.appendChild(el);
  }
  // `html:root[data-theme]` outranks the built-in `[data-theme=…]` rules.
  el.textContent = `html:root[data-theme] {}\n${c.css}\n${extraCss}`;
  // (each set as a value, not written into the rule: a note's own font could otherwise end the
  // rule and go on with rules of its own. What the rule had is cleared first: the same text read
  // again can come back as the sheet it was, values set and all, and a font no longer set would stay)
  const rule = el.sheet?.cssRules[0] as CSSStyleRule | undefined;
  if (!rule) return;
  for (const k of [...rule.style]) rule.style.removeProperty(k);
  for (const [k, v] of pairs) rule.style.setProperty(k, v);
}

/**
 * Animations off ("animations" in settings): CSS transitions go at once, and so do Svelte's
 * transitions, which run through Element.animate (so their duration is set to nothing there,
 * rather than at each of the many places that use one). A blinking caret isn't one of these.
 */
let still = false;
let animate: typeof Element.prototype.animate | undefined;
function stillPage(on: boolean) {
  still = on;
  document.documentElement.classList.toggle('nx-still', on);
  if (!on || animate) return;
  animate = Element.prototype.animate;
  const own = animate;
  Element.prototype.animate = function (keys, opts) {
    if (still) opts = typeof opts === 'number' ? 0 : { ...opts, duration: 0, delay: 0 };
    return own.call(this, keys, opts);
  };
}

export const allThemes =(c: Config) => [...BUILTIN_THEMES, ...Object.keys(c.themes).filter((t) => !BUILTIN_THEMES.includes(t))];

// ── a note's own settings: some of the above, set for one note over what's set for all ──

/** The settings a note can set for itself (dotted paths into Config). */
export const NOTE_KEYS = [
  'numbering', 'headings', 'theme', 'fontSize', 'pageWidth', 'lineHeight', 'fonts.prose', 'fonts.mono', 'fonts.heading', 'formulas.align', 'formulas.numbers', 'formulas.font', 'spacing.h1', 'spacing.h2', 'spacing.h3', 'spacing.p', 'theorems.prefix', 'theorems.suffix',
  'typing.latexScripts', 'typing.autoMath', 'typing.pairBrackets', 'typing.pairMarkdown', 'typing.listShortcuts', 'typing.boxShortcuts', 'highlightCode',
  'sketch.snap', 'sketch.join',
  'page.size', 'page.landscape', 'page.view', 'page.columns', 'page.indent', 'page.titleBlock', 'page.titleDetails', 'page.breakHeadings', 'page.figureNumbers',
  'page.margins.top', 'page.margins.right', 'page.margins.bottom', 'page.margins.left',
  'page.header.left', 'page.header.center', 'page.header.right', 'page.footer.left', 'page.footer.center', 'page.footer.right',
  'page.firstHeader', 'page.ranges', 'page.numberStyle', 'page.numberFrom',
  'details.author', 'details.course', 'details.instructor', 'details.date',
  'allow.typing', 'allow.drawing', 'allow.annotations', 'allow.links', 'allow.checklists', 'allow.pdfpages', 'cites', 'sourceStyle', 'latexClass', 'cdPackage',
  'spell.lang', 'direction', 'study',
] as const;
export type NoteKey = (typeof NOTE_KEYS)[number];

/** The value at a dotted path (`typing.autoMath`), if any. */
export function getPath(o: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((x, k) => (x && typeof x === 'object' ? (x as Record<string, unknown>)[k] : undefined), o);
}

/** A copy of `o` with the value at a dotted path set, or taken away (undefined: and any object left empty). */
export function setPath<T extends object>(o: T, path: string, value: unknown): T {
  const [k, ...rest] = path.split('.');
  const out = { ...o } as Record<string, unknown>;
  const v = rest.length ? setPath((out[k] as object) ?? {}, rest.join('.'), value) : value;
  if (v === undefined || (rest.length && Object.keys(v as object).length === 0)) delete out[k];
  else out[k] = v;
  return out as T;
}

/**
 * The settings for a note: everything set for all notes, with what the note sets for itself
 * over it (only the settings a note can set, and only values of the right type).
 */
export function forNote(c: Config, note: object | undefined): Config {
  if (!note) return c;
  let out = c;
  for (const key of NOTE_KEYS) {
    const v = getPath(note, key);
    if (v !== undefined && typeof v === typeof getPath(c, key)) out = setPath(out, key, v);
  }
  // substitutions: groups switched, and custom ones added, changed or switched off (false)
  const { groups, snippets } = noteSubs(note);
  if (Object.keys(groups).length) out = { ...out, typing: { ...out.typing, substitutions: { ...out.typing.substitutions, ...groups } } };
  if (Object.keys(snippets.math).length || Object.keys(snippets.text).length) {
    const over = (all: Record<string, string>, own: Record<string, string | false>) => {
      const m = { ...all };
      for (const [k, v] of Object.entries(own)) if (v === false) delete m[k]; else m[k] = v;
      return m;
    };
    out = { ...out, snippets: { math: over(out.snippets.math, snippets.math), text: over(out.snippets.text, snippets.text) } };
  }
  return out;
}

export type SnippetKind = 'math' | 'text';
/** A note's own substitutions: groups on or off, custom ones (false: one for all notes switched off in it). */
export type NoteSubs = { groups: Record<string, boolean>; snippets: Record<SnippetKind, Record<string, string | false>> };

/** The substitutions a note sets for itself (only values of the right type). */
export function noteSubs(note: object | undefined): NoteSubs {
  const pick = <T,>(o: unknown, ok: (v: unknown) => v is T) =>
    Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([, v]) => ok(v))) as Record<string, T>;
  const bool = (v: unknown): v is boolean => typeof v === 'boolean';
  const snip = (v: unknown): v is string | false => typeof v === 'string' || v === false;
  return {
    groups: pick(getPath(note, 'typing.substitutions'), bool),
    snippets: { math: pick(getPath(note, 'snippets.math'), snip), text: pick(getPath(note, 'snippets.text'), snip) },
  };
}

/** A note's settings with its own substitutions replaced by `subs` (any left empty taken away). */
export function withNoteSubs<T extends object>(note: T | undefined, subs: NoteSubs): T {
  const out = { ...(note ?? {}) } as Record<string, unknown>;
  const typing = { ...((out.typing as object) ?? {}) } as Record<string, unknown>;
  if (Object.keys(subs.groups).length) typing.substitutions = { ...subs.groups };
  else delete typing.substitutions;
  if (Object.keys(typing).length) out.typing = typing;
  else delete out.typing;
  const sn = Object.fromEntries((['math', 'text'] as const).filter((k) => Object.keys(subs.snippets[k]).length).map((k) => [k, { ...subs.snippets[k] }]));
  if (Object.keys(sn).length) out.snippets = sn;
  else delete out.snippets;
  return out as T;
}

/** What changed in a note's own substitutions, in words: `“->”: → → off`, `Greek letters: on → same as all notes`. */
function subChanges(before: object | undefined, after: object | undefined): string[] {
  const a = noteSubs(before), b = noteSubs(after);
  const word = (v: string | boolean | undefined) => (v === undefined ? 'same as all notes' : v === true ? 'on' : v === false ? 'off' : v);
  const out: string[] = [];
  for (const id of new Set([...Object.keys(a.groups), ...Object.keys(b.groups)]))
    if (a.groups[id] !== b.groups[id]) out.push(`${SUB_GROUPS.find((g) => g.id === id)?.label ?? id}: ${word(a.groups[id])} → ${word(b.groups[id])}`);
  for (const k of ['math', 'text'] as const)
    for (const t of new Set([...Object.keys(a.snippets[k]), ...Object.keys(b.snippets[k])]))
      if (a.snippets[k][t] !== b.snippets[k][t]) out.push(`“${t}”: ${word(a.snippets[k][t])} → ${word(b.snippets[k][t])}`);
  return out;
}

/** What each of a note's settings is called (in the settings panel, and when one is undone). */
export const NOTE_LABEL: Record<NoteKey, string> = {
  numbering: 'numbering', headings: 'heading numbers', theme: 'theme', fontSize: 'text size', pageWidth: 'page width',
  'typing.latexScripts': 'superscripts & subscripts', 'typing.autoMath': 'detect math in text', 'typing.pairBrackets': 'close brackets',
  'typing.pairMarkdown': 'close markdown', highlightCode: 'code colours', 'sketch.snap': 'snap to the grid', 'sketch.join': 'snap to shapes',
  lineHeight: 'line spacing', 'fonts.prose': 'text font', 'fonts.mono': 'code font', 'fonts.heading': 'heading font', 'formulas.align': 'display formulas', 'formulas.font': 'math font', 'spacing.h1': 'space round # headings', 'spacing.h2': 'space round ## headings', 'spacing.h3': 'space round ### headings', 'spacing.p': 'space between paragraphs', 'theorems.prefix': 'before theorem numbers', 'theorems.suffix': 'after theorem numbers', 'formulas.numbers': 'formula numbers',
  'typing.listShortcuts': 'start lists as you type',
  'typing.boxShortcuts': 'start boxes as you type',
  'page.size': 'layout', 'page.landscape': 'orientation', 'page.view': 'view', 'page.columns': 'columns', 'page.indent': 'first-line indent',
  'page.titleBlock': 'title placement', 'page.titleDetails': 'under the title', 'page.breakHeadings': 'chapters start a new page', 'page.figureNumbers': 'number figures',
  'page.margins.top': 'top margin', 'page.margins.right': 'right margin', 'page.margins.bottom': 'bottom margin', 'page.margins.left': 'left margin',
  'page.header.left': 'header left', 'page.header.center': 'header middle', 'page.header.right': 'header right',
  'page.footer.left': 'footer left', 'page.footer.center': 'footer middle', 'page.footer.right': 'footer right',
  'page.firstHeader': 'header on first page', 'page.ranges': 'headers of some pages', 'page.numberStyle': 'page numbers', 'page.numberFrom': 'first page number',
  'details.author': 'author', 'details.course': 'course', 'details.instructor': 'instructor', 'details.date': 'date',
  'allow.typing': 'typing', 'allow.drawing': 'drawing', 'allow.annotations': 'annotations',
  'allow.links': 'note links', 'allow.checklists': 'checklists', 'allow.pdfpages': 'PDF slides', cites: 'citations', sourceStyle: 'sources written as', latexClass: 'LaTeX class', cdPackage: 'diagrams in LaTeX',
  'spell.lang': 'spell check',
  direction: 'text direction',
  study: 'study mode',
};

/** A PDF's margins in words: in inches, and centimetres. */
export const showMargin = (v: number) => `${v} in (${Math.round(v * 25.4) / 10} cm)`;

/** A setting's value in words: on, 17px, within headings… (undefined: a note following all notes). */
export function showSetting(key: NoteKey, v: unknown): string {
  if (v === undefined) return 'same as all notes';
  if (key === 'numbering') return v === 'heading' ? 'within headings' : 'through the note';
  if (key === 'typing.latexScripts') return v ? 'LaTeX-style' : 'end with space';
  if (key === 'lineHeight') return `${v}×`;
  if (key === 'formulas.align') return v === 'left' ? 'left-aligned' : 'centred';
  if (key === 'formulas.font') return MATH_FONT_NAME[v as MathFont] ?? String(v);
  if (key.startsWith('spacing.')) return spaceWords(String(v));
  if (key === 'formulas.numbers') return v === 'left' ? 'on the left' : 'on the right';
  if (key === 'fonts.prose' || key === 'fonts.mono') return fontName(String(v));
  if (key === 'fonts.heading') return headingFontName(String(v));
  if (key === 'page.size') return v === 'screen' ? 'pageless' : v === 'canvas' ? 'infinite canvas' : String(v);
  if (key === 'page.landscape') return v ? 'landscape' : 'portrait';
  if (key === 'page.view') return v === 'continuous' ? 'continuous' : 'separate pages';
  if (key === 'page.titleBlock') return ({ none: 'none', left: 'top left', center: 'centred', page: 'title page' } as Record<string, string>)[String(v)] ?? String(v);
  if (key === 'page.titleDetails') return String(v).split(/[\s,]+/).filter(Boolean).join(', ') || 'none';
  if (key === 'page.numberStyle') return v === 'roman' ? 'i, ii, iii' : '1, 2, 3';
  if (key === 'page.numberFrom' || key === 'page.columns') return String(v);
  if (key.startsWith('page.margins.')) return showMargin(Number(v));
  if (key === 'cites') return v === 'author-year' ? 'author and year' : 'numbers';
  if (key === 'sourceStyle') return v === 'apa' ? 'APA' : v === 'chicago' ? 'Chicago' : 'short';
  if (key === 'direction') return DIRECTION_NAMES[v as Direction] ?? String(v);
  if (key === 'spell.lang') return v === 'auto' ? 'system language' : v === 'off' ? 'off' : (SPELL_LANGS[v as keyof typeof SPELL_LANGS] ?? String(v));
  if (typeof v === 'string' && (key.startsWith('page.') || key.startsWith('details.'))) return v ? `“${v}”` : 'empty';
  if (key === 'page.ranges') return Array.isArray(v) && v.length ? `${v.length} run${v.length === 1 ? '' : 's'} of pages` : 'none';
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return typeof v === 'number' ? `${v}px` : String(v);
}

/**
 * The room a kind of paragraph can have above and below it, as the spacing settings step through
 * them (`before/after`, in lines of text; '' as the page has it): headings' and paragraphs'.
 */
export const SPACING_STEPS = { heading: ['', '0.5/0', '1/0', '1/0.5', '1.5/0.5', '2/1', '0/0'], p: ['', '0/0.25', '0/0.5', '0/1'] };
/** A spacing setting read: lines above and below (null: as the page has it, or not one). */
export function spaceOf(v: string | undefined): { before?: number; after?: number } | null {
  const m = /^\s*(\d+(?:\.\d+)?)?\s*\/\s*(\d+(?:\.\d+)?)?\s*$/.exec(v ?? '');
  if (!m || (m[1] === undefined && m[2] === undefined)) return null;
  const n = (s?: string) => (s === undefined ? undefined : Math.min(6, +s));
  return { before: n(m[1]), after: n(m[2]) };
}
/** A spacing setting in words: 1 line above, ½ below. */
export function spaceWords(v: string): string {
  const sp = spaceOf(v);
  if (!sp) return 'usual';
  const lines = (n: number) => `${n === 0.5 ? '½' : n === 0.25 ? '¼' : n === 1.5 ? '1½' : n} line${n <= 1 ? '' : 's'}`;
  if (!sp.before && !sp.after) return 'none';
  return [sp.before ? `${lines(sp.before)} above` : '', sp.after ? `${lines(sp.after)} below` : ''].filter(Boolean).join(', ');
}

/**
 * The typefaces formulas' letters and digits can be in (KaTeX draws the symbols, operators and
 * brackets in its own): KaTeX's own, Computer Modern's (''), or one bundled with notex (see
 * src/lib/fonts), or Cambria Math where it's installed.
 */
export type MathFont = '' | 'latin-modern' | 'stix' | 'fira' | 'libertinus' | 'cambria';
export const MATH_FONTS: MathFont[] = ['', 'latin-modern', 'stix', 'fira', 'libertinus', 'cambria'];
export const MATH_FONT_NAME: Record<MathFont, string> = { '': 'KaTeX', 'latin-modern': 'Latin Modern', stix: 'STIX Two', fira: 'Fira', libertinus: 'Libertinus', cambria: 'Cambria Math' };
/** Each as CSS names it (see app.css: the bundled ones under names of their own). */
export const MATH_FONT_STACK: Record<string, string | undefined> = { 'latin-modern': "'nx Latin Modern'", stix: "'nx STIX Two'", fira: "'nx Fira'", libertinus: "'nx Libertinus'", cambria: "'Cambria Math', Cambria" };

/** Fonts to choose from in settings (another one set in the config file is kept among them). */
export const FONTS = {
  prose: ['', 'Georgia, serif', '"Iowan Old Style", "Palatino Linotype", Palatino, serif', '"Times New Roman", Times, "Nimbus Roman", serif', 'system-ui, sans-serif', '"Segoe UI", Roboto, Helvetica, Arial, sans-serif', 'ui-monospace, Consolas, monospace'],
  heading: ['', 'body', 'Georgia, serif', '"Iowan Old Style", "Palatino Linotype", Palatino, serif', '"Times New Roman", Times, "Nimbus Roman", serif', 'system-ui, sans-serif'],
  mono: ['', 'ui-monospace, Consolas, monospace', '"Cascadia Code", "Cascadia Mono", Consolas, monospace', '"JetBrains Mono", "Fira Code", monospace', '"Courier New", Courier, monospace'],
};
/** A font list's first font, without quotes ('': the theme's). */
export const fontName = (f: string) => (f ? f.split(',')[0].trim().replace(/^["']|["']$/g, '') : 'theme default');
/** A heading font in words: the code font (''), the body font ('body') or the font's name. */
export const headingFontName = (f: string) => (f === 'body' ? 'body font' : f ? fontName(f) : 'code font');

/** What changed between two sets of a note's own settings, in words: `text size: 17px → same as all notes`. */
export function settingChanges(before: object | undefined, after: object | undefined): string[] {
  return [
    ...NOTE_KEYS.filter((k) => getPath(before, k) !== getPath(after, k)).map(
      (k) => `${NOTE_LABEL[k]}: ${showSetting(k, getPath(before, k))} → ${showSetting(k, getPath(after, k))}`,
    ),
    ...subChanges(before, after),
  ];
}
