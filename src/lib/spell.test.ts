import { describe, expect, it } from 'vitest';
import nspell from 'nspell';
import usAff from '/node_modules/dictionary-en/index.aff?raw';
import usDic from '/node_modules/dictionary-en/index.dic?raw';
import gbAff from '/node_modules/dictionary-en-gb/index.aff?raw';
import gbDic from '/node_modules/dictionary-en-gb/index.dic?raw';
import { MATH_WORDS, rankSuggestions, slipDistance, spellLangOf, spellWords, systemSpellLang } from './spell';
import { charWith, chars, math, type Item } from './model';

const words = (items: Item[]) => spellWords(items).map((w) => w.w);
const text = (s: string) => chars(s);

describe('the words of a paragraph that are checked', () => {
  it('words of letters, with apostrophes between letters', () => {
    expect(words(text("Teh students' proof doesn’t work."))).toEqual(['Teh', 'students', 'proof', "doesn't", 'work']);
  });
  it('words in another script are left out (an English dictionary has none of them)', () => {
    expect(words(text('the משפט of Fermat, نظرية and the λόγος'))).toEqual(['the', 'of', 'Fermat', 'and', 'the']);
  });
  it('a single letter, a word touching a digit and an abbreviation are left out', () => {
    expect(words(text('let x be 2nd in NASA and x2 iPhone ok'))).toEqual(['let', 'be', 'in', 'and', 'ok']);
  });
  it('a word touching a formula is left out, one after a space is not', () => {
    const items: Item[] = [...text('the '), math(), ...text('th term '), math(), ...text(' grows')];
    expect(words(items)).toEqual(['the', 'term', 'grows']);
  });
  it('code, links, citations and markdown markers are left out', () => {
    const items = [...text('see '), ...text('fooo').map((c) => charWith(c, { c: true })), ...text(' and '), ...text('linkk').map((c) => charWith(c, { l: true })), ...text(' '), ...text('**').map((c) => charWith(c, { m: true })), ...text('bold')];
    expect(words(items)).toEqual(['see', 'and', 'bold']);
  });
  it('a tag, a command and a citation key are left out', () => {
    expect(words(text('#lecture \\frac @rudin note'))).toEqual(['note']);
  });
  it('a file’s extension is left out', () => {
    expect(words(text('open notes.ntx or a .md file'))).toEqual(['open', 'notes', 'or', 'file']);
  });
  it('each word says where it is', () => {
    expect(spellWords(text('ab cd'))).toEqual([{ s: 0, e: 2, w: 'ab' }, { s: 3, e: 5, w: 'cd' }]);
  });
});

describe('the language', () => {
  it('the system’s English, US or UK, and none for another language', () => {
    expect(systemSpellLang('en-US')).toBe('en-US');
    expect(systemSpellLang('en-GB')).toBe('en-GB');
    expect(systemSpellLang('en-AU')).toBe('en-GB');
    expect(systemSpellLang('en-CA')).toBe('en-US');
    expect(systemSpellLang('de-DE')).toBeNull();
  });
  it('a language set wins over the system’s, and off is off', () => {
    expect(spellLangOf('en-GB', 'en-US')).toBe('en-GB');
    expect(spellLangOf('auto', 'fr-FR')).toBeNull();
    expect(spellLangOf('off', 'en-US')).toBeNull();
  });
});

describe('ranking suggestions', () => {
  it('two letters swapped is a smaller slip than one wrong', () => {
    expect(slipDistance('teh', 'the')).toBe(0.5);
    expect(slipDistance('teh', 'ten')).toBe(1);
    expect(slipDistance('wich', 'which')).toBe(1);
  });
  it('a word before a name or an abbreviation, the same first letter first', () => {
    expect(rankSuggestions('teh', ['NEH', 'Ted', 'ten', 'eh', 'the'])).toEqual(['the', 'ten', 'eh', 'Ted', 'NEH']);
  });
});

describe('the dictionaries', () => {
  const load = (aff: string, dic: string) => {
    const s = nspell(aff, dic);
    for (const w of MATH_WORDS) s.add(w);
    return s;
  };
  const us = load(usAff, usDic), gb = load(gbAff, gbDic);
  it('know the words of mathematics, capitalized at a sentence’s start too', () => {
    for (const w of ['homomorphism', 'Homomorphism', 'surjective', 'integrable', 'eigenspaces', 'Lipschitz', 'theorem', 'lemmas', 'Riemann']) {
      expect(us.correct(w), w).toBe(true);
      expect(gb.correct(w), w).toBe(true);
    }
  });
  it('find the mistakes in a sentence, and suggest the word meant', () => {
    const wrong = words(text('Teh theorm follows from the lemma')).filter((w) => !us.correct(w));
    expect(wrong).toEqual(['Teh', 'theorm']);
    expect(us.suggest('theorm')).toContain('theorem');
  });
  it('the likeliest word comes first among the suggestions', () => {
    const first = (w: string) => rankSuggestions(w, us.suggest(w))[0];
    expect(first('teh')).toBe('the');
    expect(first('Teh')).toBe('The');
    expect(first('hte')).toBe('the');
    expect(first('adn')).toBe('and');
    expect(first('thier')).toBe('their');
    expect(first('recieve')).toBe('receive');
  });
  it('each spell as its country does', () => {
    expect([us.correct('colour'), gb.correct('colour')]).toEqual([false, true]);
    expect([us.correct('color'), gb.correct('color')]).toEqual([true, false]);
  });
});
