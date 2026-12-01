// Graphs of functions: \graph, or the g tool in a diagram; what to plot typed as its label, a
// formula a line, typed and clicked in as math on the page is.
import { test, expect, open, fresh, type, ed, saved } from './helpers';
import type { Page } from '@playwright/test';

const B = String.fromCharCode(92);

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

const plots = (page: Page) => ed(page, (e) => e.doc.blocks.flatMap((b: any) => (b.shapes ?? []).filter((s: any) => s.k === 'plot').map((s: any) => s.label ?? '')));
const mode = (page: Page) => ed(page, (e) => e.mode);

/** A new graph from the palette, what it plots being typed. */
async function graph(page: Page) {
  await type(page, B + 'graph');
  await page.keyboard.press('Enter');
  await expect(page.locator('.lbl-edit.plot')).toBeVisible();
}

test('\\graph puts in a graph, what to plot typed as math; the curve shows as it is typed', async ({ page }) => {
  await graph(page);
  // (straight into a formula)
  expect(await mode(page)).toBe('math');
  await page.keyboard.type('y = x^2');
  await expect(page.locator('.lbl-edit .math')).toHaveCount(1);
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(1);
  await page.keyboard.press('Shift+Enter');
  // the next line: a formula of its own
  await expect(page.locator('.lbl-edit .math')).toHaveCount(2);
  expect(await mode(page)).toBe('math');
  await page.keyboard.type('y = 2 - x');
  await page.keyboard.press('Enter');
  expect(await plots(page)).toEqual(['$y=x^{2}$\n$y=2-x$']);
  await expect(page.locator('.lbl-edit')).toHaveCount(0);
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(4); // two curves, and their legend's lines
  // the legend: the formulas, typeset
  await expect(page.locator('svg.canvas .plegend .katex')).toHaveCount(2);
});

test('the status bar’s keys for typing a graph fit in a laptop-sized window, and show whole on hover', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await graph(page);
  const keys = page.locator('.status .keys');
  await expect(keys).toContainText('x: -pi..pi sets the range');
  expect(await keys.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(keys).toHaveAttribute('title', /sets the range/);
});

test('a fraction typed in a graph is plotted as one', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('1/(1+x^2');
  await page.keyboard.press('Enter');
  expect(await plots(page)).toEqual([`$${B}frac{1}{1+x^{2}}$`]);
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(1);
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
});

test('the g tool draws a graph in a diagram', async ({ page }) => {
  await type(page, B + 'diagram');
  await page.keyboard.press('Enter');
  await page.keyboard.press('g');
  const c = (await page.locator('svg.canvas').boundingBox())!;
  await page.mouse.move(c.x + 60, c.y + 30);
  await page.mouse.down();
  await page.mouse.move(c.x + 300, c.y + 200, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.type('sin x');
  await page.keyboard.press('Enter');
  expect((await plots(page))[0]).toMatch(/^\$(\\sin )?x?/);
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(1);
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
});

test('what isn’t a function says what’s wrong; an empty graph says what to do', async ({ page }) => {
  await graph(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('svg.canvas .phint')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await page.keyboard.type('y = x +');
  await page.keyboard.press('Enter');
  await expect(page.locator('svg.canvas .perr')).toContainText('x+');
});

test('a graph is kept with the note', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('cos x');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await saved(page);
  const was = await plots(page);
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  expect(await plots(page)).toEqual(was);
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(1);
});

test('a graph written as plain text (as older notes have) opens as formulas to type in', async ({ page }) => {
  await graph(page);
  await page.keyboard.press('Enter');
  // (as an older version saved it)
  await ed(page, (e) => {
    const s = e.doc.blocks.flatMap((b: any) => b.shapes ?? []).find((s: any) => s.k === 'plot');
    s.label = 'y = x^2/4\nx: -2..2';
    e.touch();
  });
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.locator('.lbl-edit .math')).toHaveCount(2);
  await expect(page.locator('.lbl-edit .math').first().locator('.mfrac, .frac, [data-nx]').first()).toBeVisible();
  await page.keyboard.press('Enter');
  expect(await plots(page)).toEqual([`$y=${B}frac{x^{2}}{4}$\n$x:-2..2$`]);
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(1);
});

test('a click in a graph’s formula puts the caret there; a drag selects in it, as on the page', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('x+123');
  await page.keyboard.press('Enter');
  // (double-click the graph: what it plots, to edit)
  const g = (await page.locator('svg.canvas .pframe').boundingBox())!;
  await page.mouse.dblclick(g.x + g.width / 2, g.y + g.height / 2);
  await expect(page.locator('.lbl-edit .math')).toHaveCount(1);
  const f = (await page.locator('.lbl-edit .math').boundingBox())!;
  // a click at its start: the caret at the formula's start, typing there
  await page.mouse.click(f.x + 2, f.y + f.height / 2);
  expect(await mode(page)).toBe('math');
  expect(await ed(page, (e) => e.mc.off)).toBe(0);
  await page.keyboard.type('2');
  // a drag across the end of it: those selected
  const f2 = (await page.locator('.lbl-edit .math').boundingBox())!;
  await page.mouse.move(f2.x + f2.width - 2, f2.y + f2.height / 2);
  await page.mouse.down();
  await page.mouse.move(f2.x + f2.width * 0.6, f2.y + f2.height / 2, { steps: 5 });
  await page.mouse.up();
  expect(await mode(page)).toBe('math');
  expect(await ed(page, (e) => !!e.mathSelRange)).toBe(true);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  const [label] = await plots(page);
  expect(label.startsWith('$2x+')).toBe(true);
  expect(label.length).toBeLessThan('$2x+123$'.length);
});

const views = (page: Page) => ed(page, (e) => e.doc.blocks.flatMap((b: any) => (b.shapes ?? []).filter((s: any) => s.k === 'plot').map((s: any) => s.view ?? null)));

test('a graph in x and y is drawn in 3D: a shaded surface in a box, x, y and z round it', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('z = x^2 - y^2');
  await page.keyboard.press('Enter');
  expect(await plots(page)).toEqual(['$z=x^{2}-y^{2}$']);
  expect(await page.locator('svg.canvas .psurf').count()).toBeGreaterThan(400);
  await expect(page.locator('svg.canvas .pname')).toHaveText(['x', 'y', 'z']);
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  await page.locator('svg.canvas .plot').screenshot({ path: 'test-results/graph3d.png' });
});

test('a drag inside a selected 3D graph turns it, its edge still moves it; alt+arrows turn it too, and undo turns it back', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('sin x cos y');
  await page.keyboard.press('Enter');
  const g = (await page.locator('svg.canvas .pframe').boundingBox())!;
  const cx = g.x + g.width / 2, cy = g.y + g.height / 2;
  // a click selects it; a drag inside, then, turns it (it stays where it is)
  await page.mouse.click(cx, cy);
  await expect(page.locator('.status .keys')).toContainText('drag inside to turn it');
  // (not so soon that it's a double-click: that edits what it plots)
  await page.waitForTimeout(500);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 60, cy + 20, { steps: 6 });
  await page.mouse.up();
  const [v] = await views(page);
  expect(v).not.toBeNull();
  expect(v[0]).toBe(-25);
  expect(v[1]).toBe(38);
  expect((await page.locator('svg.canvas .pframe').boundingBox())!.x).toBeCloseTo(g.x, 0);
  // by its edge: it moves
  await page.waitForTimeout(500);
  await page.mouse.move(g.x + 5, cy);
  await page.mouse.down();
  await page.mouse.move(g.x + 45, cy, { steps: 4 });
  await page.mouse.up();
  expect((await page.locator('svg.canvas .pframe').boundingBox())!.x).toBeCloseTo(g.x + 40, 0);
  expect((await views(page))[0]).toEqual(v);
  await page.keyboard.press('Alt+ArrowLeft');
  expect((await views(page))[0]).toEqual([v[0] - 15, v[1]]);
  await page.keyboard.press('Control+z');
  expect((await views(page))[0]).toEqual(v);
});

test('how a 3D graph is turned is kept with the note', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('x y');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Alt+ArrowRight');
  await page.keyboard.press('Alt+ArrowUp');
  const was = await views(page);
  expect(was[0]).toEqual([-40, 18]);
  await page.keyboard.press('Escape');
  await saved(page);
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  expect(await views(page)).toEqual(was);
  expect(await page.locator('svg.canvas .psurf').count()).toBeGreaterThan(400);
});

test('an equation solved for x is drawn from it, in 2D (x = y^2) and in 3D (x = zy)', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('x = y^2');
  await page.keyboard.press('Enter');
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(1);
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  await page.locator('svg.canvas .plot').screenshot({ path: 'test-results/graph-sideways.png' });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('x = zy');
  await page.keyboard.press('Enter');
  expect(await plots(page)).toEqual(['$x=zy$']);
  expect(await page.locator('svg.canvas .psurf.mesh').count()).toBeGreaterThan(400);
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  await page.locator('svg.canvas .plot').screenshot({ path: 'test-results/graph-xzy.png' });
});

test('any other equation is traced: a circle in 2D, a sphere in 3D', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('x^2 + y^2 = 1');
  await page.keyboard.press('Enter');
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(1);
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  await page.locator('svg.canvas .plot').screenshot({ path: 'test-results/graph-circle.png' });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('x^2 + y^2 + z^2 = 1');
  await page.keyboard.press('Enter');
  expect(await page.locator('svg.canvas .psurf').count()).toBeGreaterThan(300);
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  await page.locator('svg.canvas .plot').screenshot({ path: 'test-results/graph-sphere.png' });
});

test('\ in a graph’s formula opens the commands over the graph, as on the page, and one picked goes in', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = ' + B + 'sq');
  const pal = page.locator('.palette');
  await expect(pal).toBeVisible();
  await expect(pal.locator('.prompt')).toContainText(B + 'sq');
  // (still there a moment later, and nothing of the graph drawn over it)
  await page.waitForTimeout(400);
  await expect(pal).toBeVisible();
  const box = (await pal.boundingBox())!;
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.palette'), [box.x + 30, box.y + 12])).toBe(true);
  await expect(page.locator('.status .keys')).toContainText('enter accept');
  await page.locator('svg.canvas .plot').screenshot({ path: 'test-results/graph-palette.png' });
  await page.screenshot({ path: 'test-results/graph-palette-page.png' });
  await page.keyboard.press('Enter');
  await expect(pal).toHaveCount(0);
  await page.keyboard.type('x');
  await page.keyboard.press('Enter');
  expect(await plots(page)).toEqual([`$y=${B}sqrt{x}$`]);
});

test('esc in the commands over a graph’s formula closes them, not the formula being typed', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = ' + B + 'sq');
  await expect(page.locator('.palette')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.palette')).toHaveCount(0);
  await expect(page.locator('.lbl-edit')).toBeVisible();
  expect(await mode(page)).toBe('math');
  await page.keyboard.type('x');
  await page.keyboard.press('Enter');
  expect((await plots(page))[0]).toMatch(/^\$y=.*x\$$/);
});

test('a graph draws what typed math writes: floor from \\floor, a factorial, a log’s base', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = ' + B + 'floor');
  await page.keyboard.press('Enter');
  await page.keyboard.type('x');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('y = x!');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('y = log_2 x');
  await page.keyboard.press('Enter');
  const [label] = await plots(page);
  expect(label).toContain(B + 'lfloor');
  expect(label).toContain('x!');
  // (log typed as letters, or as \log: either is read)
  expect(label).toMatch(/log\s*_\{2\}/);
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  await expect(page.locator('svg.canvas g.plot path.pcurve')).toHaveCount(3);
});

test('an inequality shades where it holds, its edge dashed for <', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y < x^2');
  await page.keyboard.press('Enter');
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  await expect(page.locator('svg.canvas .pfill')).toHaveCount(1);
  await expect(page.locator('svg.canvas .pcurve.dash')).toHaveCount(1);
});

test('a curve by a parameter is drawn as t goes: (cos t, sin t), a circle', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('(cos t, sin t)');
  await page.keyboard.press('Enter');
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  await expect(page.locator('svg.canvas g.plot path.pcurve')).toHaveCount(1);
  expect((await plots(page))[0]).toMatch(/t/);
  await page.locator('svg.canvas .plot').screenshot({ path: 'test-results/graph-param.png' });
});

test('a polar curve is drawn as θ goes: r = 1 + cos θ, a cardioid', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('r = 1 + cos ' + B + 'theta');
  await expect(page.locator('.palette')).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  expect((await plots(page))[0]).toContain(B + 'theta');
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  await expect(page.locator('svg.canvas g.plot path.pcurve')).toHaveCount(1);
  await page.locator('svg.canvas .plot').screenshot({ path: 'test-results/graph-polar.png' });
});

test('a curve in 3D: (cos t, sin t, t) a helix, drawn as a line in the box', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('(cos t, sin t, t)');
  await page.keyboard.press('Enter');
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  await expect(page.locator('svg.canvas .plot.three')).toHaveCount(1);
  expect(await page.locator('svg.canvas .pline').count()).toBeGreaterThan(300);
  await page.locator('svg.canvas .plot').screenshot({ path: 'test-results/graph-helix.png' });
});

const shapes = (page: Page) => ed(page, (e) => e.doc.blocks.flatMap((b: any) => b.shapes ?? []).filter((s: any) => s.k === 'plot'));

test('a letter a graph doesn’t know gets a slider: moving it redraws the curve, its value kept on the graph, one undo step', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = sin(a x');
  await page.keyboard.press('Enter');
  const slider = page.locator('svg.canvas .pslider');
  await expect(slider).toHaveCount(1);
  await expect(slider).toHaveAttribute('role', 'slider');
  await expect(page.locator('svg.canvas .pslval')).toHaveText('1');
  const before = await page.locator('svg.canvas .pcurve').first().getAttribute('d');
  // a drag along it, from the knob to three quarters of the way (-5..5: 2.5), then let go
  const knob = (await page.locator('svg.canvas .pslknob').boundingBox())!, track = (await page.locator('svg.canvas .psltrack').boundingBox())!;
  await page.mouse.move(knob.x + knob.width / 2, knob.y + knob.height / 2);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * 0.6, knob.y + knob.height / 2, { steps: 4 });
  await page.mouse.move(track.x + track.width * 0.75, knob.y + knob.height / 2, { steps: 4 });
  await page.mouse.up();
  expect((await shapes(page))[0].params.a).toBeCloseTo(2.5, 1);
  expect(await page.locator('svg.canvas .pcurve').first().getAttribute('d')).not.toBe(before);
  // (keys too: end goes to its end)
  await page.keyboard.press('End');
  expect((await shapes(page))[0].params).toEqual({ a: 5 });
  await expect(page.locator('svg.canvas .pslval')).toHaveText('5');
  await page.keyboard.press('Control+z');
  expect((await shapes(page))[0].params.a).toBeCloseTo(2.5, 1);
  await page.keyboard.press('Control+z');
  expect((await shapes(page))[0].params).toBeUndefined();
});

test('a graph uses what the note defines: a = 2 written before it is no slider', async ({ page }) => {
  await type(page, '$a=2$');
  await page.keyboard.press('Enter');
  await graph(page);
  await page.keyboard.type('y = a x');
  await page.keyboard.press('Enter');
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(1);
  await expect(page.locator('svg.canvas .pslider')).toHaveCount(0);
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
});

test('a point is a dot, and a vector field is arrows', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('(1,2');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('(y,-x');
  await page.keyboard.press('Enter');
  await expect(page.locator('svg.canvas .pdot')).toHaveCount(1);
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  const d = await page.locator('svg.canvas .pcurve').first().getAttribute('d');
  expect(d!.match(/M/g)!.length).toBeGreaterThan(40);
});

test('a selected graph marks where its curve crosses the axes and turns, each with its coordinates', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = x^2 - 1');
  await page.keyboard.press('Enter');
  // (still selected once it's typed; not once it isn't)
  await expect(page.locator('svg.canvas .pmarklabel')).toHaveCount(3);
  const labels = (await page.locator('svg.canvas .pmarklabel').allTextContents()).sort();
  expect(labels).toEqual(['(0, −1)', '(1, 0)', '(−1, 0)'].sort());
  await page.keyboard.press('Escape');
  await expect(page.locator('svg.canvas .pmark')).toHaveCount(0);
});

test('a drag inside a selected 2D graph moves what it shows; the wheel over it zooms; each one undo step', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = x');
  await page.keyboard.press('Enter');
  const g = (await page.locator('svg.canvas .pframe').boundingBox())!;
  const cx = g.x + g.width / 2, cy = g.y + g.height / 2;
  await page.mouse.click(cx, cy);
  await expect(page.locator('.status .keys')).toContainText('wheel to zoom');
  await page.waitForTimeout(500);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 60, cy, { steps: 6 });
  await page.mouse.up();
  const label = (await plots(page))[0];
  const xr = /\$x:(-?[\d.]+)\.\.(-?[\d.]+)\$/.exec(label)!;
  // (moved left: what it shows went right)
  expect(+xr[1]).toBeGreaterThan(-5);
  expect(+xr[2] - +xr[1]).toBeCloseTo(10, 1);
  // the graph itself stayed where it was
  expect((await page.locator('svg.canvas .pframe').boundingBox())!.x).toBeCloseTo(g.x, 0);
  await page.mouse.wheel(0, -200);
  const zoomed = /\$x:(-?[\d.]+)\.\.(-?[\d.]+)\$/.exec((await plots(page))[0])!;
  expect(+zoomed[2] - +zoomed[1]).toBeLessThan(10);
  await page.keyboard.press('Control+z');
  expect((await plots(page))[0]).toBe(label);
  await page.keyboard.press('Control+z');
  expect((await plots(page))[0]).toBe('$y=x$');
});
