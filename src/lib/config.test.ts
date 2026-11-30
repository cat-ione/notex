import { describe, expect, it } from 'vitest';
import { allThemes, configToText, DEFAULT_CONFIG, forNote, getPath, parseConfig, setPath, settingChanges, withDefaults } from './config';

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

describe('settings in words', () => {
  it('say what changed in a note’s own settings, and what it follows when not set', () => {
    expect(settingChanges({ fontSize: 17, typing: { autoMath: false } }, { typing: { autoMath: true } })).toEqual(['text size: 17px → same as all notes', 'detect math in text: off → on']);
    expect(settingChanges(undefined, { numbering: 'heading' })).toEqual(['numbering: same as all notes → within headings']);
    expect(settingChanges({ theme: 'paper' }, { theme: 'paper' })).toEqual([]);
  });
});
