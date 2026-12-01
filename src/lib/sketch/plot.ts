// Graphs of functions in a diagram: a box whose label says what to plot, one thing a line —
//
//   y = sin x
//   x^2/4 - 1
//   x: -2pi..2pi        (the x range; y: … the y range, else it fits the curves)
//
// — read here into functions of x (no eval: a small parser, as notes come from anywhere) and
// laid out as paths, axes, ticks and a legend in the box's own coordinates. Each line is typed as
// math and saved as $LaTeX$; older notes have them as plain text, which reads the same.
//
// A line can be any equation. One solved for a variable (y = …, x = y^2, z = x^2 + y^2, x = zy)
// is drawn from it, point by point; any other (x^2 + y^2 = 1) is traced where it holds. A line
// with z in it, or an expression in x and y (sin x cos y), makes the graph 3D: surfaces in a box
// (y: is then where y goes, as x: is; z: the height shown), drawn as shaded patches back to
// front from the way it's turned (`view` on the shape).
//
// A curve can also be given by a parameter: (cos t, sin t) as t goes from 0 to 2π (t: sets
// it), or (cos t, sin t, t) in 3D; or in polar coordinates, r = 1 + cos θ (θ: sets θ's range).
// r and θ go in any other equation or inequality too (r < 2, θ = π/4; z = r in 3D).

import type { Box } from './shapes';

/**
 * A line of a graph read (`line`: as the label says it), or why it can't be. `solve`: the
 * variable it gives (y = …, x = …, z = …), `f` that variable's value from the others; null: an
 * equation that holds where `f` is 0.
 */
export type Fn = { src: string; line: string; solve?: Axis | null; f: ((x: number, y?: number, z?: number) => number) | null; err?: string; region?: Region; curve?: Param };
/**
 * An inequality's region: where its `f` is below 0 (`strict`: < or >, its edge drawn dashed, as
 * not in it). `edge`: its edge given by one variable, when it is (y < x^2: y = x^2), to draw as
 * one; `curve`: given by r (r < 1 + cos θ), drawn as that polar curve.
 */
export type Region = { strict: boolean; edge?: { solve: Axis; f: Fn3 }; curve?: Param };
/** A curve given by a parameter: its point (x, y, and z in 3D) at each value; `polar`: the parameter is θ, else t. */
export type Param = { at: (t: number) => number[]; polar: boolean };
export type Axis = 'x' | 'y' | 'z';
/** What a line can be in: x, y, z, a curve's t, and polar r and θ. */
type Var = Axis | 't' | 'r' | 'theta';
/**
 * A graph's label read. `three`: a graph of surfaces, its y range where y goes (else the x
 * range's) and `zr` the height shown (else what the surfaces reach).
 */
export type PlotSpec = {
  fns: Fn[];
  xr: [number, number];
  yr: [number, number] | null;
  piTicks: boolean;
  three?: boolean;
  zr?: [number, number] | null;
  /** The ranges of t and θ a curve given by one is drawn over (else 0 to 2π). */
  tr?: [number, number];
  thr?: [number, number];
  /** Whether any range was written (else one traced can be zoomed in on). */
  ranged?: boolean;
};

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

const FUNCS: Record<string, (...a: number[]) => number> = {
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
type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'cmd'; v: string } | { t: 'op'; v: string };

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

function tokens(src: string): Tok[] {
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
type Scope = Record<string, number>;
type Ev = (s: Scope) => number;
/** An expression read: worked out, and as LaTeX (`br`: in brackets a fraction or a script doesn't need). */
type Expr = { f: Ev; tex: string; br?: boolean };
/** An expression read whole, and the plot's variables in it. */
type Read = Expr & { vars: Set<Var> };

/** LaTeX's names for the functions it sets upright itself; the rest are \operatorname. */
const TEX_OPS = new Set('sin cos tan sec csc cot arcsin arccos arctan sinh cosh tanh exp ln log lg min max'.split(' '));
const TEX_CONSTS: Record<string, string> = { pi: '\\pi ', e: 'e', tau: '\\tau ' };
/** What's in brackets, without them (a fraction's or a script's own braces group it). */
const bare = (e: Expr) => (e.br ? e.tex.slice('\\left('.length, -'\\right)'.length) : e.tex);
const RELATIONS: Record<string, string> = { '=': '=', '<': '<', '>': '>', le: '≤', leq: '≤', leqslant: '≤', ge: '≥', geq: '≥', geqslant: '≥', lt: '<', gt: '>', ne: '≠', neq: '≠' };
const relOf = (t: Tok | undefined) => (t && (t.t === 'op' || t.t === 'cmd') ? RELATIONS[t.v] : undefined);

/** A line split at its relations (=, <, ≤…) outside any brackets: its sides, and the relations between them. */
function relations(ts: Tok[]): { sides: [number, number][]; rels: string[] } {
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
function tupleOf(ts: Tok[]): [number, number][] | null {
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
function readTokens(ts: Tok[], a: number, b: number): Read {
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
const tokText = (t: Tok | undefined) => (!t ? '' : t.t === 'cmd' ? `\\${t.v}` : String(t.v));

/** An expression read, or an error saying what's wrong with it. */
function read(src: string): Read {
  const ts = tokens(src);
  return readTokens(ts, 0, ts.length);
}

/** An expression in x (y and z) as a function, or an error saying what's wrong with it. */
export function compile(src: string): (x: number, y?: number, z?: number) => number {
  const f = read(src).f;
  return (x, y = 0, z = 0) => f({ x, y, z });
}

/**
 * An expression as LaTeX that says the same: a line of a graph written as plain text (as older
 * notes have it), to type in as math. `sin(3x)/3` is \frac{\sin(3x)}{3}, where typing it on the
 * page would make the 3x the fraction's top. Null if it isn't one.
 */
export function plotTex(src: string): string | null {
  try {
    const ts = tokens(src);
    const parts = tupleOf(ts);
    if (parts) return `\\left(${parts.map(([a, b]) => readTokens(ts, a, b).tex).join(', ')}\\right)`;
    const { sides, rels } = relations(ts);
    const tex = { '=': '=', '<': '<', '>': '>', '≤': '\\le ', '≥': '\\ge ', '≠': '\\ne ' } as Record<string, string>;
    return sides.map(([a, b], k) => (k ? tex[rels[k - 1]] : '') + readTokens(ts, a, b).tex).join('');
  } catch {
    return null;
  }
}

/** A line's two sides at its = (one side: not an equation; more than two: an error). */
function splitEq(src: string): string[] {
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '{' || c === '(' || c === '[') depth++;
    else if (c === '}' || c === ')' || c === ']') depth--;
    else if (c === '=' && depth === 0) out.push(src.slice(from, i)), (from = i + 1);
  }
  out.push(src.slice(from));
  return out.map((x) => x.trim());
}

/** A number as written in a range: 2, -1.5, pi, 2pi, pi/2, -3π/4. */
function rangeNum(s: string): number {
  const v = compile(s)(0);
  if (!Number.isFinite(v)) throw new Error(`“${s}” isn't a number`);
  return v;
}

/** A graph's label read: what each line plots (or what's wrong with it), its ranges if set; with z, a 3D one. */
export function parsePlot(src: string): PlotSpec {
  const lines: { raw: string; text: string }[] = [];
  let xr: [number, number] = [-5, 5], yr: [number, number] | null = null, zr: [number, number] | null = null, piTicks = false, ranged = false;
  let tr: [number, number] = [0, 2 * Math.PI], thr: [number, number] = [0, 2 * Math.PI];
  for (const raw of src.split(/\n|;/)) {
    // (a line typed as math is saved as $LaTeX$: its range written as LaTeX writes it)
    const line = raw.trim().replace(/^\$([^$]*)\$$/, '$1').trim()
      .replace(/\\in(?![a-zA-Z])/g, '∈').replace(/\\colon/g, ':').replace(/\\(?:[lc]?dots|ldotp)(?![a-zA-Z])/g, '..')
      .replace(/\\(?:var)?theta(?![a-zA-Z])/g, 'θ');
    if (!line) continue;
    const plain = line.replace(/\\left(?![a-zA-Z])|\\right(?![a-zA-Z])/g, '');
    const range = /^([xyzt]|θ|theta)\s*(?::|∈|in\b|=)\s*[[(]?\s*(.+?)\s*(?:\.\.|…|,|\bto\b)\s*(.+?)\s*[\])]?$/.exec(plain);
    if (range && !/(?<![a-zA-Z])[xyzt](?![a-zA-Z])/.test(range[2] + range[3])) {
      try {
        const a = rangeNum(range[2]), b = rangeNum(range[3]);
        if (a !== b) {
          const r: [number, number] = [Math.min(a, b), Math.max(a, b)];
          // (t's and θ's: how much of a curve is drawn, not what the graph shows)
          if (range[1] === 't') tr = r;
          else if (range[1] === 'θ' || range[1] === 'theta') thr = r;
          else {
            if (range[1] === 'x') (xr = r), (piTicks = /pi|π/.test(line));
            else if (range[1] === 'y') yr = r;
            else zr = r;
            ranged = true;
          }
        }
      } catch {}
      continue;
    }
    lines.push({ raw: raw.trim(), text: line });
  }
  // each line: an expression, a variable given by one (y = …, f(x) = …, x = y^2, x^2 = y), an
  // equation, an inequality (a region), or a curve by a parameter: (…, …) of t, or r = … of θ
  type Line = { src: string; solve: Axis | null; f: Fn3; vars: Set<Var>; bare?: boolean; region?: Region; curve?: Param };
  const readLine = (text: string): Line => {
    // (f(x) = …, f(x, y) = …: what it gives is y, or z)
    const named = /^\s*[a-zA-Z]\s*\(\s*x\s*(,\s*y\s*)?\)\s*=\s*/.exec(text);
    if (named) {
      const r = read(text.slice(named[0].length));
      return { src: text.slice(named[0].length), solve: named[1] || r.vars.has('y') ? 'z' : 'y', f: three3(r.f), vars: r.vars, bare: true };
    }
    const ts = tokens(text);
    const tuple = tupleOf(ts);
    if (tuple) return curveOf(tuple.map(([a, b]) => readTokens(ts, a, b)), text);
    const { sides, rels } = relations(ts);
    const reads = sides.map(([a, b]) => readTokens(ts, a, b));
    const src = (k: number) => splitEq(text)[k] ?? text;
    if (reads.some((r) => r.vars.has('t'))) throw new Error('t goes in a curve, as (\\cos t, \\sin t)');
    if (!rels.length) {
      const r = reads[0];
      if (r.vars.has('z')) throw new Error('with z in it, write it as an equation (… = 0)');
      if (r.vars.has('r') || r.vars.has('theta')) throw new Error('with r or θ in it, write it as an equation (r = …)');
      return { src: text, solve: r.vars.has('y') ? 'z' : 'y', f: three3(r.f), vars: r.vars, bare: true };
    }
    const vars = new Set(reads.flatMap((r) => [...r.vars]));
    if (!vars.size) throw new Error('nothing in it to plot');
    /** A variable alone on one side (x, y or z), not on the other (nor x or y, by r or θ, unless it's z). */
    const lone = (k: number, other: number): Axis | null => {
      const [a, b] = sides[k], t = ts[a], o = reads[other].vars;
      if (b - a !== 1 || t.t !== 'id' || !'xyz'.includes(t.v) || o.has(t.v as Axis)) return null;
      return t.v === 'z' || !(o.has('r') || o.has('theta')) ? (t.v as Axis) : null;
    };
    /** r alone on one side, and the other in θ alone: a polar curve. */
    const polarCurve = (k: number, other: number): Param | null => {
      const [a, b] = sides[k], t = ts[a], g = reads[other];
      if (b - a !== 1 || t.t !== 'id' || t.v !== 'r' || [...g.vars].some((v) => v !== 'theta')) return null;
      return { at: (th) => { const r = g.f({ theta: th }); return [r * Math.cos(th), r * Math.sin(th)]; }, polar: true };
    };
    if (rels.includes('≠')) throw new Error('≠ isn’t drawn: = or an inequality');
    if (rels.length === 1 && rels[0] === '=') {
      // a variable alone on one side, not on the other: given by it
      for (const [k, other] of [[0, 1], [1, 0]]) {
        const v = lone(k, other);
        if (v) return { src: src(other), solve: v, f: three3(reads[other].f, vars), vars };
      }
      const [l, r] = reads;
      const f = three3((s) => l.f(s) - r.f(s), vars);
      // r = … of θ: drawn as θ goes (in 3D, traced: as x = y^2 is, a surface standing on that curve)
      for (const [k, other] of [[0, 1], [1, 0]]) {
        const curve = polarCurve(k, other);
        if (curve) return { src: text, solve: null, f, vars, curve };
      }
      return { src: text, solve: null, f, vars };
    }
    if (rels.includes('=')) throw new Error('one = a line, or inequalities');
    // inequalities: where they all hold, as where one function of them is below 0
    const parts = rels.map((rel, k) => {
      const [l, r] = [reads[k], reads[k + 1]];
      return rel === '<' || rel === '≤' ? (s: Scope) => l.f(s) - r.f(s) : (s: Scope) => r.f(s) - l.f(s);
    });
    const g: Ev = parts.length === 1 ? parts[0] : (s) => Math.max(...parts.map((p) => p(s)));
    let edge: Region['edge'], curve: Param | undefined;
    if (rels.length === 1)
      for (const [k, other] of [[0, 1], [1, 0]]) {
        const v = lone(k, other);
        if (v) edge = { solve: v, f: three3(reads[other].f, vars) };
        curve ??= polarCurve(k, other) ?? undefined;
      }
    const region: Region = { strict: rels.every((r) => r === '<' || r === '>'), ...(edge ? { edge } : {}), ...(curve ? { curve } : {}) };
    return { src: text, solve: null, f: three3(g, vars), vars, region };
  };
  /** (…, …) or (…, …, …) of t (or θ): a curve; in 2D, its z is 0. */
  const curveOf = (parts: Read[], text: string): Line => {
    const vars = new Set(parts.flatMap((p) => [...p.vars]));
    if (parts.length > 3) throw new Error('a curve is (x, y) or (x, y, z), each of t');
    if ([...vars].some((v) => v !== 't' && v !== 'theta')) throw new Error('a curve’s points are each of t, as (\\cos t, \\sin t)');
    if (vars.has('t') && vars.has('theta')) throw new Error('a curve goes by t or by θ, not both');
    if (!vars.size) throw new Error('a point isn’t drawn: a curve has t in it, as (\\cos t, \\sin t)');
    const polar = vars.has('theta');
    const at = (v: number) => {
      const s = { t: v, theta: v };
      return parts.length === 3 ? parts.map((p) => p.f(s)) : [parts[0].f(s), parts[1].f(s), 0];
    };
    // (three parts: a curve in 3D, so the graph is)
    return { src: text, solve: null, f: () => NaN, vars: new Set(parts.length === 3 ? ['z'] : []), curve: { at, polar } };
  };
  const reads = lines.map(({ text }) => {
    try {
      return readLine(text);
    } catch (e) {
      return e as Error;
    }
  });
  // 3D: something with z in it, or an expression in x and y
  const three = reads.some((r) => !(r instanceof Error) && (r.vars.has('z') || (r.bare && r.solve === 'z')));
  const fns: Fn[] = reads.map((r, k) => {
    const { raw, text } = lines[k];
    if (r instanceof Error) return { src: text, line: raw, f: null, err: r.message };
    const f = r.f;
    // (in 3D, an expression in x alone is a surface too: z = it; and r = … of θ is traced, a
    // surface, as x = y^2 is, so its curve is kept only for one in brackets)
    const curve = r.curve && (!three || !r.vars.has('r')) ? r.curve : undefined;
    const region = r.region && three ? { ...r.region, curve: undefined } : r.region;
    return { src: r.src, line: raw, solve: three && r.bare ? 'z' : r.solve, f: (x, y = 0, z = 0) => f(x, y, z), ...(region ? { region } : {}), ...(curve ? { curve } : {}) };
  });
  return three ? { fns, xr, yr: yr ?? xr, piTicks, three, zr, tr, thr, ranged } : { fns, xr, yr, piTicks, tr, thr, ranged };
}

/** A function of x, y and z from an expression read (with r or θ in it, theirs worked out from x and y; θ from 0 to 2π). */
type Fn3 = (x: number, y: number, z: number) => number;
const three3 = (f: Ev, vars?: Set<Var>): Fn3 =>
  vars && (vars.has('r') || vars.has('theta'))
    ? (x, y, z) => {
        const th = Math.atan2(y, x);
        return f({ x, y, z, r: Math.hypot(x, y), theta: th < 0 ? th + 2 * Math.PI : th });
      }
    : (x, y, z) => f({ x, y, z });

/** Ticks at a round step (1, 2 or 5 times a power of ten; with π, multiples of π/2 or π…) across a range. */
export function ticks(a: number, b: number, want: number, pi = false): { v: number; label: string }[] {
  const span = b - a;
  if (!(span > 0)) return [];
  if (pi) {
    const steps = [Math.PI / 4, Math.PI / 2, Math.PI, 2 * Math.PI, 4 * Math.PI];
    const step = steps.find((s) => span / s <= want) ?? steps[steps.length - 1];
    const out: { v: number; label: string }[] = [];
    for (let k = Math.ceil(a / step - 1e-9); k * step <= b + 1e-9; k++) out.push({ v: k * step, label: piLabel(k * step) });
    return out;
  }
  const raw = span / want, p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p;
  const out: { v: number; label: string }[] = [];
  const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  for (let k = Math.ceil(a / step - 1e-9); k * step <= b + 1e-9; k++) {
    const v = k * step;
    out.push({ v, label: (Math.abs(v) < step / 2 ? 0 : v).toFixed(digits).replace('-', '−') });
  }
  return out;
}

/** A multiple of π as written: π/2, π, 3π/2, −π. */
function piLabel(v: number): string {
  const q = Math.round((v / Math.PI) * 4);
  if (q === 0) return '0';
  const g = (a: number, b: number): number => (b ? g(b, a % b) : a);
  const d = g(Math.abs(q), 4), n = q / d, den = 4 / d;
  const num = Math.abs(n) === 1 ? 'π' : `${Math.abs(n)}π`;
  return `${n < 0 ? '−' : ''}${num}${den === 1 ? '' : `/${den}`}`;
}

export type PlotGeom = {
  /** Each function's curve (a path in box coordinates), in its order (`dash`: an edge not in its region: < or >). */
  curves: { d: string; i: number; dash?: boolean }[];
  /** Each inequality's region, shaded (a path in box coordinates). */
  fills: { d: string; i: number }[];
  /** The axes (where 0 is, else the edge), and the box's frame. */
  axes: { x1: number; y1: number; x2: number; y2: number }[];
  grid: { x1: number; y1: number; x2: number; y2: number }[];
  xticks: { x: number; y: number; label: string }[];
  yticks: { x: number; y: number; label: string }[];
  /** What's wrong with a line that isn't a function. */
  errors: string[];
  /** The plotting area (inside the box, leaving room for tick labels). */
  area: Box;
  /** Data to box: where (x, y) goes. */
  at: (x: number, y: number) => { x: number; y: number };
};

/**
 * Where along an edge (0 to 1) a function crosses 0, from its values at the ends (`a` < 0 or
 * `b` < 0, not both): narrowed down by halves. At a zero it's soon nearly 0; across a pole or
 * a jump (1/x, floor) it stays as large as at the ends, and there's no crossing (null).
 */
function crossing(g: (t: number) => number, a: number, b: number): number | null {
  let lo = 0, hi = 1, fl = a;
  for (let k = 0; k < 10; k++) {
    const mid = (lo + hi) / 2, fm = g(mid);
    if (Number.isNaN(fm)) return null;
    if (fm < 0 === fl < 0) (lo = mid), (fl = fm);
    else hi = mid;
  }
  const t = (lo + hi) / 2, f = g(t);
  return Math.abs(f) <= Math.max(Math.abs(a), Math.abs(b)) * 0.05 ? t : null;
}

/**
 * Is there a break between two points of a curve, values `a` and `b` (a jump, as floor makes, or
 * an asymptote)? Narrowed down by halves, the gap stays as wide however close it's looked at;
 * on a steep curve that goes on, it soon shrinks.
 */
function breaks(g: (t: number) => number, a: number, b: number): boolean {
  let lo = 0, hi = 1, fl = a, fh = b;
  const gap = Math.abs(b - a);
  for (let k = 0; k < 12; k++) {
    const mid = (lo + hi) / 2, fm = g(mid);
    if (!Number.isFinite(fm)) return true;
    // (the half that changes more)
    if (Math.abs(fm - fl) >= Math.abs(fh - fm)) (hi = mid), (fh = fm);
    else (lo = mid), (fl = fm);
  }
  return Math.abs(fh - fl) > gap * 0.5;
}

/**
 * Points along a curve as a path: `v` against `t` (`fn`: its value anywhere), broken where it
 * isn't defined, or where it jumps (an asymptote, floor's steps) rather than just rising steeply.
 */
function sampled(n: number, t: (k: number) => number, v: (k: number) => number, lo: number, hi: number, at: (t: number, v: number) => { x: number; y: number }, fn: (t: number) => number): string {
  let d = '', pen = false, prev = NaN;
  const span = hi - lo;
  for (let k = 0; k <= n; k++) {
    const y = v(k);
    const jump = !Number.isNaN(prev) && !Number.isNaN(y) && Math.abs(y - prev) > span * 0.02 && breaks((u) => fn(t(k - 1) + (t(k) - t(k - 1)) * u), prev, y);
    prev = y;
    if (Number.isNaN(y) || jump) {
      pen = false;
      if (Number.isNaN(y)) continue;
    }
    // (far off the box: held near it, so the line still leaves it at the right angle)
    const p = at(t(k), Math.max(lo - span * 2, Math.min(hi + span * 2, y)));
    d += `${pen ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    pen = true;
  }
  return d;
}

/**
 * A curve by a parameter as a path, from its points at even steps across `[lo, hi]`: broken
 * where it isn't defined, or where it jumps (tan t's asymptote) rather than just moving fast.
 */
function paramPath(c: Param, [lo, hi]: Range, pts: number[][], [x0, x1]: Range, [y0, y1]: Range, at: (x: number, y: number) => { x: number; y: number }): string {
  const n = pts.length - 1, w = x1 - x0, h = y1 - y0;
  // (far off the box: held near it, as `sampled` does)
  const held = (v: number, a: number, b: number) => Math.max(a - (b - a) * 2, Math.min(b + (b - a) * 2, v));
  let d = '', pen = false;
  for (let k = 0; k <= n; k++) {
    const [x, y] = pts[k];
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      pen = false;
      continue;
    }
    if (pen) {
      const [px, py] = pts[k - 1], t = (q: number) => lo + ((hi - lo) * q) / n;
      const along = (a: number) => (u: number) => c.at(t(k - 1) + (t(k) - t(k - 1)) * u)[a];
      if ((Math.abs(x - px) > w * 0.02 && breaks(along(0), px, x)) || (Math.abs(y - py) > h * 0.02 && breaks(along(1), py, y))) pen = false;
    }
    const p = at(held(x, x0, x1), held(y, y0, y1));
    d += `${pen ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    pen = true;
  }
  return d;
}

/**
 * Where `F` is 0, over a grid of nx × ny cells (marching squares): the crossings found on the
 * cells' edges, joined from cell to cell into lines, so each piece is drawn as one smooth line.
 */
export function contour(F: (x: number, y: number) => number, [x0, x1]: [number, number], [y0, y1]: [number, number], nx: number, ny: number): [number, number][][] {
  const X = (i: number) => x0 + ((x1 - x0) * i) / nx, Y = (j: number) => y0 + ((y1 - y0) * j) / ny;
  const v = new Float64Array((nx + 1) * (ny + 1));
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const f = F(X(i), Y(j));
    v[j * (nx + 1) + i] = Number.isFinite(f) ? f : NaN;
  }
  const val = (i: number, j: number) => v[j * (nx + 1) + i];
  // where an edge crosses 0 (none: it doesn't, or F changes sign across a pole there, not a zero)
  const pts = new Map<string, [number, number] | null>();
  const edge = (i1: number, j1: number, i2: number, j2: number): string | null => {
    const key = `${i1},${j1},${i2},${j2}`;
    if (!pts.has(key)) {
      const a = val(i1, j1), b = val(i2, j2);
      let p: [number, number] | null = null;
      if (!Number.isNaN(a) && !Number.isNaN(b) && a < 0 !== b < 0) {
        const along = (t: number): [number, number] => [X(i1) + (X(i2) - X(i1)) * t, Y(j1) + (Y(j2) - Y(j1)) * t];
        const t = crossing((u) => F(...along(u)), a, b);
        if (t !== null) p = along(t);
      }
      pts.set(key, p);
    }
    return pts.get(key) ? key : null;
  };
  const segs: [string, string][] = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const bottom = edge(i, j, i + 1, j), right = edge(i + 1, j, i + 1, j + 1), top = edge(i, j + 1, i + 1, j + 1), left = edge(i, j, i, j + 1);
    const on = [bottom, right, top, left].filter((e): e is string => !!e);
    if (on.length === 2) segs.push([on[0], on[1]]);
    else if (on.length === 4) {
      // a saddle: which corners the middle joins (by the value there)
      const a = val(i, j), mid = (a + val(i + 1, j) + val(i + 1, j + 1) + val(i, j + 1)) / 4;
      if (mid < 0 === a < 0) segs.push([bottom!, right!], [top!, left!]);
      else segs.push([left!, bottom!], [right!, top!]);
    }
  }
  // joined: each crossing is shared by the two cells either side of its edge
  const next = new Map<string, string[]>();
  for (const [a, b] of segs) next.set(a, [...(next.get(a) ?? []), b]), next.set(b, [...(next.get(b) ?? []), a]);
  const used = new Set<string>();
  const lines: [number, number][][] = [];
  const walk = (from: string) => {
    const line = [pts.get(from)!];
    for (let cur = from; ; ) {
      const to = (next.get(cur) ?? []).find((n) => !used.has(cur < n ? `${cur}|${n}` : `${n}|${cur}`));
      if (!to) break;
      used.add(cur < to ? `${cur}|${to}` : `${to}|${cur}`);
      line.push(pts.get(to)!);
      cur = to;
    }
    if (line.length > 1) lines.push(line);
  };
  // (open lines from their ends first, then the closed ones)
  for (const [k, ns] of next) if (ns.length === 1) walk(k);
  for (const k of next.keys()) walk(k);
  return lines;
}

/**
 * Where F is below 0, over a grid of nx × ny cells: the part of each cell inside, as a polygon
 * (its corners inside, and where its edges cross 0, found as `contour` finds them, so the
 * shading meets the edge drawn). Cells wholly inside, side by side in a row, are one rectangle.
 */
export function regionCells(F: (x: number, y: number) => number, [x0, x1]: [number, number], [y0, y1]: [number, number], nx: number, ny: number): [number, number][][] {
  const X = (i: number) => x0 + ((x1 - x0) * i) / nx, Y = (j: number) => y0 + ((y1 - y0) * j) / ny;
  const v = new Float64Array((nx + 1) * (ny + 1));
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const f = F(X(i), Y(j));
    v[j * (nx + 1) + i] = Number.isFinite(f) ? f : NaN;
  }
  const val = (i: number, j: number) => v[j * (nx + 1) + i];
  const inside = (q: number) => q < 0;
  const out: [number, number][][] = [];
  for (let j = 0; j < ny; j++) {
    let run = -1;
    for (let i = 0; i <= nx; i++) {
      const cs: [number, number][] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      const vs = i < nx ? cs.map(([a, b]) => val(a, b)) : [];
      if (i < nx && vs.every(inside)) {
        if (run < 0) run = i;
        continue;
      }
      if (run >= 0) out.push([[X(run), Y(j)], [X(i), Y(j)], [X(i), Y(j + 1)], [X(run), Y(j + 1)]]), (run = -1);
      if (i === nx || !vs.some(inside)) continue;
      const poly: [number, number][] = [];
      for (let k = 0; k < 4; k++) {
        const [a, b] = [vs[k], vs[(k + 1) % 4]], [c, d] = [cs[k], cs[(k + 1) % 4]];
        if (inside(a)) poly.push([X(c[0]), Y(c[1])]);
        if (!Number.isNaN(a) && !Number.isNaN(b) && inside(a) !== inside(b)) {
          const along = (t: number): [number, number] => [X(c[0] + (d[0] - c[0]) * t), Y(c[1] + (d[1] - c[1]) * t)];
          poly.push(along(crossing((u) => F(...along(u)), a, b) ?? 0.5));
        }
      }
      if (poly.length >= 3) out.push(poly);
    }
  }
  return out;
}

/**
 * What a list of values covers: all of it, or (when a few go far off, as near an asymptote)
 * the middle 96% of it.
 */
function extent(vs: number[]): [number, number] {
  const s = vs.filter(Number.isFinite).sort((p, q) => p - q);
  if (!s.length) return [NaN, NaN];
  const mlo = s[Math.floor(s.length * 0.02)], mhi = s[Math.min(s.length - 1, Math.ceil(s.length * 0.98) - 1)];
  return s[s.length - 1] - s[0] > 10 * (mhi - mlo || 1) ? [mlo, mhi] : [s[0], s[s.length - 1]];
}

/**
 * Equations alone, with no range written: the ranges that frame what they draw (null: as they
 * are). `whole`: points of curves drawn whole (by a parameter), not cut off at the edges.
 */
function framed(lines: [number, number][][], whole: number[][], xr: [number, number], yr: [number, number], aspect: number): { xr: [number, number]; yr: [number, number] } | null {
  const ps = lines.flat();
  if (!ps.length && !whole.length) return null;
  const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
  let [a, b, c, d] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // (reaching the edges: it goes on past them, so the ranges stay)
  if (b - a > (xr[1] - xr[0]) * 0.8 || d - c > (yr[1] - yr[0]) * 0.8) return null;
  if (whole.length) {
    const [wa, wb] = extent(whole.map((p) => p[0])), [wc, wd] = extent(whole.map((p) => p[1]));
    if (Number.isNaN(wa)) {
      if (!ps.length) return null;
    } else [a, b, c, d] = [Math.min(a, wa), Math.max(b, wb), Math.min(c, wc), Math.max(d, wd)];
  }
  const cx = (a + b) / 2, cy = (c + d) / 2;
  // a little room round it, the same scale both ways (a circle round)
  let w = Math.max(b - a, (d - c) / aspect, 1e-3) * 1.3, h = w * aspect;
  if (h < (d - c) * 1.3) (h = (d - c) * 1.3), (w = h / aspect);
  return { xr: [cx - w / 2, cx + w / 2], yr: [cy - h / 2, cy + h / 2] };
}

/** A graph laid out in box `b`: its curves sampled (broken where they jump off or aren't defined), its equations traced. */
export function plotGeometry(spec: PlotSpec, b: Box, samples = Math.max(120, Math.round(b.w * 1.5))): PlotGeom {
  const pad = { l: 6, r: 6, t: 6, b: 6 };
  const area: Box = { x: b.x + pad.l, y: b.y + pad.t, w: Math.max(10, b.w - pad.l - pad.r), h: Math.max(10, b.h - pad.t - pad.b) };
  let [x0, x1] = spec.xr;
  const fs = spec.fns.filter((f) => f.f);
  // what each line draws: a curve y = … or x = … (an inequality's edge too, when it's given by
  // one variable), or one traced where it's 0; an inequality's region is shaded besides
  type Curve = { i: number; f: (a: number) => number; dash: boolean };
  const ofX: Curve[] = [], ofY: Curve[] = [], traced: { i: number; f: (x: number, y: number) => number; dash: boolean }[] = [];
  const params: { i: number; c: Param; dash: boolean; pts: number[][]; tr: Range }[] = [];
  for (const fn of fs) {
    const i = spec.fns.indexOf(fn), r = fn.region, dash = !!r?.strict;
    // a curve by a parameter: its points as it goes (a polar inequality's edge too)
    const c = r ? r.curve : fn.curve;
    if (c) {
      const tr = (c.polar ? spec.thr : spec.tr) ?? [0, 2 * Math.PI], n = 720;
      params.push({ i, c, dash, tr, pts: Array.from({ length: n + 1 }, (_, k) => c.at(tr[0] + ((tr[1] - tr[0]) * k) / n)) });
      continue;
    }
    const solve = r ? (r.edge?.solve ?? null) : fn.solve;
    const g = r?.edge ? r.edge.f : (x: number, y: number, z: number) => fn.f!(x, y, z);
    if (solve === 'x') ofY.push({ i, f: (y) => g(0, y, 0), dash });
    else if (solve === null) traced.push({ i, f: (x, y) => fn.f!(x, y), dash });
    else ofX.push({ i, f: (x) => g(x, 0, 0), dash });
  }
  const regions = fs.filter((f) => f.region);
  const aspect = area.h / area.w;
  const gridFor = (w: number) => Math.max(40, Math.min(240, Math.round(w / 2.5)));
  // the values of y = … curves, then the y range: as set, or what they cover (not their far
  // reaches near an asymptote: the middle 96% of what they reach), with a little room; with
  // none, the same scale as x (so a circle is round)
  const vals = ofX.map((c) => Array.from({ length: samples + 1 }, (_, k) => {
    const y = c.f(x0 + ((x1 - x0) * k) / samples);
    return Number.isFinite(y) ? y : NaN;
  }));
  let yr = spec.yr;
  if (!yr && ofX.length) {
    const all = vals.flat().filter((v) => !Number.isNaN(v)).sort((p, q) => p - q);
    if (!all.length) yr = [-1, 1];
    else {
      const lo = all[Math.floor(all.length * 0.02)], hi = all[Math.min(all.length - 1, Math.ceil(all.length * 0.98) - 1)];
      const span = hi - lo || Math.max(1, Math.abs(lo));
      yr = [lo - span * 0.08, hi + span * 0.08];
      // (a range near 0 includes it: the x axis shows)
      if (yr[0] > 0 && yr[0] < span * 0.5) yr[0] = 0;
      if (yr[1] < 0 && -yr[1] < span * 0.5) yr[1] = 0;
    }
  }
  if (!yr) yr = [(-(x1 - x0) * aspect) / 2, ((x1 - x0) * aspect) / 2];
  // equations alone, no range written: framed on what they draw (a small circle not lost in the box)
  const trace = (t: (typeof traced)[number], xr: [number, number], yr: [number, number], nx: number, ny: number) => contour(t.f, xr, yr, nx, ny);
  if (traced.length + params.length === fs.length && fs.length && !regions.length && !spec.ranged) {
    const lines = traced.flatMap((t) => trace(t, [x0, x1], yr!, 60, Math.max(20, Math.round(60 * aspect))));
    const fit = framed(lines, params.flatMap((p) => p.pts), [x0, x1], yr, aspect);
    if (fit) ([x0, x1] = fit.xr), (yr = fit.yr);
  }
  const [y0, y1] = yr;
  const at = (x: number, y: number) => ({ x: area.x + ((x - x0) / (x1 - x0)) * area.w, y: area.y + area.h - ((y - y0) / (y1 - y0)) * area.h });
  const ny = Math.max(120, Math.round(area.h * 1.5));
  const path = (ps: [number, number][], close = false) => ps.map((p, k) => `${k ? 'L' : 'M'}${at(p[0], p[1]).x.toFixed(1)},${at(p[0], p[1]).y.toFixed(1)}`).join('') + (close ? 'Z' : '');
  const curves = [
    ...ofX.map((c, k) => ({ d: sampled(samples, (q) => x0 + ((x1 - x0) * q) / samples, (q) => vals[k][q], y0, y1, at, c.f), i: c.i, dash: c.dash })),
    // x = …: x against y
    ...ofY.map((c) => ({
      d: sampled(ny, (q) => y0 + ((y1 - y0) * q) / ny, (q) => { const x = c.f(y0 + ((y1 - y0) * q) / ny); return Number.isFinite(x) ? x : NaN; }, x0, x1, (y, x) => at(x, y), c.f),
      i: c.i,
      dash: c.dash,
    })),
    ...traced.map((t) => ({ d: trace(t, [x0, x1], [y0, y1], gridFor(area.w), gridFor(area.h)).map((l) => path(l)).join(''), i: t.i, dash: t.dash })),
    ...params.map((p) => ({ d: paramPath(p.c, p.tr, p.pts, [x0, x1], [y0, y1], at), i: p.i, dash: p.dash })),
  ].sort((p, q) => p.i - q.i);
  // (one path for each region: its cells drawn together, so no seams show between them)
  const fills = regions.map((fn) => ({
    d: regionCells((x, y) => fn.f!(x, y), [x0, x1], [y0, y1], gridFor(area.w), gridFor(area.h)).map((poly) => path(poly, true)).join(''),
    i: spec.fns.indexOf(fn),
  }));
  // the axes where 0 is (else along the edge)
  const ax = y0 <= 0 && y1 >= 0 ? at(x0, 0).y : area.y + area.h;
  const ay = x0 <= 0 && x1 >= 0 ? at(0, y0).x : area.x;
  const axes = [
    { x1: area.x, y1: ax, x2: area.x + area.w, y2: ax },
    { x1: ay, y1: area.y, x2: ay, y2: area.y + area.h },
  ];
  const tx = ticks(x0, x1, Math.max(2, Math.round(area.w / 70)), spec.piTicks), ty = ticks(y0, y1, Math.max(2, Math.round(area.h / 45)));
  const grid = [
    ...tx.map((t) => ({ x1: at(t.v, 0).x, y1: area.y, x2: at(t.v, 0).x, y2: area.y + area.h })),
    ...ty.map((t) => ({ x1: area.x, y1: at(0, t.v).y, x2: area.x + area.w, y2: at(0, t.v).y })),
  ];
  // tick labels by the axes (not at 0, where the axes cross)
  const xticks = tx.filter((t) => Math.abs(t.v) > 1e-9 || ay === area.x).map((t) => ({ x: at(t.v, 0).x, y: Math.min(area.y + area.h - 2, ax + 12), label: t.label }));
  const yticks = ty.filter((t) => Math.abs(t.v) > 1e-9 || ax === area.y + area.h).map((t) => ({ x: Math.max(area.x + 2, ay - 4), y: at(0, t.v).y + 4, label: t.label }));
  return { curves, fills, axes, grid, xticks, yticks, errors: spec.fns.filter((f) => f.err).map((f) => `${f.src}: ${f.err}`), area, at };
}

// ── 3D ──

/** How a 3D graph is turned, in degrees: round its upright axis, and looking down from level. */
export type View = [number, number];
export const VIEW: View = [-55, 28];

type Range = [number, number];
/**
 * A patch of a surface in the graph's own coordinates (`mesh`: one of a grid, its edges shown;
 * `wall`: where a region meets a side of the box, which side: its axis × 2, + 1 at its top end).
 */
type Patch3 = { p: number[][]; i: number; mesh: boolean; wall?: number; line?: boolean };
/** A 3D graph's surfaces, and the box they're in: kept while what it plots is the same (turning it only draws them again). */
type Solid = {
  patches: Patch3[];
  ranges: [Range, Range, Range];
  scale: number[];
  /**
   * The patches ready to turn (which way a patch faces doesn't change as it turns): their
   * corners in the -1..1 box, flat (`from`: where each patch's start), and each one's normal.
   */
  units: Float64Array;
  from: Int32Array;
  normals: Float64Array;
};
const solids = new Map<string, Solid>();

/** A polygon cut to the box (the part inside it): each side of the box in turn. */
function clipToBox(p: number[][], lo: number[], hi: number[]): number[][] {
  let out = p;
  for (let a = 0; a < 3; a++) {
    for (const [lim, above] of [[lo[a], true], [hi[a], false]] as const) {
      const inside = (q: number[]) => (above ? q[a] >= lim : q[a] <= lim);
      const kept: number[][] = [];
      for (let k = 0; k < out.length; k++) {
        const c = out[k], d = out[(k + 1) % out.length];
        if (inside(c)) kept.push(c);
        if (inside(c) !== inside(d)) {
          const t = (lim - c[a]) / (d[a] - c[a]);
          kept.push(c.map((x, m) => x + (d[m] - x) * t));
        }
      }
      out = kept;
      if (out.length < 3) return [];
    }
  }
  return out;
}

/** A segment cut to the box (the part inside it; null: none is). */
function clipSegment(p: number[], q: number[], lo: number[], hi: number[]): number[][] | null {
  let a = 0, b = 1;
  for (let k = 0; k < 3; k++) {
    const d = q[k] - p[k];
    for (const [lim, sign] of [[lo[k], -1], [hi[k], 1]] as const) {
      // (where it crosses that side: entering, the start moves up; leaving, the end moves back)
      const num = sign * (lim - p[k]), den = sign * d;
      if (den === 0) {
        if (num < 0) return null;
      } else if (den < 0) a = Math.max(a, num / den);
      else b = Math.min(b, num / den);
    }
  }
  if (a > b) return null;
  return [a, b].map((s) => p.map((v, k) => v + (q[k] - v) * s));
}

/** The six tetrahedra a cube is cut into (round its long diagonal, corner 0 to 7; corner bits: x, y, z). */
const TETS = [[0, 1, 3, 7], [0, 3, 2, 7], [0, 2, 6, 7], [0, 6, 4, 7], [0, 4, 5, 7], [0, 5, 1, 7]];

/**
 * Where F(x, y, z) is 0 in the box (marching tetrahedra): in each cell of an m × m × m grid, the
 * pieces its six tetrahedra cut joined into one polygon, so far fewer patches are drawn. The
 * cuts on a face between two cells are the same either side, so no cracks show between them.
 */
function isosurface(F: (x: number, y: number, z: number) => number, rs: [Range, Range, Range], m: number, i: number): Patch3[] {
  const at = (a: number, k: number) => rs[a][0] + ((rs[a][1] - rs[a][0]) * k) / m;
  const v = new Float64Array((m + 1) ** 3);
  const idx = (x: number, y: number, z: number) => (z * (m + 1) + y) * (m + 1) + x;
  for (let z = 0; z <= m; z++) for (let y = 0; y <= m; y++) for (let x = 0; x <= m; x++) {
    const f = F(at(0, x), at(1, y), at(2, z));
    v[idx(x, y, z)] = Number.isFinite(f) ? f : NaN;
  }
  const out: Patch3[] = [];
  for (let z = 0; z < m; z++) for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
    const cs = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => [x + (c & 1), y + ((c >> 1) & 1), z + ((c >> 2) & 1)]);
    const vs = cs.map(([a, b, c]) => v[idx(a, b, c)]);
    if (vs.some(Number.isNaN)) continue;
    if (vs.every((q) => q < 0) || vs.every((q) => q >= 0)) continue;
    // each cut point by the two corners it lies between (shared by the tetrahedra round that edge)
    const pts = new Map<number, number[]>();
    let ok = true;
    const cut = (a: number, b: number) => {
      const key = a < b ? a * 8 + b : b * 8 + a;
      if (!pts.has(key)) {
        const along = (t: number) => [0, 1, 2].map((d) => at(d, cs[a][d] + (cs[b][d] - cs[a][d]) * t));
        // (a pole, not a zero: no surface here)
        const t = crossing((u) => { const q = along(u); return F(q[0], q[1], q[2]); }, vs[a], vs[b]);
        if (t === null) ok = false;
        pts.set(key, along(t ?? 0.5));
      }
      return key;
    };
    const pieces: number[][] = [];
    for (const t of TETS) {
      const ins = t.filter((c) => vs[c] < 0), outs = t.filter((c) => vs[c] >= 0);
      if (!ins.length || !outs.length) continue;
      if (ins.length === 1 || outs.length === 1) {
        const [lone, rest] = ins.length === 1 ? [ins[0], outs] : [outs[0], ins];
        pieces.push(rest.map((r) => cut(lone, r)));
      } else pieces.push([cut(ins[0], outs[0]), cut(ins[1], outs[0]), cut(ins[1], outs[1]), cut(ins[0], outs[1])]);
    }
    if (!ok) continue;
    // joined: an edge two pieces share is inside the polygon; the ones left go round it
    const count = new Map<string, number>();
    const ekey = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
    for (const pc of pieces) pc.forEach((a, k) => count.set(ekey(a, pc[(k + 1) % pc.length]), (count.get(ekey(a, pc[(k + 1) % pc.length])) ?? 0) + 1));
    const next = new Map<number, number[]>();
    for (const [e, c] of count) {
      if (c !== 1) continue;
      const [a, b] = e.split(',').map(Number);
      next.set(a, [...(next.get(a) ?? []), b]);
      next.set(b, [...(next.get(b) ?? []), a]);
    }
    // (not a simple ring somewhere: the pieces as they are)
    if (![...next.values()].every((n) => n.length === 2)) {
      for (const pc of pieces) out.push({ p: pc.map((k) => pts.get(k)!), i, mesh: false });
      continue;
    }
    const seen = new Set<number>();
    for (const start of next.keys()) {
      if (seen.has(start)) continue;
      const ring: number[] = [];
      for (let cur = start, prev = -1; !seen.has(cur); ) {
        seen.add(cur);
        ring.push(cur);
        const [a, b] = next.get(cur)!;
        [prev, cur] = [cur, a === prev ? b : a];
      }
      if (ring.length >= 3) out.push({ p: ring.map((k) => pts.get(k)!), i, mesh: false });
    }
  }
  return out;
}

/** What a 3D graph plots, as patches in its box (see Solid). */
function solidOf(spec: PlotSpec, n: number): Solid {
  const key = `${n}|${spec.fns.map((f) => f.line).join('\n')}|${spec.xr}|${spec.yr}|${spec.zr}`;
  let s = solids.get(key);
  if (!s) {
    if (solids.size > 32) solids.clear();
    s = buildSolid(spec, n);
    solids.set(key, s);
  }
  return s;
}

function buildSolid(spec: PlotSpec, n: number): Solid {
  const fs = spec.fns.filter((f) => f.f);
  const xr = spec.xr, yr = spec.yr ?? spec.xr;
  // each curve by a parameter: its points as it goes
  const curves = fs.filter((f) => f.curve).map((fn) => {
    const c = fn.curve!, tr = (c.polar ? spec.thr : spec.tr) ?? [0, 2 * Math.PI], m = 400;
    return { i: spec.fns.indexOf(fn), c, tr, pts: Array.from({ length: m + 1 }, (_, k) => c.at(tr[0] + ((tr[1] - tr[0]) * k) / m)) };
  });
  // each surface: given by one variable, or traced where it's 0 (an inequality's edge, so)
  type Surface = { i: number; solve: Axis | null; f: (x: number, y: number, z: number) => number };
  const surfaces: Surface[] = fs.filter((f) => !f.curve).map((fn) => {
    const i = spec.fns.indexOf(fn), edge = fn.region?.edge;
    return edge ? { i, solve: edge.solve, f: edge.f } : { i, solve: fn.solve ?? null, f: (x, y, z) => fn.f!(x, y, z) };
  });
  const heights = surfaces.filter((f) => f.solve === 'z');
  // a surface z = … over an n × n grid of x and y
  const grid = (fn: Surface, a: number, b: number, ra: Range, rb: Range) => Array.from({ length: (n + 1) * (n + 1) }, (_, k) => {
    const q = [0, 0, 0];
    q[a] = ra[0] + ((ra[1] - ra[0]) * (k % (n + 1))) / n;
    q[b] = rb[0] + ((rb[1] - rb[0]) * Math.floor(k / (n + 1))) / n;
    const w = fn.f(q[0], q[1], q[2]);
    return Number.isFinite(w) ? w : NaN;
  });
  const zgrids = heights.map((fn) => grid(fn, 0, 1, xr, yr));
  // the height shown: as set, or what the surfaces z = … reach (not a spike's far end: then
  // the middle 96%), else as y goes
  let zr: Range | null = spec.zr ?? null;
  if (!zr && heights.length) {
    const all = zgrids.flat().filter((v) => !Number.isNaN(v)).sort((p, q) => p - q);
    if (!all.length) zr = [-1, 1];
    else {
      let lo = all[0], hi = all[all.length - 1];
      const mlo = all[Math.floor(all.length * 0.02)], mhi = all[Math.min(all.length - 1, Math.ceil(all.length * 0.98) - 1)];
      if (hi - lo > 10 * (mhi - mlo || 1)) (lo = mlo), (hi = mhi);
      if (hi - lo < 1e-9) (lo -= 1), (hi += 1);
      zr = [lo, hi];
    }
  }
  let ranges: [Range, Range, Range] = [xr, yr, zr ?? yr];
  const traced = surfaces.filter((f) => f.solve === null);
  // (a traced surface: a little coarser than one given by a variable, as it makes many more patches)
  const m = Math.round(n * 0.7);
  // equations and curves alone, no range written: the box framed on what they draw (a small
  // sphere not lost in it; a curve whole, as it isn't cut off at the box)
  if (traced.length + curves.length === fs.length && fs.length && !fs.some((f) => f.region) && !spec.ranged) {
    const ps = traced.flatMap((fn) => isosurface(fn.f, ranges, 14, 0)).flatMap((q) => q.p);
    const lo = [0, 1, 2].map((a) => Math.min(...ps.map((q) => q[a]))), hi = [0, 1, 2].map((a) => Math.max(...ps.map((q) => q[a])));
    // (a surface reaching the box's sides goes on past them: the box stays)
    const reaches = ps.length && Math.max(...[0, 1, 2].map((a) => hi[a] - lo[a])) >= (xr[1] - xr[0]) * 0.8;
    for (let a = 0; a < 3; a++) {
      const [p, q] = extent(curves.flatMap((c) => c.pts.map((pt) => pt[a])));
      if (!Number.isNaN(p)) (lo[a] = Math.min(lo[a], p)), (hi[a] = Math.max(hi[a], q));
    }
    const span = Math.max(...[0, 1, 2].map((a) => hi[a] - lo[a]));
    // (each side as long as what's in it goes, a little more: a helix in a tall box, a sphere a cube)
    if (!reaches && Number.isFinite(span)) {
      const half = (a: number) => Math.max(hi[a] - lo[a], span * 0.3, 1e-3) * 0.6;
      ranges = [0, 1, 2].map((a) => [(lo[a] + hi[a]) / 2 - half(a), (lo[a] + hi[a]) / 2 + half(a)]) as [Range, Range, Range];
    }
  }
  const lo = ranges.map((r) => r[0]), hi = ranges.map((r) => r[1]);
  const patches: Patch3[] = [];
  surfaces.forEach((fn) => {
    const i = fn.i;
    if (fn.solve === null) return void patches.push(...isosurface(fn.f, ranges, m, i));
    // given by one variable: a grid over the other two, each patch cut cleanly where it leaves the box
    const v = fn.solve === 'x' ? 0 : fn.solve === 'y' ? 1 : 2;
    const [a, b] = [0, 1, 2].filter((q) => q !== v);
    const ws = fn.solve === 'z' ? zgrids[heights.indexOf(fn)] : grid(fn, a, b, ranges[a], ranges[b]);
    const span = hi[v] - lo[v];
    for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
      const ks = [j * (n + 1) + k, j * (n + 1) + k + 1, (j + 1) * (n + 1) + k + 1, (j + 1) * (n + 1) + k];
      const w = ks.map((q) => ws[q]);
      if (w.some(Number.isNaN)) continue;
      // (across an asymptote: no wall joining its two sides)
      if (Math.max(...w) - Math.min(...w) > span * 2) continue;
      const p = ks.map((q, c) => {
        const pt = [0, 0, 0];
        pt[a] = ranges[a][0] + ((ranges[a][1] - ranges[a][0]) * (q % (n + 1))) / n;
        pt[b] = ranges[b][0] + ((ranges[b][1] - ranges[b][0]) * Math.floor(q / (n + 1))) / n;
        pt[v] = w[c];
        return pt;
      });
      const cut = clipToBox(p, lo, hi);
      if (cut.length >= 3) patches.push({ p: cut, i, mesh: true });
    }
  });
  // a curve: each step a segment, cut where it leaves the box (and none across a jump)
  for (const { i, c, tr, pts } of curves) {
    const m = pts.length - 1, t = (k: number) => tr[0] + ((tr[1] - tr[0]) * k) / m;
    for (let k = 1; k <= m; k++) {
      const p = pts[k - 1], q = pts[k];
      if (!p.every(Number.isFinite) || !q.every(Number.isFinite)) continue;
      if ([0, 1, 2].some((a) => Math.abs(q[a] - p[a]) > (hi[a] - lo[a]) * 0.05 && breaks((u) => c.at(t(k - 1) + (t(k) - t(k - 1)) * u)[a], p[a], q[a]))) continue;
      const cut = clipSegment(p, q, lo, hi);
      if (cut) patches.push({ p: cut, i, mesh: false, line: true });
    }
  }
  // a region: where it meets each side of the box, so it shows as a solid (its edge, above, and these)
  for (const fn of fs.filter((f) => f.region)) {
    const i = spec.fns.indexOf(fn);
    for (let a = 0; a < 3; a++) for (const top of [0, 1]) {
      const [b, c] = [0, 1, 2].filter((q) => q !== a);
      const at = (u: number, v: number) => {
        const q = [0, 0, 0];
        q[a] = top ? hi[a] : lo[a];
        q[b] = u;
        q[c] = v;
        return q;
      };
      for (const cell of regionCells((u, v) => { const q = at(u, v); return fn.f!(q[0], q[1], q[2]); }, ranges[b], ranges[c], n, n))
        patches.push({ p: cell.map(([u, v]) => at(u, v)), i, mesh: false, wall: a * 2 + top });
    }
  }
  // the box's shape: heights fitted to it, a little flatter than wide; else each side as long as
  // its range (a sphere round), none too thin to see
  const spans = ranges.map((r) => r[1] - r[0]), most = Math.max(...spans);
  const scale = heights.length ? [1, 1, 0.75] : spans.map((s) => Math.max(0.3, s / most));
  // ready to turn: each corner in the -1..1 box, and each patch's normal (Newell's: any polygon)
  const from = new Int32Array(patches.length + 1);
  patches.forEach((q, k) => (from[k + 1] = from[k] + q.p.length));
  const units = new Float64Array(from[patches.length] * 3), normals = new Float64Array(patches.length * 3);
  patches.forEach((q, k) => {
    q.p.forEach(([x, y, z], c) => {
      const o = (from[k] + c) * 3;
      units[o] = ((x - lo[0]) / (hi[0] - lo[0]) * 2 - 1) * scale[0];
      units[o + 1] = ((y - lo[1]) / (hi[1] - lo[1]) * 2 - 1) * scale[1];
      units[o + 2] = ((z - lo[2]) / (hi[2] - lo[2]) * 2 - 1) * scale[2];
    });
    let nx = 0, ny = 0, nz = 0;
    for (let c = from[k]; c < from[k + 1]; c++) {
      const a = c * 3, b = (c + 1 < from[k + 1] ? c + 1 : from[k]) * 3;
      nx += (units[a + 1] - units[b + 1]) * (units[a + 2] + units[b + 2]);
      ny += (units[a + 2] - units[b + 2]) * (units[a] + units[b]);
      nz += (units[a] - units[b]) * (units[a + 1] + units[b + 1]);
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    normals.set([nx / l, ny / l, nz / l], k * 3);
  });
  return { patches, ranges, scale, units, from, normals };
}

export type Plot3dGeom = {
  /**
   * The surfaces' patches, back to front: a path, its function, how lit it is (0–1), and whether
   * its edges show (`pts`: its corners as x, y pairs, for drawing on a canvas instead).
   */
  patches: { d: string; i: number; lit: number; mesh: boolean; pts?: number[]; line?: boolean }[];
  /** The box's edges behind the surfaces, and their grid lines. */
  back: { x1: number; y1: number; x2: number; y2: number }[];
  grid: { x1: number; y1: number; x2: number; y2: number }[];
  /** Tick labels, and each axis's name. */
  ticks: { x: number; y: number; label: string; anchor: 'start' | 'middle' | 'end' }[];
  names: { x: number; y: number; label: string }[];
  errors: string[];
  area: Box;
};

/**
 * A 3D graph laid out in box `b`, turned as `view` says (`n`: patches along each side of a
 * surface; `raw`: each patch's corners as numbers, not a path, for a canvas while it's turned).
 */
export function plot3dGeometry(spec: PlotSpec, b: Box, view: View = VIEW, n = 32, raw = false): Plot3dGeom {
  const area: Box = { x: b.x + 6, y: b.y + 6, w: Math.max(10, b.w - 12), h: Math.max(10, b.h - 12) };
  const solid = solidOf(spec, n);
  const [[x0, x1], [y0, y1], [z0, z1]] = solid.ranges;
  const [sx, sy, sz] = solid.scale;
  // data to a box of -1..1 (each side as long as its scale), turned, then onto the page
  const [az, el] = [(view[0] * Math.PI) / 180, (view[1] * Math.PI) / 180];
  const ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
  const unit = (x: number, y: number, z: number) => [(((x - x0) / (x1 - x0)) * 2 - 1) * sx, (((y - y0) / (y1 - y0)) * 2 - 1) * sy, (((z - z0) / (z1 - z0)) * 2 - 1) * sz];
  /** A point of the box turned: across, up, and towards the viewer. */
  const turn = (u: number, v: number, w: number) => {
    const across = u * ca - v * sa, away = u * sa + v * ca;
    return { across, up: w * ce + away * se, near: -away * ce + w * se };
  };
  // fit the turned box's corners in the area
  const corners: number[][] = [];
  for (const u of [-sx, sx]) for (const v of [-sy, sy]) for (const w of [-sz, sz]) corners.push([u, v, w]);
  const tc = corners.map(([u, v, w]) => turn(u, v, w));
  const minA = Math.min(...tc.map((c) => c.across)), maxA = Math.max(...tc.map((c) => c.across));
  const minU = Math.min(...tc.map((c) => c.up)), maxU = Math.max(...tc.map((c) => c.up));
  // (room round it for the tick labels)
  const k3 = Math.min((area.w - 40) / (maxA - minA), (area.h - 34) / (maxU - minU));
  const cx = area.x + area.w / 2 - ((minA + maxA) / 2) * k3, cy = area.y + area.h / 2 + ((minU + maxU) / 2) * k3;
  const screen = (u: number, v: number, w: number) => {
    const t = turn(u, v, w);
    return { x: cx + t.across * k3, y: cy - t.up * k3, near: t.near };
  };
  const at = (x: number, y: number, z: number) => screen(...(unit(x, y, z) as [number, number, number]));

  // the patches: lit from the viewer's upper left (more from the side than the front, so slopes show)
  const toViewer = [-sa * ce, -ca * ce, se];
  const light = [toViewer[0] * 0.45 - ca * 0.9, toViewer[1] * 0.45 + sa * 0.9, toViewer[2] * 0.45 + 0.35];
  const ll = Math.hypot(...light);
  // each patch turned and onto the page (from the corners ready in the -1..1 box), and how much it
  // faces the light, either side
  const { units, from, normals } = solid;
  const [lx, ly, lz] = light.map((c) => c / ll);
  const patches = solid.patches.map((q, k) => {
    const pts: number[] = [];
    let near = 0;
    for (let c = from[k]; c < from[k + 1]; c++) {
      const u = units[c * 3], v = units[c * 3 + 1], w = units[c * 3 + 2];
      const across = u * ca - v * sa, away = u * sa + v * ca;
      pts.push(cx + across * k3, cy - (w * ce + away * se) * k3);
      near += -away * ce + w * se;
    }
    const lit = Math.min(1, Math.abs(normals[k * 3] * lx + normals[k * 3 + 1] * ly + normals[k * 3 + 2] * lz));
    let d = '';
    if (!raw) for (let c = 0; c < pts.length; c += 2) d += `${c ? 'L' : 'M'}${pts[c].toFixed(1)},${pts[c + 1].toFixed(1)}`;
    // (a curve's segment: a line, not closed)
    return { d: raw ? '' : q.line ? d : d + 'Z', pts: raw ? pts : undefined, i: q.i, lit, mesh: q.mesh, near: near / (from[k + 1] - from[k]), ...(q.line ? { line: true } : {}) };
  });
  // a region's sides on the box: those facing away are behind it (not drawn), those facing the
  // viewer are in front of all else in the box (drawn last)
  const facing = (w: number) => {
    const c = [0, 0, 0];
    c[w >> 1] = (w & 1 ? 1 : -1) * [sx, sy, sz][w >> 1];
    return screen(c[0], c[1], c[2]).near > screen(0, 0, 0).near;
  };
  const shown = patches.filter((q, k) => {
    const w = solid.patches[k].wall;
    if (w === undefined) return true;
    if (!facing(w)) return false;
    q.near = Infinity;
    return true;
  });
  shown.sort((p, q) => p.near - q.near);

  // the box: the three faces at the back (away from the viewer), with grid lines at the ticks
  const tx = ticks(x0, x1, 4, spec.piTicks), ty = ticks(y0, y1, 4, false), tz = ticks(z0, z1, 3, false);
  const sc = [sx, sy, sz];
  const faceBack = (axis: 0 | 1 | 2, side: -1 | 1) => {
    const c = [0, 0, 0];
    c[axis] = side * sc[axis];
    return screen(c[0], c[1], c[2]).near < screen(0, 0, 0).near;
  };
  const xSide = faceBack(0, -1) ? -1 : 1, ySide = faceBack(1, -1) ? -1 : 1, zSide = faceBack(2, -1) ? -1 : 1;
  const X = (s: number) => (s < 0 ? x0 : x1), Y = (s: number) => (s < 0 ? y0 : y1), Z = (s: number) => (s < 0 ? z0 : z1);
  const seg = (a: { x: number; y: number }, c: { x: number; y: number }) => ({ x1: a.x, y1: a.y, x2: c.x, y2: c.y });
  const ring = [[0, 0, 0, 1], [0, 1, 1, 1], [1, 1, 1, 0], [1, 0, 0, 0]];
  const sgn = (q: number) => (q ? 1 : -1);
  const back = [
    // the back x face (x fixed), y face, and floor or ceiling: their outlines
    ...ring.map(([a, bq, c, d]) => seg(at(X(xSide), Y(sgn(a)), Z(sgn(bq))), at(X(xSide), Y(sgn(c)), Z(sgn(d))))),
    ...ring.map(([a, bq, c, d]) => seg(at(X(sgn(a)), Y(ySide), Z(sgn(bq))), at(X(sgn(c)), Y(ySide), Z(sgn(d))))),
    ...ring.map(([a, bq, c, d]) => seg(at(X(sgn(a)), Y(sgn(bq)), Z(zSide)), at(X(sgn(c)), Y(sgn(d)), Z(zSide)))),
  ];
  const grid = [
    ...tx.flatMap((t) => [seg(at(t.v, Y(ySide), z0), at(t.v, Y(ySide), z1)), seg(at(t.v, y0, Z(zSide)), at(t.v, y1, Z(zSide)))]),
    ...ty.flatMap((t) => [seg(at(X(xSide), t.v, z0), at(X(xSide), t.v, z1)), seg(at(x0, t.v, Z(zSide)), at(x1, t.v, Z(zSide)))]),
    ...tz.flatMap((t) => [seg(at(X(xSide), y0, t.v), at(X(xSide), y1, t.v)), seg(at(x0, Y(ySide), t.v), at(x1, Y(ySide), t.v))]),
  ];
  // tick labels along the front edges of the floor (x, y) and an outer upright edge (z), pushed out
  const mid = screen(0, 0, 0);
  const out = (q: { x: number; y: number }, by: number) => {
    const dx = q.x - mid.x, dy = q.y - mid.y, l = Math.hypot(dx, dy) || 1;
    return { x: q.x + (dx / l) * by, y: q.y + (dy / l) * by };
  };
  const label = (q: { x: number; y: number }, text: string, by = 12) => {
    const o = out(q, by);
    return { x: o.x, y: o.y + 3.5, label: text, anchor: (Math.abs(o.x - mid.x) < 8 ? 'middle' : o.x < mid.x ? 'end' : 'start') as 'start' | 'middle' | 'end' };
  };
  const tickList = [
    ...tx.map((t) => label(at(t.v, Y(-ySide), z0), t.label)),
    ...ty.map((t) => label(at(X(-xSide), t.v, z0), t.label)),
  ];
  // z: on the upright edge furthest left on the page
  const uprights = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([u, v]) => ({ u, v, x: at(X(u), Y(v), z0).x }));
  const left = uprights.reduce((p, q) => (q.x < p.x ? q : p));
  for (const t of tz) {
    const q = at(X(left.u), Y(left.v), t.v);
    tickList.push({ x: q.x - 6, y: q.y + 3.5, label: t.label, anchor: 'end' });
  }
  const names = [
    { ...out(at((x0 + x1) / 2, Y(-ySide), z0), 26), label: 'x' },
    { ...out(at(X(-xSide), (y0 + y1) / 2, z0), 26), label: 'y' },
  ].map((q) => ({ ...q, y: q.y + 3.5 }));
  // (two labels where edges meet, at a corner: the first kept, so none overlap)
  const placed: typeof tickList = [];
  for (const t of tickList) if (placed.every((q) => Math.abs(q.x - t.x) > 16 || Math.abs(q.y - t.y) > 10)) placed.push(t);
  const zTop = at(X(left.u), Y(left.v), z1);
  names.push({ x: zTop.x, y: zTop.y - 8, label: 'z' });
  return {
    patches: shown.map(({ near: _, ...q }) => q),
    back,
    grid,
    ticks: placed,
    names,
    errors: spec.fns.filter((f) => f.err).map((f) => `${f.src}: ${f.err}`),
    area,
  };
}

/** Whether a graph's label makes it 3D. */
export const isPlot3d = (label: string | undefined) => !!label && !!parsePlot(label).three;
