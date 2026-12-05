// Presets for new notes: what a note is laid out on and its settings (a note's own, as
// NoteSettings), and text to start with (a template's markdown: {{date}}, {{cursor}}, see
// templates.ts). Built in here; your own are kept in the settings (config.presets).

import { ALLOW_KEYS, detailsUsed, forNote, getPath, setPath, type Config, type DetailKey, type NotePreset } from './config';

/** A built-in preset: its name (the key it's remembered by), what it's called, and its group in the list. */
export type BuiltinPreset = NotePreset & { name: string; label: string; group: PresetGroup };
export type PresetGroup = 'notes' | 'school' | 'writing' | 'drawing';
export const GROUP_NAMES: Record<PresetGroup | 'yours', string> = { notes: 'notes', school: 'school', writing: 'papers & reports', drawing: 'drawing', yours: 'your presets' };

// (papers and reports: none of a notebook's tools, which only get in the way of writing one)
const formal = { drawing: false, annotations: false, links: false, checklists: false, pdfpages: false };
const serif = '"Iowan Old Style", "Palatino Linotype", Palatino, serif';
const times = '"Times New Roman", Times, "Nimbus Roman", serif';

export const BUILTIN_PRESETS: BuiltinPreset[] = [
  // notes
  { name: 'blank', label: 'note', group: 'notes', desc: 'A plain note that fills the window. All tools are available.', settings: {} },
  {
    name: 'lecture',
    label: 'lecture notes',
    group: 'notes',
    desc: 'A heading, today’s date and a summary section to start from. Equations and theorems are numbered by section.',
    settings: { numbering: 'heading' },
    text: '# {{cursor}}\n\n{{date}} · #lecture\n\n## Summary\n\n',
  },
  {
    name: 'math',
    label: 'math notes',
    group: 'notes',
    desc: 'Numbered headings, equations and theorems numbered by section, and display equations aligned left.',
    settings: { numbering: 'heading', headings: true, formulas: { align: 'left' } },
    text: '# {{cursor}}\n\n',
  },
  {
    name: 'meeting',
    label: 'meeting notes',
    group: 'notes',
    desc: 'Sections for attendees, the agenda, decisions and action items with checkboxes.',
    settings: {},
    text: '# {{cursor}}\n\n{{date}} · #meeting\n\n## Attendees\n\n- \n\n## Agenda\n\n- \n\n## Decisions\n\n- \n\n## Action items\n\n[ ] \n',
  },
  {
    name: 'reading',
    label: 'reading notes',
    group: 'notes',
    desc: 'Notes on a book or paper, with sections for key ideas, quotes and questions. Citations show the author and year.',
    settings: { cites: 'author-year' },
    text: '# {{cursor}}\n\n{{date}} · #reading\n\n## Key ideas\n\n- \n\n## Quotes\n\n> \n\n## Questions\n\n- \n',
  },
  {
    name: 'journal',
    label: 'journal',
    group: 'notes',
    desc: 'One entry a day on A5 pages, shown as a continuous page, in a serif font.',
    settings: { page: { size: 'A5', view: 'continuous', margins: { top: 0.6, right: 0.6, bottom: 0.6, left: 0.6 }, footer: { center: '' } }, fonts: { prose: serif } },
    text: '# {{date}}\n\n{{cursor}}',
  },
  // school
  {
    name: 'problemset',
    label: 'problem set',
    group: 'school',
    desc: 'Letter paper with your name, course and date at the top left, numbered problems, and “page 1 of 3” in the footer.',
    settings: {
      allow: { links: false, checklists: false, pdfpages: false },
      page: { size: 'Letter', titleBlock: 'left', titleDetails: 'author course date', header: { right: '{author} · {course}' }, footer: { center: 'page {page} of {pages}' }, firstHeader: false },
    },
    text: '# {{cursor}}\n\n> [!problem]\n> \n',
  },
  {
    name: 'labreport',
    label: 'lab report',
    group: 'school',
    desc: 'A4 paper with a title page, numbered sections and figures, and the usual sections to fill in.',
    settings: {
      allow: formal,
      page: { size: 'A4', titleBlock: 'page', titleDetails: 'author course instructor date', firstHeader: false, figureNumbers: true, header: { left: '{title}', right: '{date}' } },
      headings: true,
      fonts: { heading: 'body' },
    },
    text: '# {{cursor}}\n\n## Introduction\n\n## Methods\n\n## Results\n\n## Discussion\n\n## References\n\n',
  },
  {
    name: 'exam',
    label: 'exam',
    group: 'school',
    desc: 'Letter paper with a line for the student’s name, numbered problems and page numbers.',
    settings: {
      allow: formal,
      page: { size: 'Letter', titleBlock: 'center', titleDetails: 'date', header: { left: '{course}', right: 'Name: ____________________' }, footer: { center: 'page {page} of {pages}' } },
      fonts: { heading: 'body' },
    },
    text: '# {{cursor}}\n\n> [!problem]\n> \n\n> [!problem]\n> \n',
  },
  {
    name: 'cheatsheet',
    label: 'cheat sheet',
    group: 'school',
    desc: 'Landscape Letter paper in three columns, with small text and narrow margins to fit as much as possible on one sheet.',
    settings: {
      page: { size: 'Letter', landscape: true, columns: 3, margins: { top: 0.4, right: 0.4, bottom: 0.4, left: 0.4 }, footer: { center: '' }, titleBlock: 'center', titleDetails: '' },
      fontSize: 11,
      lineHeight: 1.4,
    },
    text: '# {{cursor}}\n\n',
  },
  {
    name: 'cards',
    label: 'index cards',
    group: 'school',
    desc: '5 × 3 inch cards. Each top-level heading starts a new card.',
    settings: { page: { size: 'Index card', breakHeadings: true, margins: { top: 0.3, right: 0.35, bottom: 0.3, left: 0.35 }, footer: { center: '' } }, fontSize: 14, lineHeight: 1.6 },
    text: '# {{cursor}}\n\n',
  },
  // papers & reports
  {
    name: 'essay',
    label: 'MLA essay',
    group: 'writing',
    desc: 'MLA format: Letter paper, 1 inch margins, double spacing and a serif font. Your name, instructor, course and date at the top left, and your name and the page number at the top right.',
    settings: {
      allow: formal,
      page: { size: 'Letter', titleBlock: 'left', titleDetails: 'author instructor course date', indent: true, header: { right: '{author} {page}' }, footer: { center: '' } },
      lineHeight: 2,
      fonts: { prose: serif, heading: 'body' },
    },
    text: '# {{cursor}}\n\n',
  },
  {
    name: 'apa',
    label: 'APA paper',
    group: 'writing',
    desc: 'APA format: Letter paper with a title page, double spacing, first-line indents, page numbers at the top right, and citations by author and year.',
    settings: {
      allow: formal,
      page: { size: 'Letter', titleBlock: 'page', titleDetails: 'author course instructor date', indent: true, header: { right: '{page}' }, footer: { center: '' } },
      lineHeight: 2,
      fonts: { prose: serif, heading: 'body' },
      cites: 'author-year',
    },
    text: '# {{cursor}}\n\n## References\n\n',
  },
  {
    name: 'article',
    label: 'IEEE paper',
    group: 'writing',
    desc: 'IEEE conference format: Letter paper in two columns, set in Times, with the title centred across both columns, an abstract and numbered sections. Exports to LaTeX with the IEEEtran class.',
    settings: {
      allow: formal,
      page: { size: 'Letter', columns: 2, titleBlock: 'center', titleDetails: 'author', margins: { top: 0.75, right: 0.625, bottom: 1, left: 0.625 }, footer: { center: '' } },
      headings: true,
      fontSize: 13,
      lineHeight: 1.4,
      fonts: { prose: times, heading: 'body' },
      latexClass: 'IEEEtran',
    },
    text: '# {{cursor}}\n\n> [!abstract]\n> \n\n## Introduction\n\n',
  },
  {
    name: 'report',
    label: 'report',
    group: 'writing',
    desc: 'A4 paper with a title page, a table of contents and numbered sections. Each chapter starts on a new page, with its name at the top of each page.',
    settings: {
      allow: formal,
      page: { size: 'A4', titleBlock: 'page', titleDetails: 'author date', breakHeadings: true, firstHeader: false, header: { right: '{section}' }, footer: { center: '{page}' } },
      headings: true,
      numbering: 'heading',
      fonts: { heading: 'body' },
      latexClass: 'report',
    },
    text: '# {{cursor}}\n\n[toc]\n\n# Introduction\n\n',
  },
  // drawing
  {
    name: 'whiteboard',
    label: 'whiteboard',
    group: 'drawing',
    desc: 'An infinite canvas to draw on in any direction. Typing is off.',
    settings: { page: { size: 'canvas' }, allow: { typing: false, annotations: false } },
  },
  {
    name: 'sketchbook',
    label: 'sketchbook',
    group: 'drawing',
    desc: 'A4 pages to draw on with a pen. Typing is off.',
    settings: { page: { size: 'A4', footer: { center: '' } }, allow: { typing: false, annotations: false } },
  },
  {
    name: 'canvas',
    label: 'canvas',
    group: 'drawing',
    desc: 'An infinite canvas with text in the middle and room to draw all around it.',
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
  if (p.size === 'screen') parts.push('pageless');
  else if (p.size === 'canvas') parts.push('infinite canvas');
  else {
    parts.push(`${p.size}${p.landscape ? ', landscape' : ''}${p.view === 'continuous' && p.columns <= 1 ? ', continuous' : ''}`);
    if (p.columns > 1) parts.push(`${p.columns} columns`);
    if (p.titleBlock === 'page') parts.push('title page');
    if (p.breakHeadings) parts.push('chapters start new pages');
  }
  if (p.titleBlock === 'left' || p.titleBlock === 'center') parts.push('title at the top');
  if (p.indent) parts.push('first-line indent');
  // (the first two that are off by name, the rest counted)
  const off = ALLOW_KEYS.filter((a) => !c.allow[a.key]).map((a) => a.label);
  if (off.length) parts.push(`${off.length > 2 ? `${off.slice(0, 2).join(', ')} and ${off.length - 2} more` : off.join(' and ')} turned off`);
  return parts.join(' · ');
}

/**
 * A preset's settings for a new note, with the details it shows filled in: those last filled
 * in for that preset (not another's), and the date as given.
 */
export function withDetails(c: Config, name: string, settings: Record<string, unknown>, date: string): Record<string, unknown> {
  const kept: Partial<Record<DetailKey, string>> = { ...(c.newNote.detailsBy?.[name] ?? {}), date };
  let s = settings;
  for (const k of detailsUsed(forNote(c, s).page)) if (kept[k] && getPath(s, `details.${k}`) === undefined) s = setPath(s, `details.${k}`, kept[k]);
  return s;
}
