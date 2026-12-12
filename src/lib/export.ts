// Document -> LaTeX.
//
// Drawings are exported too. A drawn-on range is wrapped in place (\fbox,
// \underline, \cancel, \underbrace, ...), and anything that needs to be drawn
// between places (arrows, circles, notes) wraps its targets in
// \tikzmarknode{...}{...} and is drawn in a tikz overlay after the paragraph.

import { ANSWER_BOX, BOX_NAME, NUMBERED_BOX, OWN_COUNT, isFigure, isRefItem, itemAt, type Arrow, type Block, type Align, type Box, type BoxKind, type Char, type Doc, type Id, type Item, type ListMarker, type Mark, type MRow, type MSym, type TextFont, type TextSize, type Bullet, type Edge } from './model';
import { OBJ, itemsText, citationNumbers, contentsKind, linesBlock, pageBreakBlock, parseInline, refDefOf, ruleBlock, sourceLists, tableCaptionOf, type Cite, type Link, type Ref } from './markdown';
import { cellRegion, cellSpans, findTables, tableGrid } from './tables';
import { GIVEN, givenNumber, isTableCaption, numberedRows, numberingOf, unnumbered, type Numbering } from './numbering';
import { TEXT_ESC, alignedRows, toLatex, toLatexWrapped, type Wraps } from './math/latex';
import { CMDS } from './math/defs';
import { noteRuns, noteTex } from './labels';
import { lineIds, sideBrace } from './marks';
import { diagramTikz, marksLibraries } from './sketch/tikz';
import { definitions } from './math/definitions';
import { DEFAULT_CONFIG, forNote, spaceOf, titleDetailsOf, type Config, type Paper } from './config';
import { isPaged } from './page';
import { authorYear } from './bib';
import { firstStrong, itemDirs, strongDir, type Dir } from './bidi';

/** Paper sizes as geometry's options. */
const GEOMETRY_PAPER: Record<Paper, string> = {
  A4: 'a4paper', Letter: 'letterpaper', Legal: 'legalpaper', A5: 'a5paper', A3: 'a3paper', B5: 'b5paper',
  Tabloid: 'paperwidth=11in, paperheight=17in', 'Index card': 'paperwidth=5in, paperheight=3in',
};

/**
 * Symbols in prose that pdflatex (Overleaf's) can't print as they are: what LaTeX calls them,
 * good in text and in math alike. (Its UTF-8 knows accented letters, quotes and dashes.)
 */
const UNI: Record<string, string> = Object.fromEntries(
  Object.entries({
    '→': 'to', '←': 'leftarrow', '↔': 'leftrightarrow', '⇒': 'Rightarrow', '⇐': 'Leftarrow', '⇔': 'Leftrightarrow', '↦': 'mapsto', '⟶': 'longrightarrow', '↑': 'uparrow', '↓': 'downarrow',
    '≤': 'le', '≥': 'ge', '≠': 'ne', '≈': 'approx', '≅': 'cong', '≡': 'equiv', '∼': 'sim', '≃': 'simeq', '∝': 'propto', '≪': 'll', '≫': 'gg',
    '±': 'pm', '∓': 'mp', '×': 'times', '÷': 'div', '·': 'cdot', '∘': 'circ', '⊕': 'oplus', '⊗': 'otimes', '√': 'surd',
    '∈': 'in', '∉': 'notin', '∋': 'ni', '⊂': 'subset', '⊆': 'subseteq', '⊃': 'supset', '⊇': 'supseteq', '∪': 'cup', '∩': 'cap', '∅': 'emptyset', '∖': 'setminus',
    '∀': 'forall', '∃': 'exists', '¬': 'neg', '∧': 'wedge', '∨': 'vee', '⊥': 'perp', '∥': 'parallel', '∠': 'angle', '△': 'triangle',
    '∞': 'infty', '∂': 'partial', '∇': 'nabla', '∫': 'int', '∮': 'oint', '∑': 'sum', '∏': 'prod', 'ℓ': 'ell', 'ℏ': 'hbar', '′': 'prime',
    ℝ: 'mathbb{R}', ℕ: 'mathbb{N}', ℤ: 'mathbb{Z}', ℚ: 'mathbb{Q}', ℂ: 'mathbb{C}',
    α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'varepsilon', ϵ: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta', ϑ: 'vartheta', ι: 'iota', κ: 'kappa', λ: 'lambda', μ: 'mu', ν: 'nu', ξ: 'xi', π: 'pi', ρ: 'rho', σ: 'sigma', ς: 'varsigma', τ: 'tau', υ: 'upsilon', φ: 'varphi', ϕ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega',
    Γ: 'Gamma', Δ: 'Delta', Θ: 'Theta', Λ: 'Lambda', Ξ: 'Xi', Π: 'Pi', Σ: 'Sigma', Υ: 'Upsilon', Φ: 'Phi', Ψ: 'Psi', Ω: 'Omega',
    '²': '^{2}', '³': '^{3}', '¹': '^{1}', '⁰': '^{0}', '₀': '_{0}', '₁': '_{1}', '₂': '_{2}',
  }).map(([c, t]) => [c, `\\ensuremath{${/^[\^_]/.test(t) ? t : '\\' + t}}`]),
);
/** A character of prose as LaTeX. */
const texChar = (c: string) => TEXT_ESC[c] ?? UNI[c] ?? c;

/**
 * The packages a body of LaTeX needs for the commands in it: amsmath's (\text, matrices, cases,
 * \binom…) and amssymb's (\mathbb, \varnothing…), which a formula can have typed by name.
 */
function packagesFor(tex: string): ('amsmath' | 'amssymb')[] {
  const out: ('amsmath' | 'amssymb')[] = [];
  // (a name, not the start of a longer one; an environment, whatever its first cell starts with)
  if (/\\((text|operatorname|[dt]?binom|[dtc]frac|boxed|i{2,4}nt|overset|underset|sideset|substack|implies|impliedby|[lr][vV]ert|eqref|tag|x(right|left)arrow|genfrac|dddot)(?![a-zA-Z])|begin\{(p|b|B|v|V|small)?matrix\*?\}|begin\{(cases|aligned|gathered|alignedat|split)\})/.test(tex)) out.push('amsmath');
  if (/\\(mathbb|mathfrak|varnothing|nexists|leqslant|geqslant|lesssim|gtrsim|therefore|because|square|blacksquare|checkmark|boxtimes|nmid|nleq|ngeq|nless|ngtr|nsubseteq|nsupseteq|subsetneq|supsetneq|complement|smallsetminus|twoheadrightarrow|rightsquigarrow|curvearrowright|circlearrowleft|dash(right|left)arrow|ltimes|rtimes|intercal|lozenge|varkappa|digamma|hslash|beth|gimel|eth|mho|approxeq|eqsim|lll|ggg|lneq|gneq|nsim|ncong|nparallel|vDash|Vdash|ulcorner|urcorner|llcorner|lrcorner|upharpoonright|restriction|measuredangle|blacktriangle|triangleq|Bbbk)(?![a-zA-Z])/.test(tex)) out.push('amssymb');
  return out;
}

/** Escape prose, keeping `$math$` segments as they are. */
const escText = (s: string) =>
  s
    .split(/(\$[^$]+\$)/)
    .map((p) =>
      /^\$[^$]+\$$/.test(p)
        ? `$${noteTex(p.slice(1, -1))}$`
        : noteRuns(p)
            .map(({ text, stars }) => {
              const t = [...text].map(texChar).join('');
              return stars === 3 ? `\\textbf{\\emph{${t}}}` : stars === 2 ? `\\textbf{${t}}` : stars === 1 ? `\\emph{${t}}` : t;
            })
            .join(''),
    )
    .join('');

// ── locating drawn-on ranges ──

/** A contiguous range: items s..e of a block, or nodes i..j of one math row. */
type Span = { key: string; s: number; e: number; b: number; math?: { first: Id; last: Id } };

type NodeAt = { b: number; row: MRow; rowKey: string; i: number; inText: boolean };

function indexDoc(doc: Doc) {
  const items = new Map<Id, { b: number; o: number; it: Item }>();
  const blocks = new Map<Id, number>();
  const nodes = new Map<Id, NodeAt>();
  const walk = (row: MRow, b: number, rowKey: string, inText: boolean) =>
    row.forEach((n, i) => {
      nodes.set(n.id, { b, row, rowKey, i, inText });
      if (n.k === 'cmd') n.slots.forEach((sl, s) => walk(sl, b, `${rowKey}.${i}:${s}`, inText || !!CMDS[n.name]?.text));
    });
  doc.blocks.forEach((blk, b) => {
    blocks.set(blk.id, b);
    blk.items.forEach((it, o) => {
      items.set(it.id, { b, o, it });
      if (it.t === 'm') walk(it.root, b, it.id, false);
    });
  });
  return { items, blocks, nodes };
}

function locate(doc: Doc, ix: ReturnType<typeof indexDoc>, ids: Id[]): Span | null {
  if (!ids.length) return null;
  const mathSpan = (row: MRow, rowKey: string, b: number, i: number, j: number): Span =>
    ({ key: rowKey, s: i, e: j, b, math: { first: row[i].id, last: row[j].id } });

  // A whole math item: wrap its contents (works for display math too).
  if (ids.length === 1) {
    const it = ix.items.get(ids[0]);
    if (it?.it.t === 'm' && it.it.root.length) return mathSpan(it.it.root, it.it.id, it.b, 0, it.it.root.length - 1);
    const b = ix.blocks.get(ids[0]);
    if (b !== undefined) {
      const n = doc.blocks[b].items.length;
      return n && !doc.blocks[b].items.some((x) => x.t === 'm' && x.display) ? { key: `p${b}`, s: 0, e: n - 1, b } : null;
    }
  }
  const its = ids.map((id) => ix.items.get(id));
  if (its.every((x) => x && x.b === its[0]!.b)) {
    const os = its.map((x) => x!.o);
    const b = its[0]!.b, s = Math.min(...os), e = Math.max(...os);
    if (doc.blocks[b].items.slice(s, e + 1).some((x) => x.t === 'm' && x.display)) return null;
    return { key: `p${b}`, s, e, b };
  }
  const ns = ids.map((id) => ix.nodes.get(id));
  if (ns.every((x) => x && !x.inText && x.rowKey === ns[0]!.rowKey)) {
    const is = ns.map((x) => x!.i);
    return mathSpan(ns[0]!.row, ns[0]!.rowKey, ns[0]!.b, Math.min(...is), Math.max(...is));
  }
  return null;
}

const spanId = (sp: Span) => `${sp.key}@${sp.s}-${sp.e}`;

/** Ranges may nest or be disjoint, but braces can't cross. */
function fits(taken: Span[], sp: Span) {
  return taken.every((t) => t.key !== sp.key || t.e < sp.s || sp.e < t.s || (t.s <= sp.s && sp.e <= t.e) || (sp.s <= t.s && t.e <= sp.e));
}

/** Does `outer` take in `inner`: a smaller range of its row, a row inside what it spans, or a formula in its range of prose? */
function contains(outer: Span, inner: Span, ix: ReturnType<typeof indexDoc>): boolean {
  if (spanId(outer) === spanId(inner)) return false;
  if (outer.key === inner.key) return outer.s <= inner.s && inner.e <= outer.e;
  // (a row's key goes on from the key of the row it's in: `<row>.<node>:<slot>`)
  const deeper = inner.key.startsWith(outer.key + '.') ? /^\.(\d+):/.exec(inner.key.slice(outer.key.length)) : null;
  if (deeper) return outer.s <= +deeper[1] && +deeper[1] <= outer.e;
  if (!outer.math && inner.math && outer.key === `p${inner.b}`) {
    const at = ix.items.get(inner.key.split('.')[0]);
    return !!at && outer.s <= at.o && at.o <= outer.e;
  }
  return false;
}

// ── drawing commands ──

// Print-friendly versions of the app's inks.
const INK_TEX: Record<string, string> = { red: 'red!80!black', green: 'green!50!black', blue: 'blue!70!black', purple: 'violet' };
const tikzColor = (c?: string) => (c ? `, ${INK_TEX[c] ?? c}` : '');

function markWrap(m: Mark, math: boolean): [string, string] | null {
  const hl = m.color ? `${m.color}!30` : 'yellow!40';
  const note = escText(m.label);
  switch (m.kind) {
    case 'box': return math ? ['\\boxed{', '}'] : ['\\fbox{', '}'];
    case 'underline': return ['\\underline{', '}'];
    case 'highlight': return math ? [`\\colorbox{${hl}}{$`, '$}'] : [`\\colorbox{${hl}}{`, '}'];
    case 'strike': return math ? ['\\cancel{', '}'] : ['\\sout{', '}'];
    case 'brace': return math ? ['\\underbrace{', `}_{\\text{${note}}}`] : ['$\\underbrace{\\text{', `}}_{\\text{${note}}}$`];
    // (no shape: its note under it)
    case 'note': return !m.label ? null : math ? [`\\underset{\\text{${note}}}{`, '}'] : [`$\\underset{\\text{${note}}}{\\text{`, '}}$'];
    case 'circle': case 'leftbrace': case 'rightbrace': return null; // drawn in the overlay
  }
}

const PKG = {
  tikz: '\\usepackage{tikz} \\usetikzlibrary{tikzmark,fit,shapes.geometric}',
  braces: '\\usetikzlibrary{decorations.pathreplacing}',
  cancel: '\\usepackage{cancel}',
  ulem: '\\usepackage[normalem]{ulem}',
  xcolor: '\\usepackage{xcolor}',
  amsmath: '\\usepackage{amsmath}',
  graphicx: '\\usepackage{graphicx}',
  wrapfig: '\\usepackage{wrapfig}',
  soul: '\\usepackage{soul}',
  amssymb: '\\usepackage{amssymb}',
  amsthm: '\\usepackage{amsthm}',
  hyperref: '\\usepackage{hyperref}',
  enumitem: '\\usepackage{enumitem}',
  caption: '\\usepackage{caption}',
  tikzcd: '\\usepackage{tikz-cd}',
  xy: '\\usepackage[all]{xy}',
  // (a math font: its letters and digits, as on the page)
  'latin-modern': '\\usepackage{lmodern}',
  stix: '\\usepackage{stix2}',
  fira: '\\usepackage[sfdefault]{FiraSans} \\usepackage{newtxsf}',
  libertinus: '\\usepackage{libertinus}',
  mathtools: '\\usepackage{mathtools}',
  multirow: '\\usepackage{multirow}',
  array: '\\usepackage{array}',
  hhline: '\\usepackage{hhline}',
  // (after xcolor)
  colortbl: '\\usepackage{colortbl}',
};
/** The paragraphs that run one way or the other (code and tables always left to right). */
const RUNS = new Set<string | undefined>(['p', 'h1', 'h2', 'h3', 'li', 'ol']);
/** Polyglossia's language for a letter written right to left: Arabic's, else Hebrew's. */
const rtlLang = (ch: string) => (/\p{Script=Arabic}/u.test(ch) ? 'arabic' : 'hebrew');
/** A bullet's style as enumitem's label. */
const BULLET_TEX: Record<Bullet, string> = { dot: '\\textbullet', circle: '$\\circ$', square: '\\raisebox{0.15ex}{\\tiny$\\blacksquare$}', dash: '--', star: '$\\star$', arrow: '$\\triangleright$' };
/** A numbered list's style as enumitem's label. */
const ENUM_LABEL: Record<ListMarker, string> = {
  '1.1.': '\\arabic*.',
  '1)': '\\arabic*)', 'a.': '\\alph*.', 'a)': '\\alph*)', '(a)': '(\\alph*)', 'i.': '\\roman*.', 'i)': '\\roman*)', '(i)': '(\\roman*)',
};

/** What a note defines (a = 2, f(x) = ...), for its graphs. */
const noteDefs = (doc: Doc) => definitions(doc.blocks.flatMap((b) => b.items.flatMap((it) => (it.t === 'm' && it.root.some((n) => n.k === 'sym' && n.v === '=') ? [toLatex(it.root)] : []))));

/** One diagram as a tikzpicture, what it needs in a preamble written in a comment at its top (to paste into a LaTeX file). */
export function diagramToLatex(doc: Doc, blk: Block): string {
  const shapes = blk.shapes ?? [];
  const pic = diagramTikz(shapes, blk.w ?? 720, (c) => INK_TEX[c] ?? c, escText, shapes.some((s) => s.k === 'plot') ? noteDefs(doc) : undefined);
  const libs = marksLibraries(pic.join('\n'));
  const needs = [`\\usepackage{tikz}${libs.length ? ` \\usetikzlibrary{${libs.join(',')}}` : ''}`, ...(shapes.some((s) => s.color) ? ['\\usepackage{xcolor}'] : [])];
  return [`% needs ${needs.join(' ')}`, ...pic].join('\n') + '\n';
}

/**
 * The note as LaTeX; `num`: how it's numbered (the editor's settings, else its own); `setup`:
 * the note's settings in full (the editor's, else its own over the defaults), for its document
 * class, paper, header and footer, title, columns, spacing, figure numbers and citations.
 * `whole`: a document of its own, that compiles as it is (a .tex file); else the body, with what
 * its preamble needs in comments (to paste into a document of your own).
 */
export function docToLatex(doc: Doc, num: Numbering = numberingOf(doc.settings), setup?: Config, whole = false): string {
  const ix = indexDoc(doc);
  const c = setup ?? forNote(DEFAULT_CONFIG, doc.settings);
  const pg = c.page, paged = isPaged(pg);
  const figures = pg.figureNumbers;
  const byAuthor = c.cites === 'author-year';
  // the first block is the title (a # heading, with a title block shown): \maketitle
  const titled = pg.titleBlock !== 'none' && doc.blocks[0]?.kind === 'h1';
  const chapters = c.latexClass === 'report';
  let titleTex = '';
  // (what the note defines, for its graphs: only worked out if it has one)
  let defs: ReturnType<typeof definitions> | undefined;
  const defsOf = () => (defs ??= noteDefs(doc));
  // numbered within headings (when anything is numbered): headings count as sections
  const eqs = doc.blocks.some((b) => b.items[0]?.t === 'm' && b.items[0].display && b.items[0].num);
  const thms = doc.blocks.some((b) => b.box && NUMBERED_BOX.has(b.box.k));
  const within = num.within && (eqs || thms);
  const numberedHeadings = num.headings;
  // the headings a header or footer shows ({section}, {subsection}, {subsubsection}): marked after each heading
  const pageRuns = paged && Array.isArray(pg.ranges) ? pg.ranges.filter((r) => r && Number.isFinite(r.from) && r.header && r.footer) : [];
  const marksHeadings = paged && /\{\s*(sub)*section\s*\}/i.test(JSON.stringify([pg.header, pg.footer, pageRuns]));
  const headingNow = { h1: '', h2: '', h3: '' };
  // (a ## before the first numbered #: 1 in the note, so not 0.1 in LaTeX)
  const firstSection = doc.blocks.findIndex((b) => b.kind === 'h1' && !unnumbered(b));
  const subFirst = numberedHeadings && doc.blocks.some((b, i) => b.kind === 'h2' && !unnumbered(b) && (firstSection < 0 || i < firstSection));
  const need = new Set<keyof typeof PKG>();
  // which way each paragraph runs (as on the page: as the note says, or by its first letter, else
  // as the one before), the language of a right-to-left one, and those used
  const dirs: Dir[] = [], langs: (string | null)[] = [];
  doc.blocks.forEach((blk, b) => {
    const own = RUNS.has(blk.kind) ? firstStrong(blk.items) : null;
    dirs.push(!RUNS.has(blk.kind) ? 'ltr' : c.direction !== 'auto' ? c.direction : (own ?? (RUNS.has(doc.blocks[b - 1]?.kind) ? dirs[b - 1] : 'ltr')));
    const script = blk.items.find((it) => it.t === 'c' && strongDir(it.ch) === 'rtl') as Char | undefined;
    langs.push(script ? rtlLang(script.ch) : RUNS.has(doc.blocks[b - 1]?.kind) ? (langs[b - 1] ?? null) : null);
  });
  const rtlLangs = new Set<string>();
  let region: string | null = null;
  const setRegion = (lang: string | null) => {
    if (region === lang) return;
    // (Arabic's environment is Arabic: \\arabic is LaTeX's own)
    const env = (l: string) => (l === 'arabic' ? 'Arabic' : l);
    if (region) out.push(`\\end{${env(region)}}\n`);
    if (lang) out.push(`\\begin{${env(lang)}}`), rtlLangs.add(lang);
    region = lang;
  };
  // (a run of a paragraph the other way from it: its language's, \\texthebrew{…}, or English's)
  const runs = new Map<number, (string | null)[]>();
  const dirCode = (b: number, o: number): string => {
    if (!RUNS.has(doc.blocks[b]?.kind)) return '';
    let r = runs.get(b);
    if (!r) {
      const items = doc.blocks[b].items, base = dirs[b], each = itemDirs(items, base);
      r = items.map(() => null);
      for (let k = 0; k < items.length; ) {
        if (each[k] === base) { k++; continue; }
        let e = k;
        while (e < items.length && each[e] !== base) e++;
        const strong = items.slice(k, e).find((it) => it.t === 'c' && strongDir(it.ch)) as Char | undefined;
        const lang = base === 'ltr' ? (strong ? rtlLang(strong.ch) : 'hebrew') : 'english';
        for (let j = k; j < e; j++) r[j] = lang;
        k = e;
      }
      runs.set(b, r);
    }
    const lang = r[o];
    if (!lang) return '';
    if (lang !== 'english') rtlLangs.add(lang);
    return codeOf(`d${lang}`, `\\text${lang}{`, '}', false, false);
  };
  // (the math font, for LaTeX too: Cambria Math has no package for pdfLaTeX)
  if (c.formulas.font && c.formulas.font !== 'cambria' && c.formulas.font in PKG) need.add(c.formulas.font as keyof typeof PKG);
  /** More TikZ libraries a diagram uses (see marksLibraries), loaded with TikZ. */
  const tikzLibs = new Set<string>();
  const taken: Span[] = [];
  let skipped = 0;

  type W = { sp: Span; open: string; close: string; seq: number };
  const wraps: W[] = [];
  const names = new Map<string, string>(); // spanId -> tikz node name
  const overlays = new Map<number, string[]>(); // block -> tikz commands drawn after it
  let seq = 0;

  // (code is put down as it is, and footnotes and sources go elsewhere: nothing can be drawn round them)
  const drawable = (b: number) => doc.blocks[b].kind !== 'code' && doc.blocks[b].kind !== 'fence' && !/^\[[\^@][^\]]+\]:/.test(itemsText(doc.blocks[b].items));
  const accept = (sp: Span | null): sp is Span => {
    if (!sp || !drawable(sp.b) || !fits(taken, sp)) return false;
    taken.push(sp);
    return true;
  };
  const nodeName = (sp: Span) => {
    let n = names.get(spanId(sp));
    if (!n) {
      n = `nx${names.size}`;
      names.set(spanId(sp), n);
      // node wrappers go on the outside of other wrappers on the same range
      wraps.push({ sp, open: `\\tikzmarknode{${n}}{`, close: '}', seq: -1 - names.size });
      need.add('tikz');
    }
    return n;
  };
  const overlay = (b: number, cmd: string) => {
    if (!overlays.has(b)) overlays.set(b, []);
    overlays.get(b)!.push(cmd);
  };

  /**
   * A brace beside its lines, drawn from a node round each. (A node's text can't wrap, so a
   * line too long for the page is left out: the brace would cost the line its wrapping.)
   */
  const braceBeside = (m: Mark): boolean => {
    const lines = new Map<number, Id[]>();
    const whole = m.at.some((id) => ix.blocks.has(id)) ? null : locate(doc, ix, m.at);
    if (!whole)
      for (const id of m.at) {
        // (a line's own id goes with what's on it; one whose text is gone, with nothing)
        const b = ix.items.get(id)?.b ?? ix.nodes.get(id)?.b ?? ix.blocks.get(id);
        if (b === undefined) continue;
        if (isFigure(doc.blocks[b].kind)) return false;
        lines.set(b, [...(lines.get(b) ?? []), ...(ix.blocks.has(id) ? lineIds(doc.blocks[b]).slice(1) : [id])]);
      }
    // (and the lines put in between them since)
    const bs = [...lines.keys()].sort((a, b) => a - b);
    for (let b = (bs[0] ?? 0) + 1; b < (bs.at(-1) ?? 0); b++) {
      if (isFigure(doc.blocks[b].kind)) return false;
      if (!lines.has(b)) lines.set(b, lineIds(doc.blocks[b]).slice(1));
    }
    const left = m.kind === 'leftbrace', side = left ? 'west' : 'east';
    // (each taken to the end of its line on the brace's side, so the brace isn't over the rest)
    const toEdge = (sp: Span): Span => {
      const at = sp.math && ix.items.get(sp.key.split('.')[0]);
      if (at && at.it.t === 'm' && at.it.display) {
        const root = at.it.root, top = sp.key === at.it.id;
        const s = left || !top ? 0 : sp.s, e = left && top ? sp.e : root.length - 1;
        return { key: at.it.id, s, e, b: sp.b, math: { first: root[s].id, last: root[e].id } };
      }
      const blk = doc.blocks[sp.b], s = at ? at.o : sp.s, e = at ? at.o : sp.e;
      // (a heading's #s are at its start: not in it)
      return { key: `p${sp.b}`, b: sp.b, s: left && ['p', 'li', 'ol'].includes(blk.kind) ? 0 : s, e: left ? e : blk.items.length - 1 };
    };
    const sps = (whole ? [whole] : [...lines.values()].filter((ids) => ids.length).map((ids) => locate(doc, ix, [...new Set(ids)]))).map((sp) => sp && toEdge(sp));
    const ok = sps.every((sp): sp is Span => {
      if (!sp || !drawable(sp.b) || doc.blocks[sp.b].kind === 'tr' || !fits(taken, sp)) return false;
      return !!sp.math || doc.blocks[sp.b].items.slice(sp.s, sp.e + 1).reduce((n, it) => n + (it.t === 'm' ? toLatex(it.root).length / 2 : 1), 0) <= 60;
    });
    if (!ok || !sps.length) return false;
    taken.push(...(sps as Span[]));
    // (on the left of list items: past their bullets)
    const out = left && sps.some((sp) => ['li', 'ol'].includes(doc.blocks[sp!.b].kind)) ? '[xshift=-1.6em]' : '';
    const name = `nxb${braces++}`;
    // (on the left of a theorem: past its name, from a point at the left margin. A box in a
    // paragraph's \vadjust is there, in a column too)
    const head = left && sps.some((sp) => { const bx = doc.blocks[sp!.b].box; return bx && bx.k !== 'quote' && doc.blocks[sp!.b - 1]?.box?.id !== bx.id; });
    const ends = ['south', 'north'].map((y) => (head ? `([xshift=-2pt]${name}m |- ${name}.${y} west)` : `(${out}${name}.${y} ${side})`));
    const note = m.label ? ` node[midway, ${left ? 'left' : 'right'}=5pt, font=\\scriptsize${m.label.length > 40 ? `, text width=4cm, align=${left ? 'right' : 'left'}` : ''}] {${escText(m.label)}}` : '';
    need.add('tikz').add('braces');
    const end = Math.max(...sps.map((sp) => sp!.b));
    if (head) margins.set(end, [...(margins.get(end) ?? []), `${name}m`]);
    overlay(end,
      `\\node[inner sep=2pt, fit=${sps.map((sp) => `(${nodeName(sp!)})`).join('')}] (${name}) {}; \\draw[decorate, decoration={brace, amplitude=4pt}${m.dash ? ', dashed' : ''}${tikzColor(m.color)}] ${(left ? ends : ends.reverse()).join(' -- ')}${note};`);
    if (m.color) need.add('xcolor');
    return true;
  };
  let braces = 0;
  const margins = new Map<number, string[]>(); // block -> points at the left margin, made in it

  /** What's in two cells of a grid or more (a matrix's column, say): a range of each cell's row (null: it isn't that). */
  const gridCells = (ids: Id[]): Span[] | null => {
    const rows = new Map<string, Id[]>();
    for (const id of ids) {
      const n = ix.nodes.get(id);
      if (!n || n.inText) return null;
      rows.set(n.rowKey, [...(rows.get(n.rowKey) ?? []), id]);
    }
    // (rows of one structure's slots: `<row>.<node>:<slot>`)
    const of = [...rows.keys()].map((k) => /^(.*\.\d+):\d+$/.exec(k)?.[1]);
    if (rows.size < 2 || of.some((k) => !k || k !== of[0])) return null;
    const sps = [...rows.values()].map((ids) => locate(doc, ix, ids));
    return sps.every((sp): sp is Span => !!sp) ? sps : null;
  };
  const takeAll = (sps: Span[]) => {
    if (!sps.every((sp) => drawable(sp.b) && fits(taken, sp))) return false;
    taken.push(...sps);
    return true;
  };
  let fitted = 0;
  /** A node round all of them, to draw from (a brace, a note, an arrow's end). */
  const fitNode = (sps: Span[]) => {
    const name = `nxc${fitted++}`;
    overlay(sps[0].b, `\\node[inner sep=1pt, fit=${sps.map((sp) => `(${nodeName(sp)})`).join('')}] (${name}) {};`);
    return name;
  };
  /** A shape on cells of a grid: drawn to fit round them all (an underline, a highlight or a strike on each). */
  const onCells = (m: Mark, sps: Span[]): boolean => {
    if (!takeAll(sps)) return false;
    const b = sps[0].b, style = `${m.dash ? ', dashed' : ''}${tikzColor(m.color)}`, note = escText(m.label);
    const above = m.label ? `, label={[font=\\scriptsize${tikzColor(m.color)}]above:${note}}` : '';
    if (m.color) need.add('xcolor');
    const fit = () => sps.map((sp) => `(${nodeName(sp)})`).join('');
    switch (m.kind) {
      case 'circle': overlay(b, `\\node[draw, ellipse, inner sep=1.5pt${style}${above}, fit=${fit()}] {};`); break;
      case 'box': overlay(b, `\\node[draw, rounded corners=2pt, inner sep=2pt${style}${above}, fit=${fit()}] {};`); break;
      case 'brace': {
        const name = fitNode(sps);
        need.add('braces');
        overlay(b, `\\draw[decorate, decoration={brace, mirror, amplitude=4pt}${style}] (${name}.south west) -- (${name}.south east)${m.label ? ` node[midway, below=5pt, font=\\scriptsize] {${note}}` : ''};`);
        break;
      }
      case 'note':
        if (m.label) overlay(b, `\\node[font=\\scriptsize, below=1pt${tikzColor(m.color)}] at (${fitNode(sps)}.south) {${note}};`);
        break;
      default:
        for (const sp of sps) {
          const w = markWrap(m, true);
          if (w) wraps.push({ sp, open: w[0], close: w[1], seq: seq++ });
        }
        if (m.kind === 'highlight') need.add('xcolor');
        if (m.kind === 'strike') need.add('cancel');
    }
    return true;
  };

  for (const m of doc.marks) {
    if (sideBrace(m.kind)) {
      if (!braceBeside(m)) skipped++;
      continue;
    }
    const cells = gridCells(m.at);
    if (cells) {
      if (!onCells(m, cells)) skipped++;
      continue;
    }
    const sp = locate(doc, ix, m.at);
    if (!accept(sp)) { skipped++; continue; }
    const w = markWrap(m, !!sp.math);
    if (w) {
      wraps.push({ sp, open: w[0], close: w[1], seq: seq++ });
      if (m.kind === 'highlight' || m.color) need.add('xcolor');
      if (m.kind === 'strike') need.add(sp.math ? 'cancel' : 'ulem');
      if (m.kind === 'brace' || m.kind === 'box' || m.kind === 'note') need.add('amsmath');
    }
    const style = `${m.dash ? ', dashed' : ''}${tikzColor(m.color)}`;
    if (m.kind === 'circle') {
      const label = m.label ? `, label={[font=\\scriptsize${tikzColor(m.color)}]above:${escText(m.label)}}` : '';
      overlay(sp.b, `\\node[draw, ellipse, inner sep=1.5pt${style}${label}, fit=(${nodeName(sp)})] {};`);
    } else if (m.label && m.kind !== 'brace' && m.kind !== 'note') {
      const below = m.kind === 'underline';
      overlay(sp.b, `\\node[font=\\scriptsize, ${below ? 'below' : 'above'}=2pt${tikzColor(m.color)}] at (${nodeName(sp)}.${below ? 'south' : 'north'}) {${escText(m.label)}};`);
    }
  }

  for (const a of doc.arrows) {
    const f = locate(doc, ix, a.from), t = locate(doc, ix, a.to);
    // An arrow end may share a range with a mark (circle it, then point at it).
    const ok = (sp: Span | null) => !!sp && (taken.some((x) => spanId(x) === spanId(sp)) || accept(sp));
    // (or be on cells of a grid: from a node round them)
    const fc = f ? null : gridCells(a.from), tc = t ? null : gridCells(a.to);
    const shared = (sps: Span[]) => sps.every((sp) => taken.some((x) => spanId(x) === spanId(sp))) || takeAll(sps);
    if (!(f ? ok(f) : fc && shared(fc)) || !(t ? ok(t) : tc && shared(tc))) { skipped++; continue; }
    const from = f ? nodeName(f) : fitNode(fc!), to = t ? nodeName(t) : fitNode(tc!);
    overlay(Math.max((f ?? fc![0]).b, (t ?? tc![0]).b), arrowCmd(a, from, to));
  }

  // A node inside another one: tikzmark can't place them (in a formula the outer one goes to the
  // page's corner, and one in another tikzmarknode isn't made at all), so what's drawn at the
  // inner part is drawn at the outer one, and the inner node isn't made.
  const nodes = wraps.filter((w) => w.open.startsWith('\\tikzmarknode'));
  const outermost = (w: W) => {
    for (let up: W | undefined = w; up; up = nodes.find((o) => o !== w && contains(o.sp, w.sp, ix))) w = up;
    return w;
  };
  const nameOf = (w: W) => /\{(nx\d+)\}/.exec(w.open)![1];
  const merged = new Map<string, string>();
  for (const w of nodes) {
    const o = outermost(w);
    if (o !== w) merged.set(nameOf(w), nameOf(o)), wraps.splice(wraps.indexOf(w), 1);
  }
  if (merged.size)
    for (const [b, cmds] of overlays) {
      const kept: string[] = [];
      for (const c of cmds) {
        const to = c.replace(/\bnx\d+\b/g, (n) => merged.get(n) ?? n);
        // (an arrow between two parts of one node now: nothing to draw)
        const ends = /\\draw\[[^\]]*\] \((nx\d+)\) .* \((nx\d+)\);$/.exec(to);
        if (ends && ends[1] === ends[2]) skipped++;
        else kept.push(to);
      }
      if (kept.length) overlays.set(b, kept);
      else overlays.delete(b);
    }

  // Group wrappers by position: a math node id, or `block:offset` in prose.
  const before = new Map<string, W[]>(), after = new Map<string, W[]>();
  for (const w of wraps) {
    const kb = w.sp.math ? w.sp.math.first : `${w.sp.b}:${w.sp.s}`;
    const ka = w.sp.math ? w.sp.math.last : `${w.sp.b}:${w.sp.e}`;
    if (!before.has(kb)) before.set(kb, []);
    if (!after.has(ka)) after.set(ka, []);
    before.get(kb)!.push(w);
    after.get(ka)!.push(w);
  }
  const len = (w: W) => w.sp.e - w.sp.s;
  // Outer (longer) ranges open first and close last; equal ranges close in reverse order.
  const opens = (ws: W[] = []) => [...ws].sort((x, y) => len(y) - len(x) || x.seq - y.seq).map((w) => w.open).join('');
  const closes = (ws: W[] = []) => [...ws].sort((x, y) => len(x) - len(y) || y.seq - x.seq).map((w) => w.close).join('');

  const mathWraps: Wraps = { before: new Map(), after: new Map() };
  for (const [k, ws] of before) if (!k.includes(':')) mathWraps.before.set(k, opens(ws));
  for (const [k, ws] of after) if (!k.includes(':')) mathWraps.after.set(k, closes(ws));
  /** A formula as LaTeX, its commutative diagrams as tikz-cd draws them (or xymatrix: the setting). */
  const mathTex = (root: MRow) => {
    const t = toLatexWrapped(root, mathWraps, c.cdPackage === 'xymatrix' ? 'xy' : true);
    if (t.includes('\\begin{tikzcd}')) need.add('tikzcd');
    if (t.includes('\\xymatrix')) need.add('xy');
    // (a blank's answer, in the middle of its line)
    if (t.includes('\\mathclap')) need.add('mathtools');
    return t;
  };

  // links: a web address as \url / \href (its text as it is: no escapes in an address), a
  // note's name as its text
  const linksOf = new Map<number, Link[]>();
  const links = (b: number) => {
    let ls = linksOf.get(b);
    if (!ls) {
      const blk = doc.blocks[b];
      ls = blk.kind === 'code' || blk.kind === 'fence' ? [] : parseInline(itemsText(blk.items)).links;
      linksOf.set(b, ls);
    }
    return ls;
  };
  const urlChar = (c: string) => (c === '%' || c === '#' ? '\\' + c : c);
  // a citation: \cite{a,b}, with a page as \cite[p.~12]{a} (LaTeX takes one page for a \cite,
  // so sources with pages of their own are cited one by one)
  // (by author and year: natbib's \citep, (Rudin 1976))
  const cite = byAuthor ? '\\citep' : '\\cite';
  const citeTex = (cs: Cite[]) => {
    const one = (c: Cite) => `${cite}${c.loc ? `[${escText(c.loc).replace(/\b(p|pp|ch|sec|thm|eq)\. /g, '$1.~')}]` : ''}{${c.key}}`;
    return cs.length === 1 || cs.some((c) => c.loc) ? cs.map(one).join(', ') : `${cite}{${cs.map((c) => c.key).join(',')}}`;
  };
  // footnotes and citations: [^1] as \footnote{…} with what its line [^1]: says, [@rudin] as
  // \cite{rudin}; the lines writing them out not in the body (sources: a bibliography at the end)
  const refsOf = new Map<number, Ref[]>();
  const refsAt = (b: number) => {
    let rs = refsOf.get(b);
    if (!rs) {
      const blk = doc.blocks[b];
      rs = blk.kind === 'code' || blk.kind === 'fence' ? [] : parseInline(itemsText(blk.items)).refs;
      refsOf.set(b, rs);
    }
    return rs;
  };
  /** Where each footnote and source is written out: its block, and where its text starts. */
  const written = new Map<string, { b: number; from: number }>();
  doc.blocks.forEach((blk, b) => {
    const r = blk.items[0]?.t === 'c' && blk.items[0].ch === '[' ? refsAt(b)[0] : undefined;
    if (r?.def && r.start === 0 && !written.has(`${r.kind}:${r.key}`)) written.set(`${r.kind}:${r.key}`, { b, from: r.end });
  });
  const defBlocks = new Set([...written.values()].map((w) => w.b));
  // numbered formulas and boxes: labelled, for references to them
  const labelOf = (id: Id) => `nx:${id}`;
  // (figures, tables and headings referred to: labelled, and only those)
  const referred = new Set<Id>(doc.blocks.flatMap((blk) => blk.items.flatMap((it) => (isRefItem(it) ? [(it.root[0] as MSym).ref!] : []))));
  const labelIf = (id: Id) => (referred.has(id) ? `\\label{${labelOf(id)}}` : '');
  // a figure's caption: numbered (and labelled) when the note numbers figures, else \caption*
  const captionTex = (text: string, id: Id) => (figures ? `  \\caption{${text}}${labelIf(id)}` : (need.add('caption'), `  \\caption*{${text}}`));
  let refs = false;
  // highlighted / struck / bold / italic runs as \hl / \sout / \textbf / \emph, code as
  // \texttt (closed around a drawing's wrapper, so they nest)
  // (underlined as \uline, raised and lowered as \textsuperscript and \textsubscript; coloured
  // text, its colour outermost, R G B P, as \textcolor in the inks drawings have)
  const OPENS: Record<string, string> = {
    h: '\\hl{', s: '\\sout{', u: '\\uline{', b: '\\textbf{', i: '\\emph{', c: '\\texttt{', p: '\\textsuperscript{', d: '\\textsubscript{',
    R: `\\textcolor{${INK_TEX.red}}{`, G: `\\textcolor{${INK_TEX.green}}{`, B: `\\textcolor{${INK_TEX.blue}}{`, P: `\\textcolor{${INK_TEX.purple}}{`,
  };
  const COLOUR: Record<string, string> = { red: 'R', green: 'G', blue: 'B', purple: 'P' };
  // (a colour chosen freely, and a highlight's colour: each a code of its own, made as it comes,
  // with what opens it and closes it; a highlight's colour set for soul's \hl in a group)
  const CLOSES: Record<string, string> = {};
  const codes = new Map<string, string>();
  const codeOf = (key: string, open: string, close: string, soul: boolean, colour = true) => {
    let c = codes.get(key);
    if (!c) {
      codes.set(key, (c = String.fromCharCode(0xe000 + codes.size)));
      (OPENS[c] = open), (CLOSES[c] = close);
      if (colour) need.add('xcolor');
      if (soul) need.add('soul');
    }
    return c;
  };
  const hexTex = (h: string) => h.slice(1).toUpperCase();
  const textColour = (k: string) => COLOUR[k] ?? (/^#[0-9a-f]{6}$/.test(k) ? codeOf(`k${k}`, `\\textcolor[HTML]{${hexTex(k)}}{`, '}', false) : '');
  const hlColour = (hk: string) =>
    hk.startsWith('#')
      ? codeOf(`h${hk}`, `{\\definecolor{nxhl}{HTML}{${hexTex(hk)}}\\sethlcolor{nxhl}\\hl{`, '}}', true)
      : INK_TEX[hk] ? codeOf(`h${hk}`, `{\\colorlet{nxhl}{${INK_TEX[hk]}!30}\\sethlcolor{nxhl}\\hl{`, '}}', true) : 'h';
  // (a typeface or a size of its own: \textsf{…}, {\large …})
  const fontOf = (ff: TextFont) => codeOf(`f${ff}`, { serif: '\\textrm{', sans: '\\textsf{', mono: '\\texttt{' }[ff], '}', false, false);
  const sizeOf = (fz: TextSize) => codeOf(`z${fz}`, `{\\${fz} `, '}', false, false);
  const styleOf = (it: Item) =>
    it.t !== 'c' ? '' : (it.fz ? sizeOf(it.fz) : '') + (it.ff ? fontOf(it.ff) : '') + (it.k ? textColour(it.k) : '') + (it.c ? 'c' : (it.h ? (it.hk ? hlColour(it.hk) : 'h') : '') + (it.s ? 's' : '') + (it.u ? 'u' : '') + (it.b ? 'b' : '') + (it.i ? 'i' : '') + (it.sup ? 'p' : it.sub ? 'd' : ''));
  const OPEN = (st: string) => [...st].map((c) => OPENS[c]).join('');
  const CLOSE = (st: string) => [...st].map((c) => CLOSES[c] ?? '}').join('');
  // (`base`: where `items` start in their block, for a cell of a table row)
  // (a footnote in a box that can't break over lines would lose its text: it's put after the box)
  const boxed = wraps.filter((w) => !w.sp.math && /^\\(tikzmarknode|colorbox|fbox)/.test(w.open));
  // a blank to fill in (____): written at its first underscore as a line as long as the run, half an em each
  const blankTex = (items: Item[], i: number) => {
    const bl = (k: number) => items[k]?.t === 'c' && !!(items[k] as Char).bl;
    if (bl(i - 1)) return '';
    let n = 0;
    while (bl(i + n)) n++;
    return `\\underline{\\hspace{${n / 2}em}}`;
  };
  const inline = (items: Item[], b: number, base = 0) => {
    let out = '', cur = '';
    const held: string[] = [];
    const letGo = (o: number) => {
      if (!held.length || boxed.some((w) => w.sp.b === b && w.sp.s <= o && o < w.sp.e)) return;
      held.forEach((t, i) => (out += `\\footnotetext${i < held.length - 1 ? `[\\numexpr\\value{footnote}-${held.length - 1 - i}\\relax]` : ''}{${t}}`));
      held.length = 0;
    };
    const ls = links(b);
    items.forEach((it, i) => {
      const o = base + i;
      const link = ls.find((l) => o >= l.start && o < l.end);
      const lopen = link && o === link.start ? (link.note ? '' : !link.open ? '\\url{' : `\\href{${[...link.to].map(urlChar).join('')}}{`) : '';
      const lclose = link && o === link.end - 1 && !link.note ? '}' : '';
      if (lopen || lclose) need.add('hyperref');
      const pre = opens(before.get(`${b}:${o}`)) + lopen;
      let post = lclose + closes(after.get(`${b}:${o}`));
      // a reference: \eqref{…} to a formula, Theorem~\ref{…} to a box
      if (isRefItem(it)) {
        const r = it.root[0] as MSym;
        refs = true;
        if (cur) (out += CLOSE(cur)), (cur = '');
        // (with words of its own: those, a link to what it refers to)
        if (r.say) need.add('hyperref');
        out += pre + (r.say ? `\\hyperref[${labelOf(r.ref!)}]{${escText(r.say)}}` : /^\(/.test(r.v) ? `\\eqref{${labelOf(r.ref!)}}` : `${r.v.replace(/\s*\d[\d.]*[a-z]?$/, '')}~\\ref{${labelOf(r.ref!)}}`) + post;
        letGo(o);
        return;
      }
      // a footnote or a citation: \footnote{…} or \cite{…} where it starts, nothing for the rest of it
      const fr = refsAt(b).find((r) => !r.def && o >= r.start && o < r.end);
      if (fr) {
        if (o > fr.start) return;
        if (cur) (out += CLOSE(cur)), (cur = '');
        const w = written.get(`${fr.kind}:${fr.key}`);
        // (what ends at any of its characters ends after it)
        for (let k = o + 1; k < fr.end; k++) post += closes(after.get(`${b}:${k}`));
        const text = fr.kind === 'cite' || !w ? '' : inline(doc.blocks[w.b].items.slice(w.from), w.b, w.from).trim();
        const hold = fr.kind !== 'cite' && boxed.some((x) => x.sp.b === b && x.sp.s <= o && o <= x.sp.e);
        if (hold) held.push(text);
        out += pre + (fr.kind === 'cite' ? citeTex(fr.cites) : hold ? '\\footnotemark{}' : `\\footnote{${text}}`) + post;
        letGo(fr.end - 1);
        return;
      }
      const st = dirCode(b, o) + styleOf(it);
      if (st.includes('s') || st.includes('u')) need.add('ulem');
      if (/[RGBP]/.test(st)) need.add('xcolor');
      if (st.includes('h')) need.add('soul'), need.add('xcolor');
      if (st !== cur || pre) (out += CLOSE(cur)), (cur = '');
      out += pre;
      if (st !== cur) (out += OPEN(st)), (cur = st);
      // (markdown's markers are what the styles say: not text)
      const bare = link && !link.note && !link.open;
      // (a link's markers: not text, whatever the flags say)
      const marker = !!link && (o < link.start + link.open || o >= link.end - link.close);
      out +=
        it.t === 'c'
          ? it.src ? (need.add('graphicx'), `\\includegraphics[height=1em]{image${++images}.${extOf(it.src)}}`) : it.m || marker ? '' : it.bl ? blankTex(items, i) : bare ? urlChar(it.ch) : texChar(it.ch)
          : it.display && it.num && !it.tag && numberedRows(it) > 1
            // (numbered row by row: an align, LaTeX numbering each row as the page does; references go to the first)
            ? `\n\\begin{align} ${alignedRows(it.root, mathWraps)!.map((r, k) => (k ? r : `${r} \\label{${labelOf(it.id)}}`)).join(' \\\\\n  ')} \\end{align}\n`
          : it.display && (it.num || it.tag)
            ? `\n\\begin{equation} ${mathTex(it.root)}${it.tag ? ` \\tag{${escText(it.tag)}}` : ''} \\label{${labelOf(it.id)}} \\end{equation}\n`
            : it.display ? `\n\\[ ${mathTex(it.root)} \\]\n` : `$${mathTex(it.root)}$`;
      if (post) (out += CLOSE(cur)), (cur = ''), (out += post), letGo(o);
    });
    letGo(Infinity);
    return out + CLOSE(cur);
  };

  const out: string[] = [];
  // open lists, outermost first (a nested item opens one inside the item before it), each as
  // it began: itemize, enumerate, or enumerate[label=…]
  const lists: string[] = [];
  const pad = (n: number) => '  '.repeat(n);
  let images = 0;
  // (an image's file, named in order: its kind from the data it's kept as)
  const extOf = (src: string) => /^data:image\/(\w+)/.exec(src)?.[1]?.replace('jpeg', 'jpg').replace('svg+xml', 'svg') ?? 'png';
  const tables = findTables(doc.blocks);
  const closeList = () => out.push(`${pad(lists.length - 1)}\\end{${lists.pop()!.replace(/\[.*/, '')}}`);
  const closeLists = () => {
    while (lists.length) closeList();
  };
  const boxes = new Set<BoxKind>();
  // a box's \begin and label; a problem given its number, (4.12), numbered so (a whole number
  // counted on from, as in the note, where a given number has no section before it)
  const givens = new Map<Id, string>();
  const openBox = (box: Box, given?: string, name?: string) => {
    const lines: string[] = [];
    const whole = !!given && /^\d+$/.test(given);
    if (given) givens.set(box.id, given);
    if (whole) lines.push(`\\setcounter{${box.k}}{${+given! - 1}}`);
    if (given && (!whole || within)) lines.push(`\\begingroup\\renewcommand{\\the${box.k}}{${given}}`);
    // (a hint or a solution: left out with \hintsfalse or \solutionsfalse, a sheet to hand out with hints or without)
    if (ANSWER_BOX.has(box.k)) lines.push(box.k === 'hint' ? '\\ifhints' : '\\ifsolutions');
    lines.push(`\\begin{${box.k}}${name ? `[${name}]` : ''}${NUMBERED_BOX.has(box.k) ? `\\label{${labelOf(box.id)}}` : ''}`);
    return lines;
  };
  const closeBox = (box: Box) => {
    const given = givens.get(box.id), whole = !!given && /^\d+$/.test(given);
    return `\\end{${box.k}}${given && !whole ? `\\addtocounter{${box.k}}{-1}` : ''}${given && (!whole || within) ? '\\endgroup' : ''}${ANSWER_BOX.has(box.k) ? '\n\\fi' : ''}\n`;
  };
  // a paragraph's alignment as LaTeX's environment for it (justified, LaTeX's own, needs none)
  const ALIGN_ENV: Partial<Record<Align, string>> = { left: 'flushleft', center: 'center', right: 'flushright' };
  const ALIGN_FIG: Partial<Record<Align, string>> = { left: '\\raggedright', right: '\\raggedleft' };
  const tablePlace = (t: number) => {
    const env = ALIGN_ENV[doc.blocks[t].align ?? 'left'];
    return env === 'flushleft' ? undefined : env;
  };
  // each table's caption (Table: … right below it, or right above it and not below another): by its first row
  const tableCaps = new Map<number, number>();
  for (const [r, row] of tables) {
    if (row.role !== 'head') continue;
    let l = r;
    while (tables.get(l + 1)?.table === r) l++;
    if (isTableCaption(doc.blocks, l + 1)) tableCaps.set(r, l + 1);
    else if (isTableCaption(doc.blocks, r - 1) && doc.blocks[r - 2]?.kind !== 'tr') tableCaps.set(r, r - 1);
  }
  const captions = new Set(tableCaps.values());
  const tableCaption = (c: number) => {
    const blk = doc.blocks[c], p = tableCaptionOf(itemsText(blk.items));
    return captionTex(inline(blk.items.slice(p), c, p).trim(), blk.id);
  };
  // each table as a grid, its lines down (in its columns, where every row has the same) and across
  const grids = new Map<number, ReturnType<typeof texTable>>();
  const tableOf = (head: number) => grids.get(head) ?? grids.set(head, texTable(doc.blocks, head, need)).get(head)!;
  const emit = (blk: Block, b: number) => {
    // a table's caption: with its table (see below)
    if (captions.has(b)) return;
    // a table row: a tabular's row, its cells between the walls (a table with a caption: in a
    // table float, the caption above or below it as it is on the page)
    const row = tables.get(b);
    if (row) {
      const t = tableOf(row.table), g = t.g, i = g.rows.indexOf(b);
      const cap = tableCaps.get(row.table);
      const letter = (c: number) => ({ left: 'l', center: 'c', right: 'r' })[row.aligns[c] ?? 'left'] ?? 'l';
      // each cell: merged ones \multicolumn across and \multirow down (the places a merge takes in
      // left out, or under a \multirow empty, as wide as it); one with lines down its sides that
      // the columns haven't, a \multicolumn of one with them; shaded, \cellcolor
      const cells: string[] = [];
      for (let c = 0; c < g.cols; c++) {
        const [oi, oc] = g.owner[i]?.[c] ?? [i, c];
        if (oc !== c) continue;
        const m = cellRegion(g, oi, oc), look = t.look([oi, oc]);
        // (shaded and down several rows: its text in the last of them, \multirow up from there,
        // so the rows under it don't paint over it)
        const textRow = look?.bg && m.i1 > m.i0 ? m.i1 : m.i0;
        let x = '';
        if (i === textRow) {
          const ob = g.rows[oi], [s, e] = cellSpans(doc.blocks[ob].items)[oc] ?? [0, 0];
          x = inline(doc.blocks[ob].items.slice(s, e), ob, s).trim();
          if (m.i1 > m.i0) need.add('multirow'), (x = `\\multirow{${textRow === m.i0 ? '' : '-'}${m.i1 - m.i0 + 1}}{*}{${x}}`);
        }
        if (look?.bg) need.add('xcolor'), need.add('colortbl'), (x = `\\cellcolor[HTML]{${look.bg.slice(1).toUpperCase()}}${x}`);
        // (a row taller than its text: a strut as tall)
        if (c === 0 && blk.height) x = `\\rule{0pt}{${Math.round(blk.height * 0.6)}pt}${x}`;
        const left = m.c0 === 0 ? texMark(look?.l) : '', right = texMark(look?.r);
        cells.push(m.c1 === m.c0 && (m.c0 > 0 || left === t.spec[0]) && right === t.spec[m.c1 + 1] ? x : `\\multicolumn{${m.c1 - m.c0 + 1}}{${left}${letter(m.c0)}${right}}{${x}}`);
      }
      const under = t.hline(i);
      if (row.role === 'head') {
        const n = g.cols;
        // (a column of its own width: as wide as on the page, lined up as it is, array's)
        const widths = doc.blocks[row.table].widths;
        if (widths?.some(Boolean)) need.add('array');
        const cols = Array.from({ length: n }, (_, c) => {
          const w = widths?.[c];
          return (c === 0 ? t.spec[0] : '') + (w ? `>{${{ l: '\\raggedright', c: '\\centering', r: '\\raggedleft' }[letter(c)]}\\arraybackslash}p{${Math.round(w * 0.75)}pt}` : letter(c)) + t.spec[c + 1];
        }).join(' ');
        const place = tablePlace(row.table);
        if (cap !== undefined) out.push('\\begin{table}[h]', `  ${ALIGN_FIG[doc.blocks[row.table].align ?? 'left'] ?? '\\centering'}`, ...(cap < b ? [tableCaption(cap)] : []));
        else if (place) out.push(`\\begin{${place}}`);
        const over = t.hline(-1);
        out.push(`\\begin{tabular}{${cols}}`, ...(over ? [` ${over}`] : []), `  ${cells.join(' & ')} \\\\${under}`);
      } else out.push(`  ${cells.join(' & ')} \\\\${under}`);
      if (row.last) {
        const place = tablePlace(row.table);
        if (cap !== undefined) out.push('\\end{tabular}', ...(cap > b ? [tableCaption(cap)] : []), '\\end{table}\n');
        else out.push(place ? `\\end{tabular}\n\\end{${place}}\n` : '\\end{tabular}\n');
      }
      return;
    }
    // an image: a figure for a file of its own (the image itself lives in the note)
    if (blk.kind === 'img') {
      need.add('graphicx');
      const caption = inline(blk.items, b);
      const ext = extOf(blk.src ?? '');
      // (the text wrapping round it: wrapfigure, at its side, as wide as it's shown)
      if (blk.float) {
        need.add('wrapfig');
        const w = blk.w ? `${Math.round(blk.w * 0.75)}pt` : '0.4\\linewidth';
        out.push(`\\begin{wrapfigure}{${blk.float === 'left' ? 'l' : 'r'}}{${w}}`, `  \\includegraphics[width=${w}]{image${++images}.${ext}}`);
        if (caption) out.push(captionTex(caption, blk.id));
        out.push('\\end{wrapfigure}\n');
        return;
      }
      out.push('\\begin{figure}[h]', `  ${ALIGN_FIG[blk.align ?? 'center'] ?? '\\centering'}`, `  \\includegraphics[width=${blk.w ? `${Math.round(blk.w * 0.75)}pt` : '\\linewidth'}]{image${++images}.${ext}}`);
      if (caption) out.push(captionTex(caption, blk.id));
      out.push('\\end{figure}\n');
      return;
    }
    // a diagram: its shapes in a tikzpicture, as wide as the text
    if (blk.kind === 'diagram') {
      need.add('tikz');
      if (blk.shapes?.some((x) => x.color)) need.add('xcolor');
      const caption = inline(blk.items, b);
      const pic = diagramTikz(blk.shapes ?? [], blk.w ?? 720, (c) => INK_TEX[c] ?? c, escText, blk.shapes?.some((sh) => sh.k === 'plot') ? defsOf() : undefined);
      for (const l of marksLibraries(pic.join('\n'))) tikzLibs.add(l);
      out.push('\\begin{figure}[h]', `  ${ALIGN_FIG[blk.align ?? 'center'] ?? '\\centering'}`, ...pic.map((l) => '  ' + l));
      if (caption) out.push(captionTex(caption, blk.id));
      out.push('\\end{figure}\n');
      return;
    }
    // a code block: its lines as they are (its fences are what verbatim says)
    if (blk.kind === 'fence') return;
    if (blk.kind === 'code') {
      const first = doc.blocks[b - 1]?.kind !== 'code', last = doc.blocks[b + 1]?.kind !== 'code';
      if (first) out.push('\\begin{verbatim}');
      out.push(blk.items.map((it) => (it.t === 'c' ? it.ch : `$${toLatex(it.root)}$`)).join(''));
      if (last) out.push('\\end{verbatim}\n');
      return;
    }
    const list = blk.kind === 'li' || blk.kind === 'ol';
    const depth = list ? (blk.indent ?? 0) + 1 : 0;
    // (a line going on in an item: in the list that's open at its depth, whatever its kind)
    const goesOn = list && lists.length >= depth && itemAt(doc.blocks, b) !== b;
    // (a numbered list in another style, a) or (ii): enumitem's label; a new style, a new list)
    // (numbered 1.1.: each level's label after the one it's in, label*; a bullet's own style, its label)
    const env = blk.kind === 'ol'
      ? `enumerate${blk.marker === '1.1.' ? '[label*=\\arabic*.]' : blk.marker ? `[label=${ENUM_LABEL[blk.marker]}]` : ''}`
      : `itemize${blk.kind === 'li' && blk.bullet ? `[label=${BULLET_TEX[blk.bullet]}]` : ''}`;
    if (((blk.kind === 'ol' && blk.marker) || (blk.kind === 'li' && blk.bullet)) && !goesOn) need.add('enumitem');
    if (blk.kind === 'li' && blk.bullet === 'square') need.add('amssymb');
    while (lists.length > depth || (depth && !goesOn && lists.length === depth && lists[depth - 1] !== env)) closeList();
    while (lists.length < depth) {
      const e = lists.length === depth - 1 ? env : 'itemize';
      out.push(`${pad(lists.length)}\\begin{${e.replace(/\[.*/, '')}}${/\[.*/.exec(e)?.[0] ?? ''}`);
      lists.push(e);
    }
    let body = inline(blk.items, b);
    // a box's first line: a name in brackets at its start is the box's ([Fermat])
    const box = blk.box, first = !!box && doc.blocks[b - 1]?.box?.id !== box.id;
    if (first && box) {
      // (a problem's given number first, if it isn't markers already: the box says it)
      const given = givenNumber(blk);
      if (given) body = body.replace(GIVEN, '');
      const named = box.k !== 'quote' && box.k !== 'proof' && box.k !== 'abstract' ? /^\s*\(([^()]{1,60})\)\s*/.exec(body) : null;
      if (named) body = body.slice(named[0].length);
      out.push(...openBox(box, given, named?.[1]));
    }
    // (room above it, in lines, as on the page)
    if (blk.before) out.push(`\\vspace{${blk.before}\\baselineskip}`);
    if (ruleBlock(blk)) out.push('\\noindent\\rule{\\linewidth}{0.4pt}\n');
    else if (pageBreakBlock(blk)) out.push('\\newpage\n');
    // (lines to write on: each a tall strut and a rule to the end of the line)
    else if (linesBlock(blk)) out.push(Array.from({ length: linesBlock(blk) }, () => '\\noindent\\rule{0pt}{2em}\\hrulefill\\par').join('\n') + '\n');
    else if (contentsKind(blk)) out.push(`\\${{ toc: 'tableofcontents', lof: 'listoffigures', lot: 'listoftables' }[contentsKind(blk)!]}\n`);
    else if (b === 0 && titled) {
      // the title: \maketitle, and what starts the text (see below)
      titleTex = body.trim();
      out.push('\\maketitle', ...startLines);
      started = true;
    }
    else if (blk.kind === 'h1' || blk.kind === 'h2' || blk.kind === 'h3') {
      // numbered headings numbered by LaTeX (but those with {-}, whose {-} are markers: not in
      // the body); unnumbered # headings still count as sections when numbers are within them
      const star = numberedHeadings && !unnumbered(blk) ? '' : '*';
      const step = star && within && blk.kind === 'h1' && !unnumbered(blk) ? `\\stepcounter{${chapters ? 'chapter' : 'section'}}` : '';
      // (# headings starting pages: chapters do, else a new page before each)
      if (blk.kind === 'h1' && pg.breakHeadings && paged && !chapters && out.length) out.push('\\clearpage');
      const level = chapters ? { h1: 'chapter', h2: 'section', h3: 'subsection' }[blk.kind] : `${{ h1: '', h2: 'sub', h3: 'subsub' }[blk.kind]}section`;
      const env = blk.align && ALIGN_ENV[blk.align];
      // (the headings it's under now, for the headers: a # heading starts afresh)
      if (marksHeadings) {
        if (blk.kind === 'h1') Object.assign(headingNow, { h1: body, h2: '', h3: '' });
        else if (blk.kind === 'h2') Object.assign(headingNow, { h2: body, h3: '' });
        else headingNow.h3 = body;
      }
      const mark = marksHeadings ? `\\nxmark{${headingNow.h1}}{${headingNow.h2}}{${headingNow.h3}}` : '';
      out.push(...(env ? [`\\begin{${env}}`] : []), `\\${level}${star}{${body}}${step}${star ? '' : labelIf(blk.id)}${mark}`, ...(env ? [`\\end{${env}}`] : []));
    }
    else if (goesOn) out.push(`${pad(depth)}\\par ${body}`);
    else if (list && blk.kind === 'li' && blk.check !== undefined) (need.add('amssymb'), out.push(`${pad(depth)}\\item[$${blk.check ? '\\boxtimes' : '\\square'}$] ${body}`));
    else if (list) {
      // (a numbered item with a number of its own: the count set to come to it)
      if (blk.kind === 'ol' && blk.start !== undefined && itemAt(doc.blocks, b) === b) {
        const level = lists.filter((e) => e.startsWith('enumerate')).length;
        out.push(`${pad(depth)}\\setcounter{${['enumi', 'enumii', 'enumiii', 'enumiv'][Math.min(3, Math.max(0, level - 1))]}}{${blk.start - 1}}`);
      }
      out.push(`${pad(depth)}\\item ${body}`);
    }
    // (an indented paragraph: its left edge moved in, a step 2em as on the page)
    else if (blk.kind === 'p' && blk.indent && !blk.align) out.push(`{\\setlength{\\leftskip}{${blk.indent * 2}em}${body}\\par}` + (overlays.has(b) ? '' : '\n'));
    else if (blk.align && ALIGN_ENV[blk.align]) out.push(`\\begin{${ALIGN_ENV[blk.align]}}`, body, `\\end{${ALIGN_ENV[blk.align]}}` + (overlays.has(b) ? '' : '\n'));
    else out.push(body + (overlays.has(b) ? '' : '\n'));
    const ov = overlays.get(b);
    for (const at of margins.get(b) ?? []) out.push(`\\vadjust{\\hbox{\\tikz[remember picture, overlay] \\coordinate (${at});}}%`);
    if (ov) out.push('\\begin{tikzpicture}[remember picture, overlay]', ...ov.map((c) => '  ' + c), '\\end{tikzpicture}' + (blk.kind === 'p' ? '\n' : ''));
    if (blk.after) out.push(`\\vspace{${blk.after}\\baselineskip}\n`);
  };
  // what starts the text (after the title, if there's one): the first page's style, page numbers, columns
  const startLines: string[] = [];
  const heads = [...Object.values(pg.header), ...Object.values(pg.footer)];
  const runHeads = pageRuns.flatMap((r) => [...Object.values(r.header), ...Object.values(r.footer)].map((h) => String(h ?? '')));
  const fancy = paged && (heads.some(Boolean) || runHeads.some(Boolean)) && !(heads.join('|') === '||||{page}|' && !pageRuns.length);
  // (the first page without them, unless a run of pages with its own starts there)
  if (paged && !pg.firstHeader && !pageRuns.some((r) => r.from <= 1)) startLines.push('\\thispagestyle{empty}');
  if (paged && pg.numberStyle === 'roman') startLines.push('\\pagenumbering{roman}');
  if (paged && pg.numberFrom !== 1) startLines.push(`\\setcounter{page}{${pg.numberFrom}}`);
  // (two columns are the class's own: twocolumn, or IEEEtran's; more, multicol's)
  const multi = paged && pg.columns > 2;
  if (multi) startLines.push(`\\begin{multicols}{${pg.columns}}`);
  let started = !titled;
  if (!titled) out.push(...startLines);
  // the lists of sources: each where it is in the note, its heading its name, its sources in the
  // order they're first cited (numbered through the note, as it numbers them, when there are several)
  const citeNumbers = citationNumbers(doc.blocks.map((blk) => (blk.kind === 'code' || blk.kind === 'fence' ? '' : itemsText(blk.items))));
  const sourceRuns = sourceLists(doc.blocks)
    .map((l) => ({
      ...l,
      keys: doc.blocks.slice(l.from, l.to + 1).flatMap((blk, i) => {
        const d = refDefOf(itemsText(blk.items.slice(0, 80)));
        return d?.kind === 'cite' && written.get(`cite:${d.key}`)?.b === l.from + i ? [d.key] : [];
      }),
    }))
    .filter((l) => l.keys.length);
  const listHeads = new Set(sourceRuns.map((l) => l.head).filter((h) => h >= 0));
  const bibliography = (l: (typeof sourceRuns)[number]) => {
    const keys = [...l.keys].sort((x, y) => (citeNumbers.get(x) ?? 1e9) - (citeNumbers.get(y) ?? 1e9));
    // (by author and year: each with its label, as natbib reads it, [Rudin(1976)]; numbered through the note: its number)
    const item = (key: string, text: string) => {
      const ay = byAuthor ? /^(.*) (\d{4})$/.exec(authorYear(text) ?? '') : null;
      const label = ay ? `[${escText(ay[1])}(${ay[2]})]` : !byAuthor && sourceRuns.length > 1 && citeNumbers.has(key) ? `[${citeNumbers.get(key)}]` : '';
      return `  \\bibitem${label}{${key}} ${text}`;
    };
    const name = l.head >= 0 ? `\\renewcommand{\\${chapters ? 'bibname' : 'refname'}}{${inline(doc.blocks[l.head].items, l.head).trim()}}` : '';
    const w = (key: string) => written.get(`cite:${key}`)!;
    return [...(name ? [name] : []), '\\begin{thebibliography}{99}', ...keys.map((k) => item(k, inline(doc.blocks[w(k).b].items.slice(w(k).from), w(k).b, w(k).from).trim())), '\\end{thebibliography}\n'];
  };
  doc.blocks.forEach((blk, b) => {
    const run = sourceRuns.find((l) => l.from === b);
    if (run) {
      closeLists();
      setRegion(null);
      out.push(...bibliography(run));
    }
    if (defBlocks.has(b) || listHeads.has(b)) return;
    const box = blk.box;
    // right to left: a run of such paragraphs in its language's environment, switched only where
    // no list or box goes on (closing a list first for a paragraph after it); tables and code
    // always left to right
    const inBox = !!box && doc.blocks[b - 1]?.box?.id === box.id, item = blk.kind === 'li' || blk.kind === 'ol';
    if (!inBox && !(item && lists.length)) {
      const lang = RUNS.has(blk.kind) ? (dirs[b] === 'rtl' ? langs[b] : null) : blk.kind === 'tr' || blk.kind === 'code' || blk.kind === 'fence' ? null : region;
      if (lang !== region) closeLists(), setRegion(lang);
    }
    // (a box opens on its first line, after any list before it; see emit)
    if (box && doc.blocks[b - 1]?.box?.id !== box.id) closeLists(), boxes.add(box.k);
    if (box && doc.blocks[b - 1]?.box?.id !== box.id && (blk.kind === 'img' || blk.kind === 'diagram' || blk.kind === 'tr' || blk.kind === 'fence' || blk.kind === 'code' || blk.kind === 'li' || blk.kind === 'ol'))
      out.push(...openBox(box, givenNumber(blk))), (blk = { ...blk, box: undefined });
    emit(blk, b);
    if (box && doc.blocks[b + 1]?.box?.id !== box.id) closeLists(), out.push(closeBox(box));
  });
  closeLists();
  setRegion(null);
  if (multi) out.push('\\end{multicols}');
  if (!started) out.push(...startLines);

  if (refs) need.add('amsmath');
  if ([...boxes].some((k) => k !== 'quote' && k !== 'abstract')) need.add('amsthm');
  // the note's setup: its class, paper, title, header and footer, spacing
  const setupLines: string[] = [];
  if (paged || c.latexClass !== 'article' || titled) {
    const opts: string[] = [];
    if (paged && c.latexClass !== 'IEEEtran') opts.push(`${Math.max(10, Math.min(12, Math.round(c.fontSize * 0.75)))}pt`);
    if (paged && pg.columns === 2 && c.latexClass !== 'IEEEtran') opts.push('twocolumn');
    if (paged && pg.columns === 1 && c.latexClass === 'IEEEtran') opts.push('onecolumn');
    if (pg.titleBlock === 'page' && paged) opts.push('titlepage');
    setupLines.push(`\\documentclass${opts.length ? `[${opts.join(', ')}]` : ''}{${c.latexClass}}`);
    if (paged) {
      const m = pg.margins;
      setupLines.push(`\\usepackage[${GEOMETRY_PAPER[pg.size as Paper] ?? 'a4paper'}, top=${m.top}in, right=${m.right}in, bottom=${m.bottom}in, left=${m.left}in${pg.landscape ? ', landscape' : ''}]{geometry}`);
      if (c.lineHeight >= 1.9) setupLines.push('\\usepackage{setspace}', '\\doublespacing');
      else if (c.lineHeight >= 1.45 && c.lineHeight < 1.7) setupLines.push('\\usepackage{setspace}', '\\onehalfspacing');
      if (!pg.indent) setupLines.push('\\setlength{\\parindent}{0pt}', '\\setlength{\\parskip}{0.5em}');
      if (multi) setupLines.push('\\usepackage{multicol}');
    }
    if (fancy) {
      // a header's fields as LaTeX: {page} \thepage, {pages} the last page's, {section} the running heading
      const d = c.details;
      const field = (t: string) =>
        escText(t).replace(/\\\{\s*(\w+)\s*\\\}/g, (all, k: string) =>
          ({ page: '\\thepage', pages: '\\pageref{LastPage}', title: titleTex || '', author: escText(d.author), course: escText(d.course), instructor: escText(d.instructor), date: escText(d.date) || '\\today', today: '\\today', section: '\\nxsec', subsection: '\\nxsubsec', subsubsection: '\\nxsubsubsec' })[k.toLowerCase()] ?? all,
        );
      setupLines.push('\\usepackage{fancyhdr}', '\\pagestyle{fancy}', '\\fancyhf{}', '\\renewcommand{\\headrulewidth}{0pt}');
      if (marksHeadings)
        // (the last heading on the page or before it, as notex shows it: e-TeX's marks, a class of notex's own)
        setupLines.push(
          '\\newcommand{\\nxmark}[3]{\\marks42{\\unexpanded{{#1}{#2}{#3}}}}',
          '\\def\\nxpickA#1#2#3#4\\nxend{#1}\\def\\nxpickB#1#2#3#4\\nxend{#2}\\def\\nxpickC#1#2#3#4\\nxend{#3}',
          '\\newcommand{\\nxsec}{\\expandafter\\nxpickA\\botmarks42{}{}{}\\nxend}',
          '\\newcommand{\\nxsubsec}{\\expandafter\\nxpickB\\botmarks42{}{}{}\\nxend}',
          '\\newcommand{\\nxsubsubsec}{\\expandafter\\nxpickC\\botmarks42{}{}{}\\nxend}',
        );
      // runs of pages with their own: which run a page is in (0 none), the first that has it
      const letter = (i: number) => String.fromCharCode(65 + i);
      const at = (k: number) => k + (Number.isFinite(pg.numberFrom) ? pg.numberFrom : 1) - 1;
      if (pageRuns.length) {
        setupLines.push(`\\newcommand{\\nxrun${letter(pageRuns.length)}}{0}`);
        for (let i = pageRuns.length - 1; i >= 0; i--) {
          const r = pageRuns[i], next = `\\nxrun${letter(i + 1)}`;
          setupLines.push(`\\newcommand{\\nxrun${letter(i)}}{\\ifnum\\value{page}<${at(r.from)} ${next}\\else${r.to ? `\\ifnum\\value{page}>${at(r.to)} ${next}\\else ${i + 1}\\fi` : ` ${i + 1}`}\\fi}`);
        }
      }
      const sides = { left: 'L', center: 'C', right: 'R' } as const;
      for (const [k, s] of Object.entries(sides)) {
        const part = k as keyof typeof sides;
        for (const [hf, cmd] of [['header', 'fancyhead'], ['footer', 'fancyfoot']] as const) {
          const own = String(pg[hf][part] ?? ''), inRuns = pageRuns.map((r) => String(r[hf][part] ?? ''));
          if (!own && !inRuns.some(Boolean)) continue;
          setupLines.push(`\\${cmd}[${s}]{${pageRuns.length ? `\\ifcase\\nxrunA\\relax ${field(own)}${inRuns.map((t) => `\\or ${field(t)}`).join('')}\\fi` : field(own)}}`);
        }
      }
      if ([...heads, ...runHeads].some((h) => /\{\s*pages\s*\}/.test(h))) setupLines.push('\\usepackage{lastpage}');
    } else if (paged && !heads.some(Boolean)) setupLines.push('\\pagestyle{empty}');
    if (titled) {
      const d = c.details, under = titleDetailsOf(pg);
      const who = under.filter((k) => k !== 'date').map((k) => escText(d[k].trim())).filter(Boolean).join(' \\\\ ');
      setupLines.push(`\\title{${titleTex}}`, `\\author{${who}}`, `\\date{${under.includes('date') ? escText(d.date.trim()) : ''}}`);
    }
  }
  // the room round headings and between paragraphs, as the spacing settings have it (titlesec's,
  // each heading's own room where only the other is set; \parskip, above and below together)
  const levels: Record<'h1' | 'h2' | 'h3', string> = chapters ? { h1: 'chapter', h2: 'section', h3: 'subsection' } : { h1: 'section', h2: 'subsection', h3: 'subsubsection' };
  const usual: Record<string, [string, string]> = { chapter: ['50pt', '40pt'], section: ['3.5ex plus 1ex minus .2ex', '2.3ex plus .2ex'], subsection: ['3.25ex plus 1ex minus .2ex', '1.5ex plus .2ex'], subsubsection: ['3.25ex plus 1ex minus .2ex', '1.5ex plus .2ex'] };
  const spaced = (['h1', 'h2', 'h3'] as const).flatMap((k) => {
    const sp = spaceOf(c.spacing?.[k]), cmd = levels[k];
    return sp ? [`\\titlespacing*{\\${cmd}}{0pt}{${sp.before !== undefined ? `${sp.before}\\baselineskip` : usual[cmd][0]}}{${sp.after !== undefined ? `${sp.after}\\baselineskip` : usual[cmd][1]}}`] : [];
  });
  if (spaced.length) setupLines.push('\\usepackage{titlesec}', ...spaced);
  const between = spaceOf(c.spacing?.p);
  if (between) setupLines.push(`\\setlength{\\parskip}{${(between.before ?? 0) + (between.after ?? 0)}\\baselineskip}`);
  if (byAuthor && [...written.keys()].some((k) => k.startsWith('cite:'))) setupLines.push('\\usepackage[authoryear]{natbib}');
  // (what the formulas, prose symbols and diagrams' labels use, by name)
  for (const p of packagesFor(out.join('\n'))) need.add(p);
  // (hyperref last, as it asks to be)
  const pre = [...setupLines, ...[...need].sort((x, y) => +(x === 'hyperref') - +(y === 'hyperref')).map((p) => (p === 'tikz' && tikzLibs.size ? `${PKG.tikz} \\usetikzlibrary{${[...tikzLibs].join(',')}}` : PKG[p]))];
  // (right-to-left text: polyglossia, last, as the bidi package it loads must be; fonts TeX Live
  // has for its scripts, GNU FreeSerif's Hebrew and Amiri's Arabic)
  if (rtlLangs.size)
    pre.push('\\usepackage{fontspec}', '\\usepackage{polyglossia}', '\\setdefaultlanguage{english}', ...[...rtlLangs].sort().flatMap((l) => [`\\setotherlanguage{${l}}`, `\\newfontfamily\\${l}font[Script=${l === 'hebrew' ? 'Hebrew' : 'Arabic'}]{${l === 'hebrew' ? 'FreeSerif.otf' : 'Amiri'}}`]));
  // the boxes' environments (theorems… examples numbered together, problems and exercises each
  // by themselves)
  const thm = [...boxes].filter((k) => NUMBERED_BOX.has(k) || k === 'remark' || ANSWER_BOX.has(k));
  const shared = thm.some((k) => NUMBERED_BOX.has(k) && !OWN_COUNT.has(k));
  const own = thm.filter((k) => OWN_COUNT.has(k));
  if (thm.length) {
    const section = within ? '[section]' : '';
    const def = (k: BoxKind) =>
      k === 'remark' || ANSWER_BOX.has(k) ? `\\newtheorem*{${k}}{${BOX_NAME[k]}}` : k === 'theorem' || OWN_COUNT.has(k) ? `\\newtheorem{${k}}{${BOX_NAME[k]}}${section}` : `\\newtheorem{${k}}[theorem]{${BOX_NAME[k]}}`;
    const plain = thm.filter((k) => ['lemma', 'proposition', 'corollary'].includes(k));
    const defs = thm.filter((k) => k === 'definition' || k === 'example' || OWN_COUNT.has(k));
    if (shared) pre.push(def('theorem'), ...plain.map((k) => def(k)));
    if (defs.length) pre.push('\\theoremstyle{definition}', ...defs.map((k) => def(k)));
    const remarks = thm.filter((k) => k === 'remark' || ANSWER_BOX.has(k));
    if (remarks.length) pre.push('\\theoremstyle{remark}', ...remarks.map((k) => def(k)));
    const hints = remarks.includes('hint'), sols = remarks.includes('solution');
    if (hints) pre.push('\\newif\\ifhints \\hintstrue % (\\hintsfalse leaves the hints out)');
    if (sols) pre.push('\\newif\\ifsolutions \\solutionstrue % (\\solutionsfalse leaves the solutions out)');
  }
  // numbered within headings: counted again from each section, plain before the first (as in the note)
  const plainFirst = (c: string) => `\\renewcommand{\\the${c}}{\\ifnum\\value{section}>0 \\thesection.\\fi\\arabic{${c}}}`;
  if (within) {
    if (eqs) pre.push('\\counterwithin*{equation}{section}', plainFirst('equation'));
    if (shared) pre.push(plainFirst('theorem'));
    pre.push(...own.map(plainFirst));
  }
  if (subFirst) pre.push(plainFirst('subsection'));
  // what goes before and after theorems' numbers (a prime as one, in math)
  const affix = (s: string) => [...s].map((ch) => (ch === '′' ? "\\ensuremath{'}" : texChar(ch))).join('');
  const [tp, ts] = [affix(c.theorems?.prefix ?? ''), affix(c.theorems?.suffix ?? '')];
  if ((tp || ts) && thm.length)
    for (const k of [...(shared ? ['theorem'] : []), ...own]) pre.push(`\\renewcommand{\\the${k}}{${tp}${within ? '\\ifnum\\value{section}>0 \\thesection.\\fi' : ''}\\arabic{${k}}${ts}}`);
  const notes: string[] = [];
  if (rtlLangs.size) notes.push('% (right-to-left text: compile with XeLaTeX)');
  if (names.size) notes.push('% (drawings use tikzmark: compile twice)');
  if (images) notes.push(`% ${images} image(s): save them from the note as image1, image2, …`);
  if (doc.ink?.length) notes.push(`% ${doc.ink.length} drawing(s) on the note itself are not exported (diagrams are)`);
  if (skipped) notes.push(`% ${skipped} drawing(s) could not be exported (they span several paragraphs or overlap other drawings)`);
  // a document of its own, to compile as it is (a .tex file); else what goes in one, with what
  // its preamble needs in comments (copied, to paste into a document of your own)
  if (whole) {
    const cls = pre.some((l) => l.startsWith('\\documentclass')) ? [] : ['\\documentclass{article}'];
    return [...cls, ...pre, ...notes, '', '\\begin{document}', '', ...out, '\\end{document}', ''].join('\n');
  }
  const head = [...(pre.length ? ['% preamble:', ...pre.map((l) => `%   ${l}`)] : []), ...notes];
  return [...head, ...(head.length ? [''] : []), ...out].join('\n');
}

function arrowCmd(a: Arrow, from: string, to: string): string {
  const tip = a.head === 'both' ? '<->' : a.head === 'none' ? '-' : '->';
  const style = `${tip}${a.dash ? ', dashed' : ''}${tikzColor(a.color)}`;
  // A quadratic curve with control offset bend*len leaves its ends at atan(2*bend).
  const deg = Math.round((Math.atan(2 * Math.abs(a.bend)) * 180) / Math.PI);
  // pulled along the arrow too: leave and arrive at the curve's own angles (relative to the chord)
  const skew = a.skew ?? 0;
  const ang = (y: number, x: number) => Math.round((Math.atan2(y, x) * 180) / Math.PI);
  const path = skew
    ? `to[out=${ang(a.bend, 0.5 + skew)}, in=${ang(a.bend, skew - 0.5)}, relative]`
    : deg < 2 ? '--' : `to[bend ${a.bend > 0 ? 'left' : 'right'}=${deg}]`;
  const label = a.label ? ` node[midway, above, font=\\scriptsize] {${escText(a.label)}}` : '';
  const boxes = a.boxed ? [from, to].map((n) => `\\node[draw, dashed, rounded corners=2pt, inner sep=1pt, fit=(${n})] {};`).join(' ') + ' ' : '';
  return `${boxes}\\draw[${style}] (${from}) ${path}${label} (${to});`;
}

/** A cell's line down its side as a tabular's column spec has it: |, || (double), or none. */
const texMark = (e: Edge | undefined) => (!e || e === 'none' ? '' : e === 'double' ? '||' : '|');

/**
 * A table as LaTeX lays it out: its grid; each cell's own look; the lines down between columns
 * (`spec[k]` before column k, the last after the last column) where every row has the same
 * there, else none (a cell with others: a \multicolumn of its own); and the lines across under
 * row i (-1: over the first), as \hline, \cline or \hhline. The header has a line under it
 * unless it's set to none; elsewhere only the lines set are drawn, as LaTeX's tables usually are.
 */
function texTable(blocks: Block[], head: number, need: Set<string>) {
  const g = tableGrid(blocks, head);
  const look = ([oi, oc]: [number, number]) => blocks[g.rows[oi]]?.cells?.[oc] ?? undefined;
  const spec = Array.from({ length: g.cols + 1 }, (_, k) => {
    const marks = g.rows.flatMap((_, i) => {
      if (k === 0) return [texMark(look(g.owner[i][0])?.l)];
      const a = g.owner[i][k - 1], z = g.owner[i][k];
      return z && a[0] === z[0] && a[1] === z[1] ? [] : [texMark(look(a)?.r)];
    });
    return marks.length && marks.every((x) => x === marks[0]) ? marks[0] : '';
  });
  const hline = (i: number) => {
    const edges = Array.from({ length: g.cols }, (_, k): Edge => {
      const a = i >= 0 ? g.owner[i][k] : null, z = i + 1 < g.rows.length ? g.owner[i + 1][k] : null;
      if (a && z && a[0] === z[0] && a[1] === z[1]) return 'none';
      return (a ? look(a)?.b : undefined) ?? (z ? look(z)?.t : undefined) ?? (i === 0 ? 'thin' : 'none');
    });
    const ch = edges.map((e) => (e === 'none' ? '~' : e === 'double' ? '=' : '-'));
    if (ch.every((x) => x === '~')) return '';
    if (ch.every((x) => x === '-')) return edges.every((e) => e === 'thick') ? ' \\noalign{\\hrule height 0.8pt}' : ' \\hline';
    if (ch.every((x) => x === '=')) return ' \\hline\\hline';
    if (!ch.includes('=')) {
      let out = '';
      for (let k = 0; k < ch.length; k++) {
        if (ch[k] !== '-') continue;
        let z = k;
        while (ch[z + 1] === '-') z++;
        out += ` \\cline{${k + 1}-${z + 1}}`;
        k = z;
      }
      return out;
    }
    need.add('hhline');
    return ` \\hhline{${ch.join('')}}`;
  };
  return { g, look, spec, hline };
}
