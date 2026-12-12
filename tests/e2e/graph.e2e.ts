// Graphs of functions: \graph, or the g tool in a diagram; its formulas typed as its label, a
// formula a line, typed and clicked in as math on the page is.
import { test, expect, open, fresh, type, ed, saved, until } from './helpers';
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
  await expect(page.locator('.graph-ed .win')).toBeVisible();
}

test('\\graph puts in a graph whose formulas are typed as math; the curve shows as you type', async ({ page }) => {
  await graph(page);
  // (straight into a formula)
  expect(await mode(page)).toBe('math');
  await page.keyboard.type('y = x^2');
  await expect(page.locator('.graph-ed .rows .math')).toHaveCount(1);
  // (in the window as it's typed; the one in the note, under it, once it's done)
  await expect(page.locator('.graph-ed .pane .pcurve')).toHaveCount(1);
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(0);
  await page.keyboard.press('Shift+Enter');
  // the next line: a formula of its own
  await expect(page.locator('.graph-ed .rows .math')).toHaveCount(2);
  expect(await mode(page)).toBe('math');
  await page.keyboard.type('y = 2 - x');
  await page.keyboard.press('Escape');
  expect(await plots(page)).toEqual(['$y=x^{2}$\n$y=2-x$']);
  await expect(page.locator('.graph-ed')).toHaveCount(0);
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(4); // two curves, and their legend's lines
  // the legend: the formulas, typeset
  await expect(page.locator('svg.canvas .plegend .katex')).toHaveCount(2);
});

test('the status bar’s keys for typing a graph fit in a laptop-sized window, and show whole on hover', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await graph(page);
  const keys = page.locator('.status .keys');
  await expect(keys).toContainText('esc done');
  expect(await keys.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(keys).toHaveAttribute('title', /esc done/);
});

test('a fraction typed in a graph is plotted as one', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('1/(1+x^2');
  await page.keyboard.press('Escape');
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
  await page.keyboard.press('Escape');
  expect((await plots(page))[0]).toMatch(/^\$(\\sin )?x?/);
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(1);
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
});

test('what isn’t a function says what’s wrong; an empty graph says what to do', async ({ page }) => {
  await graph(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('svg.canvas .phint')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await page.keyboard.type('y = x +');
  await page.keyboard.press('Escape');
  await expect(page.locator('svg.canvas .perr')).toContainText('x+');
});

test('a graph is kept with the note', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('cos x');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await saved(page);
  const was = await plots(page);
  await page.reload();
  await until(page, () => (window as any).__nx);
  expect(await plots(page)).toEqual(was);
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(1);
});

test('a graph written as plain text (as older notes have) opens as formulas to type in, its range in the range’s fields', async ({ page }) => {
  await graph(page);
  await page.keyboard.press('Escape');
  // (as an older version saved it)
  await ed(page, (e) => {
    const s = e.doc.blocks.flatMap((b: any) => b.shapes ?? []).find((s: any) => s.k === 'plot');
    s.label = 'y = x^2/4\nx: -2..2';
    e.touch();
  });
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.locator('.graph-ed .rows .math')).toHaveCount(1);
  await expect(page.locator('.graph-ed .rows .math').first().locator('.mfrac, .frac, [data-nx]').first()).toBeVisible();
  // (its range: in the range's fields, not a row)
  await expect(page.getByLabel('x from')).toHaveValue('-2');
  await expect(page.getByLabel('x to')).toHaveValue('2');
  await page.keyboard.press('Escape');
  expect(await plots(page)).toEqual([`$y=${B}frac{x^{2}}{4}$\nx: -2..2`]);
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(1);
});

test('a click in a graph’s formula puts the caret there; a drag selects in it, as on the page', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('x+123');
  await page.keyboard.press('Escape');
  // (double-click the graph: what it plots, to edit)
  const g = (await page.locator('svg.canvas .pframe').boundingBox())!;
  await page.mouse.dblclick(g.x + g.width / 2, g.y + g.height / 2);
  await expect(page.locator('.graph-ed .rows .math')).toHaveCount(1);
  const f = (await page.locator('.graph-ed .rows .math').boundingBox())!;
  // a click at its start: the caret at the formula's start, typing there
  await page.mouse.click(f.x + 2, f.y + f.height / 2);
  expect(await mode(page)).toBe('math');
  expect(await ed(page, (e) => e.mc.off)).toBe(0);
  await page.keyboard.type('2');
  // a drag across the end of it: those selected
  const f2 = (await page.locator('.graph-ed .rows .math').boundingBox())!;
  await page.mouse.move(f2.x + f2.width - 2, f2.y + f2.height / 2);
  await page.mouse.down();
  await page.mouse.move(f2.x + f2.width * 0.6, f2.y + f2.height / 2, { steps: 5 });
  await page.mouse.up();
  expect(await mode(page)).toBe('math');
  expect(await ed(page, (e) => !!e.mathSelRange)).toBe(true);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Escape');
  const [label] = await plots(page);
  expect(label.startsWith('$2x+')).toBe(true);
  expect(label.length).toBeLessThan('$2x+123$'.length);
});

/**
 * The picture a 3D graph in the note is drawn as (by the graphics card, once it's still): how much
 * it holds (its PNG's length: a blank one is a few hundred characters).
 */
const pictures = (page: Page) => page.locator('svg.canvas .plot.three image.p3d').evaluateAll((els) => els.map((e) => e.getAttribute('href')?.length ?? 0));
const drawn3d = async (page: Page) => {
  await expect.poll(() => pictures(page).then((p) => p.length), { timeout: 10000 }).toBe(1);
  for (const n of await pictures(page)) expect(n).toBeGreaterThan(4000);
};

const views = (page: Page) => ed(page, (e) => e.doc.blocks.flatMap((b: any) => (b.shapes ?? []).filter((s: any) => s.k === 'plot').map((s: any) => s.view ?? null)));

test('a graph in x and y is drawn in 3D: a shaded surface in a box, x, y and z round it', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('z = x^2 - y^2');
  await page.keyboard.press('Escape');
  expect(await plots(page)).toEqual(['$z=x^{2}-y^{2}$']);
  await drawn3d(page);
  await expect(page.locator('svg.canvas .pname')).toHaveText(['x', 'y', 'z']);
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  await page.locator('svg.canvas .plot').screenshot({ path: 'test-results/graph3d.png' });
});

test('a drag inside a selected 3D graph turns it, its edge still moves it; alt+arrows turn it too, and undo turns it back', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('sin x cos y');
  await page.keyboard.press('Escape');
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
  await page.keyboard.press('Escape');
  await page.keyboard.press('Alt+ArrowRight');
  await page.keyboard.press('Alt+ArrowUp');
  const was = await views(page);
  expect(was[0]).toEqual([-40, 18]);
  await page.keyboard.press('Escape');
  await saved(page);
  await page.reload();
  await until(page, () => (window as any).__nx);
  expect(await views(page)).toEqual(was);
  await drawn3d(page);
});

test('an equation solved for x is drawn from it, in 2D (x = y^2) and in 3D (x = zy)', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('x = y^2');
  await page.keyboard.press('Escape');
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(1);
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  await page.locator('svg.canvas .plot').screenshot({ path: 'test-results/graph-sideways.png' });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('x = zy');
  await page.keyboard.press('Escape');
  expect(await plots(page)).toEqual(['$x=zy$']);
  await drawn3d(page);
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  await page.locator('svg.canvas .plot').screenshot({ path: 'test-results/graph-xzy.png' });
});

test('any other equation is traced: a circle in 2D, a sphere in 3D', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('x^2 + y^2 = 1');
  await page.keyboard.press('Escape');
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(1);
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  await page.locator('svg.canvas .plot').screenshot({ path: 'test-results/graph-circle.png' });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('x^2 + y^2 + z^2 = 1');
  await page.keyboard.press('Escape');
  await drawn3d(page);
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
  await page.keyboard.press('Escape');
  expect(await plots(page)).toEqual([`$y=${B}sqrt{x}$`]);
});

test('esc in the commands over a graph’s formula closes them, not the formula being typed', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = ' + B + 'sq');
  await expect(page.locator('.palette')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.palette')).toHaveCount(0);
  await expect(page.locator('.graph-ed')).toBeVisible();
  expect(await mode(page)).toBe('math');
  await page.keyboard.type('x');
  await page.keyboard.press('Escape');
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
  await page.keyboard.press('Escape');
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
  await page.keyboard.press('Escape');
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  await expect(page.locator('svg.canvas .pfill')).toHaveCount(1);
  await expect(page.locator('svg.canvas .pcurve.dash')).toHaveCount(1);
});

test('a curve by a parameter is drawn as t goes: (cos t, sin t), a circle', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('(cos t, sin t)');
  await page.keyboard.press('Escape');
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
  await page.keyboard.press('Escape');
  expect((await plots(page))[0]).toContain(B + 'theta');
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  await expect(page.locator('svg.canvas g.plot path.pcurve')).toHaveCount(1);
  await page.locator('svg.canvas .plot').screenshot({ path: 'test-results/graph-polar.png' });
});

test('a curve in 3D: (cos t, sin t, t) a helix, drawn as a line in the box', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('(cos t, sin t, t)');
  await page.keyboard.press('Escape');
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  await expect(page.locator('svg.canvas .plot.three')).toHaveCount(1);
  await drawn3d(page);
  await page.locator('svg.canvas .plot').screenshot({ path: 'test-results/graph-helix.png' });
});

const shapes = (page: Page) => ed(page, (e) => e.doc.blocks.flatMap((b: any) => b.shapes ?? []).filter((s: any) => s.k === 'plot'));

test('a letter a graph doesn’t know gets a slider: moving it redraws the curve, its value kept on the graph, one undo step', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = sin(a x');
  await page.keyboard.press('Escape');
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
  await page.keyboard.press('Escape');
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(1);
  await expect(page.locator('svg.canvas .pslider')).toHaveCount(0);
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
});

test('a graph is drawn again when what it uses is redefined, and not when another formula with an = is typed', async ({ page }) => {
  await type(page, '$a=2$');
  await page.keyboard.press('Enter');
  await graph(page);
  // (a wave: a changes its shape, whatever range it's drawn in)
  await page.keyboard.type('y = sin(a x');
  await page.keyboard.press('Escape');
  const curve = page.locator('svg.canvas .pcurve').first();
  await expect(curve).toHaveCount(1);
  const steep = await curve.getAttribute('d');
  // an unrelated formula typed after it, a key at a time: the curve is the very same element, as it was
  // (out of drawing, back to the text: a click at the end of the first line)
  const first = (await page.locator('.block').first().boundingBox())!;
  await page.mouse.click(first.x + first.width - 6, first.y + first.height / 2);
  await expect.poll(() => mode(page)).toBe('text');
  const el = await curve.elementHandle();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await type(page, '$E=mc^2');
  await page.keyboard.press('Escape');
  expect(await curve.getAttribute('d')).toBe(steep);
  expect(await el!.evaluate((e) => e.isConnected)).toBe(true);
  // a = 3: drawn again
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('3');
  await page.keyboard.press('Escape');
  await expect.poll(() => curve.getAttribute('d')).not.toBe(steep);
});

test('a point is a dot, and a vector field is arrows', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('(1,2');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('(y,-x');
  await page.keyboard.press('Escape');
  await expect(page.locator('svg.canvas .pdot')).toHaveCount(1);
  await expect(page.locator('svg.canvas .perr')).toHaveCount(0);
  const d = await page.locator('svg.canvas .pcurve').first().getAttribute('d');
  expect(d!.match(/M/g)!.length).toBeGreaterThan(40);
});

test('a selected graph marks where its curve crosses the axes and turns, each with its coordinates', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = x^2 - 1');
  await page.keyboard.press('Escape');
  // (still selected once it's typed; not once it isn't)
  await expect(page.locator('svg.canvas .pmarklabel')).toHaveCount(3);
  const labels = (await page.locator('svg.canvas .pmarklabel').allTextContents()).sort();
  expect(labels).toEqual(['(0, −1)', '(1, 0)', '(−1, 0)'].sort());
  await page.keyboard.press('Escape');
  await expect(page.locator('svg.canvas .pmark')).toHaveCount(0);
});

test('a drag inside a selected 2D graph pans it; the wheel over it zooms; each is one undo step', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = x');
  await page.keyboard.press('Escape');
  const g = (await page.locator('svg.canvas .pframe').boundingBox())!;
  const cx = g.x + g.width / 2, cy = g.y + g.height / 2;
  await page.mouse.click(cx, cy);
  await expect(page.locator('.status .keys')).toContainText('wheel or two fingers to zoom');
  await page.waitForTimeout(500);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 60, cy, { steps: 6 });
  await page.mouse.up();
  const label = (await plots(page))[0];
  const xr = /\$x:(-?[\d.]+)\.\.(-?[\d.]+)\$/.exec(label)!;
  // (moved left: the view went right)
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

/** Pointer events, all at once: a pen's stroke along `pts`, or two fingers from `from` to `to`. */
async function pen(page: Page, pts: [number, number][]) {
  await page.evaluate((pts) => {
    const fire = (type: string, [x, y]: number[], buttons: number) =>
      (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent(type, { pointerType: 'pen', pointerId: 7, isPrimary: true, clientX: x, clientY: y, pressure: buttons ? 0.5 : 0, buttons, button: type === 'pointermove' ? -1 : 0, bubbles: true, cancelable: true, composed: true }));
    fire('pointermove', pts[0], 0);
    fire('pointerdown', pts[0], 1);
    for (const p of pts.slice(1)) fire('pointermove', p, 1);
    fire('pointerup', pts[pts.length - 1], 0);
    // (the pen gone from the screen: fingers are fingers again)
    document.body.dispatchEvent(new PointerEvent('pointerout', { pointerType: 'pen', pointerId: 7, bubbles: true, relatedTarget: null }));
  }, pts);
  await page.waitForTimeout(700);
}
async function fingers(page: Page, from: [number, number][], to: [number, number][]) {
  await page.evaluate(([from, to]) => {
    const fire = (type: string, i: number, x: number, y: number) =>
      (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 20 + i, isPrimary: i === 0, clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true, composed: true }));
    from.forEach(([x, y], i) => fire('pointerdown', i, x, y));
    for (let s = 1; s <= 8; s++) from.forEach(([x, y], i) => fire('pointermove', i, x + ((to[i][0] - x) * s) / 8, y + ((to[i][1] - y) * s) / 8));
    to.forEach(([x, y], i) => fire('pointerup', i, x, y));
  }, [from, to] as const);
}

test('two fingers on a graph zoom and pan it, not the page; a stroke drawn on it stays on the same values and is cut off at its edge', async ({ page }) => {
  // (a pen seen: fingers are the page's)
  await page.evaluate(() => localStorage.setItem('notex.penSeen', '1'));
  await page.reload();
  await until(page, () => (window as any).__nx);
  // a graph drawn with the pen (its formula typed, its window opened for it): the pen's then the tool, to draw on it
  await type(page, B + 'diagram');
  await page.keyboard.press('Enter');
  await page.keyboard.press('g');
  const c = (await page.locator('svg.canvas').boundingBox())!;
  await pen(page, [[c.x + 60, c.y + 20], [c.x + 200, c.y + 100], [c.x + 400, c.y + 220]]);
  // (no window for a graph made with the pen: it opens when asked, here with enter)
  await expect(page.locator('.graph-ed')).toHaveCount(0);
  expect(await ed(page, (e) => e.sketch.sel.length)).toBe(1);
  await page.keyboard.press('Enter');
  await expect(page.locator('.graph-ed .win')).toBeVisible();
  await page.keyboard.type('y = x');
  await page.keyboard.press('Escape');
  expect(await ed(page, (e) => e.sketch.tool)).toBe('pen');
  // (another tool: the graph no longer selected)
  expect(await ed(page, (e) => e.sketch.sel.length)).toBe(0);
  const g = (await page.locator('svg.canvas .pframe').boundingBox())!;
  const cx = g.x + g.width / 2, cy = g.y + g.height / 2;
  await pen(page, [[cx + 20, cy - 10], [cx + 40, cy - 20], [cx + 60, cy - 30]]);
  const diagram = () => ed(page, (e) => JSON.parse(JSON.stringify(e.doc.blocks.find((b: any) => b.kind === 'diagram').shapes)));
  /** The stroke's points as the graph's values (x, y), from its ranges and plotting area. */
  const values = async () => {
    const [plot, ink] = await diagram();
    const r = (await page.locator(`#plot-${plot.id} rect`).evaluate((e) => ['x', 'y', 'width', 'height'].map((k) => +e.getAttribute(k)!)))!;
    const [, x0, x1] = /\$x:(-?[\d.]+)\.\.(-?[\d.]+)\$/.exec(plot.label) ?? [0, -5, 5];
    const [, y0, y1] = /\$y:(-?[\d.]+)\.\.(-?[\d.]+)\$/.exec(plot.label) ?? [0, NaN, NaN];
    return { plot, ink, at: ink.pts.flatMap((_: number, i: number) => (i % 3 ? [] : [i])).map((i: number) => [+x0 + ((ink.pts[i] - r[0]) / r[2]) * (+x1 - +x0), +y1 - ((ink.pts[i + 1] - r[1]) / r[3]) * (+y1 - +y0)]) };
  };
  const [plot0, ink0] = await diagram();
  expect(ink0.on).toBe(plot0.id);
  // (its ranges written out first, as a pan would: the same view)
  await fingers(page, [[cx - 40, cy], [cx + 40, cy]], [[cx - 30, cy], [cx + 50, cy]]);
  const before = await values();
  const zoom = await ed(page, (e) => e.zoom);
  await fingers(page, [[cx - 40, cy], [cx + 40, cy]], [[cx - 80, cy - 20], [cx + 80, cy - 20]]);
  const after = await values();
  // zoomed in on the graph (about twice), the page as it was
  const xr = /\$x:(-?[\d.]+)\.\.(-?[\d.]+)\$/.exec(after.plot.label)!;
  expect(+xr[2] - +xr[1]).toBeCloseTo(5, 0);
  expect(await ed(page, (e) => e.zoom)).toBe(zoom);
  expect(after.plot.x).toBe(plot0.x);
  // the stroke on the same values, though it moved on the page, cut off at the graph's edge
  expect(after.ink.pts[0]).not.toBeCloseTo(before.ink.pts[0], 0);
  expect(after.at.length).toBe(before.at.length);
  after.at.forEach(([x, y]: number[], i: number) => (expect(x).toBeCloseTo(before.at[i][0], 2), expect(y).toBeCloseTo(before.at[i][1], 2)));
  await expect(page.locator(`svg.canvas g[clip-path="url(#plot-${plot0.id})"] [data-sid="${ink0.id}"]`)).toHaveCount(1);
  // one undo step: both back
  await page.keyboard.press('Control+z');
  const undone = await values();
  expect(undone.plot.label).toBe(before.plot.label);
  expect(undone.ink.pts).toEqual(before.ink.pts);
});

/** Pen events, all at once: [type, x, y, buttons, button, pressure]. */
async function penEvents(page: Page, evs: [string, number, number, number, number, number][]) {
  await page.evaluate((evs) => {
    for (const [type, x, y, buttons, button, pressure] of evs)
      (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent(type, { pointerType: 'pen', pointerId: 7, isPrimary: true, clientX: x, clientY: y, pressure, buttons, button, bubbles: true, cancelable: true, composed: true }));
  }, evs);
}
/** Where a part of the page comes to rest (the ring and the dial grow as they open). */
async function centreOf(page: Page, sel: string) {
  await expect(page.locator(sel)).toBeVisible();
  await until(page, () => document.getAnimations().every((a) => a.playState !== 'running'));
  const b = (await page.locator(sel).boundingBox())!;
  return [b.x + b.width / 2, b.y + b.height / 2] as [number, number];
}
/** Points round (cx, cy), r away, from angle a0 to a1 (clockwise as the angle grows: y is down). */
const round = (cx: number, cy: number, r: number, a0: number, a1: number, n = 16) =>
  Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as [number, number]; });

test('with the pen alone: the ring over a graph zooms it with a dial (round clockwise to zoom in) and pans it; a tap finishes, each drag one undo step', async ({ page }) => {
  await type(page, B + 'diagram');
  await page.keyboard.press('Enter');
  await page.keyboard.press('g');
  const c = (await page.locator('svg.canvas').boundingBox())!;
  await pen(page, [[c.x + 60, c.y + 20], [c.x + 200, c.y + 100], [c.x + 400, c.y + 220]]);
  // (no window for a graph made with the pen: it opens when asked, here with enter)
  await expect(page.locator('.graph-ed')).toHaveCount(0);
  expect(await ed(page, (e) => e.sketch.sel.length)).toBe(1);
  await page.keyboard.press('Enter');
  await expect(page.locator('.graph-ed .win')).toBeVisible();
  await page.keyboard.type('y = x');
  await page.keyboard.press('Escape');
  const g = (await page.locator('svg.canvas .pframe').boundingBox())!;
  const [gx, gy] = [g.x + g.width / 2, g.y + g.height / 2];
  const xr = async () => {
    const m = /\$x:(-?[\d.]+)\.\.(-?[\d.]+)\$/.exec((await plots(page))[0]);
    return m ? [+m[1], +m[2]] : [-5, 5];
  };
  /** The pen's side button tapped at (x, y), the tip touching: the ring there. */
  const ring = (x: number, y: number) => penEvents(page, [['pointermove', x, y, 0, -1, 0], ['pointerdown', x, y, 3, 2, 0.5], ['pointerup', x, y, 0, 2, 0]]);
  const tap = ([x, y]: [number, number]) => penEvents(page, [['pointermove', x, y, 0, -1, 0], ['pointerdown', x, y, 1, 0, 0.5], ['pointerup', x, y, 0, 0, 0]]);
  const drag = (pts: [number, number][], buttons = 1) =>
    penEvents(page, [['pointerdown', ...pts[0], buttons, 0, 0.5], ...pts.slice(1).map(([x, y]): [string, number, number, number, number, number] => ['pointermove', x, y, buttons, -1, 0.5]), ['pointerup', ...pts[pts.length - 1], 0, 0, 0]]);

  // zoom: half a turn clockwise, twice as big
  await ring(gx, gy);
  await tap(await centreOf(page, '.radial .item[aria-label="zoom"]'));
  await expect(page.locator('.radial')).toHaveCount(0);
  const [dx, dy] = await centreOf(page, '.dial .middle');
  await drag(round(dx, dy, 70, -Math.PI / 2, Math.PI / 2));
  let [a, b] = await xr();
  expect(b - a).toBeCloseTo(5, 0);
  await expect(page.locator('.dial .middle')).toContainText('×2.0');
  // and back the other way, then a tap: done
  await drag(round(dx, dy, 70, Math.PI / 2, -Math.PI / 2));
  [a, b] = await xr();
  expect(b - a).toBeCloseTo(10, 0);
  await tap([dx + 200, dy]);
  await expect(page.locator('.dial')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  [a, b] = await xr();
  expect(b - a).toBeCloseTo(5, 0);

  // pan: the graph follows the pen
  await ring(gx, gy);
  await tap(await centreOf(page, '.radial .item[aria-label="pan"]'));
  await expect(page.locator('.dial.pan .middle')).toBeVisible();
  const before = await xr();
  await drag([[gx, gy], [gx - 30, gy], [gx - 60, gy]]);
  const after = await xr();
  expect(after[0]).toBeGreaterThan(before[0]);
  expect(after[1] - after[0]).toBeCloseTo(before[1] - before[0], 1);
  await tap([gx, gy]);
  await expect(page.locator('.dial')).toHaveCount(0);

  // the tip touched down on zoom with the side button held: on round the dial from there, without lifting
  await ring(gx, gy);
  const [zx, zy] = await centreOf(page, '.radial .item[aria-label="zoom"]');
  await penEvents(page, [['pointermove', zx, zy, 0, -1, 0], ['pointerdown', zx, zy, 2, 2, 0], ['pointermove', zx, zy, 3, 0, 0.5]]);
  await expect(page.locator('.dial .middle')).toBeVisible();
  const w0 = (await xr())[1] - (await xr())[0];
  const pts = round(gx, gy, 70, -Math.PI / 2, Math.PI / 2);
  await penEvents(page, [...pts.map(([x, y]): [string, number, number, number, number, number] => ['pointermove', x, y, 3, -1, 0.5]), ['pointerup', ...pts[pts.length - 1], 0, 2, 0]]);
  [a, b] = await xr();
  expect(b - a).toBeLessThan(w0 * 0.8);
  // (still open, to go on; a tap finishes)
  await expect(page.locator('.dial .middle')).toBeVisible();
});

test('the eraser takes what’s drawn on a graph, across it and over its edge, but never the graph (only deleting it does)', async ({ page }) => {
  await type(page, B + 'diagram');
  await page.keyboard.press('Enter');
  await page.keyboard.press('g');
  const c = (await page.locator('svg.canvas').boundingBox())!;
  await pen(page, [[c.x + 60, c.y + 20], [c.x + 200, c.y + 100], [c.x + 400, c.y + 220]]);
  // (no window for a graph made with the pen: it opens when asked, here with enter)
  await expect(page.locator('.graph-ed')).toHaveCount(0);
  expect(await ed(page, (e) => e.sketch.sel.length)).toBe(1);
  await page.keyboard.press('Enter');
  await expect(page.locator('.graph-ed .win')).toBeVisible();
  await page.keyboard.type('y = x');
  await page.keyboard.press('Escape');
  const g = (await page.locator('svg.canvas .pframe').boundingBox())!;
  const [gx, gy] = [g.x + g.width / 2, g.y + g.height / 2];
  await pen(page, [[gx - 30, gy], [gx, gy - 10], [gx + 30, gy - 20]]);
  const kinds = () => ed(page, (e) => e.doc.blocks.find((b: any) => b.kind === 'diagram').shapes.map((s: any) => s.k));
  expect(await kinds()).toEqual(['plot', 'ink']);
  // the pen's eraser end, from outside the graph, through the stroke, out over its edge
  const er = (x: number, y: number, type: string, buttons: number): [string, number, number, number, number, number] => [type, x, y, buttons, type === 'pointermove' ? -1 : 5, buttons ? 0.5 : 0];
  await penEvents(page, [er(gx, g.y - 20, 'pointermove', 0), er(gx, g.y - 20, 'pointerdown', 32), ...[0.25, 0.5, 0.75, 1].map((f) => er(gx, g.y - 20 + f * (g.height + 40), 'pointermove', 32)), er(gx, g.y + g.height + 20, 'pointerup', 0)]);
  expect(await kinds()).toEqual(['plot']);
});

test('a graph made with the pen, nothing in it yet: the ring from its ⋯ has zoom, pan and edit graph, which opens its window', async ({ page }) => {
  await type(page, B + 'diagram');
  await page.keyboard.press('Enter');
  await page.keyboard.press('g');
  const c = (await page.locator('svg.canvas').boundingBox())!;
  await pen(page, [[c.x + 60, c.y + 20], [c.x + 200, c.y + 100], [c.x + 400, c.y + 220]]);
  await expect(page.locator('.selmore')).toBeVisible();
  const b = (await page.locator('.selmore').boundingBox())!;
  await penEvents(page, [['pointermove', b.x + b.width / 2, b.y + b.height / 2, 0, -1, 0], ['pointerdown', b.x + b.width / 2, b.y + b.height / 2, 1, 0, 0.5], ['pointerup', b.x + b.width / 2, b.y + b.height / 2, 0, 0, 0]]);
  for (const l of ['zoom', 'pan', 'edit graph']) await expect(page.locator(`.radial .item[aria-label="${l}"]`)).toHaveCount(1);
  const [ex, ey] = await centreOf(page, '.radial .item[aria-label="edit graph"]');
  await penEvents(page, [['pointermove', ex, ey, 0, -1, 0], ['pointerdown', ex, ey, 1, 0, 0.5], ['pointerup', ex, ey, 0, 0, 0]]);
  await expect(page.locator('.graph-ed .win')).toBeVisible();
});

test('an arrow drawn on a graph is on its values, not stuck to its box', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = x');
  await page.keyboard.press('Escape');
  await page.keyboard.press('a');
  const g = (await page.locator('svg.canvas .pframe').boundingBox())!;
  await page.mouse.move(g.x + g.width * 0.3, g.y + g.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(g.x + g.width * 0.6, g.y + g.height * 0.4, { steps: 6 });
  await page.mouse.up();
  const [plot, arrow] = (await shapes(page).then(() => ed(page, (e) => JSON.parse(JSON.stringify(e.doc.blocks.find((b: any) => b.kind === 'diagram').shapes))))) as any[];
  expect(arrow.k).toBe('line');
  expect([arrow.a.to, arrow.b.to]).toEqual([undefined, undefined]);
  expect(arrow.on).toBe(plot.id);
});

test('on the note, a stroke on a graph is pinned where the graph is, so the two go together as the text moves', async ({ page }) => {
  for (const l of ['one', 'two', 'three', 'four', 'five', 'six']) await type(page, l), await page.keyboard.press('Enter');
  await page.keyboard.press('Control+Shift+d');
  await page.keyboard.press('g');
  const first = (await page.locator('.block').nth(0).boundingBox())!;
  await page.mouse.move(first.x + 120, first.y + 4);
  await page.mouse.down();
  await page.mouse.move(first.x + 420, first.y + 150, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.type('y = x');
  await page.keyboard.press('Escape');
  await page.keyboard.press('p');
  // (near the graph's bottom, lines below its top)
  await pen(page, [[first.x + 250, first.y + 110], [first.x + 280, first.y + 120], [first.x + 310, first.y + 125]]);
  const [plot, stroke] = await ed(page, (e) => JSON.parse(JSON.stringify(e.doc.ink)));
  expect(stroke.on).toBe(plot.id);
  expect(stroke.at).toBe(plot.at);
});

test('a graph dragged by its edge takes what’s drawn on it along, the whole way', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = x');
  await page.keyboard.press('Escape');
  const g = (await page.locator('svg.canvas .pframe').boundingBox())!;
  const [gx, gy] = [g.x + g.width / 2, g.y + g.height / 2];
  await page.keyboard.press('p');
  await pen(page, [[gx - 20, gy], [gx, gy - 10], [gx + 20, gy - 20]]);
  const before = await ed(page, (e) => JSON.parse(JSON.stringify(e.doc.blocks.find((b: any) => b.kind === 'diagram').shapes)));
  expect(before[1].on).toBe(before[0].id);
  // selected, then dragged by its edge (inside it, a drag pans it)
  await page.keyboard.press('v');
  await page.mouse.click(gx, gy);
  await page.waitForTimeout(500);
  // (its top edge, away from the handles)
  const [ex, ey] = [g.x + g.width * 0.3, g.y + 4];
  await page.mouse.move(ex, ey);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(ex + i * 10, ey + i * 5);
  await page.mouse.up();
  const after = await ed(page, (e) => JSON.parse(JSON.stringify(e.doc.blocks.find((b: any) => b.kind === 'diagram').shapes)));
  const [dx, dy] = [after[0].x - before[0].x, after[0].y - before[0].y];
  expect(dx).toBeGreaterThan(50);
  expect(after[0].w).toBe(before[0].w);
  // (the stroke as far as the graph, point for point)
  after[1].pts.forEach((v: number, i: number) => expect(v).toBeCloseTo(before[1].pts[i] + (i % 3 === 0 ? dx : i % 3 === 1 ? dy : 0), 1));
});

test('a drag in a graph’s empty space pans it, selected or not, with the pen’s side button too; a drag by its edge moves it', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = x');
  await page.keyboard.press('Escape');
  const g = (await page.locator('svg.canvas .pframe').boundingBox())!;
  const [gx, gy] = [g.x + g.width / 2, g.y + g.height / 2];
  // (nothing selected: a click beside the graph)
  await page.keyboard.press('v');
  await page.mouse.click(g.x + g.width + 30, gy);
  expect(await ed(page, (e) => e.sketch.sel.length)).toBe(0);
  const plot = async () => (await ed(page, (e) => JSON.parse(JSON.stringify(e.doc.blocks.find((b: any) => b.kind === 'diagram').shapes))))[0];
  const before = await plot();
  /** A drag with the pen, its side button held. */
  const barrelDrag = (pts: [number, number][]) =>
    penEvents(page, [['pointermove', ...pts[0], 0, -1, 0], ['pointerdown', ...pts[0], 3, 2, 0.5], ...pts.slice(1).map(([x, y]): [string, number, number, number, number, number] => ['pointermove', x, y, 3, -1, 0.5]), ['pointerup', ...pts[pts.length - 1], 0, 2, 0]]);
  await barrelDrag([[gx, gy], [gx - 30, gy], [gx - 60, gy], [gx - 90, gy]]);
  const panned = await plot();
  expect([panned.x, panned.y]).toEqual([before.x, before.y]);
  const xr = /\$x:(-?[\d.]+)\.\.(-?[\d.]+)\$/.exec(panned.label)!;
  expect(+xr[1]).toBeGreaterThan(-5);
  // by its top edge, away from the handles: moved, showing the same
  const [ex, ey] = [g.x + g.width * 0.3, g.y + 4];
  await page.mouse.click(g.x + g.width + 30, gy);
  await barrelDrag([[ex, ey], [ex + 20, ey + 10], [ex + 40, ey + 20], [ex + 60, ey + 30]]);
  const moved = await plot();
  expect(moved.x).toBeGreaterThan(before.x + 30);
  expect(moved.label).toBe(panned.label);
});

// ── the graph's window ──

const rowCount = (page: Page) => page.locator('.graph-ed .rows .row');

test('in a graph’s window, enter is a new row, ↑ ↓ go between rows, backspace in an empty row takes it away, and esc keeps it all', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = x');
  await page.keyboard.press('Enter');
  await page.keyboard.type('y = 2x');
  await page.keyboard.press('Enter');
  await expect(rowCount(page)).toHaveCount(3);
  // (each row's colour is its curve's; an empty row has none)
  await expect(page.locator('.graph-ed .swatch:not(.none)')).toHaveCount(2);
  await page.keyboard.press('Backspace');
  await expect(rowCount(page)).toHaveCount(2);
  // ↑ to the first row, typing at its end
  await page.keyboard.press('ArrowUp');
  await page.keyboard.type('+1');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.type('+3');
  await page.keyboard.press('Escape');
  await expect(page.locator('.graph-ed')).toHaveCount(0);
  expect(await plots(page)).toEqual(['$y=x+1$\n$y=2x+3$']);
});

test('a row’s × takes it away, “add a row” adds one, and what’s wrong with a row shows under it', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = x +');
  await expect(page.locator('.graph-ed .row .err')).toHaveCount(1);
  await page.locator('.graph-ed .adds').getByText('add a row').click();
  await expect(rowCount(page)).toHaveCount(2);
  expect(await mode(page)).toBe('math');
  await page.keyboard.type('y = x^2');
  await page.locator('.graph-ed .row').first().hover();
  await page.locator('.graph-ed .row').first().locator('.del').click();
  await expect(rowCount(page)).toHaveCount(1);
  await expect(page.locator('.graph-ed .row .err')).toHaveCount(0);
  await page.locator('.graph-ed .done').click();
  expect(await plots(page)).toEqual(['$y=x^{2}$']);
});

test('the range’s fields set what the graph shows; dragging the big graph moves it, the wheel zooms, and “fit” goes back', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = x');
  // (from one field to the other with a click, as you would)
  await page.getByLabel('x from').click();
  await page.keyboard.type('-1');
  await page.getByLabel('x to').click();
  await page.keyboard.type('2pi');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('x to')).toHaveValue('2π');
  // (typing goes back to the rows with a click in them: past the formula, at its end)
  const field = page.locator('.graph-ed .row .field').first();
  await field.click({ position: { x: (await field.boundingBox())!.width - 4, y: 8 } });
  await page.keyboard.type('+1');
  await page.keyboard.press('Escape');
  expect(await plots(page)).toEqual([`$y=x+1$\n$x:-1..2${B}pi$`]);
  // open again: a drag in the big graph pans it
  await page.keyboard.press('Enter');
  const p = (await page.locator('.graph-ed .pane').boundingBox())!;
  await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
  await page.mouse.down();
  await page.mouse.move(p.x + p.width / 2 - 100, p.y + p.height / 2, { steps: 5 });
  await page.mouse.up();
  const lo = +(await page.getByLabel('x from').inputValue());
  expect(lo).toBeGreaterThan(-1);
  await page.mouse.wheel(0, -300);
  const [a, b] = [+(await page.getByLabel('x from').inputValue()), +(await page.getByLabel('x to').inputValue())];
  expect(b - a).toBeLessThan(2 * Math.PI + 1 - 0.5);
  await page.locator('.graph-ed .fit').click();
  await expect(page.getByLabel('x from')).toHaveValue('');
  await page.keyboard.press('Escape');
  expect(await plots(page)).toEqual(['$y=x+1$']);
});

test('a graph’s sliders are in its window: moving one changes the graph, and its fields set how far it goes', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = k x');
  const slider = page.locator('.graph-ed .slider input[type=range]');
  await expect(slider).toHaveCount(1);
  await page.getByLabel('k to').fill('20');
  await page.getByLabel('k to').press('Enter');
  await expect(slider).toHaveAttribute('max', '20');
  await slider.focus();
  await page.keyboard.press('End');
  expect((await shapes(page))[0].params).toEqual({ k: 20 });
  await page.locator('.graph-ed .row .field').first().click();
  await page.keyboard.press('Escape');
  expect(await plots(page)).toEqual(['$y=kx$\n$k:-5..20$']);
});

test('a 3D graph turns with a drag in its window, and a click outside the window keeps what was typed', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('z = x y');
  const p = (await page.locator('.graph-ed .pane').boundingBox())!;
  await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
  await page.mouse.down();
  await page.mouse.move(p.x + p.width / 2 + 60, p.y + p.height / 2, { steps: 5 });
  await page.mouse.up();
  expect((await views(page))[0]).toEqual([-25, 28]);
  // (the dimmed page round the window)
  await page.mouse.click(4, p.y + p.height / 2);
  await expect(page.locator('.graph-ed')).toHaveCount(0);
  expect(await plots(page)).toEqual(['$z=xy$']);
});

test('on a narrow screen the graph’s window fills it, the graph above its rows', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 760 });
  await graph(page);
  await page.keyboard.type('y = x^2');
  const win = (await page.locator('.graph-ed .win').boundingBox())!;
  expect(win.width).toBeCloseTo(400, 0);
  const pane = (await page.locator('.graph-ed .pane').boundingBox())!, rows = (await page.locator('.graph-ed .rows').boundingBox())!;
  expect(pane.y + pane.height).toBeLessThanOrEqual(rows.y + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('in a graph’s window, → at the end of a row’s formula goes to the next row’s start, ← at its start to the row before’s end', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = x');
  await page.keyboard.press('Enter');
  await page.keyboard.type('y = 3');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type('1');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('2');
  expect(await mode(page)).toBe('math');
  await page.keyboard.press('Escape');
  expect(await plots(page)).toEqual(['$y=x2$\n$1y=3$']);
});

test('a row’s swatch picks its curve’s colour; it’s kept with the graph, and goes with its row when another is removed', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = x');
  await page.keyboard.press('Enter');
  await page.keyboard.type('y = 2x');
  await page.locator('.graph-ed .swatch').nth(1).click();
  await expect(page.locator('.graph-ed .colors')).toBeVisible();
  // (esc closes the colours, not the window)
  await page.keyboard.press('Escape');
  await expect(page.locator('.graph-ed .colors')).toHaveCount(0);
  await expect(page.locator('.graph-ed .win')).toBeVisible();
  await page.locator('.graph-ed .swatch').nth(1).click();
  await page.locator('.graph-ed .colors').getByLabel('green').click();
  await expect(page.locator('.graph-ed .pane .pcurve').nth(1)).toHaveAttribute('stroke', 'var(--ink-green)');
  await page.locator('.graph-ed .done').click();
  expect((await shapes(page))[0].colors).toEqual([null, 'green']);
  await expect(page.locator('svg.canvas .pcurve').nth(1)).toHaveAttribute('stroke', 'var(--ink-green)');
  // open again: the first row taken away, the green one is still green
  await page.keyboard.press('Enter');
  await expect(page.locator('.graph-ed .swatch').nth(1)).toHaveCSS('background-color', /.+/);
  await page.locator('.graph-ed .row').first().hover();
  await page.locator('.graph-ed .row').first().locator('.del').click();
  await page.keyboard.press('Escape');
  expect(await plots(page)).toEqual(['$y=2x$']);
  expect((await shapes(page))[0].colors).toEqual(['green']);
  // and back to automatic: no colours of its own
  await page.keyboard.press('Enter');
  await page.locator('.graph-ed .swatch').first().click();
  await page.locator('.graph-ed .colors').getByLabel('automatic').click();
  await page.keyboard.press('Escape');
  expect((await shapes(page))[0].colors).toBeUndefined();
});

test('a row’s swatch also gives its curve a line of its own, dashed or dotted, thin or thick, kept with the graph and in LaTeX', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = x');
  await page.keyboard.press('Enter');
  await page.keyboard.type('y = 2x');
  await page.locator('.graph-ed .swatch').nth(1).click();
  await page.locator('.graph-ed .colors').getByLabel('dotted line').click();
  await page.locator('.graph-ed .colors').getByLabel('thick line').click();
  await expect(page.locator('.graph-ed .pane .pcurve').nth(1)).toHaveClass(/dot/);
  await expect(page.locator('.graph-ed .pane .pcurve').nth(1)).toHaveAttribute('stroke-width', '3.5');
  await expect(page.locator('.graph-ed .pane .pcurve').nth(0)).not.toHaveClass(/dot/);
  await page.keyboard.press('Escape');
  await page.locator('.graph-ed .done').click();
  expect((await shapes(page))[0].looks).toEqual([null, { dash: 'dot', width: 3 }]);
  await expect(page.locator('svg.canvas .pcurve').nth(1)).toHaveClass(/dot/);
  const tex = await page.evaluate(() => (window as any).__nx.tex() as string);
  expect(tex).toMatch(/\\draw\[[^\]]*very thick, dotted\] plot coordinates/);
  // back to solid and usual: none of its own
  await page.keyboard.press('Enter');
  await page.locator('.graph-ed .swatch').nth(1).click();
  await page.locator('.graph-ed .colors').getByLabel('solid line').click();
  await page.locator('.graph-ed .colors').getByLabel('usual line').click();
  await page.keyboard.press('Escape');
  await page.locator('.graph-ed .done').click();
  expect((await shapes(page))[0].looks).toBeUndefined();
});

test('a curve with braces after it is drawn only there: y = x \\{0 < x < 2\\}', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = x ');
  await page.keyboard.type('{0<x<2');
  await page.locator('.graph-ed .done').click();
  expect((await plots(page))[0]).toMatch(/^\$y=x\\left\\\{0<x<2\\right\\\}\$$|^\$y=x\\\{0<x<2\\\}\$$/);
  const xs = await page.evaluate(() => {
    const d = document.querySelector('svg.canvas .pcurve')!.getAttribute('d')!;
    return d.split(/[ML]/).filter(Boolean).map((p) => +p.split(',')[0]);
  });
  const box = await page.evaluate(() => (window as any).__nx.ed.sketch.shapes()[0]);
  // (x from -5 to 5 across the box: 0 to 2 is a fifth of it, from its middle)
  expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(box.w * 0.25);
  expect(Math.min(...xs)).toBeGreaterThan(box.x + box.w * 0.45);
});

test('in the graph’s window, a 2D graph’s axes: a frame or at the edges, arrows, small ticks, more ticks, larger numbers, no grid; kept with it and undone in one step each', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = x');
  const axes = page.locator('.graph-ed section.axes');
  await axes.getByRole('radio', { name: 'frame' }).click();
  await axes.getByRole('button', { name: 'arrows' }).click();
  await axes.getByRole('button', { name: 'small ticks' }).click();
  await axes.getByRole('button', { name: 'more ticks' }).click();
  await axes.getByRole('radio', { name: 'large' }).click();
  await axes.getByRole('button', { name: 'grid' }).click();
  await expect(axes.locator('.stepname')).toHaveText('more');
  await expect(page.locator('.graph-ed .pane .phead')).toHaveCount(1);
  await expect(page.locator('.graph-ed .pane .pgrid')).toHaveCount(0);
  await page.locator('.graph-ed .done').click();
  expect((await shapes(page))[0].axes).toEqual({ style: 'frame', arrows: true, minor: true, ticks: 1, numbers: 'large', grid: false });
  await expect(page.locator('svg.canvas .phead')).toHaveCount(1);
  await expect(page.locator('svg.canvas .ptick.large').first()).toBeVisible();
  // the usual again, one step at a time from the window
  await page.keyboard.press('Enter');
  await axes.getByRole('radio', { name: 'crossing' }).click();
  await page.keyboard.press('Control+z');
  await expect(axes.getByRole('radio', { name: 'frame' })).toHaveAttribute('aria-checked', 'true');
});

test('a vector field’s trajectories: switched on in the graph’s window, from points spread over it or from where it’s shift+clicked; kept with the graph', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('(y, -x)');
  const flow = page.locator('.graph-ed section.flow');
  await expect(flow).toBeVisible();
  const length = () => page.locator('.graph-ed .pane .pcurve').first().getAttribute('d').then((d) => d!.length);
  const plain = await length();
  await flow.getByRole('button', { name: 'trajectories' }).click();
  await expect.poll(length).toBeGreaterThan(plain * 2);
  // shift+click: one from there only
  const p = (await page.locator('.graph-ed .pane').boundingBox())!;
  await page.keyboard.down('Shift');
  await page.mouse.click(p.x + p.width * 0.6, p.y + p.height / 2);
  await page.keyboard.up('Shift');
  await expect(flow.locator('.note')).toContainText('from 1 point');
  await page.locator('.graph-ed .done').click();
  const s = (await shapes(page))[0];
  expect(s.flow).toBe(true);
  expect(s.starts).toHaveLength(1);
  expect(s.starts[0][0]).toBeGreaterThan(0);
  // (in LaTeX too: the field's arrows and the orbit through it)
  const tex = await page.evaluate(() => (window as any).__nx.tex() as string);
  expect(tex.match(/plot coordinates/g)!.length).toBeGreaterThan(20);
});

test('a 3D graph in its window: contours on its floor, colours by height with their key, and a view from the front, the side or above', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('z = x^2 + y^2');
  const win = page.locator('.graph-ed');
  await win.getByRole('button', { name: 'contours on the floor' }).click();
  await win.getByRole('button', { name: 'colour by height' }).click();
  await win.getByRole('radio', { name: 'above' }).click();
  await expect(win.getByRole('radio', { name: 'above' })).toHaveAttribute('aria-checked', 'true');
  await win.getByRole('radio', { name: 'front' }).click();
  await page.locator('.graph-ed .done').click();
  const s = (await shapes(page))[0];
  expect([s.floor, s.colorScale, s.view]).toEqual([true, true, [0, 0]]);
  await expect(page.locator('svg.canvas .pscale')).toHaveCount(1);
  // each undone, one at a time
  await page.keyboard.press('Control+z');
  expect((await shapes(page))[0].view).toBeUndefined();
});

test('a 3D graph saved as a web page of its own: one file with the graph in it, which draws it and turns it as it’s dragged', async ({ page, browser }) => {
  await graph(page);
  await page.keyboard.type('z = x^2 - y^2');
  const dl = page.waitForEvent('download');
  await page.locator('.graph-ed').getByRole('button', { name: 'save as a web page' }).click();
  const d = await dl;
  expect(d.suggestedFilename()).toMatch(/ graph\.html$/);
  const parts: Uint8Array[] = [];
  for await (const ch of (await d.createReadStream()) as unknown as AsyncIterable<Uint8Array>) parts.push(ch);
  const html = await new Blob(parts as BlobPart[]).text();
  expect(html).toMatch(/^<!DOCTYPE html>/);
  expect(html).toContain('<title>z=x^2-y^2</title>');
  expect(html).not.toMatch(/<script[^>]+src=/);
  // opened on its own: drawn, and drawn otherwise once turned
  const other = await browser.newPage();
  await other.setContent(html);
  const picture = () => other.locator('canvas').screenshot();
  const before = await picture();
  const box = (await other.locator('canvas').boundingBox())!;
  const inked = await other.evaluate(() => {
    const c = document.querySelector('canvas')!, d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let k = 3; k < d.length; k += 4) if (d[k] > 0) n++;
    return n / (d.length / 4);
  });
  expect(inked).toBeGreaterThan(0.05);
  await other.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await other.mouse.down();
  await other.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2, { steps: 4 });
  await other.mouse.up();
  expect((await picture()).equals(before)).toBe(false);
  await other.close();
});

/** A drag across the graph's window with a mouse button. */
async function paneDrag(page: Page, button: 'left' | 'middle' | 'right', dx: number, dy = 0) {
  const p = (await page.locator('.graph-ed .pane').boundingBox())!;
  await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
  await page.mouse.down({ button });
  await page.mouse.move(p.x + p.width / 2 + dx, p.y + p.height / 2 + dy, { steps: 5 });
  await page.mouse.up({ button });
}

test('in the graph’s window, a 2D graph pans with the middle or right button too', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = x');
  await paneDrag(page, 'middle', -100);
  const a = +(await page.getByLabel('x from').inputValue());
  expect(a).toBeGreaterThan(-5);
  await paneDrag(page, 'right', -100);
  expect(+(await page.getByLabel('x from').inputValue())).toBeGreaterThan(a);
  // (no menu: the right button was the graph's)
  await expect(page.locator('.graph-ed .win')).toBeVisible();
});

test('in the graph’s window, a 3D graph zooms with the wheel, turns with the left or middle button, and pans with the right', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('z = x y');
  const p = (await page.locator('.graph-ed .pane').boundingBox())!;
  await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
  await page.mouse.wheel(0, -300);
  const [a, b] = [+(await page.getByLabel('x from').inputValue()), +(await page.getByLabel('x to').inputValue())];
  expect(b - a).toBeLessThan(10);
  expect(a + b).toBeCloseTo(0, 1);
  // the middle button turns it
  await paneDrag(page, 'middle', 60);
  expect((await views(page))[0]).toEqual([-25, 28]);
  // the right button pans: what it shows moves, how it's turned doesn't
  await paneDrag(page, 'right', 80);
  expect(+(await page.getByLabel('x from').inputValue())).not.toBeCloseTo(a, 1);
  expect((await views(page))[0]).toEqual([-25, 28]);
  await page.keyboard.press('Escape');
  expect((await plots(page))[0]).toMatch(/^\$z=xy\$\n\$x:.*\$\n\$y:.*\$$/);
});

test('a selected 3D graph in the note zooms with the wheel, one undo step', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('z = x y');
  await page.keyboard.press('Escape');
  const g = (await page.locator('svg.canvas .pframe').boundingBox())!;
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.wheel(0, -200);
  const label = (await plots(page))[0];
  const xr = /\$x:(-?[\d.]+)\.\.(-?[\d.]+)\$/.exec(label)!;
  expect(+xr[2] - +xr[1]).toBeLessThan(10);
  await page.keyboard.press('Control+z');
  expect((await plots(page))[0]).toBe('$z=xy$');
});

test('the graph window’s zoom slider zooms in and out round the middle, smoothly', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = x');
  const zoom = page.getByLabel('zoom', { exact: true });
  await expect(page.locator('.graph-ed .zval')).toHaveValue('1.0×');
  await zoom.fill('1');
  await expect(page.getByLabel('x from')).toHaveValue('-2.5');
  await expect(page.getByLabel('x to')).toHaveValue('2.5');
  await expect(page.locator('.graph-ed .zval')).toHaveValue('2.0×');
  // (between the steps too)
  await zoom.fill('-0.5');
  // (it zooms at the next frame: what the fields say, once it has)
  const span = async () => +(await page.getByLabel('x to').inputValue()) - +(await page.getByLabel('x from').inputValue());
  await expect.poll(() => span().then((w) => Math.abs(w - 10 * Math.SQRT2))).toBeLessThan(0.2);
  const [a, b] = [+(await page.getByLabel('x from').inputValue()), +(await page.getByLabel('x to').inputValue())];
  expect(a + b).toBeCloseTo(0, 1);
});

test('a 3D graph changing is drawn at once on a canvas, and finely (made in a worker) once it’s still', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('z = ' + B + 'sin x ' + B + 'cos y');
  // (while it's typed, in the window: the canvas; then its pictures)
  await expect(page.locator('.graph-ed .pane .plot.three image')).toHaveCount(1, { timeout: 10000 });
  await expect(page.locator('.graph-ed .pane canvas')).toHaveCount(0);
  // dragged with the right button, it pans: the canvas while it moves, never a blank
  const p = (await page.locator('.graph-ed .pane').boundingBox())!;
  await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
  await page.mouse.down({ button: 'right' });
  for (let k = 1; k <= 6; k++) {
    await page.mouse.move(p.x + p.width / 2 + k * 12, p.y + p.height / 2);
    await expect(page.locator('.graph-ed .pane canvas, .graph-ed .pane .plot.three image')).not.toHaveCount(0);
  }
  await page.mouse.up({ button: 'right' });
  await expect(page.locator('.graph-ed .pane .plot.three image')).toHaveCount(1, { timeout: 10000 });
});

test('a slider’s value can be typed: a letter’s (its range widening to take it), and the zoom', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = k x');
  const k = page.getByLabel('k value');
  await expect(k).toHaveValue('1');
  await k.click();
  await page.keyboard.type('2pi');
  await page.keyboard.press('Enter');
  expect((await shapes(page))[0].params.k).toBeCloseTo(2 * Math.PI, 3);
  await expect(k).toHaveValue('6.28');
  // past its end: the range takes it
  await k.fill('12');
  await k.press('Enter');
  expect((await shapes(page))[0].params.k).toBe(12);
  await expect(page.getByLabel('k to')).toHaveValue('12');
  // not a number, or esc: as it was
  await k.fill('abc');
  await k.press('Enter');
  await expect(k).toHaveValue('12');
  await k.fill('3');
  await k.press('Escape');
  await expect(k).toHaveValue('12');
  // the zoom: 4× shows a quarter as much, round the middle
  const z = page.getByLabel('zoom value');
  await z.fill('4×');
  await z.press('Enter');
  await expect(page.getByLabel('x from')).toHaveValue('-1.25');
  await expect(page.getByLabel('x to')).toHaveValue('1.25');
  await expect(z).toHaveValue('4.0×');
  // (the window's still open: esc in a field isn't the window's)
  await expect(page.locator('.graph-ed .win')).toBeVisible();
});

test('a slider’s value under a graph in the note can be typed: a click on it, or enter on the slider; one undo step', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = k x');
  await page.keyboard.press('Escape');
  await page.locator('svg.canvas .pslval').click();
  const field = page.getByLabel('k value');
  await expect(field).toBeFocused();
  await page.keyboard.type('3');
  await page.keyboard.press('Enter');
  expect((await shapes(page))[0].params).toEqual({ k: 3 });
  await expect(page.locator('svg.canvas .pslval')).toHaveText('3');
  // past its end, from the keys: its range widens to take it
  await page.locator('svg.canvas .pslider').focus();
  await page.keyboard.press('Enter');
  await expect(field).toBeFocused();
  await page.keyboard.type('20');
  await page.keyboard.press('Enter');
  expect((await shapes(page))[0].params).toEqual({ k: 20 });
  expect((await plots(page))[0]).toBe('$y=kx$\n$k:-5..20$');
  // esc: as it was
  await page.locator('svg.canvas .pslval').click();
  await page.keyboard.type('7');
  await page.keyboard.press('Escape');
  expect((await shapes(page))[0].params).toEqual({ k: 20 });
  // one undo step each: the range and the value together
  await page.keyboard.press('Control+z');
  expect((await shapes(page))[0].params).toEqual({ k: 3 });
  expect((await plots(page))[0]).toBe('$y=kx$');
});

test('3D surfaces are see-through: how much is set in the graph window (a slider, or typed), kept with the graph', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('z = x y');
  const field = page.getByLabel('opacity value');
  await expect(field).toHaveValue('75%');
  await field.fill('40');
  await field.press('Enter');
  expect((await shapes(page))[0].opacity).toBe(0.4);
  await page.getByLabel('opacity', { exact: true }).fill('1');
  expect((await shapes(page))[0].opacity).toBe(1);
  await page.locator('.graph-ed .done').click();
  await drawn3d(page);
});

test('a 3D graph is drawn again in the new theme’s colours when the theme changes', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('z = x y');
  await page.keyboard.press('Escape');
  await drawn3d(page);
  const before = await page.locator('svg.canvas image.p3d').getAttribute('href');
  await ed(page, (e) => e.updateConfig({ theme: 'paper' }));
  await expect.poll(() => page.locator('svg.canvas image.p3d').getAttribute('href'), { timeout: 10000 }).not.toBe(before);
});

test('a row’s curve can be hidden from its colours: not drawn, its formula still in use, kept with the graph', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('f(x) = x^2');
  await page.keyboard.press('Enter');
  await page.keyboard.type('y = f(x) + 1');
  await expect(page.locator('.graph-ed .pane .pcurve')).toHaveCount(2);
  await page.locator('.graph-ed .swatch').first().click();
  await page.locator('.graph-ed .colors').getByLabel('hide the curve').click();
  await expect(page.locator('.graph-ed .colors')).toHaveCount(0);
  await expect(page.locator('.graph-ed .pane .pcurve')).toHaveCount(1);
  await expect(page.locator('.graph-ed .swatch').first()).toHaveClass(/off/);
  await page.locator('.graph-ed .done').click();
  expect((await shapes(page))[0].hidden).toEqual([true]);
  // (in the note: one curve, no legend for one)
  await expect(page.locator('svg.canvas .pcurve')).toHaveCount(1);
  // shown again
  await page.keyboard.press('Enter');
  await page.locator('.graph-ed .swatch').first().click();
  await page.locator('.graph-ed .colors').getByLabel('show the curve').click();
  await page.keyboard.press('Escape');
  expect((await shapes(page))[0].hidden).toBeUndefined();
});

test('in the graph window, ctrl+z steps back through everything done there; closed, the visit is one undo step', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = k x');
  await page.locator('.graph-ed .done').click();
  const typed = await plots(page);
  // a visit that changes nothing: no undo step
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  // another, changing a lot
  await page.keyboard.press('Enter');
  const p = (await page.locator('.graph-ed .pane').boundingBox())!;
  await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
  await page.mouse.down();
  await page.mouse.move(p.x + p.width / 2 - 80, p.y + p.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(1100);
  await page.locator('.graph-ed .swatch').first().click();
  await page.locator('.graph-ed .colors').getByLabel('red').click();
  const k = page.getByLabel('k value');
  await k.fill('3');
  await k.press('Enter');
  expect((await shapes(page))[0].params).toEqual({ k: 3 });
  // (the keys back to the rows)
  await page.locator('.graph-ed .row .field').first().click();
  // back: the slider, the colour, the pan, one at a time
  await page.keyboard.press('Control+z');
  expect((await shapes(page))[0].params?.k ?? 1).toBe(1);
  await expect(page.locator('.graph-ed .swatch').first()).toHaveCSS('background-color', /.*/);
  expect(await ed(page, (e) => e.graphEd.colors)).not.toEqual({});
  await page.keyboard.press('Control+z');
  expect(await ed(page, (e) => e.graphEd.colors)).toEqual({});
  expect(await page.getByLabel('x from').inputValue()).not.toBe('');
  await page.keyboard.press('Control+z');
  await expect(page.getByLabel('x from')).toHaveValue('');
  // forward again, then close: the whole visit is one step back
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Escape');
  expect((await shapes(page))[0].colors).toEqual(['red']);
  await page.keyboard.press('Control+z');
  expect(await plots(page)).toEqual(typed);
  expect((await shapes(page))[0].colors).toBeUndefined();
});

test('in the graph window, the pointer traces the nearest curve with its coordinates, and a click on a marked point keeps its coordinates showing', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = x^2 - 1');
  const tags = page.locator('.graph-ed .trace .tagtext');
  // (the turn at (0, -1) is marked: a dot)
  await expect(page.locator('.graph-ed .trace .mark')).toHaveCount(3);
  const pane = (await page.locator('.graph-ed .pane').boundingBox())!;
  // the marked turn's place, from its dot
  const dot = (await page.locator('.graph-ed .trace .mark').evaluateAll((els) => els.map((el) => [+el.getAttribute('cx')!, +el.getAttribute('cy')!]))) as number[][];
  const turn = dot.reduce((a, b) => (b[1] > a[1] ? b : a));
  await page.mouse.move(pane.x + turn[0] + 2, pane.y + turn[1] + 1);
  await expect(tags).toHaveText(['(0, −1)']);
  // a click: it stays when the pointer goes along the curve, which is traced
  await page.mouse.click(pane.x + turn[0] + 2, pane.y + turn[1] + 1);
  await page.mouse.move(pane.x + turn[0] + 60, pane.y + turn[1] - 10);
  await expect(tags).toHaveCount(2);
  const traced = (await tags.allTextContents()).find((t) => t !== '(0, −1)')!;
  const [x, y] = traced.slice(1, -1).split(', ').map((v) => +v.replace('−', '-'));
  expect(y).toBeCloseTo(x * x - 1, 2);
  // away from every curve: only the kept one
  await page.mouse.move(pane.x + 5, pane.y + 5);
  await expect(tags).toHaveText(['(0, −1)']);
});

test('a graph’s table of points: typed in the window, drawn as dots, fitted with y_1 ~ a x_1 + b, kept with the graph', async ({ page }) => {
  await graph(page);
  await page.locator('.graph-ed .adds').getByText('add a table').click();
  const points = [[0, 1], [1, 3.1], [2, 4.9], [3, 7]];
  for (const [r, [x, y]] of points.entries()) {
    await page.getByLabel(`x₁, row ${r + 1}`).fill(String(x));
    await page.getByLabel(`y₁, row ${r + 1}`).fill(String(y));
    await page.getByLabel(`y₁, row ${r + 1}`).press('Enter');
  }
  await expect(page.locator('.graph-ed .pane .pdot')).toHaveCount(4);
  // the fit, typed as a row
  await page.locator('.graph-ed .row .field').first().click();
  await page.keyboard.type('y_1');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type(' ~ a x_1');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type(' + b');
  await expect(page.locator('.graph-ed .fitinfo')).toContainText('a = 1.98');
  await expect(page.locator('.graph-ed .fitinfo')).toContainText('b = 1.03');
  await expect(page.locator('.graph-ed .pane .pcurve')).toHaveCount(1);
  await page.keyboard.press('Escape');
  expect((await shapes(page))[0].tables).toEqual([{ x: [0, 1, 2, 3], y: [1, 3.1, 4.9, 7] }]);
  await expect(page.locator('svg.canvas .pdot')).toHaveCount(4);
  // open again: the table's there to change
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('y₁, row 2')).toHaveValue('3.1');
});

test('a 3D graph’s contour lines and where its surfaces meet are switched in its window, kept with it', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('z = x y');
  await page.locator('.graph-ed .switch', { hasText: 'contour lines' }).click();
  expect((await shapes(page))[0].contours).toBe(true);
  await page.locator('.graph-ed .switch', { hasText: 'where surfaces meet' }).click();
  expect((await shapes(page))[0].meets).toBe(false);
  await expect(page.locator('.graph-ed .switch', { hasText: 'where surfaces meet' })).toHaveAttribute('aria-pressed', 'false');
  await page.locator('.graph-ed .switch', { hasText: 'where surfaces meet' }).click();
  expect((await shapes(page))[0].meets).toBeUndefined();
  await page.locator('.graph-ed .done').click();
  await drawn3d(page);
});

/** The knob of the slider under a graph in the note dragged to `at` (0 to 1) along it. */
async function dragKnob(page: Page, at: number) {
  const knob = (await page.locator('svg.canvas .pslknob').boundingBox())!, track = (await page.locator('svg.canvas .psltrack').boundingBox())!;
  await page.mouse.move(knob.x + knob.width / 2, knob.y + knob.height / 2);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * at, knob.y + knob.height / 2, { steps: 5 });
  await page.mouse.up();
}

/** Out of the diagram being drawn in, however many escs it takes. */
async function leave(page: Page) {
  for (let i = 0; i < 4 && (await mode(page)) !== 'text'; i++) await page.keyboard.press('Escape');
  expect(await mode(page)).toBe('text');
}

test('after a drag of a slider in the note, only the keys that move it are the slider’s: ctrl+end, typing and enter are the note’s', async ({ page }) => {
  await type(page, 'before');
  await page.keyboard.press('Enter');
  await graph(page);
  await page.keyboard.type('y = k x');
  await leave(page);
  await dragKnob(page, 0.7);
  // (the arrows still move it, after an undo too)
  await page.keyboard.press('ArrowRight');
  expect((await shapes(page))[0].params.k).toBeCloseTo(2.1, 5);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('ArrowLeft');
  expect((await shapes(page))[0].params.k).toBeCloseTo(1.9, 5);
  await page.keyboard.press('Control+End');
  expect((await shapes(page))[0].params.k).toBeCloseTo(1.9, 5);
  await page.keyboard.type('after');
  await page.keyboard.press('Enter');
  await page.keyboard.type('more');
  expect(await ed(page, (e) => e.doc.blocks.map((b: any) => b.items.map((i: any) => i.ch).join('')))).toEqual(['before', '', 'after', 'more']);
  // a drag, then a click in the text: enter and home are the text's
  await dragKnob(page, 0.6);
  const t = (await page.locator('.block', { hasText: 'before' }).locator('.ch').last().boundingBox())!;
  await page.mouse.click(t.x + t.width, t.y + t.height / 2);
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  expect((await shapes(page))[0].params.k).toBeCloseTo(1, 1);
  expect(await ed(page, (e) => e.doc.blocks.map((b: any) => b.items.map((i: any) => i.ch).join('')))).toEqual(['', 'before', '', 'after', 'more']);
});

test('after a drag of a slider in the graph window, typing goes to the formula, ctrl+z undoes the drag and esc closes the window', async ({ page }) => {
  await graph(page);
  await page.keyboard.type('y = k x');
  const slider = page.locator('.graph-ed .slider input[type=range]');
  const drag = async () => {
    const r = (await slider.boundingBox())!;
    await page.mouse.move(r.x + r.width * 0.6, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width * 0.8, r.y + r.height / 2, { steps: 5 });
    await page.mouse.up();
    expect((await shapes(page))[0].params.k).toBeGreaterThan(2.5);
  };
  await drag();
  // (the arrows still move it)
  const was = (await shapes(page))[0].params.k;
  await page.keyboard.press('ArrowRight');
  expect((await shapes(page))[0].params.k).toBeGreaterThan(was);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect((await shapes(page))[0].params?.k ?? 1).toBe(1);
  await drag();
  await page.keyboard.type('+1');
  await drag();
  await page.keyboard.press('Escape');
  await expect(page.locator('.graph-ed')).toHaveCount(0);
  expect(await plots(page)).toEqual(['$y=kx+1$']);
});

test('\\graph typed after the pen was used opens the graph’s window, as enter for a new box opens its label; picked with the pen, it doesn’t', async ({ page }) => {
  await type(page, B + 'diagram');
  await page.keyboard.press('Enter');
  const c = (await page.locator('svg.canvas').boundingBox())!;
  await pen(page, [[c.x + 60, c.y + 60], [c.x + 120, c.y + 90], [c.x + 200, c.y + 70]]);
  // (the box drawn no longer selected: enter makes another, its label to type)
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  expect(await ed(page, (e) => !!e.sketch.editing)).toBe(true);
  await page.keyboard.type('box');
  await page.keyboard.press('Escape');
  expect(await ed(page, (e) => e.doc.blocks[0].shapes.map((x: any) => x.label ?? ''))).toEqual(['', 'box']);
  await leave(page);
  await page.keyboard.press('Control+End');
  await graph(page);
  await page.keyboard.type('y = x');
  await leave(page);
  expect(await plots(page)).toEqual(['$y=x$']);
  // (no keyboard popping up on a tablet: the window opens when asked)
  await page.keyboard.press('Control+End');
  await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'pen', pointerId: 7, bubbles: true })));
  await ed(page, (e) => e.sketch.insertGraph());
  await page.waitForTimeout(300);
  await expect(page.locator('.graph-ed')).toHaveCount(0);
  expect(await plots(page)).toEqual(['$y=x$', '']);
});

test('Tab in a graph’s formula leaves the keys in the formula: Enter after it is a new row, not the done button', async ({ page }) => {
  await type(page, B + 'graph');
  await page.keyboard.press('Enter');
  await expect(page.locator('.graph-ed .win')).toBeVisible();
  // (the caret in the power, then Tab out of it)
  await page.keyboard.type('y = x^2');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.matches('.graph-ed button') ?? false)).toBe(false);
  await page.keyboard.type('+1');
  await page.keyboard.press('Enter');
  await expect(page.locator('.graph-ed .win')).toBeVisible();
  await page.keyboard.type('y = 2');
  await page.keyboard.press('Escape');
  expect(await plots(page)).toEqual(['$y=x^{2}+1$\n$y=2$']);
});
