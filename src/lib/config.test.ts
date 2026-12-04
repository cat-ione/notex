import { describe, expect, it } from 'vitest';
import { allThemes, configToText, DEFAULT_CONFIG, fontName, forNote, getPath, noteSubs, parseConfig, setPath, settingChanges, showSetting, themeVars, withDefaults, withNoteSubs } from './config';

describe('config', () => {
  it('fills in missing fields from defaults', () => {
    const c = withDefaults({ fontSize: 20, fonts: { prose: 'Georgia', mono: '' } });
    expect(c.fontSize).toBe(20);
    expect(c.fonts.prose).toBe('Georgia');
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
    expect([c.ui.toolbar, c.ui.caretBlink, c.ui.animations, c.pdf.paper, c.pdf.margin, c.files.recent, c.files.historyMinutes]).toEqual([false, true, 'normal', 'Letter', 0.7, 20, 5]);
    expect([c.lineHeight, c.formulas.align, c.typing.listShortcuts, c.typing.takeBack, c.sketch.pressure]).toEqual([2.1, 'center', true, true, true]);
  });
  it('animations once switched off (motion: false) are none, and on are normal', () => {
    expect(withDefaults({ ui: { motion: false } as any }).ui.animations).toBe('none');
    expect(withDefaults({ ui: { motion: true } as any }).ui.animations).toBe('normal');
    expect(withDefaults({ ui: { animations: 'extra' } as any }).ui.animations).toBe('extra');
    expect(withDefaults({ ui: { animations: 'lots' } as any }).ui.animations).toBe('normal');
    expect('motion' in withDefaults({ ui: { motion: false } as any }).ui).toBe(false);
  });
  it('a note sets its own line spacing, fonts, formulas and PDF margins', () => {
    const c = forNote(DEFAULT_CONFIG, { lineHeight: 1.8, fonts: { prose: 'Georgia, serif' }, formulas: { numbers: 'left' }, pdf: { margin: 1 } });
    expect([c.lineHeight, c.fonts.prose, c.fonts.mono, c.formulas.align, c.formulas.numbers, c.pdf.margin]).toEqual([1.8, 'Georgia, serif', '', 'center', 'left', 1]);
  });
  it('the look reaches the page as CSS variables', () => {
    const vars = Object.fromEntries(themeVars(forNote(DEFAULT_CONFIG, { lineHeight: 1.8, formulas: { align: 'left', numbers: 'left' } })).vars);
    expect(vars).toMatchObject({ '--line-height': '1.8', '--display-align': 'left', '--display-indent': '4em', '--eqn-left': '0' });
    expect(themeVars(DEFAULT_CONFIG).vars.map(([k]) => k)).not.toContain('--display-align');
  });
  it('in words', () => {
    expect(showSetting('lineHeight', 2.2)).toBe('2.2×');
    expect(showSetting('pdf.margin', 1)).toBe('1 in (2.5 cm)');
    expect(showSetting('formulas.align', 'left')).toBe('at the left');
    expect(showSetting('fonts.prose', '"Iowan Old Style", serif')).toBe('Iowan Old Style');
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
