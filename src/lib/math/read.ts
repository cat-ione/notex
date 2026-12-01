// Expressions as typed math writes them (LaTeX), or as older notes have them in plain text,
// read into functions that work them out: a small recursive-descent parser (no eval, as notes
// come from anywhere). Graphs plot what it reads (sketch/plot.ts), and formulas are worked
// out with it (math/evaluate.ts).

/** An axis of a graph. */
export type Axis = 'x' | 'y' | 'z';
/** What a line can be in: x, y, z, a curve's t, and polar r and θ. */
export type Var = Axis | 't' | 'r' | 'theta';

/** Γ(x) (Lanczos; to the left of ½ by reflection). */
function gamma(x: number): number {
  if (x < 0.5) return Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x));
  const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  x -= 1;
  let a = c[0];
  const t = x + g + 0.5;
  for (let k = 1; k < g + 2; k++) a += c[k] / (x + k);
  return Math.sqrt(2 * Math.PI) * Math.pow(t, x + 0.5) * Math.exp(-t) * a;
}
/** x! (whole numbers exactly; between them, Γ(x + 1); none at the negative whole numbers). */
function factorial(x: number): number {
  if (Number.isInteger(x)) {
    if (x < 0) return NaN;
    let p = 1;
    for (let k = 2; k <= x && p < Infinity; k++) p *= k;
    return p;
  }
  return gamma(x + 1);
}
/** n choose k (a whole k: the product, for any n; else by Γ). */
function binomial(n: number, k: number): number {
  if (Number.isInteger(k)) {
    if (k < 0) return 0;
    let p = 1;
    for (let j = 0; j < k; j++) p *= (n - j) / (j + 1);
    return p;
  }
  return gamma(n + 1) / (gamma(k + 1) * gamma(n - k + 1));
}

export const FUNCS: Record<string, (...a: number[]) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  sec: (x) => 1 / Math.cos(x), csc: (x) => 1 / Math.sin(x), cot: (x) => 1 / Math.tan(x),
  asin: Math.asin, acos: Math.acos, atan: Math.atan, arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh,
  exp: Math.exp, ln: Math.log, log: Math.log10, lg: Math.log10, log2: Math.log2,
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, round: Math.round,
  sgn: Math.sign, sign: Math.sign, min: Math.min, max: Math.max, Gamma: gamma,
};
/** A function to the power −1 is its inverse: \sin^{-1} x is arcsin x. */
const INVERSE: Record<string, string> = { sin: 'asin', cos: 'acos', tan: 'atan', sinh: 'asinh', cosh: 'acosh', tanh: 'atanh' };
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E, tau: 2 * Math.PI };

/**
 * A piece of what's plotted: a number, a letter or a word that names something (sin, pi:
 * older notes have them as plain text), a LaTeX command (without its backslash; \{ is `{`),
 * or a character.
 */
export type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'cmd'; v: string } | { t: 'op'; v: string };

/** Words read as one, written as plain text or typed as letters: function names and constants. */
const WORD = /^(theta|arcsin|arccos|arctan|asinh|acosh|atanh|asin|acos|atan|sinh|cosh|tanh|sqrt|cbrt|floor|ceil|round|log2|sign|sin|cos|tan|sec|csc|cot|exp|abs|sgn|min|max|tau|ln|log|lg|pi)/;
/** Commands that mean nothing here: spacing, and how big a bracket or operator is drawn. */
const IGNORED = new Set(['quad', 'qquad', 'displaystyle', 'textstyle', 'limits', 'nolimits', 'big', 'Big', 'bigg', 'Bigg', 'bigl', 'bigr', 'Bigl', 'Bigr', ',', ';', ':', '!', ' ']);

/** Characters that stand for a command or another character. */
const UNICODE: Record<string, Tok[]> = {
  'π': [{ t: 'cmd', v: 'pi' }], 'θ': [{ t: 'cmd', v: 'theta' }], 'τ': [{ t: 'cmd', v: 'tau' }], '∞': [{ t: 'cmd', v: 'infty' }],
  '≤': [{ t: 'cmd', v: 'le' }], '≥': [{ t: 'cmd', v: 'ge' }], '≠': [{ t: 'cmd', v: 'ne' }],
  '·': [{ t: 'op', v: '*' }], '×': [{ t: 'op', v: '*' }], '−': [{ t: 'op', v: '-' }], '–': [{ t: 'op', v: '-' }],
  '²': [{ t: 'op', v: '^' }, { t: 'num', v: 2 }], '³': [{ t: 'op', v: '^' }, { t: 'num', v: 3 }],
};

export function tokens(src: string): Tok[] {
  const out: Tok[] = [];
  for (let i = 0; i < src.length; ) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '\\') {
      const name = /^\\([a-zA-Z]+|.)/.exec(src.slice(i))![1];
      i += name.length + 1;
      if (IGNORED.has(name)) continue;
      // \operatorname{sgn}, \mathrm{d}, \text{floor}: the word inside
      if (name === 'operatorname' || name === 'mathrm' || name === 'text' || name === 'textrm' || name === 'mathit') {
        const m = /^\s*\{\s*([^{}]*?)\s*\}/.exec(src.slice(i));
        if (m) {
          i += m[0].length;
          out.push({ t: 'id', v: m[1] });
          continue;
        }
      }
      out.push({ t: 'cmd', v: name });
      continue;
    }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i));
    if (num && /[\d.]/.test(c)) {
      // (an `e` after a number that isn't an exponent is the constant: 2e is 2·e)
      const m = num[2] && /^e[+-]?\d/i.test(src.slice(i + num[1].length)) ? num[0] : num[1];
      out.push({ t: 'num', v: parseFloat(m) });
      i += m.length;
      continue;
    }
    if (/[a-zA-Z]/.test(c)) {
      const w = WORD.exec(src.slice(i))?.[1] ?? c;
      out.push({ t: 'id', v: w });
      i += w.length;
      continue;
    }
    if (UNICODE[c]) {
      out.push(...UNICODE[c]);
      i++;
      continue;
    }
    // (!=, <=, >= as plain text writes them)
    const two = { '!=': 'ne', '<=': 'le', '>=': 'ge' }[src.slice(i, i + 2)];
    if (two) {
      out.push({ t: 'cmd', v: two });
      i += 2;
      continue;
    }
    if ('+-*/^_()[]{}|,!=<>'.includes(c)) {
      out.push({ t: 'op', v: c });
      i++;
      continue;
    }
    throw new Error(`what's “${c}”?`);
  }
  return out;
}

/** The variables' values as an expression is worked out (x, y, z, and a sum's or an integral's own). */
export type Scope = Record<string, number>;
export type Ev = (s: Scope) => number;
/** An expression read: worked out, and as LaTeX (`br`: in brackets a fraction or a script doesn't need). */
export type Expr = { f: Ev; tex: string; br?: boolean };
/** An expression read whole, and the plot's variables in it. */
export type Read = Expr & { vars: Set<Var> };

/** LaTeX's names for the functions it sets upright itself; the rest are \operatorname. */
const TEX_OPS = new Set('sin cos tan sec csc cot arcsin arccos arctan sinh cosh tanh exp ln log lg min max'.split(' '));
const TEX_CONSTS: Record<string, string> = { pi: '\\pi ', e: 'e', tau: '\\tau ' };
/** What's in brackets, without them (a fraction's or a script's own braces group it). */
const bare = (e: Expr) => (e.br ? e.tex.slice('\\left('.length, -'\\right)'.length) : e.tex);
const RELATIONS: Record<string, string> = { '=': '=', '<': '<', '>': '>', le: '≤', leq: '≤', leqslant: '≤', ge: '≥', geq: '≥', geqslant: '≥', lt: '<', gt: '>', ne: '≠', neq: '≠' };
const relOf = (t: Tok | undefined) => (t && (t.t === 'op' || t.t === 'cmd') ? RELATIONS[t.v] : undefined);

/** A line split at its relations (=, <, ≤…) outside any brackets: its sides, and the relations between them. */
export function relations(ts: Tok[]): { sides: [number, number][]; rels: string[] } {
  const sides: [number, number][] = [], rels: string[] = [];
  let depth = 0, from = 0;
  ts.forEach((t, k) => {
    if (t.t === 'op' && '([{'.includes(t.v)) depth++;
    else if (t.t === 'op' && ')]}'.includes(t.v)) depth--;
    else if (t.t === 'cmd' && t.v === 'left') depth++;
    else if (t.t === 'cmd' && t.v === 'right') depth--;
    else if (depth === 0 && relOf(t)) sides.push([from, k]), rels.push(relOf(t)!), (from = k + 1);
  });
  sides.push([from, ts.length]);
  return { sides, rels };
}

/** A line that's a point in brackets, (a, b) or (a, b, c): where each part is (null: it isn't one). */
export function tupleOf(ts: Tok[]): [number, number][] | null {
  const n = ts.length, isOp = (k: number, v: string) => ts[k]?.t === 'op' && ts[k].v === v, isCmd = (k: number, v: string) => ts[k]?.t === 'cmd' && ts[k].v === v;
  let a: number, b: number;
  if (isOp(0, '(') && isOp(n - 1, ')')) [a, b] = [1, n - 1];
  else if (isCmd(0, 'left') && isOp(1, '(') && isCmd(n - 2, 'right') && isOp(n - 1, ')')) [a, b] = [2, n - 2];
  else return null;
  const parts: [number, number][] = [];
  let depth = 0, from = a;
  for (let k = a; k < b; k++) {
    const t = ts[k];
    if ((t.t === 'op' && '([{'.includes(t.v)) || (t.t === 'cmd' && t.v === 'left')) depth++;
    else if ((t.t === 'op' && ')]}'.includes(t.v)) || (t.t === 'cmd' && t.v === 'right')) depth--;
    // ((a)(b): the first bracket closes before the end, so it isn't round the whole line)
    if (depth < 0) return null;
    if (!depth && t.t === 'op' && t.v === ',') parts.push([from, k]), (from = k + 1);
  }
  parts.push([from, b]);
  return parts.length > 1 ? parts : null;
}

/** An expression in `ts` from `a` to `b`, read: worked out, as LaTeX, and its variables. */
export function readTokens(ts: Tok[], a: number, b: number): Read {
  let i = a, end = b, inAbs = 0;
  /** The letters a sum or an integral gives values to, inside it. */
  const bound: string[] = [];
  const vars = new Set<Var>();
  const peek = (k = 0) => (i + k < end ? ts[i + k] : undefined);
  const isOp = (v: string, k = 0) => { const t = peek(k); return t?.t === 'op' && t.v === v; };
  const isCmd = (v: string, k = 0) => { const t = peek(k); return t?.t === 'cmd' && t.v === v; };
  const expectOp = (v: string) => {
    if (!isOp(v)) throw new Error(`a “${v}” missing`);
    i++;
  };
  /** Where what opens at `from` closes (`open` and `close`: how to know each), or an error. */
  const closing = (from: number, open: (t: Tok) => boolean, close: (t: Tok) => boolean, what: string) => {
    let depth = 0;
    for (let k = from; k < end; k++) {
      if (open(ts[k]) && (k === from || !close(ts[k]))) depth++;
      else if (close(ts[k]) && !--depth) return k;
    }
    throw new Error(`a “${what}” missing`);
  };
  const op = (v: string) => (t: Tok) => t.t === 'op' && t.v === v;
  const cmdIs = (v: string) => (t: Tok) => t.t === 'cmd' && t.v === v;
  /** Read what's between `from` and `to` (as a group: its own end), then carry on after `to` + `skip`. */
  const within = <T>(from: number, to: number, read: () => T, skip = 1): T => {
    const outer = end;
    i = from;
    end = to;
    const r = read();
    if (i < end) throw new Error(`a “${tokText(ts[i])}” out of place`);
    i = to + skip;
    end = outer;
    return r;
  };
  /** A `{…}` group, read as an expression. */
  const group = (): Expr => {
    const j = closing(i, op('{'), op('}'), '}');
    return within(i + 1, j, sum);
  };
  /** A power: a `{…}` group, or one thing (x^2, e^-x, 2^10 as plain text has it). */
  const script = (): Expr => (isOp('{') ? group() : unary());
  /** A limit or a base: a `{…}` group, or one thing alone (\int_0^1: the 0, not 0 to the 1). */
  const limit = (): Expr => {
    if (isOp('{')) return group();
    if (!isOp('-')) return factorialOf(atom());
    i++;
    const a = factorialOf(atom());
    return { f: (s) => -a.f(s), tex: `-${a.tex}` };
  };
  const isFunc = (t: Tok | undefined) => (t?.t === 'id' || t?.t === 'cmd') && t.v in FUNCS;
  /** Can this token start a factor (for a product written without ·: 2x, x(x+1), 2 sin x)? */
  const startsFactor = (t: Tok | undefined) =>
    !!t && (t.t === 'num' || t.t === 'id' || (t.t === 'op' && '([{|'.includes(t.v)) || (t.t === 'cmd' && !relOf(t) && !['cdot', 'times', 'div', 'right', 'rfloor', 'rceil', 'rvert', 'rVert', '}', 'infty', 'pm', 'mp'].includes(t.v)));

  // sum := product (± product)*
  function sum(): Expr {
    let a = product(false);
    while (isOp('+') || isOp('-')) {
      const o = ts[i++] as { v: string }, l = a.f, r = product(false);
      a = { f: o.v === '+' ? (s) => l(s) + r.f(s) : (s) => l(s) - r.f(s), tex: `${a.tex}${o.v}${r.tex}` };
    }
    return a;
  }
  // product := unary (( * | / | · | × | ÷ | nothing ) unary)*; as a function's argument without
  // brackets (or what a sum adds up), it stops at the next function (sin x cos x is sin(x)·cos(x))
  function product(arg: boolean): Expr {
    let a = unary();
    for (;;) {
      const times = isOp('*') || isCmd('cdot') || isCmd('times'), over = isOp('/') || isCmd('div');
      if (times || over) {
        i++;
        const l = a, r = unary();
        a = times ? { f: (s) => l.f(s) * r.f(s), tex: `${l.tex}\\cdot ${r.tex}` } : { f: (s) => l.f(s) / r.f(s), tex: `\\frac{${bare(l)}}{${bare(r)}}` };
      } else if (startsFactor(peek()) && !(arg && isFunc(peek())) && !(isOp('|') && inAbs > 0)) {
        const l = a, r = unary();
        // (a number after something is written with a dot: 2·3, not 23)
        a = { f: (s) => l.f(s) * r.f(s), tex: `${l.tex}${/^[\d.]/.test(r.tex) ? '\\cdot ' : ' '}${r.tex}` };
      } else return a;
    }
  }
  // unary := -unary | power (so -x^2 is -(x^2))
  function unary(): Expr {
    if (isOp('-')) {
      i++;
      const a = unary();
      return { f: (s) => -a.f(s), tex: `-${a.tex}` };
    }
    if (isOp('+')) {
      i++;
      return unary();
    }
    return power();
  }
  // power := factorial (^ script)?  (to the right: 2^3^2 is 2^9)
  function power(): Expr {
    const a = factorialOf(atom());
    if (isOp('^')) {
      i++;
      const b = script();
      return { f: (s) => Math.pow(a.f(s), b.f(s)), tex: `${a.tex}^{${bare(b)}}` };
    }
    return a;
  }
  /** x!, x!!… after a thing. */
  function factorialOf(a: Expr): Expr {
    while (isOp('!')) {
      i++;
      const x = a;
      a = { f: (s) => factorial(x.f(s)), tex: `${x.tex}!` };
    }
    return a;
  }
  /** A variable, or a letter a sum or an integral gives values to. */
  function letter(v: string): Expr {
    if (bound.includes(v)) return { f: (s) => s[v], tex: v };
    if (v === 'x' || v === 'y' || v === 'z' || v === 't' || v === 'r' || v === 'theta') return vars.add(v), { f: (s) => s[v], tex: v === 'theta' ? '\\theta ' : v };
    if (v in CONSTS) {
      const c = CONSTS[v];
      return { f: () => c, tex: TEX_CONSTS[v] ?? v };
    }
    throw new Error(`what's “${v}”? (plot in x, y, z, t, r or θ)`);
  }
  /** Brackets of a kind round an expression: grouping, |…|, ⌊…⌋, ⌈…⌉. */
  function wrapped(kind: string, e: Expr): Expr {
    if (kind === 'abs') return { f: (s) => Math.abs(e.f(s)), tex: `\\left|${e.tex}\\right|` };
    if (kind === 'floor') return { f: (s) => Math.floor(e.f(s)), tex: `\\left\\lfloor ${e.tex}\\right\\rfloor ` };
    if (kind === 'ceil') return { f: (s) => Math.ceil(e.f(s)), tex: `\\left\\lceil ${e.tex}\\right\\rceil ` };
    return { f: e.f, tex: `\\left(${e.tex}\\right)`, br: true };
  }
  /** What a bracket opening is: grouping, |…|, ⌊…⌋, ⌈…⌉ (null: not one). */
  const bracketKind = (t: Tok | undefined): string | null => {
    if (!t) return null;
    if (t.t === 'op') return '([{'.includes(t.v) ? 'group' : t.v === '|' ? 'abs' : null;
    if (t.t === 'cmd') return t.v === '{' ? 'group' : ['|', 'lvert', 'vert', 'lVert', 'Vert'].includes(t.v) ? 'abs' : t.v === 'lfloor' ? 'floor' : t.v === 'lceil' ? 'ceil' : null;
    return null;
  };
  /** A function's argument: in brackets (several, for min and max), or the product after it. */
  function args(): Expr[] {
    const inBrackets = (from: number, to: number, skip: number) => within(from, to, () => {
      const out = [sum()];
      while (isOp(',')) i++, out.push(sum());
      return out;
    }, skip);
    if (isOp('(')) return inBrackets(i + 1, closing(i, op('('), op(')'), ')'), 1);
    if (isCmd('left') && peek(1)?.t === 'op' && (peek(1) as { v: string }).v === '(') {
      const j = closing(i, cmdIs('left'), cmdIs('right'), '\\right');
      return inBrackets(i + 2, j, 2);
    }
    return [product(true)];
  }
  function func(name: string): Expr {
    // \log_2 x: a base
    let base: Expr | null = null;
    if (isOp('_')) {
      i++;
      base = limit();
    }
    // sin^2 x: the result squared; sin^{-1} x: arcsin
    let pow: Expr | null = null;
    if (isOp('^')) {
      i++;
      pow = script();
    }
    const inverse = pow && INVERSE[name] && pow.f({}) === -1 && !/[xyz]/.test(pow.tex);
    const bracketed = isOp('(') || isCmd('left');
    const as = args();
    const f = FUNCS[inverse ? INVERSE[name] : name];
    let call: Ev = as.length === 1 ? (s) => f(as[0].f(s)) : (s) => f(...as.map((a) => a.f(s)));
    if (base) {
      const arg = as[0], b = base;
      call = (s) => Math.log(arg.f(s)) / Math.log(b.f(s));
    }
    const inner = as.map((a) => a.tex).join(',');
    const texName = name === 'Gamma' || name === 'gamma' ? '\\Gamma ' : TEX_OPS.has(name) ? `\\${name}` : `\\operatorname{${name}}`;
    const tex =
      name === 'sqrt' && as.length === 1 ? `\\sqrt{${bare(as[0])}}`
      : name === 'abs' && as.length === 1 ? `\\left|${bare(as[0])}\\right|`
      : `${texName}${base ? `_{${bare(base)}}` : ''}${pow ? `^{${bare(pow)}}` : ''}${bracketed ? `\\left(${inner}\\right)` : ` ${inner}`}`;
    if (!pow || inverse) return { f: call, tex };
    const p = pow;
    const powered = name === 'sqrt' || name === 'abs' ? `\\left(${tex}\\right)^{${bare(p)}}` : tex;
    return { f: (s) => Math.pow(call(s), p.f(s)), tex: powered };
  }
  /** A sum's or a product's limits (_{n=1}^{10}, either first): its letter, from, to (∞: until its terms are too small to count). */
  function limits(what: string): { v: string; lo: Expr; hi: Expr | null } {
    let v = '', lo: Expr | null = null, hi: Expr | null | undefined;
    for (let k = 0; k < 2; k++) {
      if (isOp('_')) {
        i++;
        const t = peek(1), eq = peek(2);
        if (!isOp('{') || t?.t !== 'id' || t.v.length !== 1 || !(eq?.t === 'op' && eq.v === '='))
          throw new Error(`a ${what} needs its letter and where it starts, as _{n=1}`);
        v = t.v;
        lo = within(i + 3, closing(i, op('{'), op('}'), '}'), sum);
      } else if (isOp('^')) {
        i++;
        const infinite = isOp('{') ? peek(1)?.t === 'cmd' && (peek(1) as { v: string }).v === 'infty' && isOp('}', 2) : isCmd('infty');
        if (infinite) {
          i += isOp('{') ? 3 : 1;
          hi = null;
        } else hi = limit();
      }
    }
    if (!lo || hi === undefined) throw new Error(`a ${what} needs both its limits, as _{n=1}^{10}`);
    return { v, lo, hi };
  }
  /** ∑ or ∏ of what follows, over its letter. */
  function series(prod: boolean): Expr {
    const what = prod ? 'product' : 'sum';
    const { v, lo, hi } = limits(what);
    bound.push(v);
    const body = product(true);
    bound.pop();
    const f: Ev = (s) => {
      const a = Math.ceil(lo.f(s) - 1e-9), b = hi ? Math.floor(hi.f(s) + 1e-9) : Infinity;
      if (!Number.isFinite(a) || Number.isNaN(b) || b - a > 1e5 && hi) return NaN;
      const inner = { ...s };
      let acc = prod ? 1 : 0;
      for (let k = a, n = 0; k <= b; k++, n++) {
        inner[v] = k;
        const t = body.f(inner);
        acc = prod ? acc * t : acc + t;
        // (to ∞: until what's added no longer changes it, or ten thousand terms)
        if (!hi && (n > 10000 || (n > 5 && Math.abs(prod ? t - 1 : t) <= 1e-15 * Math.abs(acc)))) break;
      }
      return acc;
    };
    return { f, tex: `\\${prod ? 'prod' : 'sum'}_{${v}=${lo.tex}}^{${hi ? bare(hi) : '\\infty '}}${body.tex}` };
  }
  /** ∫ from a to b of what follows, up to its dx (worked out by Simpson's rule). */
  function integral(): Expr {
    let lo: Expr | null = null, hi: Expr | null = null;
    for (let k = 0; k < 2; k++) {
      if (isOp('_')) i++, (lo = limit());
      else if (isOp('^')) i++, (hi = limit());
    }
    if (!lo || !hi) throw new Error('an integral needs both its limits, as \\int_0^1');
    // its d (dx, dt…): the end of what it integrates
    let depth = 0, k = i;
    for (; k < end - 1; k++) {
      const t = ts[k];
      if (t.t === 'op' && '([{'.includes(t.v)) depth++;
      else if (t.t === 'op' && ')]}'.includes(t.v)) depth--;
      else if (!depth && t.t === 'id' && t.v === 'd' && ts[k + 1].t === 'id' && (ts[k + 1] as { v: string }).v.length === 1) break;
    }
    if (k >= end - 1) throw new Error('an integral needs its d at the end (dx, dt…)');
    const v = (ts[k + 1] as { v: string }).v;
    bound.push(v);
    const body = within(i, k, sum, 2);
    bound.pop();
    const [a, b] = [lo, hi];
    const f: Ev = (s) => {
      const from = a.f(s), to = b.f(s), n = 64, h = (to - from) / n;
      if (!Number.isFinite(h)) return NaN;
      const inner = { ...s };
      let acc = 0;
      for (let j = 0; j <= n; j++) {
        inner[v] = from + h * j;
        acc += body.f(inner) * (j === 0 || j === n ? 1 : j % 2 ? 4 : 2);
      }
      return (acc * h) / 3;
    };
    return { f, tex: `\\int_{${bare(a)}}^{${bare(b)}}${body.tex}\\,d${v}` };
  }
  /** d/dx, d²/dx², ∂/∂x (\frac{d}{dx} f, or \frac{d f}{dx}): worked out numerically. */
  function derivative(num: [number, number], den: [number, number]): Expr | null {
    const isD = (t: Tok | undefined) => (t?.t === 'id' && t.v === 'd') || (t?.t === 'cmd' && t.v === 'partial');
    const order = (k: number): [number, number] => {
      // d^{2} or d^2: the order, and where what follows starts
      if (!(ts[k]?.t === 'op' && (ts[k] as { v: string }).v === '^')) return [1, k];
      const t = ts[k + 1];
      if (t?.t === 'num') return [t.v, k + 2];
      if (t?.t === 'op' && t.v === '{' && ts[k + 2]?.t === 'num' && ts[k + 3]?.t === 'op') return [(ts[k + 2] as { v: number }).v, k + 4];
      return [0, k];
    };
    if (!isD(ts[num[0]]) || !isD(ts[den[0]])) return null;
    const [n, rest] = order(num[0] + 1);
    const vt = ts[den[0] + 1];
    if (!n || n > 3 || vt?.t !== 'id' || vt.v.length !== 1) return null;
    const [n2, after] = order(den[0] + 2);
    if (after !== den[1] || (n2 !== 1 && n2 !== n)) return null;
    const v = vt.v;
    if (v === 'x' || v === 'y' || v === 'z' || v === 't' || v === 'r') {
      if (!bound.includes(v)) vars.add(v);
    } else if (!bound.includes(v)) throw new Error(`what's “${v}”? (plot in x, y, z, t, r or θ)`);
    // what's differentiated: in the top (\frac{d x^2}{dx}), else what follows
    const resume = i;
    const g = rest < num[1] ? within(rest, num[1], sum, 0) : product(true);
    if (rest < num[1]) i = resume;
    const at = (s: Scope, d: number) => g.f({ ...s, [v]: s[v] + d });
    const f: Ev = (s) => {
      const h = (n === 1 ? 1e-5 : 1e-3) * Math.max(1, Math.abs(s[v]));
      if (n === 1) return (at(s, h) - at(s, -h)) / (2 * h);
      if (n === 2) return (at(s, h) - 2 * at(s, 0) + at(s, -h)) / (h * h);
      return (at(s, 2 * h) - 2 * at(s, h) + 2 * at(s, -h) - at(s, -2 * h)) / (2 * h * h * h);
    };
    const d = ts[num[0]].t === 'cmd' ? '\\partial ' : 'd';
    return { f, tex: `\\frac{${d}${n > 1 ? `^{${n}}` : ''}}{${d}${v}${n > 1 ? `^{${n}}` : ''}}\\left(${g.tex}\\right)` };
  }
  function atom(): Expr {
    const t = peek();
    if (!t) throw new Error('it ends too soon');
    if (t.t === 'num') {
      i++;
      const v = t.v;
      return { f: () => v, tex: String(v) };
    }
    if (t.t === 'id') {
      i++;
      if (t.v in FUNCS) return func(t.v);
      return letter(t.v);
    }
    // brackets: (…), […], {…}, \{…\}, |…|, \lfloor…\rfloor, \left( … \right)…
    if (t.t === 'cmd' && t.v === 'left') {
      const kind = bracketKind(peek(1)) ?? (peek(1)?.t === 'op' && (peek(1) as { v: string }).v === '.' ? 'group' : null);
      if (!kind) throw new Error(`what's “\\left${tokText(peek(1))}”?`);
      const j = closing(i, cmdIs('left'), cmdIs('right'), '\\right');
      return wrapped(kind, within(i + 2, j, sum, 2));
    }
    const kind = bracketKind(t);
    if (kind) {
      const closer: Record<string, (u: Tok) => boolean> = {
        '(': op(')'), '[': op(']'), '{': t.t === 'cmd' ? cmdIs('}') : op('}'), '|': t.t === 'op' ? op('|') : cmdIs('|'),
        lvert: cmdIs('rvert'), vert: cmdIs('vert'), lVert: cmdIs('rVert'), Vert: cmdIs('Vert'), lfloor: cmdIs('rfloor'), lceil: cmdIs('rceil'),
      };
      const close = closer[t.v];
      // |…|: the next | that can close it (one in the middle of a product opens another)
      if (t.t === 'op' && t.v === '|') {
        i++;
        inAbs++;
        const e = sum();
        inAbs--;
        expectOp('|');
        return wrapped('abs', e);
      }
      const same = (u: Tok) => u.t === t.t && u.v === t.v;
      const names: Record<string, string> = { '(': ')', '[': ']', '{': t.t === 'cmd' ? '\\}' : '}', lvert: '\\rvert', vert: '\\vert', lVert: '\\rVert', Vert: '\\Vert', '|': '\\|', lfloor: '\\rfloor', lceil: '\\rceil' };
      const j = closing(i, same, close, names[t.v] ?? t.v);
      return wrapped(kind, within(i + 1, j, sum));
    }
    if (t.t === 'cmd') {
      i++;
      // (\sqrt{…} is a root of what's in its braces, not a function of what follows)
      if (t.v in FUNCS && t.v !== 'sqrt') return func(t.v);
      if (t.v in CONSTS) return letter(t.v);
      switch (t.v) {
        case 'theta': case 'vartheta': return letter('theta');
        case 'frac': case 'dfrac': case 'tfrac': {
          const j = closing(i, op('{'), op('}'), '}');
          const k = closing(j + 1, op('{'), op('}'), '}');
          const num: [number, number] = [i + 1, j], den: [number, number] = [j + 2, k];
          const [si] = [i];
          i = k + 1;
          const d = derivative(num, den);
          if (d) return d;
          i = si;
          const top = group(), bottom = group();
          return { f: (s) => top.f(s) / bottom.f(s), tex: `\\frac{${top.tex}}{${bottom.tex}}` };
        }
        case 'sqrt': {
          if (isOp('[')) {
            const j = closing(i, op('['), op(']'), ']');
            const n = within(i + 1, j, sum), a = script();
            return { f: (s) => Math.pow(a.f(s), 1 / n.f(s)), tex: `\\sqrt[${n.tex}]{${bare(a)}}` };
          }
          const a = script();
          return { f: (s) => Math.sqrt(a.f(s)), tex: `\\sqrt{${bare(a)}}` };
        }
        case 'binom': case 'dbinom': case 'tbinom': {
          const n = group(), k = group();
          return { f: (s) => binomial(n.f(s), k.f(s)), tex: `\\binom{${n.tex}}{${k.tex}}` };
        }
        case 'sum': return series(false);
        case 'prod': return series(true);
        case 'int': return integral();
        case 'lim': throw new Error('limits (\\lim) aren’t drawn');
        case 'infty': throw new Error('∞ only goes at the top of a sum');
      }
      throw new Error(`what's “\\${t.v}”?`);
    }
    throw new Error(`a “${tokText(t)}” out of place`);
  }
  const e = sum();
  if (i < end) throw new Error(`a “${tokText(ts[i])}” out of place`);
  return { ...e, vars };
}

/** A token as it's written. */
export const tokText = (t: Tok | undefined) => (!t ? '' : t.t === 'cmd' ? `\\${t.v}` : String(t.v));

/** An expression read, or an error saying what's wrong with it. */
export function read(src: string): Read {
  const ts = tokens(src);
  return readTokens(ts, 0, ts.length);
}
