import { describe, expect, it } from 'vitest';
import { definitions, evaluate, numberTex, valueTex } from './evaluate';

const R = String.raw;
/** An expression's value as LaTeX, with these formulas before it in the note. */
const worked = (tex: string, before: string[] = []) => {
  const r = evaluate(tex, definitions(before));
  return 'error' in r ? `error: ${r.error}` : valueTex(r.value, /\d\.\d/.test(tex));
};

describe('working a formula out', () => {
  it.each([
    ['2^{10}', '1024'],
    [R`\frac{1}{3}+\frac{1}{6}`, R`\frac{1}{2}`],
    ['0.1+0.2', '0.3'],
    [R`\sqrt{2}`, '1.414213562'],
    [R`\sin\frac{\pi}{2}`, '1'],
    ['5!', '120'],
    [R`\binom{10}{3}`, '120'],
    [R`\sum_{n=1}^{100}n`, '5050'],
    [R`\int_{0}^{1}x^{2}\,dx`, R`\frac{1}{3}`],
    [R`\int_{0}^{1}\int_{0}^{1}xy\,dx\,dy`, R`\frac{1}{4}`],
    [R`\int_{0}^{1}\int_{0}^{2}\int_{0}^{3}1\,dx\,dy\,dz`, '6'],
    [R`\int_{0}^{1}\left(\int_{0}^{y}x\,dx\right)dy`, R`\frac{1}{6}`],
    [R`\lim_{x\to 0}\frac{\sin x}{x}`, '1'],
    [R`\lim_{x\to\infty}\frac{1}{x}`, '0'],
    [R`2^{-40}`, R`9.094947018\times 10^{-13}`],
    [R`\frac{1}{0}`, R`\infty`],
  ])('%s = %s', (tex, want) => {
    expect(worked(tex)).toBe(want);
  });

  it('with what the note defines before it: values, names with subscripts, Greek letters, functions', () => {
    const before = ['a=2', 'b_1=a^{2}+1', R`\alpha:=\frac{\pi}{2}`, 'f(x)=x^{2}+a', R`g\left(x,y\right)=xy`];
    expect(worked('a+b_1', before)).toBe('7');
    expect(worked(R`\sin\alpha`, before)).toBe('1');
    expect(worked('f(3)', before)).toBe('11');
    expect(worked(R`g\left(2,f(1)\right)`, before)).toBe('6');
    // (a later one overrides an earlier; one without a value defines nothing)
    expect(worked('a', ['a=1', 'a=5'])).toBe('5');
    expect(worked('y', ['y=2x+1'])).toMatch(/^error: y has no value yet/);
  });

  it('a derivative at the value its letter has', () => {
    expect(worked(R`\frac{d}{dx}x^{3}`, ['x=2'])).toBe('12');
    expect(worked(R`\frac{d}{dx}x^{3}`)).toMatch(/needs a value for x first/);
  });

  it('matrices: sums, products, powers, the inverse, transposed, determinant, trace, rank', () => {
    const A = R`A=\begin{pmatrix}1 & 2\\ 3 & 4\end{pmatrix}`, v = R`v=\begin{pmatrix}1\\ 1\end{pmatrix}`;
    expect(worked('A+A', [A])).toBe(R`\begin{pmatrix}2 & 4 \\ 6 & 8\end{pmatrix}`);
    expect(worked('Av', [A, v])).toBe(R`\begin{pmatrix}3 \\ 7\end{pmatrix}`);
    expect(worked('A^{2}', [A])).toBe(R`\begin{pmatrix}7 & 10 \\ 15 & 22\end{pmatrix}`);
    expect(worked('A^{-1}', [A])).toBe(R`\begin{pmatrix}-2 & 1 \\ \frac{3}{2} & -\frac{1}{2}\end{pmatrix}`);
    expect(worked('A^{T}', [A])).toBe(R`\begin{pmatrix}1 & 3 \\ 2 & 4\end{pmatrix}`);
    expect(worked(R`\det A`, [A])).toBe('-2');
    expect(worked(R`\begin{vmatrix}1 & 2\\ 3 & 4\end{vmatrix}`)).toBe('-2');
    expect(worked(R`\operatorname{tr}A`, [A])).toBe('5');
    expect(worked(R`\operatorname{rank}\begin{pmatrix}1 & 2\\ 2 & 4\end{pmatrix}`)).toBe('1');
    expect(worked('2A', [A])).toBe(R`\begin{pmatrix}2 & 4 \\ 6 & 8\end{pmatrix}`);
  });

  it('vectors: the dot product, the cross product, the length', () => {
    const u = R`u=\begin{pmatrix}1\\ 0\\ 0\end{pmatrix}`, w = R`w=\begin{pmatrix}0\\ 1\\ 0\end{pmatrix}`;
    expect(worked(R`u\cdot w`, [u, w])).toBe('0');
    expect(worked(R`u\times w`, [u, w])).toBe(R`\begin{pmatrix}0 \\ 0 \\ 1\end{pmatrix}`);
    expect(worked(R`\left|\begin{pmatrix}3\\ 4\end{pmatrix}\right|`)).toBe('5');
  });

  it('says what is wrong', () => {
    const A = R`A=\begin{pmatrix}1 & 2\\ 2 & 4\end{pmatrix}`;
    expect(worked('A^{-1}', [A])).toBe('error: it has no inverse: its determinant is 0');
    expect(worked(R`A+1`, [A])).toBe('error: a matrix and a number can’t be added');
    expect(worked(R`\sin A`, [A])).toBe('error: a matrix can’t go in sin');
    expect(worked(R`\sqrt{-1}`)).toMatch(/no value/);
  });
});

describe('a value written out', () => {
  it.each([
    [42, false, '42'],
    [-0.75, false, R`-\frac{3}{4}`],
    [-0.75, true, '-0.75'],
    [Math.PI, false, '3.141592654'],
    [1e20, false, R`1\times 10^{20}`],
    [1e-16, false, '0'],
  ])('%s', (x, decimal, want) => {
    expect(numberTex(x, decimal)).toBe(want);
  });
});
