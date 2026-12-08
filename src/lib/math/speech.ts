// A formula in words, for a screen reader: \frac{a}{b} is "a over b", x^2 is "x squared",
// \int_0^1 is "the integral from 0 to 1 of". Not a full reading of math, but what a sighted
// reader would say aloud for the commands the editor writes; anything else is read as written.

const WORDS: Record<string, string> = {
  int: 'the integral', oint: 'the contour integral', sum: 'the sum', prod: 'the product', lim: 'the limit',
  infty: 'infinity', to: 'to', rightarrow: 'to', mapsto: 'maps to', implies: 'implies', iff: 'if and only if',
  cdot: 'times', times: 'times', div: 'divided by', pm: 'plus or minus', mp: 'minus or plus',
  le: 'is at most', leq: 'is at most', ge: 'is at least', geq: 'is at least', ne: 'is not equal to', neq: 'is not equal to',
  approx: 'is approximately', equiv: 'is equivalent to', sim: 'is similar to', cong: 'is congruent to', propto: 'is proportional to',
  in: 'in', notin: 'not in', subset: 'subset of', subseteq: 'subset of or equal to', supset: 'superset of',
  cup: 'union', cap: 'intersection', setminus: 'minus', emptyset: 'the empty set', forall: 'for all', exists: 'there exists',
  neg: 'not', land: 'and', lor: 'or', partial: 'partial', nabla: 'nabla', circ: 'composed with', ldots: 'dots', cdots: 'dots', dots: 'dots',
  sin: 'sine', cos: 'cosine', tan: 'tangent', log: 'log', ln: 'natural log', exp: 'exp', det: 'the determinant of',
  langle: 'angle bracket', rangle: 'angle bracket', ell: 'ell', hbar: 'h bar', deg: 'degrees', perp: 'perpendicular to', parallel: 'parallel to',
};
const SKIP = new Set(['left', 'right', 'displaystyle', 'textstyle', 'limits', 'nolimits', ',', ';', ':', '!', ' ', 'quad', 'qquad', 'big', 'Big', 'bigg', 'Bigg']);
const GREEK = new Set('alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega'.split(' '));
const OPS: Record<string, string> = { '+': 'plus', '-': 'minus', '=': 'equals', '<': 'is less than', '>': 'is greater than', '/': 'over', ',': ',', '!': 'factorial', "'": 'prime', '|': 'bar' };

/** A formula's LaTeX said in words. */
export function speak(tex: string): string {
  let i = 0;
  /** The group at i ({…}, or one character or command), its LaTeX. */
  const group = (): string => {
    while (tex[i] === ' ') i++;
    if (tex[i] === '{') {
      let depth = 0;
      const from = i;
      for (; i < tex.length; i++) {
        if (tex[i] === '{') depth++;
        else if (tex[i] === '}' && !--depth) break;
      }
      return tex.slice(from + 1, i++);
    }
    if (tex[i] === '\\') {
      const m = /^\\([a-zA-Z]+|[^]?)/.exec(tex.slice(i))!;
      i += m[0].length;
      return m[0];
    }
    return tex[i++] ?? '';
  };
  const out: string[] = [];
  /** A script after something: _{…} and ^{…}, said as a limit (after ∫ ∑ lim) or as a power. */
  const scripts = (big: boolean) => {
    for (let k = 0; k < 2; k++) {
      while (tex[i] === ' ') i++;
      if (tex[i] === '_') {
        i++;
        out.push(big ? 'from' : 'sub', speak(group()));
      } else if (tex[i] === '^') {
        i++;
        const p = group().trim();
        if (big) out.push('to', speak(p));
        else if (p === '2') out.push('squared');
        else if (p === '3') out.push('cubed');
        else if (p === 'T') out.push('transposed');
        else out.push('to the power', speak(p));
      }
    }
    if (big) out.push('of');
  };
  while (i < tex.length) {
    const c = tex[i];
    if (c === ' ' || c === '{' || c === '}' || c === '&') {
      if (c === '&') out.push(',');
      i++;
      continue;
    }
    if (c === '^' || c === '_') {
      scripts(false);
      continue;
    }
    if (c !== '\\') {
      i++;
      out.push(OPS[c] ?? c);
      continue;
    }
    const name = group().slice(1);
    if (SKIP.has(name)) continue;
    if (name === '\\') out.push(';');
    else if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
      const a = speak(group()), b = speak(group());
      // (a sum on top or below: said as one, so it isn't heard as a + (b over c))
      const long = (s: string) => /\b(plus|minus|equals|times)\b/.test(s);
      out.push(long(a) || long(b) ? `the fraction ${a}, over ${b}, end of fraction` : `${a} over ${b}`);
    } else if (name === 'sqrt') {
      if (tex[i] === '[') {
        const end = tex.indexOf(']', i), j = end < 0 ? tex.length : end;
        const n = tex.slice(i + 1, j);
        i = j + 1;
        out.push(`the root ${speak(n)} of`, speak(group()));
      } else out.push('the square root of', speak(group()));
    } else if (name === 'binom') out.push(speak(group()), 'choose', speak(group()));
    else if (name === 'text' || name === 'mathrm' || name === 'operatorname' || name === 'mathit') out.push(group());
    else if (name === 'mathbb' || name === 'mathbf' || name === 'mathcal' || name === 'boldsymbol') out.push(speak(group()));
    else if (name === 'hat' || name === 'bar' || name === 'vec' || name === 'tilde' || name === 'dot') out.push(speak(group()), name);
    else if (name === 'begin') {
      const env = group();
      out.push(env === 'cases' ? 'cases:' : env.endsWith('matrix') ? (env === 'vmatrix' ? 'the determinant:' : 'the matrix:') : '');
    } else if (name === 'end') {
      group();
      out.push(', end;');
    } else if (name === 'int' || name === 'sum' || name === 'prod' || name === 'oint' || name === 'lim') {
      out.push(WORDS[name]);
      scripts(true);
    } else if (GREEK.has(name)) out.push(name);
    else out.push(WORDS[name] ?? name);
  }
  return out.filter(Boolean).join(' ').replace(/\s+([,;])/g, '$1').replace(/\s+/g, ' ').trim();
}
