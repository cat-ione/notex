import { describe, expect, it } from 'vitest';
import { definitions } from './definitions';
import type { Value } from './read';

const R = String.raw;
/** The value `r = tex` defines, with these formulas before it in the note (undefined: none). */
const value = (tex: string, before: string[] = []): Value | undefined => definitions([...before, `r=${tex}`]).vals.get('r');
const close = (v: Value | undefined, want: number) => {
  expect(typeof v).toBe('number');
  expect(v as number).toBeCloseTo(want, 9);
};

describe('what a note defines', () => {
  it.each([
    ['2^{10}', 1024],
    [R`\frac{1}{3}+\frac{1}{6}`, 0.5],
    [R`\sqrt{2}`, Math.SQRT2],
    [R`\sin\frac{\pi}{2}`, 1],
    ['5!', 120],
    [R`\binom{10}{3}`, 120],
    [R`\sum_{n=1}^{100}n`, 5050],
    [R`\int_{0}^{1}x^{2}\,dx`, 1 / 3],
    [R`\int_{0}^{1}\int_{0}^{1}xy\,dx\,dy`, 1 / 4],
    [R`\int_{0}^{1}\int_{0}^{2}\int_{0}^{3}1\,dx\,dy\,dz`, 6],
    [R`\lim_{x\to 0}\frac{\sin x}{x}`, 1],
  ])('r = %s is %s', (tex, want) => {
    close(value(tex), want);
  });

  it('values, names with subscripts, Greek letters and functions, each using the ones before it', () => {
    const before = ['a=2', 'b_1=a^{2}+1', R`\alpha:=\frac{\pi}{2}`, 'f(x)=x^{2}+a', R`g\left(x,y\right)=xy`];
    close(value('a+b_1', before), 7);
    close(value(R`\sin\alpha`, before), 1);
    close(value('f(3)', before), 11);
    close(value(R`g\left(2,f(1)\right)`, before), 6);
    expect(definitions(before).fns.get('f')?.params).toEqual(['x']);
  });

  it('a later definition overrides an earlier; one without a value defines nothing', () => {
    close(value('a', ['a=1', 'a=5']), 5);
    expect(definitions(['y=2x+1']).vals.has('y')).toBe(false);
    expect(value(R`\sqrt{-1}`)).toBeUndefined();
  });

  it('matrices: products, the inverse, the determinant', () => {
    const A = R`A=\begin{pmatrix}1 & 2\\ 3 & 4\end{pmatrix}`, v = R`v=\begin{pmatrix}1\\ 1\end{pmatrix}`;
    expect(value('Av', [A, v])).toEqual([[3], [7]]);
    expect(value('A^{-1}', [A])).toEqual([[-2, 1], [1.5, -0.5]].map((r) => r.map((x) => expect.closeTo(x, 9))));
    close(value(R`\det A`, [A]), -2);
  });
});
