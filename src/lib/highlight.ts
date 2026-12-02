// Syntax highlighting for code blocks: each character's kind of token (keyword, string…),
// from Prism's tokenizer, so the editor can colour its own per-character spans. Prism and its
// languages are loaded the first time there's code to colour (see whenReady): most notes have
// none, and they're a good part of what the page would load first otherwise.

import type PrismNS from 'prismjs';

let Prism: typeof PrismNS | null = null;
let loading: Promise<void> | null = null;
const ready = new Set<() => void>();

/** Load Prism and its languages (each registers itself with Prism; the order matters where one builds on another). */
function load(): Promise<void> {
  return (loading ??= (async () => {
    const P = (await import('prismjs')).default;
    // (the languages find Prism as a global, as they do when loaded by a script tag)
    (globalThis as { Prism?: typeof PrismNS }).Prism = P;
    await import('prismjs/components/prism-c');
    await import('prismjs/components/prism-cpp');
    await import('prismjs/components/prism-java');
    await import('prismjs/components/prism-typescript');
    await import('prismjs/components/prism-python');
    await import('prismjs/components/prism-julia');
    await import('prismjs/components/prism-r');
    await import('prismjs/components/prism-matlab');
    await import('prismjs/components/prism-rust');
    await import('prismjs/components/prism-go');
    await import('prismjs/components/prism-haskell');
    await import('prismjs/components/prism-sql');
    await import('prismjs/components/prism-bash');
    await import('prismjs/components/prism-json');
    await import('prismjs/components/prism-latex');
    Prism = P;
    for (const f of ready) f();
  })());
}

/** Call `f` once the highlighter's loaded (code shown plain till then is coloured again). Undoes it when called. */
export function whenReady(f: () => void): () => void {
  ready.add(f);
  return () => ready.delete(f);
}

/** Load the highlighter now, if it isn't (as the page waits for nothing else). */
export const preload = (): Promise<void> => load();

/** The kinds of token that get a colour (see NotePane.svelte, `.ch[data-tk]`). */
export type Tk = 'kw' | 'str' | 'com' | 'num' | 'fn' | 'type' | 'op' | 'pun';

/** A code block's language as written after ``` → Prism's name for it. */
const LANGS: Record<string, string> = {
  py: 'python', python: 'python', python3: 'python',
  js: 'javascript', javascript: 'javascript', mjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', typescript: 'typescript', tsx: 'typescript',
  c: 'c', h: 'c', cpp: 'cpp', 'c++': 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp',
  java: 'java', rust: 'rust', rs: 'rust', go: 'go', golang: 'go',
  julia: 'julia', jl: 'julia', r: 'r', matlab: 'matlab', octave: 'matlab',
  haskell: 'haskell', hs: 'haskell', sql: 'sql',
  sh: 'bash', bash: 'bash', shell: 'bash', zsh: 'bash', console: 'bash',
  json: 'json', tex: 'latex', latex: 'latex',
};

/** Prism's token types → ours (an unlisted type takes what it's inside of). */
const KINDS: Record<string, Tk> = {
  keyword: 'kw', important: 'kw', atrule: 'kw', rule: 'kw', directive: 'kw', 'directive-hash': 'kw', macro: 'kw',
  string: 'str', char: 'str', 'template-string': 'str', 'triple-quoted-string': 'str', regex: 'str', 'attr-value': 'str', url: 'str',
  comment: 'com', prolog: 'com', doctype: 'com', cdata: 'com',
  number: 'num', boolean: 'num', constant: 'num', symbol: 'num',
  function: 'fn', 'function-definition': 'fn', decorator: 'fn', annotation: 'fn',
  'class-name': 'type', builtin: 'type', 'type-annotation': 'type', namespace: 'type',
  operator: 'op',
  punctuation: 'pun',
};

/** Whether code in this language is highlighted. */
export const knownLanguage = (lang: string) => LANGS[lang.trim().toLowerCase()] !== undefined;

const cache = new Map<string, (Tk | undefined)[]>();

/**
 * Each position of `code` (UTF-16 index): its kind of token, or undefined (plain). Nothing
 * for a language it doesn't know.
 */
export function highlight(code: string, lang: string): (Tk | undefined)[] {
  const name = LANGS[lang.trim().toLowerCase()];
  const out: (Tk | undefined)[] = new Array(code.length);
  // (not loaded yet: plain for now, coloured once it is)
  if (name && !Prism) void load();
  const grammar = name && Prism ? Prism.languages[name] : undefined;
  if (!grammar || !Prism) return out;
  const key = `${name}\u0000${code}`;
  const hit = cache.get(key);
  if (hit) return hit;
  let at = 0;
  const walk = (stream: PrismNS.TokenStream, inherited: Tk | undefined) => {
    if (typeof stream === 'string') {
      for (let i = 0; i < stream.length; i++) out[at + i] = inherited;
      at += stream.length;
      return;
    }
    if (Array.isArray(stream)) return stream.forEach((s) => walk(s, inherited));
    const aliases = Array.isArray(stream.alias) ? stream.alias : stream.alias ? [stream.alias] : [];
    const kind = KINDS[stream.type] ?? aliases.map((a) => KINDS[a]).find(Boolean) ?? inherited;
    walk(stream.content, kind);
  };
  walk(Prism.tokenize(code, grammar), undefined);
  // (a small cache: blocks are tokenized again whenever the note changes)
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  cache.set(key, out);
  return out;
}
