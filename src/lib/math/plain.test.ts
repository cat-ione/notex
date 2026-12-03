import { describe, expect, it } from 'vitest';
import { plainMath } from './plain';
import { parseLatex } from './parse';

const R = String.raw;
const plain = (tex: string) => plainMath(parseLatex(tex).row);

describe('a formula as plain text', () => {
  it.each([
    ['x^2+1', 'x²+1'],
    [R`f(x)=x^{2}+1`, 'f(x)=x²+1'],
    ['a_n', 'aₙ'],
    [R`x_{ij}`, 'xᵢⱼ'],
    [R`e^{-x^2/2}`, 'e^(-x²/2)'],
    [R`\frac{a+b}{2}`, '(a+b)/2'],
    [R`\frac{1}{n}`, '1/n'],
    [R`\sqrt{2}`, '√2'],
    [R`\sqrt{x+1}`, '√(x+1)'],
    [R`\alpha \to \infty`, 'α→∞'],
    [R`x \in \mathbb{R}`, 'x∈ℝ'],
    [R`\int_0^1 f(x)\,dx`, '∫₀¹f(x) dx'],
    [R`\sum_{n=1}^{\infty} a_n`, '∑ₙ₌₁^∞aₙ'],
    [R`\sin x \le 1`, 'sin x≤1'],
    [R`|x|`, '|x|'],
    [R`\{1, 2\}`, '{1,2}'],
  ])('%s → %s', (tex, out) => {
    expect(plain(tex)).toBe(out);
  });
});
