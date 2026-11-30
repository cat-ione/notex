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
// A line in x and y (z = x^2 + y^2, or just sin x cos y) makes the graph 3D: each line a surface
// over the x and y ranges (y: is then where y goes, as x: is; z: the height shown), drawn as
// shaded patches back to front from the way it's turned (`view` on the shape).

import type { Box } from './shapes';

/** A function of x, or of x and y (`line`: as its line in the label says it), or why it isn't one. */
export type Fn = { src: string; line: string; f: ((x: number, y?: number) => number) | null; err?: string };
/**
 * A graph's label read. `three`: a graph of surfaces, its y range where y goes (else the x
 * range's) and `zr` the height shown (else what the surfaces reach).
 */
export type PlotSpec = { fns: Fn[]; xr: [number, number]; yr: [number, number] | null; piTicks: boolean; three?: boolean; zr?: [number, number] | null };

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

type Node = (x: number, y: number) => number;
/** An expression read: as a function, and as LaTeX (`br`: in brackets a fraction or a script doesn't need). */
type Expr = { f: Node; tex: string; br?: boolean };

/** LaTeX's names for the functions it sets upright itself; the rest are \operatorname. */
const TEX_OPS = new Set('sin cos tan sec csc cot arcsin arccos arctan sinh cosh tanh exp ln log lg min max'.split(' '));
const TEX_CONSTS: Record<string, string> = { pi: '\\pi ', 'π': '\\pi ', e: 'e', tau: '\\tau ', 'τ': '\\tau ' };
/** What's in brackets, without them (a fraction's or a script's own braces group it). */
const bare = (e: Expr) => (e.br ? e.tex.slice('\\left('.length, -'\\right)'.length) : e.tex);

/** An expression in x (and y) as a function, or an error saying what's wrong with it. */
export function compile(src: string): (x: number, y?: number) => number {
  const f = read(src).f;
  return (x, y = 0) => f(x, y);
}

/**
 * An expression as LaTeX that says the same: a line of a graph written as plain text (as older
 * notes have it), to type in as math. `sin(3x)/3` is \frac{\sin(3x)}{3}, where typing it on the
 * page would make the 3x the fraction's top. Null if it isn't one.
 */
export function plotTex(src: string): string | null {
  try {
    return read(src).tex;
  } catch {
    return null;
  }
}

function read(src: string): Expr & { usesY: boolean } {
  const ts = tokens(src);
  let i = 0, usesY = false;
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
      a = { f: op === '+' ? (x, y) => l(x, y) + r.f(x, y) : (x, y) => l(x, y) - r.f(x, y), tex: `${a.tex}${op}${r.tex}` };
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
        a = op === '*' ? { f: (x, y) => l.f(x, y) * r.f(x, y), tex: `${l.tex}\\cdot ${r.tex}` } : { f: (x, y) => l.f(x, y) / r.f(x, y), tex: `\\frac{${bare(l)}}{${bare(r)}}` };
      } else if (startsFactor(peek()) && !(arg && isFunc(peek())) && !(isOp('|') && inAbs > 0)) {
        const l = a, r = unary();
        // (a number after something is written with a dot: 2·3, not 23)
        a = { f: (x, y) => l.f(x, y) * r.f(x, y), tex: `${l.tex}${/^[\d.]/.test(r.tex) ? '\\cdot ' : ' '}${r.tex}` };
      } else return a;
    }
  }
  // unary := -unary | power (so -x^2 is -(x^2))
  function unary(): Expr {
    if (isOp('-')) {
      i++;
      const a = unary();
      return { f: (x, y) => -a.f(x, y), tex: `-${a.tex}` };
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
      return { f: (x, y) => Math.pow(a.f(x, y), b.f(x, y)), tex: `${a.tex}^{${bare(b)}}` };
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
      return { f: (x, y) => Math.abs(a.f(x, y)), tex: `\\left|${a.tex}\\right|` };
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
        const call: Node = args.length === 1 ? (x, y) => f(args[0].f(x, y)) : (x, y) => f(...args.map((a) => a.f(x, y)));
        const inner = args.map((a) => a.tex).join(',');
        const name = TEX_OPS.has(t.v) ? `\\${t.v}` : `\\operatorname{${t.v}}`;
        const tex =
          t.v === 'sqrt' && args.length === 1 ? `\\sqrt{${bare(args[0])}}`
          : t.v === 'abs' && args.length === 1 ? `\\left|${bare(args[0])}\\right|`
          : `${name}${pow ? `^{${bare(pow)}}` : ''}${inBrackets ? `\\left(${inner}\\right)` : ` ${inner}`}`;
        const powered = pow && (t.v === 'sqrt' || t.v === 'abs') ? `\\left(${tex}\\right)^{${bare(pow)}}` : tex;
        return { f: pow ? (x, y) => Math.pow(call(x, y), pow!.f(x, y)) : call, tex: powered };
      }
      if (t.v === 'x') return { f: (x) => x, tex: 'x' };
      // (a surface's other variable: a graph with it is drawn in 3D)
      if (t.v === 'y') return (usesY = true), { f: (_x, y) => y, tex: 'y' };
      if (t.v in CONSTS) {
        const v = CONSTS[t.v];
        return { f: () => v, tex: TEX_CONSTS[t.v] ?? t.v };
      }
      throw new Error(`what's “${t.v}”? (plot in x, or x and y)`);
    }
    throw new Error(`a “${t.v}” out of place`);
  }
  const e = sum();
  if (i < ts.length) throw new Error(`a “${(ts[i] as { v: unknown }).v}” out of place`);
  return { ...e, usesY };
}

/** A number as written in a range: 2, -1.5, pi, 2pi, pi/2, -3π/4. */
function rangeNum(s: string): number {
  const v = compile(s)(0);
  if (!Number.isFinite(v)) throw new Error(`“${s}” isn't a number`);
  return v;
}

/** A graph's label read: its functions (with their errors), its ranges if set; in x and y, a 3D one. */
export function parsePlot(src: string): PlotSpec {
  const lines: { raw: string; side: string; expr: string }[] = [];
  let xr: [number, number] = [-5, 5], yr: [number, number] | null = null, zr: [number, number] | null = null, piTicks = false;
  for (const raw of src.split(/\n|;/)) {
    // (a line typed as math is saved as $LaTeX$: its range written as LaTeX writes it)
    const line = raw.trim().replace(/^\$([^$]*)\$$/, '$1').trim()
      .replace(/\\in(?![a-zA-Z])/g, '∈').replace(/\\colon/g, ':').replace(/\\(?:[lc]?dots|ldotp)(?![a-zA-Z])/g, '..').replace(/\\left|\\right/g, '');
    if (!line) continue;
    const range = /^([xyz])\s*(?::|∈|in\b|=)\s*[[(]?\s*(.+?)\s*(?:\.\.|…|,|\bto\b)\s*(.+?)\s*[\])]?$/.exec(line);
    if (range && !/[xy]/.test(range[2] + range[3])) {
      try {
        const a = rangeNum(range[2]), b = rangeNum(range[3]);
        if (a !== b) {
          const r: [number, number] = [Math.min(a, b), Math.max(a, b)];
          if (range[1] === 'x') (xr = r), (piTicks = /pi|π/.test(line));
          else if (range[1] === 'y') yr = r;
          else zr = r;
        }
      } catch {}
      continue;
    }
    // y = …, f(x) = …, z = …, f(x, y) = …, or just the expression
    const m = /^\s*(y|z|[a-zA-Z]\s*\(\s*x\s*(?:,\s*y\s*)?\))\s*=\s*/.exec(line);
    lines.push({ raw: raw.trim(), side: m ? m[1].replace(/\s/g, '') : '', expr: m ? line.slice(m[0].length) : line });
  }
  // a surface among them: the graph is 3D (and a line in x alone a surface too, the same along y)
  const uses = (e: string) => { try { return read(e).usesY; } catch { return false; } };
  const three = lines.some((l) => l.side === 'z' || /,/.test(l.side) || (l.side !== 'y' && uses(l.expr)));
  const fns: Fn[] = lines.map(({ raw, side, expr }) => {
    try {
      if (side === 'y' && uses(expr)) throw new Error('y on both sides (a surface is z = …)');
      if (three && side === 'y') throw new Error('a curve in a 3D graph (a surface is z = …)');
      return { src: expr, line: raw, f: compile(expr) };
    } catch (e) {
      return { src: expr, line: raw, f: null, err: (e as Error).message };
    }
  });
  return three ? { fns, xr, yr: yr ?? xr, piTicks, three, zr } : { fns, xr, yr, piTicks };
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

/** A graph laid out in box `b`: its curves sampled (broken where they jump off or aren't defined). */
export function plotGeometry(spec: PlotSpec, b: Box, samples = Math.max(120, Math.round(b.w * 1.5))): PlotGeom {
  const pad = { l: 6, r: 6, t: 6, b: 6 };
  const area: Box = { x: b.x + pad.l, y: b.y + pad.t, w: Math.max(10, b.w - pad.l - pad.r), h: Math.max(10, b.h - pad.t - pad.b) };
  const [x0, x1] = spec.xr;
  const fs = spec.fns.filter((f) => f.f);
  // the values, then the y range: as set, or what the curves cover (not their far reaches near
  // an asymptote: the middle 96% of what they reach), with a little room
  const vals = fs.map((fn) => Array.from({ length: samples + 1 }, (_, k) => {
    const x = x0 + ((x1 - x0) * k) / samples;
    const y = fn.f!(x);
    return Number.isFinite(y) ? y : NaN;
  }));
  let yr = spec.yr;
  if (!yr) {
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
  const [y0, y1] = yr;
  const at = (x: number, y: number) => ({ x: area.x + ((x - x0) / (x1 - x0)) * area.w, y: area.y + area.h - ((y - y0) / (y1 - y0)) * area.h });
  const curves = fs.map((fn, i) => {
    let d = '', pen = false;
    const ys = vals[i];
    for (let k = 0; k <= samples; k++) {
      const x = x0 + ((x1 - x0) * k) / samples, y = ys[k];
      // off where it isn't defined, or jumps across the range (an asymptote), or is far off the box
      const jump = k > 0 && !Number.isNaN(ys[k - 1]) && Math.abs(y - ys[k - 1]) > (y1 - y0) * 0.9 && Math.sign(y - (y0 + y1) / 2) !== Math.sign(ys[k - 1] - (y0 + y1) / 2);
      if (Number.isNaN(y) || jump) {
        pen = false;
        if (Number.isNaN(y)) continue;
      }
      const c = Math.max(y0 - (y1 - y0) * 2, Math.min(y1 + (y1 - y0) * 2, y));
      const p = at(x, c);
      d += `${pen ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      pen = true;
    }
    return { d, i: spec.fns.indexOf(fn) };
  });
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

export type Plot3dGeom = {
  /** The surfaces' patches, back to front: a path, its function and how lit it is (0–1). */
  patches: { d: string; i: number; lit: number }[];
  /** The box's edges behind the surfaces, and their grid lines. */
  back: { x1: number; y1: number; x2: number; y2: number }[];
  grid: { x1: number; y1: number; x2: number; y2: number }[];
  /** Tick labels, and each axis's name. */
  ticks: { x: number; y: number; label: string; anchor: 'start' | 'middle' | 'end' }[];
  names: { x: number; y: number; label: string }[];
  errors: string[];
  area: Box;
};

/** A 3D graph laid out in box `b`, turned as `view` says (`n`: patches along each side). */
export function plot3dGeometry(spec: PlotSpec, b: Box, view: View = VIEW, n = 28): Plot3dGeom {
  const area: Box = { x: b.x + 6, y: b.y + 6, w: Math.max(10, b.w - 12), h: Math.max(10, b.h - 12) };
  const [x0, x1] = spec.xr, [y0, y1] = spec.yr ?? spec.xr;
  const fs = spec.fns.filter((f) => f.f);
  // each surface's heights on an n × n grid
  const zs = fs.map((fn) => Array.from({ length: (n + 1) * (n + 1) }, (_, k) => {
    const z = fn.f!(x0 + ((x1 - x0) * (k % (n + 1))) / n, y0 + ((y1 - y0) * Math.floor(k / (n + 1))) / n);
    return Number.isFinite(z) ? z : NaN;
  }));
  // the height shown: as set, or what they reach (not a spike's far end: then the middle 96%)
  let zr = spec.zr ?? null;
  if (!zr) {
    const all = zs.flat().filter((v) => !Number.isNaN(v)).sort((p, q) => p - q);
    if (!all.length) zr = [-1, 1];
    else {
      let lo = all[0], hi = all[all.length - 1];
      const mlo = all[Math.floor(all.length * 0.02)], mhi = all[Math.min(all.length - 1, Math.ceil(all.length * 0.98) - 1)];
      if (hi - lo > 10 * (mhi - mlo || 1)) (lo = mlo), (hi = mhi);
      if (hi - lo < 1e-9) (lo -= 1), (hi += 1);
      zr = [lo, hi];
    }
  }
  const [z0, z1] = zr;
  // data to a box of -1..1 (a little flatter than it is wide), turned, then onto the page
  const [az, el] = [(view[0] * Math.PI) / 180, (view[1] * Math.PI) / 180];
  const ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
  const unit = (x: number, y: number, z: number) => [((x - x0) / (x1 - x0)) * 2 - 1, ((y - y0) / (y1 - y0)) * 2 - 1, (((z - z0) / (z1 - z0)) * 2 - 1) * 0.75];
  /** A point of the -1..1 box turned: across, up, and towards the viewer. */
  const turn = (u: number, v: number, w: number) => {
    const across = u * ca - v * sa, away = u * sa + v * ca;
    return { across, up: w * ce + away * se, near: -away * ce + w * se };
  };
  // fit the turned box's corners in the area
  const corners: number[][] = [];
  for (const u of [-1, 1]) for (const v of [-1, 1]) for (const w of [-0.75, 0.75]) corners.push([u, v, w]);
  const tc = corners.map(([u, v, w]) => turn(u, v, w));
  const minA = Math.min(...tc.map((c) => c.across)), maxA = Math.max(...tc.map((c) => c.across));
  const minU = Math.min(...tc.map((c) => c.up)), maxU = Math.max(...tc.map((c) => c.up));
  // (room round it for the tick labels)
  const k = Math.min((area.w - 40) / (maxA - minA), (area.h - 34) / (maxU - minU));
  const cx = area.x + area.w / 2 - ((minA + maxA) / 2) * k, cy = area.y + area.h / 2 + ((minU + maxU) / 2) * k;
  const screen = (u: number, v: number, w: number) => {
    const t = turn(u, v, w);
    return { x: cx + t.across * k, y: cy - t.up * k, near: t.near };
  };
  const at = (x: number, y: number, z: number) => screen(...(unit(x, y, z) as [number, number, number]));
  const f1 = (q: { x: number; y: number }) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`;

  // the patches: lit from the viewer's upper left (more from the side than the front, so slopes show)
  const toViewer = [-sa * ce, -ca * ce, se];
  const light = [toViewer[0] * 0.45 - ca * 0.9, toViewer[1] * 0.45 + sa * 0.9, toViewer[2] * 0.45 + 0.35];
  const ll = Math.hypot(...light);
  const patches: (Plot3dGeom['patches'][number] & { near: number })[] = [];
  fs.forEach((fn, s) => {
    const z = zs[s];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const ks = [j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i];
      const h = ks.map((q) => z[q]);
      // (where it isn't defined, or goes out of the height shown: a hole)
      if (h.some((v) => Number.isNaN(v) || v < z0 - (z1 - z0) * 1e-6 || v > z1 + (z1 - z0) * 1e-6)) continue;
      const xs = [i, i + 1, i + 1, i].map((q) => x0 + ((x1 - x0) * q) / n), ys = [j, j, j + 1, j + 1].map((q) => y0 + ((y1 - y0) * q) / n);
      const us = ks.map((_, q) => unit(xs[q], ys[q], h[q]));
      const pts = us.map(([u, v, w]) => screen(u, v, w));
      // its normal (from the diagonals), and how much it faces the light, either side
      const d1 = [0, 1, 2].map((c) => us[2][c] - us[0][c]), d2 = [0, 1, 2].map((c) => us[3][c] - us[1][c]);
      const nv = [d1[1] * d2[2] - d1[2] * d2[1], d1[2] * d2[0] - d1[0] * d2[2], d1[0] * d2[1] - d1[1] * d2[0]];
      const nl = Math.hypot(...nv) || 1;
      const lit = Math.abs(nv[0] * light[0] + nv[1] * light[1] + nv[2] * light[2]) / nl / ll;
      patches.push({ d: `M${pts.map(f1).join('L')}Z`, i: spec.fns.indexOf(fn), lit, near: pts.reduce((a, q) => a + q.near, 0) / 4 });
    }
  });
  patches.sort((p, q) => p.near - q.near);

  // the box: the three faces at the back (away from the viewer), with grid lines at the ticks
  const tx = ticks(x0, x1, 4, spec.piTicks), ty = ticks(y0, y1, 4, false), tz = ticks(z0, z1, 3, false);
  const faceBack = (axis: 0 | 1 | 2, side: -1 | 1) => {
    const c = [0, 0, 0];
    c[axis] = side * (axis === 2 ? 0.75 : 1);
    return screen(c[0], c[1], c[2]).near < screen(0, 0, 0).near;
  };
  const xSide = faceBack(0, -1) ? -1 : 1, ySide = faceBack(1, -1) ? -1 : 1, zSide = faceBack(2, -1) ? -1 : 1;
  const X = (s: number) => (s < 0 ? x0 : x1), Y = (s: number) => (s < 0 ? y0 : y1), Z = (s: number) => (s < 0 ? z0 : z1);
  const seg = (a: { x: number; y: number }, c: { x: number; y: number }) => ({ x1: a.x, y1: a.y, x2: c.x, y2: c.y });
  const back = [
    // the back x face (x fixed), y face, and floor or ceiling: their outlines
    ...[[0, 0, 0, 1], [0, 1, 1, 1], [1, 1, 1, 0], [1, 0, 0, 0]].map(([a, bq, c, d]) => seg(at(X(xSide), Y(a ? 1 : -1), Z(bq ? 1 : -1)), at(X(xSide), Y(c ? 1 : -1), Z(d ? 1 : -1)))),
    ...[[0, 0, 0, 1], [0, 1, 1, 1], [1, 1, 1, 0], [1, 0, 0, 0]].map(([a, bq, c, d]) => seg(at(X(a ? 1 : -1), Y(ySide), Z(bq ? 1 : -1)), at(X(c ? 1 : -1), Y(ySide), Z(d ? 1 : -1)))),
    ...[[0, 0, 0, 1], [0, 1, 1, 1], [1, 1, 1, 0], [1, 0, 0, 0]].map(([a, bq, c, d]) => seg(at(X(a ? 1 : -1), Y(bq ? 1 : -1), Z(zSide)), at(X(c ? 1 : -1), Y(d ? 1 : -1), Z(zSide)))),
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
  const zTop = at(X(left.u), Y(left.v), z1);
  names.push({ x: zTop.x, y: zTop.y - 8, label: 'z' });
  return {
    patches: patches.map(({ d, i, lit }) => ({ d, i, lit })),
    back,
    grid,
    ticks: tickList,
    names,
    errors: spec.fns.filter((f) => f.err).map((f) => `${f.src}: ${f.err}`),
    area,
  };
}

/** Whether a graph's label makes it 3D. */
export const isPlot3d = (label: string | undefined) => !!label && !!parsePlot(label).three;
