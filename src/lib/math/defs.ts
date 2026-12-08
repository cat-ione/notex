// Registry of structural math commands (nodes with slots) and of the
// tables that drive fast typing: palette entries, auto-replacements and the
// greek leader key. These are plain data so they can later be extended from
// user config (snippets, custom commands).

import { cmd, sym, type MCmd, type MNode, type MRow } from '../model';

export type CmdDef = {
  slots: number;
  /** Build LaTeX given the already-rendered slot strings. */
  latex: (s: string[], cols?: number, tall?: boolean, node?: MCmd) => string;
  /** Left/right walk through slots in order (otherwise left/right exits). */
  linear?: boolean;
  /** Vertical slot navigation: slot -> slot. */
  up?: Record<number, number>;
  down?: Record<number, number>;
  /** Script nodes attach to whatever precedes them. */
  script?: boolean;
  /** Paired delimiter: typing the closer inside exits the node. */
  close?: string;
  /** Slot contents are literal text rather than math. */
  text?: boolean;
  /** Grid of slots (matrices, cases...). */
  grid?: boolean;
};

const sep = (d: string) => (/\\[a-zA-Z]+$/.test(d) ? d + ' ' : d);
const delim = (l: string, r: string, close: string): CmdDef => ({
  slots: 1,
  // Only stretch when the contents are taller than a line, so `f(x)` keeps tight spacing.
  latex: ([a], _c, tall) => (tall ? `\\left${l}${a}\\right${r}` : `${sep(l)}${a}${sep(r)}`),
  close,
});
const wrap1 = (c: string): CmdDef => ({ slots: 1, latex: ([a]) => `${c}{${a}}` });
/** A grid's cells row by row, each row written by `write` (a column at least: none would go on for ever). */
const gridRows = (cells: string[], cols: number, write: (row: string[], i: number) => string) =>
  Array.from({ length: Math.ceil(cells.length / Math.max(1, cols)) }, (_, i) => write(cells.slice(i * Math.max(1, cols), (i + 1) * Math.max(1, cols)), i)).join(' \\\\ ');
const env = (name: string): CmdDef => ({
  slots: 0,
  grid: true,
  linear: true,
  latex: (s, cols = 1) => {
    return `\\begin{${name}}${gridRows(s, cols, (r) => r.join(' & '))}\\end{${name}}`;
  },
});

export const CMDS: Record<string, CmdDef> = {
  frac: { slots: 2, latex: ([a, b]) => `\\frac{${a}}{${b}}`, down: { 0: 1 }, up: { 1: 0 } },
  dfrac: { slots: 2, latex: ([a, b]) => `\\dfrac{${a}}{${b}}`, down: { 0: 1 }, up: { 1: 0 } },
  binom: { slots: 2, latex: ([a, b]) => `\\binom{${a}}{${b}}`, down: { 0: 1 }, up: { 1: 0 } },
  sqrt: wrap1('\\sqrt'),
  root: { slots: 2, latex: ([n, a]) => `\\sqrt[${n}]{${a}}`, linear: true },
  // (an empty script writes nothing: a limit left out is just not there)
  sup: { slots: 1, latex: ([a]) => (a ? `^{${a}}` : ''), script: true },
  sub: { slots: 1, latex: ([a]) => (a ? `_{${a}}` : ''), script: true },
  subsup: { slots: 2, latex: ([a, b]) => (a ? `_{${a}}` : '') + (b ? `^{${b}}` : ''), script: true, up: { 0: 1 }, down: { 1: 0 } },
  paren: delim('(', ')', ')'),
  bracket: delim('[', ']', ']'),
  brace: delim('\\{', '\\}', '}'),
  abs: delim('|', '|', '|'),
  norm: delim('\\|', '\\|', ''),
  angle: delim('\\langle', '\\rangle', ''),
  floor: delim('\\lfloor', '\\rfloor', ''),
  ceil: delim('\\lceil', '\\rceil', ''),
  hat: wrap1('\\hat'),
  widehat: wrap1('\\widehat'),
  bar: wrap1('\\overline'),
  underline: wrap1('\\underline'),
  vec: wrap1('\\vec'),
  tilde: wrap1('\\widetilde'),
  dot: wrap1('\\dot'),
  ddot: wrap1('\\ddot'),
  mathbb: wrap1('\\mathbb'),
  mathcal: wrap1('\\mathcal'),
  mathfrak: wrap1('\\mathfrak'),
  mathbf: wrap1('\\mathbf'),
  mathrm: wrap1('\\mathrm'),
  boxed: wrap1('\\boxed'),
  cancel: wrap1('\\cancel'),
  operatorname: wrap1('\\operatorname'),
  text: { slots: 1, latex: ([a]) => `\\text{${a}}`, text: true },
  overset: { slots: 2, latex: ([t, b]) => `\\overset{${t}}{${b}}`, down: { 0: 1 }, up: { 1: 0 } },
  underset: { slots: 2, latex: ([b, t]) => `\\underset{${b}}{${t}}`, up: { 1: 0 }, down: { 0: 1 } },
  overbrace: { slots: 2, latex: ([a, l]) => `\\overbrace{${a}}^{${l}}`, up: { 0: 1 }, down: { 1: 0 } },
  underbrace: { slots: 2, latex: ([a, l]) => `\\underbrace{${a}}_{${l}}`, down: { 0: 1 }, up: { 1: 0 } },
  pmatrix: env('pmatrix'),
  bmatrix: env('bmatrix'),
  vmatrix: env('vmatrix'),
  Bmatrix: env('Bmatrix'),
  Vmatrix: env('Vmatrix'),
  matrix: env('matrix'),
  cases: env('cases'),
  aligned: env('aligned'),
  // A commutative diagram: objects in the even rows' even columns, the arrows between them in
  // the cells between (see cdCell); an array, so every cell shows, and diagonals can be drawn.
  cd: {
    slots: 0,
    grid: true,
    linear: true,
    latex: (s, cols = 1, _t, n) => {
      const rows = gridRows(s, cols, (r, i) => r.map((x, k) => cdCell(x, i, k, n?.slots[i * cols + k])).join(' & '));
      return `\\begin{array}{${'c'.repeat(cols)}}${rows}\\end{array}`;
    },
  },
  // (columns lined up each as chosen: left to start with)
  array: {
    slots: 0,
    grid: true,
    linear: true,
    latex: (s, cols = 1, _t, n) => {
      return `\\begin{array}{${columnAlign(n?.align, cols)}}${gridRows(s, cols, (r) => r.join(' & '))}\\end{array}`;
    },
  },
};

/** What a cell of a commutative diagram can start with to draw its own arrow (or =) in place of the usual one. */
export const OWN_ARROW = /^(\\(leftarrow|gets|rightarrow|to|longrightarrow|longleftarrow|leftrightarrow|hookrightarrow|hookleftarrow|mapsto|twoheadrightarrow|Rightarrow|Leftarrow|Leftrightarrow|uparrow|downarrow|updownarrow|Uparrow|Downarrow|nearrow|searrow|swarrow|nwarrow|rightleftarrows|leftrightarrows|xrightarrow|xleftarrow|\|)|=|\|)$/;

/**
 * A cell of a commutative diagram as LaTeX (`tex`, its slot's; `slot`, what's in it): an object
 * as it is; between two objects across, an arrow to the right with what's typed over it; between
 * two down the page, an arrow down with it beside. One that starts with an arrow of its own (or
 * =), and a diagonal one, show as typed.
 */
export function cdCell(tex: string, row: number, col: number, slot: MRow | undefined): string {
  const across = row % 2 === 0 && col % 2 === 1, down = row % 2 === 1 && col % 2 === 0;
  const first = slot?.[0];
  if ((!across && !down) || (first?.k === 'sym' && OWN_ARROW.test(first.v))) return tex;
  if (across) return `\\xrightarrow{${tex ? `\\;${tex}\\;` : '\\quad'}}`;
  return `\\Big\\downarrow${tex ? `\\rlap{$\\scriptstyle ${tex}$}` : ''}`;
}

/** Big operators: their limits must stay attached, so they are anchored together with their scripts. */
export const BIG_OPS = new Set(
  '\\sum \\prod \\coprod \\int \\iint \\iiint \\oint \\lim \\limsup \\liminf \\max \\min \\sup \\inf \\bigcup \\bigcap \\bigoplus \\bigotimes \\bigvee \\bigwedge \\det \\gcd \\Pr \\argmax \\argmin'.split(
    ' ',
  ),
);

export type Inserter = { node: () => MNode; enter?: number } | { nodes: () => MNode[]; enterLast?: number };

const s = (v: string): Inserter => ({ node: () => sym(v) });
const c = (name: string, enter = 0): Inserter => ({ node: () => cmd(name, Array.from({ length: CMDS[name].slots }, () => [])), enter });
/** An array's column letters, one for each of `cols` columns (left where none is set). */
export const columnAlign = (align: string | undefined, cols: number) => (align ?? '').padEnd(cols, 'l').slice(0, cols);
const grid = (name: string, rows: number, cols: number): Inserter => ({
  node: () => ({ ...cmd(name, Array.from({ length: rows * cols }, () => []), cols), ...(name === 'array' ? { align: 'l'.repeat(cols) } : {}) }),
  enter: 0,
});
const withScript = (v: string, script: 'sub' | 'subsup', big = false): Inserter => ({
  nodes: () => [{ ...sym(v), ...(big ? { big: true as const } : {}) }, cmd(script, script === 'sub' ? [[]] : [[], []])],
  enterLast: 0,
});

/** The kinds of matrix: round brackets, square, bars (a determinant), braces, double bars, none. */
export const MATRICES = ['pmatrix', 'bmatrix', 'vmatrix', 'Bmatrix', 'Vmatrix', 'matrix'];

/** A matrix of any size by its name, as typed: pmatrix2x3 is 2 rows of 3 (up to 9 each way). */
export function sizedMatrix(name: string): Inserter | null {
  const m = /^([pbvBV]?matrix|array)([1-9])x([1-9])$/.exec(name);
  return m && (MATRICES.includes(m[1]) || m[1] === 'array') ? grid(m[1], +m[2], +m[3]) : null;
}

/** Palette entries for `\` inside math. Unknown names fall back to a raw `\name`. */
export const MATH_PALETTE: Record<string, Inserter> = {
  frac: c('frac'),
  dfrac: c('dfrac'),
  binom: c('binom'),
  sqrt: c('sqrt'),
  // characters that typed would make something else: a slash, not a fraction
  slash: s('/'),
  dollar: s('\\$'),
  root: c('root'),
  hat: c('hat'),
  widehat: c('widehat'),
  bar: c('bar'),
  overline: c('bar'),
  underline: c('underline'),
  vec: c('vec'),
  tilde: c('tilde'),
  dot: c('dot'),
  ddot: c('ddot'),
  bb: c('mathbb'),
  mathbb: c('mathbb'),
  cal: c('mathcal'),
  mathcal: c('mathcal'),
  frak: c('mathfrak'),
  bf: c('mathbf'),
  rm: c('mathrm'),
  op: c('operatorname'),
  text: c('text'),
  boxed: c('boxed'),
  cancel: c('cancel'),
  abs: c('abs'),
  norm: c('norm'),
  angle: c('angle'),
  floor: c('floor'),
  ceil: c('ceil'),
  overset: c('overset'),
  underset: c('underset', 1),
  overbrace: c('overbrace'),
  underbrace: c('underbrace'),
  pmatrix: grid('pmatrix', 2, 2),
  bmatrix: grid('bmatrix', 2, 2),
  vmatrix: grid('vmatrix', 2, 2),
  Bmatrix: grid('Bmatrix', 2, 2),
  Vmatrix: grid('Vmatrix', 2, 2),
  matrix: grid('matrix', 2, 2),
  // bigger to start with: pmatrix3x3, bmatrix4x4… (any other size typed: see sizedMatrix)
  ...Object.fromEntries(
    MATRICES.flatMap((n) => [3, 4].map((k) => [`${n}${k}x${k}`, grid(n, k, k)])),
  ),
  cases: grid('cases', 2, 2),
  aligned: grid('aligned', 2, 2),
  array: grid('array', 2, 2),
  // (two objects with an arrow between them, two under them, and arrows down)
  cd: grid('cd', 3, 3),
  sum: withScript('\\sum', 'subsup'),
  prod: withScript('\\prod', 'subsup'),
  int: withScript('\\int', 'subsup'),
  oint: withScript('\\oint', 'subsup'),
  lim: withScript('\\lim', 'sub'),
  // (the bare symbols: limits from _ / ^, as typed in LaTeX; \intop is TeX's own)
  sumop: s('\\sum'),
  prodop: s('\\prod'),
  intop: s('\\int'),
  limop: s('\\lim'),
  bigcup: withScript('\\bigcup', 'subsup'),
  bigcap: withScript('\\bigcap', 'subsup'),
  // at display size anywhere (in a sentence too), limits under and over: as \dfrac is to \frac
  dsum: withScript('\\sum', 'subsup', true),
  dprod: withScript('\\prod', 'subsup', true),
  dint: withScript('\\int', 'subsup', true),
  doint: withScript('\\oint', 'subsup', true),
  dlim: withScript('\\lim', 'sub', true),
  dbigcup: withScript('\\bigcup', 'subsup', true),
  dbigcap: withScript('\\bigcap', 'subsup', true),
  R: { node: () => cmd('mathbb', [[sym('R')]]) },
  N: { node: () => cmd('mathbb', [[sym('N')]]) },
  Z: { node: () => cmd('mathbb', [[sym('Z')]]) },
  Q: { node: () => cmd('mathbb', [[sym('Q')]]) },
  C: { node: () => cmd('mathbb', [[sym('C')]]) },
  inf: s('\\infty'),
  infty: s('\\infty'),
  to: s('\\to'),
  mapsto: s('\\mapsto'),
  implies: s('\\implies'),
  iff: s('\\iff'),
  in: s('\\in'),
  notin: s('\\notin'),
  subset: s('\\subset'),
  subseteq: s('\\subseteq'),
  supset: s('\\supset'),
  cup: s('\\cup'),
  cap: s('\\cap'),
  setminus: s('\\setminus'),
  empty: s('\\emptyset'),
  forall: s('\\forall'),
  exists: s('\\exists'),
  neg: s('\\neg'),
  land: s('\\land'),
  lor: s('\\lor'),
  partial: s('\\partial'),
  nabla: s('\\nabla'),
  cdot: s('\\cdot'),
  times: s('\\times'),
  div: s('\\div'),
  pm: s('\\pm'),
  mp: s('\\mp'),
  le: s('\\le'),
  ge: s('\\ge'),
  ne: s('\\ne'),
  approx: s('\\approx'),
  equiv: s('\\equiv'),
  sim: s('\\sim'),
  cong: s('\\cong'),
  propto: s('\\propto'),
  circ: s('\\circ'),
  otimes: s('\\otimes'),
  oplus: s('\\oplus'),
  dots: s('\\dots'),
  cdots: s('\\cdots'),
  vdots: s('\\vdots'),
  ddots: s('\\ddots'),
  quad: s('\\quad'),
  qquad: s('\\qquad'),
  ell: s('\\ell'),
  hbar: s('\\hbar'),
  langle: s('\\langle'),
  rangle: s('\\rangle'),
  mid: s('\\mid'),
  perp: s('\\perp'),
  parallel: s('\\parallel'),
  angle_: s('\\angle'),
  deg: s('\\deg'),
};
for (const g of 'alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega'.split(' '))
  MATH_PALETTE[g] = s('\\' + g);

/**
 * What a math command is called in words, so the palette finds it by what it means: union
 * finds \cup, integral \int, "not equal" \ne.
 */
export const MATH_WORDS: Record<string, string> = {
  frac: 'fraction divide over quotient', dfrac: 'fraction display big', binom: 'binomial choose combination',
  sqrt: 'square root radical', root: 'nth root cube radical', slash: 'divide',
  hat: 'unit vector estimate accent', widehat: 'hat wide accent', bar: 'mean average conjugate overline accent', overline: 'bar conjugate closure',
  underline: 'under line', vec: 'vector arrow accent', tilde: 'accent approximate', dot: 'derivative time accent', ddot: 'second derivative accent',
  bb: 'blackboard bold set numbers', mathbb: 'blackboard bold set numbers', cal: 'calligraphic script', mathcal: 'calligraphic script',
  frak: 'fraktur gothic', bf: 'bold vector', rm: 'upright roman', op: 'operator name function', text: 'words',
  boxed: 'box answer', cancel: 'cross out strike', abs: 'absolute value modulus magnitude', norm: 'length magnitude',
  angle: 'angle brackets inner product', floor: 'round down integer part', ceil: 'ceiling round up',
  overset: 'over above stack', underset: 'under below stack', overbrace: 'brace above', underbrace: 'brace below',
  pmatrix: 'matrix parentheses round', bmatrix: 'matrix square brackets', vmatrix: 'determinant matrix', matrix: 'grid array',
  cases: 'piecewise function cases', aligned: 'align equations steps', array: 'columns align left right center grid',
  cd: 'commutative diagram arrows square category maps',
  sum: 'sigma series summation', prod: 'product pi', int: 'integral antiderivative', oint: 'contour line integral closed',
  lim: 'limit tends', dsum: 'sum display big', dprod: 'product display big', dint: 'integral display big', dlim: 'limit display big',
  bigcup: 'union big', bigcap: 'intersection big',
  R: 'real numbers reals', N: 'natural numbers', Z: 'integers', Q: 'rational numbers rationals', C: 'complex numbers',
  inf: 'infinity', infty: 'infinity', to: 'arrow tends maps right', mapsto: 'maps arrow function', implies: 'then arrow therefore',
  iff: 'if and only if equivalent arrow', in: 'element member belongs', notin: 'not element member',
  subset: 'subset contained', subseteq: 'subset equal contained', supset: 'superset contains',
  cup: 'union or', cap: 'intersection and', setminus: 'difference minus without', empty: 'empty set null',
  forall: 'for all every each', exists: 'there exists some', neg: 'not negation', land: 'and logic wedge', lor: 'or logic vee',
  partial: 'partial derivative', nabla: 'gradient del divergence curl', cdot: 'dot times multiply product',
  times: 'cross multiply product', div: 'divide obelus', pm: 'plus minus', mp: 'minus plus',
  le: 'less than or equal at most', ge: 'greater than or equal at least', ne: 'not equal different', approx: 'approximately about',
  equiv: 'equivalent congruent identical modulo', sim: 'similar distributed tilde', cong: 'congruent isomorphic',
  propto: 'proportional', circ: 'compose composition degree', otimes: 'tensor product', oplus: 'direct sum xor',
  dots: 'ellipsis and so on', cdots: 'ellipsis dots centre', vdots: 'vertical dots', ddots: 'diagonal dots',
  quad: 'space gap', qquad: 'space gap wide', ell: 'script l length', hbar: 'planck reduced',
  langle: 'angle bracket left inner product', rangle: 'angle bracket right', mid: 'divides such that bar',
  perp: 'perpendicular orthogonal', parallel: 'parallel', deg: 'degree',
  alpha: 'greek', beta: 'greek', gamma: 'greek', delta: 'greek change', epsilon: 'greek small', varepsilon: 'greek small',
  theta: 'greek angle', lambda: 'greek eigenvalue wavelength', mu: 'greek mean micro', pi: 'greek', sigma: 'greek standard deviation',
  phi: 'greek golden angle', omega: 'greek angular frequency', Delta: 'greek change difference laplacian', Sigma: 'greek sum',
};

/**
 * Substitutions while typing in math, in groups that can each be switched on or off
 * (config `typing.substitutions`). Matched against the trailing typed characters; the
 * longest match wins, so `theta` beats `eta`. A string is the LaTeX of one symbol; an
 * Inserter makes structure. Everything here can also be had as a `\` command
 * (`\alpha`, `\in`, `\sin`, `\sqrt`), so only the symbols made of keys are on at first:
 * names typed as letters are just letters unless their group is switched on.
 */
export type SubGroup = { id: string; label: string; example: string; desc: string; on: boolean; subs: Record<string, string | Inserter>; template?: true };

const names = (list: string, tex = (n: string) => '\\' + n) => Object.fromEntries(list.split(' ').map((n) => [n, tex(n)]));

export const SUB_GROUPS: SubGroup[] = [
  {
    id: 'symbols',
    label: 'symbols',
    desc: 'Key combinations become symbols: -> →, => ⇒, <=> ⇔, <= ≤, >= ≥, != ≠, ~~ ≈, +- ±, ... …, ** ·',
    example: '->  <=  !=  +-  ...  **',
    on: true,
    subs: {
      '->': '\\to', '-->': '\\longrightarrow', '<-': '\\leftarrow', '|->': '\\mapsto', '=>': '\\implies', '<=>': '\\iff',
      '<=': '\\le', '>=': '\\ge', '!=': '\\ne', '~~': '\\approx', '~=': '\\cong', '+-': '\\pm', '-+': '\\mp', '**': '\\cdot', '...': '\\dots',
    },
  },
  {
    id: 'greek',
    label: 'greek letters',
    desc: 'Greek letter names become letters: alpha α, theta θ, pi π, Omega Ω. When off, type \\alpha.',
    example: 'alpha  pi  Omega',
    on: false,
    subs: names('alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi sigma upsilon phi chi psi omega rho tau Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega'),
  },
  {
    id: 'functions',
    label: 'functions',
    desc: 'Function names are set upright, as functions: sin, cos, log, exp, max, det, sgn. When off, type \\sin.',
    example: 'sin  log  max  det',
    on: true,
    subs: {
      ...names('sin cos tan sec csc cot arcsin arccos arctan sinh cosh tanh log ln exp det dim ker deg arg gcd max min sup inf Pr liminf limsup'),
      ...names('sgn rank span', (n) => `\\operatorname{${n}}`),
    },
  },
  { id: 'operators', label: 'big operators', desc: 'sum, int, prod and lim become ∑ ∫ ∏ lim with empty limits to fill (space or ^ goes from the lower to the upper one); sumop, intop… are the bare symbols. When off, type \\sum.', example: 'sum  int  prod  lim', on: false, subs: names('sum prod int lim sumop prodop intop limop', (n) => '\\' + n.replace(/op$/, '')) },
  {
    id: 'structures',
    label: 'roots & accents',
    desc: 'sqrt makes a square root; vec, hat, bar and tilde put an accent over what you type next. When off, type \\sqrt.',
    example: 'sqrt  vec  hat  bar',
    on: false,
    subs: { sqrt: MATH_PALETTE.sqrt, vec: MATH_PALETTE.vec, hat: MATH_PALETTE.hat, bar: MATH_PALETTE.bar, tilde: MATH_PALETTE.tilde },
  },
  {
    id: 'doubled',
    label: 'letter pairs',
    desc: 'Doubled letters become symbols: RR ℝ, NN ℕ, ZZ ℤ, QQ ℚ, CC ℂ, oo ∞, xx ×, AA ∀, EE ∃, uu ∪, nn ∩',
    example: 'RR  NN  oo  xx  AA  uu',
    on: false,
    subs: {
      RR: MATH_PALETTE.R, NN: MATH_PALETTE.N, ZZ: MATH_PALETTE.Z, QQ: MATH_PALETTE.Q, CC: MATH_PALETTE.C,
      oo: '\\infty', xx: '\\times', AA: '\\forall', EE: '\\exists', uu: '\\cup', nn: '\\cap',
    },
  },
  {
    id: 'named',
    label: 'other symbols',
    desc: 'Symbol names become symbols: in ∈, notin ∉, sub ⊂, sube ⊆, infty ∞, del ∂, grad ∇, cdot ·, equiv ≡, perp ⊥ and more.',
    example: 'in  sub  infty  del  cdot',
    on: false,
    subs: {
      ...names('in notin supset neg hbar nabla ell emptyset cdot circ perp equiv propto oplus otimes infty'),
      sub: '\\subset', sube: '\\subseteq', supe: '\\supseteq', del: '\\partial', grad: '\\nabla',
    },
  },
  { id: 'words', label: 'and / or', desc: 'and / or typed in a formula are set as words, with spacing around them.', example: 'and  or', on: false, subs: { and: '\\text{ and }', or: '\\text{ or }' } },
  // LaTeX templates, as the user's own substitutions are (`#`: where the caret goes)
  {
    id: 'shorthands',
    label: 'shorthands',
    desc: 'eps ε, pd ∂/∂ (a partial derivative), dd d/d (a derivative), inv ⁻¹, TT ᵀ (transpose), norm ‖ ‖',
    example: 'eps  pd  dd  inv  TT  norm',
    on: false,
    template: true,
    subs: { eps: '\\varepsilon', norm: '\\left\\| # \\right\\|', pd: '\\frac{\\partial #}{\\partial }', dd: '\\frac{d #}{d }', inv: '^{-1}', TT: '^{\\top}' },
  },
];

/** Which groups are on when the config says nothing. */
export const SUB_DEFAULTS: Record<string, boolean> = Object.fromEntries(SUB_GROUPS.map((g) => [g.id, g.on]));

// every name a group knows is also a `\` command (\sin, \sgn, \sube…)
for (const g of SUB_GROUPS)
  for (const [k, v] of Object.entries(g.subs))
    if (/^[a-zA-Z]+$/.test(k) && !MATH_PALETTE[k] && !g.template) MATH_PALETTE[k] = typeof v === 'string' ? s(v) : v;

/** Names that take what follows (sin x, del f): a space after one separates words, not a box's end. */
export const TAKES_ARG = new Set('sin cos tan sec csc cot arcsin arccos arctan sinh cosh tanh log ln exp det dim ker deg arg gcd max min sup inf Pr sgn rank span del grad nabla partial neg'.split(' '));


/** `;` + letter → greek (cdlatex-style). */
export const GREEK_LEADER: Record<string, string> = {
  a: 'alpha', b: 'beta', g: 'gamma', d: 'delta', e: 'varepsilon', z: 'zeta', h: 'eta', q: 'theta',
  i: 'iota', k: 'kappa', l: 'lambda', m: 'mu', n: 'nu', x: 'xi', p: 'pi', r: 'rho', s: 'sigma',
  t: 'tau', u: 'upsilon', f: 'varphi', c: 'chi', y: 'psi', w: 'omega', o: 'omega',
  G: 'Gamma', D: 'Delta', Q: 'Theta', L: 'Lambda', X: 'Xi', P: 'Pi', S: 'Sigma', F: 'Phi', Y: 'Psi', W: 'Omega',
};

/** Opening characters that create a delimiter node. */
export const OPENERS: Record<string, string> = { '(': 'paren', '[': 'bracket', '{': 'brace' };
