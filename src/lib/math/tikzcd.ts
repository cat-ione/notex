// Commutative diagrams as tikz-cd writes them: notex's \cd grid (objects in the even rows' even
// columns, an arrow in each cell between two, see cdArrow in cd.ts) out as a tikzcd environment
// for a LaTeX file, and a tikzcd environment read back in as that grid (an array, which the
// formula reader takes for a diagram).

import type { CdSide, MCmd } from '../model';
import { OWN_ARROW, cdArrow, cdDrawn, cdLoop, type CdDrawn, type CdPart } from './cd';

/** Which way an arrow goes, as tikz-cd says it: d, ur, ll… (objects are every other cell of the grid). */
const way = (rows: number, cols: number) => 'd'.repeat(Math.max(0, rows)) + 'u'.repeat(Math.max(0, -rows)) + 'r'.repeat(Math.max(0, cols)) + 'l'.repeat(Math.max(0, -cols));

/** A label as a tikz-cd option: in quotes, in braces if it has a comma, quote, bracket or = in it; ' puts it on the other side. */
const quoted = (label: string, swap: boolean) => (label ? `"${/[,"\]=]/.test(label) ? `{${label}}` : label}"${swap ? "'" : ''}` : '');

/** A bend as tikz-cd says it (30 degrees is its own bend). */
const bent = (deg: number) => (!deg ? '' : `bend ${deg > 0 ? 'left' : 'right'}${Math.abs(deg) === 30 ? '' : `=${Math.abs(deg)}`}`);

/** A loop's side as TikZ says it. */
const LOOP: Record<CdSide, string> = { up: 'loop above', down: 'loop below', left: 'loop left', right: 'loop right' };

/** An arrow to write out (see cdOut): a loop, a phantom arrow's label alone, or an arrow as cdDrawn has it. */
type Out =
  | { loop: CdSide; label: string; dash?: true }
  | { phantom: true; rows: number; cols: number; label: string }
  | (Omit<CdDrawn, 'label'> & { label: string });

/**
 * Commutative diagram `n`'s objects and arrows for a LaTeX file (`tex`, its cells' LaTeX;
 * `part(s, p)`, a part of cell `s`): each object with its arrows after it as `write` has them, its
 * rows as `rows` puts them together. A cell between objects shown as typed (an arrow notex doesn't
 * draw itself) is a phantom arrow's label, so it shows the same.
 */
function cdOut(n: MCmd, tex: string[], part: (s: number, p: CdPart) => string, write: (a: Out) => string, rows: (lines: string[]) => string): string {
  const cols = n.cols ?? 1, height = n.slots.length / cols;
  const arrows = new Map<number, string[]>(), objects = [...tex];
  const add = (from: number, a: Out) => arrows.set(from, [...(arrows.get(from) ?? []), write(a)]);
  for (let s = 0; s < n.slots.length; s++) {
    const row = Math.floor(s / cols), col = s % cols;
    const loop = cdLoop(n, s);
    if (loop) {
      objects[s] = part(s, { from: 0, to: loop.at });
      add(s, { loop: loop.side, label: loop.label ? part(s, loop.label).trim() : '', ...(loop.dash ? { dash: true as const } : {}) });
      continue;
    }
    const a = cdArrow(n, s);
    // (from the object above it, at its left or both)
    if (a === null && (row % 2 || col % 2) && n.slots[s].length) {
      add((row - (row % 2)) * cols + col - (col % 2), { phantom: true, rows: row % 2, cols: col % 2, label: tex[s].trim() });
      continue;
    }
    if (!a || a === 'none' || a.from < 0 || a.to < 0) continue;
    for (const l of cdDrawn(n, a)) add(l.from, { ...l, label: l.label ? part(s, l.label).trim() : '' });
  }
  const lines: string[] = [];
  for (let r = 0; r < height; r += 2) {
    const cells: string[] = [];
    for (let c = 0; c < cols; c += 2) cells.push([objects[r * cols + c], ...(arrows.get(r * cols + c) ?? [])].filter(Boolean).join(' '));
    lines.push(cells.join(' & '));
  }
  return rows(lines);
}

/**
 * Commutative diagram `n` as a tikzcd environment (see cdOut): each arrow with its label where the
 * page has it (over an arrow across, at the right of one down the page, outside a bend), bent,
 * shifted for two between the same objects, and loops.
 */
export function cdToTikz(n: MCmd, tex: string[], part: (s: number, p: CdPart) => string): string {
  const opts = (o: (string | false | undefined)[]) => `\\arrow[${o.filter(Boolean).join(', ')}]`;
  return cdOut(
    n,
    tex,
    part,
    (a) =>
      'loop' in a ? opts([LOOP[a.loop], quoted(a.label, false), a.dash && 'dashed'])
      : 'phantom' in a ? opts([way(a.rows, a.cols), quoted(a.label, false), 'phantom'])
      : opts([way(a.rows, a.cols), quoted(a.label, a.side < 0), a.style, a.dash && 'dashed', bent(a.bend), a.shift ? (a.shift > 0 ? 'shift left' : 'shift right') : '']),
    (lines) => `\\begin{tikzcd}\n${lines.join(' \\\\\n')}\n\\end{tikzcd}`,
  );
}

/** Each tikz-cd style as xymatrix draws it (@{…}). */
const XY_STYLE: Record<string, string> = { hook: '@{^{(}->}', 'two heads': '@{->>}', 'maps to': '@{|->}', Rightarrow: '@{=>}', equal: '@{=}', leftrightarrow: '@{<->}', Leftrightarrow: '@{<=>}', dashed: '@{-->}' };
/** A loop's side as xymatrix says it: where it leaves its object and comes back. */
const XY_LOOP: Record<CdSide, string> = { up: '@(ul,ur)', down: '@(dr,dl)', left: '@(dl,ul)', right: '@(ur,dr)' };

/**
 * Commutative diagram `n` as an \xymatrix (the xy package; see cdOut): each arrow with its style,
 * its bend (@/^/), its shift for two between the same objects (@<…>), where it goes and its label,
 * ^ at its left and _ at its right; loops (@(ul,ur)).
 */
export function cdToXy(n: MCmd, tex: string[], part: (s: number, p: CdPart) => string): string {
  const label = (l: string, side: number, mid = false) => (l ? `${mid ? '|' : side < 0 ? '_' : '^'}{${l}}` : '');
  return cdOut(
    n,
    tex,
    part,
    (a) => {
      if ('loop' in a) return `\\ar${a.dash ? XY_STYLE.dashed : ''}${XY_LOOP[a.loop]}${label(a.label, 1)}`;
      if ('phantom' in a) return `\\ar@{}[${way(a.rows, a.cols)}]${label(a.label, 1, true)}`;
      const style = a.dash ? XY_STYLE.dashed : (XY_STYLE[a.style] ?? '');
      const bend = a.bend ? `@/${a.bend > 0 ? '^' : '_'}${Math.abs(a.bend) > 40 ? '2.5pc' : '1.5pc'}/` : '';
      const shift = a.shift ? `@<${a.shift > 0 ? '' : '-'}0.5ex>` : '';
      return `\\ar${style}${bend}${shift}[${way(a.rows, a.cols)}]${label(a.label, a.side)}`;
    },
    (lines) => `\\xymatrix{\n${lines.join(' \\\\\n')}\n}`,
  );
}

/** An xymatrix arrow's @{…} as a tikz-cd style (none for a plain one). */
function xyStyle(st: string): string {
  const t = st.replace(/\s+/g, '');
  if (!t) return 'phantom';
  if (/^(-->|\.>|\.\.>|--|\.)$/.test(t)) return 'dashed';
  if (/^(\^\{\(\}|\^\(|\(|_\{\(\}|_\()->$/.test(t)) return 'hook';
  return ({ '->>': 'two heads', '|->': 'maps to', '=>': 'Rightarrow', '=': 'equal', '<->': 'leftrightarrow', '<=>': 'Leftrightarrow' } as Record<string, string>)[t] ?? '';
}

/**
 * An \xymatrix's inside as a tikzcd environment's, for tikzcdToArray: each \ar with its @{…}
 * style, @/^/ bend, @<…> shift, @(…) loop, [way] and ^ _ | labels, as an \arrow[…].
 */
export function xyToTikzcd(body: string): string {
  const re = /\\ar(?![a-zA-Z])/g;
  let out = '', last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    out += body.slice(last, m.index);
    let i = m.index + 3, dir = '', loop: CdSide | null = null;
    const opts: string[] = [];
    const ws = () => {
      while (/\s/.test(body[i] ?? '')) i++;
    };
    // (what's between `open` at i and its `close`, braces inside it kept whole; i after it)
    const group = (open: string, close: string) => {
      let depth = 0, j = i;
      for (; j < body.length; j++) {
        if (body[j] === '\\') j++;
        else if (j > i && body[j] === close && (open === close || --depth === 0)) break;
        else if (body[j] === open) depth++;
      }
      const inner = body.slice(i + 1, j);
      i = j + 1;
      return inner;
    };
    const token = () => {
      ws();
      if (body[i] === '{') return group('{', '}');
      const t = /^(\\[a-zA-Z]+|\\.|.)/.exec(body.slice(i))?.[0] ?? '';
      i += t.length;
      return t;
    };
    for (;;) {
      ws();
      const c = body[i];
      if (c === '@') {
        i++;
        const d = body[i];
        if (d === '{') {
          const st = xyStyle(group('{', '}'));
          if (st) opts.push(st);
        } else if (d === '/') {
          const spec = group('/', '/');
          const big = parseFloat(spec.replace(/^[\^_]/, '')) >= 2;
          opts.push(`bend ${spec.startsWith('_') ? 'right' : 'left'}${big ? '=50' : ''}`);
        } else if (d === '<') opts.push(group('<', '>').trim().startsWith('-') ? 'shift right' : 'shift left');
        else if (d === '(') {
          const ends = group('(', ')').split(',').map((e) => e.trim());
          const both = (ch: string) => ends.length === 2 && ends.every((e) => e.includes(ch));
          loop = both('u') ? 'up' : both('d') ? 'down' : both('l') ? 'left' : both('r') ? 'right' : 'up';
        } else if (d === '2') (i++, opts.push('Rightarrow'));
        else if (d) i++;
      } else if (c === '[') dir = group('[', ']').replace(/[^rlud]/g, '');
      else if (c === '^' || c === '_' || c === '|') {
        i++;
        const l = token().trim();
        if (l) opts.push(`"{${l}}"${c === '_' ? "'" : ''}`);
      } else break;
    }
    const way = loop ? LOOP[loop] : dir;
    if (way) out += `\\arrow[${[way, ...opts].join(', ')}]`;
    last = i;
    re.lastIndex = i;
  }
  return out + body.slice(last);
}

/** Split `s` at `sep` where it isn't inside braces, brackets or quotes. */
export function splitTop(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0, quote = false, from = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && s[i + 1] !== '\\') {
      i++;
      continue;
    }
    if (ch === '"' && depth === 0) quote = !quote;
    else if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') depth--;
    else if (!quote && depth === 0 && s.startsWith(sep, i)) {
      out.push(s.slice(from, i));
      from = i + sep.length;
      i += sep.length - 1;
    }
  }
  out.push(s.slice(from));
  return out;
}

/** An arrow read: which way (objects), its label, style, bend (degrees, to its left), shift (1: to its left), and a loop's side. */
type Read = { rows: number; cols: number; label: string; style: string; phantom: boolean; bend: number; shift: number; loop: CdSide | null };

const LOOP_SIDE: Record<string, CdSide> = { above: 'up', below: 'down', left: 'left', right: 'right' };

/** One \arrow's options, as tikz-cd has them: which way, a label in quotes, its style, a bend, a shift, a loop. */
function readArrow(opts: string): Read | null {
  const r: Read = { rows: 0, cols: 0, label: '', style: '', phantom: false, bend: 0, shift: 0, loop: null };
  let dir = false, m: RegExpExecArray | null;
  for (let o of splitTop(opts, ',')) {
    o = o.trim();
    if (/^[rlud]+$/.test(o)) {
      dir = true;
      for (const ch of o) (ch === 'd' ? r.rows++ : ch === 'u' ? r.rows-- : ch === 'r' ? r.cols++ : r.cols--);
    } else if (o.startsWith('"')) {
      const end = o.lastIndexOf('"');
      r.label = o.slice(1, end > 0 ? end : undefined).trim().replace(/^\{([^]*)\}$/, '$1');
    } else if ((m = /^bend (left|right)\s*(?:=\s*(-?[\d.]+))?$/.exec(o))) r.bend = Math.round(Math.max(-90, Math.min(90, (m[1] === 'left' ? 1 : -1) * (m[2] ? +m[2] : 30))));
    else if ((m = /^shift (left|right)/.exec(o))) r.shift = m[1] === 'left' ? 1 : -1;
    else if ((m = /^loop(?:\s+(above|below|left|right))?$/.exec(o))) r.loop = LOOP_SIDE[m[1] ?? 'above'];
    else if (o === 'phantom') r.phantom = true;
    else if (/^(hook'?|two heads|maps ?to|Rightarrow|Leftrightarrow|leftrightarrow|equals?|dashed|dash)$/.test(o)) r.style = o.replace(/'$/, '').replace('mapsto', 'maps to').replace('equals', 'equal').replace(/^dash$/, 'dashed');
  }
  return dir || r.loop ? r : null;
}

/** What an arrow is typed as in a cell of the grid, by where it goes and its style (see CD_ACROSS…). */
function typed(a: { rows: number; cols: number; style: string }): string {
  const st = a.style;
  if (a.rows === 0) {
    if (st === 'equal') return '=';
    if (a.cols > 0) return { hook: '\\hookrightarrow', 'two heads': '\\twoheadrightarrow', 'maps to': '\\mapsto', Rightarrow: '\\Rightarrow', leftrightarrow: '\\leftrightarrow', Leftrightarrow: '\\Leftrightarrow', dashed: '\\dashrightarrow' }[st] ?? '\\rightarrow';
    return { hook: '\\hookleftarrow', Rightarrow: '\\Leftarrow', leftrightarrow: '\\leftrightarrow', Leftrightarrow: '\\Leftrightarrow', dashed: '\\dashleftarrow' }[st] ?? '\\leftarrow';
  }
  if (a.cols === 0) {
    if (st === 'equal') return '\\|';
    if (st === 'leftrightarrow' || st === 'Leftrightarrow') return '\\updownarrow';
    return a.rows > 0 ? (st === 'Rightarrow' ? '\\Downarrow' : '\\downarrow') : st === 'Rightarrow' ? '\\Uparrow' : '\\uparrow';
  }
  return a.rows > 0 ? (a.cols > 0 ? '\\searrow' : '\\swarrow') : a.cols > 0 ? '\\nearrow' : '\\nwarrow';
}

/** An arrow in its cell of the array as notex writes it: the usual ones stretched (see cdLatex), the others as typed, each with its label. */
function inCell(a: Read): string {
  const t = typed(a);
  if (t === '\\rightarrow') return `\\xrightarrow{${a.label ? `\\;${a.label}\\;` : '\\quad'}}`;
  if (t === '\\downarrow') return `\\Big\\downarrow${a.label ? `\\rlap{$\\scriptstyle ${a.label}$}` : ''}`;
  return `${t} ${a.label}`.trim();
}

/** How an arrow typed is drawn, for the formula reader (see parse.ts): \nxcd{bend=30;to=1,2;dash=1;side=up}, or nothing. */
const look = (l: { bend?: number; to?: [number, number]; dash?: boolean; side?: CdSide }) => {
  const parts = [l.bend ? `bend=${l.bend}` : '', l.to ? `to=${l.to[0]},${l.to[1]}` : '', l.dash ? 'dash=1' : '', l.side ? `side=${l.side}` : ''].filter(Boolean);
  return parts.length ? `\\nxcd{${parts.join(';')}}` : '';
};

/** The cells round an object, as rows and columns from it: the one towards where an arrow goes first, then across, down, the diagonals. */
const AROUND: [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]];

/**
 * The inside of a tikzcd environment as the array notex writes a commutative diagram as (see
 * cdLatex): its objects every other cell, each arrow in the cell between the objects it joins, and
 * \quad where two objects have none between them. An arrow bent, longer than a step, or with no
 * cell of its own (a third between the same objects) goes in a free cell next to the object it
 * starts from, saying where it goes; two between the same objects are a pair, a loop is typed after
 * its object. `lost`: what it couldn't keep.
 */
export function tikzcdToArray(body: string): { tex: string; lost: Set<string> } {
  const lost = new Set<string>();
  const lines = splitTop(body.trim(), '\\\\').map((l) => l.trim());
  while (lines.length > 1 && !lines.at(-1)) lines.pop();
  const objects: string[][] = [], arrows: { r: number; c: number; a: Read }[] = [];
  lines.forEach((line, r) => {
    objects.push(
      splitTop(line, '&').map((cell, c) => {
        // (\arrow[…] and its short form \ar[…], or as older files have it, \arrow{r}{label}: taken out of the object)
        return cell
          .replace(/\\ar(?:row)?(?![a-zA-Z])\s*(?:\[((?:[^[\]]|\[[^\]]*\])*)\]|\{([rlud]+)\}(?:\s*\{((?:[^{}]|\{[^{}]*\})*)\})?)?/g, (_, opts?: string, dir?: string, label?: string) => {
            const a = opts !== undefined ? readArrow(opts) : dir ? readArrow(dir) : null;
            if (a && dir && label) a.label = label.trim();
            if (a) arrows.push({ r, c, a });
            else lost.add('arrows written another way');
            return '';
          })
          .trim();
      }),
    );
  });
  const R = objects.length, C = Math.max(1, ...objects.map((o) => o.length)), cols = 2 * C - 1, H = 2 * R - 1;
  const grid: string[] = Array.from({ length: H * cols }, () => '');
  objects.forEach((row, r) => row.forEach((o, c) => (grid[2 * r * cols + 2 * c] = o)));
  // what's in each cell between objects: one arrow, or two, each with the cell's way from its object
  type Placed = { a: Read; dr: number; dc: number; twin?: { a: Read; dr: number; dc: number } };
  const placed = new Map<number, Placed>();
  const inGrid = (r: number, c: number) => r >= 0 && c >= 0 && r < H && c < cols;
  const step = (a: Read) => Math.abs(a.rows) <= 1 && Math.abs(a.cols) <= 1 && !!(a.rows || a.cols);
  // (straight one-step arrows first, each in its own cell; then the rest where there's room)
  const order = [...arrows.filter(({ a }) => !a.loop && step(a) && !a.bend), ...arrows.filter(({ a }) => !a.loop && !(step(a) && !a.bend)), ...arrows.filter(({ a }) => a.loop)];
  for (const { r, c, a } of order) {
    const at = 2 * r * cols + 2 * c;
    if (a.loop) {
      if (!grid[at]) lost.add('loops on nothing');
      else grid[at] += ` ${look({ side: a.loop, dash: a.style === 'dashed' })}${'\\circlearrowright'} ${a.label}`.trimEnd();
      continue;
    }
    if (!a.rows && !a.cols) continue;
    // its own cell, or the one with an arrow between the same objects in it, as a pair
    const tr = 2 * r + Math.sign(a.rows), tc = 2 * c + Math.sign(a.cols), own = tr * cols + tc;
    if (step(a) && inGrid(tr, tc)) {
      const there = placed.get(own);
      if (!there) {
        placed.set(own, { a, dr: Math.sign(a.rows), dc: Math.sign(a.cols) });
        continue;
      }
      if (!there.twin && (tr % 2 === 0) !== (tc % 2 === 0) && !a.phantom && !there.a.phantom) {
        there.twin = { a, dr: Math.sign(a.rows), dc: Math.sign(a.cols) };
        continue;
      }
    }
    // a free cell next to its object, the one towards where it goes first
    // (else as the second arrow of one across or down from it)
    const cell = (dr: number, dc: number) => (2 * r + dr) * cols + 2 * c + dc;
    const free = [[Math.sign(a.rows), Math.sign(a.cols)] as [number, number], ...AROUND].find(([dr, dc]) => (dr || dc) && inGrid(2 * r + dr, 2 * c + dc) && !placed.has(cell(dr, dc)));
    const join = free ? undefined : AROUND.slice(0, 4).find(([dr, dc]) => inGrid(2 * r + dr, 2 * c + dc) && !placed.get(cell(dr, dc))!.twin && !placed.get(cell(dr, dc))!.a.phantom);
    if (a.phantom || !(free || join)) {
      lost.add(a.phantom ? 'phantom arrows longer than one step' : 'arrows with no room for them');
      continue;
    }
    if (free) placed.set(cell(free[0], free[1]), { a, dr: free[0], dc: free[1] });
    else placed.get(cell(join![0], join![1]))!.twin = { a, dr: join![0], dc: join![1] };
  }
  for (const [at, { a, dr, dc, twin }] of placed) {
    const moved = a.rows !== dr || a.cols !== dc ? ([a.rows, a.cols] as [number, number]) : undefined;
    const diagonal = !!(dr && dc);
    if (twin) {
      // two, typed one after the other, each as it's drawn: the first over (or at the left of) the
      // other, as each is shifted (or bent)
      const one = { a, dr, dc }, lift = (x: Read) => Math.sign(x.shift || x.bend) * (dr ? x.rows : -x.cols);
      const [first, second] = lift(a) > 0 || lift(twin.a) < 0 ? [twin, one] : [one, twin];
      const sym = (x: typeof one) => {
        const to = x.a.rows !== x.dr || x.a.cols !== x.dc ? ([x.a.rows, x.a.cols] as [number, number]) : undefined;
        return `${look({ bend: x.a.bend || undefined, to, dash: x.a.style === 'dashed' && !!x.dr })}${typed({ rows: x.dr, cols: x.dc, style: x.a.style })}`;
      };
      const scripts = (first.a.label ? `^{${first.a.label}}` : '') + (second.a.label ? `_{${second.a.label}}` : '');
      grid[at] = `${sym(first)}${sym(second)}${scripts}`;
      continue;
    }
    // (a phantom arrow: its label alone, as typed in a diagonal's cell, or across or down when it
    // starts with an arrow or a relation, as A ≅ B; else no arrow there)
    if (a.phantom) grid[at] = diagonal ? a.label : OWN_ARROW.test(/^\s*(\\[a-zA-Z]+|\\.|.?)/.exec(a.label)![1]) ? a.label : '\\quad';
    else if (!moved && !a.bend && !(a.style === 'dashed' && (diagonal || dr))) grid[at] = inCell(a);
    else {
      // (dashed, where its cell has no dashed arrow to type: said so)
      const dash = a.style === 'dashed' && (diagonal || !!dr);
      grid[at] = `${look({ bend: a.bend || undefined, to: moved, dash })}${typed({ rows: dr, cols: dc, style: a.style })} ${a.label}`.trimEnd();
    }
  }
  // two objects with no arrow between them: \quad (an empty cell there is an arrow)
  for (let s = 0; s < grid.length; s++) {
    const row = Math.floor(s / cols), col = s % cols;
    const across = row % 2 === 0 && col % 2 === 1, down = row % 2 === 1 && col % 2 === 0;
    const [a, b] = across ? [s - 1, s + 1] : down ? [s - cols, s + cols] : [-1, -1];
    if ((across || down) && !placed.has(s) && grid[a] && grid[b]) grid[s] = '\\quad';
  }
  const rows: string[] = [];
  for (let r = 0; r < H; r++) rows.push(grid.slice(r * cols, (r + 1) * cols).join(' & '));
  return { tex: `\\begin{array}{${'c'.repeat(cols)}}${rows.join(' \\\\ ')}\\end{array}`, lost };
}
