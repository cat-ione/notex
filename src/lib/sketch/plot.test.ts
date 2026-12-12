import { describe, expect, it } from 'vitest';
import { scaleRgb, SCALE_GLSL } from './colorscale';
import { compile, curveColor, defsKey, niceRange, pan3d, parsePlot, plotGeometry, plot3dGeometry, rangeLine, restricted, solidOf, ticks, trajectories, VIEW, zoom3d } from './plot';

describe('expressions in x', () => {
  it.each([
    ['x^2', 3, 9],
    ['2x + 1', 3, 7],
    ['x(x+1)', 3, 12],
    ['(x+1)(x-1)', 3, 8],
    ['-x^2', 3, -9],
    ['2^3^2', 0, 512],
    ['sin x', Math.PI / 2, 1],
    ['sin 2x', Math.PI / 4, 1],
    ['sin x cos x', Math.PI / 4, 0.5],
    ['sin^2 x + cos^2 x', 1.3, 1],
    ['2 sin(x)', Math.PI / 2, 2],
    ['e^x', 1, Math.E],
    ['exp(-x^2/2)', 0, 1],
    ['ln e', 0, 1],
    ['log 100', 0, 2],
    ['sqrt(x) + |x - 5|', 4, 3],
    ['2pi', 0, 2 * Math.PI],
    ['πx', 1, Math.PI],
    ['1/x', 4, 0.25],
    ['max(x, 2)', 1, 2],
    ['x²', 3, 9],
    ['1.5e2', 0, 150],
    ['2e', 0, 2 * Math.E],
    // as LaTeX writes it
    ['\\frac{1}{2} x^{2}', 2, 2],
    ['\\sqrt{x} \\cdot 3', 4, 6],
    ['\\sin\\left(x\\right)', Math.PI / 2, 1],
    // as typed math writes it (braces in braces)
    ['\\frac{x^{2}}{4}-1', 4, 3],
    ['\\frac{1}{1+x^{2}}', 1, 0.5],
    ['e^{-x^{2}}', 0, 1],
    ['\\sqrt{x^{2}+9}', 4, 5],
    ['\\sqrt[3]{x}', 8, 2],
    ['\\sin^{2}x+\\cos^{2}x', 0.7, 1],
    ['\\operatorname{sgn}x', -3, -1],
    ['\\left|x\\right|', -2, 2],
    ['2\\pi x', 1, 2 * Math.PI],
  ])('%s at %s is %s', (src, x, want) => {
    expect(compile(src)(x)).toBeCloseTo(want, 9);
  });
  it.each([['x +'], ['(x'], ['q^2'], ['x $ 2'], ['sin']])('%s: says what is wrong', (src) => {
    expect(() => compile(src)).toThrow();
  });
});

describe('a graph’s label', () => {
  it('functions one a line (y = and f(x) = or not), ranges for x and y', () => {
    const p = parsePlot('y = sin x\nf(x) = x^2\ncos x; x: -2pi..2pi\ny: -2..2');
    expect(p.fns.map((f) => f.src)).toEqual(['sin x', 'x^2', 'cos x']);
    expect(p.xr[0]).toBeCloseTo(-2 * Math.PI);
    expect(p.xr[1]).toBeCloseTo(2 * Math.PI);
    expect(p.yr).toEqual([-2, 2]);
    expect(p.piTicks).toBe(true);
  });
  it('reads lines typed as math ($LaTeX$), their ranges too', () => {
    const p = parsePlot('$y=\\frac{x^{2}}{4}$\n$x\\in[-2\\pi,2\\pi]$\n$y:-1\\ldots 3$');
    expect(p.fns).toHaveLength(1);
    expect(p.fns[0].f!(2)).toBeCloseTo(1);
    expect(p.fns[0].line).toBe('$y=\\frac{x^{2}}{4}$');
    expect(p.xr[1]).toBeCloseTo(2 * Math.PI);
    expect(p.piTicks).toBe(true);
    expect(p.yr).toEqual([-1, 3]);
    expect(parsePlot('$x:-2..2$').xr).toEqual([-2, 2]);
    expect(parsePlot('$x \\colon (-1, 1)$').xr).toEqual([-1, 1]);
  });
  it('a line that isn’t a function is kept with what’s wrong with it; the default range', () => {
    const p = parsePlot('y = x +\nx^2');
    expect(p.fns[0].f).toBeNull();
    expect(p.fns[0].err).toBeTruthy();
    expect(p.fns[1].f!(2)).toBe(4);
    expect(p.xr).toEqual([-5, 5]);
    expect(p.yr).toBeNull();
  });
});

describe('laying a graph out', () => {
  it('ticks at round steps, or in π', () => {
    expect(ticks(-5, 5, 5).map((t) => t.label)).toEqual(['−4', '−2', '0', '2', '4']);
    expect(ticks(0, 1, 4).map((t) => t.label)).toEqual(['0.0', '0.5', '1.0']);
    expect(ticks(0, 1, 6).map((t) => t.label)).toEqual(['0.0', '0.2', '0.4', '0.6', '0.8', '1.0']);
    expect(ticks(-Math.PI, Math.PI, 4, true).map((t) => t.label)).toEqual(['−π', '−π/2', '0', 'π/2', 'π']);
  });
  it('a curve in the box, the y range fitted to it, the axes where 0 is', () => {
    const g = plotGeometry(parsePlot('x^2\nx: -2..2'), { x: 0, y: 0, w: 212, h: 112 });
    expect(g.curves).toHaveLength(1);
    const pts = [...g.curves[0].d.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)].map((m) => ({ x: +m[1], y: +m[2] }));
    expect(Math.min(...pts.map((p) => p.x))).toBeCloseTo(6, 0);
    expect(Math.max(...pts.map((p) => p.x))).toBeCloseTo(206, 0);
    // the vertex near the bottom (0 is in the range), the ends near the top
    expect(Math.max(...pts.map((p) => p.y))).toBeGreaterThan(95);
    expect(Math.min(...pts.map((p) => p.y))).toBeLessThan(20);
    expect(g.axes[1].x1).toBeCloseTo(106, 0);
  });
  it('an asymptote breaks the curve rather than joining its two sides', () => {
    const g = plotGeometry(parsePlot('1/x\ny: -5..5'), { x: 0, y: 0, w: 200, h: 100 }, 201);
    expect(g.curves[0].d.match(/M/g)!.length).toBeGreaterThanOrEqual(2);
  });
  it('what is wrong is said', () => {
    expect(plotGeometry(parsePlot('y = 2 +'), { x: 0, y: 0, w: 100, h: 100 }).errors).toHaveLength(1);
  });
});

describe('a line’s marks in LaTeX', () => {
  it('an arrow is TikZ’s own; other marks are arrows.meta’s tips, and one in the middle a marking; dots are dotted', async () => {
    const { diagramTikz, marksLibraries } = await import('./tikz');
    const { lineShape, withMarks } = await import('./shapes');
    const plain = lineShape({ x: 0, y: 0 }, { x: 100, y: 0 }, 'both', { dash: 'dot' });
    const own = withMarks(lineShape({ x: 0, y: 0 }, { x: 100, y: 0 }, 'end'), { a: 'bar', b: 'triangle', mid: 'arrow' });
    const tex = diagramTikz([plain, own], 200, (c) => c, (t) => t).join('\n');
    expect(tex).toContain('\\draw[semithick, dotted, <->] (0,0) -- (100,0);');
    expect(tex).toContain('\\draw[semithick, {Bar}-{Latex}, postaction={decorate, decoration={markings, mark=at position 0.5 with {\\arrow{To}}}}] (0,0) -- (100,0);');
    expect(marksLibraries(tex)).toEqual(['arrows.meta', 'decorations.markings']);
    expect(marksLibraries(diagramTikz([plain], 200, (c) => c, (t) => t).join('\n'))).toEqual([]);
  });

  it('a brace is the page’s curves, its point down when it lies across, its label under it', async () => {
    const { diagramTikz } = await import('./tikz');
    const { boxShape, bracePath } = await import('./shapes');
    const b = boxShape('brace', { x: 0, y: 0, w: 200, h: 20 }, { label: 'n' });
    // (its ends at the top corners, its point at the middle of the bottom)
    const d = bracePath(b);
    expect(d.startsWith('M0,0')).toBe(true);
    expect(d).toContain('100,20');
    expect(d.endsWith('200,0')).toBe(true);
    const tex = diagramTikz([b], 200, (c) => c, (t) => t).join('\n');
    expect(tex).toMatch(/\\draw\[semithick, line cap=round\] \(0,0\) \.\. controls \(0,10\) and \(0,10\) \.\. \(20,10\) -- /);
    expect(tex).toContain('\\node[anchor=north] at (100,20) {n};');
    // (standing up: its point at the middle of its right side)
    expect(bracePath(boxShape('brace', { x: 0, y: 0, w: 20, h: 200 }))).toContain('20,100');
  });

  it('an arc is TikZ’s arc, its angles the other way round; a pie slice goes from its middle and back', async () => {
    const { diagramTikz } = await import('./tikz');
    const { boxShape } = await import('./shapes');
    const a = { ...boxShape('arc', { x: 0, y: 0, w: 100, h: 60 }), from: 30, to: 120 };
    const tex = diagramTikz([a, { ...a, pie: true as const }], 200, (c) => c, (t) => t).join('\n');
    expect(tex).toMatch(/\\draw\[semithick\] \([\d.]+,[\d.]+\) arc\[start angle=-30, end angle=-120, x radius=50, y radius=30\];/);
    expect(tex).toMatch(/\\draw\[semithick, line join=round\] \(50,30\) -- \([\d.]+,[\d.]+\) arc\[start angle=-30, end angle=-120, x radius=50, y radius=30\] -- cycle;/);
  });

  it('a turned box is turned round its middle, its label with it', async () => {
    const { diagramTikz } = await import('./tikz');
    const { boxShape } = await import('./shapes');
    const b = { ...boxShape('rect', { x: 0, y: 0, w: 100, h: 20 }, { label: 'A' }), rot: 30 };
    const tex = diagramTikz([b], 200, (c) => c, (t) => t).join('\n');
    expect(tex).toContain('\\draw[semithick, rotate around={-30:(50,10)}, rounded corners=1pt] (0,0) rectangle (100,20);');
    expect(tex).toContain('\\node[align=center, rotate=-30] at (50,10) {A};');
  });

  it('a bent line goes through its bend points, its label at the middle of the whole line', async () => {
    const { diagramTikz } = await import('./tikz');
    const { lineShape } = await import('./shapes');
    const l = { ...lineShape({ x: 0, y: 0 }, { x: 100, y: 100 }, 'end'), label: 'f', via: [{ x: 100, y: 0 }] };
    const tex = diagramTikz([l], 200, (c) => c, (t) => t).join('\n');
    expect(tex).toContain('\\draw[semithick, ->] (0,0) -- (100,0) -- (100,100);');
    expect(tex).toContain('\\node[fill=white, inner sep=1.5pt] at (100,0) {f};');
  });
});

describe('a graph in LaTeX', () => {
  it('its axes, ticks and curves (each a plot through its points)', async () => {
    const { diagramTikz } = await import('./tikz');
    const { boxShape } = await import('./shapes');
    const s = boxShape('plot', { x: 0, y: 0, w: 200, h: 120 }, { label: 'y = sin x\ny = cos x\nx: -pi..pi' });
    const tex = diagramTikz([s], 200, (c) => c, (t) => t).join('\n');
    expect(tex.match(/plot coordinates/g)).toHaveLength(2);
    expect(tex).toContain(String.raw`{$-\pi$}`);
    expect(tex).toContain('draw[blue');
    expect(tex).toContain('draw[red');
  });
});

describe('a curve’s own part and line', () => {
  it('a curve with braces after it is drawn only where they hold, as typed math writes them or as typed', () => {
    expect(restricted(String.raw`y=x^2\left\{0<x<2\right\}`)).toEqual({ text: 'y=x^2', where: '0<x<2' });
    expect(restricted(String.raw`y = x^2 \{x \ge 1\}`)).toEqual({ text: 'y = x^2', where: String.raw`x \ge 1` });
    // (its closing brace not typed yet)
    expect(restricted(String.raw`y=x\{0<x<2`)).toEqual({ text: 'y=x', where: '0<x<2' });
    const f = parsePlot(String.raw`$y=x^2\left\{0<x<2\right\}$`).fns[0];
    expect(f.err).toBeUndefined();
    expect([f.f!(1), f.f!(3), f.f!(-1)]).toEqual([1, NaN, NaN]);
    // (what holds may be about y too, and a curve by a parameter keeps to it as well)
    const g = parsePlot(String.raw`$y = 2x \{y < 2\}$`).fns[0];
    expect([g.f!(0.5), g.f!(2)]).toEqual([1, NaN]);
    const c = parsePlot(String.raw`$(\cos t, \sin t) \{x > 0\}$`).fns[0];
    expect(c.curve!.at(0)).toEqual([1, 0, 0]);
    expect(c.curve!.at(Math.PI).every(Number.isNaN)).toBe(true);
    // (a curve's part said with an equation: why it can't be)
    expect(parsePlot(String.raw`$y = x \{x = 1\}$`).fns[0].err).toMatch(/inequalities/);
  });

  it('laid out, the curve goes no further than its part', () => {
    const g = plotGeometry(parsePlot('$y = x \\{0 < x < 2\\}$\nx: -5..5\ny: -5..5'), { x: 0, y: 0, w: 200, h: 200 });
    const xs = g.curves[0].d.split(/[ML]/).filter(Boolean).map((p) => +p.split(',')[0]);
    expect(Math.min(...xs)).toBeGreaterThan(95);
    expect(Math.max(...xs)).toBeLessThan(145);
  });

  it('each curve’s own line goes to LaTeX: thick, dashed or dotted', async () => {
    const { diagramTikz } = await import('./tikz');
    const { boxShape } = await import('./shapes');
    const s = { ...boxShape('plot', { x: 0, y: 0, w: 200, h: 120 }, { label: 'y = sin x\ny = cos x\ny = x' }), looks: [{ width: 3 as const }, { dash: 'dot' as const }, null] };
    const tex = diagramTikz([s], 200, (c) => c, (t) => t).join('\n');
    const draws = tex.split('\n').filter((l) => l.includes('plot coordinates'));
    expect(draws[0]).toMatch(/^\s*\\draw\[blue, very thick\]/);
    expect(draws[1]).toMatch(/^\s*\\draw\[red, dotted\]/);
    expect(draws[2]).toMatch(/^\s*\\draw\[green!50!black\]/);
  });
});

describe('a graph’s axes', () => {
  const spec = parsePlot('y = x\nx: -5..5\ny: -5..5'), box = { x: 0, y: 0, w: 300, h: 200 };
  it('cross where 0 is as usual; at the edges or as a frame, along the left and bottom (and the frame round), or none', () => {
    const usual = plotGeometry(spec, box);
    expect(usual.axes).toHaveLength(2);
    expect(usual.axes[0].y1).toBeCloseTo(100, 0);
    const edges = plotGeometry(spec, box, undefined, { style: 'edges' });
    expect(edges.axes[0].y1).toBeCloseTo(185, 0);
    expect(edges.axes[1].x1).toBeCloseTo(32, 0);
    // (ticks marked into the graph, and 0 numbered, as the axes don't cross there)
    expect(edges.tickMarks.length).toBeGreaterThan(4);
    expect(edges.xticks.some((t) => t.label === '0')).toBe(true);
    expect(plotGeometry(spec, box, undefined, { style: 'frame' }).axes).toHaveLength(4);
    const none = plotGeometry(spec, box, undefined, { style: 'none' });
    expect([none.axes.length, none.xticks.length, none.heads]).toEqual([0, 0, '']);
  });

  it('with arrows at their ends, more or fewer ticks, small ticks between, no numbers or no grid', () => {
    expect(plotGeometry(spec, box, undefined, { arrows: true }).heads).toMatch(/^M[\d.]+,[\d.]+L/);
    const n = (look: object) => plotGeometry(spec, { ...box, w: 600 }, undefined, look).xticks.length;
    expect(n({ ticks: 2 })).toBeGreaterThan(n({}));
    expect(n({ ticks: -2 })).toBeLessThan(n({}));
    const minor = plotGeometry(spec, box, undefined, { minor: true });
    const long = minor.tickMarks.filter((l) => Math.hypot(l.x2 - l.x1, l.y2 - l.y1) > 4).length;
    expect(minor.tickMarks.length).toBeGreaterThan(long * 3);
    expect(plotGeometry(spec, box, undefined, { numbers: 'none' }).yticks).toHaveLength(0);
    expect(plotGeometry(spec, box, undefined, { grid: false }).grid).toHaveLength(0);
  });

  it('go to LaTeX as they are drawn: arrows, marks and the size of the numbers', async () => {
    const { diagramTikz } = await import('./tikz');
    const { boxShape } = await import('./shapes');
    const s = { ...boxShape('plot', { x: 0, y: 0, w: 200, h: 120 }, { label: 'y = x' }), axes: { arrows: true as const, numbers: 'large' as const, style: 'frame' as const } };
    const tex = diagramTikz([s], 200, (c) => c, (t) => t).join('\n');
    expect(tex.match(/-\{Stealth\[length=4pt\]\}/g)).toHaveLength(2);
    expect(tex).toContain('font=\\scriptsize');
  });
});

describe('trajectories in a vector field', () => {
  const box = { x: 0, y: 0, w: 300, h: 200 }, area = { x: 6, y: 6, w: 288, h: 188 };
  const at = (x: number, y: number) => ({ x: area.x + ((x + 3) / 6) * area.w, y: area.y + area.h - ((y + 2) / 4) * area.h });
  it('go round a centre once and close, each with its arrowhead', () => {
    const d = trajectories((x, y) => [y, -x], [[1, 0]], [-3, 3], [-2, 2], area, at);
    const paths = d.split('M').filter(Boolean);
    // (the orbit, then its head)
    expect(paths).toHaveLength(2);
    const pts = paths[0].split('L').map((q) => q.split(',').map(Number));
    expect(Math.hypot(pts[0][0] - pts.at(-1)![0], pts[0][1] - pts.at(-1)![1])).toBeLessThan(1);
    // (radius 1 all the way round)
    const r = pts.map(([px, py]) => Math.hypot(((px - area.x) / area.w) * 6 - 3, 2 - ((py - area.y) / area.h) * 4));
    expect(Math.max(...r.map((v) => Math.abs(v - 1)))).toBeLessThan(0.02);
  });

  it('go both ways from a start until they leave the graph, and none starts where the field is nothing', () => {
    const d = trajectories((x, y) => [x, -y], [[0.5, 1]], [-3, 3], [-2, 2], area, at);
    const pts = d.split('M')[1].split('L').map((q) => q.split(',').map(Number));
    // (from the top, in towards the x axis, then out to the right)
    expect(pts[0][1]).toBeLessThan(area.y + 20);
    expect(pts.at(-1)![0]).toBeGreaterThan(area.x + area.w - 5);
    expect(trajectories(() => [0, 0], [[1, 1]], [-3, 3], [-2, 2], area, at)).toBe('');
  });

  it('are drawn with a graph’s vector field when it says so, from points spread over it when none are given', () => {
    const spec = parsePlot('$\\left(y,-x\\right)$\nx: -3..3\ny: -2..2');
    const plain = plotGeometry(spec, box).curves[0].d, flow = plotGeometry(spec, box, undefined, { flow: true }).curves[0].d;
    expect(flow.length).toBeGreaterThan(plain.length * 2);
    expect(flow.startsWith(plain)).toBe(true);
  });
});

describe('a 3D graph', () => {
  it('is one when a line uses y: z = …, f(x, y) = …, or just the expression', () => {
    for (const src of ['z = x^2 + y^2', 'f(x, y) = x y', 'sin x cos y', String.raw`$z=\sqrt{x^{2}+y^{2}}$`]) expect(parsePlot(src).three).toBe(true);
    for (const src of ['y = x^2', 'x^2', 'f(x) = sin x']) expect(parsePlot(src).three).toBeFalsy();
    const p = parsePlot('z = x^2 + y^2');
    expect(p.fns[0].f!(1, 2)).toBe(5);
  });
  it('its ranges: x and y where they go (y as x unless set), z the height shown', () => {
    expect(parsePlot('x y\nx: -2..2')).toMatchObject({ xr: [-2, 2], yr: [-2, 2], zr: null });
    expect(parsePlot('x y\nx: -2..2\ny: 0..1\nz: -1..1')).toMatchObject({ xr: [-2, 2], yr: [0, 1], zr: [-1, 1] });
  });
  it('a curve among surfaces is a surface too (y = x: the same at every height)', () => {
    const p = parsePlot('z = x y\ny = x');
    expect(p.three).toBe(true);
    expect(p.fns[1]).toMatchObject({ solve: 'y' });
    expect(p.fns[1].err).toBeUndefined();
  });
  it('is laid out as patches back to front inside its box, with the box’s back and ticks', async () => {
    const { plot3dGeometry } = await import('./plot');
    const box = { x: 10, y: 20, w: 300, h: 200 };
    const g = plot3dGeometry(parsePlot('z = x^2 + y^2\nx: -1..1'), box, [-55, 28], 10);
    expect(g.patches).toHaveLength(100);
    const xs = g.patches.flatMap((q) => [...q.d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]));
    for (const [x, y] of xs) {
      expect(x).toBeGreaterThanOrEqual(box.x);
      expect(x).toBeLessThanOrEqual(box.x + box.w);
      expect(y).toBeGreaterThanOrEqual(box.y);
      expect(y).toBeLessThanOrEqual(box.y + box.h);
    }
    expect(g.back).toHaveLength(12);
    expect(g.names.map((n) => n.label)).toEqual(['x', 'y', 'z']);
    for (const q of g.patches) expect(q.lit).toBeGreaterThanOrEqual(0), expect(q.lit).toBeLessThanOrEqual(1);
  });
  it('turned, it is drawn from the other side (the patches in another order)', async () => {
    const { plot3dGeometry } = await import('./plot');
    const spec = parsePlot('z = x');
    const a = plot3dGeometry(spec, { x: 0, y: 0, w: 300, h: 200 }, [-55, 28], 4);
    const b = plot3dGeometry(spec, { x: 0, y: 0, w: 300, h: 200 }, [125, 28], 4);
    expect(b.patches.map((q) => q.d)).not.toEqual(a.patches.map((q) => q.d));
  });
  it('is drawn in LaTeX as shaded patches', async () => {
    const { diagramTikz } = await import('./tikz');
    const { boxShape } = await import('./shapes');
    const s = boxShape('plot', { x: 0, y: 0, w: 300, h: 200 }, { label: 'z = x^2 - y^2' });
    const tex = diagramTikz([s], 200, (c) => c, (t) => t).join('\n');
    expect(tex.match(/\\filldraw\[/g)!.length).toBeGreaterThan(100);
    expect(tex).toContain('{$z$}');
  });
});

describe('equations in a graph', () => {
  it('one solved for a variable is drawn from it: y = …, x = …, z = …, either way round', () => {
    expect(parsePlot('x = y^2').three).toBeFalsy();
    expect(parsePlot('x = y^2').fns[0].solve).toBe('x');
    expect(parsePlot('x^2 = y').fns[0]).toMatchObject({ solve: 'y', src: 'x^2' });
    const p = parsePlot('x = zy');
    expect(p.three).toBe(true);
    expect(p.fns[0].solve).toBe('x');
    expect(p.fns[0].f!(0, 2, 3)).toBe(6);
    expect(parsePlot(String.raw`$x=\frac{y}{z}$`).fns[0]).toMatchObject({ solve: 'x' });
  });
  it('any other is traced where it holds: 0 on it', () => {
    const c = parsePlot('x^2 + y^2 = 1');
    expect(c.three).toBeUndefined();
    expect(c.fns[0].solve).toBeNull();
    expect(c.fns[0].f!(0.6, 0.8)).toBeCloseTo(0);
    // (y on both sides: an equation, not a mistake)
    expect(parsePlot('y = x y').fns[0]).toMatchObject({ solve: null });
    const s = parsePlot('x^2 + y^2 + z^2 = 4');
    expect(s.three).toBe(true);
    expect(s.fns[0].f!(0, 0, 2)).toBeCloseTo(0);
  });
  it('says what’s wrong: z in an expression, no variable, two =', () => {
    expect(parsePlot('x z').fns[0].err).toMatch(/equation/);
    expect(parsePlot('1 = 2').fns[0].err).toMatch(/nothing/);
    expect(parsePlot('x = y = 1').fns[0].err).toMatch(/one =/);
  });
  it('a circle is traced as one closed, round line, framed on it when no range is written', () => {
    const g = plotGeometry(parsePlot('x^2 + y^2 = 1'), { x: 0, y: 0, w: 312, h: 212 });
    const d = g.curves[0].d;
    expect(d.match(/M/g)).toHaveLength(1);
    const pts = [...d.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)].map((m) => ({ x: +m[1], y: +m[2] }));
    expect(Math.hypot(pts[0].x - pts.at(-1)!.x, pts[0].y - pts.at(-1)!.y)).toBeLessThan(1);
    // as wide as it's tall (the same scale both ways), and filling much of the box
    const w = Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x));
    const h = Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y));
    expect(w / h).toBeCloseTo(1, 1);
    expect(h).toBeGreaterThan(120);
  });
  it('x = y^2 is drawn sideways, x from y', () => {
    const g = plotGeometry(parsePlot('x = y^2\nx: -1..4\ny: -2..2'), { x: 0, y: 0, w: 212, h: 112 });
    const pts = [...g.curves[0].d.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)].map((m) => ({ x: +m[1], y: +m[2] }));
    // its tip at x = 0, the middle of y; its ends at x = 4, top and bottom
    const tip = pts.reduce((a, p) => (p.x < a.x ? p : a));
    // (to within a sample's step)
    expect(Math.abs(g.at(0, 0).x - tip.x)).toBeLessThan(1.5);
    expect(Math.abs(tip.y - g.at(0, 0).y)).toBeLessThan(1.5);
  });
  it('the lines traced join across cells, and a pole is not taken for a zero', async () => {
    const { contour } = await import('./plot');
    expect(contour((x, y) => x * x + y * y - 1, [-2, 2], [-2, 2], 40, 40)).toHaveLength(1);
    // 1/x changes sign across x = 0 but is never 0 there
    expect(contour((x) => 1 / x, [-2, 2], [-2, 2], 41, 40)).toHaveLength(0);
  });
  it('x = zy in 3D: patches cut cleanly where it leaves the box, none outside it', async () => {
    const { plot3dGeometry } = await import('./plot');
    const box = { x: 0, y: 0, w: 300, h: 220 };
    const g = plot3dGeometry(parsePlot('x = zy\nx: -2..2'), box, [-55, 28], 16);
    expect(g.patches.length).toBeGreaterThan(100);
    expect(g.patches.every((q) => q.mesh)).toBe(true);
    for (const q of g.patches) for (const m of q.d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)) {
      expect(+m[1]).toBeGreaterThanOrEqual(0);
      expect(+m[1]).toBeLessThanOrEqual(300);
    }
    // (some cut: more than four corners)
    expect(g.patches.some((q) => q.d.split('L').length > 4)).toBe(true);
  });
  it('a sphere is traced, round (each side of the box as long as its range), framed on it', async () => {
    const { plot3dGeometry } = await import('./plot');
    const g = plot3dGeometry(parsePlot('x^2 + y^2 + z^2 = 1'), { x: 0, y: 0, w: 300, h: 300 }, [0, 0]);
    expect(g.patches.length).toBeGreaterThan(300);
    expect(g.patches.some((q) => q.mesh)).toBe(false);
    // looking at it level: a disc as wide as it's tall
    const pts = g.patches.flatMap((q) => [...q.d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]));
    const w = Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0]));
    const h = Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1]));
    expect(w / h).toBeCloseTo(1, 1);
    expect(w).toBeGreaterThan(120);
  });
});

describe('a 3D graph’s colours by height and contours on its floor', () => {
  it('its contour lines are drawn on the box’s floor, thin, in each surface’s colour, when it says so', () => {
    const plain = solidOf(parsePlot('z = x^2 + y^2\nx: -2..2'), 24);
    const floor = solidOf(parsePlot('z = x^2 + y^2\nx: -2..2', { floor: true }), 24);
    const lines = floor.patches.filter((q) => q.thin);
    expect(plain.patches.some((q) => q.thin)).toBe(false);
    expect(lines.length).toBeGreaterThan(50);
    expect(lines.every((q) => q.line && q.i === 0 && q.p.every((pt) => pt[2] === floor.ranges[2][0]))).toBe(true);
  });

  it('each patch says how high it is, for its colour on the scale: dark at the floor to yellow at the top', () => {
    const g = plot3dGeometry(parsePlot('z = x^2 + y^2\nx: -2..2'), { x: 0, y: 0, w: 300, h: 240 }, VIEW, 16);
    const hs = g.patches.map((q) => q.h);
    expect(Math.min(...hs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...hs)).toBeLessThanOrEqual(1);
    expect(Math.max(...hs) - Math.min(...hs)).toBeGreaterThan(0.8);
    const [lo, hi] = [scaleRgb(0), scaleRgb(1)];
    expect(lo[2]).toBeGreaterThan(lo[1]);
    expect(hi[0] + hi[1]).toBeGreaterThan(400);
    expect(SCALE_GLSL).toMatch(/^vec3 heat\(float t\)/);
  });

  it('in LaTeX, each patch in its height’s colour, with the key beside it', async () => {
    const { diagramTikz } = await import('./tikz');
    const { boxShape } = await import('./shapes');
    const s = { ...boxShape('plot', { x: 0, y: 0, w: 260, h: 200 }, { label: 'z = x^2 + y^2' }), colorScale: true as const, floor: true as const };
    const tex = diagramTikz([s], 260, (c) => c, (t) => t).join('\n');
    expect(tex).toMatch(/fill=\{rgb,255:red,\d+;green,\d+;blue,\d+\}/);
    expect(tex.match(/\\shade\[bottom color=/g)).toHaveLength(4);
    expect(tex).toMatch(/\\draw\[[^\]]*, thin, line cap=round\]/);
  });
});

describe('turning a 3D graph', () => {
  it('turned further round, its front moves right (as a drag to the right turns it)', async () => {
    const { plot3dGeometry } = await import('./plot');
    const spec = parsePlot('z = x y');
    const box = { x: 0, y: 0, w: 300, h: 240 };
    // the x axis's name sits by the box's front edge
    const at = (az: number) => plot3dGeometry(spec, box, [az, 28]).names.find((n) => n.label === 'x')!.x;
    expect(at(-45)).toBeGreaterThan(at(-55));
  });
});

describe('a graph reads what typed math writes', () => {
  const R = String.raw;
  it.each([
    [R`\sin^{-1}x`, 0.5, Math.asin(0.5)],
    [R`\cos^{-1}x`, 0.5, Math.acos(0.5)],
    [R`\log_{2}x`, 8, 3],
    [R`\log_2 x`, 8, 3],
    ['x!', 4, 24],
    ['x!', 0.5, Math.sqrt(Math.PI) / 2],
    [R`\left(x+1\right)!`, 3, 24],
    [R`\lfloor x\rfloor`, 2.5, 2],
    [R`\left\lfloor x\right\rfloor`, -2.5, -3],
    [R`\lceil x\rceil`, 2.1, 3],
    [R`\lvert x\rvert`, -3, 3],
    [R`\binom{x}{2}`, 5, 10],
    [R`\binom{5}{x}`, 2, 10],
    [R`\Gamma(x)`, 5, 24],
    [R`\sum_{n=1}^{5}n`, 0, 15],
    [R`\sum_{n=1}^{x}n^{2}`, 3, 14],
    [R`\sum_{n=0}^{\infty}\frac{x^{n}}{n!}`, 1, Math.E],
    [R`\sum_{n=1}^{3}\frac{\sin(nx)}{n}`, 1, Math.sin(1) + Math.sin(2) / 2 + Math.sin(3) / 3],
    [R`\prod_{k=1}^{x}k`, 5, 120],
    [R`\int_{0}^{x}t\,dt`, 2, 2],
    [R`\int_0^1 x\,dx`, 7, 0.5],
    [R`\int_{0}^{\pi}\sin t\,dt`, 0, 2],
    [R`\int_{0}^{x}e^{-t^{2}}dt`, 3, Math.sqrt(Math.PI) / 2],
    [R`\frac{d}{dx}x^{3}`, 2, 12],
    [R`\frac{dx^{3}}{dx}`, 2, 12],
    [R`\frac{d}{dx}\left(\sin x\right)`, 0, 1],
    [R`\frac{d^{2}}{dx^{2}}x^{3}`, 2, 12],
    [R`\frac{\partial}{\partial x}x^{2}`, 3, 6],
    [R`\lim_{h\to 0}\frac{\sin(x+h)-\sin x}{h}`, 1, Math.cos(1)],
    [R`\lim_{n\to\infty}\left(1+\frac{x}{n}\right)^{n}`, 1, Math.E],
    [R`\begin{cases}x^{2} & x<0\\ x & 0\le x<1\\ 1 & \text{otherwise}\end{cases}`, -2, 4],
    [R`\begin{cases}x^{2} & x<0\\ x & 0\le x<1\\ 1 & \text{otherwise}\end{cases}`, 0.5, 0.5],
    [R`\begin{cases}x^{2} & x<0\\ x & 0\le x<1\\ 1 & \text{otherwise}\end{cases}`, 7, 1],
    [R`\begin{vmatrix}x & 1\\ 2 & 3\end{vmatrix}`, 2, 4],
  ])('%s at %s is %s', (src, x, want) => {
    expect(compile(src)(x)).toBeCloseTo(want, 4);
  });
  it('a limit from one side, and one that is not there (the sides differ)', () => {
    expect(compile(R`\lim_{x\to 0^{+}}\frac{|x|}{x}`)(0)).toBe(1);
    expect(compile(R`\lim_{x\to 0^-}\frac{|x|}{x}`)(0)).toBe(-1);
    expect(compile(R`\lim_{t\to 0}\frac{|t|}{t}`)(0)).toBeNaN();
    expect(compile(R`\lim_{t\to 0}\frac{1}{t^{2}}`)(0)).toBe(Infinity);
  });
  it('y = cases is drawn from it, piece by piece: no line joins the pieces where it jumps', () => {
    const spec = parsePlot(R`y=\begin{cases}x^{2} & x<0\\ x+1 & x\ge 0\end{cases}` + '\nx: -2..2\ny: -1..5');
    expect(spec.fns[0]).toMatchObject({ solve: 'y' });
    const g = plotGeometry(spec, { x: 0, y: 0, w: 200, h: 100 });
    expect(g.curves[0].d.match(/M/g)).toHaveLength(2);
  });
  it.each([
    [R`\sum n`, /both limits/],
    [R`\sum n`, /both limits/],
    [R`\sum_{1}^{5}n`, /a variable and a starting value/],
    [R`\int x`, /both limits/],
    [R`\int_0^1 x`, /dx, dt or similar/],
    [R`\frac{d}{dq}q`, /unknown letter “q”/],
  ])('%s says what is wrong', (src, err) => {
    expect(() => compile(src)).toThrow(err);
  });
  it('a sum’s letter, an integral’s or a derivative’s, is its own: not one the graph is plotted in', () => {
    expect(parsePlot(R`y=\int_{0}^{1}x\,dx`).fns[0]).toMatchObject({ solve: 'y' });
    expect(parsePlot(R`\sum_{n=1}^{3}n x`).three).toBeFalsy();
  });
});

describe('inequalities in a graph', () => {
  const R = String.raw;
  it('are regions: where they hold, their edge dashed for < and >; ≠ is not drawn', () => {
    expect(parsePlot('y < x^2').fns[0].region).toMatchObject({ strict: true, edge: { solve: 'y' } });
    expect(parsePlot(R`x^{2}+y^{2}\le 1`).fns[0].region).toMatchObject({ strict: false });
    expect(parsePlot(R`x^{2}+y^{2}\le 1`).fns[0].region!.edge).toBeUndefined();
    expect(parsePlot('y <= x').fns[0].region).toMatchObject({ strict: false });
    expect(parsePlot(R`z\ge x^{2}+y^{2}`)).toMatchObject({ three: true, fns: [{ region: { edge: { solve: 'z' } } }] });
    expect(parsePlot('y != x').fns[0].err).toMatch(/can’t be plotted/);
    expect(parsePlot('y = x < 2').fns[0].err).toMatch(/one =/);
    // a chain: where all of it holds
    const f = parsePlot('-1 < x < 1').fns[0].f!;
    expect(f(0, 0) < 0 && f(2, 0) > 0 && f(-2, 0) > 0).toBe(true);
  });
  it('are shaded where they hold, the shading meeting the edge drawn', () => {
    const g = plotGeometry(parsePlot(R`x^{2}+y^{2}\le 1` + '\nx: -2..2\ny: -2..2'), { x: 0, y: 0, w: 206, h: 206 });
    expect(g.fills).toHaveLength(1);
    expect(g.curves[0].dash).toBe(false);
    // the shaded cells add up to the disc’s area (π: the box 4 wide, 194 px inside its padding)
    const area = g.fills[0].d.split('M').filter(Boolean).reduce((sum, cell) => {
      const ps = cell.replace('Z', '').split('L').map((q) => q.split(',').map(Number));
      let a = 0;
      for (let k = 0; k < ps.length; k++) a += ps[k][0] * ps[(k + 1) % ps.length][1] - ps[(k + 1) % ps.length][0] * ps[k][1];
      return sum + Math.abs(a) / 2;
    }, 0);
    expect(area / (48.5 * 48.5)).toBeCloseTo(Math.PI, 1);
    expect(plotGeometry(parsePlot('y < x'), { x: 0, y: 0, w: 200, h: 100 }).curves[0].dash).toBe(true);
  });
  it('in 3D: the region’s edge, and where it meets the sides of the box facing the viewer', async () => {
    const { plot3dGeometry } = await import('./plot');
    const g = plot3dGeometry(parsePlot(R`z\ge x^{2}+y^{2}` + '\nx: -2..2\nz: 0..6'), { x: 0, y: 0, w: 300, h: 240 }, [-55, 28], 16);
    expect(g.patches.some((q) => q.mesh)).toBe(true);
    // (the sides, drawn over the rest: last)
    expect(g.patches.at(-1)!.mesh).toBe(false);
    expect(g.errors).toHaveLength(0);
  });
});

describe('drawing a curve clearly', () => {
  it('floor’s steps are not joined by risers; a steep curve still is', () => {
    const g = plotGeometry(parsePlot(String.raw`\lfloor x\rfloor` + '\nx: -2.5..2.5\ny: -3..3'), { x: 0, y: 0, w: 200, h: 100 });
    // −3, −2, −1, 0, 1, 2: six steps, each its own line
    expect(g.curves[0].d.match(/M/g)).toHaveLength(6);
    expect(plotGeometry(parsePlot('tanh(50x)\nx: -1..1'), { x: 0, y: 0, w: 200, h: 100 }).curves[0].d.match(/M/g)).toHaveLength(1);
  });
  it('a traced curve’s points lie on it, even on a coarse grid', async () => {
    const { contour } = await import('./plot');
    const [line] = contour((x, y) => x * x + y * y - 1, [-1.5, 1.5], [-1.5, 1.5], 22, 22);
    for (const [x, y] of line) expect(Math.hypot(x, y)).toBeCloseTo(1, 3);
  });
});

describe('curves by a parameter, and polar ones', () => {
  const R = String.raw;
  const box = { x: 0, y: 0, w: 312, h: 212 };
  const points = (d: string) => [...d.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)].map((m) => ({ x: +m[1], y: +m[2] }));
  it('(cos t, sin t) is a circle: one closed, round line, framed on it', () => {
    const spec = parsePlot(R`\left(\cos t,\sin t\right)`);
    expect(spec.fns[0].err).toBeUndefined();
    expect(spec.three).toBeFalsy();
    const g = plotGeometry(spec, box);
    const pts = points(g.curves[0].d);
    expect(g.curves[0].d.match(/M/g)).toHaveLength(1);
    expect(Math.hypot(pts[0].x - pts.at(-1)!.x, pts[0].y - pts.at(-1)!.y)).toBeLessThan(1);
    const w = Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x));
    const h = Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y));
    expect(w / h).toBeCloseTo(1, 1);
    expect(h).toBeGreaterThan(120);
  });
  it('t: sets how much is drawn (half a circle: from the right, over the top, to the left)', () => {
    const g = plotGeometry(parsePlot('(cos t, sin t)\nt: 0..pi\nx: -2..2'), box);
    const pts = points(g.curves[0].d), mid = g.at(0, 0);
    expect(pts[0].x).toBeGreaterThan(mid.x + 10);
    expect(pts.at(-1)!.x).toBeLessThan(mid.x - 10);
    expect(pts.every((p) => p.y <= mid.y + 0.5)).toBe(true);
    // (t's range is the curve's, not the graph's: x stays as written)
    expect(parsePlot('(cos t, sin t)\nt: 0..pi').ranged).toBeFalsy();
  });
  it('a jump is not joined: (t, tan t)', () => {
    const g = plotGeometry(parsePlot('(t, tan t)\nt: -3..3\nx: -3..3\ny: -5..5'), box);
    // its three branches (asymptotes at ±π/2)
    expect(g.curves[0].d.match(/M/g)).toHaveLength(3);
  });
  it('r = … of θ is drawn as θ goes: r = 2 a circle of radius 2', () => {
    const spec = parsePlot('r = 2\nx: -3..3\ny: -3..3');
    expect(spec.fns[0].err).toBeUndefined();
    const g = plotGeometry(spec, box);
    // (back in the graph's own coordinates: the box isn't square)
    const o = g.at(0, 0), kx = (g.at(1, 0).x - o.x), ky = (o.y - g.at(0, 1).y);
    for (const p of points(g.curves[0].d)) expect(Math.hypot((p.x - o.x) / kx, (o.y - p.y) / ky)).toBeCloseTo(2, 1);
  });
  it('a cardioid in LaTeX: r = 1 + cos θ, from θ = 0 (r = 2) round to 2π', () => {
    const spec = parsePlot(R`$r=1+\cos \theta $`);
    expect(spec.fns[0].err).toBeUndefined();
    const g = plotGeometry(spec, box);
    expect(g.curves[0].d.match(/M/g)).toHaveLength(1);
    // framed on it: from x = 0 to 2, so its start (2, 0) is the furthest right
    const pts = points(g.curves[0].d);
    expect(pts[0].x).toBeCloseTo(Math.max(...pts.map((p) => p.x)), 0);
  });
  it('θ: sets θ’s range; θ written as plain text, or θ', () => {
    for (const src of ['r = theta\ntheta: 0..4pi', 'r = θ\nθ: 0..4π', R`$r=\theta $` + '\n' + R`$\theta \colon 0\ldots 4\pi $`]) {
      const spec = parsePlot(src);
      expect(spec.fns[0].err).toBeUndefined();
      expect(spec.thr![1]).toBeCloseTo(4 * Math.PI);
      // the spiral reaches r = 4π
      const at = spec.fns[0].curve!.at(4 * Math.PI);
      expect(Math.hypot(at[0], at[1])).toBeCloseTo(4 * Math.PI);
    }
  });
  it('r and θ in any other equation or inequality: r < 2 shaded, its edge the circle; θ = π/4 a ray', () => {
    const spec = parsePlot('r < 2\nx: -3..3\ny: -3..3');
    expect(spec.fns[0].region?.curve).toBeTruthy();
    const g = plotGeometry(spec, box);
    expect(g.fills[0].d).not.toBe('');
    expect(g.curves[0].dash).toBe(true);
    expect(spec.fns[0].f!(1, 1)).toBeLessThan(0);
    expect(spec.fns[0].f!(2, 1)).toBeGreaterThan(0);
    const ray = parsePlot(R`\theta = \pi/4` + '\nx: -3..3\ny: -3..3');
    const rg = plotGeometry(ray, box), rp = points(rg.curves[0].d), o = rg.at(0, 0);
    const kx = rg.at(1, 0).x - o.x, ky = o.y - rg.at(0, 1).y;
    expect(rp.length).toBeGreaterThan(1);
    // (only the ray up and right, not its other half)
    for (const p of rp) expect((p.x - o.x) / kx).toBeCloseTo((o.y - p.y) / ky, 1), expect(p.x).toBeGreaterThan(o.x - 2);
  });
  it('a curve in 3D: (cos t, sin t, t) a helix, drawn as segments among the patches', async () => {
    const { plot3dGeometry } = await import('./plot');
    const spec = parsePlot('(cos t, sin t, t/4)');
    expect(spec.three).toBe(true);
    const g = plot3dGeometry(spec, { x: 0, y: 0, w: 300, h: 240 }, [-55, 28], 16);
    const lines = g.patches.filter((q) => q.line);
    expect(lines.length).toBeGreaterThan(300);
    expect(lines.every((q) => !q.d.endsWith('Z'))).toBe(true);
    expect(g.errors).toHaveLength(0);
    // with a surface: both, and z = r a cone (r from x and y)
    const both = plot3dGeometry(parsePlot('z = r\n(cos t, sin t, 1)\nx: -2..2\nz: 0..2'), { x: 0, y: 0, w: 300, h: 240 }, [-55, 28], 16);
    expect(both.patches.some((q) => q.line) && both.patches.some((q) => q.mesh)).toBe(true);
    expect(parsePlot('z = r').fns[0].f!(3, 4)).toBeCloseTo(5);
  });
  it('a curve by a parameter in LaTeX', async () => {
    const { plotTex } = await import('./plot');
    expect(plotTex('(cos t, sin t)')).toBe(R`\left(\cos t, \sin t\right)`);
  });
  it('says what’s wrong: t outside a curve, x in one, a point, r alone', () => {
    const err = (s: string) => parsePlot(s).fns[0].err;
    expect(err('y = t')).toMatch(/use t in a parametric curve/);
    expect(err('(x, t)')).toMatch(/must use t/);
    expect(err('(x, t)')).toMatch(/must use t/);
    expect(err('r^2')).toMatch(/r = /);
    expect(err('(t, t, t, t)')).toMatch(/\(x, y\) or \(x, y, z\)/);
  });
  it('a bracket round only part of a line is not a curve: (x+1)(x-1)', () => {
    expect(parsePlot('(x+1)(x-1)').fns[0].err).toBeUndefined();
    expect(parsePlot('(x+1)(x-1)').fns[0].f!(3)).toBe(8);
  });
});

describe('graphs with letters: sliders, the note’s values, points and vector fields', () => {
  const R = String.raw;
  const box = { x: 0, y: 0, w: 300, h: 200 };
  it('a letter the graph doesn’t know is a slider: 1 to start, its value kept on the shape, its range written', () => {
    const spec = parsePlot('y = a sin(bx)');
    expect(spec.fns[0].err).toBeUndefined();
    expect(spec.sliders).toEqual([{ name: 'a', value: 1, lo: -5, hi: 5 }, { name: 'b', value: 1, lo: -5, hi: 5 }]);
    expect(spec.fns[0].f!(Math.PI / 2)).toBeCloseTo(1);
    const set = parsePlot('y = a sin(bx)\na: 0..10', { values: { a: 3, b: 2 } });
    expect(set.sliders![0]).toEqual({ name: 'a', value: 3, lo: 0, hi: 10 });
    expect(set.fns[0].f!(Math.PI / 4)).toBeCloseTo(3);
    // (a value past its range: held at its end)
    expect(parsePlot('y = ax\na: 0..2', { values: { a: 9 } }).sliders![0].value).toBe(2);
    // names with a subscript, and Greek letters
    expect(parsePlot(R`$y=k_{1}x+\alpha $`).sliders!.map((s) => s.name)).toEqual(['k_1', R`\alpha`]);
  });
  it('a line giving a letter a value is known to the others, not drawn; so are the note’s own', async () => {
    const { definitions } = await import('../math/definitions');
    const spec = parsePlot('a = 2\ny = ax');
    expect(spec.fns).toHaveLength(1);
    expect(spec.sliders).toBeUndefined();
    expect(spec.fns[0].f!(3)).toBe(6);
    const withNote = parsePlot('y = f(x) + c', { defs: definitions(['c=1', 'f(x)=x^{2}']) });
    expect(withNote.fns[0].f!(3)).toBe(10);
    // a function the graph draws can be used by its other lines too
    expect(parsePlot('f(x) = x^2\ny = f(x - 1)').fns[1].f!(3)).toBe(4);
    // (x = 3 is still a line, not a value)
    expect(parsePlot('x = 3').fns[0]).toMatchObject({ solve: 'x' });
  });
  it('a point: (1, 2), or (a, a^2) with a slider, drawn as a dot where it is', async () => {
    const spec = parsePlot('(1, 2)\n(a, a^2)\nx: -3..3\ny: -3..3', { values: { a: -1 } });
    expect(spec.fns[0].point!()).toEqual([1, 2, 0]);
    expect(spec.fns[1].point!()).toEqual([-1, 1, 0]);
    const g = plotGeometry(spec, box);
    expect(g.dots).toHaveLength(2);
    expect(g.dots[0]).toMatchObject(g.at(1, 2));
    // in 3D too
    const { plot3dGeometry } = await import('./plot');
    const g3 = plot3dGeometry(parsePlot('z = x y\n(1, 1, 1)'), box, [-55, 28], 12);
    expect(g3.patches.some((q) => q.dot)).toBe(true);
  });
  it('a vector field: (y, -x), arrows on a grid, each pointing its vector’s way', () => {
    const spec = parsePlot('(y, -x)\nx: -2..2\ny: -2..2');
    expect(spec.fns[0].field!(1, 0)).toEqual([0, -1]);
    const g = plotGeometry(spec, box);
    expect(g.curves[0].d.match(/M/g)!.length).toBeGreaterThan(40);
    expect(parsePlot('(y, -x)\nz = x').fns[0].err).toMatch(/2D/);
  });
  it('a vector field’s arrows are fixed to the graph: panned, they move with it', () => {
    // each arrow's middle (its shaft, the M…L before the next M; a head has two Ls)
    const middles = (src: string) => {
      const g = plotGeometry(parsePlot(src), box);
      return [...g.curves[0].d.matchAll(/M(-?[\d.]+),(-?[\d.]+)L(-?[\d.]+),(-?[\d.]+)(?=M|$)/g)].map((m) => ({ x: (+m[1] + +m[3]) / 2, y: (+m[2] + +m[4]) / 2, w: g.area.w }));
    };
    const a = middles('(y, -x)\nx: -2..2\ny: -2..2'), b = middles('(y, -x)\nx: -1.9..2.1\ny: -2..2');
    // (panned right by 0.1: on the page, everything a fortieth of the width to the left)
    const dx = a[0].w / 40;
    const moved = b.filter((p) => a.some((q) => Math.abs(q.x - dx - p.x) < 0.3 && Math.abs(q.y - p.y) < 0.3));
    expect(a.length).toBeGreaterThan(40);
    expect(moved.length).toBeGreaterThan(b.length * 0.8);
  });
});

describe('the points worth marking on a graph', () => {
  it('where a curve crosses the axes, where it turns, and where two cross: each with its coordinates', () => {
    const g = plotGeometry(parsePlot('y = x^2 - 1\ny = x + 1\nx: -3..3\ny: -3..5'), { x: 0, y: 0, w: 300, h: 200 });
    const labels = g.marks.map((m) => m.label).sort();
    // x² − 1: zeros at ±1, its lowest point (0, −1) (also where it meets the y axis); x + 1: (−1, 0) and (0, 1); they cross at (−1, 0) and (2, 3)
    expect(labels).toEqual(['(0, 1)', '(0, −1)', '(1, 0)', '(2, 3)', '(−1, 0)'].sort());
  });
  it('none across an asymptote: tan x has no turn or zero where it jumps', () => {
    const g = plotGeometry(parsePlot('y = tan x\nx: -2..2\ny: -5..5'), { x: 0, y: 0, w: 300, h: 200 });
    expect(g.marks.map((m) => m.label)).toEqual(['(0, 0)']);
  });
});

describe('range lines', () => {
  it('reads the letter a line gives a range and its two ends, as written', () => {
    expect(rangeLine('x: -2..2')).toEqual({ name: 'x', lo: '-2', hi: '2' });
    expect(rangeLine(String.raw`$x:-1..2\pi $`)).toEqual({ name: 'x', lo: '-1', hi: String.raw`2\pi` });
    expect(rangeLine(String.raw`$\theta \in 0\ldots \pi $`)).toEqual({ name: 'θ', lo: '0', hi: String.raw`\pi` });
    expect(rangeLine('k_1: 0..10')).toEqual({ name: 'k_1', lo: '0', hi: '10' });
  });
  it('is null for a line that plots something or gives a value', () => {
    expect(rangeLine(String.raw`$y=\sin x$`)).toBeNull();
    expect(rangeLine('a = 2')).toBeNull();
    expect(rangeLine('b = a..2')).toBeNull();
  });
  it('writes a range to three figures of its size', () => {
    expect(niceRange([-2.13456, 1.8765])).toBe('-2.13..1.88');
    expect(niceRange([-500.4, 499.6])).toBe('-500..500');
  });
});

describe('curve colours', () => {
  it('uses a function’s own colour, else the graph’s first, then the inks', () => {
    expect(curveColor(0, undefined)).toBe('var(--accent)');
    expect(curveColor(0, 'blue')).toBe('var(--ink-blue)');
    expect(curveColor(1, 'blue')).toBe('var(--ink-red)');
    expect(curveColor(1, 'blue', [null, 'green'])).toBe('var(--ink-green)');
    expect(curveColor(0, 'blue', [null, 'green'])).toBe('var(--ink-blue)');
    expect(curveColor(0, undefined, [''])).toBe('var(--fg)');
  });
});

describe('panning and zooming a 3D graph', () => {
  const frame = { ranges: [[-5, 5], [-5, 5], [0, 1]] as [number, number][], scale: [1, 1, 0.6], k: 100 };
  it('a drag moves its floor with the pointer, looking straight down', () => {
    // (turned 0°, from straight above: right is +x, up the screen is +y)
    const right = pan3d(frame, [0, 90], 100, 0);
    expect(right.xr[0]).toBeCloseTo(-10);
    expect(right.yr).toEqual([-5, 5]);
    const up = pan3d(frame, [0, 90], 0, -100);
    expect(up.yr[0]).toBeCloseTo(-10);
    expect(up.xr[0]).toBeCloseTo(-5);
  });
  it('a drag up and down still moves it, seen from the side', () => {
    const r = pan3d(frame, [0, 0], 0, -100);
    expect(r.yr[0]).not.toBeCloseTo(-5);
    expect(Number.isFinite(r.yr[0])).toBe(true);
  });
  it('zooms x and y round their middles, and z only if it’s set', () => {
    const spec = parsePlot('z = x y\nx: 0..4');
    const r = zoom3d(spec, 0.5);
    expect(r.xr).toEqual([1, 3]);
    expect(r.zr).toBeUndefined();
    expect(zoom3d(parsePlot('z = x y\nz: -2..2'), 2).zr).toEqual([-4, 4]);
  });
});

describe('a 3D graph drawn finely', () => {
  it('splits its cells where it bends and where it leaves the box, so a steep surface reaches further', () => {
    const saddle = parsePlot('z = x^2 - y^2\nx: -40..40\ny: -40..40\nz: -5..5');
    const far = (n: number) => Math.max(...solidOf(saddle, n).patches.flatMap((q) => q.p.map((p) => Math.abs(p[0]))));
    expect(far(120)).toBeGreaterThan(far(32) + 5);
    // (where it's smooth, as it was: the grid's own cells)
    expect(solidOf(parsePlot('z = x + y'), 120).patches).toHaveLength(120 * 120);
  });
  it('keeps a surface’s grid lines along the two axes it’s given over', () => {
    expect(solidOf(parsePlot('x = y z'), 32).patches[0].axes).toEqual([1, 2]);
  });
});

describe('a 3D surface with a jump', () => {
  it('has no wall joining the two sides of a jump (floor, a piecewise function), but a steep rise is drawn', () => {
    const tall = (label: string) => solidOf(parsePlot(label), 32).patches.filter((q) => {
      const zs = q.p.map((p) => p[2]);
      return Math.max(...zs) - Math.min(...zs) > 0.5;
    }).length;
    // (it is drawn: its flat steps)
    expect(solidOf(parsePlot(String.raw`z = \lfloor x \rfloor` + '\nx: -3..3\ny: -3..3'), 32).patches.length).toBeGreaterThan(500);
    expect(tall(String.raw`z = \lfloor x \rfloor` + '\nx: -3..3\ny: -3..3')).toBe(0);
    expect(tall('z = 10 x\nx: -3..3\ny: -3..3\nz: -30..30')).toBeGreaterThan(0);
  });
});

describe('hidden functions', () => {
  it('aren’t drawn, but what they define is still used, and colours keep their places', () => {
    const spec = parsePlot('f(x) = x^2\ny = f(x) + 1', { hidden: [true] });
    const g = plotGeometry(spec, { x: 0, y: 0, w: 300, h: 200 });
    expect(g.curves.map((c) => c.i)).toEqual([1]);
    expect(spec.fns[1].f!(2)).toBe(5);
  });
  it('are no part of the 3D box’s height', () => {
    const z = (h?: boolean[]) => solidOf(parsePlot('z = x y\nz = 100 + x', { hidden: h }), 32).ranges[2][1];
    expect(z([false, true])).toBeLessThan(50);
    expect(z()).toBeGreaterThan(50);
  });
});

describe('a letter before a function’s name', () => {
  it('a sin x typed as letters is a times sin x (a slider), not arcsin', () => {
    const spec = parsePlot('y = asinx');
    expect(spec.sliders?.map((s) => s.name)).toEqual(['a']);
    expect(spec.fns[0].f!(Math.PI / 2)).toBeCloseTo(1);
    expect(parsePlot('y = arcsin x').fns[0].f!(1)).toBeCloseTo(Math.PI / 2);
  });
});

describe('tables and fits', () => {
  const tables = [{ x: [0, 1, 2, 3, null], y: [1, 3.1, 4.9, 7.0, null] }];
  it('draws a table’s points as dots, after what’s typed', () => {
    const spec = parsePlot('y = x', { tables });
    expect(spec.fns.map((f) => f.line)).toEqual(['y = x', 'table 1']);
    const g = plotGeometry(spec, { x: 0, y: 0, w: 400, h: 300 });
    expect(g.dots.filter((d) => d.i === 1)).toHaveLength(4);
  });
  it('fits y_1 ~ a x_1 + b to them, least squares, and draws it', () => {
    const spec = parsePlot(String.raw`$y_{1}\sim ax_{1}+b$`, { tables });
    const fn = spec.fns[0];
    expect(fn.err).toBeUndefined();
    expect(fn.fit!.values.a).toBeCloseTo(1.98, 6);
    expect(fn.fit!.values.b).toBeCloseTo(1.03, 6);
    expect(fn.fit!.r2).toBeGreaterThan(0.99);
    expect(fn.f!(10)).toBeCloseTo(1.98 * 10 + 1.03, 6);
    // (its letters are found, not sliders)
    expect(spec.sliders).toBeUndefined();
  });
  it('fits a curve that isn’t a line: y_1 ~ a e^{b x_1}', () => {
    const t = [{ x: [0, 1, 2, 3], y: [2, 2 * Math.E ** 0.5, 2 * Math.E, 2 * Math.E ** 1.5] }];
    const fn = parsePlot(String.raw`y_{1}\sim ae^{bx_{1}}`, { tables: t }).fns[0];
    expect(fn.fit!.values.a).toBeCloseTo(2, 4);
    expect(fn.fit!.values.b).toBeCloseTo(0.5, 4);
  });
  it('says what’s wrong with a fit', () => {
    expect(parsePlot('y_1 ~ a x', { tables }).fns[0].err).toBeUndefined();
    expect(parsePlot('y ~ a x').fns[0].err).toMatch(/table/);
    expect(parsePlot(String.raw`y_{1}\sim ax_{1}^{2}+bx_{1}+c+d+e+f`, { tables: [{ x: [1, 2], y: [1, 2] }] }).fns[0].err).toMatch(/points at least/);
  });
});

describe('more in 3D', () => {
  it('a surface by u and v: three things of them in brackets, its ranges u: and v:', () => {
    const torus = String.raw`$\left((2+\cos v)\cos u,(2+\cos v)\sin u,\sin v\right)$`;
    const spec = parsePlot(torus);
    expect(spec.three).toBe(true);
    expect(spec.fns[0].err).toBeUndefined();
    expect(spec.fns[0].surface!(0, 0)).toEqual([3, 0, 0]);
    expect(spec.sliders).toBeUndefined();
    const sol = solidOf(spec, 32);
    expect(sol.patches.length).toBeGreaterThan(500);
    // (framed on it: the torus reaches 3 across)
    expect(sol.ranges[0][1]).toBeGreaterThan(3);
    expect(parsePlot(torus + '\nu: 0..pi').ur).toEqual([0, Math.PI]);
  });
  it('draws where two surfaces z = … meet, unless told not to', () => {
    const meet = (m?: boolean) => solidOf(parsePlot('z = x^2 + y^2\nz = 2\nx: -2..2\ny: -2..2\nz: 0..4', { meets: m }), 32).patches.filter((q) => q.i === -1 && q.line);
    const segs = meet();
    expect(segs.length).toBeGreaterThan(20);
    // (on the circle x² + y² = 2, at z = 2)
    for (const q of segs) for (const p of q.p) (expect(p[0] ** 2 + p[1] ** 2).toBeCloseTo(2, 1), expect(p[2]).toBeCloseTo(2, 1));
    expect(meet(false)).toHaveLength(0);
  });
});

describe('what a graph uses of the note’s definitions', () => {
  it('only what its formulas name: another definition changing leaves it as it was', async () => {
    const { definitions } = await import('../math/definitions');
    const before = definitions(['a=1', 'b=2']), after = definitions(['a=1', 'b=3']);
    expect(defsKey('y = a x', before)).toBe(defsKey('y = a x', after));
    expect(defsKey('y = b x', before)).not.toBe(defsKey('y = b x', after));
  });

  it('a function it uses, and what that function uses in turn', async () => {
    const { definitions } = await import('../math/definitions');
    const a = definitions(['c=1', 'f(x)=x^{2}+c']), b = definitions(['c=2', 'f(x)=x^{2}+c']);
    expect(defsKey('y = f(x)', a)).not.toBe(defsKey('y = f(x)', b));
    expect(defsKey('y = f(x)', a)).toContain('f(x)=');
  });

  it('a name with a subscript or a Greek letter is found by the letter it starts with', async () => {
    const { definitions } = await import('../math/definitions');
    expect(defsKey('y = a_1 x', definitions(['a_1=2']))).toContain('a_1=2');
    expect(defsKey(String.raw`y = \alpha x`, definitions([String.raw`\alpha=3`]))).toContain('=3');
  });

  it('a graph’s lines as math, in $…$, with letters run together (ax) and commands', async () => {
    const { definitions } = await import('../math/definitions');
    const label = String.raw`$y=\sin \left(ax\right)$`;
    expect(defsKey(label, definitions(['a=2']))).not.toBe(defsKey(label, definitions(['a=3'])));
  });

  it('no definitions, or none it names: nothing', async () => {
    const { definitions } = await import('../math/definitions');
    expect(defsKey('y = x', null)).toBe('');
    expect(defsKey('$y=x$', definitions(['a=1']))).toBe('');
  });
});
