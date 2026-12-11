// Spelling: the words of a block's text worth checking, the words of mathematics an ordinary
// dictionary doesn't know, and the languages there are. The checking itself is done in a
// worker (spell.worker.ts), asked by the editor's Spell part (editor/spell.svelte.ts).

import type { Item } from './model';

/** A word of a block's text: from item `s` to just before item `e`. */
export type Word = { s: number; e: number; w: string };

/** The dictionaries there are, and what each is called in the settings. */
export const SPELL_LANGS = { 'en-US': 'English (US)', 'en-GB': 'English (UK)' } as const;
export type SpellLang = keyof typeof SPELL_LANGS;
/** The setting: a language, the system's (when it's English), or off. */
export type SpellSetting = SpellLang | 'auto' | 'off';
export const SPELL_SETTINGS: SpellSetting[] = ['auto', 'en-US', 'en-GB', 'off'];

/** English as written where the system's language says (British but in the US and its neighbours), or null for another language. */
export function systemSpellLang(lang: string | undefined): SpellLang | null {
  const l = (lang ?? '').toLowerCase();
  if (!l.startsWith('en')) return null;
  return /^en-(us|ca|ph|pr|um|vi|as|gu|mp)\b/.test(l) || l === 'en' ? 'en-US' : 'en-GB';
}

/** The language a setting checks in (null: none). */
export function spellLangOf(setting: SpellSetting | undefined, system?: string): SpellLang | null {
  if (setting === 'off') return null;
  if (setting && setting in SPELL_LANGS) return setting as SpellLang;
  return systemSpellLang(system);
}

const LETTER = /^[\p{L}\p{M}]$/u;
const DIGIT = /^[\p{N}_]$/u;
const APOS = /^['’]$/;
/** A capital after a word's first letter: a name or an abbreviation rather than a word (NASA, iPhone, McDonald). */
const INNER_CAPS = /^.\p{Ll}*\p{Lu}/u;
/** A letter of another script than English's (Hebrew, Greek, Chinese…): not for an English dictionary. */
const OTHER_SCRIPT = /[^\p{Script=Latin}\p{M}']/u;

/** A character of plain text: not markdown's markers, code, a link, a citation, a footnote's mark, a cell wall or a picture. */
const plain = (it: Item | undefined): it is Item & { t: 'c' } => it?.t === 'c' && !it.m && !it.c && !it.l && !it.cn && !it.fn && !it.src && !it.cell;

/**
 * The words in `items` worth checking: letters, with apostrophes between them (don't, it’s),
 * in plain text. Left out: a single letter (a variable named in a sentence), a word touching a
 * digit, an underscore or a formula (x2, 2nd, $n$th), one with capitals after its first letter
 * (NASA, iPhone), one right after a backslash, #, @ or full stop (a command, a tag, a
 * citation key, a file's extension), and one in another script (Hebrew, Arabic, Greek…).
 */
export function spellWords(items: readonly Item[]): Word[] {
  const out: Word[] = [];
  let o = 0;
  const n = items.length;
  while (o < n) {
    const it = items[o];
    if (!plain(it) || !LETTER.test(it.ch)) {
      o++;
      continue;
    }
    const s = o;
    let w = '';
    while (o < n) {
      const c = items[o];
      if (!plain(c)) break;
      if (LETTER.test(c.ch)) w += c.ch;
      // (an apostrophe between letters is part of the word; one at its end isn't: students')
      else if (APOS.test(c.ch) && plain(items[o + 1]) && LETTER.test((items[o + 1] as { ch: string }).ch)) w += "'";
      else break;
      o++;
    }
    const before = items[s - 1], after = items[o];
    const touches = (x: Item | undefined) => !!x && (x.t === 'm' || DIGIT.test(x.ch));
    const prefixed = before?.t === 'c' && /^[\\#@.]$/.test(before.ch);
    if ([...w].length > 1 && !touches(before) && !touches(after) && !prefixed && !INNER_CAPS.test(w) && !OTHER_SCRIPT.test(w)) out.push({ s, e: o, w });
  }
  return out;
}

/**
 * Words of mathematics an ordinary dictionary doesn't have, so a lecture's notes aren't
 * underlined all over (only the ones the dictionaries don't know: the rest are there), and the
 * words of notex itself (its name, the keys).
 */
export const MATH_WORDS = `abelian adjoint adjoints antiderivative antiderivatives antisymmetric asymptote asymptotes
automorphism automorphisms bijection bijections bijective bilinear boundedness cardinality codimension codomain codomains
cofactor cofactors cohomology cokernel colinear collinear combinatorial combinatorics connectedness contrapositive coprime
decomposable diagonalizable diagonalisable diagonalize diagonalise diagonalized diagonalised diffeomorphism diffeomorphisms
differentiability dihedral distributivity eigenbasis eigenfunction eigenfunctions eigenspace eigenspaces endomorphism
endomorphisms epimorphism epimorphisms equicontinuous exponentials extremum extrema functors homeomorphic homeomorphism
homeomorphisms homomorphic homomorphism homomorphisms homotopic homotopy hyperplanes iff infimum injective integrability
integrable integrand integrands invertible isometry isometries isomorphisms lemmata maximizer maximizers metrizable
minimizer minimizers monic monoid monoids monomial monomials monomorphism monomorphisms monotonicity morphism morphisms
multilinear multiset multisets multivariable nilpotent nonnegative nonpositive nonsingular normed nullspace orthonormal
parametrization parametrizations parametrisation parametrize parametrized parametrise parametrised piecewise pointwise
polytope polytopes poset posets precalculus preimage preimages projective pushforward qed quadric quaternion quaternions
reparametrization semidefinite semigroup semigroups sesquilinear simplices simplicial subalgebra subalgebras subfield
subfields subinterval subintervals sublemma submanifold submanifolds submatrix submatrices submodule submodules subring
subrings subsequence subsequences subspaces summand summands superset supersets supremum surjection surjections surjective
topologies uncountably univariate wlog
Borel Bolzano Cayley Chebyshev Cramer Eulerian Fatou Frobenius Fubini Hölder Jacobian Kolmogorov Lipschitz Lyapunov
Minkowski Möbius Nikodym Noether Noetherian Parseval Peano Riemannian Rolle Schwarz Sobolev Sylow Tonelli Vandermonde Wronskian
notex math ctrl esc alt outdent outdents config toc`
  .split(/\s+/)
  .filter(Boolean);

/**
 * How far apart two words are, as typing slips: a letter wrong, missing or extra counts 1, and two
 * letters swapped (teh for the) half that, being the likeliest slip of all.
 */
export function slipDistance(a: string, b: string): number {
  const n = a.length, m = b.length;
  const d: number[][] = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) {
      const sub = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + sub);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 0.5);
    }
  return d[n][m];
}

/**
 * The dictionary's suggestions for `word`, likeliest first: by how few slips make one the other;
 * then a name or an abbreviation (Ted, NEH) after a word when a word was typed, and one starting
 * with the same letter first. (The checker's own order is nearly alphabetical.)
 */
export function rankSuggestions(word: string, list: readonly string[]): string[] {
  const low = word.toLowerCase();
  const typedCaps = word.length > 1 && word === word.toUpperCase();
  const typedName = word[0] !== low[0];
  const score = (s: string) => {
    let k = slipDistance(low, s.toLowerCase());
    if (!typedCaps && s.length > 1 && s === s.toUpperCase()) k += 1;
    else if (!typedName && s[0] !== s[0].toLowerCase()) k += 0.6;
    if (s[0].toLowerCase() !== low[0]) k += 0.3;
    return k;
  };
  return list
    .map((s, i) => ({ s, i, k: score(s) }))
    .sort((x, y) => x.k - y.k || x.i - y.i)
    .map((x) => x.s);
}
