import { describe, expect, it } from 'vitest';
import { allThemes, configToText, DEFAULT_CONFIG, fontName, forNote, getPath, noteSubs, parseConfig, setPath, settingChanges, showMargin, showSetting, spaceOf, themeVars, withDefaults, withNoteSubs } from './config';

describe('config', () => {
  it('fills in missing fields from defaults', () => {
    // (a config from before heading fonts)
    const c = withDefaults({ fontSize: 20, fonts: { prose: 'Georgia', mono: '' } as any });
    expect(c.fontSize).toBe(20);
    expect(c.fonts).toEqual({ prose: 'Georgia', mono: '', heading: '' });
    expect(c.pageWidth).toBe(DEFAULT_CONFIG.pageWidth);
    expect(c.snippets.math).toEqual(DEFAULT_CONFIG.snippets.math);
  });

  it('lets users replace a snippet table entirely', () => {
    const c = withDefaults({ snippets: { math: { RR: '\\mathbb{R}' } } as any });
    expect(c.snippets.math).toEqual({ RR: '\\mathbb{R}' });
    expect(c.snippets.text).toEqual(DEFAULT_CONFIG.snippets.text);
  });

  it('round-trips through its text form', () => {
    expect(parseConfig(configToText(DEFAULT_CONFIG))).toEqual(DEFAULT_CONFIG);
  });

  it('rejects malformed config', () => {
    expect(() => parseConfig('[1, 2]')).toThrow();
    expect(() => parseConfig('{ nope')).toThrow();
  });

  it('lists built-in and custom themes once each', () => {
    const c = withDefaults({ themes: { midnight: { colors: {} }, neon: { colors: {} } } });
    expect(allThemes(c)).toEqual(['midnight', 'phosphor', 'paper', 'neon']);
  });
});

describe("a note's own settings", () => {
  it('go over the settings for all notes, nested ones too, leaving the rest as it is', () => {
    const c = forNote(DEFAULT_CONFIG, { fontSize: 20, typing: { autoMath: false }, numbering: 'heading' });
    expect([c.fontSize, c.typing.autoMath, c.typing.pairBrackets, c.numbering, c.theme]).toEqual([20, false, true, 'heading', 'midnight']);
    expect(DEFAULT_CONFIG.fontSize).toBe(16);
  });
  it('only those a note can set, and only of the right type', () => {
    const c = forNote(DEFAULT_CONFIG, { css: 'body{}', fontSize: 'big', ui: { toolbar: false } });
    expect([c.css, c.fontSize, c.ui.toolbar]).toEqual(['', 16, true]);
  });
  it('set and taken away by path; an object left empty goes too', () => {
    const s = setPath({}, 'typing.autoMath', false);
    expect(s).toEqual({ typing: { autoMath: false } });
    expect(getPath(s, 'typing.autoMath')).toBe(false);
    expect(setPath(s, 'typing.autoMath', undefined)).toEqual({});
  });
});

describe("a note's own substitutions", () => {
  it('switch groups and add, change or switch off custom ones over those for all notes', () => {
    const c = forNote(DEFAULT_CONFIG, { typing: { substitutions: { greek: !DEFAULT_CONFIG.typing.substitutions.greek } }, snippets: { text: { '->': '⟶', '=>': false, '...': '…' }, math: { RR: '\mathbb{R}' } } });
    expect(c.typing.substitutions.greek).toBe(!DEFAULT_CONFIG.typing.substitutions.greek);
    expect(c.typing.substitutions.symbols).toBe(DEFAULT_CONFIG.typing.substitutions.symbols);
    expect(c.snippets.text).toEqual({ '->': '⟶', '<-': '←', '...': '…' });
    expect(c.snippets.math).toEqual({ RR: '\mathbb{R}' });
    expect(DEFAULT_CONFIG.snippets.text['=>']).toBe('⇒');
  });
  it('only values of the right type', () => {
    expect(noteSubs({ typing: { substitutions: { greek: 'yes' } }, snippets: { text: { a: 3, b: true, c: 'x' } } })).toEqual({ groups: {}, snippets: { math: {}, text: { c: 'x' } } });
  });
  it('kept beside the other settings, and taken away with nothing left behind', () => {
    const s = withNoteSubs({ fontSize: 17, typing: { autoMath: false } }, { groups: { greek: true }, snippets: { math: {}, text: { '->': false } } });
    expect(s).toEqual({ fontSize: 17, typing: { autoMath: false, substitutions: { greek: true } }, snippets: { text: { '->': false } } });
    expect(withNoteSubs(s, { groups: {}, snippets: { math: {}, text: {} } })).toEqual({ fontSize: 17, typing: { autoMath: false } });
  });
  it('say in words what changed', () => {
    expect(settingChanges({ snippets: { text: { '->': '⟶' } } }, { typing: { substitutions: { greek: true } }, snippets: { text: { '->': false } } })).toEqual([
      'greek letters: same as all notes → on',
      '“->”: ⟶ → off',
    ]);
  });
});

describe('the newer settings', () => {
  it('filled in for a config saved before them, keeping what it has', () => {
    const c = withDefaults({ ui: { toolbar: false } as any, pdf: { theme: 'midnight', paper: 'Letter' } as any, files: { recent: 20 } as any });
    expect([c.ui.toolbar, c.ui.caretBlink, c.ui.motion, c.pdf.paper, c.pdf.margin, c.files.recent, c.files.historyMinutes]).toEqual([false, true, true, 'Letter', 0.7, 20, 5]);
    expect([c.lineHeight, c.formulas.align, c.typing.listShortcuts, c.typing.takeBack, c.sketch.pressure]).toEqual([2.1, 'center', true, true, true]);
  });
  it('a note sets its own line spacing, fonts and formulas; not how PDFs are saved (chosen as one is)', () => {
    const c = forNote(DEFAULT_CONFIG, { lineHeight: 1.8, fonts: { prose: 'Georgia, serif' }, formulas: { numbers: 'left' }, pdf: { margin: 1 } } as any);
    expect([c.lineHeight, c.fonts.prose, c.fonts.mono, c.formulas.align, c.formulas.numbers, c.pdf.margin]).toEqual([1.8, 'Georgia, serif', '', 'center', 'left', 0.7]);
  });
  it('the look reaches the page as CSS variables', () => {
    const vars = Object.fromEntries(themeVars(forNote(DEFAULT_CONFIG, { lineHeight: 1.8, formulas: { align: 'left', numbers: 'left', font: 'stix' } })).vars);
    expect(vars).toMatchObject({ '--line-height': '1.8', '--display-align': 'left', '--display-indent': '4em', '--eqn-left': '0', '--math-font': "'nx STIX Two'" });
    expect(themeVars(DEFAULT_CONFIG).vars.map(([k]) => k)).not.toContain('--display-align');
    // (KaTeX's own font, or one this notex hasn't: none set)
    expect(themeVars(DEFAULT_CONFIG).vars.map(([k]) => k)).not.toContain('--math-font');
    expect(themeVars(forNote(DEFAULT_CONFIG, { formulas: { align: 'center', numbers: 'right', font: 'comic' as never } })).vars.map(([k]) => k)).not.toContain('--math-font');
    expect(showSetting('formulas.font', 'libertinus')).toBe('Libertinus');
    // (room round headings and between paragraphs: in lines of the text, as pixels)
    const sp = Object.fromEntries(themeVars(forNote(DEFAULT_CONFIG, { fontSize: 20, lineHeight: 2, spacing: { h1: '1/0.5', h2: '', h3: '0/0', p: '0/0.25' } })).vars);
    expect(sp).toMatchObject({ '--h1-before': '40px', '--h1-after': '20px', '--h3-before': '0px', '--h3-after': '0px', '--p-before': '0px', '--p-after': '10px' });
    expect(Object.keys(sp)).not.toContain('--h2-before');
    expect([showSetting('spacing.h1', '1/0.5'), showSetting('spacing.h2', ''), showSetting('spacing.h3', '0/0'), showSetting('spacing.p', '0/0.25')]).toEqual(['1 line above, ½ line below', 'usual', 'none', '¼ line below']);
    // (one written in the config file that isn't one: as usual)
    expect(spaceOf('lots')).toBeNull();
  });
  it('in words', () => {
    expect(showSetting('lineHeight', 2.2)).toBe('2.2×');
    expect(showMargin(1)).toBe('1 in (2.5 cm)');
    expect(showSetting('formulas.align', 'left')).toBe('left-aligned');
    expect(showSetting('fonts.prose', '"Iowan Old Style", serif')).toBe('Iowan Old Style');
    expect([showSetting('fonts.heading', ''), showSetting('fonts.heading', 'body'), showSetting('fonts.heading', 'Georgia, serif')]).toEqual(['code font', 'body font', 'Georgia']);
    expect(fontName('')).toBe('theme default');
  });
});

describe('settings in words', () => {
  it('say what changed in a note’s own settings, and what it follows when not set', () => {
    expect(settingChanges({ fontSize: 17, typing: { autoMath: false } }, { typing: { autoMath: true } })).toEqual(['text size: 17px → same as all notes', 'detect math in text: off → on']);
    expect(settingChanges(undefined, { numbering: 'heading' })).toEqual(['numbering: same as all notes → within headings']);
    expect(settingChanges({ theme: 'paper' }, { theme: 'paper' })).toEqual([]);
  });
});

describe('what a note allows', () => {
  it('a config or note saved before links, checklists and PDF pages allows them', () => {
    const c = withDefaults({ allow: { typing: false } } as any);
    expect(c.allow).toEqual({ typing: false, drawing: true, annotations: true, links: true, checklists: true, pdfpages: true });
    expect(forNote(DEFAULT_CONFIG, { allow: { drawing: false } }).allow.links).toBe(true);
  });

  it('a note turns links, checklists and PDF pages off for itself', () => {
    const c = forNote(DEFAULT_CONFIG, { allow: { links: false, checklists: false, pdfpages: false } });
    expect(c.allow).toMatchObject({ typing: true, links: false, checklists: false, pdfpages: false });
    expect(DEFAULT_CONFIG.allow.links).toBe(true);
  });
});

describe('heading font', () => {
  it('headings take the code font unless a note sets them in the body font or another one', () => {
    const vars = (fonts: object) => themeVars(forNote(DEFAULT_CONFIG, { fonts } as any)).vars.find(([k]) => k === '--heading-font')?.[1];
    expect(vars({})).toBeUndefined();
    expect(vars({ heading: 'body' })).toBe('var(--prose)');
    expect(vars({ heading: 'Georgia, serif' })).toBe('Georgia, serif');
  });
});

describe('templates from an older version', () => {
  it('your own become presets with their text, the ones it started with are dropped, and a preset of the same name stays', () => {
    const c = withDefaults({
      templates: { lecture: '# {{cursor}}\n\n{{date}} · #lecture\n\n## Summary\n\n', lab: '# {{cursor}}\n\nAim:\n', mine: 'other' },
      presets: { mine: { settings: { numbering: 'heading' } } },
    } as never);
    expect(c.presets.lab).toEqual({ desc: 'your template, as a preset', settings: {}, text: '# {{cursor}}\n\nAim:\n' });
    expect(c.presets.lecture).toBeUndefined();
    expect(c.presets.mine).toEqual({ settings: { numbering: 'heading' } });
    expect('templates' in c).toBe(false);
  });
});
