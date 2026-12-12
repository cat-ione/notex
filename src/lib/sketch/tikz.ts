// A diagram as TikZ: its shapes in a tikzpicture as wide as the text (the diagram was as wide
// as the page's text), y going down as on the page.

import {
  arcAngles, arcPoints, bendPlaces, braceAcross, bracePath, centre, cornerRadius, formPoints, inkPoints, isBox, lineCurve, linePath, lookupIn, markGeom, marksOf, pathAt, pathPlace, pointGeom,
  polygonPoints, rulerTicks, simplify, spiralPoints, strokePx, turn, type Box, type EndMark, type MarkGeom, type Shape,
} from './shapes';
import { parsePlot, plot3dGeometry, plotGeometry, plotLook, VIEW } from './plot';
import { scaleRgb } from './colorscale';
import type { Defs } from '../math/read';

/** A graph's curve colours, as the page has them (the graph's own first). */
const CURVES = ['blue', 'red', 'green!50!black', 'violet', 'cyan!60!black'];
/** A tick label as LaTeX: its minus and its π. */
const tickTex = (l: string) => (/[−π]/.test(l) ? `$${l.replace(/−/g, '-').replace(/π/g, '\\pi')}$` : l);

const n = (v: number) => String(Math.round(v * 10) / 10);
const pt = (x: number, y: number) => `(${n(x)},${n(y)})`;
const WIDTH = ['thin', 'semithick', 'very thick'];
/** A line's marks as arrows.meta's tips. */
const TIP: Record<Exclude<EndMark, 'cross' | 'dbar'>, string> = { arrow: 'To', triangle: 'Latex', bar: 'Bar', dot: 'Circle', circle: 'Circle[open]' };
/** Marks TikZ has no tip for, drawn as they are on the page. */
const drawn = (k: EndMark | null | undefined): k is 'cross' | 'dbar' => k === 'cross' || k === 'dbar';

/** A mark drawn as it is on the page (see markGeom), with the line's options (its width, colour, turn). */
function markTikz(g: MarkGeom, opts: string[]): string[] {
  const o = ['line cap=round', 'line join=round', ...opts].join(', ');
  const out = g.lines.map((l) => `  \\${g.filled ? 'filldraw' : 'draw'}[${o}] ${l.map((p) => pt(p.x, p.y)).join(' -- ')}${g.closed ? ' -- cycle' : ''};`);
  if (g.circle) out.push(`  \\${g.filled ? 'fill' : 'draw'}[${o}] ${pt(g.circle.c.x, g.circle.c.y)} circle[radius=${n(g.circle.r)}];`);
  return out;
}

/** A box with round corners (`r` round), as TikZ's curves: the page's corners, as they are drawn there. */
function roundRect(b: Box, r: number): string {
  const k = r * 0.5523, { x, y, w, h } = b;
  return [
    `${pt(x + r, y)} -- ${pt(x + w - r, y)} .. controls ${pt(x + w - r + k, y)} and ${pt(x + w, y + r - k)} .. ${pt(x + w, y + r)}`,
    `-- ${pt(x + w, y + h - r)} .. controls ${pt(x + w, y + h - r + k)} and ${pt(x + w - r + k, y + h)} .. ${pt(x + w - r, y + h)}`,
    `-- ${pt(x + r, y + h)} .. controls ${pt(x + r - k, y + h)} and ${pt(x, y + h - r + k)} .. ${pt(x, y + h - r)}`,
    `-- ${pt(x, y + r)} .. controls ${pt(x, y + r - k)} and ${pt(x + r - k, y)} .. cycle`,
  ].join(' ');
}
/** The TikZ libraries the marks of `tikz` (a diagram's) need, if any (arrows.meta, decorations.markings). */
export const marksLibraries = (tikz: string) =>
  [/-\{|\}-|\\arrow\{/.test(tikz) && 'arrows.meta', /markings/.test(tikz) && 'decorations.markings'].filter((x): x is string => !!x);

/**
 * The tikzpicture for a diagram `w` wide. `color` turns an ink into a TikZ colour (null: the
 * text colour); `text` escapes a label (its $math$ kept).
 */
export function diagramTikz(shapes: Shape[], w: number, color: (c: string) => string, text: (s: string) => string, defs?: Defs): string[] {
  const find = lookupIn(shapes);
  /** A graph's function's colour, as curveColor has it on the page: its own, else the graph's first, then the others. */
  const curve = (s: { color?: string; colors?: (string | null)[] }, i: number) => {
    if (i < 0) return 'black';
    const own = s.colors?.[i];
    if (own != null) return own ? color(own) : 'black';
    return i === 0 && s.color ? color(s.color) : CURVES[i % CURVES.length];
  };
  const k = (1 / Math.max(1, w)).toFixed(6);
  const out = [`\\begin{tikzpicture}[x=${k}\\linewidth, y=-${k}\\linewidth]`];
  for (const s of shapes) {
    const st = [WIDTH[(s.width ?? 2) - 1], ...(s.dash ? [s.dash === 'dot' ? 'dotted' : 'dashed'] : []), ...(s.color ? [color(s.color)] : [])];
    const fill = 'fill' in s && s.fill ? [`fill=${s.color ? color(s.color) : 'black'}!12`] : [];
    // (a turned box: round its middle; TikZ turns the other way round, as its y goes up)
    const rot = isBox(s) && s.k !== 'plot' && s.rot ? s.rot : 0;
    const spin = rot && isBox(s) ? [`rotate around={${n(-rot)}:${pt(s.x + s.w / 2, s.y + s.h / 2)}}`] : [];
    const turned = rot ? `, rotate=${n(-rot)}` : '';
    const opt = (more: string[] = []) => `[${[...st, ...spin, ...more].join(', ')}]`;
    const label = (x: number, y: number) => ('label' in s && s.label ? [`\\node[align=center${turned}${s.color ? `, ${color(s.color)}` : ''}] at ${pt(x, y)} {${text(s.label)}};`] : []);
    switch (s.k) {
      case 'ink': {
        // (fewer points: TikZ smooths between them)
        const ps = inkPoints({ ...s, pts: simplify(s.pts, 1.2) });
        if (s.hl) {
          out.push(`  \\draw[line width=6pt, line cap=round, opacity=0.35, ${s.color ? color(s.color) : 'yellow'}] plot[smooth, tension=0.4] coordinates {${ps.map((p) => pt(p.x, p.y)).join(' ')}};`);
          break;
        }
        if (ps.length === 1) out.push(`  \\fill${s.color ? `[${color(s.color)}]` : ''} ${pt(ps[0].x, ps[0].y)} circle[radius=1pt];`);
        else out.push(`  \\draw${opt(['line cap=round', 'line join=round'])} plot[smooth, tension=0.4] coordinates {${ps.map((p) => pt(p.x, p.y)).join(' ')}};`);
        break;
      }
      case 'line': {
        const path = linePath(s, find), curve = lineCurve(s, find), w = strokePx(s.width);
        const m = marksOf(s);
        // (a cross or two bars have no tip in TikZ: drawn as they are on the page, after the line)
        const own = (k: EndMark | null | undefined) => (k && !drawn(k) ? k : null);
        const ma = own(m.a), mb = own(m.b), mm = own(m.mid);
        // (arrowheads as TikZ's own -> where that's all there is; else arrows.meta's tips, and a mark
        // in the middle put there by decorations.markings)
        const plain = (!ma || ma === 'arrow') && (!mb || mb === 'arrow') && !mm;
        const tip = plain ? `${ma ? '<' : ''}-${mb ? '>' : ''}` : `{${ma ? TIP[ma] : ''}}-{${mb ? TIP[mb] : ''}}`;
        const mid = mm ? [`postaction={decorate, decoration={markings, mark=at position 0.5 with {\\arrow{${TIP[mm]}}}}}`] : [];
        const style = `fill=white, inner sep=1.5pt${s.color ? `, ${color(s.color)}` : ''}`;
        // (a wave, a zigzag or a spring: the points the page draws it through)
        const formed = s.form && s.form !== 'ruler' ? formPoints(curve, s.form, w) : null;
        if (formed || path.length > 2) {
          // (bent: its label at the middle of the whole path, not of one of its segments)
          // (smooth: a curve through them, as plot draws it)
          const c = pathAt(curve, 0.5);
          const route = formed ? formed.map((p) => pt(p.x, p.y)).join(' -- ') : s.smooth ? `plot[smooth, tension=0.5] coordinates {${path.map((p) => pt(p.x, p.y)).join(' ')}}` : path.map((p) => pt(p.x, p.y)).join(' -- ');
          out.push(`  \\draw${opt([tip, ...mid, ...(formed ? ['line join=round'] : [])])} ${route};`, ...(s.label ? [`  \\node[${style}] at ${pt(c.x, c.y)} {${text(s.label)}};`] : []));
        } else {
          const [a, b] = path;
          const lbl = s.label ? ` node[midway, ${style}] {${text(s.label)}}` : '';
          out.push(`  \\draw${opt([tip, ...mid])} ${pt(a.x, a.y)} --${lbl} ${pt(b.x, b.y)};`);
        }
        const marks: MarkGeom[] = [];
        if (drawn(m.a)) marks.push(markGeom(m.a, curve[1], curve[0], w));
        if (drawn(m.b)) marks.push(markGeom(m.b, curve[curve.length - 2], curve[curve.length - 1], w));
        if (drawn(m.mid)) {
          const h = pathPlace(curve, 0.5);
          marks.push(markGeom(m.mid, curve[h.i], h.p, w, true));
        }
        if (m.bends) for (const b of bendPlaces(s, find)) marks.push(markGeom(m.bends, b.from, b.at, w));
        const plainSt = st.filter((x) => x !== 'dashed' && x !== 'dotted');
        for (const g of marks) out.push(...markTikz(g, plainSt));
        // (a ruler: its ticks, every fifth numbered)
        if (s.form === 'ruler')
          for (const t of rulerTicks(curve)) {
            out.push(`  \\draw[thin${s.color ? `, ${color(s.color)}` : ''}] ${pt(t.a.x, t.a.y)} -- ${pt(t.b.x, t.b.y)};`);
            if (t.at) out.push(`  \\node[font=\\tiny, inner sep=0${s.color ? `, ${color(s.color)}` : ''}] at ${pt(t.at.x, t.at.y)} {${t.n}};`);
          }
        break;
      }
      case 'rect':
        // (round corners: drawn as the page has them)
        if (s.round) out.push(`  \\draw${opt(fill)} ${roundRect(s, cornerRadius(s))};`, ...label(centre(s).x, centre(s).y).map((l) => '  ' + l));
        else out.push(`  \\draw${opt(['rounded corners=1pt', ...fill])} ${pt(s.x, s.y)} rectangle ${pt(s.x + s.w, s.y + s.h)};`, ...label(centre(s).x, centre(s).y).map((l) => '  ' + l));
        break;
      case 'spiral': {
        const c = centre(s);
        out.push(`  \\draw${opt(['line cap=round'])} plot[smooth, tension=0.5] coordinates {${spiralPoints(s, 24).map((p) => pt(p.x, p.y)).join(' ')}};`, ...label(c.x, c.y).map((l) => '  ' + l));
        break;
      }
      case 'point': {
        // (its sign as the page draws it; its label at its right)
        out.push(...markTikz(pointGeom(s), [WIDTH[Math.min(2, s.width ?? 2) - 1], ...(s.color ? [color(s.color)] : []), ...spin]));
        if (s.label) out.push(`  \\node[anchor=west, inner sep=1pt${s.color ? `, ${color(s.color)}` : ''}] at ${pt(s.x + s.w + 3, s.y + s.h / 2)} {${text(s.label)}};`);
        break;
      }
      case 'ellipse': {
        const c = centre(s);
        out.push(`  \\draw${opt(fill)} ${pt(c.x, c.y)} ellipse [x radius=${n(s.w / 2)}, y radius=${n(s.h / 2)}];`, ...label(c.x, c.y).map((l) => '  ' + l));
        break;
      }
      case 'diamond': {
        const c = centre(s);
        out.push(`  \\draw${opt(fill)} ${pt(c.x, s.y)} -- ${pt(s.x + s.w, c.y)} -- ${pt(c.x, s.y + s.h)} -- ${pt(s.x, c.y)} -- cycle;`, ...label(c.x, c.y).map((l) => '  ' + l));
        break;
      }
      case 'brace': {
        // (the page's curves, as TikZ writes them; its label beyond its point)
        const path = bracePath(s, (x, y) => pt(x, y)).replace(/^M/, '').replace(/C(\([^)]*\)) (\([^)]*\)) (\([^)]*\))/g, ' .. controls $1 and $2 .. $3').replace(/L/g, ' -- ');
        const across = braceAcross(s), c = centre(s);
        out.push(`  \\draw${opt(['line cap=round'])} ${path};`);
        if (s.label) out.push(`  \\node[${across ? 'anchor=north' : 'anchor=west'}${turned}${s.color ? `, ${color(s.color)}` : ''}] at ${across ? pt(c.x, s.y + s.h) : pt(s.x + s.w, c.y)} {${text(s.label)}};`);
        break;
      }
      case 'arc': {
        // (TikZ measures angles the other way round, its y going up: so each angle's negative)
        const c = centre(s), [a] = arcAngles(s), p = arcPoints(s, 1)[0];
        let b = arcAngles(s)[1];
        while (b <= a) b += 360;
        const arc = `${pt(p.x, p.y)} arc[start angle=${n(-a)}, end angle=${n(-b)}, x radius=${n(s.w / 2)}, y radius=${n(s.h / 2)}]`;
        out.push(`  \\draw${opt(s.pie ? ['line join=round', ...fill] : [])} ${s.pie ? `${pt(c.x, c.y)} -- ${arc} -- cycle` : arc};`, ...label(c.x, c.y).map((l) => '  ' + l));
        break;
      }
      case 'polygon': {
        const c = centre(s);
        out.push(`  \\draw${opt(['line join=round', ...fill])} ${polygonPoints(s).map((p) => pt(p.x, p.y)).join(' -- ')} -- cycle;`, ...label(c.x, c.y).map((l) => '  ' + l));
        break;
      }
      case 'plot': {
        const spec = parsePlot(s.label ?? '', { defs, values: s.params, hidden: s.hidden, tables: s.tables, meets: s.meets, floor: s.floor });
        if (spec.three) {
          // a 3D graph as on the page: the box's back, each patch shaded, back to front
          const g = plot3dGeometry(spec, s, s.view ?? VIEW, 18);
          for (const l of g.grid) out.push(`  \\draw[gray!25, very thin] ${pt(l.x1, l.y1)} -- ${pt(l.x2, l.y2)};`);
          for (const l of g.back) out.push(`  \\draw[gray!60, thin] ${pt(l.x1, l.y1)} -- ${pt(l.x2, l.y2)};`);
          for (const q of g.patches) {
            const col = curve(s, q.i);
            if (q.dot) {
              const [x, y] = q.d.slice(1).split(',').map(Number);
              out.push(`  \\fill[${col}] ${pt(x, y)} circle[radius=1.5pt];`);
              continue;
            }
            if (q.line) {
              const [a, b] = q.d.slice(1).split('L').map((c) => c.split(',').map(Number));
              out.push(`  \\draw[${col}, ${q.thin ? 'thin' : 'semithick'}, line cap=round] ${pt(a[0], a[1])} -- ${pt(b[0], b[1])};`);
              continue;
            }
            const ps = q.d.slice(1, -1).split('L').map((c) => c.split(',').map(Number));
            // (as on the page: a grid's edges show, a traced surface's are its own colour)
            // (or, coloured by height, its height's colour: shaded the same)
            const [r, gr, bl] = scaleRgb(q.h).map((v) => Math.round(v * (0.55 + q.lit * 0.45)));
            const fill = s.colorScale ? `{rgb,255:red,${r};green,${gr};blue,${bl}}` : `${col}!${Math.round(25 + q.lit * 75)}!black`;
            // (see-through as on the page)
            out.push(`  \\filldraw[draw=${q.mesh ? 'black!25' : fill}, very thin, fill=${fill}${(s.opacity ?? 0.75) < 1 ? `, fill opacity=${s.opacity ?? 0.75}, draw opacity=${s.opacity ?? 0.75}` : ''}] ${ps.map(([x, y]) => pt(x, y)).join(' -- ')} -- cycle;`);
          }
          const anchor = { start: ', anchor=west', end: ', anchor=east', middle: '' };
          for (const t of g.ticks) out.push(`  \\node[font=\\tiny, gray${anchor[t.anchor]}] at ${pt(t.x, t.y - 3)} {${tickTex(t.label)}};`);
          for (const t of g.names) out.push(`  \\node[font=\\scriptsize] at ${pt(t.x, t.y - 3)} {$${t.label}$};`);
          // (coloured by height: its key, as on the page, a bar from the floor's height up to its top's)
          if (s.colorScale) {
            const bx = g.area.x + g.area.w - 12, by = g.area.y + g.area.h * 0.2, bh = g.area.h * 0.5, rgb = (t: number) => `{rgb,255:red,${scaleRgb(t)[0]};green,${scaleRgb(t)[1]};blue,${scaleRgb(t)[2]}}`;
            for (let k = 0; k < 4; k++) out.push(`  \\shade[bottom color=${rgb(k / 4)}, top color=${rgb((k + 1) / 4)}] ${pt(bx, by + bh * (1 - k / 4))} rectangle ${pt(bx + 7, by + bh * (1 - (k + 1) / 4))};`);
            const [z0, z1] = g.frame.ranges[2], num = (v: number) => String(+v.toFixed(Math.max(0, 2 - Math.floor(Math.log10(z1 - z0 || 1)))));
            out.push(`  \\node[font=\\tiny, gray, anchor=east] at ${pt(bx - 2, by)} {$${num(z1)}$};`, `  \\node[font=\\tiny, gray, anchor=east] at ${pt(bx - 2, by + bh)} {$${num(z0)}$};`);
          }
          break;
        }
        // its grid, axes and tick labels; each curve as the points it's drawn through
        const g = plotGeometry(spec, s, 120, plotLook(s));
        for (const l of g.grid) out.push(`  \\draw[gray!25, very thin] ${pt(l.x1, l.y1)} -- ${pt(l.x2, l.y2)};`);
        // (the axes as on the page: arrows at their far ends, the first two being the x and y axes)
        g.axes.forEach((l, k) => out.push(`  \\draw[gray, thin${g.heads && k < 2 ? ', -{Stealth[length=4pt]}' : ''}] ${pt(l.x1, l.y1)} -- ${pt(l.x2, l.y2)};`));
        for (const l of g.tickMarks) out.push(`  \\draw[gray, thin] ${pt(l.x1, l.y1)} -- ${pt(l.x2, l.y2)};`);
        const font = s.axes?.numbers === 'large' ? '\\scriptsize' : s.axes?.numbers === 'small' ? '\\tiny' : '\\tiny';
        for (const t of g.xticks) out.push(`  \\node[font=${font}, gray] at ${pt(t.x, t.y - 3)} {${tickTex(t.label)}};`);
        for (const t of g.yticks) out.push(`  \\node[font=${font}, gray, anchor=east] at ${pt(t.x, t.y - 3)} {${tickTex(t.label)}};`);
        // an inequality's region, shaded as on the page: its cells, one fill
        for (const f of g.fills) {
          const col = curve(s, f.i);
          const cells = f.d.split('M').filter(Boolean).map((cell) => cell.replace(/Z$/, '').split('L').map((q) => q.split(',').map(Number)));
          if (cells.length) out.push(`  \\fill[${col}, opacity=0.18] ${cells.map((c) => `${c.map(([x, y]) => pt(x, y)).join(' -- ')} -- cycle`).join(' ')};`);
        }
        for (const c of g.curves) {
          // (its own line, if it has one)
          const col = curve(s, c.i), look = s.looks?.[c.i], width = look?.width ?? s.width, dash = look?.dash ?? s.dash;
          for (const seg of c.d.split('M').filter(Boolean)) {
            const ps = seg.split('L').map((q) => q.split(',').map(Number)).filter((q) => q.length === 2 && q.every(Number.isFinite));
            // (within the graph's box: what's beyond it is cut off, as on the page)
            const inBox = ps.map(([x, y]) => [x, Math.max(g.area.y, Math.min(g.area.y + g.area.h, y))]);
            if (inBox.length > 1) out.push(`  \\draw[${col}${width ? `, ${WIDTH[width - 1]}` : ''}${dash === 'dot' ? ', dotted' : dash || c.dash ? ', dashed' : ''}] plot coordinates {${inBox.map(([x, y]) => pt(x, y)).join(' ')}};`);
          }
        }
        // the points, as dots (those in the box)
        for (const d of g.dots) {
          if (d.x < g.area.x || d.x > g.area.x + g.area.w || d.y < g.area.y || d.y > g.area.y + g.area.h) continue;
          out.push(`  \\fill[${curve(s, d.i)}] ${pt(d.x, d.y)} circle[radius=1.5pt];`);
        }
        break;
      }
      case 'text':
        if (s.label) out.push(`  \\node[anchor=north west, inner sep=1pt, align=left${turned}${s.color ? `, ${color(s.color)}` : ''}] at ${((q) => pt(q.x, q.y))(turn({ x: s.x, y: s.y }, centre(s), rot))} {${text(s.label).replace(/\n/g, '\\\\ ')}};`);
        break;
    }
  }
  out.push('\\end{tikzpicture}');
  return out;
}
