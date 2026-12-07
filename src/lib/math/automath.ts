// Auto-math in text: how much of the line a formula made by typing ^ or _ takes in. Typed
// without `$`, `f(x) = x^2` is all math, not `f(x) = ` in the text font and x² a formula.

import type { MRow } from '../model';
import { TAKES_ARG } from './defs';

/** Operators and relations, as typed in text (and as text substitutions write them). */
export const TEXT_OPS = /[=+\-*/<>≤≥≠≈±×÷·→←↔⇒⇔∈∉⊂⊆∪∩]/;

/** The symbol each of the text substitutions' characters is in a formula. */
export const MATH_OF: Record<string, string> = {
  '≤': '\\le', '≥': '\\ge', '≠': '\\ne', '≈': '\\approx', '±': '\\pm', '×': '\\times', '÷': '\\div', '·': '\\cdot',
  '→': '\\to', '←': '\\leftarrow', '↔': '\\leftrightarrow', '⇒': '\\implies', '⇔': '\\iff', '∈': '\\in', '∉': '\\notin',
  '⊂': '\\subset', '⊆': '\\subseteq', '∪': '\\cup', '∩': '\\cap', '−': '-',
};

const OPERATORS = new Set([...Object.values(MATH_OF), '\\mp', '\\cong', '\\equiv', '\\sim', '\\ast', '\\mapsto', '\\longrightarrow', '\\neq', '\\leq', '\\geq']);

/** A formula's row ends, at `off`, in an operator or relation (x^2 +): more of it to come. */
export function endsInOperator(row: MRow, off: number): boolean {
  const n = row[off - 1];
  return n?.k === 'sym' && (n.v.length === 1 ? TEXT_OPS.test(n.v) : OPERATORS.has(n.v.trim()));
}

// (everyday words, even where a formula knows them: "in" is ∈, but "the term in x^2" is prose)
const PROSE = new Set('a an and as at be by do go he if in is it me my no of oh ok on or so to up us we not sub del neg'.split(' '));

/**
 * A word a formula is written with: x, 2x, x1, n2, 10, ab, and the names a formula knows
 * (`known`: pi, sin, alpha, when their substitutions are on). Not an everyday word.
 */
function mathWord(w: string, known: (w: string) => boolean): boolean {
  if (/^\d+$/.test(w) || /^\d*[A-Za-z]\d*$/.test(w) || /^\d+[A-Za-z]{1,2}$/.test(w)) return true;
  if (PROSE.has(w.toLowerCase())) return false;
  return /^[A-Za-z]{2}$/.test(w) || known(w);
}

const ALNUM = /[A-Za-z0-9]/;

/**
 * Where a formula auto-math makes starts, back from `start` (the start of the word before the
 * ^ or _, or the caret after a `)`) over the math before it in `text` (the line, anything
 * not a character as ￼): `f(x) = ` before `x`, `(x+1)` before the caret. It stops at
 * prose (a word not like math, two words side by side), at a sentence's punctuation, a comma
 * outside brackets and a bracket never closed. Only math joined to the word by an operator
 * or brackets counts (`x y^2` stays as it is), unless `group` (a bracketed group of its own
 * is enough: `(x+1)^2`). `start` itself when there's none.
 */
export function mathStart(text: string, start: number, known: (w: string) => boolean, group = false): number {
  let i = start, best = start, depth = 0, joined = group;
  let word = false; // (the last thing taken a word: two side by side are prose)
  while (i > 0) {
    let j = i;
    while (j > 0 && text[j - 1] === ' ') j--;
    const c = text[j - 1];
    if (c === undefined) break;
    if (c === ')' || c === ']') {
      depth++;
      i = j - 1;
      word = false;
      continue;
    }
    if (c === '(' || c === '[') {
      if (!depth) break;
      depth--;
      i = j - 1;
      word = false;
      if (!depth && joined) best = i;
      continue;
    }
    if (c === ',' && depth) {
      i = j - 1;
      word = false;
      continue;
    }
    if (TEXT_OPS.test(c)) {
      // a minus sign right before what follows, at the start (-x), takes nothing else in
      const sign = c === '-' && j === i && (j === 1 || /[\s([]/.test(text[j - 2]));
      i = j - 1;
      word = false;
      if (sign && !depth) best = i;
      else if (!depth) joined = true;
      continue;
    }
    if (ALNUM.test(c)) {
      let k = j;
      while (k > 0 && ALNUM.test(text[k - 1])) k--;
      const w = text.slice(k, j);
      if (!mathWord(w, known)) break;
      // two words side by side are prose, except a function and what it takes (sin x)
      if (word && j < i && !TAKES_ARG.has(w)) break;
      i = k;
      word = true;
      if (!depth && joined) best = i;
      continue;
    }
    break;
  }
  return best;
}
