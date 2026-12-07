import { describe, expect, it } from 'vitest';
import { endsInOperator, mathStart } from './automath';
import { parseLatex } from './parse';

const known = (w: string) => ['sin', 'cos', 'log', 'pi', 'theta', 'in'].includes(w);
/** The math a formula made at the end of `line` takes in: from the start of its last word, or after a `)`. */
function formula(line: string): string {
  if (line.endsWith(')')) return line.slice(mathStart(line, line.length, known, true));
  let s = line.length;
  while (s > 0 && /[A-Za-z0-9]/.test(line[s - 1])) s--;
  return line.slice(mathStart(line, s, known));
}

describe('auto-math takes in the math before the word', () => {
  it.each([
    ['f(x) = x', 'f(x) = x'],
    ['Let f(x) = x', 'f(x) = x'],
    ['we have a + b = c', 'a + b = c'],
    ['then 2x + 3y = z', '2x + 3y = z'],
    ['so f(x, y) = x', 'f(x, y) = x'],
    ['Is a = b', 'a = b'],
    ['where sin x + cos x', 'sin x + cos x'],
    ['when x ≤ y', 'x ≤ y'],
    ['and -x', '-x'],
    ['so a = -x', 'a = -x'],
    ['hence pi r', 'r'],
    ['the value x', 'x'],
    ['for all x, x', 'x'],
    ['so x = 3 and y', 'y'],
    ['the point x y', 'y'],
    ['the term in x', 'x'],
    ['the term (in x + y', 'x + y'],
    ['(see above) x', 'x'],
    ['e.g. x + y', 'x + y'],
    ['x', 'x'],
  ])('%s', (line, want) => expect(formula(line)).toBe(want));

  it.each([
    ['so (x+1)', '(x+1)'],
    ['f(x)', 'f(x)'],
    ['then a(b + c)', 'a(b + c)'],
    ['sin(theta)', 'sin(theta)'],
    ['(see Theorem 2)', ''],
    ['and so)', ''],
  ])('after a bracket: %s', (line, want) => expect(formula(line)).toBe(want));
});

describe('a formula ending in an operator has more to come', () => {
  it.each([
    ['x^2+', true],
    ['a=', true],
    ['x-', true],
    [String.raw`a\le `, true],
    ['x^2', false],
    ['x+1', false],
    ['f(x)', false],
  ])('%s', (tex, want) => {
    const row = parseLatex(tex).row;
    expect(endsInOperator(row, row.length)).toBe(want);
  });
});
