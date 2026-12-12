// Graphs of functions in a diagram: a box whose label says what to plot, one thing a line —
//
//   y = sin x
//   x^2/4 - 1
//   x: -2pi..2pi        (the x range; y: … the y range, else it fits the curves)
//
// — read into functions of x (by math/read.ts: a small parser, no eval) and laid out as paths,
// axes, ticks and a legend in the box's own coordinates. Each line is typed as math and saved
// as $LaTeX$; older notes have them as plain text, which reads the same.
//
// A line can be any equation. One solved for a variable (y = …, x = y^2, z = x^2 + y^2, x = zy)
// is drawn from it, point by point; any other (x^2 + y^2 = 1) is traced where it holds. A line
// with z in it, or an expression in x and y (sin x cos y), makes the graph 3D: surfaces in a box
// (y: is then where y goes, as x: is; z: the height shown), drawn as shaded patches back to
// front from the way it's turned (`view` on the shape).
//
// A curve drawn only where something holds has it after it in braces, as y = x^2 \{0 < x < 2\}.
//
// A curve can also be given by a parameter: (cos t, sin t) as t goes from 0 to 2π (t: sets
// it), or (cos t, sin t, t) in 3D; or in polar coordinates, r = 1 + cos θ (θ: sets θ's range).
// r and θ go in any other equation or inequality too (r < 2, θ = π/4; z = r in 3D).

import type { AxesLook, Box } from './shapes';
import { read, readTokens, relations, tokens, tupleOf, type Axis, type Defs, type Ev, type Read, type ReadOpts, type Scope, type Tok, type Var } from '../math/read';
import { define } from '../math/definitions';

export type { Axis };

/**
 * A line of a graph read (`line`: as the label says it), or why it can't be. `solve`: the
 * variable it gives (y = …, x = …, z = …), `f` that variable's value from the others; null: an
 * equation that holds where `f` is 0.
 */
export type Fn = {
  src: string;
  line: string;
  solve?: Axis | null;
  f: ((x: number, y?: number, z?: number) => number) | null;
  err?: string;
  region?: Region;
  curve?: Param;
  /** A point, (1, 2) or (a, a^2): where it is (x, y, z). */
  point?: () => number[];
  /** A vector field, (y, -x): its vector at each point. */
  field?: (x: number, y: number) => number[];
  /** Not drawn (hidden in the graph's window); it still gives the others what it defines. */
  hidden?: boolean;
  /** A table's points, (x, y) each: drawn as dots. */
  points?: number[][];
  /** A surface given by two parameters, (\cos u \sin v, \sin u \sin v, \cos v): its point at each u and v. */
  surface?: (u: number, v: number) => number[];
  /** A fit to a table (y_1 ~ a x_1 + b): the values found for its letters, and how well it fits (R², 1 exactly). */
  fit?: { values: Record<string, number>; r2: number };
};
/** A graph's table: its points' x and y (a row with one left empty isn't a point); table k's columns are x_k and y_k. */
export type Table = { x: (number | null)[]; y: (number | null)[] };
/** A graph's slider: a letter it doesn't know (y = a sin x), its value, and how far the slider goes. */
export type Slider = { name: string; value: number; lo: number; hi: number };
/** What a graph is read with: the note's definitions (a = 2, f(x) = …), its sliders' values and the functions not drawn (kept on the shape). */
export type PlotCtx = { defs?: Defs | null; values?: Record<string, number>; hidden?: (boolean | null)[]; tables?: Table[]; meets?: boolean; floor?: boolean };
/**
 * An inequality's region: where its `f` is below 0 (`strict`: < or >, its edge drawn dashed, as
 * not in it). `edge`: its edge given by one variable, when it is (y < x^2: y = x^2), to draw as
 * one; `curve`: given by r (r < 1 + cos θ), drawn as that polar curve.
 */
export type Region = { strict: boolean; edge?: { solve: Axis; f: Fn3 }; curve?: Param };
/** A curve given by a parameter: its point (x, y, and z in 3D) at each value; `polar`: the parameter is θ, else t. */
export type Param = { at: (t: number) => number[]; polar: boolean };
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
  /** The ranges of u and v a surface given by them is drawn over (else 0 to 2π). */
  ur?: [number, number];
  vr?: [number, number];
  /** Whether to draw where its surfaces z = … meet (else not: the graph window's switch). */
  meets?: boolean;
  /** Whether to draw its surfaces z = …'s contour lines on its box's floor. */
  floor?: boolean;
  /** Whether any range was written (else one traced can be zoomed in on). */
  ranged?: boolean;
  /** Its sliders: the letters it doesn't know, in the order they come. */
  sliders?: Slider[];
  /** What it was read with besides its label (the note's definitions, its sliders' values), to tell readings apart. */
  key?: string;
};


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

/**
 * The values of p that make `res`'s residuals least, their squares summed (Levenberg–Marquardt,
 * from `p0`; its Jacobian worked out numerically): for fitting a formula to a table's points.
 */
export function levenberg(res: (p: number[]) => number[], p0: number[], steps = 200): number[] {
  let p = p0.slice(), r = res(p), sse = r.reduce((t, v) => t + v * v, 0), lambda = 1e-3;
  const m = p.length;
  for (let it = 0; it < steps && Number.isFinite(sse); it++) {
    // the Jacobian, column by column
    const J = p.map((pj, j) => {
      const h = 1e-6 * Math.max(1, Math.abs(pj)), q = p.slice();
      q[j] = pj + h;
      return res(q).map((v, i) => (v - r[i]) / h);
    });
    // (JᵀJ + λ diag) δ = −Jᵀr
    const A = Array.from({ length: m }, (_, a) => Array.from({ length: m }, (_, b) => J[a].reduce((t, v, i) => t + v * J[b][i], 0)));
    const g = Array.from({ length: m }, (_, a) => -J[a].reduce((t, v, i) => t + v * r[i], 0));
    let better = false;
    for (let tries = 0; tries < 12 && !better; tries++) {
      const M = A.map((row, a) => row.map((v, b) => (a === b ? v + lambda * (v || 1) : v)));
      const d = solveLinear(M, g);
      if (!d) { lambda *= 10; continue; }
      const q = p.map((v, j) => v + d[j]), rq = res(q), sq = rq.reduce((t, v) => t + v * v, 0);
      if (Number.isFinite(sq) && sq <= sse) {
        const done = Math.abs(sse - sq) <= 1e-14 * Math.max(1, sse) && d.every((v, j) => Math.abs(v) <= 1e-10 * Math.max(1, Math.abs(p[j])));
        (p = q), (r = rq), (sse = sq), (lambda = Math.max(1e-12, lambda / 3)), (better = true);
        if (done) return p;
      } else lambda *= 4;
    }
    if (!better) break;
  }
  return p;
}

/** The solution of A x = b (Gaussian elimination, the largest pivot first), or null if A is singular. */
function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-300) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** A line of a graph's label as it's read (a line typed as math is saved as $LaTeX$: its range written as LaTeX writes it). */
const plainLine = (raw: string) =>
  raw.trim().replace(/^\$([^$]*)\$$/, '$1').trim()
    .replace(/\\in(?![a-zA-Z])/g, '∈').replace(/\\colon/g, ':').replace(/\\(?:[lc]?dots|ldotp)(?![a-zA-Z])/g, '..')
    .replace(/\\(?:var)?theta(?![a-zA-Z])/g, 'θ');

/**
 * The range a line of a graph's label sets (x: -2..2, a: 0..5, θ: 0..pi): its letter (theta as
 * θ, k_1 as k_1) and its two ends as written. Null for any other line.
 */
export function rangeLine(raw: string): { name: string; lo: string; hi: string } | null {
  const plain = plainLine(raw).replace(/\\left(?![a-zA-Z])|\\right(?![a-zA-Z])/g, '');
  const range = /^([a-zA-Z]|\\[a-zA-Z]+|θ|theta)(?:_\{?([a-zA-Z0-9]+)\}?)?\s*(?::|∈|in\b|=)\s*[[(]?\s*(.+?)\s*(?:\.\.|…|,|\bto\b)\s*(.+?)\s*[\])]?$/.exec(plain);
  // (its ends are numbers, pi and e besides)
  if (!range || /(?<![a-zA-Z\\])[a-zA-Z](?![a-zA-Z])/.test(range[3].replace(/pi|tau|e/g, '') + range[4].replace(/pi|tau|e/g, ''))) return null;
  return { name: (range[1] === 'theta' ? 'θ' : range[1]) + (range[2] ? `_${range[2]}` : ''), lo: range[3], hi: range[4] };
}

/** Each function's colour: its own if it has one (`colors`), else the graph's first (or the accent), then the inks. */
export const curveColor = (i: number, c: string | undefined, colors?: (string | null)[]) => {
  // (-1: where surfaces meet, drawn in the text's colour)
  if (i < 0) return 'var(--fg)';
  const own = colors?.[i];
  if (own != null) return own ? `var(--ink-${own})` : 'var(--fg)';
  return [c ? `var(--ink-${c})` : 'var(--accent)', 'var(--ink-red)', 'var(--ink-green)', 'var(--ink-purple)', 'var(--ink-blue)'][i % 5];
};

/**
 * What of the note's definitions a graph's formulas use, as a key: each by name with what it is
 * (and what a function uses in turn). A graph is drawn again when this changes, not whenever a
 * definition anywhere in the note does: typing a formula with an = in it redefines things on
 * every key, and every graph drawn again each time (a 3D one most of all) made typing lag.
 */
export function defsKey(src: string, defs: Defs | null | undefined): string {
  if (!defs || (!defs.vals.size && !defs.fns.size)) return '';
  /**
   * The names a text could use: its commands (\alpha: alpha), its words and each of their letters
   * (ax may be a times x). More than it uses is only drawing again when it needn't; fewer would
   * leave a graph as it was when what it uses changed. (A graph's lines are math in $…$, which
   * reading them as formulas wouldn't take.)
   */
  const names = (text: string) => {
    const out = new Set<string>();
    for (const m of text.matchAll(/\\([A-Za-z]+)|([A-Za-z]+)/g)) {
      if (m[1]) out.add(m[1]);
      else for (const w of [m[2], ...m[2]]) out.add(w);
    }
    return out;
  };
  // (a definition's name as written, a_1 or \alpha: the letter or command it starts with)
  const base = (k: string) => k.replace(/^\\/, '').replace(/[_^{].*$/, '');
  const want = names(src), used = new Set<string>(), parts: string[] = [];
  for (let grew = true; grew; ) {
    grew = false;
    for (const [k, v] of defs.vals)
      if (!used.has(k) && want.has(base(k))) used.add(k), parts.push(`${k}=${JSON.stringify(v)}`), (grew = true);
    for (const [k, f] of defs.fns)
      if (!used.has(k) && want.has(base(k))) {
        used.add(k), parts.push(`${k}(${f.params.join(',')})=${f.body.tex}`), (grew = true);
        for (const n of names(f.body.tex)) want.add(n);
      }
  }
  return parts.sort().join(';');
}

/**
 * A line of a graph with where its curve is drawn taken off its end: what's in braces there, as
 * y = x^2 \{0 < x < 2\} (`where`: 0 < x < 2), as LaTeX writes it or as typed.
 */
export function restricted(line: string): { text: string; where?: string } {
  // (its closing brace may not be typed yet)
  const m = /\s*(?:\\left)?\\\{((?:[^{}\\]|\\(?!right\\\}|\})|\{(?:[^{}]|\{[^{}]*\})*\})*?)(?:(?:\\right)?\\\})?\s*$/.exec(line);
  return m && m.index > 0 ? { text: line.slice(0, m.index).trim(), where: m[1].trim() } : { text: line };
}

/** A graph's label read: what each line plots (or what's wrong with it), its ranges if set; with z, a 3D one. */
export function parsePlot(src: string, ctx: PlotCtx = {}): PlotSpec {
  const lines: { raw: string; text: string; where?: string }[] = [];
  let xr: [number, number] = [-5, 5], yr: [number, number] | null = null, zr: [number, number] | null = null, piTicks = false, ranged = false;
  let tr: [number, number] = [0, 2 * Math.PI], thr: [number, number] = [0, 2 * Math.PI], ur: [number, number] = [0, 2 * Math.PI], vr: [number, number] = [0, 2 * Math.PI];
  /** A slider's range, as written (a: 0..2). */
  const slid = new Map<string, [number, number]>();
  // what the graph knows: the note's definitions, and its own lines that give a letter a value (a = 2)
  const defs: Defs = { vals: new Map(ctx.defs?.vals), fns: new Map(ctx.defs?.fns) };
  for (const raw of src.split(/\n|;/)) {
    // (its curve drawn only where what's in braces at its end holds)
    const { text: line, where } = restricted(plainLine(raw));
    if (!line) continue;
    const range = rangeLine(raw);
    if (range) {
      try {
        const a = rangeNum(range.lo), b = rangeNum(range.hi);
        const name = range.name;
        if (a !== b) {
          const r: [number, number] = [Math.min(a, b), Math.max(a, b)];
          // (t's and θ's: how much of a curve is drawn, not what the graph shows; another letter's: its slider's)
          if (name === 't') tr = r;
          else if (name === 'θ') thr = r;
          else if (name === 'u') ur = r;
          else if (name === 'v') vr = r;
          else if ('xyz'.includes(name)) {
            if (name === 'x') (xr = r), (piTicks = /pi|π/.test(line));
            else if (name === 'y') yr = r;
            else zr = r;
            ranged = true;
          } else slid.set(name, r);
        }
      } catch {}
      continue;
    }
    // a letter given a value (a = 2, b = 2a): known to the other lines, not drawn
    if (!/^\s*(?:x|y|z|t|r|θ)\s*=/.test(line) && !/^\s*[a-zA-Z]\s*\(\s*x\s*(,\s*y\s*)?\)\s*=/.test(line) && define(line.replace(/θ/g, '\\theta '), defs)) continue;
    // (f(x) = …: drawn, and known to the other lines too)
    if (/^\s*[a-zA-Z]\s*\(\s*x\s*(,\s*y\s*)?\)\s*=/.test(line)) define(line, defs);
    lines.push({ raw: raw.trim(), text: line, ...(where ? { where } : {}) });
  }
  const opts: ReadOpts = { defs, free: true };
  /** The sliders' values, as each line reads them (found under its own scope: see three3). */
  const pv: Scope = {};
  // (the letters each line takes as parameters: its sliders, in the order they come)
  const names: string[] = [];
  const rd = (ts: Tok[], a: number, b: number, more?: Partial<ReadOpts>) => {
    const r = readTokens(ts, a, b, more ? { ...opts, ...more } : opts);
    r.params.forEach((q) => names.includes(q) || names.push(q));
    return r;
  };
  // each line: an expression, a variable given by one (y = …, f(x) = …, x = y^2, x^2 = y), an
  // equation, an inequality (a region), or a curve by a parameter: (…, …) of t, or r = … of θ
  type Line = { src: string; solve: Axis | null; f: Fn3; vars: Set<Var>; bare?: boolean; region?: Region; curve?: Param; point?: () => number[]; field?: (x: number, y: number) => number[]; fit?: Fn['fit']; surface?: Fn['surface'] };
  // the tables' columns, by name: x_1, y_1, x_2…
  const cols = new Map<string, number[]>();
  (ctx.tables ?? []).forEach((t, k) => {
    const n = Math.max(t.x.length, t.y.length);
    cols.set(`x_${k + 1}`, Array.from({ length: n }, (_, r) => t.x[r] ?? NaN));
    cols.set(`y_${k + 1}`, Array.from({ length: n }, (_, r) => t.y[r] ?? NaN));
  });
  /**
   * A fit, y_1 ~ a x_1 + b: the letters that aren't a table's columns found so its two sides
   * differ least over the table's rows (least squares), and drawn as y = its right side, x for
   * the table's x (when it's y_k ~ something of x_k).
   */
  const fitLine = (lhs: string, rhs: string, text: string): Line => {
    const lt = tokens(lhs), rt = tokens(rhs);
    const L = readTokens(lt, 0, lt.length, opts), R = readTokens(rt, 0, rt.length, opts);
    const used = [...new Set([...L.params, ...R.params])];
    const named = used.filter((q) => cols.has(q));
    if (!named.length) throw new Error('a fit (~) goes by a table’s columns, as y_1 ~ a x_1 + b');
    const k = named[0].slice(2);
    if (named.some((q) => q.slice(2) !== k)) throw new Error('a fit goes by one table’s columns');
    const ps = used.filter((q) => !cols.has(q));
    if (!ps.length) throw new Error('nothing in it to fit: a letter to find, as a in y_1 ~ a x_1');
    const n = cols.get(named[0])!.length;
    const rows = Array.from({ length: n }, (_, r) => r).filter((r) => named.every((q) => Number.isFinite(cols.get(q)![r])));
    if (rows.length < ps.length) throw new Error(`${ps.length} letters to find need ${ps.length} points at least`);
    const s: Scope = {};
    const residual = (p: number[], r: number) => {
      for (const q of named) s[q] = cols.get(q)![r];
      ps.forEach((q, j) => (s[q] = p[j]));
      return L.f(s) - R.f(s);
    };
    const p = levenberg((q) => rows.map((r) => residual(q, r)), ps.map(() => 1));
    const sse = rows.reduce((t, r) => t + residual(p, r) ** 2, 0);
    const ls = rows.map((r) => (named.forEach((q) => (s[q] = cols.get(q)![r])), ps.forEach((q, j) => (s[q] = p[j])), L.f(s)));
    const mean = ls.reduce((t, v) => t + v, 0) / ls.length;
    const sst = ls.reduce((t, v) => t + (v - mean) ** 2, 0);
    const values = Object.fromEntries(ps.map((q, j) => [q, p[j]]));
    const fit = { values, r2: sst > 0 ? 1 - sse / sst : sse < 1e-12 ? 1 : 0 };
    // (drawn: y_k against x_k)
    const drawn = lhs.replace(/[\s{}]/g, '') === `y_${k}` && [...R.params].every((q) => q === `x_${k}` || !cols.has(q));
    const g: Scope = { ...values };
    const f: Fn3 = drawn ? (x) => ((g[`x_${k}`] = x), R.f(g)) : () => NaN;
    return { src: text, solve: 'y', f, vars: new Set<Var>(['x']), fit };
  };
  const readLine = (text: string): Line => {
    // (a fit to a table: two sides joined by ~)
    const tilde = /\\sim(?![a-zA-Z])|~/.exec(text);
    if (tilde) return fitLine(text.slice(0, tilde.index), text.slice(tilde.index + tilde[0].length), text);
    // (f(x) = …, f(x, y) = …: what it gives is y, or z)
    const named = /^\s*[a-zA-Z]\s*\(\s*x\s*(,\s*y\s*)?\)\s*=\s*/.exec(text);
    if (named) {
      const ts = tokens(text.slice(named[0].length));
      const r = rd(ts, 0, ts.length);
      return { src: text.slice(named[0].length), solve: named[1] || r.vars.has('y') ? 'z' : 'y', f: three3(r.f, r.vars, pv), vars: r.vars, bare: true };
    }
    const ts = tokens(text);
    const tuple = tupleOf(ts);
    // (three of u and v: a surface by them)
    if (tuple?.length === 3 && ts.some((q) => q.t === 'id' && (q.v === 'u' || q.v === 'v'))) return surfaceOf(tuple.map(([a, b]) => rd(ts, a, b, { bound: ['u', 'v'] })), text);
    if (tuple) return curveOf(tuple.map(([a, b]) => rd(ts, a, b)), text);
    const { sides, rels } = relations(ts);
    const reads = sides.map(([a, b]) => rd(ts, a, b));
    if (reads.some((r) => r.m)) throw new Error('matrices can’t be plotted');
    const src = (k: number) => splitEq(text)[k] ?? text;
    if (reads.some((r) => r.vars.has('t'))) throw new Error('use t in a parametric curve, like (\\cos t, \\sin t)');
    if (!rels.length) {
      const r = reads[0];
      if (r.vars.has('z')) throw new Error('with z in it, write it as an equation (… = 0)');
      if (r.vars.has('r') || r.vars.has('theta')) throw new Error('with r or θ in it, write it as an equation (r = …)');
      return { src: text, solve: r.vars.has('y') ? 'z' : 'y', f: three3(r.f, r.vars, pv), vars: r.vars, bare: true };
    }
    const vars = new Set(reads.flatMap((r) => [...r.vars]));
    if (!vars.size) throw new Error(reads.some((r) => r.params.size) ? 'nothing to plot (to give a letter a value, write a = 2)' : 'nothing to plot');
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
      const s: Scope = Object.create(pv);
      return { at: (th) => { s.theta = th; const r = g.f(s); return [r * Math.cos(th), r * Math.sin(th)]; }, polar: true };
    };
    if (rels.includes('≠')) throw new Error('≠ can’t be plotted; use = or an inequality');
    if (rels.length === 1 && rels[0] === '=') {
      // a variable alone on one side, not on the other: given by it
      for (const [k, other] of [[0, 1], [1, 0]]) {
        const v = lone(k, other);
        if (v) return { src: src(other), solve: v, f: three3(reads[other].f, vars, pv), vars };
      }
      const [l, r] = reads;
      const f = three3((s) => l.f(s) - r.f(s), vars, pv);
      // r = … of θ: drawn as θ goes (in 3D, traced: as x = y^2 is, a surface standing on that curve)
      for (const [k, other] of [[0, 1], [1, 0]]) {
        const curve = polarCurve(k, other);
        if (curve) return { src: text, solve: null, f, vars, curve };
      }
      return { src: text, solve: null, f, vars };
    }
    if (rels.includes('=')) throw new Error('use one = per row, or only inequalities');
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
        if (v) edge = { solve: v, f: three3(reads[other].f, vars, pv) };
        curve ??= polarCurve(k, other) ?? undefined;
      }
    const region: Region = { strict: rels.every((r) => r === '<' || r === '>'), ...(edge ? { edge } : {}), ...(curve ? { curve } : {}) };
    return { src: text, solve: null, f: three3(g, vars, pv), vars, region };
  };
  /**
   * In brackets: (…, …) or (…, …, …) of t (or θ), a curve (in 2D, its z is 0); with nothing to
   * vary, a point, (1, 2) or (a, a^2); (…, …) of x and y, a vector field, (y, -x).
   */
  /** In brackets, three things of u and v: a surface, as (\cos u \sin v, \sin u \sin v, \cos v). */
  const surfaceOf = (parts: Read[], text: string): Line => {
    if (parts.some((p) => p.m)) throw new Error('matrices can’t be plotted');
    if (parts.some((p) => p.vars.size)) throw new Error('a surface’s points are each of u and v, as (\\cos u, \\sin u, v)');
    const s: Scope = Object.create(pv);
    return { src: text, solve: null, f: () => NaN, vars: new Set<Var>(['z']), surface: (u, v) => ((s.u = u), (s.v = v), parts.map((p) => p.f(s))) };
  };
  const curveOf = (parts: Read[], text: string): Line => {
    const vars = new Set(parts.flatMap((p) => [...p.vars]));
    if (parts.some((p) => p.m)) throw new Error('matrices can’t be plotted');
    if (parts.length > 3) throw new Error('a curve is (x, y) or (x, y, z), each in terms of t');
    const s: Scope = Object.create(pv);
    const of3 = (): number[] => (parts.length === 3 ? parts.map((p) => p.f(s)) : [parts[0].f(s), parts[1].f(s), 0]);
    const dims = new Set<Var>(parts.length === 3 ? ['z'] : []);
    if (!vars.size) return { src: text, solve: null, f: () => NaN, vars: dims, point: of3 };
    if (parts.length === 2 && [...vars].every((v) => v === 'x' || v === 'y'))
      return { src: text, solve: null, f: () => NaN, vars: new Set(), field: (x, y) => ((s.x = x), (s.y = y), [parts[0].f(s), parts[1].f(s)]) };
    if ([...vars].some((v) => v !== 't' && v !== 'theta')) throw new Error('a curve’s coordinates must use t, like (\\cos t, \\sin t)');
    if (vars.has('t') && vars.has('theta')) throw new Error('a curve can use t or θ, not both');
    const polar = vars.has('theta');
    const at = (v: number) => ((s.t = v), (s.theta = v), of3());
    // (three parts: a curve in 3D, so the graph is)
    return { src: text, solve: null, f: () => NaN, vars: dims, curve: { at, polar } };
  };
  /** Where a curve is drawn, as its braces say (0 < x < 2, x > 0, r < 1): a function below 0 there. */
  const whereOf = (text: string): Fn3 => {
    const ts = tokens(text);
    const { sides, rels } = relations(ts);
    if (!rels.length || rels.some((r) => r === '=' || r === '≠')) throw new Error('say where a curve is drawn with inequalities, as \\{0 < x < 2\\}');
    const reads = sides.map(([a, b]) => rd(ts, a, b));
    const parts = rels.map((rel, k) => {
      const [l, r] = [reads[k], reads[k + 1]];
      return rel === '<' || rel === '≤' ? (s: Scope) => l.f(s) - r.f(s) : (s: Scope) => r.f(s) - l.f(s);
    });
    return three3((s) => Math.max(...parts.map((p) => p(s))), new Set(reads.flatMap((r) => [...r.vars])), pv);
  };
  const reads = lines.map(({ text, where }) => {
    try {
      const r = readLine(text);
      return where ? only(r, whereOf(where)) : r;
    } catch (e) {
      return e as Error;
    }
  });
  const sliders: Slider[] = names.map((name) => {
    const [lo, hi] = slid.get(name) ?? [-5, 5];
    const v = ctx.values?.[name];
    const value = typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : Math.max(lo, Math.min(hi, 1));
    pv[name] = value;
    return { name, value, lo, hi };
  });
  // 3D: something with z in it, or an expression in x and y
  const three = reads.some((r) => !(r instanceof Error) && (r.vars.has('z') || (r.bare && r.solve === 'z')));
  const fns: Fn[] = reads.map((r, k) => {
    const { raw, text } = lines[k];
    if (r instanceof Error) return { src: text, line: raw, f: null, err: r.message };
    if (r.field && three) return { src: text, line: raw, f: null, err: 'a vector field is drawn in 2D' };
    const f = r.f;
    // (in 3D, an expression in x alone is a surface too: z = it; and r = … of θ is traced, a
    // surface, as x = y^2 is, so its curve is kept only for one in brackets)
    const curve = r.curve && (!three || !r.vars.has('r')) ? r.curve : undefined;
    const region = r.region && three ? { ...r.region, curve: undefined } : r.region;
    return {
      src: r.src, line: raw, solve: three && r.bare ? 'z' : r.solve, f: (x, y = 0, z = 0) => f(x, y, z),
      ...(region ? { region } : {}), ...(curve ? { curve } : {}), ...(r.point ? { point: r.point } : {}), ...(r.field ? { field: r.field } : {}),
      ...(r.fit ? { fit: r.fit } : {}), ...(r.surface ? { surface: r.surface } : {}),
    };
  });
  // the tables, after what's typed: each its points, as dots (in 2D)
  (ctx.tables ?? []).forEach((t, k) => {
    const pts = t.x.flatMap((x, r) => (x !== null && t.y[r] != null && Number.isFinite(x) && Number.isFinite(t.y[r]!) ? [[x, t.y[r]!]] : []));
    fns.push({ src: `table ${k + 1}`, line: `table ${k + 1}`, f: () => NaN, points: pts });
  });
  const key = `${ctx.defs ? defsId(ctx.defs) : 0}|${sliders.map((q) => q.value).join(',')}`;
  const more = { tr, thr, ur, vr, ranged, key, ...(ctx.meets === false ? { meets: false } : {}), ...(ctx.floor ? { floor: true } : {}), ...(sliders.length ? { sliders } : {}) };
  return withHidden(three ? { fns, xr, yr: yr ?? xr, piTicks, three, zr, ...more } : { fns, xr, yr, piTicks, ...more }, ctx.hidden);
}

/**
 * A line of a graph drawn only where `where` is below 0 (see restricted): its value elsewhere not
 * a number, so nothing is drawn there (a variable given by it tested where it puts it).
 */
function only<L extends { solve: Axis | null; f: Fn3; region?: Region; curve?: Param; point?: () => number[] }>(r: L, where: Fn3): L {
  const at = (p: number[]) => (where(p[0], p[1], p[2] ?? 0) <= 0 ? p : p.map(() => NaN));
  const by = (solve: Axis | null, f: Fn3): Fn3 => {
    if (solve === 'y') return (x, y, z) => ((y = f(x, y, z)), where(x, y, z) <= 0 ? y : NaN);
    if (solve === 'x') return (x, y, z) => ((x = f(x, y, z)), where(x, y, z) <= 0 ? x : NaN);
    if (solve === 'z') return (x, y, z) => ((z = f(x, y, z)), where(x, y, z) <= 0 ? z : NaN);
    return (x, y, z) => (where(x, y, z) <= 0 ? f(x, y, z) : NaN);
  };
  const region = r.region && { ...r.region, ...(r.region.edge ? { edge: { ...r.region.edge, f: by(r.region.edge.solve, r.region.edge.f) } } : {}), ...(r.region.curve ? { curve: { ...r.region.curve, at: (t: number) => at(r.region!.curve!.at(t)) } } : {}) };
  const point = r.point;
  return {
    ...r,
    f: by(r.solve, r.f),
    ...(region ? { region } : {}),
    ...(r.curve ? { curve: { ...r.curve, at: (t: number) => at(r.curve!.at(t)) } } : {}),
    ...(point ? { point: () => at(point()) } : {}),
  };
}

/** A graph read, with the functions `hidden` says (by their place in it) not drawn. */
export function withHidden(spec: PlotSpec, hidden: (boolean | null)[] | undefined): PlotSpec {
  if (!hidden?.some((h) => h)) return spec;
  return { ...spec, fns: spec.fns.map((f, i) => (hidden[i] ? { ...f, hidden: true } : f)), key: `${spec.key ?? ''}|hidden ${hidden.map((h) => (h ? 1 : 0)).join('')}` };
}

/**
 * A function of x, y and z from an expression read (with r or θ in it, theirs worked out from x
 * and y; θ from 0 to 2π). Its scope is made once, and its sliders' values (`pv`) found under it.
 */
type Fn3 = (x: number, y: number, z: number) => number;
const three3 = (f: Ev, vars?: Set<Var>, pv: Scope = {}): Fn3 => {
  const s: Scope = Object.create(pv);
  return vars && (vars.has('r') || vars.has('theta'))
    ? (x, y, z) => {
        const th = Math.atan2(y, x);
        s.x = x, s.y = y, s.z = z, s.r = Math.hypot(x, y), s.theta = th < 0 ? th + 2 * Math.PI : th;
        return f(s);
      }
    : (x, y, z) => ((s.x = x), (s.y = y), (s.z = z), f(s));
};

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
  /** The points, (1, 2): where each goes (in the box or not). */
  dots: { x: number; y: number; i: number }[];
  /**
   * Where the curves y = … cross the axes and each other, and turn (their highest and lowest
   * points between): shown on a graph that's selected, each with its coordinates.
   */
  marks: { x: number; y: number; i: number; label: string }[];
  /** Room left under the plotting area for its sliders (one row each). */
  sliderRows: { y: number; h: number };
  /** The ranges shown (as written, or as it fits what it draws). */
  ranges: { x: [number, number]; y: [number, number] };
  /** The axes (where 0 is, else the edge; or as `look` says: a frame, the edges, none). */
  axes: { x1: number; y1: number; x2: number; y2: number }[];
  /** Arrowheads at the axes' ends (a path), if they have them. */
  heads: string;
  /** Short marks across the axes at the ticks, and at the small ticks between them. */
  tickMarks: { x1: number; y1: number; x2: number; y2: number }[];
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
  // where an edge crosses 0 (none: it doesn't, or F changes sign across a pole there, not a zero);
  // an edge by number, from its first corner: across (even) or up (odd). Only an edge whose ends
  // differ in sign is looked at: most don't, and a fine grid has a great many.
  const pts = new Map<number, [number, number] | null>();
  const edge = (i1: number, j1: number, i2: number, j2: number): number | null => {
    const a = val(i1, j1), b = val(i2, j2);
    if (!(a < 0 !== b < 0) || a !== a || b !== b) return null;
    const key = (j1 * (nx + 1) + i1) * 2 + (j2 > j1 ? 1 : 0);
    if (!pts.has(key)) {
      const along = (t: number): [number, number] => [X(i1) + (X(i2) - X(i1)) * t, Y(j1) + (Y(j2) - Y(j1)) * t];
      const t = crossing((u) => F(...along(u)), a, b);
      pts.set(key, t === null ? null : along(t));
    }
    return pts.get(key) ? key : null;
  };
  const segs: [number, number][] = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const bottom = edge(i, j, i + 1, j), right = edge(i + 1, j, i + 1, j + 1), top = edge(i, j + 1, i + 1, j + 1), left = edge(i, j, i, j + 1);
    if (bottom === null && right === null && top === null && left === null) continue;
    const on = [bottom, right, top, left].filter((e): e is number => e !== null);
    if (on.length === 2) segs.push([on[0], on[1]]);
    else if (on.length === 4) {
      // a saddle: which corners the middle joins (by the value there)
      const a = val(i, j), mid = (a + val(i + 1, j) + val(i + 1, j + 1) + val(i, j + 1)) / 4;
      if (mid < 0 === a < 0) segs.push([bottom!, right!], [top!, left!]);
      else segs.push([left!, bottom!], [right!, top!]);
    }
  }
  // joined: each crossing is shared by the two cells either side of its edge
  const next = new Map<number, number[]>();
  for (const [a, b] of segs) next.set(a, [...(next.get(a) ?? []), b]), next.set(b, [...(next.get(b) ?? []), a]);
  // (a segment by its two crossings, as one number)
  const E = (nx + 1) * (ny + 1) * 2;
  const pair = (p: number, q: number) => (p < q ? p * E + q : q * E + p);
  const used = new Set<number>();
  const lines: [number, number][][] = [];
  const walk = (from: number) => {
    const line = [pts.get(from)!];
    for (let cur = from; ; ) {
      const to = (next.get(cur) ?? []).find((n) => !used.has(pair(cur, n)));
      if (to === undefined) break;
      used.add(pair(cur, to));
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

/** How a 2D graph is drawn besides what it plots: its axes (see AxesLook), and its vector fields' trajectories (`flow`), from `starts`. */
export type PlotLook = AxesLook & { flow?: true; starts?: [number, number][] };
/** A graph shape's look, as plotGeometry takes it. */
export const plotLook = (s: { axes?: AxesLook; flow?: true; starts?: [number, number][] }): PlotLook =>
  s.flow ? { ...s.axes, flow: true, ...(s.starts?.length ? { starts: s.starts } : {}) } : (s.axes ?? {});

/**
 * A graph laid out in box `b`: its curves sampled (broken where they jump off or aren't defined),
 * its equations traced; its axes and trajectories as `look` says (see PlotLook).
 */
export function plotGeometry(spec: PlotSpec, b: Box, samples = Math.max(120, Math.round(b.w * 1.5)), look: PlotLook = {}): PlotGeom {
  // (a row under the plotting area for each slider)
  const rows = spec.sliders?.length ?? 0;
  // (axes at the edges or framing it: room outside them for their numbers)
  const outside = (look.style === 'edges' || look.style === 'frame') && look.numbers !== 'none';
  const room = look.numbers === 'large' ? [38, 18] : look.numbers === 'small' ? [26, 12] : [32, 15];
  const pad = { l: outside ? room[0] : 6, r: 6, t: 6, b: (outside ? room[1] : 6) + rows * SLIDER_ROW };
  const area: Box = { x: b.x + pad.l, y: b.y + pad.t, w: Math.max(10, b.w - pad.l - pad.r), h: Math.max(10, b.h - pad.t - pad.b) };
  let [x0, x1] = spec.xr;
  const fs = spec.fns.filter((f) => f.f && !f.hidden);
  // what each line draws: a curve y = … or x = … (an inequality's edge too, when it's given by
  // one variable), or one traced where it's 0; an inequality's region is shaded besides
  type Curve = { i: number; f: (a: number) => number; dash: boolean };
  const ofX: Curve[] = [], ofY: Curve[] = [], traced: { i: number; f: (x: number, y: number) => number; dash: boolean }[] = [];
  const params: { i: number; c: Param; dash: boolean; pts: number[][]; tr: Range }[] = [];
  const points: { i: number; p: number[] }[] = [], fields: { i: number; f: (x: number, y: number) => number[] }[] = [];
  /** (the functions that are points, one or a table's: what's drawn as dots) */
  let pointFns = 0;
  for (const fn of fs) {
    const i = spec.fns.indexOf(fn), r = fn.region, dash = !!r?.strict;
    if (fn.point) {
      points.push({ i, p: fn.point() });
      pointFns++;
      continue;
    }
    if (fn.points) {
      for (const p of fn.points) points.push({ i, p });
      pointFns++;
      continue;
    }
    if (fn.field) {
      fields.push({ i, f: fn.field });
      continue;
    }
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
  // (no range written: a table's points all in view, x widened to take them)
  const tablePts = fs.some((f) => f.points) ? points.filter((q) => q.p.every(Number.isFinite)).map((q) => q.p) : [];
  if (!spec.ranged && tablePts.length && ofX.length) {
    const xs = tablePts.map((q) => q[0]), lo = Math.min(...xs), hi = Math.max(...xs), m = (hi - lo || 1) * 0.1;
    if (lo - m < x0) x0 = lo - m;
    if (hi + m > x1) x1 = hi + m;
  }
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
    const all = [...vals.flat(), ...tablePts.map((q) => q[1])].filter((v) => !Number.isNaN(v)).sort((p, q) => p - q);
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
  if (traced.length + params.length + pointFns === fs.length && fs.length && !regions.length && !spec.ranged) {
    const lines = traced.flatMap((t) => trace(t, [x0, x1], yr!, 60, Math.max(20, Math.round(60 * aspect))));
    const fit = framed(lines, [...params.flatMap((p) => p.pts), ...points.map((p) => p.p)], [x0, x1], yr, aspect);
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
    ...fields.map((v) => ({ d: arrows(v.f, [x0, x1], [y0, y1], area, at) + (look.flow ? trajectories(v.f, look.starts, [x0, x1], [y0, y1], area, at) : ''), i: v.i, dash: false })),
  ].sort((p, q) => p.i - q.i);
  const dots = points.filter((p) => p.p.every(Number.isFinite)).map((p) => ({ ...at(p.p[0], p.p[1]), i: p.i }));
  const marks = markPoints(ofX.map((c, k) => ({ ...c, ys: vals[k] })).filter((c) => !c.dash), [x0, x1], [y0, y1], samples, at);
  // (one path for each region: its cells drawn together, so no seams show between them)
  const fills = regions.map((fn) => ({
    d: regionCells((x, y) => fn.f!(x, y), [x0, x1], [y0, y1], gridFor(area.w), gridFor(area.h)).map((poly) => path(poly, true)).join(''),
    i: spec.fns.indexOf(fn),
  }));
  // the axes where 0 is (else along the edge); or along the left and bottom edges, a frame, none
  const edges = look.style === 'edges' || look.style === 'frame', none = look.style === 'none';
  const ax = !edges && y0 <= 0 && y1 >= 0 ? at(x0, 0).y : area.y + area.h;
  const ay = !edges && x0 <= 0 && x1 >= 0 ? at(0, y0).x : area.x;
  const axes = none ? [] : [
    { x1: area.x, y1: ax, x2: area.x + area.w, y2: ax },
    { x1: ay, y1: area.y, x2: ay, y2: area.y + area.h },
    ...(look.style === 'frame' ? [{ x1: area.x, y1: area.y, x2: area.x + area.w, y2: area.y }, { x1: area.x + area.w, y1: area.y, x2: area.x + area.w, y2: area.y + area.h }] : []),
  ];
  // (more or fewer ticks than the usual)
  const more = [0.5, 0.7, 1, 1.5, 2][Math.max(-2, Math.min(2, Math.round(look.ticks ?? 0))) + 2];
  const tx = ticks(x0, x1, Math.max(2, Math.round((area.w / 70) * more)), spec.piTicks), ty = ticks(y0, y1, Math.max(2, Math.round((area.h / 45) * more)));
  const grid = look.grid === false ? [] : [
    ...tx.map((t) => ({ x1: at(t.v, 0).x, y1: area.y, x2: at(t.v, 0).x, y2: area.y + area.h })),
    ...ty.map((t) => ({ x1: area.x, y1: at(0, t.v).y, x2: area.x + area.w, y2: at(0, t.v).y })),
  ];
  // tick labels by the axes (not at 0, where the axes cross), as big as they're asked to be
  const numbers = !none && look.numbers !== 'none', below = look.numbers === 'large' ? 14 : look.numbers === 'small' ? 10 : 12;
  const xticks = numbers ? tx.filter((t) => Math.abs(t.v) > 1e-9 || ay === area.x).map((t) => ({ x: at(t.v, 0).x, y: outside ? ax + below : Math.min(area.y + area.h - 2, ax + below), label: t.label })) : [];
  const yticks = numbers ? ty.filter((t) => Math.abs(t.v) > 1e-9 || ax === area.y + area.h).map((t) => ({ x: outside ? ay - 4 : Math.max(area.x + 2, ay - 4), y: at(0, t.v).y + below / 3, label: t.label })) : [];
  // marks across the axes at the ticks, and smaller ones between (into the graph from an edge)
  const tickMarks: PlotGeom['tickMarks'] = [];
  if (!none && (look.minor || edges)) {
    const mark = (v: number, axis: 'x' | 'y', len: number) => {
      if (axis === 'x') {
        const x = at(v, 0).x;
        if (x >= area.x - 0.5 && x <= area.x + area.w + 0.5) tickMarks.push({ x1: x, y1: ax - (edges ? len : len / 2), x2: x, y2: edges ? ax : ax + len / 2 });
      } else {
        const y = at(0, v).y;
        if (y >= area.y - 0.5 && y <= area.y + area.h + 0.5) tickMarks.push({ x1: ay + (edges ? 0 : -len / 2), y1: y, x2: ay + (edges ? len : len / 2), y2: y });
      }
    };
    for (const [ts, axis, pi] of [[tx, 'x', spec.piTicks], [ty, 'y', false]] as const) {
      for (const t of ts) mark(t.v, axis, 5);
      if (!look.minor || ts.length < 2) continue;
      // (each gap cut in five, or four for a step of 2, two for π's)
      const step = ts[1].v - ts[0].v, lead = Math.round(step / Math.pow(10, Math.floor(Math.log10(step) + 1e-9)));
      const parts = pi ? 2 : lead === 2 ? 4 : 5;
      for (let k = -1; k < ts.length; k++) for (let j = 1; j < parts; j++) mark(ts[0].v + (k + j / parts) * step, axis, 2.5);
    }
  }
  // arrowheads at the axes' far ends
  const heads = look.arrows && !none
    ? (({ x, y }) => `M${(x - 7).toFixed(1)},${(ax - 3.5).toFixed(1)}L${x.toFixed(1)},${ax.toFixed(1)}L${(x - 7).toFixed(1)},${(ax + 3.5).toFixed(1)}M${(ay - 3.5).toFixed(1)},${(y + 7).toFixed(1)}L${ay.toFixed(1)},${y.toFixed(1)}L${(ay + 3.5).toFixed(1)},${(y + 7).toFixed(1)}`)({ x: area.x + area.w, y: area.y })
    : '';
  const sliderRows = { y: area.y + area.h + 4, h: SLIDER_ROW };
  return { curves, fills, dots, marks, sliderRows, ranges: { x: [x0, x1], y: [y0, y1] }, axes, heads, tickMarks, grid, xticks, yticks, errors: spec.fns.filter((f) => f.err && !f.hidden).map((f) => `${f.src}: ${f.err}`), area, at };
}

/** Each set of definitions a graph has been read with, by a number of its own (a graph read with others is drawn afresh). */
const defsIds = new WeakMap<Defs, number>();
let lastDefs = 0;
const defsId = (d: Defs) => defsIds.get(d) ?? (defsIds.set(d, ++lastDefs), lastDefs);

/**
 * A graph's label with its x and y ranges set (a graph panned or zoomed): the lines that set
 * them replaced, at its end; each end rounded to what the range's size needs.
 */
export function withRanges(label: string, xr: [number, number], yr: [number, number], zr?: [number, number]): string {
  const kept = label.split('\n').filter((l) => { const r = rangeLine(l)?.name; return r !== 'x' && r !== 'y' && (!zr || r !== 'z'); });
  return [...kept, `$x:${niceRange(xr)}$`, `$y:${niceRange(yr)}$`, ...(zr ? [`$z:${niceRange(zr)}$`] : [])].join('\n');
}

/** A range as a graph's label writes it: each end to three figures of its size (-2.13 in a range 4 wide). */
export function niceRange([a, b]: [number, number]): string {
  const end = (v: number, span: number) => String(+v.toFixed(Math.max(0, 2 - Math.floor(Math.log10(span)))) || 0);
  return `${end(a, b - a)}..${end(b, b - a)}`;
}

/** A slider's value as shown beside it: to two decimals at most. */
export const sliderValue = (v: number) => (Math.round(v * 100) / 100).toString().replace('-', '−');
const GREEK_CH: Record<string, string> = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', theta: 'θ', lambda: 'λ', mu: 'μ', sigma: 'σ', phi: 'φ', varphi: 'φ', omega: 'ω', rho: 'ρ', kappa: 'κ', nu: 'ν', xi: 'ξ', eta: 'η', zeta: 'ζ', psi: 'ψ', chi: 'χ', tau: 'τ' };
/** A slider's letter as shown: \alpha as α, k_1 as k₁. */
export const sliderName = (n: string) =>
  n.replace(/^\\([a-zA-Z]+)/, (_, g: string) => GREEK_CH[g] ?? g).replace(/_(\w+)$/, (_, d: string) => [...d].map((c) => '₀₁₂₃₄₅₆₇₈₉'['0123456789'.indexOf(c)] ?? c).join(''));

/** How tall a slider's row is, under a graph. */
export const SLIDER_ROW = 22;

/**
 * A vector field as arrows on a grid across the area: each from its point the way its vector
 * goes, the longest about as long as the grid is wide (so none run into the next).
 */
/**
 * Trajectories of vector field `f` (a path in box coordinates): from each start (none given, from
 * points spread over the graph), forwards and backwards along the field until it leaves the
 * graph, stops, or comes round to where it began; each with an arrowhead the way it goes. (Each a
 * step of a pixel or two at a time, whatever each axis's scale, by Runge–Kutta: a phase portrait's
 * paths, not how fast they go.)
 */
export function trajectories(f: (x: number, y: number) => number[], starts: number[][] | undefined, [x0, x1]: Range, [y0, y1]: Range, area: Box, at: (x: number, y: number) => { x: number; y: number }): string {
  const sx = (x1 - x0) / area.w, sy = (y1 - y0) / area.h, step = 1.5;
  const seeds = starts?.length ? starts : Array.from({ length: 12 }, (_, k) => [x0 + (x1 - x0) * ((k % 4) + 0.5) / 4, y0 + (y1 - y0) * (Math.floor(k / 4) + 0.5) / 3]);
  // (where the field goes from a point, `step` pixels on the page, either way)
  const along = (x: number, y: number, dir: number): number[] | null => {
    const [u, v] = f(x, y), pu = u / sx, pv = v / sy, l = Math.hypot(pu, pv);
    return Number.isFinite(l) && l > 1e-12 ? [(dir * step * u) / l, (dir * step * v) / l] : null;
  };
  const mx = (x1 - x0) * 0.05, my = (y1 - y0) * 0.05;
  const go = (x: number, y: number, dir: number): { pts: number[][]; closed: boolean } => {
    const pts = [[x, y]];
    for (let k = 0; k < 2000; k++) {
      const k1 = along(x, y, dir), k2 = k1 && along(x + k1[0] / 2, y + k1[1] / 2, dir), k3 = k2 && along(x + k2[0] / 2, y + k2[1] / 2, dir), k4 = k3 && along(x + k3[0], y + k3[1], dir);
      if (!k1 || !k2 || !k3 || !k4) break;
      x += (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]) / 6;
      y += (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]) / 6;
      pts.push([x, y]);
      if (x < x0 - mx || x > x1 + mx || y < y0 - my || y > y1 + my) break;
      // (round to where it began: a closed orbit, drawn once)
      if (k > 40 && Math.hypot((x - pts[0][0]) / sx, (y - pts[0][1]) / sy) < step * 1.2) return { pts: [...pts, pts[0]], closed: true };
    }
    return { pts, closed: false };
  };
  const f1 = (n: number) => n.toFixed(1);
  let d = '';
  for (const [sx0, sy0] of seeds) {
    if (!Number.isFinite(sx0) || !Number.isFinite(sy0)) continue;
    const ahead = go(sx0, sy0, 1), back = ahead.closed ? { pts: [] } : go(sx0, sy0, -1);
    const pts = [...back.pts.slice(1).reverse(), ...ahead.pts].map(([x, y]) => at(x, y));
    if (pts.length < 3) continue;
    d += pts.map((p, k) => `${k ? 'L' : 'M'}${f1(p.x)},${f1(p.y)}`).join('');
    // (its arrowhead, partway along the way it goes)
    const n = back.pts.length ? back.pts.length - 1 : 0, m = Math.min(pts.length - 2, n + Math.max(2, Math.floor((ahead.pts.length - 1) / 2)));
    const a = pts[m], z = pts[m + 1], l = Math.hypot(z.x - a.x, z.y - a.y) || 1, ux = (z.x - a.x) / l, uy = (z.y - a.y) / l, h = 4.5;
    d += `M${f1(z.x - ux * h - uy * h * 0.6)},${f1(z.y - uy * h + ux * h * 0.6)}L${f1(z.x)},${f1(z.y)}L${f1(z.x - ux * h + uy * h * 0.6)},${f1(z.y - uy * h - ux * h * 0.6)}`;
  }
  return d;
}

function arrows(f: (x: number, y: number) => number[], [x0, x1]: Range, [y0, y1]: Range, area: Box, at: (x: number, y: number) => { x: number; y: number }): string {
  const nx = Math.max(4, Math.round(area.w / 26)), ny = Math.max(3, Math.round(area.h / 26));
  const cell = Math.min(area.w / nx, area.h / ny);
  const vs: { p: { x: number; y: number }; dx: number; dy: number }[] = [];
  // (the grid fixed to the graph's x and y, a step from 0 each, not to its box: panned, the arrows go with it)
  const sx = (x1 - x0) / nx, sy = (y1 - y0) / ny;
  const i0 = Math.ceil(x0 / sx - 0.5), j0 = Math.ceil(y0 / sy - 0.5);
  for (let j = j0; (j + 0.5) * sy <= y1; j++)
    for (let i = i0; (i + 0.5) * sx <= x1; i++) {
      const x = (i + 0.5) * sx, y = (j + 0.5) * sy;
      const [u, v] = f(x, y);
      if (!Number.isFinite(u) || !Number.isFinite(v)) continue;
      // (on the page: y goes down, and each axis has its own scale)
      vs.push({ p: at(x, y), dx: (u * area.w) / (x1 - x0), dy: (-v * area.h) / (y1 - y0) });
    }
  const most = Math.max(...vs.map((q) => Math.hypot(q.dx, q.dy)), 1e-12);
  const k = (cell * 0.8) / most;
  let d = '';
  for (const { p, dx, dy } of vs) {
    const L = Math.hypot(dx, dy) * k;
    if (L < 0.5) continue;
    const ux = (dx * k) / L, uy = (dy * k) / L;
    // (centred on its point; its head a little open)
    const a = { x: p.x - (ux * L) / 2, y: p.y - (uy * L) / 2 }, z = { x: p.x + (ux * L) / 2, y: p.y + (uy * L) / 2 };
    const h = Math.min(4, L * 0.4);
    const f1 = (n: number) => n.toFixed(1);
    d += `M${f1(a.x)},${f1(a.y)}L${f1(z.x)},${f1(z.y)}`;
    d += `M${f1(z.x - ux * h - uy * h * 0.6)},${f1(z.y - uy * h + ux * h * 0.6)}L${f1(z.x)},${f1(z.y)}L${f1(z.x - ux * h + uy * h * 0.6)},${f1(z.y - uy * h - ux * h * 0.6)}`;
  }
  return d;
}

/** A coordinate as a mark shows it: to three decimals at most, with a proper minus. */
export const coord = (v: number) => {
  const r = Math.round(v * 1000) / 1000;
  return (Object.is(r, -0) ? 0 : r).toString().replace('-', '−');
};

/**
 * The points worth marking on curves y = …: where each crosses the x axis and the y axis, where
 * it turns (highest or lowest nearby), and where two cross; inside the box, at most 24.
 */
function markPoints(cs: { i: number; f: (x: number) => number; ys: number[] }[], [x0, x1]: Range, [y0, y1]: Range, n: number, at: (x: number, y: number) => { x: number; y: number }) {
  const out: { x: number; y: number; i: number; label: string }[] = [];
  const X = (k: number) => x0 + ((x1 - x0) * k) / n, span = y1 - y0;
  const add = (x: number, y: number, i: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || y < y0 || y > y1 || x < x0 || x > x1) return;
    // (one mark for a point found twice: a zero that's also a turn)
    const p = at(x, y);
    if (out.some((m) => Math.hypot(m.x - p.x, m.y - p.y) < 6)) return;
    out.push({ ...p, i, label: `(${coord(x)}, ${coord(y)})` });
  };
  /** Where g is 0 between samples k − 1 and k, if it is (not across a pole). */
  const zero = (g: (x: number) => number, k: number, a: number, b: number) => {
    const t = crossing((u) => g(X(k - 1) + (X(k) - X(k - 1)) * u), a, b);
    return t === null ? null : X(k - 1) + (X(k) - X(k - 1)) * t;
  };
  cs.forEach((c) => {
    const ys = c.ys;
    if (x0 <= 0 && x1 >= 0) add(0, c.f(0), c.i);
    for (let k = 1; k <= n; k++) {
      const a = ys[k - 1], b = ys[k];
      if (Number.isNaN(a) || Number.isNaN(b)) continue;
      if (b === 0) add(X(k), 0, c.i);
      else if (a < 0 !== b < 0 && a !== 0) {
        const x = zero(c.f, k, a, b);
        if (x !== null) add(x, 0, c.i);
      }
      // a turn: rising, then falling (or the other way), and not across a jump
      if (k < n && !Number.isNaN(ys[k + 1])) {
        const d1 = b - a, d2 = ys[k + 1] - b;
        if (d1 * d2 < 0 && Math.abs(d1) < span * 0.05 && Math.abs(d2) < span * 0.05) {
          // (the top of the parabola through the three)
          const den = a - 2 * b + ys[k + 1], h = X(1) - X(0);
          const x = X(k) + (den ? ((a - ys[k + 1]) / (2 * den)) * h : 0);
          add(x, c.f(x), c.i);
        }
      }
    }
  });
  // where two cross
  for (let p = 0; p < cs.length; p++)
    for (let q = p + 1; q < cs.length; q++) {
      const g = (x: number) => cs[p].f(x) - cs[q].f(x);
      for (let k = 1; k <= n; k++) {
        const a = cs[p].ys[k - 1] - cs[q].ys[k - 1], b = cs[p].ys[k] - cs[q].ys[k];
        if (Number.isNaN(a) || Number.isNaN(b) || a < 0 === b < 0) continue;
        const x = zero(g, k, a, b);
        if (x !== null) add(x, cs[p].f(x), cs[p].i);
      }
    }
  return out.slice(0, 24);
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
/** (`axes`: a surface given by one variable, the two it's given over: its grid lines go along them) */
export type Patch3 = { p: number[][]; i: number; mesh: boolean; wall?: number; line?: boolean; dot?: boolean; axes?: [number, number]; thin?: true };
/** A 3D graph's surfaces, and the box they're in: kept while what it plots is the same (turning it only draws them again). */
export type Solid = {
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
const solidKey = (spec: PlotSpec, n: number) => `${n}|${spec.fns.map((f) => f.line).join('\n')}|${spec.xr}|${spec.yr}|${spec.zr}|${spec.ur}|${spec.vr}|${spec.meets === false ? 'apart' : ''}|${spec.floor ? 'floor' : ''}|${spec.key ?? ''}`;

/** A 3D graph's surfaces in their box, with `n` patches along each side of a surface (kept while it plots the same). */
export function solidOf(spec: PlotSpec, n: number): Solid {
  const key = solidKey(spec, n);
  let s = solids.get(key);
  if (!s) {
    if (solids.size > 12) solids.clear();
    s = buildSolid(spec, n);
    solids.set(key, s);
  }
  return s;
}

/** Whether a graph's surfaces are ready at `n` (made, or made by the worker). */
export const solidReady = (spec: PlotSpec, n: number) => solids.has(solidKey(spec, n));

/**
 * Surfaces made elsewhere (by the worker): their box, kept as this graph's at `n` (their patches
 * stay there; the graphics card has them, see render3d). The solid, to keep their mesh with.
 */
export function adoptSolid(spec: PlotSpec, n: number, box: { ranges: [Range, Range, Range]; scale: number[] }): Solid {
  if (solids.size > 12) solids.clear();
  const s: Solid = { patches: [], ranges: box.ranges, scale: box.scale, units: new Float64Array(0), from: new Int32Array(1), normals: new Float64Array(0) };
  solids.set(solidKey(spec, n), s);
  return s;
}

function buildSolid(spec: PlotSpec, n: number): Solid {
  const fs = spec.fns.filter((f) => f.f && !f.hidden);
  const xr = spec.xr, yr = spec.yr ?? spec.xr;
  // each curve by a parameter: its points as it goes
  const curves = fs.filter((f) => f.curve).map((fn) => {
    const c = fn.curve!, tr = (c.polar ? spec.thr : spec.tr) ?? [0, 2 * Math.PI], m = 400;
    return { i: spec.fns.indexOf(fn), c, tr, pts: Array.from({ length: m + 1 }, (_, k) => c.at(tr[0] + ((tr[1] - tr[0]) * k) / m)) };
  });
  // each surface: given by one variable, or traced where it's 0 (an inequality's edge, so)
  type Surface = { i: number; solve: Axis | null; f: (x: number, y: number, z: number) => number };
  const points = fs.filter((f) => f.point).map((fn) => ({ i: spec.fns.indexOf(fn), p: fn.point!() })).filter((q) => q.p.every(Number.isFinite));
  const surfaces: Surface[] = fs.filter((f) => !f.curve && !f.point && !f.field && !f.points && !f.surface).map((fn) => {
    const i = spec.fns.indexOf(fn), edge = fn.region?.edge;
    return edge ? { i, solve: edge.solve, f: edge.f } : { i, solve: fn.solve ?? null, f: (x, y, z) => fn.f!(x, y, z) };
  });
  const heights = surfaces.filter((f) => f.solve === 'z');
  // each surface by u and v: its points over a grid of them
  const uvs = fs.filter((f) => f.surface).map((fn) => {
    const m = Math.min(n, 96), [u0, u1] = spec.ur ?? [0, 2 * Math.PI], [v0, v1] = spec.vr ?? [0, 2 * Math.PI];
    const pts = Array.from({ length: (m + 1) * (m + 1) }, (_, k) => fn.surface!(u0 + ((u1 - u0) * (k % (m + 1))) / m, v0 + ((v1 - v0) * Math.floor(k / (m + 1))) / m));
    return { i: spec.fns.indexOf(fn), m, pts };
  });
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
  // (a traced surface: a little coarser than one given by a variable, as it makes many more patches;
  // its samples grow as the cube of it, so never too fine, and coarser still drawn as it changes)
  const m = Math.min(Math.round(n * 0.7), n > 64 ? 36 : n > 40 ? 18 : 22);
  // equations and curves alone, no range written: the box framed on what they draw (a small
  // sphere not lost in it; a curve whole, as it isn't cut off at the box)
  if (traced.length + curves.length + points.length + uvs.length === fs.length && fs.length && !fs.some((f) => f.region) && !spec.ranged) {
    const ps = [...traced.flatMap((fn) => isosurface(fn.f, ranges, 14, 0)).flatMap((q) => q.p), ...uvs.flatMap((q) => q.pts.filter((pt) => pt.every(Number.isFinite)))];
    const lo = [0, 1, 2].map((a) => Math.min(...ps.map((q) => q[a]))), hi = [0, 1, 2].map((a) => Math.max(...ps.map((q) => q[a])));
    // (a surface reaching the box's sides goes on past them: the box stays)
    const reaches = ps.length && Math.max(...[0, 1, 2].map((a) => hi[a] - lo[a])) >= (xr[1] - xr[0]) * 0.8;
    for (let a = 0; a < 3; a++) {
      const [p, q] = extent([...curves.flatMap((c) => c.pts.map((pt) => pt[a])), ...points.map((pt) => pt.p[a])]);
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
    const val = (pa: number, pb: number) => {
      const q = [0, 0, 0];
      q[a] = pa;
      q[b] = pb;
      const w = fn.f(q[0], q[1], q[2]);
      return Number.isFinite(w) ? w : NaN;
    };
    // the grid's cells: (a0, a1, b0, b1, its heights at its corners in turn round it)
    type Cell = [number, number, number, number, number[]];
    const ra = ranges[a], rb = ranges[b];
    const A = (k: number) => ra[0] + ((ra[1] - ra[0]) * k) / n, B = (j: number) => rb[0] + ((rb[1] - rb[0]) * j) / n;
    let cells: Cell[] = [];
    for (let j = 0; j < n; j++) for (let k = 0; k < n; k++)
      cells.push([A(k), A(k + 1), B(j), B(j + 1), [ws[j * (n + 1) + k], ws[j * (n + 1) + k + 1], ws[(j + 1) * (n + 1) + k + 1], ws[(j + 1) * (n + 1) + k]]]);
    // A fine grid (drawn by the graphics card) splits cells in four where they bend, or leave the
    // box, or jump (steep, or an asymptote), twice at most: those worst first, as many as there's
    // room for, all over the surface at once (so no part of it is left coarser than the rest).
    for (let depth = 0; depth < (n >= 64 ? 2 : 0); depth++) {
      const worst: { c: Cell; mid: number; err: number }[] = [];
      for (const c of cells) {
        const w = c[4];
        if (w[0] !== w[0] || w[1] !== w[1] || w[2] !== w[2] || w[3] !== w[3]) continue;
        const wlo = Math.min(w[0], w[1], w[2], w[3]), whi = Math.max(w[0], w[1], w[2], w[3]);
        const mid = val((c[0] + c[1]) / 2, (c[2] + c[3]) / 2);
        const err = (wlo < lo[v] && whi > lo[v]) || (wlo < hi[v] && whi > hi[v]) || whi - wlo > span * 2 ? Infinity : Math.abs(mid - (w[0] + w[1] + w[2] + w[3]) / 4) / span;
        if (err > 0.01) worst.push({ c, mid, err });
      }
      const room = Math.floor((60000 - cells.length) / 3);
      if (room <= 0 || !worst.length) break;
      worst.sort((p, q) => q.err - p.err);
      const split = new Set(worst.slice(0, room).map((q) => q.c));
      const mids = new Map(worst.map((q) => [q.c, q.mid]));
      const next: Cell[] = [];
      for (const c of cells) {
        if (!split.has(c)) {
          next.push(c);
          continue;
        }
        const [a0, a1, b0, b1, w] = c, mid = mids.get(c)!;
        const am = (a0 + a1) / 2, bm = (b0 + b1) / 2;
        const s0 = val(am, b0), s1 = val(a1, bm), s2 = val(am, b1), s3 = val(a0, bm);
        next.push([a0, am, b0, bm, [w[0], s0, mid, s3]], [am, a1, b0, bm, [s0, w[1], s1, mid]], [am, a1, bm, b1, [mid, s1, w[2], s2]], [a0, am, bm, b1, [s3, mid, s2, w[3]]]);
      }
      cells = next;
    }
    const at = (pa: number, pb: number, pw: number) => {
      const pt = [0, 0, 0];
      pt[a] = pa;
      pt[b] = pb;
      pt[v] = pw;
      return pt;
    };
    for (const [a0, a1, b0, b1, w] of cells) {
      if (w[0] !== w[0] || w[1] !== w[1] || w[2] !== w[2] || w[3] !== w[3]) continue;
      const wlo = Math.min(w[0], w[1], w[2], w[3]), whi = Math.max(w[0], w[1], w[2], w[3]);
      // (across an asymptote: no wall joining its two sides)
      if (whi - wlo > span * 2) continue;
      // (nor across a jump, as a piecewise function's or floor's: it has no points between, so
      // no wall there; a steep rise, though, is drawn)
      const jumps = (pa: number, pb: number, qa: number, qb: number, u: number, v: number) =>
        Math.abs(v - u) > span * 0.02 && breaks((t) => val(pa + (qa - pa) * t, pb + (qb - pb) * t), u, v);
      if (whi - wlo > span * 0.02 && (jumps(a0, b0, a1, b0, w[0], w[1]) || jumps(a1, b0, a1, b1, w[1], w[2]) || jumps(a1, b1, a0, b1, w[2], w[3]) || jumps(a0, b1, a0, b0, w[3], w[0]))) continue;
      const p = [at(a0, b0, w[0]), at(a1, b0, w[1]), at(a1, b1, w[2]), at(a0, b1, w[3])];
      // (most cells are inside the box: only those reaching out of it are cut)
      const cut = wlo >= lo[v] && whi <= hi[v] ? p : clipToBox(p, lo, hi);
      if (cut.length >= 3) patches.push({ p: cut, i, mesh: true, axes: [a, b] });
    }
  });
  // a surface by u and v: each cell of its grid, cut to the box (none across a jump, nor where it isn't)
  for (const { i, m, pts } of uvs) {
    const big = Math.max(...[0, 1, 2].map((a) => hi[a] - lo[a]));
    for (let j = 0; j < m; j++) for (let k = 0; k < m; k++) {
      const q = [pts[j * (m + 1) + k], pts[j * (m + 1) + k + 1], pts[(j + 1) * (m + 1) + k + 1], pts[(j + 1) * (m + 1) + k]];
      if (q.some((pt) => !pt.every(Number.isFinite))) continue;
      if (q.some((pt, c) => c && Math.hypot(pt[0] - q[0][0], pt[1] - q[0][1], pt[2] - q[0][2]) > big)) continue;
      const cut = clipToBox(q, lo, hi);
      if (cut.length >= 3) patches.push({ p: cut, i, mesh: false });
    }
  }
  // where two surfaces z = … meet: a line, in the text's colour (as a curve's segments)
  if (spec.meets !== false)
    for (let a = 0; a < heights.length; a++)
      for (let b = a + 1; b < heights.length; b++) {
        const fa = heights[a].f, fb = heights[b].f;
        const lines = contour((x, y) => fa(x, y, 0) - fb(x, y, 0), ranges[0], ranges[1], Math.min(n, 160), Math.min(n, 160));
        for (const line of lines)
          for (let k = 1; k < line.length; k++) {
            const P = [line[k - 1][0], line[k - 1][1], fa(line[k - 1][0], line[k - 1][1], 0)], Q = [line[k][0], line[k][1], fa(line[k][0], line[k][1], 0)];
            if (!P.every(Number.isFinite) || !Q.every(Number.isFinite)) continue;
            const cut = clipSegment(P, Q, lo, hi);
            if (cut) patches.push({ p: cut, i: -1, mesh: false, line: true });
          }
      }
  // each surface z = …'s contour lines on the box's floor, in its colour: a contour map under it
  // (as many as its own contour lines, at the same heights: see Look3d)
  if (spec.floor)
    for (const fn of heights)
      for (let k = 1; k < 12; k++) {
        const level = lo[2] + ((hi[2] - lo[2]) * k) / 12;
        for (const line of contour((x, y) => fn.f(x, y, 0) - level, ranges[0], ranges[1], Math.min(n, 120), Math.min(n, 120)))
          for (let j = 1; j < line.length; j++) {
            const P = [line[j - 1][0], line[j - 1][1], lo[2]], Q = [line[j][0], line[j][1], lo[2]];
            if (P.every(Number.isFinite) && Q.every(Number.isFinite)) patches.push({ p: [P, Q], i: fn.i, mesh: false, line: true, thin: true });
          }
      }
  // a point: a dot, if it's in the box
  for (const { i, p: q } of points) if (q.every((v, a) => v >= lo[a] && v <= hi[a])) patches.push({ p: [q], i, mesh: false, dot: true });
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
  patches: { d: string; i: number; lit: number; h: number; mesh: boolean; pts?: number[]; line?: boolean; dot?: boolean; thin?: boolean }[];
  /** Room left under the box for its sliders (one row each). */
  sliderRows: { y: number; h: number };
  /** The box's edges behind the surfaces, and their grid lines. */
  back: { x1: number; y1: number; x2: number; y2: number }[];
  grid: { x1: number; y1: number; x2: number; y2: number }[];
  /** Tick labels, and each axis's name. */
  ticks: { x: number; y: number; label: string; anchor: 'start' | 'middle' | 'end' }[];
  names: { x: number; y: number; label: string }[];
  errors: string[];
  area: Box;
  /** How data goes onto the page: the box's ranges, each side's length in the -1..1 box, and pixels per unit of it. */
  frame: Frame3d;
  /** Where the -1..1 box's middle goes on the page, and the light (for drawing it otherwise, see render3d). */
  camera: { cx: number; cy: number; light: number[] };
};
export type Frame3d = { ranges: [number, number][]; scale: number[]; k: number };

/**
 * A 3D graph's x and y ranges after a drag of dx, dy pixels across it, turned as `view` says:
 * its floor moves with the pointer (looking from low down, as if from a little higher, so a
 * drag up and down still moves it).
 */
export function pan3d({ ranges: [[x0, x1], [y0, y1]], scale: [sx, sy], k }: Frame3d, view: View, dx: number, dy: number): { xr: [number, number]; yr: [number, number] } {
  const az = (view[0] * Math.PI) / 180, el = (view[1] * Math.PI) / 180;
  const ca = Math.cos(az), sa = Math.sin(az), se = Math.sin(el);
  const across = dx / k, away = -dy / (k * (Math.abs(se) < 0.25 ? Math.sign(se || 1) * 0.25 : se));
  const du = across * ca + away * sa, dv = -across * sa + away * ca;
  const mx = (du * (x1 - x0)) / (2 * sx), my = (dv * (y1 - y0)) / (2 * sy);
  return { xr: [x0 - mx, x1 - mx], yr: [y0 - my, y1 - my] };
}

/** How much a turn of the wheel zooms a graph (down: out, k > 1), the same however big a step the wheel reports. */
export const wheelZoom = (e: { deltaY: number }) => Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.004);

/** A range zoomed `k` times round `c` (its middle unless given), which stays where it is (k < 1 in, k > 1 out). */
export const zoomRange = ([a, b]: [number, number], k: number, c = (a + b) / 2): [number, number] => [c + (a - c) * k, c + (b - c) * k];

/** The values at a point (x, y) of a 2D graph drawn in `area`, showing `ranges`. */
export const valueAt = (v: { area: { x: number; y: number; w: number; h: number }; ranges: { x: [number, number]; y: [number, number] } }, x: number, y: number) => ({
  x: v.ranges.x[0] + ((x - v.area.x) / v.area.w) * (v.ranges.x[1] - v.ranges.x[0]),
  y: v.ranges.y[1] - ((y - v.area.y) / v.area.h) * (v.ranges.y[1] - v.ranges.y[0]),
});

/** A 3D graph's ranges zoomed round their middles (k < 1 in, k > 1 out): x and y, and z if it's set (else it fits what's drawn). */
export function zoom3d(spec: PlotSpec, k: number): { xr: [number, number]; yr: [number, number]; zr?: [number, number] } {
  const z = ([a, b]: [number, number]): [number, number] => [(a + b) / 2 - ((b - a) / 2) * k, (a + b) / 2 + ((b - a) / 2) * k];
  return { xr: z(spec.xr), yr: z(spec.yr ?? spec.xr), ...(spec.zr ? { zr: z(spec.zr) } : {}) };
}

/**
 * A 3D graph laid out in box `b`, turned as `view` says (`n`: patches along each side of a
 * surface; `raw`: each patch's corners as numbers, not a path, for a canvas while it's turned;
 * `bare`: no patches, only the box round them, its ticks, and how to draw them otherwise).
 */
export function plot3dGeometry(spec: PlotSpec, b: Box, view: View = VIEW, n = 32, raw = false, bare = false): Plot3dGeom {
  const rows = spec.sliders?.length ?? 0;
  const area: Box = { x: b.x + 6, y: b.y + 6, w: Math.max(10, b.w - 12), h: Math.max(10, b.h - 12 - rows * SLIDER_ROW) };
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
  const patches = (bare ? [] : solid.patches).map((q, k) => {
    const pts: number[] = [];
    let near = 0, high = 0;
    for (let c = from[k]; c < from[k + 1]; c++) {
      const u = units[c * 3], v = units[c * 3 + 1], w = units[c * 3 + 2];
      const across = u * ca - v * sa, away = u * sa + v * ca;
      pts.push(cx + across * k3, cy - (w * ce + away * se) * k3);
      near += -away * ce + w * se;
      high += w;
    }
    // (how high its middle is, 0 at the box's floor to 1 at its top: for a colour scale)
    const h = (high / (from[k + 1] - from[k]) / (sz || 1) + 1) / 2;
    const lit = Math.min(1, Math.abs(normals[k * 3] * lx + normals[k * 3 + 1] * ly + normals[k * 3 + 2] * lz));
    let d = '';
    if (!raw) for (let c = 0; c < pts.length; c += 2) d += `${c ? 'L' : 'M'}${pts[c].toFixed(1)},${pts[c + 1].toFixed(1)}`;
    // (a curve's segment: a line, not closed)
    return { d: raw ? '' : q.line || q.dot ? d : d + 'Z', pts: raw ? pts : undefined, i: q.i, lit, h, mesh: q.mesh, near: near / (from[k + 1] - from[k]), ...(q.line ? { line: true } : {}), ...(q.thin ? { thin: true } : {}), ...(q.dot ? { dot: true } : {}) };
  });
  // a region's sides on the box: those facing away are behind it (not drawn), those facing the
  // viewer are in front of all else in the box (drawn last)
  const facing = (w: number) => {
    const c = [0, 0, 0];
    c[w >> 1] = (w & 1 ? 1 : -1) * [sx, sy, sz][w >> 1];
    return screen(c[0], c[1], c[2]).near > screen(0, 0, 0).near;
  };
  const shown = bare ? [] : patches.filter((q, k) => {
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
    sliderRows: { y: area.y + area.h + 4, h: SLIDER_ROW },
    frame: { ranges: solid.ranges, scale: solid.scale, k: k3 },
    camera: { cx, cy, light: [lx, ly, lz] },
    errors: spec.fns.filter((f) => f.err && !f.hidden).map((f) => `${f.src}: ${f.err}`),
    area,
  };
}

/** Whether a graph's label makes it 3D. */
export const isPlot3d = (label: string | undefined) => !!label && !!parsePlot(label).three;
