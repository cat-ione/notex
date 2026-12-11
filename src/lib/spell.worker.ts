// The spell checker, in a worker of its own: reading a dictionary takes a moment, and finding
// suggestions for a word longer, and neither should hold up typing. Asked by the editor's
// Spell part (editor/spell.svelte.ts); each dictionary is loaded only when it's first used.

import nspell from 'nspell';
import { rankSuggestions, type SpellLang } from './spell';

/** What the worker is asked: to load a language with extra words, which words are spelled right, suggestions for one, or to know a word from now on. */
export type SpellAsk =
  | { load: SpellLang; words: string[] }
  | { id: number; check: string[] }
  | { id: number; suggest: string }
  | { add: string };
/** What it answers: the words of a check spelled right, or a word's suggestions. */
export type SpellAnswer = { id: number; ok: boolean[] } | { id: number; list: string[] } | { failed: string };

// (each dictionary a file of its own, fetched only when asked for: not in the page's code)
const DICTS: Record<SpellLang, () => Promise<[string, string]>> = {
  'en-US': async () => Promise.all([import('/node_modules/dictionary-en/index.aff?raw'), import('/node_modules/dictionary-en/index.dic?raw')]).then(([a, d]) => [a.default, d.default]),
  'en-GB': async () => Promise.all([import('/node_modules/dictionary-en-gb/index.aff?raw'), import('/node_modules/dictionary-en-gb/index.dic?raw')]).then(([a, d]) => [a.default, d.default]),
};

let speller: ReturnType<typeof nspell> | null = null;
/** The dictionary being read: questions wait for it. */
let ready: Promise<void> = Promise.resolve();

const post = (a: SpellAnswer) => (self as unknown as Worker).postMessage(a);

self.onmessage = (e: MessageEvent<SpellAsk>) => {
  const m = e.data;
  if ('load' in m) {
    ready = DICTS[m.load]()
      .then(([aff, dic]) => {
        speller = nspell(aff, dic);
        for (const w of m.words) speller.add(w);
      })
      .catch((err) => post({ failed: String(err) }));
    return;
  }
  void ready.then(() => {
    const s = speller;
    if ('add' in m) s?.add(m.add);
    else if ('check' in m) post({ id: m.id, ok: m.check.map((w) => !s || s.correct(w)) });
    else post({ id: m.id, list: s ? rankSuggestions(m.suggest, s.suggest(m.suggest)).slice(0, 6) : [] });
  });
};
