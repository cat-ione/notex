import { describe, expect, it } from 'vitest';
import { allThemes, configToText, DEFAULT_CONFIG, forNote, getPath, noteSubs, parseConfig, setPath, settingChanges, withDefaults, withNoteSubs } from './config';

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

describe('settings in words', () => {
  it('say what changed in a note’s own settings, and what it follows when not set', () => {
    expect(settingChanges({ fontSize: 17, typing: { autoMath: false } }, { typing: { autoMath: true } })).toEqual(['text size: 17px → same as all notes', 'detect math in text: off → on']);
    expect(settingChanges(undefined, { numbering: 'heading' })).toEqual(['numbering: same as all notes → within headings']);
    expect(settingChanges({ theme: 'paper' }, { theme: 'paper' })).toEqual([]);
  });
});
