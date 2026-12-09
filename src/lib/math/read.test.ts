import { describe, expect, it } from 'vitest';
import { read, relations, tokens, tupleOf, type Tok } from './read';

const R = String.raw;
const num = (v: number): Tok => ({ t: 'num', v });
const id = (v: string): Tok => ({ t: 'id', v });
const cmd = (v: string): Tok => ({ t: 'cmd', v });
const op = (v: string): Tok => ({ t: 'op', v });
/** What reading `src` says is wrong with it. */
const error = (src: string, opts?: Parameters<typeof read>[1]) => {
  try {
    read(src, opts);
  } catch (e) {
    return (e as Error).message;
  }
  return null;
};

describe('reading a formula into pieces', () => {
  it.each<[string, Tok[]]>([
    ['2e3', [num(2000)]],
    // (an e that isn't an exponent is the constant)
    ['2e', [num(2), id('e')]],
    ['1.5e-2x', [num(0.015), id('x')]],
    ['.5', [num(0.5)]],
    ['sinx', [id('sin'), id('x')]],
    // (typed as letters, asin is a times sin x)
    ['asin', [id('a'), id('sin')]],
    [R`\operatorname{sgn}(x)`, [id('sgn'), op('('), id('x'), op(')')]],
    [R`\begin{pmatrix}1&2\end{pmatrix}`, [cmd('begin:pmatrix'), num(1), op('&'), num(2), cmd('end:pmatrix')]],
    [R`x\,\quad y`, [id('x'), id('y')]],
    ['π²', [cmd('pi'), op('^'), num(2)]],
    ['x != 1', [id('x'), cmd('ne'), num(1)]],
    ['a ≤ b', [id('a'), cmd('le'), id('b')]],
  ])('%s', (src, want) => {
    expect(tokens(src)).toEqual(want);
  });

  it('a character that means nothing is an error naming it', () => {
    expect(() => tokens('x$')).toThrow('unknown symbol “$”');
  });
});

describe('a line split at its relations', () => {
  it('outside brackets only', () => {
    expect(relations(tokens('y = x^2 < (a=b)'))).toEqual({ sides: [[0, 1], [2, 5], [6, 11]], rels: ['=', '<'] });
  });

  it('commands for relations count, written as symbols', () => {
    expect(relations(tokens(R`a \le b \ne c`)).rels).toEqual(['≤', '≠']);
  });

  it('none: the whole line is one side', () => {
    expect(relations(tokens('x+1'))).toEqual({ sides: [[0, 3]], rels: [] });
  });
});

describe('a point in brackets', () => {
  it('(x, y) and \\left(1,2,3\\right) are points, each part found', () => {
    expect(tupleOf(tokens('(x, y)'))).toEqual([[1, 2], [3, 4]]);
    expect(tupleOf(tokens(R`\left(1,2,3\right)`))).toEqual([[2, 3], [4, 5], [6, 7]]);
  });

  it('one thing in brackets, or two brackets side by side, is not', () => {
    expect(tupleOf(tokens('(x)'))).toBeNull();
    expect(tupleOf(tokens('(a)(b)'))).toBeNull();
    expect(tupleOf(tokens('(a, b)c'))).toBeNull();
  });
});

describe('reading an expression', () => {
  it('writes it back as LaTeX', () => {
    expect(read('x^2').tex).toBe('x^{2}');
    expect(read('2^3^2').tex).toBe('2^{3^{2}}');
    expect(read('|x-5|').tex).toBe(R`\left|x-5\right|`);
    expect(read(R`\sqrt[3]{8}`).tex).toBe(R`\sqrt[3]{8}`);
  });

  it("knows a graph's variables, and takes an unknown letter as a parameter when told to", () => {
    expect([...read('xy').vars]).toEqual(['x', 'y']);
    expect([...read(R`r\theta`).vars]).toEqual(['r', 'theta']);
    const r = read('a x', { free: true });
    expect([...r.vars]).toEqual(['x']);
    expect([...r.params]).toEqual(['a']);
    expect(r.f({ x: 3, a: 2 })).toBe(6);
  });

  it('a letter it doesn’t know is an error, unless it may be a parameter', () => {
    expect(error('k')).toBe('unknown letter “k” (graphs use x, y, z, t, r and θ)');
    expect(error('k', { free: true })).toBeNull();
  });

  it('working out (not graphing), x is a letter like any other: it needs a value', () => {
    expect(error('x', { eval: true })).toBe('x has no value yet: give it one first (x = 2)');
  });

  it.each([
    ['x+', 'the formula is incomplete'],
    ['', 'the formula is incomplete'],
    [')', 'unexpected “)”'],
    ['(x', 'missing “)”'],
    [R`\foo x`, 'unknown command “\\foo”'],
  ])('%j is an error that says what is wrong: %s', (src, want) => {
    expect(error(src)).toBe(want);
  });
});

describe('anything typed', () => {
  /** A small seeded random number generator (mulberry32), so a failure can be run again. */
  const rng = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const PIECES = [
    'x', 'y', 'a', '2', '0', '.5', 'e', '+', '-', '*', '/', '^', '_', '(', ')', '{', '}', '[', ']', '|', ',', '!', '=', '<', '&', ' ',
    R`\frac`, R`\sqrt`, R`\sin`, R`\left(`, R`\right)`, R`\left|`, R`\right|`, R`\pi`, R`\theta`, R`\cdot`, R`\sum_{n=1}^{3}`, R`\int_0^1`, R`\,`,
    R`\begin{pmatrix}`, R`\end{pmatrix}`, R`\\`, R`\det`, R`\binom`, R`\lim_{x\to 0}`, R`\operatorname{tr}`, 'dx', '²', 'π',
  ];

  /** A random formula that makes sense (most of the time), `depth` levels deep at most. */
  const formula = (rand: () => number, depth: number): string => {
    const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
    const f = () => formula(rand, depth - 1);
    const atom = () => pick(['x', 'y', 'a', '2', '0.5', R`\pi`, 'e', R`\theta`, '3']);
    if (depth <= 0) return atom();
    const term = pick<() => string>([
      atom,
      atom,
      () => `${atom()}^{${f()}}`,
      () => `${atom()}_{${atom()}}`,
      () => R`\frac{` + f() + '}{' + f() + '}',
      () => R`\sqrt{` + f() + '}',
      () => R`\sqrt[3]{` + f() + '}',
      () => `${pick([R`\sin`, R`\cos`, R`\ln`, R`\exp`, R`\sin^{-1}`])} ${atom()}`,
      () => `(${f()})`,
      () => R`\left(` + f() + R`\right)`,
      () => R`\left|` + f() + R`\right|`,
      () => `${atom()}!`,
      () => R`\sum_{n=1}^{4}` + `{${f()}}`,
      () => R`\int_{0}^{1}` + f() + R`\,dx`,
      () => R`\binom{5}{2}`,
      () => R`\begin{pmatrix}` + `${f()}&${f()}\\\\${f()}&${f()}` + R`\end{pmatrix}`,
    ])();
    return rand() < 0.5 ? term : `${term}${pick(['+', '-', R`\cdot `, '/', ' '])}${f()}`;
  };

  it('is read, or gives an error that says why: never a crash, and never stuck', () => {
    const rand = rng(20261202);
    const start = Date.now();
    for (let n = 0; n < 3000; n++) {
      let src: string;
      if (n % 3 === 0) {
        // pieces in any order
        src = Array.from({ length: 1 + Math.floor(rand() * 12) }, () => PIECES[Math.floor(rand() * PIECES.length)]).join('');
      } else {
        // a formula that makes sense, and half the time one with a mistake in it: a piece put in, or one taken out
        src = formula(rand, 3);
        const at = Math.floor(rand() * (src.length + 1));
        if (n % 3 === 2) src = rand() < 0.5 ? src.slice(0, at) + PIECES[Math.floor(rand() * PIECES.length)] + src.slice(at) : src.slice(0, at) + src.slice(at + 1);
      }
      for (const opts of [{ free: true }, { eval: true, defs: { vals: new Map([['a', 2], ['x', 0.5], ['y', -1], ['theta', 1]]), fns: new Map() } }]) {
        let r;
        try {
          r = read(src, opts);
        } catch (e) {
          // (an Error of our own saying what's wrong: not a TypeError or a RangeError from a bug)
          expect(e, src).toBeInstanceOf(Error);
          expect((e as Error).constructor, src).toBe(Error);
          expect((e as Error).message, src).not.toBe('');
          continue;
        }
        expect(typeof r.tex, src).toBe('string');
        try {
          const v = r.f({ x: 0.5, y: -1, a: 2, t: 1, r: 1, theta: 1 });
          expect(typeof v === 'number' || v === undefined, src).toBe(true);
        } catch (e) {
          // (a mistake that only shows when it's worked out still says what's wrong)
          expect((e as Error).constructor, src).toBe(Error);
        }
      }
    }
    expect(Date.now() - start).toBeLessThan(10_000);
  });
});
