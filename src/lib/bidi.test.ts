import { describe, expect, it } from 'vitest';
import { firstStrong, itemDirs, strongDir } from './bidi';
import { chars, math, sym } from './model';

describe('which way text runs', () => {
  it('a letter runs its script’s way; digits, spaces and punctuation have no way of their own', () => {
    expect(['a', 'é', 'ש', 'ب', 'ܐ', 'Ω', '中'].map(strongDir)).toEqual(['ltr', 'ltr', 'rtl', 'rtl', 'rtl', 'ltr', 'ltr']);
    expect(['1', '٣', ' ', '.', '(', '#'].map(strongDir)).toEqual([null, null, null, null, null, null]);
  });

  it('a paragraph runs the way of its first letter, past markers, digits and formulas', () => {
    expect(firstStrong(chars('# 1. שלום world'))).toBe('rtl');
    expect(firstStrong(chars('Hello שלום'))).toBe('ltr');
    expect(firstStrong([math([sym('x')]), ...chars(' = مرحبا')])).toBe('rtl');
    expect(firstStrong(chars('12 + 3'))).toBeNull();
    expect(firstStrong([])).toBeNull();
  });

  it('each character runs its own way, digits left to right, and spaces the way of the letters round them', () => {
    const dirs = (s: string, base: 'ltr' | 'rtl') => itemDirs(chars(s), base).map((d) => (d === 'rtl' ? 'r' : 'l')).join('');
    // (a space between Hebrew words: right to left; between an English word and a Hebrew one, the paragraph's way)
    expect(dirs('אב גד', 'rtl')).toBe('rrrrr');
    expect(dirs('אב cd', 'rtl')).toBe('rrrll');
    expect(dirs('ab גד', 'ltr')).toBe('lllrr');
    expect(dirs('אב 12', 'rtl')).toBe('rrrll');
    // (at the ends, with a letter on one side only: the paragraph's way)
    expect(dirs('אב.', 'ltr')).toBe('rrl');
    expect(dirs('.אב', 'rtl')).toBe('rrr');
  });
});
