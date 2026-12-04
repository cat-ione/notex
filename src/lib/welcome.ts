// The welcome note: what notex does, most eye-catching first, as a note to play with.

import { withMarkdown } from './format';
import { isDesktop } from './files';
import { parseLatex } from './math/parse';
import { boxShape, inkShape, lineShape, type Shape } from './sketch/shapes';
import { block, chars, math, uid, type Arrow, type Block, type BlockKind, type BoxKind, type Doc, type Id, type Item, type Mark, type MarkKind, type MathItem, type MNode, type MRow } from './model';

/** A formula from LaTeX. */
const M = (tex: string, display = false) => math(parseLatex(tex).row, display);

/** A block of text and formulas. */
const T = (parts: (string | MathItem)[], kind: BlockKind = 'p', indent = 0): Block => {
  const b = block(parts.flatMap((p): Item[] => (typeof p === 'string' ? chars(p) : [p])), kind);
  if (indent) b.indent = indent;
  return b;
};
const P = (s: string, kind: BlockKind = 'p', indent = 0) => T([s], kind, indent);

/** The id of the `n`th node in a formula (depth first) that `hit` accepts. */
function node(m: MathItem, hit: (n: MNode) => boolean, n = 0): Id {
  const found: Id[] = [];
  const walk = (row: MRow) => {
    for (const x of row) {
      if (hit(x)) found.push(x.id);
      if (x.k === 'cmd') x.slots.forEach(walk);
    }
  };
  walk(m.root);
  if (!found[n]) throw new Error('welcome note: no such node');
  return found[n];
}
const symbol = (m: MathItem, v: string, n = 0) => node(m, (x) => x.k === 'sym' && x.v === v, n);
const command = (m: MathItem, name: string, n = 0) => node(m, (x) => x.k === 'cmd' && x.name === name, n);

/** The ids of the characters of `text` in a block (its `n`th occurrence). */
function word(b: Block, text: string, n = 0): Id[] {
  const s = b.items.map((i) => (i.t === 'c' ? i.ch : '￼')).join('');
  let at = -1;
  for (let k = 0; k <= n; k++) at = s.indexOf(text, at + 1);
  if (at < 0) throw new Error(`welcome note: no "${text}"`);
  return b.items.slice(at, at + text.length).map((i) => i.id);
}

const arrow = (from: Id[], to: Id[], o: Partial<Arrow> = {}): Arrow => ({ id: uid(), from, to, bend: 0.4, head: 'end', dash: false, boxed: false, label: '', ...o });
const mark = (kind: MarkKind, at: Id[], o: Partial<Mark> = {}): Mark => ({ id: uid(), kind, at, dash: false, label: '', ...o });

export function welcomeDoc(): Doc {
  const arrows: Arrow[] = [];
  const marks: Mark[] = [];

  // ── drawings ──
  const euler = M('e^{i\\pi}+1=0', true);
  const eulerIntro = P('Euler’s identity, where a turn round the circle meets arithmetic:');
  marks.push(mark('circle', [symbol(euler, 'e'), command(euler, 'sup')], { color: 'red' }));
  marks.push(mark('circle', [symbol(euler, '1')], { color: 'purple' }));
  marks.push(mark('circle', [symbol(euler, '0')], { color: 'green' }));
  arrows.push(arrow(word(eulerIntro, 'a turn round the circle'), [symbol(euler, 'e')], { bend: -0.3, dash: true, color: 'blue', label: 'half a turn' }));
  const eulerAfter = P('Each circle is drawn on part of the formula, and the arrow starts at words. Edit them and the drawings follow.');

  const density = M('f(x)=\\frac{1}{\\sqrt{2\\pi}}e^{-x^2/2}');
  const normal = T(['The standard normal density is ', density, ' and it is normalized:']);
  const total = M('\\int_{-\\infty}^{\\infty} f(x)\\,dx = 1', true);
  arrows.push(arrow([command(density, 'frac')], word(normal, 'normalized'), { bend: 0.45, dash: true, label: 'makes total mass 1' }));
  marks.push(mark('highlight', [command(density, 'sup')], { color: 'green' }));
  marks.push(mark('brace', [total.id], { color: 'blue', label: 'total probability' }));

  const quadratic = M('x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}', true);
  const quadIntro = P('The roots of a quadratic, and what decides how many there are:');
  marks.push(mark('box', [command(quadratic, 'sqrt')], { dash: true, color: 'purple', label: 'the discriminant' }));
  marks.push(mark('underline', word(quadIntro, 'how many'), { color: 'purple' }));

  const square = M('(a+b)^2=a^2+b^2');
  const slip = T(['A classic slip: ', square, ' (the middle term is missing).']);
  const eq = square.root.findIndex((x) => x.k === 'sym' && x.v === '=');
  marks.push(mark('strike', square.root.slice(eq).map((x) => x.id), { color: 'red', label: '+2ab' }));

  const how = P('Hold Alt and drag from one thing to another to draw an arrow; Alt+Shift+drag draws a shape (a box at first, then the shape you drew most recently). Click a drawing (a highlight by its edge) to change it, and drag its ends to cover more or less. C changes the colour, D adds dashes, and L adds a note. Drawings stay on what they point at while you edit.');
  marks.push(mark('highlight', word(how, 'stay on what they point at'), { color: 'blue' }));

  // ── a diagram ──
  const A = boxShape('rect', { x: 16, y: 34, w: 200, h: 56 }, { label: 'f continuous on $[a,b]$' });
  const B = boxShape('diamond', { x: 268, y: 14, w: 176, h: 96 }, { label: '$f(a)f(b)<0$ ?' });
  const R = boxShape('rect', { x: 496, y: 34, w: 168, h: 56 }, { label: 'a root in $(a,b)$', color: 'green' });
  // a hand-drawn graph crossing the axis, as a pen would draw it
  const curve: number[] = [];
  for (let i = 0; i <= 48; i++) {
    const t = i / 48;
    curve.push(Math.round(60 + t * 560), Math.round(222 - 52 * Math.sin(t * 3.4 - 0.9) - 10 * t), Math.round((0.35 + 0.6 * Math.sin(t * Math.PI)) * 100) / 100);
  }
  const shapes: Shape[] = [
    A, B, R,
    lineShape({ x: 0, y: 0, to: A.id }, { x: 0, y: 0, to: B.id }, 'end'),
    lineShape({ x: 0, y: 0, to: B.id }, { x: 0, y: 0, to: R.id }, 'end', { color: 'green' }),
    boxShape('text', { x: 452, y: 36, w: 30, h: 20 }, { label: 'yes', color: 'green' }),
    lineShape({ x: 40, y: 230 }, { x: 650, y: 230 }, 'end', { width: 1 }),
    inkShape(curve, true, { color: 'blue' }),
    boxShape('text', { x: 604, y: 150, w: 24, h: 22 }, { label: '$f$', color: 'blue' }),
  ];
  const diagram = Object.assign(block(chars('A diagram, drawn with the mouse, the keyboard or a pen'), 'diagram'), { w: 680, h: 300, shapes });

  // ── lines joined where they meet ──
  const P1 = { x: 230, y: 130 }, P2 = { x: 450, y: 130 }, P3 = { x: 300, y: 24 };
  const base = lineShape({ ...P1 }, { ...P2 }, 'none');
  const joined = Object.assign(block(chars('Lines snap together. Drag a corner of the triangle and both sides follow, and the height stays on the base'), 'diagram'), {
    w: 680,
    h: 160,
    shapes: [
      base,
      lineShape({ ...P2 }, { ...P3 }, 'none'),
      lineShape({ ...P3 }, { ...P1 }, 'none'),
      // (its foot on the base, wherever the base goes)
      lineShape({ ...P3 }, { x: P3.x, y: P1.y, to: base.id, t: (P3.x - P1.x) / (P2.x - P1.x) }, 'none', { dash: true, color: 'blue' }),
      boxShape('text', { x: P3.x + 6, y: 82, w: 20, h: 22 }, { label: '$h$', color: 'blue' }),
    ] as Shape[],
  });

  // ── a graph ──
  const graph = Object.assign(block(chars('\\graph: plots functions and equations. Double-click a graph to edit it. Pinch it with two fingers, or pick zoom from the ring menu, to zoom it; what you drew on it moves along'), 'diagram'), {
    w: 680,
    h: 230,
    shapes: [boxShape('plot', { x: 80, y: 12, w: 520, h: 206 }, { label: '$y=\\sin x$\n$y=\\sin x+\\frac{\\sin 3x}{3}+\\frac{\\sin 5x}{5}$\n$x:-2\\pi ..2\\pi $' })],
  });
  const graph3d = Object.assign(block(chars('With z in it, a graph is 3D. Select it, then drag inside it to turn it and scroll to zoom'), 'diagram'), {
    w: 680,
    h: 300,
    shapes: [
      boxShape('plot', { x: 14, y: 12, w: 360, h: 276 }, { label: '$z=\\sin x\\cos y$\n$x:-\\pi ..\\pi $', view: [-50, 30] }),
      boxShape('plot', { x: 386, y: 12, w: 280, h: 276 }, { label: '$x^{2}+y^{2}+z^{2}=1$', view: [-50, 24] }),
    ],
  });
  const graphMore = Object.assign(block(chars('Inequalities are shaded, and sums, integrals and derivatives are calculated'), 'diagram'), {
    w: 680,
    h: 230,
    shapes: [
      // (x and y to the same scale: the disc round)
      boxShape('plot', { x: 14, y: 12, w: 220, h: 206 }, { label: '$x^{2}+y^{2}\\le 4$\n$y<x$\n$x:-3..3$\n$y:-2.8..2.8$' }),
      boxShape('plot', { x: 250, y: 12, w: 416, h: 206 }, { label: '$y=\\int_{0}^{x}e^{-t^{2}}dt$\n$y=\\frac{d}{dx}e^{-x^{2}}$\n$x:-3..3$' }),
    ],
  });

  const graphCurves = Object.assign(block(chars('Parametric curves like (sin 3t, sin 2t), and polar curves like r = cos 3θ'), 'diagram'), {
    w: 680,
    h: 230,
    shapes: [
      boxShape('plot', { x: 14, y: 12, w: 320, h: 206 }, { label: '$\\left(\\sin 3t,\\sin 2t\\right)$' }),
      boxShape('plot', { x: 346, y: 12, w: 320, h: 206 }, { label: '$r=\\cos 3\\theta $\n$r=1+\\cos \\theta $' }),
    ],
  });

  const graphLetters = Object.assign(block(chars('An unknown letter gets a slider; (1, a) is a point and (y, -x) is a vector field'), 'diagram'), {
    w: 680,
    h: 252,
    shapes: [
      boxShape('plot', { x: 14, y: 12, w: 360, h: 228 }, { label: '$y=a\\sin \\left(bx\\right)$\n$\\left(1,a\\right)$\n$a:0..3$', params: { a: 1.5, b: 2 } }),
      boxShape('plot', { x: 386, y: 12, w: 280, h: 228 }, { label: '$\\left(y,-x\\right)$\n$x:-2..2$\n$y:-2..2$' }),
    ],
  });

  // ── structure: boxes, a numbered formula and a reference to it, boxes to tick ──
  const inBox = (k: BoxKind, ...bs: Block[]) => {
    const id = uid();
    for (const b of bs) b.box = { k, id };
    return bs;
  };
  const parseval = Object.assign(M('\\frac{1}{2\\pi}\\int_{-\\pi}^{\\pi}|f|^2 = \\sum_{n\\in\\mathbb{Z}}|\\hat f(n)|^2', true), { num: true as const });
  const ref = math([{ k: 'sym', id: uid(), v: '(1)', ref: parseval.id }]);
  const done = Object.assign(P('read chapter 3', 'li'), { check: true });
  const todo = Object.assign(P('exercises 4 to 7, for [[Problem set 2]]', 'li'), { check: false });

  // ── math ──
  const intro = P('Math notes at lecture speed. This note is yours to play with: click anywhere, type, draw. F1 lists every key.');

  const doc: Doc = {
    blocks: [
      P('notex', 'h1'),
      intro,
      P('Draw on your math', 'h2'),
      eulerIntro,
      T([euler]),
      eulerAfter,
      normal,
      T([total]),
      quadIntro,
      T([quadratic]),
      slip,
      how,

      P('Diagrams, and the pen', 'h2'),
      P('\\diagram makes one: boxes, ellipses and diamonds with $math$ in their labels, arrows between them, and the pen. Ctrl+arrow on a box adds a connected box.'),
      diagram,
      joined,
      P('A line’s end snaps onto another line’s end, onto a line, or onto a box, and a box you move snaps to the corners of others. Lines that meet stay joined: drag the point where they meet, or one of the lines, and the others follow. Hold Ctrl while dragging to put something exactly where you want it, or press S to turn snapping off (on a tablet, use snap to shapes in the ring menu).'),
      P('Ctrl+Shift+D draws in a diagram, or anywhere on the note, and the drawing stays with the line under it. A pen just draws, and its eraser end erases (or scribble back and forth over a stroke to erase it); once a pen has been used, a finger scrolls instead.'),
      P('On a tablet, tap the pen’s side button or hold a finger still to open a ring of tools (on a selection, it shows actions for it; choose its tools in settings). Tap the pen’s eraser button in the air to go back to the pen, or twice to undo. Drag with the side button to lasso. Tap with two fingers to undo and three to redo, and pinch to zoom. Tap the text to bring up the touch keyboard.'),
      graph,
      graph3d,
      graphMore,
      graphCurves,
      graphLetters,
      P('Select a graph to mark where its curves cross the axes and where they turn. Drag inside it to pan, and scroll to zoom. A graph can use values the note defines, like a = 2.'),

      P('Theorems, proofs and lists to tick', 'h2'),
      ...inBox('definition', T(['The Fourier coefficients of ', M('f'), ' are ', M('\\hat f(n)=\\frac{1}{2\\pi}\\int_{-\\pi}^{\\pi} f(x)e^{-inx}\\,dx'), '.'])),
      ...inBox('theorem', P('(Parseval) For square-integrable f,'), T([parseval])),
      ...inBox('proof', T(['The exponentials are orthonormal, so both sides of ', ref, ' are the length of f squared.'])),
      ...inBox('problem', T(['(3) Find the Fourier coefficients of ', M('f(x)=x'), ' on ', M('[-\\pi,\\pi]'), '.'])),
      P('\\theorem, \\definition, \\proof… put a line in a box, numbered as in a book; \\problem and \\exercise are numbered separately, and starting one with (3) uses the number from the book. Enter adds a line to a box, Enter on an empty line leaves it, and > makes a quote. \\ref references a box or a numbered formula (\\number), and the number stays up to date; \\numberwithin restarts numbering at each # heading, like (2.5) and Theorem 2.3, for a long note, and \\numberheadings numbers the headings (a heading ending in {-} is skipped).'),
      done,
      todo,
      P('[ ] makes a checkbox, and Ctrl+Enter ticks it. [[A note]] links to another note (typing [[ lists your notes, and \\backlinks the notes that link here), and an https:// address links itself: Ctrl+click opens either. `[^1]` is a footnote and `[@rudin]` a citation: a line starting `[^1]:` or `[@rudin]:` says what it is, and citations are numbered as they come. `[@rudin, p. 12]` gives a page, and `[@a; @b]` cites two. \\importbib reads a .bib file, and then typing [@ lists its sources: picking one writes it out under References. Ctrl+. folds the section under a heading, Ctrl+Shift+O shows the outline, and Ctrl+H finds and replaces.'),

      P('Type math the way you say it', 'h2'),
      P('$ starts a formula and $$ a centred one; $, → or Esc goes back to text. While typing:'),
      T(['`a/b` gives ', M('\\frac{a}{b}'), ', `x^2` gives ', M('x^2'), ', `x_1` gives ', M('x_1'), ' and `e^(-x^2/2)` gives ', M('e^{-x^2/2}')], 'li'),
      T(['`\\int_0^1 f(x) dx` gives ', M('\\int_0^1 f(x)\\,dx'), ' and `\\sum_(n=1)^\\infty 1/n^2` gives ', M('\\sum_{n=1}^{\\infty}\\frac{1}{n^2}=\\frac{\\pi^2}{6}')], 'li'),
      T(['Any LaTeX command by name: `\\alpha` ', M('\\alpha'), ', `\\sqrt` ', M('\\sqrt{x}'), ', `\\in` ', M('\\in'), ', `\\to` ', M('\\to'), ', and `->` ', M('\\to'), ' or `<=` ', M('\\le'), ' as you type them'], 'li'),
      P('Backspace right after any of these puts back just what you typed: a/ stays a slash, and $ a dollar sign.', 'li'),
      T(['`\\dsum`, `\\dint`, `\\dlim`… make an operator big in a sentence, limits under and over: ', M('\\displaystyle\\sum_{k=0}^{n}\\binom{n}{k}=2^n')], 'li'),
      T(['Matrices: `\\pmatrix` (or any size, as `\\pmatrix2x3`), then & for a new column and Enter for a new row: ', M('\\begin{pmatrix}a & b\\\\ c & d\\end{pmatrix}')], 'li'),
      P('Click into any cell; \\addrow, \\deleterow, \\addcolumn, \\deletecolumn or a right-click change its rows and columns, and Backspace in an empty row or column takes it away. \\transpose swaps rows and columns, and \\brackets, \\bars… change its brackets.', 'li', 1),
      T(['`\\aligned` puts equations in columns, and `\\array` lines up each column as you choose (\\alignleft, \\aligncenter or \\alignright in it): ', M('\\begin{array}{lcr}\\max & x+y & \\\\ \\text{s.t.} & x\\le 1 & \\forall x\\end{array}')], 'li'),
      P('The \\ commands also find symbols by meaning: \\union finds ∪, and \\integral finds ∫.', 'li'),
      P('Space or Tab moves to the next box. Brackets close themselves, typing ( before an unmatched ) pairs them, and backspace or delete removes one bracket at a time.', 'li'),
      P('In a sentence, x^2 or a_n turns into math automatically, with no $ needed.', 'li'),

      P('Write notes, not markup', 'h2'),
      P('Markdown works as in Obsidian: **bold**, *italic* and `code`, with Ctrl+B, Ctrl+I and Ctrl+E too. The markers hide once the caret moves on, and come back when it’s next to them.'),
      P('Type 1. to start a numbered list', 'ol'),
      P('Tab indents an item, Shift+Tab brings it back', 'ol'),
      P('like this', 'li', 1),
      P('and this', 'li', 2),
      { ...P('Start a line with a) (a) a. i. or (i) for a lettered or Roman-numeral list, handy for a problem’s parts', 'ol', 1), marker: 'a)' },
      { ...P('Enter continues with b), (ii) and so on', 'ol', 1), marker: 'a)' },
      P('- starts a bullet list, # a heading, ``` a code block, coloured by its language:', 'ol'),
      { ...P('def mean(xs):', 'code'), lang: 'py' },
      P('    return sum(xs) / len(xs)', 'code'),
      P('Tables as in markdown (or \\table): Tab goes to the next cell, Enter adds a row, ↓ from the last row leaves it, right-click a cell for rows and columns, and \\deletetable takes it away.'),
      P('| test | the series converges when |'),
      P('| --- | --- |'),
      T(['| ratio | ', M('\\lim_{n\\to\\infty} \\left|\\frac{a_{n+1}}{a_n}\\right| < 1'), ' |']),
      T(['| root | ', M('\\limsup_{n\\to\\infty} \\sqrt[n]{\\left|a_n\\right|} < 1'), ' |']),
      T(['| integral | ', M('\\int_1^\\infty f(x)\\,dx < \\infty'), ' |']),
      P('--- alone on a line is a horizontal line, like this one:'),
      P('---'),

      P('Find your way around', 'h2'),
      P('\\ or Ctrl+K opens the command palette: every command, searchable.', 'li'),
      P('Ctrl+F finds text and math; Alt+↑ and Alt+↓ move a paragraph.', 'li'),
      P('Ctrl+D opens the draw menu. Paste or drop an image to put it in the note.', 'li'),

      P('Make it yours', 'h2'),
      P('Ctrl+, opens settings: themes (midnight, phosphor, paper), text size, page width, and which substitutions happen as you type. Tab switches between three tabs: app settings (bars, pen, substitutions), settings for all notes, and settings for this note, which are saved with it (Delete resets one to match all notes).', 'li'),
      P('Ctrl+Shift+F turns on focus mode, which hides the bars and fades every paragraph except the one you’re typing in. Press it again to turn it off.', 'li'),
      P('Alt+Shift+Z turns on screen reader support: as you type and move, the letter, word or line the caret reaches is read aloud, with formulas in words.', 'li'),
      P('All of it is in a config file you can edit, with your own themes, snippets and CSS.', 'li'),

      P('Keep it and share it', 'h2'),
      ...(isDesktop()
        ? [P('The first Ctrl+S asks for a folder for your notes: every note is a .ntx file in it from then on, saved as you type, and Ctrl+Shift+E shows them as a tree.', 'li')]
        : [
            P('Every note is saved in this browser as you type, and Ctrl+N starts a new one. Ctrl+Shift+E (or ☰ at the toolbar’s left) shows your folders and notes as a tree: “+ folder” there makes a folder, and you can drag a note onto one (or type \\move). Ctrl+O lists your recent notes, and finds any note as you type. Deleted notes stay under “recently deleted”, in the file menu, for 30 days.', 'li'),
            P('The first Ctrl+S asks for a folder on disk for your notes: from then on every note is a .ntx file in it, in folders as in the explorer, and what another program changes there shows up here. The file menu’s “notes folder” picks another and moves them there.', 'li'),
            P('\\importnotes imports notes from a zip, .ntx or .md files.', 'li'),
            P('Once opened, notex works offline, and the browser can install it as an app.', 'li'),
          ]),
      P('\\newlecture and \\newproblemset start a note from a template, with today’s date filled in; \\savetemplate saves this note as a template.', 'li'),
      P('Ctrl+\\ opens another note in a new pane, and \\pdfpane opens a PDF, like a problem set. You can also drag a note from the explorer onto either side of a pane. Ctrl+Shift+\\ opens this note in a second pane, so you can see one part while writing another. Ctrl+Alt+← and → switch panes.', 'li'),
      P('\\loadpdf inserts PDF pages to write on, like lecture slides: draw and highlight on each page, and type your notes under it.', 'li'),
      P('\\history shows past versions of this note, saved every few minutes; pick one to see it, and restore it if you like.', 'li'),
      P('\\savepdf or Ctrl+P saves it as a PDF file, drawings and all; \\pagebreak starts a new page in it.', 'li'),
      P('\\export copies it as LaTeX, drawings included; \\markdown saves it as markdown, and .md and .tex files open as notes.', 'li'),
      P('Press F1 for every shortcut, and type \\welcome to bring this note back.'),
    ],
    arrows,
    marks,
  };
  return withMarkdown(doc);
}
