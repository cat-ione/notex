// The welcome note: a tour of notex for someone opening it the first time, the basics first,
// then each area in turn, as a note to play with.

import { lineIds } from './marks';
import { withMarkdown } from './format';
import { itemsText } from './markdown';
import { inBrowserTab, isDesktop } from './files';
import { touchFirst } from './onboarding';
import { parseLatex } from './math/parse';
import { boxShape, inkShape, lineShape, withMarks, type Shape } from './sketch/shapes';
import { block, chars, math, uid, type Arrow, type Block, type BlockKind, type BoxKind, type Doc, type Id, type Item, type Mark, type MarkKind, type MathItem, type MCmd, type MNode, type MRow } from './model';

/** A formula from LaTeX. */
const M = (tex: string, display = false) => math(parseLatex(tex).row, display);

/** A block of text and formulas. */
const T = (parts: (string | MathItem)[], kind: BlockKind = 'p', indent = 0): Block => {
  const b = block(parts.flatMap((p): Item[] => (typeof p === 'string' ? chars(p) : [p])), kind);
  if (indent) b.indent = indent;
  return b;
};
const P = (s: string, kind: BlockKind = 'p', indent = 0) => T([s], kind, indent);
/** A block with the first time each word comes coloured (`k`) or highlighted in a colour (`hk`). */
const tint = (b: Block, words: [string, { k?: string; hk?: string }][]): Block => {
  const text = b.items.map((it) => (it.t === 'c' ? it.ch : '￼')).join('');
  for (const [w, patch] of words) {
    const at = text.indexOf(w);
    for (let o = at; at >= 0 && o < at + w.length; o++) Object.assign(b.items[o], patch);
  }
  return b;
};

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
  const s = itemsText(b.items);
  let at = -1;
  for (let k = 0; k <= n; k++) at = s.indexOf(text, at + 1);
  if (at < 0) throw new Error(`welcome note: no "${text}"`);
  return b.items.slice(at, at + text.length).map((i) => i.id);
}

const arrow = (from: Id[], to: Id[], o: Partial<Arrow> = {}): Arrow => ({ id: uid(), from, to, bend: 0.4, head: 'end', dash: false, boxed: false, label: '', ...o });
const mark = (kind: MarkKind, at: Id[], o: Partial<Mark> = {}): Mark => ({ id: uid(), kind, at, dash: false, label: '', ...o });

/** The welcome note; `touch`: told for a finger and the toolbar, not keys (a touch screen). */
export function welcomeDoc(touch = touchFirst()): Doc {
  // (a browser's tab keeps ctrl+n for a new window: alt+n there)
  const newKey = inBrowserTab() ? 'Alt+N' : 'Ctrl+N';
  /** What's said with a keyboard, or with a finger. */
  const K = (keys: string, finger: string) => (touch ? finger : keys);
  const arrows: Arrow[] = [];
  const marks: Mark[] = [];

  // ── drawings ──
  const euler = M('e^{i\\pi}+1=0', true);
  const eulerIntro = P('Euler’s identity connects a half turn around the unit circle with basic arithmetic:');
  marks.push(mark('circle', [symbol(euler, 'e'), command(euler, 'sup')], { color: 'red' }));
  marks.push(mark('circle', [symbol(euler, '1')], { color: 'purple' }));
  marks.push(mark('circle', [symbol(euler, '0')], { color: 'green' }));
  arrows.push(arrow(word(eulerIntro, 'a half turn around the unit circle'), [symbol(euler, 'e')], { bend: -0.3, dash: true, color: 'blue', label: 'half a turn' }));
  const eulerAfter = P('Each circle is attached to part of the formula, and the arrow starts at a phrase in the sentence above. Edit either one and the drawings move with it.');

  const density = M('f(x)=\\frac{1}{\\sqrt{2\\pi}}e^{-x^2/2}');
  const normal = T(['The standard normal density is ', density, ' and it is normalised:']);
  const total = M('\\int_{-\\infty}^{\\infty} f(x)\\,dx = 1', true);
  arrows.push(arrow([command(density, 'frac')], word(normal, 'normalised'), { bend: 0.45, dash: true, label: 'makes total mass 1' }));
  marks.push(mark('highlight', [command(density, 'sup')], { color: 'green' }));
  marks.push(mark('brace', [total.id], { color: 'blue', label: 'total probability' }));
  marks.push(mark('note', word(normal, 'standard normal'), { color: 'blue', label: 'mean 0, variance 1' }));

  const quadratic = M('x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}', true);
  const quadIntro = P('The quadratic formula, and the part that decides how many roots there are:');
  marks.push(mark('box', [command(quadratic, 'sqrt')], { dash: true, color: 'purple', label: 'the discriminant' }));
  marks.push(mark('underline', word(quadIntro, 'how many'), { color: 'purple' }));

  const square = M('(a+b)^2=a^2+b^2');
  const slip = T(['A common mistake, ', square, ', with the middle term missing.']);
  const eq = square.root.findIndex((x) => x.k === 'sym' && x.v === '=');
  marks.push(mark('strike', square.root.slice(eq).map((x) => x.id), { color: 'red', label: '+2ab' }));

  const how = P(K(
    'To draw an arrow, hold Alt and drag from one word or symbol to another. Alt+Shift+drag draws a shape, starting with a box and then using whichever shape you drew last. Click a drawing to select it (a highlight is selected by its edge), then drag its ends to change what it covers. Press C to change its colour, D for a dashed line and L to add a label. Drag a label to move it, and it lies over the text; press Alt+R to have the lines make room for it instead. Select several lines and use \\rightbrace or \\leftbrace to put a brace beside them, and \\note to write a note on something without drawing a shape. Drawings stay attached to what they point at as you edit.',
    'To draw an arrow from one word or symbol to another, choose \\arrow in \\ commands in the toolbar, then tap where it starts and where it ends. \\circle, \\box, \\underline and \\highlight work the same way. Tap a drawing to select it (a highlight is selected by its edge) and drag its ends to change what it covers, and the bar over it changes its colour, makes it dashed or adds a label. Drag a label to move it, and it lies over the text; ⇕ in the bar then has the lines make room for it instead. Select several lines and use \\rightbrace or \\leftbrace to put a brace beside them, and \\note to write a note on something without drawing a shape. Drawings stay attached to what they point at as you edit.',
  ));
  marks.push(mark('highlight', word(how, 'stay attached to what they point at'), { color: 'blue' }));

  // a shape round a matrix's column
  const echelon = M('\\begin{pmatrix}1 & 2 & 3\\\\ 0 & 1 & 4\\\\ 0 & 0 & 0\\end{pmatrix}', true);
  const cellsHow = P(K(
    'Shapes go round parts of a matrix too. Alt+Shift+drag from one entry to another takes in the cells between them, and when you choose what to circle, C takes in the column of an entry, R its row and Shift+arrows more cells:',
    'Shapes go round parts of a matrix too. Circle an entry, then drag the end of the circle to another entry to take in the cells between them:',
  ));
  const grid = echelon.root[0] as MCmd;
  marks.push(mark('circle', [2, 5, 8].flatMap((s) => grid.slots[s].map((x) => x.id)), { color: 'green', label: 'no pivot' }));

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
  const diagram = Object.assign(block(chars('A diagram drawn with the mouse, keyboard or pen'), 'diagram'), { w: 680, h: 300, shapes });

  // ── lines joined where they meet ──
  const P1 = { x: 230, y: 130 }, P2 = { x: 450, y: 130 }, P3 = { x: 300, y: 24 };
  const base = lineShape({ ...P1 }, { ...P2 }, 'none');
  const joined = Object.assign(block(chars('Lines snap together. Drag a corner of the triangle and both sides follow, while the height stays on the base'), 'diagram'), {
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

  // ── a line's marks ──
  const at = (x0: number, x1: number) => [{ x: x0, y: 40 }, { x: x1, y: 40 }] as const;
  const lineMarks = 'A line can end in an arrowhead, a filled one, a bar, two bars, a dot, a circle or a cross, and have one in its middle and at each bend.';
  const ends = Object.assign(block(chars(K(`${lineMarks} Select it and press >, < or m, or a comma for the bends. Press - for dashed, then dotted. Drag the middle of a selected line to bend it, or press b for a square corner and shift+b for a curve. Ctrl+G groups what's selected, and x puts a dot where the selected lines cross`, `${lineMarks} Select it and use the buttons in the bar. Drag the middle of a selected line to bend it`)), 'diagram'), {
    w: 680,
    h: 80,
    shapes: [
      withMarks(lineShape(...at(40, 200), 'end'), { a: 'dot', b: 'triangle', mid: null }),
      withMarks(lineShape(...at(260, 420), 'none', { dash: 'dot' }), { a: 'bar', b: 'bar', mid: null }),
      { ...withMarks(lineShape({ x: 480, y: 20 }, { x: 640, y: 60 }, 'none', { color: 'blue' }), { a: 'circle', b: null, mid: 'arrow' }), via: [{ x: 560, y: 20 }, { x: 560, y: 60 }] },
    ] as Shape[],
  });

  // ── more shapes ──
  const more = Object.assign(block(chars(K('Triangles and polygons (n, and n again for a side more; drag a corner to move it), arcs for angles (u, and u again for a pie slice), braces (k), and anything turned with the handle above it', 'Triangles and polygons (the bar’s − and + for their sides, their corners to drag), arcs for angles and pie slices, braces, and anything turned with the handle above it')), 'diagram'), {
    w: 680,
    h: 150,
    shapes: [
      boxShape('polygon', { x: 40, y: 15, w: 100, h: 80 }),
      boxShape('brace', { x: 40, y: 100, w: 100, h: 12 }, { label: '$b$' }),
      { ...boxShape('polygon', { x: 190, y: 15, w: 92, h: 80 }, { color: 'green' }), sides: 6 },
      { ...boxShape('arc', { x: 330, y: 15, w: 80, h: 80 }, { color: 'red', fill: true }), from: 0, to: 60, pie: true },
      { ...boxShape('rect', { x: 470, y: 30, w: 150, h: 50 }, { label: 'turned' }), rot: -12 },
    ] as Shape[],
  });


  // ── lines drawn as waves, springs and rulers; spirals, points, round corners ──
  const formAt = (y: number) => [{ x: 40, y }, { x: 240, y }] as const;
  const forms = Object.assign(block(chars(K('A selected line can be a wave, a zigzag, a spring or a ruler (z). There are spirals (@, and n for a turn more), points marked with a cross or another sign (., and . again for the next), boxes with round corners (r on a selected box), and ctrl on a handle resizes from the middle', 'A selected line can be a wave, a zigzag, a spring or a ruler. There are spirals, points marked with a cross or another sign, and boxes with round corners')), 'diagram'), {
    w: 680,
    h: 170,
    shapes: [
      { ...lineShape(...formAt(20), 'end'), form: 'wave' },
      { ...lineShape(...formAt(55), 'none', { color: 'blue' }), form: 'coil' },
      { ...lineShape(...formAt(90), 'none'), form: 'zigzag' },
      { ...lineShape(...formAt(125), 'none'), form: 'ruler' },
      boxShape('spiral', { x: 300, y: 20, w: 90, h: 90 }, { color: 'green' }),
      ...(['cross', 'dot', 'star'] as const).map((sym, k) => ({ ...boxShape('point', { x: 440 + k * 36, y: 40, w: 10, h: 10 }, { label: k === 0 ? '$P$' : undefined }), ...(k ? { sym } : {}) })),
      { ...boxShape('rect', { x: 440, y: 90, w: 180, h: 44 }, { label: 'round corners' }), round: true },
    ] as Shape[],
  });

  // ── a graph ──
  const graph = Object.assign(block(chars(`\\graph inserts a graph of functions and equations. ${K('Double-click', 'Double-tap')} it to edit. Pinch with two fingers, or choose zoom from the ring menu, to zoom, and anything drawn on it moves along`), 'diagram'), {
    w: 680,
    h: 230,
    shapes: [boxShape('plot', { x: 80, y: 12, w: 520, h: 206 }, { label: '$y=\\sin x$\n$y=\\sin x+\\frac{\\sin 3x}{3}+\\frac{\\sin 5x}{5}$\n$x:-2\\pi ..2\\pi $' })],
  });
  const graph3d = Object.assign(block(chars('Graphs that use z are drawn in 3D. Select one, then drag to rotate it and scroll to zoom. In the graph window, colour it by height, put its contour lines on the floor, look from the front, the side or above, or save it as a web page to turn in any browser'), 'diagram'), {
    w: 680,
    h: 300,
    shapes: [
      { ...boxShape('plot', { x: 14, y: 12, w: 360, h: 276 }, { label: '$z=\\sin x\\cos y$\n$x:-\\pi ..\\pi $', view: [-50, 30] }), colorScale: true, floor: true },
      boxShape('plot', { x: 386, y: 12, w: 280, h: 276 }, { label: '$x^{2}+y^{2}+z^{2}=1$', view: [-50, 24] }),
    ],
  });
  const graphMore = Object.assign(block(chars('Inequalities are shaded, you can plot sums, integrals and derivatives, braces after a curve draw only part of it, a curve’s line can be dashed or dotted, and the axes can have arrows and small ticks (or be a frame)'), 'diagram'), {
    w: 680,
    h: 230,
    shapes: [
      // (x and y to the same scale: the disc round)
      boxShape('plot', { x: 14, y: 12, w: 220, h: 206 }, { label: '$x^{2}+y^{2}\\le 4$\n$y<x$\n$x:-3..3$\n$y:-2.8..2.8$' }),
      { ...boxShape('plot', { x: 250, y: 12, w: 416, h: 206 }, { label: '$y=\\int_{0}^{x}e^{-t^{2}}dt$\n$y=\\frac{d}{dx}e^{-x^{2}}$\n$y=\\frac{x^{2}}{4}\\left\\{0<x<2\\right\\}$\n$x:-3..3$' }), looks: [null, { dash: true }, { width: 3 }], axes: { arrows: true, minor: true } },
    ],
  });

  const graphCurves = Object.assign(block(chars('Parametric curves such as (sin 3t, sin 2t), and polar curves such as r = cos 3θ'), 'diagram'), {
    w: 680,
    h: 230,
    shapes: [
      boxShape('plot', { x: 14, y: 12, w: 320, h: 206 }, { label: '$\\left(\\sin 3t,\\sin 2t\\right)$' }),
      boxShape('plot', { x: 346, y: 12, w: 320, h: 206 }, { label: '$r=\\cos 3\\theta $\n$r=1+\\cos \\theta $' }),
    ],
  });

  const graphLetters = Object.assign(block(chars('Unknown letters get a slider, (1, a) plots a point, and (y, -x) draws a vector field, with its trajectories if you like'), 'diagram'), {
    w: 680,
    h: 252,
    shapes: [
      boxShape('plot', { x: 14, y: 12, w: 360, h: 228 }, { label: '$y=a\\sin \\left(bx\\right)$\n$\\left(1,a\\right)$\n$a:0..3$', params: { a: 1.5, b: 2 } }),
      { ...boxShape('plot', { x: 386, y: 12, w: 280, h: 228 }, { label: '$\\left(y,-x\\right)$\n$x:-2..2$\n$y:-2..2$' }), flow: true, starts: [[0.6, 0], [1.4, 0]] },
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
  marks.push(mark('rightbrace', [...lineIds(done), ...lineIds(todo)], { color: 'green', label: 'for Friday' }));

  const intro = P(K(
    'Welcome to notex, a note-taking app for math. This note is a quick tour. It’s an ordinary note, so click anywhere, type and draw as you read. Press F1 at any time to see every shortcut.',
    'Welcome to notex, a note-taking app for math. This note is a quick tour. It’s an ordinary note, so tap anywhere, type and draw as you read. The bar at the bottom of the screen shows what you can do at each moment.',
  ));

  const doc: Doc = {
    blocks: [
      P('notex', 'h1'),
      intro,

      P('The basics', 'h2'),
      P(K(`Just start typing. Notes are saved automatically, and ${newKey} starts a new one.`, 'Just start typing. Notes are saved automatically, and “new note” in the file menu starts a new one.'), 'li'),
      P(K('Type $ to start a formula, or $$ for one on its own line. Press Esc to go back to text.', 'Tap $ in the toolbar, or type $, to start a formula, and type $$ for one on its own line. Type $ again to go back to text.'), 'li'),
      P(K(
        'Press \\ or Ctrl+K to open the command palette and search every command. When you don’t know how to do something, type what you want there, or use \\ commands in the toolbar. \\tour shows the basics again.',
        'Tap \\ commands in the toolbar to search every command. When you don’t know how to do something, type what you want there. Typing \\ in the text opens the same list, and \\tour shows the basics again.',
      ), 'li'),
      ...(isDesktop() ? [P(K('Press Ctrl+Shift+E to see your notes and folders, and Ctrl+O to find a note by name.', 'Tap ☰ in the toolbar to see your notes and folders.'), 'li')] : []),

      P('Annotate your math', 'h2'),
      eulerIntro,
      T([euler]),
      eulerAfter,
      normal,
      T([total]),
      quadIntro,
      T([quadratic]),
      slip,
      how,
      cellsHow,
      T([echelon]),

      P('Typing math', 'h2'),
      P('Formulas are written the way you would say them. Some examples:'),
      T(['`a/b` becomes ', M('\\frac{a}{b}'), ', `x^2` becomes ', M('x^2'), ', `x_1` becomes ', M('x_1'), ' and `e^(-x^2/2)` becomes ', M('e^{-x^2/2}')], 'li'),
      T(['`\\int_0^1 f(x) dx` becomes ', M('\\int_0^1 f(x)\\,dx'), ' and `\\sum_(n=1)^\\infty 1/n^2` becomes ', M('\\sum_{n=1}^{\\infty}\\frac{1}{n^2}=\\frac{\\pi^2}{6}')], 'li'),
      T(['Any LaTeX command works by name, such as `\\alpha` ', M('\\alpha'), ', `\\sqrt` ', M('\\sqrt{x}'), ' and `\\in` ', M('\\in'), '. Shortcuts like `->` ', M('\\to'), ' and `<=` ', M('\\le'), ' are replaced as you type, and function names like sin, log and max are set upright on their own. Settings › substitutions turns on more, such as alpha for ', M('\\alpha'), ' without the backslash.'], 'li'),
      P('If a replacement isn’t what you wanted, press Backspace right after it. For example, a/ stays a slash and $ stays a dollar sign.', 'li'),
      T(['`\\dsum`, `\\dint`, `\\dlim` and similar commands make a large operator inside a sentence, with limits above and below: ', M('\\displaystyle\\sum_{k=0}^{n}\\binom{n}{k}=2^n')], 'li'),
      T(['Type `\\pmatrix` for a matrix, or give a size such as `\\pmatrix2x3` (a typo in the name is fine: `\\pmtrix2x3` works too). Press & for a new column and Enter for a new row: ', M('\\begin{pmatrix}a & b\\\\ c & d\\end{pmatrix}')], 'li'),
      P(K('Click into any cell to edit it. Use \\addrow, \\deleterow, \\addcolumn and \\deletecolumn, or right-click, to change rows and columns.', 'Tap into any cell to edit it. Use \\addrow, \\deleterow, \\addcolumn and \\deletecolumn to change rows and columns.') + ' Backspace in an empty row or column removes it, \\transpose swaps rows and columns, and \\brackets or \\bars changes the brackets.', 'li', 1),
      T(['\\vline puts a line between two columns, and \\hline one between two rows, as in an augmented matrix (again takes it away): ', M('\\left(\\begin{array}{cc|c}1 & 2 & 3\\\\ 0 & 1 & 4\\end{array}\\right)')], 'li', 1),
      T(['`\\aligned` lines up equations in columns, and `\\array` lets you set the alignment of each column with \\alignleft, \\aligncenter or \\alignright: ', M('\\begin{array}{lcr}\\max & x+y & \\\\ \\text{s.t.} & x\\le 1 & \\forall x\\end{array}')], 'li'),
      T(['`\\cd` draws a commutative diagram. Type the objects with & between them, and in the cells between, the label of each arrow across or down (leave one empty for an arrow without a label, type \\quad for none, or start it with another arrow, such as <-). A middle cell starting with \\searrow, \\nearrow, \\swarrow or \\nwarrow draws a diagonal arrow. LaTeX files get it as tikz-cd: ', M('\\begin{array}{ccc}A & \\xrightarrow{\\;f\\;} & B \\\\ \\Big\\downarrow\\rlap{$\\scriptstyle g$} & \\searrow u & \\Big\\downarrow\\rlap{$\\scriptstyle h$} \\\\ C & \\xrightarrow{\\;k\\;} & D\\end{array}', true)], 'li'),
      T(['Two arrows between the same objects are \\rightleftarrows (or two arrows typed one after the other), labelled with ^ and _. \\circlearrowright after an object draws a loop on it, on a side with room. ' + K('In a cell with an arrow, alt+arrow keys move its head to another object, alt+shift+arrow keys bend it, and \\dashedarrow dashes it', 'In a cell with an arrow, \\bendarrow bends it, \\longerarrow moves its head on to the next object, and \\dashedarrow dashes it') + '. LaTeX files can have it as xymatrix too (a setting), and both are read in: ', M('\\begin{array}{ccccc}X \\circlearrowright e & \\nxcd{bend=30;to=0,2}\\rightarrow\\rightarrow^{h}_{f} & Y & \\rightleftarrows^{F}_{G} & Z\\end{array}', true)], 'li', 1),
      P('You can also search for symbols by meaning. \\union finds ∪ and \\integral finds ∫. In settings, math font sets the typeface of formulas: Latin Modern, STIX Two, Fira or Libertinus.', 'li'),
      P(K('Space or Tab moves', 'Space moves') + ' to the next slot. Brackets close automatically, typing ( before an unmatched ) pairs them, and Backspace or Delete removes one bracket at a time.', 'li'),
      P('In ordinary text, x^2 or a_n becomes math automatically, without typing $, along with the math around it: f(x) = x^2 + 1 is one formula. A math command typed in text, such as \\frac or \\alpha, starts a formula with it.', 'li'),

      P('Formatting', 'h2'),
      P('Markdown works as you type, much like in Obsidian. Use **bold**, *italic* and `code`, or ' + K('Ctrl+B, Ctrl+I and Ctrl+E', 'the format menu in the toolbar') + '. The markers hide when the cursor moves away and come back when it returns.'),
      P('Type 1. to start a numbered list', 'ol'),
      P(K('Press Tab to indent an item and Shift+Tab to outdent it', 'The format menu indents an item and outdents it'), 'ol'),
      P('like this', 'li', 1),
      P('and this', 'li', 2),
      { ...P('\\bullets gives a list another style of bullet, and \\numberlevels numbers a list 1., 1.1., 1.1.1.', 'li', 1), bullet: 'star' },
      { ...P('Start a line with a), (a), a., i. or (i) for a lettered or Roman numeral list, useful for the parts of a problem', 'ol', 1), marker: 'a)' },
      { ...P('Press Enter to continue with b), (ii) and so on', 'ol', 1), marker: 'a)' },
      P('Press Shift+Enter for a new line in the same item,', 'ol'),
      { ...P('like this one', 'ol'), more: true },
      { ...P('Start with another number, such as 5., to count from it, and type \\restart in an item to number it 1 again', 'ol'), start: 5 },
      P('Use - for a bullet list, # for a heading and ``` for a code block with syntax highlighting:', 'ol'),
      { ...P('def mean(xs):', 'code'), lang: 'py' },
      P('    return sum(xs) / len(xs)', 'code'),
      P(K(
        'Tables use markdown syntax, or \\table. Tab moves to the next cell, Enter adds a row, and ↓ from the last row leaves the table. Right-click a cell to add or remove rows and columns, and use \\deletetable to remove the table. Select cells and use \\mergecells to merge them into one cell, and \\splitcells splits a cell into columns and rows. The ⊞ at a table’s corner opens its bar, with lines round and between the cells, shading, and rows and columns. Drag any line of a table to size its columns and rows, and cells copied from a spreadsheet paste as a table.',
        'Tables use markdown syntax, or \\table. Enter adds a row. With the caret in a table, ▦ in the toolbar adds or removes rows and columns, and \\deletetable removes the table. \\mergecells merges the cells selected, the ⊞ at a table’s corner has lines and shading, and cells copied from a spreadsheet paste as a table.',
      )),
      P('| test | the series converges when |'),
      P('| --- | --- |'),
      T(['| ratio | ', M('\\lim_{n\\to\\infty} \\left|\\frac{a_{n+1}}{a_n}\\right| < 1'), ' |']),
      T(['| root | ', M('\\limsup_{n\\to\\infty} \\sqrt[n]{\\left|a_n\\right|} < 1'), ' |']),
      T(['| integral | ', M('\\int_1^\\infty f(x)\\,dx < \\infty'), ' |']),
      P('Table: Tests for a series to converge'),
      P('Three dashes on a line of their own make a horizontal line:'),
      P('---'),
      P(K('The format menu, in the toolbar or by right-clicking, has the text styles (underline, ctrl+u, superscript, subscript, colours, a typeface or a size of its own, and clear formatting too), aligns a paragraph left, centred, right or justified, indents it (Tab does too) and sets the space above and below it.', 'The format menu in the toolbar has the text styles (underline, superscript, subscript, colours and clear formatting too), aligns a paragraph left, centred, right or justified, indents it and sets the space above and below it.') + ' With the caret on an image it places the image, and in a table it places the table.'),
      tint(
        P(K('Text can be any colour, and so can a ==highlight==: more colours… and highlight colour… in the format menu open the colour picker, where you can also type a colour as #rrggbb.', 'Text can be any colour, and so can a ==highlight==: more colours… and highlight colour… in the format menu open the colour picker, and a long press on selected text has them in the ring menu.')),
        [['any colour', { k: '#e8871e' }], ['highlight', { hk: '#80deea' }]],
      ),
      P('A paragraph that starts in Hebrew or Arabic runs right to left, with its formulas still left to right. Text direction in settings sets a note to run one way throughout, and LaTeX files keep it (compile them with XeLaTeX).'),
      { ...P('This line is centred (\\center).'), align: 'center' as const },

      P('Theorems, references and citations', 'h2'),
      ...inBox('definition', T(['The Fourier coefficients of ', M('f'), ' are ', M('\\hat f(n)=\\frac{1}{2\\pi}\\int_{-\\pi}^{\\pi} f(x)e^{-inx}\\,dx'), '.'])),
      ...inBox('theorem', P('(Parseval) For square-integrable f,'), T([parseval])),
      ...inBox('proof', T(['The exponentials are orthonormal, so both sides of ', ref, ' are the length of f squared.'])),
      ...inBox('problem', T(['(3) Find the Fourier coefficients of ', M('f(x)=x'), ' on ', M('[-\\pi,\\pi]'), '.'])),
      ...inBox('hint', P('Integrate by parts.')),
      ...inBox('solution', T([M('\\hat f(0)=0'), ', and ', M('\\hat f(n)=\\frac{(-1)^n i}{n}'), ' for ', M('n\\neq 0'), '.'])),
      P('\\theorem, \\definition, \\proof and similar commands put text in a numbered box, as in a textbook, and so does starting a line with Theorem. , Def. or Proof. and a space. \\problem and \\exercise are numbered separately, and starting one with a number in brackets, such as (3), uses that number instead. A line starting with Hint. or Solution. under a problem is its hint or solution, and \\study hides them until you show them, so you can try the problem first. ' + K('Alt+P', '\\pin') + ' in a box pins it to the top of the screen, to keep a problem in view while you write its solution further down. A line with just [lines 4] gives four lines to write an answer on, and \\blank a blank to type the answer in' + K(' (alt+arrows make it longer or shorter)', ' (its menu makes it longer or shorter)') + '; underscores in a row, ____, show as a line. Press Enter for a new line in a box, and Enter on an empty line to leave it. Shift+Enter always stays in the box. Start a line with > for a quote.'),
      P('\\number numbers a formula, and \\tag gives it a tag of its own instead, like (*). \\numberrows numbers each row of equations lined up with \\aligned. In a formula, \\picture copies it as a picture for a slide or a message, and \\savepicture saves it as one (\\savepicturepdf as a PDF)' + K(' (a diagram’s right-click menu does the same, and copies it as TikZ).', ' (a diagram’s menu does the same, and copies it as TikZ).') + ' \\ref refers to a numbered formula or box, and also to a figure, a table or a heading, numbering it. Numbers update automatically, and \\reftext shows a reference in words of its own instead. In long notes, \\numberwithin restarts the numbering at each # heading, giving (2.5) and Theorem 2.3, and \\numberheadings numbers the headings themselves. End a heading with {-} to leave it unnumbered. A line starting with Table: right under a table is its caption, like the one under the table above.'),
      done,
      todo,
      P(K(
        'Type [ ] for a checkbox, and press Ctrl+Enter to check it. [[A note]] links to another note. Typing [[ lists your notes, and \\backlinks shows the notes that link here. Web addresses become links automatically, and Ctrl+click opens any link, as does Alt+Enter with the caret on it.',
        'Type [ ] for a checkbox, and tap it to check it. [[A note]] links to another note. Typing [[ lists your notes, and \\backlinks shows the notes that link here. Web addresses become links automatically, and a tap opens any link.',
      )),
      P('`[^1]` adds a footnote and `[@rudin]` a citation. Write what each one refers to on a line starting with `[^1]:` or `[@rudin]:`. Citations are numbered in order, `[@rudin, p. 12]` adds a page number, and `[@a; @b]` cites two sources at once. \\importbib reads a .bib file, after which typing [@ lists its sources, and each source you cite is added under References. \\addsource cites one by its DOI, ISBN or PubMed id, and sources can be written in APA’s or Chicago’s style.'),

      P('Diagrams', 'h2'),
      P('\\diagram inserts a diagram. Draw boxes, ellipses and diamonds with $math$ in their labels, connect them with arrows, or draw freely with the pen.' + K(' Ctrl+arrow on a box adds a connected box.', '')),
      diagram,
      joined,
      ends,
      more,
      forms,
      P('The end of a line snaps onto another line’s end, onto a line, or onto a box, and a box you move snaps to the corners of other boxes. Lines that meet stay joined, so dragging the point where they meet, or one of the lines, moves the others too. ' + K('Hold Ctrl while dragging to place something exactly, or press S to turn snapping off. On a tablet, use snap to shapes in the ring menu.', 'To place something exactly, turn off snap to shapes in the ring menu.')),

      P('Graphs', 'h2'),
      graph,
      graph3d,
      graphMore,
      graphCurves,
      graphLetters,
      P('Select a graph to mark where its curves cross the axes and where they turn. Drag inside it to pan and scroll to zoom. Graphs can also use values defined in the note, such as a = 2.'),

      P('Pen and touch', 'h2'),
      P(K('Ctrl+Shift+D lets you draw anywhere on the note, and each drawing stays with the line of text beside it. With a pen, just start drawing.', 'With a pen, just start drawing anywhere on the note, and each drawing stays with the line of text beside it. To draw with a finger, tap ✐ in the toolbar first.') + ' Use the eraser end to erase, or scribble quickly back and forth over a stroke. Once you’ve used a pen, a finger scrolls instead of drawing. Dashed lines show the edges of the text: ink past them is cut off in a PDF, so it fades.'),
      P('Tap the pen’s side button, or hold a finger still, to open the ring menu of tools. On a selection it shows actions for the selection instead, and you can choose which tools it holds in settings. Drag with the side button held to lasso a selection.'),
      P('Tap the eraser button in the air to switch back to the pen, or tap it twice to undo. Tap with two fingers to undo and three to redo, and pinch to zoom. Tap the text to bring up the touch keyboard.'),

      P('Finding your way around', 'h2'),
      P(K('Ctrl+F finds text and math, and Ctrl+H replaces it.', 'Tap / in the toolbar to find text and math, and \\replace replaces it.'), 'li'),
      P(K('Words spelled wrong are underlined in red. Right-click one for suggestions or to add it to the dictionary, and F7 goes to the next one.', 'Words spelled wrong are underlined in red. Press and hold one for its suggestions in the ring menu.') + ' Formulas, code and the words of mathematics aren’t checked.', 'li'),
      P(K('Ctrl+. folds the section under a heading (or the rest of a box, or the items under a list item), and Ctrl+Shift+O shows an outline of the note.', '\\fold folds the section under a heading, and \\outline shows an outline of the note.'), 'li'),
      P(K('Alt+S opens the scratchpad, a note over this one for working something out on the side. It stays as you left it until you clear it.', '\\scratchpad opens a note over this one for working something out on the side. It stays as you left it until you clear it.'), 'li'),
      ...(touch ? [] : [P('Alt+↑ and Alt+↓ move a paragraph up or down. Lines you cut or copy paste back as they were, lists, tables and drawings included.', 'li')]),
      P(K('Ctrl+D opens the draw menu', '✎ in the toolbar opens the draw menu') + '. Paste or drop an image to add it to the note. The toolbar’s image menu also takes an image’s link, or puts a small image in the line of text, and typing ![caption](address) does the same. An image from a link is loaded each time the note opens: turn off images from links in the settings to stop that. With the caret on an image, the format menu places it or makes the text wrap round it.', 'li'),
      P(K(
        'Ctrl+\\ opens another note in a new pane, and \\pdfpane opens a PDF, such as a problem set, beside your notes. You can also drag a note from the explorer to either side of a pane. Ctrl+Shift+\\ opens the same note in a second pane, and Ctrl+Alt+← and → switch between panes.',
        '\\pane opens another note in a new pane, and \\pdfpane opens a PDF, such as a problem set, beside your notes. You can also drag a note from the explorer to either side of a pane. \\duplicate opens the same note in a second pane, and a tap in a pane switches to it.',
      ), 'li'),
      P(`${K(newKey, '“New note” in the file menu')} asks what kind of note to start: lecture notes, a problem set, an essay, a report, a cheat sheet, a whiteboard and more, or a preset of your own. Change anything before you ${K('press Enter', 'start it')}, such as the paper, the header or whether you can type in it. Essays, papers and reports start without the notebook tools (drawing, annotations, note links, checklists, PDF slides), so the palette and toolbar only offer what writing one needs. Page setup turns any of them back on.`, 'li'),
      P('\\pagesetup lays this note out on pages (A4, Letter and more), shown separately or as one continuous page, with margins, a header and footer (showing the heading each page is in, at any level, and another for some pages if you like), page numbers and columns, or makes it an infinite canvas to draw on in every direction. \\copyas makes a copy set up another way. A line with just [toc] lists the headings after it, [lof] the figures and [lot] the tables.', 'li'),
      P('\\savepreset saves the current note as a preset of your own: its setup and its text, for new notes to start from.', 'li'),
      P('\\history shows past versions of this note, saved every few minutes, and lets you restore one.', 'li'),

      P('Saving and exporting', 'h2'),
      ...(isDesktop()
        ? [
            P(K('The first time you press Ctrl+S, notex asks for a folder for your notes. From then on every note is saved there as a .ntx file as you type, and Ctrl+Shift+E shows them in folders.', 'The first time you save from the file menu, notex asks for a folder for your notes. From then on every note is saved there as a .ntx file as you type, and ☰ in the toolbar shows them in folders.'), 'li'),
            P('\\importobsidian brings in a whole Obsidian vault: every note in it, in a folder named after the vault, with its folders, links, callouts, formulas and pictures.', 'li'),
            P('notex looks for updates now and then and asks before installing one. \\checkupdates looks now, and “check for updates” in the settings turns it off.', 'li'),
          ]
        : [
            P('The web version is a preview of the desktop app, and holds one note at a time. It is saved in this browser as you type and is here again on your next visit. ' + K('Ctrl+S downloads it as a .ntx file, and Ctrl+O opens', '“download” in the file menu saves it as a .ntx file, and “open” there opens') + ' a .ntx, markdown or LaTeX file in its place. Starting or opening another note replaces this one, so download it first: notex asks while it has changes you haven’t downloaded. The note it replaces waits under “recently deleted” in the file menu for 30 days.', 'li'),
            P('To keep many notes, in folders, saved as files on disk, get the desktop app (“get the desktop app” in the file menu).', 'li'),
            P('After your first visit, notex works offline, and you can install it as an app from your browser.', 'li'),
          ]),
      P('\\loadpdf inserts the pages of a PDF, such as lecture slides, so you can draw and highlight on each page and type notes below it.', 'li'),
      P(K('Ctrl+P or \\savepdf', '⎙ in the toolbar') + ' exports the note as a PDF, drawings included, laid out as you see it and shrunk to fit the paper. It asks for the theme, paper size and margins first, starting from the ones you used last. \\pagebreak starts a new page. A note on paper prints with the same pages you see.', 'li'),
      P('\\latex saves the note as a LaTeX file that compiles as it is, drawings included, and \\copylatex copies it to paste into a document of your own. \\markdown saves it as Markdown. You can also open .md and .tex files as notes.', 'li'),

      P('Make it yours', 'h2'),
      P(K(
        'Ctrl+, opens the settings, sorted into categories in a sidebar: appearance (themes, text size, line spacing, fonts), typing and substitutions, math, numbering, drawing and the pen, the interface, keys, and notes and files. Type to find a setting by name. Tab switches between the app’s settings and this note’s, which are saved with it. Press Delete on a note setting to make it match all notes again. Under keys, any action can have a key of your own: choose it, press Enter, then the key.',
        '⚙ in the toolbar opens the settings, sorted into categories in a sidebar: appearance (themes, text size, line spacing, fonts), typing and substitutions, math, numbering, drawing and the pen, the interface, keys, and notes and files. “this note” at the top has the settings saved with this note.',
      ), 'li'),
      P(K('Ctrl+Shift+F turns on focus mode, which hides the toolbars and fades every paragraph except the one you’re writing. Press it again to turn it off.', '\\focus turns on focus mode, which hides the toolbars and fades every paragraph except the one you’re writing. \\focus again turns it off.'), 'li'),
      P(K('Alt+Shift+Z', '\\screenreader') + ' turns on screen reader support, which reads the letter, word or line at the cursor as you type and move, and reads formulas in words.', 'li'),
      P('Every setting is also in a config file you can edit, along with your own themes, snippets and CSS.', 'li'),

      P(K('Press F1 for every shortcut, and type \\welcome to bring this note back.', 'Choose \\welcome in \\ commands to bring this note back.')),
    ],
    arrows,
    marks,
    // (written in British English: checked in it, wherever it's read)
    settings: { spell: { lang: 'en-GB' } },
  };
  return withMarkdown(doc);
}
