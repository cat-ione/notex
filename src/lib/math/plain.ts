// A formula as a line of plain text, the way it would be typed in a chat: x²+1, ∫₀¹ f(x)dx,
// (a+b)/2, √2. For where only text fits, like a note's title in the list of notes.

import type { MNode, MRow } from '../model';
import { CMDS, OPENERS } from './defs';

const SYMBOLS: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ',
  iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ', sigma: 'σ',
  varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  infty: '∞', to: '→', rightarrow: '→', leftarrow: '←', gets: '←', mapsto: '↦', implies: '⇒', Rightarrow: '⇒', impliedby: '⇐',
  Leftarrow: '⇐', iff: '⇔', Leftrightarrow: '⇔', leftrightarrow: '↔', longrightarrow: '⟶', uparrow: '↑', downarrow: '↓',
  le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡', cong: '≅', sim: '∼', simeq: '≃', propto: '∝',
  ll: '≪', gg: '≫', pm: '±', mp: '∓', cdot: '·', times: '×', div: '÷', ast: '∗', star: '⋆', circ: '∘', bullet: '•', oplus: '⊕', otimes: '⊗',
  in: '∈', notin: '∉', ni: '∋', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇', cup: '∪', cap: '∩', setminus: '∖',
  emptyset: '∅', varnothing: '∅', forall: '∀', exists: '∃', nexists: '∄', neg: '¬', lnot: '¬', land: '∧', wedge: '∧', lor: '∨', vee: '∨',
  partial: '∂', nabla: '∇', sum: '∑', prod: '∏', coprod: '∐', int: '∫', iint: '∬', iiint: '∭', oint: '∮', bigcup: '⋃', bigcap: '⋂',
  dots: '…', ldots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱', perp: '⊥', parallel: '∥', mid: '∣', angle: '∠', triangle: '△',
  ell: 'ℓ', hbar: 'ℏ', Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ', prime: '′', degree: '°', checkmark: '✓', square: '□', blacksquare: '■',
  langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', '{': '{', '}': '}', '%': '%', '#': '#', '&': '&',
  '$': '$', '|': '‖', ',': ' ', ';': ' ', ':': ' ', quad: ' ', qquad: ' ', ' ': ' ', '!': '',
};
const BLACKBOARD: Record<string, string> = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', P: 'ℙ', E: '𝔼', F: '𝔽', H: 'ℍ' };
const SUP: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '−': '⁻',
  '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ', k: 'ᵏ', m: 'ᵐ', x: 'ˣ', T: 'ᵀ', '′': '′', '*': '*', '∗': '*',
};
const SUB: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', '−': '₋',
  '=': '₌', '(': '₍', ')': '₎', a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ',
  s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ',
};

/** A symbol's character: \alpha is α, \sin is sin, x is x. */
function symText(v: string): string {
  if (!v.startsWith('\\')) return v;
  const name = v.slice(1).trim();
  return SYMBOLS[name] ?? name;
}

/** Raised or lowered characters, when every one of them has one (else null). */
function shifted(s: string, table: Record<string, string>): string | null {
  const out = [...s].map((c) => table[c]);
  return s && out.every(Boolean) ? out.join('') : null;
}

/** Brackets round what's more than one thing: a/(b+c), not a/b+c. */
const group = (s: string) => ([...s].length <= 1 || /^[\p{L}\p{N}.]+$/u.test(s) || /^\(.*\)$/.test(s) ? s : `(${s})`);

function script(s: string, up: boolean): string {
  if (!s) return '';
  return shifted(s, up ? SUP : SUB) ?? `${up ? '^' : '_'}${group(s)}`;
}

function node(n: MNode): string {
  if (n.k === 'sym') return symText(n.v);
  const s = n.slots.map(plainMath);
  const open = Object.keys(OPENERS).find((o) => OPENERS[o] === n.name);
  if (open) return open + s[0] + CMDS[n.name].close;
  switch (n.name) {
    case 'sup': return script(s[0], true);
    case 'sub': return script(s[0], false);
    case 'subsup': return script(s[0], false) + script(s[1], true);
    case 'frac': case 'dfrac': return `${group(s[0])}/${group(s[1])}`;
    case 'sqrt': return `√${group(s[0])}`;
    case 'root': return `${shifted(s[0], SUP) ?? s[0]}√${group(s[1])}`;
    case 'abs': return `|${s[0]}|`;
    case 'norm': return `‖${s[0]}‖`;
    case 'floor': return `⌊${s[0]}⌋`;
    case 'ceil': return `⌈${s[0]}⌉`;
    case 'angle': return `⟨${s[0]}⟩`;
    case 'binom': return `C(${s[0]}, ${s[1]})`;
    case 'mathbb': return shifted(s[0], BLACKBOARD) ?? s[0];
    case 'vec': return s[0] + '⃗';
    case 'hat': return s[0] + '̂';
    case 'bar': return s[0] + '̄';
    case 'tilde': return s[0] + '̃';
    case 'dot': return s[0] + '̇';
    case 'ddot': return s[0] + '̈';
  }
  // (a matrix, cases: its cells in a row; anything else: what's in it)
  return CMDS[n.name]?.grid ? `[${s.join(', ')}]` : s.join(' ').trim();
}

/** A formula as plain text. */
export function plainMath(r: MRow): string {
  return r
    .map((n, i) => {
      // (a name, as \sin, apart from what it takes: sin x, not sinx)
      const name = n.k === 'sym' && /^\\[a-zA-Z]+\s*$/.test(n.v) && !SYMBOLS[n.v.slice(1).trim()];
      const next = r[i + 1];
      return node(n) + (name && next?.k === 'sym' && /^[\p{L}\p{N}\\]/u.test(next.v) ? ' ' : '');
    })
    .join('');
}
