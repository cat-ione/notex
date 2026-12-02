// Expressions as typed math writes them (LaTeX), or as older notes have them in plain text,
// read into functions that work them out: a small recursive-descent parser (no eval, as notes
// come from anywhere). Graphs plot what it reads (sketch/plot.ts), and formulas are worked
// out with it (math/definitions.ts).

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
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh, arsinh: Math.asinh, arcosh: Math.acosh, artanh: Math.atanh,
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

/**
 * Words read as one, written as plain text or typed as letters: function names and constants.
 * (Not asin, acos, atan: typed as letters, a sin x is far likelier than arcsin; that's arcsin,
 * \arcsin or \sin^{-1}.)
 */
const WORD = /^(theta|arcsin|arccos|arctan|arsinh|arcosh|artanh|sinh|cosh|tanh|sqrt|cbrt|floor|ceil|round|log2|sign|sin|cos|tan|sec|csc|cot|exp|abs|sgn|min|max|tau|ln|log|lg|pi)/;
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
      // \begin{pmatrix} … \end{pmatrix}: one token each, with the environment's name
      if (name === 'begin' || name === 'end') {
        const m = /^\s*\{\s*([a-zA-Z*]+)\s*\}/.exec(src.slice(i));
        if (m) {
          i += m[0].length;
          out.push({ t: 'cmd', v: `${name}:${m[1]}` });
          continue;
        }
      }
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
    if ('+-*/^_()[]{}|,!=<>&'.includes(c)) {
      out.push({ t: 'op', v: c });
      i++;
      continue;
    }
    throw new Error(`unknown symbol “${c}”`);
  }
  return out;
}

/**
 * The variables' values as an expression is worked out (x, y, z, and a sum's or an integral's
 * own). A sum's, an integral's… is made from the one it's in (Object.create), so what isn't
 * its own is found in that one: nothing is copied for each value worked out.
 */
export type Scope = Record<string, number>;
export type Ev = (s: Scope) => number;
/** A matrix: its rows. */
export type Mat = number[][];
/**
 * An expression read: worked out, and as LaTeX (`br`: in brackets a fraction or a script
 * doesn't need). `m`: it's a matrix (or a vector), worked out by this instead (`f` then has no
 * value); which it is is known as it's read, so working out a number costs nothing more.
 */
export type Expr = { f: Ev; tex: string; br?: boolean; m?: (s: Scope) => Mat };
/** An expression read whole, the plot's variables in it, and (`params`) the letters it took as parameters. */
export type Read = Expr & { vars: Set<Var>; params: Set<string> };
/** A value: a number, or a matrix. */
export type Value = number | Mat;
/** What's defined in a note (a = 2, f(x) = x^2): by name as written (a, a_1, \alpha), each value, and each function. */
export type Defs = { vals: Map<string, Value>; fns: Map<string, { params: string[]; body: Read }> };
/**
 * How to read: with the note's definitions (`defs`); `free`: a letter it doesn't know is a
 * parameter (a graph's slider), not an error; `eval`: x, y, z, t, r and θ are letters like any
 * other (from the definitions), not a graph's variables; `bound`: letters given values from
 * outside (a function's own, as f(x) = … is read).
 */
export type ReadOpts = { defs?: Defs; free?: boolean; eval?: boolean; bound?: string[] };

/** No value: what a matrix's `f` gives. */
const none: Ev = () => NaN;
const dims = (a: Mat) => `${a.length}×${a[0]?.length ?? 0}`;
const isVector = (a: Mat) => a.length === 1 || a[0]?.length === 1;
const entries = (a: Mat) => a.flat();
function madd(a: Mat, b: Mat, k: number): Mat {
  if (a.length !== b.length || a[0].length !== b[0].length) throw new Error(`a ${dims(a)} and a ${dims(b)} matrix can’t be added`);
  return a.map((r, i) => r.map((v, j) => v + k * b[i][j]));
}
function mmul(a: Mat, b: Mat): Mat {
  if (a[0].length !== b.length) throw new Error(`a ${dims(a)} matrix can’t be multiplied by a ${dims(b)} one`);
  return a.map((r) => b[0].map((_, j) => r.reduce((acc, v, k) => acc + v * b[k][j], 0)));
}
const mscale = (a: Mat, k: number): Mat => a.map((r) => r.map((v) => v * k));
const transpose = (a: Mat): Mat => a[0].map((_, j) => a.map((r) => r[j]));
const identity = (n: number): Mat => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
/** A matrix brought to row echelon form (partial pivoting): the rows, the number of swaps, and the pivots' columns. */
function echelon(a: Mat): { r: Mat; swaps: number; pivots: number[] } {
  const r = a.map((row) => [...row]), pivots: number[] = [];
  let swaps = 0, row = 0;
  const eps = 1e-12 * Math.max(1, ...entries(a).map(Math.abs));
  for (let c = 0; c < (r[0]?.length ?? 0) && row < r.length; c++) {
    let p = row;
    for (let k = row + 1; k < r.length; k++) if (Math.abs(r[k][c]) > Math.abs(r[p][c])) p = k;
    if (Math.abs(r[p][c]) <= eps) continue;
    if (p !== row) ([r[p], r[row]] = [r[row], r[p]]), swaps++;
    for (let k = row + 1; k < r.length; k++) {
      const f = r[k][c] / r[row][c];
      for (let j = c; j < r[k].length; j++) r[k][j] -= f * r[row][j];
    }
    pivots.push(c);
    row++;
  }
  return { r, swaps, pivots };
}
function det(a: Mat): number {
  if (a.length !== a[0].length) throw new Error(`a ${dims(a)} matrix has no determinant: it isn’t square`);
  const { r, swaps, pivots } = echelon(a);
  if (pivots.length < a.length) return 0;
  return r.reduce((p, row, i) => p * row[i], swaps % 2 ? -1 : 1);
}
function inverse(a: Mat): Mat {
  const n = a.length;
  if (n !== a[0].length) throw new Error(`a ${dims(a)} matrix has no inverse: it isn’t square`);
  // (Gauss–Jordan on the matrix beside the identity)
  const { r, pivots } = echelon(a.map((row, i) => [...row, ...identity(n)[i]]));
  if (pivots.length < n || pivots[n - 1] >= n) throw new Error('it has no inverse: its determinant is 0');
  for (let i = n - 1; i >= 0; i--) {
    const p = r[i][i];
    for (let j = 0; j < 2 * n; j++) r[i][j] /= p;
    for (let k = 0; k < i; k++) {
      const f = r[k][i];
      for (let j = 0; j < 2 * n; j++) r[k][j] -= f * r[i][j];
    }
  }
  return r.map((row) => row.slice(n));
}
function mpow(a: Mat, p: number): Mat {
  if (a.length !== a[0].length) throw new Error(`a ${dims(a)} matrix has no powers: it isn’t square`);
  if (!Number.isInteger(p)) throw new Error('a matrix can only be raised to a whole-number power');
  let base = p < 0 ? inverse(a) : a, out = identity(a.length);
  for (let k = Math.abs(p); k > 0; k >>= 1) {
    if (k & 1) out = mmul(out, base);
    base = mmul(base, base);
  }
  return out;
}
/** |v| of a vector (its length), or of a square matrix (its determinant). */
const absOf = (a: Mat) => (isVector(a) ? Math.hypot(...entries(a)) : det(a));
/** Functions of a matrix, by name: \det A, \operatorname{tr} A, \operatorname{rank} A. */
const MAT_FUNCS: Record<string, (a: Mat) => number> = {
  det,
  tr: (a) => {
    if (a.length !== a[0].length) throw new Error(`a ${dims(a)} matrix has no trace: it isn’t square`);
    return a.reduce((s, r, i) => s + r[i], 0);
  },
  rank: (a) => echelon(a).pivots.length,
  rk: (a) => echelon(a).pivots.length,
};
/** Greek letters, as a name a value can be given (\alpha = 2): not π and τ, which are numbers. */
const GREEK = new Set('alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi rho sigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega'.split(' ').filter((g) => g !== 'tau'));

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
    else if (t.t === 'cmd' && (t.v === 'left' || t.v.startsWith('begin:'))) depth++;
    else if (t.t === 'cmd' && (t.v === 'right' || t.v.startsWith('end:'))) depth--;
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
export function readTokens(ts: Tok[], a: number, b: number, opts: ReadOpts = {}): Read {
  let i = a, end = b, inAbs = 0;
  /** The letters a sum or an integral gives values to, inside it (and a function's own). */
  const bound: string[] = [...(opts.bound ?? [])];
  const vars = new Set<Var>(), params = new Set<string>();
  const defs = opts.defs;
  /** A number, where a matrix can't go (`what`: where, to say so). */
  const num = (e: Expr, what: string): Expr => {
    if (e.m) throw new Error(`a matrix can’t go in ${what}`);
    return e;
  };
  const peek = (k = 0) => (i + k < end ? ts[i + k] : undefined);
  const isOp = (v: string, k = 0) => { const t = peek(k); return t?.t === 'op' && t.v === v; };
  const isCmd = (v: string, k = 0) => { const t = peek(k); return t?.t === 'cmd' && t.v === v; };
  const expectOp = (v: string) => {
    if (!isOp(v)) throw new Error(`missing “${v}”`);
    i++;
  };
  /** Where what opens at `from` closes (`open` and `close`: how to know each), or an error. */
  const closing = (from: number, open: (t: Tok) => boolean, close: (t: Tok) => boolean, what: string) => {
    let depth = 0;
    for (let k = from; k < end; k++) {
      if (open(ts[k]) && (k === from || !close(ts[k]))) depth++;
      else if (close(ts[k]) && !--depth) return k;
    }
    throw new Error(`missing “${what}”`);
  };
  const op = (v: string) => (t: Tok) => t.t === 'op' && t.v === v;
  const cmdIs = (v: string) => (t: Tok) => t.t === 'cmd' && t.v === v;
  /** Read what's between `from` and `to` (as a group: its own end), then carry on after `to` + `skip`. */
  const within = <T>(from: number, to: number, read: () => T, skip = 1): T => {
    const outer = end;
    i = from;
    end = to;
    const r = read();
    if (i < end) throw new Error(`unexpected “${tokText(ts[i])}”`);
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
  const script = (): Expr => num(isOp('{') ? group() : unary(), 'a power');
  /** A limit or a base: a `{…}` group, or one thing alone (\int_0^1: the 0, not 0 to the 1). */
  const limit = (): Expr => {
    if (isOp('{')) return num(group(), 'a limit');
    if (!isOp('-')) return num(factorialOf(atom()), 'a limit');
    i++;
    const a = num(factorialOf(atom()), 'a limit');
    return { f: (s) => -a.f(s), tex: `-${a.tex}` };
  };
  /** l times r: numbers, a number and a matrix, two matrices (u · v of two vectors: their dot product; u × v of two in 3D: their cross product). */
  const times = (l: Expr, r: Expr, tex: string, how: 'cdot' | 'times' | ''): Expr => {
    if (!l.m && !r.m) return { f: (s) => l.f(s) * r.f(s), tex };
    if (!l.m || !r.m) {
      const [k, m] = l.m ? [r, l.m] : [l, r.m!];
      return { f: none, m: (s) => mscale(m(s), k.f(s)), tex };
    }
    const lm = l.m, rm = r.m;
    if (how === 'cdot') {
      // (two vectors the same length: a number)
      return {
        f: (s) => {
          const u = lm(s), v = rm(s);
          if (!isVector(u) || !isVector(v) || entries(u).length !== entries(v).length) return NaN;
          return entries(u).reduce((acc, x, k) => acc + x * entries(v)[k], 0);
        },
        ...(dotOrProduct(lm, rm) ? {} : { m: (s: Scope) => mmul(lm(s), rm(s)) }),
        tex,
      };
    }
    if (how === 'times')
      return {
        f: none,
        m: (s) => {
          const u = lm(s), v = rm(s);
          if (!isVector(u) || !isVector(v) || entries(u).length !== 3 || entries(v).length !== 3) return mmul(u, v);
          const [a1, a2, a3] = entries(u), [b1, b2, b3] = entries(v);
          const c = [a2 * b3 - a3 * b2, a3 * b1 - a1 * b3, a1 * b2 - a2 * b1];
          return u.length === 1 ? [c] : c.map((x) => [x]);
        },
        tex,
      };
    return { f: none, m: (s) => mmul(lm(s), rm(s)), tex };
  };
  /**
   * Whether u · v is a dot product (two vectors) rather than a matrix product: known only once
   * they're worked out, so tried with nothing in scope (a matrix written out, or a defined one).
   */
  const dotOrProduct = (lm: (s: Scope) => Mat, rm: (s: Scope) => Mat): boolean => {
    try {
      const u = lm({}), v = rm({});
      return isVector(u) && isVector(v) && entries(u).length === entries(v).length;
    } catch {
      return true;
    }
  };
  const isFunc = (t: Tok | undefined) => (t?.t === 'id' || t?.t === 'cmd') && t.v in FUNCS;
  /** Can this token start a factor (for a product written without ·: 2x, x(x+1), 2 sin x)? */
  const startsFactor = (t: Tok | undefined) =>
    !!t && (t.t === 'num' || t.t === 'id' || (t.t === 'op' && '([{|'.includes(t.v)) || (t.t === 'cmd' && !relOf(t) && !['cdot', 'times', 'div', 'right', 'rfloor', 'rceil', 'rvert', 'rVert', '}', 'infty', 'pm', 'mp'].includes(t.v)));

  // sum := product (± product)*
  function sum(): Expr {
    let a = product(false);
    while (isOp('+') || isOp('-')) {
      const o = ts[i++] as { v: string }, l = a.f, r = product(false), tex = `${a.tex}${o.v}${r.tex}`;
      if (a.m || r.m) {
        if (!a.m || !r.m) throw new Error('a matrix and a number can’t be added');
        const lm = a.m, rm = r.m, k = o.v === '+' ? 1 : -1;
        a = { f: none, m: (s) => madd(lm(s), rm(s), k), tex };
      } else a = { f: o.v === '+' ? (s) => l(s) + r.f(s) : (s) => l(s) - r.f(s), tex };
    }
    return a;
  }
  // product := unary (( * | / | · | × | ÷ | nothing ) unary)*; as a function's argument without
  // brackets (or what a sum adds up), it stops at the next function (sin x cos x is sin(x)·cos(x))
  function product(arg: boolean): Expr {
    let a = unary();
    for (;;) {
      const mul = isOp('*') || isCmd('cdot') || isCmd('times'), over = isOp('/') || isCmd('div');
      if (mul || over) {
        const how = isCmd('cdot') ? 'cdot' : isCmd('times') ? 'times' : '';
        i++;
        const l = a, r = unary();
        if (mul) a = times(l, r, `${l.tex}${how === 'times' ? '\\times ' : '\\cdot '}${r.tex}`, how);
        else {
          num(r, 'a fraction’s bottom (multiply by its inverse, A^{-1})');
          const tex = `\\frac{${bare(l)}}{${bare(r)}}`;
          a = l.m ? { f: none, m: ((lm) => (s: Scope) => mscale(lm(s), 1 / r.f(s)))(l.m), tex } : { f: (s) => l.f(s) / r.f(s), tex };
        }
      } else if (startsFactor(peek()) && !(arg && isFunc(peek())) && !(isOp('|') && inAbs > 0)) {
        const l = a, r = unary();
        // (a number after something is written with a dot: 2·3, not 23)
        a = times(l, r, `${l.tex}${/^[\d.]/.test(r.tex) ? '\\cdot ' : ' '}${r.tex}`, '');
      } else return a;
    }
  }
  // unary := -unary | power (so -x^2 is -(x^2))
  function unary(): Expr {
    if (isOp('-')) {
      i++;
      const a = unary();
      return a.m ? { f: none, m: ((m) => (s: Scope) => mscale(m(s), -1))(a.m), tex: `-${a.tex}` } : { f: (s) => -a.f(s), tex: `-${a.tex}` };
    }
    if (isOp('+')) {
      i++;
      return unary();
    }
    return power();
  }
  // power := factorial (^ script)?  (to the right: 2^3^2 is 2^9); a matrix's: A^2, A^{-1}, A^T
  function power(): Expr {
    const a = factorialOf(atom());
    if (isOp('^')) {
      i++;
      // A^T, A^{T}, A^\top: transposed
      const T = (t: Tok | undefined) => (t?.t === 'id' && t.v === 'T') || (t?.t === 'cmd' && (t.v === 'top' || t.v === 'intercal'));
      if (a.m && (T(peek()) || (isOp('{') && T(peek(1)) && isOp('}', 2)))) {
        i += isOp('{') ? 3 : 1;
        const m = a.m;
        return { f: none, m: (s) => transpose(m(s)), tex: `${a.tex}^{T}` };
      }
      const b = script();
      if (a.m) {
        const m = a.m;
        return { f: none, m: (s) => mpow(m(s), b.f(s)), tex: `${a.tex}^{${bare(b)}}` };
      }
      return { f: (s) => Math.pow(a.f(s), b.f(s)), tex: `${a.tex}^{${bare(b)}}` };
    }
    return a;
  }
  /** x!, x!!… after a thing. */
  function factorialOf(a: Expr): Expr {
    while (isOp('!')) {
      i++;
      const x = num(a, 'a factorial');
      a = { f: (s) => factorial(x.f(s)), tex: `${x.tex}!` };
    }
    return a;
  }
  /** A value given in the note (a number or a matrix), as an expression. */
  const valueOf = (v: Value, tex: string): Expr => {
    if (typeof v === 'number') return { f: () => v, tex };
    return { f: none, m: () => v.map((r) => [...r]), tex };
  };
  /**
   * A letter (or a name: a_1, \alpha): a variable of the graph, one a sum or an integral gives
   * values to, a value the note gives it, a constant, or (`free`) a parameter.
   */
  function letter(v: string): Expr {
    const tex = v === 'theta' ? '\\theta ' : v.startsWith('\\') ? `${v} ` : v;
    if (bound.includes(v)) return { f: (s) => s[v], tex };
    if (!opts.eval && (v === 'x' || v === 'y' || v === 'z' || v === 't' || v === 'r' || v === 'theta')) return vars.add(v), { f: (s) => s[v], tex };
    const d = defs?.vals.get(v);
    if (d !== undefined) return valueOf(d, tex);
    if (v in CONSTS) {
      const c = CONSTS[v];
      return { f: () => c, tex: TEX_CONSTS[v] ?? v };
    }
    if (opts.free && !opts.eval) return params.add(v), { f: (s) => s[v], tex };
    if (opts.eval) throw new Error(`${v.replace(/^\\/, '')} has no value yet: give it one first (${v.replace(/^\\/, '')} = 2)`);
    throw new Error(`unknown letter “${v}” (graphs use x, y, z, t, r and θ)`);
  }
  /** A name's subscript after `_` (a_1, a_{12}, x_n), read as part of the name; null (nothing read) if it isn't one. */
  function subName(): string | null {
    if (!isOp('_') || !(defs || opts.free)) return null;
    const simple = (t: Tok | undefined) => t?.t === 'num' || (t?.t === 'id' && t.v.length === 1);
    if (simple(peek(1))) {
      const t = peek(1)!;
      i += 2;
      return String(t.v);
    }
    if (isOp('{', 1)) {
      let k = i + 2, name = '';
      for (; k < end && simple(ts[k]); k++) name += String(ts[k].v);
      if (name && ts[k]?.t === 'op' && (ts[k] as { v: string }).v === '}') {
        i = k + 1;
        return name;
      }
    }
    return null;
  }
  /** A function the note defines (f(x) = x^2), called: f(3), g(x, 2). */
  function call(name: string): Expr {
    const fn = defs!.fns.get(name)!;
    const as = args().map((x) => num(x, 'a function’s value'));
    if (as.length !== fn.params.length) throw new Error(`${name} takes ${fn.params.length} value${fn.params.length > 1 ? 's' : ''}`);
    const body = fn.body, ps = fn.params;
    const scope = (s: Scope) => {
      const inner: Scope = {};
      for (let k = 0; k < ps.length; k++) inner[ps[k]] = as[k].f(s);
      return inner;
    };
    const tex = `${name.startsWith('\\') ? name + ' ' : name}\\left(${as.map((x) => x.tex).join(',')}\\right)`;
    if (body.m) {
      const m = body.m;
      return { f: none, m: (s) => m(scope(s)), tex };
    }
    return { f: (s) => body.f(scope(s)), tex };
  }
  /** Brackets of a kind round an expression: grouping, |…| (a vector's length, a matrix's determinant), ‖…‖, ⌊…⌋, ⌈…⌉. */
  function wrapped(kind: string, e: Expr): Expr {
    if (kind === 'abs' || kind === 'norm') {
      const tex = kind === 'abs' ? `\\left|${e.tex}\\right|` : `\\left\\|${e.tex}\\right\\|`;
      if (e.m) {
        const m = e.m;
        return { f: kind === 'abs' ? (s) => absOf(m(s)) : (s) => Math.hypot(...entries(m(s))), tex };
      }
      return { f: (s) => Math.abs(e.f(s)), tex };
    }
    if (kind === 'floor') return num(e, 'a floor'), { f: (s) => Math.floor(e.f(s)), tex: `\\left\\lfloor ${e.tex}\\right\\rfloor ` };
    if (kind === 'ceil') return num(e, 'a ceiling'), { f: (s) => Math.ceil(e.f(s)), tex: `\\left\\lceil ${e.tex}\\right\\rceil ` };
    return { f: e.f, ...(e.m ? { m: e.m } : {}), tex: `\\left(${e.tex}\\right)`, br: true };
  }
  /** What a bracket opening is: grouping, |…|, ‖…‖, ⌊…⌋, ⌈…⌉ (null: not one). */
  const bracketKind = (t: Tok | undefined): string | null => {
    if (!t) return null;
    if (t.t === 'op') return '([{'.includes(t.v) ? 'group' : t.v === '|' ? 'abs' : null;
    if (t.t === 'cmd') return t.v === '{' ? 'group' : ['lvert', 'vert'].includes(t.v) ? 'abs' : ['|', 'lVert', 'Vert'].includes(t.v) ? 'norm' : t.v === 'lfloor' ? 'floor' : t.v === 'lceil' ? 'ceil' : null;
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
    const as = args().map((x) => num(x, name));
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
          throw new Error(`a ${what} needs a variable and a starting value, like _{n=1}`);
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
    if (!lo || hi === undefined) throw new Error(`a ${what} needs both limits, like _{n=1}^{10}`);
    return { v, lo, hi };
  }
  /** ∑ or ∏ of what follows, over its letter. */
  function series(prod: boolean): Expr {
    const what = prod ? 'product' : 'sum';
    const { v, lo, hi } = limits(what);
    bound.push(v);
    const body = num(product(true), `a ${what}`);
    bound.pop();
    const f: Ev = (s) => {
      const a = Math.ceil(lo.f(s) - 1e-9), b = hi ? Math.floor(hi.f(s) + 1e-9) : Infinity;
      if (!Number.isFinite(a) || Number.isNaN(b) || b - a > 1e5 && hi) return NaN;
      const inner: Scope = Object.create(s);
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
    if (!lo || !hi) throw new Error('an integral needs both limits, like \\int_0^1');
    // its d (dx, dt…): the end of what it integrates (an integral in it, \int\int f\,dx\,dy,
    // has the first d: its own is the one after)
    let depth = 0, inner = 0, k = i;
    for (; k < end - 1; k++) {
      const t = ts[k];
      if (t.t === 'op' && '([{'.includes(t.v)) depth++;
      else if (t.t === 'op' && ')]}'.includes(t.v)) depth--;
      else if (!depth && t.t === 'cmd' && t.v === 'int') inner++;
      else if (!depth && t.t === 'id' && t.v === 'd' && ts[k + 1].t === 'id' && (ts[k + 1] as { v: string }).v.length === 1) {
        if (!inner) break;
        inner--;
        k++;
      }
    }
    if (k >= end - 1) throw new Error('an integral needs dx, dt or similar at the end');
    const v = (ts[k + 1] as { v: string }).v;
    bound.push(v);
    const body = num(within(i, k, sum, 2), 'an integral');
    bound.pop();
    const [a, b] = [lo, hi];
    const f: Ev = (s) => {
      const from = a.f(s), to = b.f(s), n = 64, h = (to - from) / n;
      if (!Number.isFinite(h)) return NaN;
      const inner: Scope = Object.create(s);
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
  function derivative(top: [number, number], den: [number, number]): Expr | null {
    const isD = (t: Tok | undefined) => (t?.t === 'id' && t.v === 'd') || (t?.t === 'cmd' && t.v === 'partial');
    const order = (k: number): [number, number] => {
      // d^{2} or d^2: the order, and where what follows starts
      if (!(ts[k]?.t === 'op' && (ts[k] as { v: string }).v === '^')) return [1, k];
      const t = ts[k + 1];
      if (t?.t === 'num') return [t.v, k + 2];
      if (t?.t === 'op' && t.v === '{' && ts[k + 2]?.t === 'num' && ts[k + 3]?.t === 'op') return [(ts[k + 2] as { v: number }).v, k + 4];
      return [0, k];
    };
    if (!isD(ts[top[0]]) || !isD(ts[den[0]])) return null;
    const [n, rest] = order(top[0] + 1);
    const vt = ts[den[0] + 1];
    if (!n || n > 3 || vt?.t !== 'id' || vt.v.length !== 1) return null;
    const [n2, after] = order(den[0] + 2);
    if (after !== den[1] || (n2 !== 1 && n2 !== n)) return null;
    const v = vt.v;
    // (worked out where it is: at the value the note gives the letter)
    let at0: number | null = null;
    if (!bound.includes(v)) {
      if (opts.eval) {
        const p = defs?.vals.get(v);
        if (typeof p !== 'number') throw new Error(`d/d${v} needs a value for ${v} first, like ${v} = 2`);
        at0 = p;
      } else if (v === 'x' || v === 'y' || v === 'z' || v === 't' || v === 'r') vars.add(v);
      else throw new Error(`unknown letter “${v}” (graphs use x, y, z, t, r and θ)`);
    }
    // what's differentiated: in the top (\frac{d x^2}{dx}), else what follows
    const resume = i;
    if (at0 !== null) bound.push(v);
    const g = num(rest < top[1] ? within(rest, top[1], sum, 0) : product(true), 'a derivative');
    if (at0 !== null) bound.pop();
    if (rest < top[1]) i = resume;
    const p0 = at0;
    // (a scope of its own, the rest of it as it was: the letter moved a little)
    const at = (s: Scope, d: number) => {
      const inner: Scope = Object.create(s);
      inner[v] = (p0 ?? s[v]) + d;
      return g.f(inner);
    };
    const f: Ev = (s) => {
      const h = (n === 1 ? 1e-5 : 1e-3) * Math.max(1, Math.abs(p0 ?? s[v]));
      if (n === 1) return (at(s, h) - at(s, -h)) / (2 * h);
      if (n === 2) return (at(s, h) - 2 * at(s, 0) + at(s, -h)) / (h * h);
      return (at(s, 2 * h) - 2 * at(s, h) + 2 * at(s, -h) - at(s, -2 * h)) / (2 * h * h * h);
    };
    const d = ts[top[0]].t === 'cmd' ? '\\partial ' : 'd';
    return { f, tex: `\\frac{${d}${n > 1 ? `^{${n}}` : ''}}{${d}${v}${n > 1 ? `^{${n}}` : ''}}\\left(${g.tex}\\right)` };
  }
  /**
   * A name as written: a letter or a Greek one, with its subscript (a_1) if it has one; called,
   * when it's a function the note defines (f(3)); \operatorname{tr} A and the like.
   */
  function named(v: string): Expr {
    if (v in MAT_FUNCS && !defs?.vals.has(v)) return matFunc(v);
    const sub = subName();
    const name = sub === null ? v : `${v}_${sub}`;
    if (defs?.fns.has(name) && (isOp('(') || (isCmd('left') && isOp('(', 1)))) return call(name);
    return letter(name);
  }
  /** \det A, \operatorname{tr} A, \operatorname{rank} A: a number from a matrix. */
  function matFunc(name: string): Expr {
    const [a] = args();
    if (!a?.m) throw new Error(`${name === 'det' ? '\\det' : name} is of a matrix`);
    const m = a.m, g = MAT_FUNCS[name];
    return { f: (s) => g(m(s)), tex: `${name === 'det' ? '\\det' : `\\operatorname{${name}}`}${a.br ? a.tex : ` ${a.tex}`}` };
  }
  /**
   * \begin{…} … \end{…} (its \begin just read): a matrix, its entries worked out (vmatrix: its
   * determinant), or cases: the value of the first whose condition holds.
   */
  function environment(env: string): Expr {
    const j = closing(i - 1, cmdIs(`begin:${env}`), cmdIs(`end:${env}`), `\\end{${env}}`);
    // (an array's columns, as {cc|c}: not an entry)
    if (env === 'array' && isOp('{')) i = closing(i, op('{'), op('}'), '}') + 1;
    // its rows at \\, their cells at &, not inside brackets or another environment
    const rows: [number, number][][] = [];
    let row: [number, number][] = [], from = i, depth = 0;
    for (let k = i; k < j; k++) {
      const t = ts[k];
      if ((t.t === 'op' && '([{'.includes(t.v)) || (t.t === 'cmd' && (t.v === 'left' || t.v.startsWith('begin:')))) depth++;
      else if ((t.t === 'op' && ')]}'.includes(t.v)) || (t.t === 'cmd' && (t.v === 'right' || t.v.startsWith('end:')))) depth--;
      else if (!depth && t.t === 'op' && t.v === '&') row.push([from, k]), (from = k + 1);
      else if (!depth && t.t === 'cmd' && t.v === '\\') row.push([from, k]), rows.push(row), (row = []), (from = k + 1);
    }
    row.push([from, j]);
    // (\\ after the last row: no row after it)
    if (!(rows.length && row.length === 1 && from === j)) rows.push(row);
    const cell = ([p, q]: [number, number]): Expr => (p === q ? { f: () => 0, tex: '' } : within(p, q, sum, 0));
    let out: Expr;
    if (env === 'cases') out = cases(rows, cell);
    else if (/^([pbvBV]?matrix|smallmatrix|array)$/.test(env)) {
      const cells = rows.map((r) => r.map((c) => num(cell(c), 'a matrix’s entry')));
      const cols = Math.max(...cells.map((r) => r.length));
      const m = (s: Scope) => cells.map((r) => Array.from({ length: cols }, (_, c) => (r[c] ? r[c].f(s) : 0)));
      const tex = `\\begin{${env}}${cells.map((r) => r.map((c) => c.tex).join(' & ')).join(' \\\\ ')}\\end{${env}}`;
      out = env === 'vmatrix' ? { f: (s) => det(m(s)), tex } : env === 'Vmatrix' ? { f: (s) => Math.hypot(...entries(m(s))), tex } : { f: none, m, tex };
    } else throw new Error(`unknown environment \\begin{${env}}`);
    i = j + 1;
    return out;
  }
  /** Cases: each row a value and its condition (x < 0, 0 ≤ x < 1; if…; otherwise, or none: always). */
  function cases(rows: [number, number][][], cell: (c: [number, number]) => Expr): Expr {
    const pieces = rows.map(([[p, q], cond]) => {
      // (a comma after the value, as some write it: x^2, & x < 0)
      if (q > p && ts[q - 1].t === 'op' && (ts[q - 1] as { v: string }).v === ',') q--;
      return { value: num(cell([p, q]), 'cases'), test: cond ? condition(cond) : null, tex: cond ? `${cell([p, q]).tex} & ${tokTex(cond)}` : cell([p, q]).tex };
    });
    return {
      f: (s) => {
        for (const pc of pieces) if (!pc.test || pc.test(s)) return pc.value.f(s);
        return NaN;
      },
      tex: `\\begin{cases}${pieces.map((pc) => pc.tex).join(' \\\\ ')}\\end{cases}`,
    };
  }
  /** A case's condition: comparisons (x < 0, 0 \le x < 1), after a word or none (if, for); null for always (otherwise, or nothing). */
  function condition([p, q]: [number, number]): ((s: Scope) => boolean) | null {
    const word = (k: number, ws: string[]) => ts[k]?.t === 'id' && ws.includes((ts[k] as { v: string }).v);
    while (p < q && word(p, ['if', 'for', 'when', 'where'])) p++;
    if (p === q || (q - p === 1 && word(p, ['otherwise', 'else']))) return null;
    const sides: [number, number][] = [], rels: string[] = [];
    let depth = 0, from = p;
    for (let k = p; k < q; k++) {
      const t = ts[k];
      if (t.t === 'op' && '([{'.includes(t.v)) depth++;
      else if (t.t === 'op' && ')]}'.includes(t.v)) depth--;
      else if (!depth && relOf(t)) sides.push([from, k]), rels.push(relOf(t)!), (from = k + 1);
    }
    sides.push([from, q]);
    if (!rels.length) throw new Error('each case needs a condition, like x < 0');
    const vals = sides.map((sd) => num(within(sd[0], sd[1], sum, 0), 'a condition'));
    const holds = (rel: string, a: number, b: number) => (rel === '<' ? a < b : rel === '>' ? a > b : rel === '≤' ? a <= b : rel === '≥' ? a >= b : rel === '=' ? Math.abs(a - b) < 1e-12 : a !== b);
    return (s) => {
      let prev = vals[0].f(s);
      for (let k = 0; k < rels.length; k++) {
        const next = vals[k + 1].f(s);
        if (!holds(rels[k], prev, next)) return false;
        prev = next;
      }
      return true;
    };
  }
  /** Tokens from p to q as LaTeX again (a condition, shown as written). */
  const tokTex = ([p, q]: [number, number]) => ts.slice(p, q).map((t) => (t.t === 'cmd' ? `\\${t.v} ` : String(t.v))).join('');
  /**
   * \lim_{x \to a} of what follows (a^+, a^-: from one side; ∞, -∞), worked out from close by
   * on each side (two steps, so most of the error cancels); none where the sides differ.
   */
  function lim(): Expr {
    const bad = () => new Error('a limit needs a target, like \\lim_{x \\to 0}');
    if (!isOp('_') || !isOp('{', 1)) throw bad();
    i++;
    const j = closing(i, op('{'), op('}'), '}');
    const vt = ts[i + 1], arrow = ts[i + 2];
    if (vt?.t !== 'id' || vt.v.length !== 1 || !(arrow?.t === 'cmd' && ['to', 'rightarrow', 'longrightarrow'].includes(arrow.v))) throw bad();
    const v = vt.v;
    const opAt = (k: number, c: string) => ts[k]?.t === 'op' && (ts[k] as { v: string }).v === c;
    let p = i + 3, q = j, side = 0;
    if (q - p >= 3 && opAt(q - 2, '^') && (opAt(q - 1, '+') || opAt(q - 1, '-'))) (side = opAt(q - 1, '+') ? 1 : -1), (q -= 2);
    else if (q - p >= 5 && opAt(q - 4, '^') && opAt(q - 3, '{') && (opAt(q - 2, '+') || opAt(q - 2, '-')) && opAt(q - 1, '}')) (side = opAt(q - 2, '+') ? 1 : -1), (q -= 4);
    const isInf = (k: number) => ts[k]?.t === 'cmd' && (ts[k] as { v: string }).v === 'infty';
    let inf = 0, target: Expr | null = null;
    if (q - p === 1 && isInf(p)) inf = 1;
    else if (q - p === 2 && (opAt(p, '+') || opAt(p, '-')) && isInf(p + 1)) inf = opAt(p, '-') ? -1 : 1;
    else target = num(within(p, q, sum, 0), 'where a limit goes');
    i = j + 1;
    bound.push(v);
    const body = num(product(true), 'a limit');
    bound.pop();
    const big = (x: number) => Math.abs(x) > 1e8;
    const f: Ev = (s) => {
      const inner: Scope = Object.create(s);
      const g = (x: number) => ((inner[v] = x), body.f(inner));
      if (inf) {
        const N = 1e5 * inf, a = g(N), b = g(2 * N);
        if (!Number.isFinite(a) || !Number.isFinite(b)) return Number.isFinite(a) || Number.isNaN(b) ? NaN : b;
        // (growing without end: so does the limit)
        if (big(b) && Math.abs(b) > Math.abs(a) * 1.5) return Math.sign(b) * Infinity;
        return 2 * b - a;
      }
      const a = target!.f(s), e = 1e-5 * Math.max(1, Math.abs(a));
      const from = (d: number) => {
        const near = g(a + (d * e) / 2), far = g(a + d * e);
        return big(near) && Math.abs(near) > Math.abs(far) * 1.5 ? Math.sign(near) * Infinity : 2 * near - far;
      };
      const L = side > 0 ? NaN : from(-1), R = side < 0 ? NaN : from(1);
      if (side) return side > 0 ? R : L;
      if (L === R) return L;
      return Math.abs(L - R) <= 1e-4 * Math.max(1, Math.abs(L), Math.abs(R)) ? (L + R) / 2 : NaN;
    };
    const to = inf ? `${inf < 0 ? '-' : ''}\\infty ` : `${target!.tex}${side ? `^{${side > 0 ? '+' : '-'}}` : ''}`;
    return { f, tex: `\\lim_{${v}\\to ${to}}${body.tex}` };
  }
  function atom(): Expr {
    const t = peek();
    if (!t) throw new Error('the formula is incomplete');
    if (t.t === 'num') {
      i++;
      const v = t.v;
      return { f: () => v, tex: String(v) };
    }
    if (t.t === 'id') {
      i++;
      if (t.v in FUNCS) return func(t.v);
      return named(t.v);
    }
    // brackets: (…), […], {…}, \{…\}, |…|, \lfloor…\rfloor, \left( … \right)…
    if (t.t === 'cmd' && t.v === 'left') {
      const kind = bracketKind(peek(1)) ?? (peek(1)?.t === 'op' && (peek(1) as { v: string }).v === '.' ? 'group' : null);
      if (!kind) throw new Error(`unknown bracket “\\left${tokText(peek(1))}”`);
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
      // a Greek letter: θ a graph's polar angle; else a name the note can give a value (\alpha = 2)
      if ((t.v === 'theta' || t.v === 'vartheta') && !opts.eval) return letter('theta');
      if (GREEK.has(t.v)) return named(`\\${t.v}`);
      if (t.v.startsWith('begin:')) return environment(t.v.slice(6));
      switch (t.v) {
        case 'frac': case 'dfrac': case 'tfrac': {
          const j = closing(i, op('{'), op('}'), '}');
          const k = closing(j + 1, op('{'), op('}'), '}');
          const top: [number, number] = [i + 1, j], den: [number, number] = [j + 2, k];
          const [si] = [i];
          i = k + 1;
          const d = derivative(top, den);
          if (d) return d;
          i = si;
          const a = group(), b = num(group(), 'a fraction’s bottom (multiply by its inverse, A^{-1})');
          const tex = `\\frac{${a.tex}}{${b.tex}}`;
          if (a.m) {
            const m = a.m;
            return { f: none, m: (s) => mscale(m(s), 1 / b.f(s)), tex };
          }
          return { f: (s) => a.f(s) / b.f(s), tex };
        }
        case 'sqrt': {
          if (isOp('[')) {
            const j = closing(i, op('['), op(']'), ']');
            const n = num(within(i + 1, j, sum), 'a root'), a = script();
            return { f: (s) => Math.pow(a.f(s), 1 / n.f(s)), tex: `\\sqrt[${n.tex}]{${bare(a)}}` };
          }
          const a = num(script(), 'a square root');
          return { f: (s) => Math.sqrt(a.f(s)), tex: `\\sqrt{${bare(a)}}` };
        }
        case 'binom': case 'dbinom': case 'tbinom': {
          const n = num(group(), 'a binomial'), k = num(group(), 'a binomial');
          return { f: (s) => binomial(n.f(s), k.f(s)), tex: `\\binom{${n.tex}}{${k.tex}}` };
        }
        case 'det': return matFunc('det');
        case 'sum': return series(false);
        case 'prod': return series(true);
        case 'int': return integral();
        case 'lim': return lim();
        case 'infty': throw new Error('∞ can only be the top of a sum or a limit’s target');
      }
      throw new Error(`unknown command “\\${t.v}”`);
    }
    throw new Error(`unexpected “${tokText(t)}”`);
  }
  const e = sum();
  if (i < end) throw new Error(`unexpected “${tokText(ts[i])}”`);
  return { ...e, vars, params };
}

/** A token as it's written. */
export const tokText = (t: Tok | undefined) => (!t ? '' : t.t === 'cmd' ? `\\${t.v}` : String(t.v));

/** An expression read, or an error saying what's wrong with it. */
export function read(src: string, opts?: ReadOpts): Read {
  const ts = tokens(src);
  return readTokens(ts, 0, ts.length, opts);
}
