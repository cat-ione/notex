// Presets for new notes: what a note is laid out on and its settings (a note's own, as
// NoteSettings), and text to start with (a template's markdown: {{date}}, {{cursor}}, see
// templates.ts). Built in here; your own are kept in the settings (config.presets).

import { ALLOW_KEYS, type Config, type NotePreset } from './config';

/** A built-in preset: its name (the key it's remembered by), what it's called, and its group in the list. */
export type BuiltinPreset = NotePreset & { name: string; label: string; group: PresetGroup };
export type PresetGroup = 'notes' | 'school' | 'writing' | 'drawing';
export const GROUP_NAMES: Record<PresetGroup | 'yours', string> = { notes: 'notes', school: 'school', writing: 'papers & reports', drawing: 'drawing', yours: 'your presets' };

// (papers and reports: none of a notebook's tools, which only get in the way of writing one)
const formal = { drawing: false, annotations: false, links: false, checklists: false, pdfpages: false };
const serif = '"Iowan Old Style", "Palatino Linotype", Palatino, serif';

export const BUILTIN_PRESETS: BuiltinPreset[] = [
  // notes
  { name: 'blank', label: 'blank note', group: 'notes', desc: 'Fits the screen and scrolls down. Typing, drawing and annotations all on.', settings: {} },
  {
    name: 'lecture',
    label: 'lecture notes',
    group: 'notes',
    desc: 'Fits the screen, with a heading, today’s date and a summary to fill in. Formulas and boxes numbered within each # heading.',
    settings: { numbering: 'heading' },
    text: '# {{cursor}}\n\n{{date}} · #lecture\n\n## Summary\n\n',
  },
  {
    name: 'math',
    label: 'math notes',
    group: 'notes',
    desc: 'Numbered headings, formulas and theorems numbered within each section, display formulas at the left.',
    settings: { numbering: 'heading', headings: true, formulas: { align: 'left' } },
    text: '# {{cursor}}\n\n',
  },
  {
    name: 'meeting',
    label: 'meeting notes',
    group: 'notes',
    desc: 'Who came, the agenda, what was decided, and action items to tick off.',
    settings: {},
    text: '# {{cursor}}\n\n{{date}} · #meeting\n\n## Attendees\n\n- \n\n## Agenda\n\n- \n\n## Decisions\n\n- \n\n## Action items\n\n[ ] \n',
  },
  {
    name: 'reading',
    label: 'reading notes',
    group: 'notes',
    desc: 'Notes on a book or paper: key ideas, quotes and questions, with citations shown by author and year.',
    settings: { cites: 'author-year' },
    text: '# {{cursor}}\n\n{{date}} · #reading\n\n## Key ideas\n\n- \n\n## Quotes\n\n> \n\n## Questions\n\n- \n',
  },
  {
    name: 'journal',
    label: 'journal',
    group: 'notes',
    desc: 'A page a day on A5 paper, shown as one long page, in a serif font.',
    settings: { page: { size: 'A5', view: 'continuous', margins: { top: 0.6, right: 0.6, bottom: 0.6, left: 0.6 }, footer: { center: '' } }, fonts: { prose: serif } },
    text: '# {{date}}\n\n{{cursor}}',
  },
  // school
  {
    name: 'problemset',
    label: 'problem set',
    group: 'school',
    desc: 'Letter paper: your name, course and date at the top left, numbered problems, “page 1 of 3” at the foot.',
    settings: {
      allow: { links: false, checklists: false, pdfpages: false },
      page: { size: 'Letter', titleBlock: 'left', header: { right: '{author} · {course}' }, footer: { center: 'page {page} of {pages}' }, firstHeader: false },
    },
    text: '# {{cursor}}\n\n> [!problem]\n> \n',
  },
  {
    name: 'labreport',
    label: 'lab report',
    group: 'school',
    desc: 'A4 with a title page, numbered sections and figures, and the usual sections to fill in.',
    settings: {
      allow: formal,
      page: { size: 'A4', titleBlock: 'page', firstHeader: false, figureNumbers: true, header: { left: '{title}', right: '{date}' } },
      headings: true,
    },
    text: '# {{cursor}}\n\n## Introduction\n\n## Methods\n\n## Results\n\n## Discussion\n\n## References\n\n',
  },
  {
    name: 'exam',
    label: 'exam or quiz',
    group: 'school',
    desc: 'Letter paper with a line for a name, numbered problems, and page numbers.',
    settings: { allow: formal, page: { size: 'Letter', titleBlock: 'center', header: { left: '{course}', right: 'Name: ____________________' }, footer: { center: 'page {page} of {pages}' } } },
    text: '# {{cursor}}\n\n> [!problem]\n> \n\n> [!problem]\n> \n',
  },
  {
    name: 'cheatsheet',
    label: 'cheat sheet',
    group: 'school',
    desc: 'Letter paper on its side in three columns, small text and narrow margins: as much as fits on one sheet.',
    settings: {
      page: { size: 'Letter', landscape: true, columns: 3, margins: { top: 0.4, right: 0.4, bottom: 0.4, left: 0.4 }, footer: { center: '' }, titleBlock: 'center' },
      fontSize: 11,
      lineHeight: 1.4,
    },
    text: '# {{cursor}}\n\n',
  },
  {
    name: 'cards',
    label: 'index cards',
    group: 'school',
    desc: 'Each # heading starts a new 5 × 3 card: one question or idea a card.',
    settings: { page: { size: 'Index card', breakHeadings: true, margins: { top: 0.3, right: 0.35, bottom: 0.3, left: 0.35 }, footer: { center: '' } }, fontSize: 14, lineHeight: 1.6 },
    text: '# {{cursor}}\n\n',
  },
  // papers & reports
  {
    name: 'essay',
    label: 'essay (MLA style)',
    group: 'writing',
    desc: 'Letter paper, 1 inch margins, double spaced in a serif font. Your name, instructor, course and date at the top left, and your name and page number at the top right.',
    settings: {
      allow: formal,
      page: { size: 'Letter', titleBlock: 'left', indent: true, header: { right: '{author} {page}' }, footer: { center: '' } },
      lineHeight: 2,
      fonts: { prose: serif },
    },
    text: '# {{cursor}}\n\n',
  },
  {
    name: 'apa',
    label: 'paper (APA style)',
    group: 'writing',
    desc: 'Letter paper with a title page, double spaced, indented paragraphs, page numbers at the top right and citations by author and year.',
    settings: {
      allow: formal,
      page: { size: 'Letter', titleBlock: 'page', indent: true, header: { right: '{page}' }, footer: { center: '' } },
      lineHeight: 2,
      fonts: { prose: serif },
      cites: 'author-year',
    },
    text: '# {{cursor}}\n\n## References\n\n',
  },
  {
    name: 'article',
    label: 'article in two columns',
    group: 'writing',
    desc: 'Letter paper in two columns, the title across them, an abstract, numbered sections, and LaTeX export as IEEE’s.',
    settings: {
      allow: formal,
      page: { size: 'Letter', columns: 2, titleBlock: 'center', margins: { top: 0.75, right: 0.65, bottom: 0.75, left: 0.65 } },
      headings: true,
      fontSize: 13,
      lineHeight: 1.5,
      latexClass: 'IEEEtran',
    },
    text: '# {{cursor}}\n\n> [!abstract]\n> \n\n## Introduction\n\n',
  },
  {
    name: 'report',
    label: 'report or thesis',
    group: 'writing',
    desc: 'A4 with a title page and contents, each chapter on a new page, numbered sections, and the chapter at the top of each page.',
    settings: {
      allow: formal,
      page: { size: 'A4', titleBlock: 'page', breakHeadings: true, firstHeader: false, header: { right: '{section}' }, footer: { center: '{page}' } },
      headings: true,
      numbering: 'heading',
      latexClass: 'report',
    },
    text: '# {{cursor}}\n\n[toc]\n\n# Introduction\n\n',
  },
  // drawing
  {
    name: 'whiteboard',
    label: 'whiteboard',
    group: 'drawing',
    desc: 'An endless canvas to draw on in every direction, no typing.',
    settings: { page: { size: 'canvas' }, allow: { typing: false, annotations: false } },
  },
  {
    name: 'sketchbook',
    label: 'sketchbook',
    group: 'drawing',
    desc: 'A4 sheets to draw on with the pen. Typing is off.',
    settings: { page: { size: 'A4', footer: { center: '' } }, allow: { typing: false, annotations: false } },
  },
  {
    name: 'canvas',
    label: 'canvas with text',
    group: 'drawing',
    desc: 'An endless canvas: type in the middle, and draw and diagram all round it.',
    settings: { page: { size: 'canvas' } },
  },
];

/** A preset by name: your own first, then the built-in ones (null: none). */
export function presetOf(c: Pick<Config, 'presets'>, name: string): (NotePreset & { label: string; builtin: boolean }) | null {
  const own = c.presets[name];
  if (own && typeof own === 'object') return { ...own, settings: own.settings ?? {}, label: name, builtin: false };
  const b = BUILTIN_PRESETS.find((p) => p.name === name);
  return b ? { ...b, builtin: true } : null;
}

/** Every preset, in the order listed: the built-in ones by group, then your own. */
export function allPresets(c: Pick<Config, 'presets'>): { name: string; label: string; desc: string; group: PresetGroup | 'yours'; builtin: boolean }[] {
  return [
    ...BUILTIN_PRESETS.map((p) => ({ name: p.name, label: p.label, desc: p.desc ?? '', group: p.group, builtin: true })),
    ...Object.entries(c.presets).map(([name, p]) => ({ name, label: name, desc: p?.desc ?? '', group: 'yours' as const, builtin: false })),
  ];
}

/** A deep copy of plain settings (they're JSON). */
export const copySettings = <T,>(s: T): T => JSON.parse(JSON.stringify(s ?? {}));

/** A note's setup in a few words: “Letter, landscape, 3 columns · no typing”. */
export function describeSetup(c: Config): string {
  const p = c.page;
  const parts: string[] = [];
  if (p.size === 'screen') parts.push('fits the screen');
  else if (p.size === 'canvas') parts.push('endless canvas');
  else {
    parts.push(`${p.size}${p.landscape ? ', landscape' : ''}${p.view === 'continuous' && p.columns <= 1 ? ', one long page' : ''}`);
    if (p.columns > 1) parts.push(`${p.columns} columns`);
    if (p.titleBlock === 'page') parts.push('title page');
    if (p.breakHeadings) parts.push('chapters on new pages');
  }
  if (p.titleBlock === 'left' || p.titleBlock === 'center') parts.push('title block');
  if (p.indent) parts.push('indented paragraphs');
  // (the first two that are off by name, the rest counted)
  const off = ALLOW_KEYS.filter((a) => !c.allow[a.key]).map((a) => a.label);
  if (off.length) parts.push(`no ${off.slice(0, 2).join(' or ')}${off.length > 2 ? `, and ${off.length - 2} more off` : ''}`);
  return parts.join(' · ');
}
