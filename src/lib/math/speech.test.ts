import { describe, expect, it } from 'vitest';
import { speak } from './speech';

const R = String.raw;

describe('a formula in words', () => {
  it.each([
    ['x^{2}+1', 'x squared plus 1'],
    [R`\frac{a}{b}`, 'a over b'],
    [R`\frac{a+b}{2}`, 'the fraction a plus b, over 2, end of fraction'],
    [R`\int_{0}^{1}f(x)\,dx`, 'the integral from 0 to 1 of f ( x ) d x'],
    [R`\sqrt{x}`, 'the square root of x'],
    [R`\alpha\le\beta`, 'alpha is at most beta'],
    [R`\sum_{n=1}^{\infty}\frac{1}{n^{2}}`, 'the sum from n equals 1 to infinity of 1 over n squared'],
    [R`a_{n}`, 'a sub n'],
    [R`\begin{pmatrix}1 & 2\\ 3 & 4\end{pmatrix}`, 'the matrix: 1, 2; 3, 4, end;'],
  ])('%s: %s', (tex, want) => {
    expect(speak(tex)).toBe(want);
  });
});
