// User configuration: themes, sizes, fonts, snippets and custom CSS.
//
// Desktop: <app config dir>/config.json (written with defaults on first run so
// there is something to edit). Browser: localStorage.

import { DEFAULT_RINGS, type RingContext } from './sketch/ring';
import { DEFAULT_TEMPLATES } from './templates';
import { isDesktop } from './files';
import { SUB_DEFAULTS, SUB_GROUPS } from './math/defs';
import { onMotionChange, system } from './motion.svelte';

export type ThemeDef = { base?: string; colors: Record<string, string> };

export type Config = {
  /** A built-in theme (midnight, phosphor, paper) or one defined under `themes`. */
  theme: string;
  fontSize: number;
  pageWidth: number;
  /** The space a line of text takes, as a multiple of the text size. */
  lineHeight: number;
  /** The fonts for prose and for code (a CSS font list; empty: the theme's). */
  fonts: { prose: string; mono: string };
  /** Display formulas: centred or at the left (indented), and their numbers at the right or the left. */
  formulas: { align: 'center' | 'left'; numbers: 'right' | 'left' };
  /**
   * Your own substitutions, made as you type their trigger (they win over the built-in ones).
   * math: trigger → LaTeX (`#` marks where the caret goes).
   * text: trigger → replacement text (may contain $math$).
   */
  snippets: { math: Record<string, string>; text: Record<string, string> };
  /** Custom themes: CSS variable overrides on top of a built-in base theme. */
  themes: Record<string, ThemeDef>;
  /** Templates for new notes, by name: markdown, {{date}} today's date, {{cursor}} where the caret starts (see templates.ts). */
  templates: Record<string, string>;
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
    /** Backspace right after a substitution (or x^2 made math) puts back what was typed. */
    takeBack: boolean;
    /** Built-in math substitutions, by group (see SUB_GROUPS): `alpha` → α only if `greek` is on. */
    substitutions: Record<string, boolean>;
  };
  /** PDFs and printing: the theme the page is printed in, the paper size, and the margin round the text (inches). */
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
   * The bars around the page: the toolbar (and whether it fades while you type) and the status
   * bar; and whether focus mode (ctrl+shift+f) fades the paragraphs but the one being typed in.
   * `animations`: how much moves (see Animations).
   */
  ui: { toolbar: boolean; fadeToolbar: boolean; statusBar: boolean; focusFade: boolean; screenReader: boolean; caretBlink: boolean; animations: Animations };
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
   */
  sketch: {
    penDraws: boolean; touch: 'auto' | 'draw' | 'scroll'; scratch: boolean; straighten: boolean; pressure: boolean; fingerTaps: boolean; eraserTaps: boolean;
    snap: boolean; join: boolean; ring: Record<RingContext, string[]>;
  };
  /**
   * Notes kept: a past version saved every `historyMinutes` while editing, deleted notes kept
   * `keepDeletedDays`, and how many notes the recent list holds.
   */
  files: { historyMinutes: number; keepDeletedDays: number; recent: number };
  /**
   * Numbers: formulas and numbered boxes counted `through` the note or again within each #
   * heading (`heading`: (2.5), Theorem 2.3); `headings`: headings numbered, 1 and 1.1.
   */
  numbering: 'through' | 'heading';
  headings: boolean;
};

/**
 * How much moves: `none` (everything appears at once), `subtle` (short fades, nothing springs),
 * `normal`, or `extra` (normal's look with more small touches: highlights glide, letters rise in as typed).
 */
export type Animations = 'none' | 'subtle' | 'normal' | 'extra';
export const ANIMATIONS: Animations[] = ['none', 'subtle', 'normal', 'extra'];

export type Paper = 'A4' | 'Letter';
/** Paper sizes and the margin around the text, in inches. */
export const PAPERS: Record<Paper, { w: number; h: number }> = { A4: { w: 8.27, h: 11.69 }, Letter: { w: 8.5, h: 11 } };
export const PAPER_MARGIN = 0.7;

export const BUILTIN_THEMES = ['midnight', 'phosphor', 'paper'];

export const DEFAULT_CONFIG: Config = {
  theme: 'midnight',
  fontSize: 16,
  pageWidth: 820,
  lineHeight: 2.1,
  fonts: { prose: '', mono: '' },
  formulas: { align: 'center', numbers: 'right' },
  snippets: {
    math: {},
    text: {
      '->': '→',
      '=>': '⇒',
      '<-': '←',
    },
  },
  templates: { ...DEFAULT_TEMPLATES },
  themes: {
    ember: {
      base: 'midnight',
      colors: { accent: '#ff9e64', caret: '#ff9e64', 'mode-text': '#ff9e64', arrow: '#7dcfff', 'hint-bg': '#7dcfff' },
    },
  },
  css: '',
  tips: true,
  typing: { latexScripts: true, autoMath: true, pairBrackets: true, pairMarkdown: true, listShortcuts: true, takeBack: true, substitutions: { ...SUB_DEFAULTS } },
  pdf: { theme: 'paper', paper: 'A4', margin: PAPER_MARGIN },
  ui: { toolbar: true, fadeToolbar: true, statusBar: true, focusFade: true, screenReader: false, caretBlink: true, animations: 'normal' },
  highlightCode: true,
  rememberCommands: true,
  suggestNotes: true,
  suggestSources: true,
  files: { historyMinutes: 5, keepDeletedDays: 30, recent: 10 },
  sketch: { penDraws: true, touch: 'auto', scratch: true, straighten: true, pressure: true, fingerTaps: true, eraserTaps: true, snap: false, join: true, ring: { tools: [...DEFAULT_RINGS.tools], graph: [...DEFAULT_RINGS.graph], selection: [...DEFAULT_RINGS.selection] } },
  numbering: 'through',
  headings: false,
};

const LOCAL_KEY = 'notex.config';

/** Fill in anything missing from a (possibly partial or old) user config. */
export function withDefaults(user: Partial<Config> | null | undefined): Config {
  const u = user ?? {};
  return {
    ...DEFAULT_CONFIG,
    ...u,
    fonts: { ...DEFAULT_CONFIG.fonts, ...(u.fonts ?? {}) },
    formulas: { ...DEFAULT_CONFIG.formulas, ...(u.formulas ?? {}) },
    files: { ...DEFAULT_CONFIG.files, ...(u.files ?? {}) },
    snippets: {
      math: oldDefaults(u.snippets?.math) ? {} : (u.snippets?.math ?? DEFAULT_CONFIG.snippets.math),
      text: u.snippets?.text ?? DEFAULT_CONFIG.snippets.text,
    },
    themes: u.themes ?? DEFAULT_CONFIG.themes,
    templates: u.templates ?? DEFAULT_CONFIG.templates,
    typing: {
      ...DEFAULT_CONFIG.typing,
      ...(u.typing ?? {}),
      substitutions: { ...SUB_DEFAULTS, ...(u.typing?.substitutions ?? {}) },
    },
    pdf: { ...DEFAULT_CONFIG.pdf, ...(u.pdf ?? {}) },
    ui: uiWithDefaults(u.ui),
    sketch: { ...DEFAULT_CONFIG.sketch, ...(u.sketch ?? {}) },
  };
}

/** The bars and such, with "animations" (once on or off, as `motion`) one of the levels. */
function uiWithDefaults(ui: Partial<Config['ui']> & { motion?: boolean } = {}): Config['ui'] {
  const { motion, ...rest } = ui;
  const out = { ...DEFAULT_CONFIG.ui, ...rest };
  if (!ANIMATIONS.includes(rest.animations as Animations)) out.animations = motion === false ? 'none' : DEFAULT_CONFIG.ui.animations;
  return out;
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

/** Apply the visual parts of a config to the document. */
/** A theme's built-in base (a custom one's own), and the variables these settings set. */
export function themeVars(c: Config): { base: string; vars: [string, string][] } {
  const custom = c.themes[c.theme];
  const base = BUILTIN_THEMES.includes(c.theme) ? c.theme : (custom?.base ?? 'midnight');
  const vars: [string, string][] = [['--font-size', `${c.fontSize}px`], ['--page-width', `${c.pageWidth}px`], ['--line-height', String(c.lineHeight)]];
  // (at the left, indented: past the numbers when they're at the left too)
  if (c.formulas.align === 'left') vars.push(['--display-align', 'left'], ['--display-indent', c.formulas.numbers === 'left' ? '4em' : '2em']);
  if (c.formulas.numbers === 'left') vars.push(['--eqn-left', '0'], ['--eqn-right', 'auto']);
  if (c.fonts.prose) vars.push(['--prose', c.fonts.prose]);
  if (c.fonts.mono) vars.push(['--mono', c.fonts.mono]);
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

export function applyConfig(c: Config, extraCss = '') {
  const root = document.documentElement;
  const { base, vars: pairs } = themeVars(c);
  root.dataset.theme = base;
  setAnimations(c.ui.animations);
  const vars = pairs.map(([k, v]) => `${k}: ${v};`);

  let el = document.getElementById('nx-user-style') as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = 'nx-user-style';
    document.head.appendChild(el);
  }
  // `html:root[data-theme]` outranks the built-in `[data-theme=…]` rules.
  el.textContent = `html:root[data-theme] { ${vars.join(' ')} }\n${c.css}\n${extraCss}`;
}

/**
 * How much moves ("animations" in settings): `html[data-anim]` for the CSS (motion.css), and
 * Svelte's transitions, which run through Element.animate, made shorter or longer there (rather
 * than at each of the many places that use one). None: CSS transitions go at once too (a
 * blinking caret isn't one of these).
 */
let speed = 1;
let level: Animations = 'normal';
let animate: typeof Element.prototype.animate | undefined;
/** The time a transition takes at each level, as a multiple of its own. */
const SPEED: Record<Animations, number> = { none: 0, subtle: 0.6, normal: 1, extra: 1 };
export const animations = () => level;
/** The level in effect: the one set, or none when the system asks for less motion. */
export const animationsNow = (a: Animations): Animations => (system.lessMotion ? 'none' : a);
let chosen: Animations = 'normal';
onMotionChange(() => setAnimations(chosen));
function setAnimations(set: Animations) {
  chosen = set;
  const a = animationsNow(set);
  level = a;
  speed = SPEED[a] ?? 1;
  document.documentElement.dataset.anim = a;
  document.documentElement.classList.toggle('nx-still', a === 'none');
  if (speed === 1 || animate) return;
  animate = Element.prototype.animate;
  const own = animate;
  Element.prototype.animate = function (keys, opts) {
    if (speed !== 1 && opts !== undefined) {
      const scale = (n: unknown) => (typeof n === 'number' ? n * speed : n);
      opts = typeof opts === 'number' ? opts * speed : { ...opts, duration: scale(opts.duration) as number, delay: scale(opts.delay ?? 0) as number };
    }
    return own.call(this, keys, opts);
  };
}

export const allThemes =(c: Config) => [...BUILTIN_THEMES, ...Object.keys(c.themes).filter((t) => !BUILTIN_THEMES.includes(t))];

// ── a note's own settings: some of the above, set for one note over what's set for all ──

/** The settings a note can set for itself (dotted paths into Config). */
export const NOTE_KEYS = [
  'numbering', 'headings', 'theme', 'fontSize', 'pageWidth', 'lineHeight', 'fonts.prose', 'fonts.mono', 'formulas.align', 'formulas.numbers',
  'typing.latexScripts', 'typing.autoMath', 'typing.pairBrackets', 'typing.pairMarkdown', 'typing.listShortcuts', 'highlightCode',
  'sketch.snap', 'sketch.join', 'pdf.theme', 'pdf.paper', 'pdf.margin',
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
  'typing.pairMarkdown': 'close markdown', highlightCode: 'code colours', 'sketch.snap': 'snap to the grid', 'sketch.join': 'snap to shapes', 'pdf.theme': 'PDF theme', 'pdf.paper': 'PDF paper',
  lineHeight: 'line spacing', 'fonts.prose': 'text font', 'fonts.mono': 'code font', 'formulas.align': 'display formulas', 'formulas.numbers': 'formula numbers',
  'typing.listShortcuts': 'start lists as you type', 'pdf.margin': 'PDF margins',
};

/** A setting's value in words: on, 17px, within headings… (undefined: a note following all notes). */
export function showSetting(key: NoteKey, v: unknown): string {
  if (v === undefined) return 'same as all notes';
  if (key === 'numbering') return v === 'heading' ? 'within headings' : 'through the note';
  if (key === 'typing.latexScripts') return v ? 'LaTeX-style' : 'end with space';
  if (key === 'lineHeight') return `${v}×`;
  if (key === 'pdf.margin') return `${v} in (${Math.round(Number(v) * 25.4) / 10} cm)`;
  if (key === 'formulas.align') return v === 'left' ? 'at the left' : 'centred';
  if (key === 'formulas.numbers') return v === 'left' ? 'at the left' : 'at the right';
  if (key === 'fonts.prose' || key === 'fonts.mono') return fontName(String(v));
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return typeof v === 'number' ? `${v}px` : String(v);
}

/** Fonts to choose from in settings (another one set in the config file is kept among them). */
export const FONTS = {
  prose: ['', 'Georgia, serif', '"Iowan Old Style", "Palatino Linotype", Palatino, serif', 'system-ui, sans-serif', '"Segoe UI", Roboto, Helvetica, Arial, sans-serif', 'ui-monospace, Consolas, monospace'],
  mono: ['', 'ui-monospace, Consolas, monospace', '"Cascadia Code", "Cascadia Mono", Consolas, monospace', '"JetBrains Mono", "Fira Code", monospace', '"Courier New", Courier, monospace'],
};
/** A font list's first font, without quotes ('': the theme's). */
export const fontName = (f: string) => (f ? f.split(',')[0].trim().replace(/^["']|["']$/g, '') : 'theme default');

/** What changed between two sets of a note's own settings, in words: `text size: 17px → same as all notes`. */
export function settingChanges(before: object | undefined, after: object | undefined): string[] {
  return [
    ...NOTE_KEYS.filter((k) => getPath(before, k) !== getPath(after, k)).map(
      (k) => `${NOTE_LABEL[k]}: ${showSetting(k, getPath(before, k))} → ${showSetting(k, getPath(after, k))}`,
    ),
    ...subChanges(before, after),
  ];
}
