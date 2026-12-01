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

import type { Box } from './shapes';

/**
 * A line of a graph read (`line`: as the label says it), or why it can't be. `solve`: the
 * variable it gives (y = …, x = …, z = …), `f` that variable's value from the others; null: an
 * equation that holds where `f` is 0.
 */
export type Fn = { src: string; line: string; solve?: Axis | null; f: ((x: number, y?: number, z?: number) => number) | null; err?: string };
export type Axis = 'x' | 'y' | 'z';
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
  /** Whether any range was written (else one traced can be zoomed in on). */
  ranged?: boolean;
};

const FUNCS: Record<string, (...a: number[]) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  sec: (x) => 1 / Math.cos(x), csc: (x) => 1 / Math.sin(x), cot: (x) => 1 / Math.tan(x),
  asin: Math.asin, acos: Math.acos, atan: Math.atan, arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  exp: Math.exp, ln: Math.log, log: Math.log10, lg: Math.log10, log2: Math.log2,
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, round: Math.round,
  sgn: Math.sign, sign: Math.sign, min: Math.min, max: Math.max,
};
const CONSTS: Record<string, number> = { pi: Math.PI, 'π': Math.PI, e: Math.E, tau: 2 * Math.PI, 'τ': 2 * Math.PI };

type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string };

/** LaTeX's ways of writing what this reads, as it reads them: \frac{a}{b}, \sqrt{x}, \cdot, \sin… */
function unlatex(s: string): string {
  // (a fraction or a root may hold braces of its own, as typed math writes them: \frac{x^{2}}{4})
  let out = '';
  let i = 0;
  const arg = (): string => {
    while (s[i] === ' ') i++;
    if (s[i] !== '{') {
      const one = /^\\[a-zA-Z]+|^./s.exec(s.slice(i))?.[0] ?? '';
      i += one.length;
      return unlatex(one);
    }
    let depth = 0, j = i;
    for (; j < s.length; j++) {
      if (s[j] === '{') depth++;
      else if (s[j] === '}' && !--depth) break;
    }
    const inner = s.slice(i + 1, j);
    i = j + 1;
    return unlatex(inner);
  };
  while (i < s.length) {
    const head = /^\\(?:[dt]?frac|sqrt|operatorname|mathrm|text)(?![a-zA-Z])/.exec(s.slice(i))?.[0];
    if (!head) {
      out += s[i++];
      continue;
    }
    i += head.length;
    if (head.endsWith('frac')) out += `((${arg()})/(${arg()}))`;
    else if (head === '\\sqrt') {
      // \sqrt[3]{x}: the cube root
      const n = /^\s*\[([^\]]*)\]/.exec(s.slice(i));
      if (n) i += n[0].length;
      out += n ? `((${arg()})^(1/(${unlatex(n[1])})))` : `sqrt(${arg()})`;
    } else out += ` ${arg()} `;
  }
  s = out;
  return s
    .replace(/\\left|\\right|\\[,;:! ]|\\quad/g, ' ')
    .replace(/\\cdot|\\times/g, '*')
    .replace(/\\([a-zA-Z]+)/g, '$1')
    .replace(/[{[]/g, '(')
    .replace(/[}\]]/g, ')')
    .replace(/[−–]/g, '-')
    .replace(/[·×]/g, '*');
}

function tokens(src: string): Tok[] {
  const out: Tok[] = [];
  const s = unlatex(src);
  for (let i = 0; i < s.length; ) {
    const c = s[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i));
    if (num && /[\d.]/.test(c)) {
      // (an `e` after a number that isn't an exponent is the constant: 2e is 2·e)
      const m = num[2] && /^e[+-]?\d/i.test(s.slice(i + num[1].length)) ? num[0] : num[1];
      out.push({ t: 'num', v: parseFloat(m) });
      i += m.length;
      continue;
    }
    const id = /^(arcsin|arccos|arctan|asin|acos|atan|sinh|cosh|tanh|sqrt|cbrt|floor|ceil|round|log2|sign|sin|cos|tan|sec|csc|cot|exp|abs|sgn|min|max|tau|ln|log|lg|pi|[a-zA-Zπτ])/.exec(s.slice(i));
    if (id) {
      out.push({ t: 'id', v: id[1] });
      i += id[1].length;
      continue;
    }
    if ('+-*/^(),|'.includes(c)) {
      out.push({ t: 'op', v: c });
      i++;
      continue;
    }
    if (c === '²' || c === '³') {
      out.push({ t: 'op', v: '^' }, { t: 'num', v: c === '²' ? 2 : 3 });
      i++;
      continue;
    }
    throw new Error(`what's “${c}”?`);
  }
  return out;
}

type Node = (x: number, y: number, z: number) => number;
/** An expression read: as a function, and as LaTeX (`br`: in brackets a fraction or a script doesn't need). */
type Expr = { f: Node; tex: string; br?: boolean };

/** LaTeX's names for the functions it sets upright itself; the rest are \operatorname. */
const TEX_OPS = new Set('sin cos tan sec csc cot arcsin arccos arctan sinh cosh tanh exp ln log lg min max'.split(' '));
const TEX_CONSTS: Record<string, string> = { pi: '\\pi ', 'π': '\\pi ', e: 'e', tau: '\\tau ', 'τ': '\\tau ' };
/** What's in brackets, without them (a fraction's or a script's own braces group it). */
const bare = (e: Expr) => (e.br ? e.tex.slice('\\left('.length, -'\\right)'.length) : e.tex);

/** An expression in x (y and z) as a function, or an error saying what's wrong with it. */
export function compile(src: string): (x: number, y?: number, z?: number) => number {
  const f = read(src).f;
  return (x, y = 0, z = 0) => f(x, y, z);
}

/**
 * An expression as LaTeX that says the same: a line of a graph written as plain text (as older
 * notes have it), to type in as math. `sin(3x)/3` is \frac{\sin(3x)}{3}, where typing it on the
 * page would make the 3x the fraction's top. Null if it isn't one.
 */
export function plotTex(src: string): string | null {
  try {
    const sides = splitEq(src);
    return sides.length === 2 ? `${read(sides[0]).tex}=${read(sides[1]).tex}` : read(src).tex;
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
  if (out.length > 2) throw new Error('one = a line');
  return out.map((x) => x.trim());
}

function read(src: string): Expr & { vars: Set<Axis> } {
  const ts = tokens(src);
  let i = 0;
  const vars = new Set<Axis>();
  const peek = () => ts[i];
  const isOp = (v: string) => ts[i]?.t === 'op' && ts[i].v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new Error(`a “${v}” missing`);
    i++;
  };
  const isFunc = (t: Tok | undefined) => t?.t === 'id' && t.v in FUNCS;
  /** Can this token start a factor (for a product written without ·: 2x, x(x+1), 2 sin x)? */
  const startsFactor = (t: Tok | undefined) => !!t && (t.t === 'num' || t.t === 'id' || (t.t === 'op' && (t.v === '(' || t.v === '|')));

  // sum := product (± product)*
  function sum(): Expr {
    let a = product(false);
    while (isOp('+') || isOp('-')) {
      const op = ts[i++].v, l = a.f, r = product(false);
      a = { f: op === '+' ? (x, y, z) => l(x, y, z) + r.f(x, y, z) : (x, y, z) => l(x, y, z) - r.f(x, y, z), tex: `${a.tex}${op}${r.tex}` };
    }
    return a;
  }
  // product := unary (( * | / | nothing ) unary)*; as a function's argument without brackets, it
  // stops at the next function (sin x cos x is sin(x)·cos(x))
  function product(arg: boolean): Expr {
    let a = unary();
    for (;;) {
      if (isOp('*') || isOp('/')) {
        const op = ts[i++].v, l = a, r = unary();
        a = op === '*' ? { f: (x, y, z) => l.f(x, y, z) * r.f(x, y, z), tex: `${l.tex}\\cdot ${r.tex}` } : { f: (x, y, z) => l.f(x, y, z) / r.f(x, y, z), tex: `\\frac{${bare(l)}}{${bare(r)}}` };
      } else if (startsFactor(peek()) && !(arg && isFunc(peek())) && !(isOp('|') && inAbs > 0)) {
        const l = a, r = unary();
        // (a number after something is written with a dot: 2·3, not 23)
        a = { f: (x, y, z) => l.f(x, y, z) * r.f(x, y, z), tex: `${l.tex}${/^[\d.]/.test(r.tex) ? '\\cdot ' : ' '}${r.tex}` };
      } else return a;
    }
  }
  // unary := -unary | power (so -x^2 is -(x^2))
  function unary(): Expr {
    if (isOp('-')) {
      i++;
      const a = unary();
      return { f: (x, y, z) => -a.f(x, y, z), tex: `-${a.tex}` };
    }
    if (isOp('+')) {
      i++;
      return unary();
    }
    return power();
  }
  // power := atom (^ unary)?  (to the right: 2^3^2 is 2^9)
  function power(): Expr {
    const a = atom();
    if (isOp('^')) {
      i++;
      const b = unary();
      return { f: (x, y, z) => Math.pow(a.f(x, y, z), b.f(x, y, z)), tex: `${a.tex}^{${bare(b)}}` };
    }
    return a;
  }
  let inAbs = 0;
  function atom(): Expr {
    const t = ts[i];
    if (!t) throw new Error('it ends too soon');
    if (t.t === 'num') {
      i++;
      const v = t.v;
      return { f: () => v, tex: String(v) };
    }
    if (t.t === 'op' && t.v === '(') {
      i++;
      const a = sum();
      expect(')');
      return { f: a.f, tex: `\\left(${a.tex}\\right)`, br: true };
    }
    if (t.t === 'op' && t.v === '|') {
      i++;
      inAbs++;
      const a = sum();
      inAbs--;
      expect('|');
      return { f: (x, y, z) => Math.abs(a.f(x, y, z)), tex: `\\left|${a.tex}\\right|` };
    }
    if (t.t === 'id') {
      i++;
      if (t.v in FUNCS) {
        const f = FUNCS[t.v];
        // sin^2 x: the function's result squared
        let pow: Expr | null = null;
        if (isOp('^')) {
          i++;
          pow = atom();
        }
        let args: Expr[], inBrackets = false;
        if (isOp('(')) {
          i++;
          args = [sum()];
          while (isOp(',')) i++, args.push(sum());
          expect(')');
          inBrackets = true;
        } else args = [product(true)];
        const call: Node = args.length === 1 ? (x, y, z) => f(args[0].f(x, y, z)) : (x, y, z) => f(...args.map((a) => a.f(x, y, z)));
        const inner = args.map((a) => a.tex).join(',');
        const name = TEX_OPS.has(t.v) ? `\\${t.v}` : `\\operatorname{${t.v}}`;
        const tex =
          t.v === 'sqrt' && args.length === 1 ? `\\sqrt{${bare(args[0])}}`
          : t.v === 'abs' && args.length === 1 ? `\\left|${bare(args[0])}\\right|`
          : `${name}${pow ? `^{${bare(pow)}}` : ''}${inBrackets ? `\\left(${inner}\\right)` : ` ${inner}`}`;
        const powered = pow && (t.v === 'sqrt' || t.v === 'abs') ? `\\left(${tex}\\right)^{${bare(pow)}}` : tex;
        return { f: pow ? (x, y, z) => Math.pow(call(x, y, z), pow!.f(x, y, z)) : call, tex: powered };
      }
      if (t.v === 'x') return vars.add('x'), { f: (x) => x, tex: 'x' };
      if (t.v === 'y') return vars.add('y'), { f: (_x, y) => y, tex: 'y' };
      if (t.v === 'z') return vars.add('z'), { f: (_x, _y, z) => z, tex: 'z' };
      if (t.v in CONSTS) {
        const v = CONSTS[t.v];
        return { f: () => v, tex: TEX_CONSTS[t.v] ?? t.v };
      }
      throw new Error(`what's “${t.v}”? (plot in x, y and z)`);
    }
    throw new Error(`a “${t.v}” out of place`);
  }
  const e = sum();
  if (i < ts.length) throw new Error(`a “${(ts[i] as { v: unknown }).v}” out of place`);
  return { ...e, vars };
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
  for (const raw of src.split(/\n|;/)) {
    // (a line typed as math is saved as $LaTeX$: its range written as LaTeX writes it)
    const line = raw.trim().replace(/^\$([^$]*)\$$/, '$1').trim()
      .replace(/\\in(?![a-zA-Z])/g, '∈').replace(/\\colon/g, ':').replace(/\\(?:[lc]?dots|ldotp)(?![a-zA-Z])/g, '..').replace(/\\left|\\right/g, '');
    if (!line) continue;
    const range = /^([xyz])\s*(?::|∈|in\b|=)\s*[[(]?\s*(.+?)\s*(?:\.\.|…|,|\bto\b)\s*(.+?)\s*[\])]?$/.exec(line);
    if (range && !/[xyz]/.test(range[2] + range[3])) {
      try {
        const a = rangeNum(range[2]), b = rangeNum(range[3]);
        if (a !== b) {
          const r: [number, number] = [Math.min(a, b), Math.max(a, b)];
          if (range[1] === 'x') (xr = r), (piTicks = /pi|π/.test(line));
          else if (range[1] === 'y') yr = r;
          else zr = r;
          ranged = true;
        }
      } catch {}
      continue;
    }
    lines.push({ raw: raw.trim(), text: line });
  }
  // each line: an expression, a variable given by one (y = …, f(x) = …, x = y^2, x^2 = y), or an equation
  type Read = { src: string; solve: Axis | null; f: Node; vars: Set<Axis>; bare?: boolean };
  const readLine = (text: string): Read => {
    // (f(x) = …, f(x, y) = …: what it gives is y, or z)
    const named = /^\s*[a-zA-Z]\s*\(\s*x\s*(,\s*y\s*)?\)\s*=\s*/.exec(text);
    if (named) {
      const r = read(text.slice(named[0].length));
      return { src: text.slice(named[0].length), solve: named[1] || r.vars.has('y') ? 'z' : 'y', f: r.f, vars: r.vars, bare: true };
    }
    const sides = splitEq(text);
    if (sides.length === 1) {
      const r = read(text);
      if (r.vars.has('z')) throw new Error('with z in it, write it as an equation (… = 0)');
      return { src: text, solve: r.vars.has('y') ? 'z' : 'y', f: r.f, vars: r.vars, bare: true };
    }
    const [l, r] = sides.map(read);
    const lone = (src: string) => (/^\s*[xyz]\s*$/.test(src) ? (src.trim() as Axis) : null);
    // a variable alone on one side, not on the other: given by it
    for (const [v, other, src] of [[lone(sides[0]), r, sides[1]], [lone(sides[1]), l, sides[0]]] as const) {
      if (v && !other.vars.has(v)) return { src, solve: v, f: other.f, vars: new Set([v, ...other.vars]) };
    }
    const vars = new Set([...l.vars, ...r.vars]);
    if (!vars.size) throw new Error('nothing in it to plot');
    return { src: text, solve: null, f: (x, y, z) => l.f(x, y, z) - r.f(x, y, z), vars };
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
    // (in 3D, an expression in x alone is a surface too: z = it)
    return { src: r.src, line: raw, solve: three && r.bare ? 'z' : r.solve, f: (x, y = 0, z = 0) => f(x, y, z) };
  });
  return three ? { fns, xr, yr: yr ?? xr, piTicks, three, zr, ranged } : { fns, xr, yr, piTicks, ranged };
}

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
  /** Each function's curve (a path in box coordinates), in its order. */
  curves: { d: string; i: number }[];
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

/** Points along a curve as a path: `v` against `t`, broken where it isn't defined or jumps across `lo..hi` (an asymptote). */
function sampled(n: number, t: (k: number) => number, v: (k: number) => number, lo: number, hi: number, at: (t: number, v: number) => { x: number; y: number }): string {
  let d = '', pen = false, prev = NaN;
  const span = hi - lo, mid = (lo + hi) / 2;
  for (let k = 0; k <= n; k++) {
    const y = v(k);
    const jump = !Number.isNaN(prev) && !Number.isNaN(y) && Math.abs(y - prev) > span * 0.9 && Math.sign(y - mid) !== Math.sign(prev - mid);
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
        const t = a / (a - b);
        const q: [number, number] = [X(i1) + (X(i2) - X(i1)) * t, Y(j1) + (Y(j2) - Y(j1)) * t];
        const m = F(q[0], q[1]);
        // (at a zero, F there is small next to its values either side; across a pole it isn't)
        if (Number.isFinite(m) && Math.abs(m) <= Math.max(Math.abs(a), Math.abs(b)) * 0.5) p = q;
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

/** Equations alone, with no range written: the ranges that frame what they draw (null: as they are). */
function framed(lines: [number, number][][], xr: [number, number], yr: [number, number], aspect: number): { xr: [number, number]; yr: [number, number] } | null {
  const ps = lines.flat();
  if (!ps.length) return null;
  const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
  let [a, b, c, d] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // (reaching the edges: it goes on past them, so the ranges stay)
  if (b - a > (xr[1] - xr[0]) * 0.8 || d - c > (yr[1] - yr[0]) * 0.8) return null;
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
  const ofX = fs.filter((f) => f.solve !== 'x' && f.solve !== null), ofY = fs.filter((f) => f.solve === 'x'), traced = fs.filter((f) => f.solve === null);
  const aspect = area.h / area.w;
  const gridFor = (w: number) => Math.max(40, Math.min(240, Math.round(w / 2.5)));
  // the values of y = … curves, then the y range: as set, or what they cover (not their far
  // reaches near an asymptote: the middle 96% of what they reach), with a little room; with
  // none, the same scale as x (so a circle is round)
  const vals = ofX.map((fn) => Array.from({ length: samples + 1 }, (_, k) => {
    const y = fn.f!(x0 + ((x1 - x0) * k) / samples);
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
  const trace = (fn: Fn, xr: [number, number], yr: [number, number], nx: number, ny: number) => contour((x, y) => fn.f!(x, y), xr, yr, nx, ny);
  if (traced.length && traced.length === fs.length && !spec.ranged) {
    const fit = framed(traced.flatMap((fn) => trace(fn, [x0, x1], yr!, 60, Math.max(20, Math.round(60 * aspect)))), [x0, x1], yr, aspect);
    if (fit) ([x0, x1] = fit.xr), (yr = fit.yr);
  }
  const [y0, y1] = yr;
  const at = (x: number, y: number) => ({ x: area.x + ((x - x0) / (x1 - x0)) * area.w, y: area.y + area.h - ((y - y0) / (y1 - y0)) * area.h });
  const ny = Math.max(120, Math.round(area.h * 1.5));
  const curves = [
    ...ofX.map((fn, k) => ({ d: sampled(samples, (q) => x0 + ((x1 - x0) * q) / samples, (q) => vals[k][q], y0, y1, at), i: spec.fns.indexOf(fn) })),
    // x = …: x against y
    ...ofY.map((fn) => ({
      d: sampled(ny, (q) => y0 + ((y1 - y0) * q) / ny, (q) => { const x = fn.f!(0, y0 + ((y1 - y0) * q) / ny); return Number.isFinite(x) ? x : NaN; }, x0, x1, (y, x) => at(x, y)),
      i: spec.fns.indexOf(fn),
    })),
    ...traced.map((fn) => ({
      d: trace(fn, [x0, x1], [y0, y1], gridFor(area.w), gridFor(area.h)).map((l) => l.map((p, k) => `${k ? 'L' : 'M'}${at(p[0], p[1]).x.toFixed(1)},${at(p[0], p[1]).y.toFixed(1)}`).join('')).join(''),
      i: spec.fns.indexOf(fn),
    })),
  ].sort((p, q) => p.i - q.i);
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
  return { curves, axes, grid, xticks, yticks, errors: spec.fns.filter((f) => f.err).map((f) => `${f.src}: ${f.err}`), area, at };
}

// ── 3D ──

/** How a 3D graph is turned, in degrees: round its upright axis, and looking down from level. */
export type View = [number, number];
export const VIEW: View = [-55, 28];

type Range = [number, number];
/** A patch of a surface in the graph's own coordinates (`mesh`: one of a grid, its edges shown). */
type Patch3 = { p: number[][]; i: number; mesh: boolean };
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
        const t = vs[a] / (vs[a] - vs[b]);
        const q = [0, 1, 2].map((d) => at(d, cs[a][d] + (cs[b][d] - cs[a][d]) * t));
        const f = F(q[0], q[1], q[2]);
        // (a pole, not a zero: F there is large)
        if (!(Math.abs(f) <= Math.max(Math.abs(vs[a]), Math.abs(vs[b])) * 0.5)) ok = false;
        pts.set(key, q);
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
  const heights = fs.filter((f) => f.solve === 'z');
  // a surface z = … over an n × n grid of x and y
  const grid = (fn: Fn, a: number, b: number, ra: Range, rb: Range) => Array.from({ length: (n + 1) * (n + 1) }, (_, k) => {
    const q = [0, 0, 0];
    q[a] = ra[0] + ((ra[1] - ra[0]) * (k % (n + 1))) / n;
    q[b] = rb[0] + ((rb[1] - rb[0]) * Math.floor(k / (n + 1))) / n;
    const w = fn.f!(q[0], q[1], q[2]);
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
  const traced = fs.filter((f) => f.solve === null);
  // (a traced surface: a little coarser than one given by a variable, as it makes many more patches)
  const m = Math.round(n * 0.7);
  // equations alone, no range written: the box framed on what they draw (a small sphere not lost in it)
  if (traced.length === fs.length && traced.length && !spec.ranged) {
    const ps = traced.flatMap((fn) => isosurface((x, y, z) => fn.f!(x, y, z), ranges, 14, 0)).flatMap((q) => q.p);
    if (ps.length) {
      const lo = [0, 1, 2].map((a) => Math.min(...ps.map((q) => q[a]))), hi = [0, 1, 2].map((a) => Math.max(...ps.map((q) => q[a])));
      const span = Math.max(...[0, 1, 2].map((a) => hi[a] - lo[a]));
      if (span < (xr[1] - xr[0]) * 0.8) {
        const half = Math.max(span, 1e-3) * 0.6;
        ranges = [0, 1, 2].map((a) => [(lo[a] + hi[a]) / 2 - half, (lo[a] + hi[a]) / 2 + half]) as [Range, Range, Range];
      }
    }
  }
  const lo = ranges.map((r) => r[0]), hi = ranges.map((r) => r[1]);
  const patches: Patch3[] = [];
  fs.forEach((fn) => {
    const i = spec.fns.indexOf(fn);
    if (fn.solve === null) return void patches.push(...isosurface((x, y, z) => fn.f!(x, y, z), ranges, m, i));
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
  patches: { d: string; i: number; lit: number; mesh: boolean; pts?: number[] }[];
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
    return { d: raw ? '' : d + 'Z', pts: raw ? pts : undefined, i: q.i, lit, mesh: q.mesh, near: near / (from[k + 1] - from[k]) };
  });
  patches.sort((p, q) => p.near - q.near);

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
    patches: patches.map(({ near: _, ...q }) => q),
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
