// Diagrams and drawing on the note: the tools with the mouse and the keys, shapes joined by
// arrows, labels, the selection; a pen (pressure, its eraser end, drawing on the note at any
// time) and fingers (drawing, or scrolling once a pen has been used; a palm doing nothing).
import { test, expect, open, fresh, type, ed, text, until } from './helpers';
import type { Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

type P = [number, number, number?];

/** A pen (or a finger) along points: hovering first (a pen), down, through them, up. */
async function stroke(page: Page, kind: 'pen' | 'touch', pts: P[], o: { eraser?: boolean; id?: number; hover?: boolean; up?: boolean; ms?: number } = {}) {
  await page.evaluate(
    async ([kind, pts, o]) => {
      const id = o.id ?? (kind === 'pen' ? 7 : 11);
      const fire = (type: string, x: number, y: number, p: number, buttons: number) => {
        const el = document.elementFromPoint(x, y) ?? document.body;
        el.dispatchEvent(new PointerEvent(type, {
          pointerType: kind, pointerId: id, isPrimary: true, clientX: x, clientY: y, pressure: p, buttons,
          button: type === 'pointermove' ? -1 : o.eraser ? 5 : 0, bubbles: true, cancelable: true, composed: true,
        }));
      };
      const held = o.eraser ? 32 : 1;
      const [x0, y0] = pts[0];
      if (kind === 'pen' && o.hover !== false) fire('pointermove', x0, y0, 0, 0);
      fire('pointerdown', x0, y0, pts[0][2] ?? 0.5, held);
      for (const [x, y, p] of pts.slice(1)) {
        // (drawn slowly: a wait between points)
        if (o.ms) await new Promise((r) => setTimeout(r, o.ms));
        fire('pointermove', x, y, p ?? 0.5, held);
      }
      const [x1, y1] = pts[pts.length - 1];
      if (o.up !== false) fire('pointerup', x1, y1, 0, 0);
    },
    [kind, pts, o] as const,
  );
}
/** The pen goes away from the screen (fingers are fingers again). */
async function penAway(page: Page) {
  await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerout', { pointerType: 'pen', pointerId: 7, bubbles: true, relatedTarget: null })));
  await page.waitForTimeout(700);
}
const line = (x0: number, y0: number, x1: number, y1: number, n = 12, p = 0.5): P[] => Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, p]);

async function drag(page: Page, a: [number, number], b: [number, number], mods: string[] = []) {
  for (const m of mods) await page.keyboard.down(m);
  await page.mouse.move(a[0], a[1]);
  await page.mouse.down();
  await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, { steps: 4 });
  await page.mouse.move(b[0], b[1], { steps: 4 });
  await page.mouse.up();
  for (const m of mods) await page.keyboard.up(m);
}

/** A new diagram (via the palette), and where its canvas is on the screen. */
async function diagram(page: Page) {
  await type(page, '\\diagram');
  await page.keyboard.press('Enter');
  await expect(page.locator('svg.canvas')).toBeVisible();
  // (where it comes to rest: the page scrolls smoothly to it)
  const svg = page.locator('svg.canvas').last();
  let c = (await svg.boundingBox())!;
  for (;;) {
    await page.waitForTimeout(80);
    const now = (await svg.boundingBox())!;
    if (now.x === c.x && now.y === c.y) break;
    c = now;
  }
  return { ...c, at: (x: number, y: number): [number, number] => [c.x + x, c.y + y] };
}
const shapes = (page: Page, b?: number) =>
  ed(page, (e) => {
    const blk = e.doc.blocks.find((x: any) => x.kind === 'diagram');
    return JSON.parse(JSON.stringify(blk?.shapes ?? []));
  }) as Promise<any[]>;
const ink = (page: Page) => ed(page, (e) => JSON.parse(JSON.stringify(e.doc.ink ?? []))) as Promise<any[]>;
const sk = <T>(page: Page, f: (s: any) => T) => page.evaluate(`(${f.toString()})(window.__nx.ed.sketch)`) as Promise<T>;
const mode = (page: Page) => ed(page, (e) => e.mode);

// ── a diagram block ──

test('\\diagram puts a diagram after the line and draws in it; esc goes back to the text', async ({ page }) => {
  await type(page, 'above');
  await page.keyboard.press('Enter');
  await diagram(page);
  expect(await ed(page, (e) => e.doc.blocks.map((b: any) => b.kind))).toEqual(['p', 'diagram', 'p']);
  expect(await mode(page)).toBe('sketch');
  await expect(page.locator('.sbar')).toBeVisible();
  await expect(page.locator('.sbar .where')).toHaveText('diagram');
  await expect(page.locator('.status .mode')).toHaveText('DIAGRAM');
  await page.keyboard.press('Escape');
  expect(await mode(page)).toBe('text');
  expect(await ed(page, (e) => [e.b, e.o])).toEqual([1, 0]);
  await expect(page.locator('.sbar')).toHaveCount(0);
});

test('dragging with the box tool makes a box, and what is typed next is its label', async ({ page }) => {
  const c = await diagram(page);
  await drag(page, c.at(40, 40), c.at(200, 110));
  await page.keyboard.type('Start $x^2$');
  await page.keyboard.press('Enter');
  const [s] = await shapes(page);
  // (where it was drawn: no grid unless snapping is on)
  expect(s).toMatchObject({ k: 'rect', label: 'Start $x^{2}$' });
  for (const [k, v] of Object.entries({ x: 40, y: 40, w: 160, h: 70 })) expect(Math.abs(s[k] - v)).toBeLessThanOrEqual(1);
  await expect(page.locator('svg.canvas .label .katex')).toHaveCount(1);
  // the tool stays for the next box (keep the tool, in settings), with this one selected
  expect(await sk(page, (s) => [s.tool, s.sel.length])).toEqual(['rect', 1]);
});

test('math in a label is typed as on the page: the formula shows as it is typed, and a click in it puts the caret there', async ({ page }) => {
  const c = await diagram(page);
  await drag(page, c.at(40, 40), c.at(260, 120));
  await page.keyboard.type('area $x^2');
  // (in the formula, drawn as it will be)
  expect(await mode(page)).toBe('math');
  await expect(page.locator('.lbl-edit .math')).toHaveCount(1);
  await expect(page.locator('.status .mode')).toHaveText('MATH');
  await page.keyboard.press('Escape');
  await expect(page.locator('.status .mode')).toHaveText('LABEL');
  // a click at the formula's start: into it there
  const f = (await page.locator('.lbl-edit .math').boundingBox())!;
  await page.mouse.click(f.x + 1, f.y + f.height / 2);
  expect(await mode(page)).toBe('math');
  expect(await ed(page, (e) => e.mc.off)).toBe(0);
  await page.keyboard.type('2');
  // a click on the words: the caret there, in the text
  const w = (await page.locator('.lbl-edit .ch').first().boundingBox())!;
  await page.mouse.click(w.x + 1, w.y + w.height / 2);
  expect(await mode(page)).toBe('text');
  await page.keyboard.type('the ');
  // shift+enter: a second line
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('m');
  await page.keyboard.press('Enter');
  expect(await mode(page)).toBe('sketch');
  const [s] = await shapes(page);
  expect(s.label).toBe('the area $2x^{2}$\nm');
  await expect(page.locator('svg.canvas .label .katex')).toHaveCount(1);
  // undo: the label as it was, in one step
  await page.keyboard.press('Control+z');
  expect((await shapes(page))[0].label).toBeUndefined();
});

test('a tap with a box tool makes a box of the usual size there', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('o');
  await page.mouse.click(...c.at(200, 100));
  await page.keyboard.press('Escape');
  const [s] = await shapes(page);
  expect(s).toMatchObject({ k: 'ellipse', w: 120, h: 56 });
  expect(Math.abs(s.x - 140)).toBeLessThanOrEqual(1);
  expect(Math.abs(s.y - 72)).toBeLessThanOrEqual(1);
  expect(s.label).toBeUndefined();
});

test('ctrl+arrow while typing a label: the next box beside it, joined by an arrow', async ({ page }) => {
  const c = await diagram(page);
  await page.mouse.click(...c.at(100, 60));
  await page.keyboard.type('one');
  await page.keyboard.press('Control+ArrowRight');
  await page.keyboard.type('two');
  await page.keyboard.press('Control+ArrowDown');
  await page.keyboard.type('three');
  await page.keyboard.press('Enter');
  const list = await shapes(page);
  const boxes = list.filter((s) => s.k === 'rect');
  expect(boxes.map((b) => b.label)).toEqual(['one', 'two', 'three']);
  expect(boxes[1].x).toBe(boxes[0].x + 120 + 64);
  expect(boxes[2].y).toBe(boxes[1].y + 56 + 64);
  const arrows = list.filter((s) => s.k === 'line');
  expect(arrows.map((a) => [a.a.to, a.b.to, a.head])).toEqual([[boxes[0].id, boxes[1].id, 'end'], [boxes[1].id, boxes[2].id, 'end']]);
});

test('an arrow from box to box stays attached when a box is moved', async ({ page }) => {
  const c = await diagram(page);
  await page.mouse.click(...c.at(100, 60));
  await page.keyboard.press('Escape');
  await page.keyboard.press('r');
  await page.mouse.click(...c.at(400, 60));
  await page.keyboard.press('Escape');
  await page.keyboard.press('a');
  await drag(page, c.at(100, 60), c.at(400, 70));
  let list = await shapes(page);
  const [A, B] = list.filter((s) => s.k === 'rect');
  const arrow = list.find((s) => s.k === 'line');
  expect([arrow.a.to, arrow.b.to]).toEqual([A.id, B.id]);
  await page.keyboard.press('v');
  const x2 = async () => Number(await page.locator('svg.canvas line').first().getAttribute('x2'));
  const before = await x2();
  // move the second box down and right
  await drag(page, c.at(400, 60), c.at(480, 156));
  list = await shapes(page);
  expect(list.find((s) => s.id === B.id)).toMatchObject({ x: B.x + 80, y: B.y + 96 });
  expect(await x2()).toBeGreaterThan(before + 40);
});

test('select: a click, shift+click adds, a drag round some selects what lies inside', async ({ page }) => {
  const c = await diagram(page);
  for (const x of [80, 260, 440]) {
    await page.keyboard.press('r');
    await page.mouse.click(...c.at(x, 80));
    await page.keyboard.press('Escape');
  }
  await page.keyboard.press('v');
  await page.mouse.click(...c.at(80, 80));
  expect(await sk(page, (s) => s.sel.length)).toBe(1);
  await page.keyboard.down('Shift');
  await page.mouse.click(...c.at(260, 80));
  await page.keyboard.up('Shift');
  expect(await sk(page, (s) => s.sel.length)).toBe(2);
  // empty place: nothing
  await page.mouse.click(...c.at(600, 220));
  expect(await sk(page, (s) => s.sel.length)).toBe(0);
  await drag(page, c.at(170, 20), c.at(560, 140));
  const list = await shapes(page);
  expect(await sk(page, (s) => s.sel)).toEqual([list[1].id, list[2].id]);
});

test('delete takes the selection; a line joined to a deleted box lets go where it was', async ({ page }) => {
  const c = await diagram(page);
  await page.mouse.click(...c.at(100, 60));
  await page.keyboard.press('Control+ArrowRight');
  await page.keyboard.press('Escape');
  // the new box is selected
  await page.keyboard.press('Delete');
  const list = await shapes(page);
  expect(list.map((s) => s.k)).toEqual(['rect', 'line']);
  expect(list[1].b.to).toBeUndefined();
  expect(list[1].a.to).toBe(list[0].id);
});

test('arrows nudge the selection; ctrl+d copies it; c, w, - and f restyle it', async ({ page }) => {
  const c = await diagram(page);
  await page.mouse.click(...c.at(100, 60));
  await page.keyboard.press('Escape');
  const [s0] = await shapes(page);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  let [s] = await shapes(page);
  expect([s.x, s.y]).toEqual([s0.x + 1, s0.y + 10]);
  await page.keyboard.press('c');
  await page.keyboard.press('w');
  await page.keyboard.press('-');
  await page.keyboard.press('f');
  [s] = await shapes(page);
  expect(s).toMatchObject({ color: 'red', width: 3, dash: true, fill: true });
  await expect(page.locator('.sbar button[aria-label="red colour"]')).toHaveClass(/on/);
  await page.keyboard.press('Control+d');
  const list = await shapes(page);
  expect(list).toHaveLength(2);
  expect([list[1].x, list[1].y]).toEqual([s.x + 16, s.y + 16]);
  expect(list[1]).toMatchObject({ color: 'red', fill: true });
  expect(await sk(page, (s) => s.sel)).toEqual([list[1].id]);
});

test('a diagram as a picture: the right-click menu saves it as a PNG, its shapes in it but not the selection’s handles', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('r');
  await drag(page, c.at(100, 60), c.at(260, 140));
  await page.keyboard.type('$x^2$');
  await page.keyboard.press('Enter');
  await page.mouse.click(...c.at(180, 100), { button: 'right' });
  const dl = page.waitForEvent('download');
  await page.locator('.dmenu .opt', { hasText: 'save the diagram as a PNG picture' }).click();
  const d = await dl;
  expect(d.suggestedFilename()).toMatch(/ diagram\.png$/);
  const parts: Uint8Array[] = [];
  for await (const ch of (await d.createReadStream()) as unknown as AsyncIterable<Uint8Array>) parts.push(ch);
  const png = new DataView(await new Blob(parts as BlobPart[]).arrayBuffer());
  expect([1, 2, 3].map((i) => String.fromCharCode(png.getUint8(i))).join('')).toBe('PNG');
  // (twice as big as on the page)
  expect(png.getUint32(16)).toBeGreaterThan(c.width * 1.5);
});

test('x puts a dot where the selected lines cross, the dots then selected; lines that don’t cross get none', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('l');
  await drag(page, c.at(60, 40), c.at(260, 200));
  await page.keyboard.press('l');
  await drag(page, c.at(60, 200), c.at(260, 40));
  await page.keyboard.press('v');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('x');
  const list = await shapes(page);
  expect(list).toHaveLength(3);
  const dot = list[2];
  expect(dot).toMatchObject({ k: 'ellipse', fill: true });
  expect(Math.abs(dot.x + dot.w / 2 - 160)).toBeLessThan(2);
  expect(Math.abs(dot.y + dot.h / 2 - 120)).toBeLessThan(2);
  expect(await sk(page, (s) => s.sel)).toEqual([dot.id]);
  // (one line alone: nothing to cross)
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Escape');
  await page.mouse.click(...c.at(110, 80));
  await page.keyboard.press('x');
  expect(await shapes(page)).toHaveLength(2);
});

test('k draws a curly brace, its label under its point', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('k');
  await drag(page, c.at(100, 60), c.at(300, 80));
  await page.keyboard.type('n terms');
  await page.keyboard.press('Enter');
  const [b] = await shapes(page);
  expect(b).toMatchObject({ k: 'brace', label: 'n terms' });
  // (the label's under the brace, not on it)
  const label = (await page.locator('svg.canvas .label').boundingBox())!, path = (await page.locator('svg.canvas path.stroke').boundingBox())!;
  expect(label.y).toBeGreaterThanOrEqual(path.y + path.height - 2);
});

test('u draws an arc, a quarter to start with; its ends drag round its middle; u again on it makes it a pie slice', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('u');
  await drag(page, c.at(100, 40), c.at(220, 160));
  await page.keyboard.press('Escape');
  let [a] = await shapes(page);
  expect(a.k).toBe('arc');
  // its handles: the box's, the turn handle, and its two ends
  const ends = await sk(page, (s) => s.handles().filter((h: any) => h.h === 'p0' || h.h === 'p1').map((h: any) => h.p));
  expect(ends).toHaveLength(2);
  // the start dragged to the bottom of the circle: from 270° to 90°, the right half
  const mid = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  await drag(page, c.at(ends[0].x, ends[0].y), c.at(mid.x, mid.y + a.h / 2), ['Shift']);
  [a] = await shapes(page);
  expect([a.from, a.to ?? 90]).toEqual([270, 90]);
  await page.keyboard.press('u');
  [a] = await shapes(page);
  expect(a.pie).toBe(true);
  // (picked up inside it, as a pie slice, and in LaTeX an arc)
  await page.keyboard.press('Escape');
  await page.mouse.click(...c.at(mid.x + a.w / 4, mid.y));
  expect(await sk(page, (s) => s.sel.length)).toBe(1);
  const tex: string = await page.evaluate(() => (window as any).__nx.tex());
  expect(tex).toContain('arc[start angle=-270, end angle=-450');
});

test('a polygon’s sides from the bar’s − and +; its corners dragged, a new one from the middle of a side, one taken away by a double-click', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('n');
  await drag(page, c.at(100, 40), c.at(220, 140));
  await page.keyboard.press('Escape');
  const more = page.locator('.sbar button[aria-label="a side more"]'), fewer = page.locator('.sbar button[aria-label="a side fewer"]');
  await more.dispatchEvent('pointerdown');
  await more.dispatchEvent('pointerdown');
  let [p] = await shapes(page);
  expect(p.sides).toBe(5);
  await expect(page.locator('.sbar .sides .count')).toHaveText('5');
  await fewer.dispatchEvent('pointerdown');
  [p] = await shapes(page);
  expect(p.sides).toBe(4);
  // a corner dragged: its corners its own from then on
  const corner = async (i: number) => (await sk(page, (s) => s.handles()))!.find((h: any) => h.h === `q${i}`).p;
  const q0 = await corner(0);
  await drag(page, c.at(q0.x, q0.y), c.at(q0.x + 30, q0.y - 20));
  [p] = await shapes(page);
  expect(p.pts).toHaveLength(4);
  expect(p).not.toHaveProperty('sides');
  // a new corner from the middle of a side
  const j0 = (await sk(page, (s) => s.handles()))!.find((h: any) => h.h === 'j0').p;
  await drag(page, c.at(j0.x, j0.y), c.at(j0.x + 25, j0.y - 25));
  [p] = await shapes(page);
  expect(p.pts).toHaveLength(5);
  // a double-click on a corner takes it away
  const q2 = await corner(2);
  await page.mouse.dblclick(...c.at(q2.x, q2.y));
  [p] = await shapes(page);
  expect(p.pts).toHaveLength(4);
  // (+ makes it regular again, a side more)
  await more.dispatchEvent('pointerdown');
  [p] = await shapes(page);
  expect(p.sides).toBe(5);
  expect(p).not.toHaveProperty('pts');
});

test('what the right-click menu offers for the selection is in the bar too: bend and curve for a line, group and crossings for two', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('l');
  await drag(page, c.at(60, 40), c.at(260, 200));
  await page.keyboard.press('Escape');
  const word = (w: string) => page.locator('.sbar .context button', { hasText: new RegExp(`^${w}$`) });
  await expect(word('bend')).toHaveCount(0);
  await page.keyboard.press('v');
  await page.mouse.click(...c.at(110, 80));
  await expect(word('bend')).toHaveCount(1);
  await expect(word('curve')).toHaveCount(1);
  await expect(word('group')).toHaveCount(0);
  await word('bend').dispatchEvent('pointerdown');
  expect((await shapes(page))[0].via).toHaveLength(1);
  // two: group them, mark where they cross (the first bent at a square corner now, the second across its upright)
  await page.keyboard.press('l');
  await drag(page, c.at(100, 200), c.at(300, 60));
  await page.keyboard.press('Control+a');
  await expect(word('group')).toHaveCount(1);
  await word('crossings').dispatchEvent('pointerdown');
  expect((await shapes(page)).map((s) => s.k)).toEqual(['line', 'line', 'ellipse']);
});

test('ctrl+z right after drawing a box, its label not typed yet, takes the box back', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('r');
  await drag(page, c.at(40, 40), c.at(160, 110));
  // (its label being typed)
  expect(await sk(page, (s) => s.editing)).toBeTruthy();
  await page.keyboard.press('Control+z');
  expect(await shapes(page)).toHaveLength(0);
  expect(await sk(page, (s) => s.editing)).toBeFalsy();
  // with something typed: that goes first
  await drag(page, c.at(40, 40), c.at(160, 110));
  await page.keyboard.type('ab');
  await page.keyboard.press('Control+z');
  expect(await shapes(page)).toHaveLength(1);
});

test('a shape drawn with the mouse keeps its tool, so the next is drawn at once; the setting off, it goes back to select', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('r');
  await drag(page, c.at(40, 40), c.at(120, 100));
  await page.keyboard.press('Escape');
  expect(await sk(page, (s) => s.tool)).toBe('rect');
  await drag(page, c.at(200, 40), c.at(280, 100));
  await page.keyboard.press('Escape');
  expect((await shapes(page)).map((s) => s.k)).toEqual(['rect', 'rect']);
  await page.evaluate(() => (window as any).__nx.ed.updateConfig({ sketch: { keepTool: false } }));
  await drag(page, c.at(40, 160), c.at(120, 220));
  await page.keyboard.press('Escape');
  expect(await sk(page, (s) => s.tool)).toBe('select');
});

test('n draws a triangle; n again on it adds a side; it’s picked up inside it, and LaTeX draws it corner to corner', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('n');
  await drag(page, c.at(100, 40), c.at(220, 140));
  await page.keyboard.press('Escape');
  let [p] = await shapes(page);
  expect(p.k).toBe('polygon');
  expect(p).not.toHaveProperty('sides');
  await expect(page.locator('.sbar button[aria-label="polygon"]')).toBeVisible();
  await page.keyboard.press('n');
  await page.keyboard.press('n');
  [p] = await shapes(page);
  expect(p.sides).toBe(5);
  await expect(page.locator('svg.canvas path.stroke')).toHaveCount(1);
  expect((await page.locator('svg.canvas path.stroke').getAttribute('d'))!.split('L')).toHaveLength(5);
  const tex: string = await page.evaluate(() => (window as any).__nx.tex());
  expect(tex).toMatch(/\\draw\[semithick, line join=round\] (\([\d.]+,[\d.]+\) -- ){5}cycle;/);
  // (deselected, then picked up again inside it)
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await page.mouse.click(...c.at(160, 100));
  expect(await sk(page, (s) => s.sel.length)).toBe(1);
});

test('the handle above the selection turns it round its middle (shift by 15°); alt+← → turns it by 15°; lines on it follow', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('r');
  await drag(page, c.at(100, 80), c.at(220, 120));
  await page.keyboard.press('Escape');
  const [b0] = await shapes(page);
  await page.keyboard.press('Alt+ArrowRight');
  let [b] = await shapes(page);
  expect(b.rot).toBe(15);
  expect([b.x, b.y, b.w, b.h]).toEqual([b0.x, b0.y, b0.w, b0.h]);
  await expect(page.locator('svg.canvas g[transform^="rotate(15"]')).toHaveCount(1);
  await page.keyboard.press('Alt+ArrowLeft');
  [b] = await shapes(page);
  expect(b).not.toHaveProperty('rot');
  // the handle: dragged a quarter of the way round, from above the middle to its right
  const h = await sk(page, (s) => s.handles().find((x: any) => x.h === 'rot').p);
  const mid = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const r = mid.y - h.y;
  await drag(page, c.at(h.x, h.y), c.at(mid.x + r, mid.y + 3), ['Shift']);
  [b] = await shapes(page);
  expect(b.rot).toBe(90);
  // (picked up where it's turned to: above its middle, beyond where it was)
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await page.mouse.click(...c.at(mid.x, mid.y - 45));
  expect(await sk(page, (s) => s.sel.length)).toBe(1);
  const tex: string = await page.evaluate(() => (window as any).__nx.tex());
  expect(tex).toContain('rotate around={-90:');
  // (undone a step at a time)
  await page.keyboard.press('Control+z');
  expect((await shapes(page))[0]).not.toHaveProperty('rot');
});

test('ctrl+g groups the selection: a click picks the whole group and it moves as one; a box round part of it picks none of it; ctrl+shift+g ungroups', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('r');
  await drag(page, c.at(40, 40), c.at(120, 100));
  await page.keyboard.press('Escape');
  await page.keyboard.press('r');
  await drag(page, c.at(200, 40), c.at(280, 100));
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+g');
  let [a, b] = await shapes(page);
  expect(a.group).toBeTruthy();
  expect(b.group).toBe(a.group);
  // one taken hold of: both, and they move together
  await page.keyboard.press('Escape');
  await drag(page, c.at(80, 70), c.at(80, 110));
  expect(await sk(page, (s) => s.sel.length)).toBe(2);
  const [a1, b1] = await shapes(page);
  expect(a1.y - a.y).toBeGreaterThan(30);
  expect(b1.y - b.y).toBeCloseTo(a1.y - a.y);
  // a box round only one of them: neither
  await page.keyboard.press('Escape');
  await drag(page, c.at(20, 60), c.at(150, 180));
  expect(await sk(page, (s) => s.sel.length)).toBe(0);
  // ctrl+d: the copies are a group of their own
  await page.mouse.click(...c.at(80, 110));
  await page.keyboard.press('Control+d');
  const list = await shapes(page);
  expect(list).toHaveLength(4);
  expect(list[2].group).toBe(list[3].group);
  expect(list[2].group).not.toBe(a.group);
  // ungrouped: a click picks one
  await page.keyboard.press('Control+Shift+g');
  [a, b] = await shapes(page);
  expect(a.group).toBeTruthy();
  await page.keyboard.press('Escape');
  await page.mouse.click(...c.at(80, 110));
  await page.keyboard.press('Control+Shift+g');
  await page.keyboard.press('Escape');
  await page.mouse.click(...c.at(80, 110));
  expect(await sk(page, (s) => s.sel.length)).toBe(1);
});

test('shift+b curves a selected arrow out to its left, through a bend point to drag; again, it has its corner back', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('a');
  await drag(page, c.at(80, 160), c.at(360, 160));
  await page.keyboard.press('v');
  await page.mouse.click(...c.at(140, 160));
  await page.keyboard.press('Shift+B');
  const line = async () => (await shapes(page)).find((s) => s.k === 'line');
  let l = await line();
  expect(l.smooth).toBe(true);
  expect(l.via).toHaveLength(1);
  expect(l.via[0].y).toBeLessThan(120);
  // (drawn along the curve, finely; its arrowhead at its end)
  const pts = (await page.locator('svg.canvas polyline.stroke').getAttribute('points'))!.split(' ');
  expect(pts.length).toBeGreaterThan(20);
  await expect(page.locator('svg.canvas .head')).toHaveCount(1);
  const tex: string = await page.evaluate(() => (window as any).__nx.tex());
  expect(tex).toMatch(/\\draw\[semithick, ->\] plot\[smooth, tension=0\.5\] coordinates \{\([\d.]+,[\d.]+\) \([\d.]+,[\d.]+\) \([\d.]+,[\d.]+\)\};/);
  // picked up on the curve, above where the straight line was
  await page.keyboard.press('Escape');
  await page.mouse.click(...c.at(220, l.via[0].y + 2));
  expect(await sk(page, (s) => s.sel.length)).toBe(1);
  await page.keyboard.press('Shift+B');
  l = await line();
  expect(l).not.toHaveProperty('smooth');
  expect(l.via).toHaveLength(1);
});

test('a line bends: the middle of a selected line dragged out is a bend point, b bends it at a square corner, and a double-click on a bend point takes it out', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('l');
  await drag(page, c.at(80, 80), c.at(360, 200));
  await page.keyboard.press('v');
  await page.mouse.click(...c.at(120, 97));
  expect(await sk(page, (s) => s.sel.length)).toBe(1);
  const line = async () => (await shapes(page)).find((s) => s.k === 'line');
  const l0 = await line();
  const mid = { x: (l0.a.x + l0.b.x) / 2, y: (l0.a.y + l0.b.y) / 2 };
  // its ends, and the middle to drag out
  await expect(page.locator('svg.canvas .handle')).toHaveCount(3);
  await drag(page, c.at(mid.x, mid.y), c.at(mid.x, mid.y - 100));
  let l = await line();
  expect(l.via).toHaveLength(1);
  expect(Math.abs(l.via[0].x - mid.x)).toBeLessThan(2);
  expect(Math.abs(l.via[0].y - (mid.y - 100))).toBeLessThan(2);
  // (its ends, the bend point, and the middles of the two stretches)
  await expect(page.locator('svg.canvas .handle')).toHaveCount(5);
  await expect(page.locator('svg.canvas polyline.stroke')).toHaveCount(1);
  // dragged near in line with the ends: gone again
  await drag(page, c.at(l.via[0].x, l.via[0].y), c.at(mid.x + 1, mid.y + 1));
  expect((await line()).via).toBeUndefined();
  // b: a square corner one way, the other, then straight
  await page.keyboard.press('b');
  expect((await line()).via).toEqual([{ x: l0.b.x, y: l0.a.y }]);
  const tex: string = await page.evaluate(() => (window as any).__nx.tex());
  expect(tex).toMatch(/\\draw\[semithick, -\] \([\d.]+,[\d.]+\) -- \([\d.]+,[\d.]+\) -- \([\d.]+,[\d.]+\);/);
  await page.keyboard.press('b');
  expect((await line()).via).toEqual([{ x: l0.a.x, y: l0.b.y }]);
  // a double-click on the bend point takes it out
  await page.mouse.dblclick(...c.at(l0.a.x, l0.b.y));
  expect((await line()).via).toBeUndefined();
  // (undone a step at a time)
  await page.keyboard.press('Control+z');
  expect((await line()).via).toEqual([{ x: l0.a.x, y: l0.b.y }]);
});

test('a line’s marks: > < and m (or the bar’s buttons) go through an arrowhead, a filled one, a bar, two bars, a dot, a circle and a cross at its end, start and middle; - goes dashed, dotted, solid', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('a');
  await drag(page, c.at(80, 80), c.at(360, 80));
  await page.keyboard.press('v');
  await page.mouse.click(...c.at(220, 80));
  expect(await sk(page, (s) => s.sel.length)).toBe(1);
  const line = async () => (await shapes(page)).find((s) => s.k === 'line');
  // (an arrow: an arrowhead at its end, and the bar showing it, the start and middle bare)
  const marks = page.locator('.sbar button.mark');
  await expect(marks).toHaveCount(3);
  await expect(marks.nth(2)).toHaveAttribute('aria-label', 'mark at the end: arrow');
  await page.keyboard.press('>');
  expect(await line()).toMatchObject({ head: 'none', tip: 'triangle' });
  await expect(page.locator('svg.canvas .head.filled')).toHaveCount(1);
  await page.keyboard.press('<');
  await page.keyboard.press('<');
  await marks.nth(1).click();
  expect(await line()).toMatchObject({ tail: 'triangle', tip: 'triangle', mid: 'arrow' });
  await expect(page.locator('svg.canvas .head')).toHaveCount(3);
  await expect(marks.nth(0)).toHaveAttribute('aria-label', 'mark at the start: triangle');
  // a bar, two bars, a dot, a circle, a cross, then none at the end
  for (const want of ['bar', 'dbar', 'dot', 'circle', 'cross', 'none']) {
    await page.keyboard.press('>');
    // (none at the end: nothing kept for it, as the line has no arrowhead there anyway)
    expect((await line()).tip ?? 'none').toBe(want);
  }
  await page.keyboard.press('-');
  expect((await line()).dash).toBe(true);
  await page.keyboard.press('-');
  expect((await line()).dash).toBe('dot');
  await expect(page.locator('svg.canvas line.stroke.dot')).toHaveCount(1);
  await expect(page.locator('.sbar button[aria-label="dotted"]')).toHaveClass(/on/);
  // in LaTeX: dotted, the marks as arrows.meta's
  const tex: string = await page.evaluate(() => (window as any).__nx.tex());
  expect(tex).toMatch(/\\draw\[semithick, dotted, \{Latex\}-\{\}, postaction=\{decorate, decoration=\{markings, mark=at position 0\.5 with \{\\arrow\{To\}\}\}\}\]/);
  await page.keyboard.press('-');
  expect(await line()).not.toHaveProperty('dash');
  // (undone, a step at a time)
  await page.keyboard.press('Control+z');
  expect((await line()).dash).toBe('dot');
});

test('a corner handle resizes; a line end dragged onto another box attaches to it', async ({ page }) => {
  const c = await diagram(page);
  await page.mouse.click(...c.at(100, 60)); // box at 40,32 120×56
  await page.keyboard.press('Escape');
  await drag(page, c.at(160, 88), c.at(200, 128));
  let [box] = await shapes(page);
  expect(box).toMatchObject({ x: 40, y: 32, w: 160, h: 96 });
  // a free line, then its end onto the box
  await page.keyboard.press('l');
  await drag(page, c.at(400, 200), c.at(500, 220));
  const ln = (await shapes(page)).find((s) => s.k === 'line');
  expect(ln.a.to ?? null).toBeNull();
  await drag(page, c.at(400, 200), c.at(120, 80));
  const after = (await shapes(page)).find((s) => s.k === 'line');
  expect(after.a.to).toBe(box.id);
  [box] = await shapes(page);
});

test('undo and redo while drawing keep drawing', async ({ page }) => {
  const c = await diagram(page);
  await page.mouse.click(...c.at(100, 60));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  expect(await shapes(page)).toHaveLength(1);
  await page.keyboard.press('Control+z');
  expect(await shapes(page)).toHaveLength(0);
  expect(await mode(page)).toBe('sketch');
  await page.keyboard.press('Control+y');
  expect(await shapes(page)).toHaveLength(1);
});

test('the eraser takes the strokes it goes over', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('p');
  await drag(page, c.at(50, 50), c.at(300, 60));
  await drag(page, c.at(50, 150), c.at(300, 160));
  expect((await shapes(page)).map((s) => s.k)).toEqual(['ink', 'ink']);
  await page.keyboard.press('e');
  await drag(page, c.at(150, 20), c.at(160, 90));
  const left = await shapes(page);
  expect(left).toHaveLength(1);
  expect(left[0].pts[1]).toBeGreaterThan(140);
});

test('a pen draws with its pressure; its eraser end erases', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('p');
  await stroke(page, 'pen', Array.from({ length: 30 }, (_, i): P => [c.x + 60 + i * 8, c.y + 120 + Math.sin(i / 3) * 20, 0.1 + (i / 30) * 0.9]));
  const [s] = await shapes(page);
  expect(s).toMatchObject({ k: 'ink', pen: true });
  const ps = s.pts.filter((_: number, i: number) => i % 3 === 2);
  expect(Math.min(...ps)).toBeLessThan(0.3);
  expect(Math.max(...ps)).toBeGreaterThan(0.8);
  // drawn as a filled outline, its width following the pressure
  await expect(page.locator('svg.canvas path.fillink')).toHaveCount(1);
  await stroke(page, 'pen', line(c.x + 150, c.y + 60, c.x + 160, c.y + 180), { eraser: true });
  expect(await shapes(page)).toHaveLength(0);
});

/** Back and forth over a place, `n` times: up and down `h` high, moving right by `w` in all. */
const scratch = (x: number, y: number, w: number, h: number, n = 7): P[] =>
  Array.from({ length: n * 6 + 1 }, (_, i) => {
    const k = Math.floor(i / 6), u = (i % 6) / 6, t = k % 2 ? 1 - u : u;
    return [x + (w * i) / (n * 6), y + h * t, 0.5];
  });

test('scratching a stroke out with the pen erases it; a scratch over nothing stays drawn', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('p');
  await stroke(page, 'pen', line(c.x + 115, c.y + 80, c.x + 165, c.y + 90));
  await stroke(page, 'pen', line(c.x + 60, c.y + 200, c.x + 260, c.y + 210));
  expect(await shapes(page)).toHaveLength(2);
  // over the first stroke only: it goes, and the scratch isn't kept
  await stroke(page, 'pen', scratch(c.x + 120, c.y + 55, 40, 60));
  const left = await shapes(page);
  expect(left).toHaveLength(1);
  expect(left[0].pts[1]).toBeGreaterThan(190);
  // (one undo brings it back)
  await page.keyboard.press('Control+z');
  expect(await shapes(page)).toHaveLength(2);
  // over an empty place: drawn like any stroke
  await stroke(page, 'pen', scratch(c.x + 400, c.y + 110, 40, 60));
  expect(await shapes(page)).toHaveLength(3);
});

test('with scratching out switched off, a scratch is drawn over the stroke', async ({ page }) => {
  await page.evaluate(() => { const e = (window as any).__nx.ed; e.updateConfig({ sketch: { ...e.config.sketch, scratch: false } }); });
  const c = await diagram(page);
  await page.keyboard.press('p');
  await stroke(page, 'pen', line(c.x + 115, c.y + 80, c.x + 165, c.y + 90));
  await stroke(page, 'pen', scratch(c.x + 120, c.y + 55, 40, 60));
  expect(await shapes(page)).toHaveLength(2);
});

test('a scratch drawn slowly is a drawing: it stays, and what is under it too', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('p');
  await stroke(page, 'pen', line(c.x + 115, c.y + 80, c.x + 165, c.y + 90));
  await stroke(page, 'pen', scratch(c.x + 120, c.y + 55, 40, 60), { ms: 60 });
  expect(await shapes(page)).toHaveLength(2);
});

test('a long scratch along a line of writing erases it, back and forth or zigzagging, though each pass takes a while', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('p');
  const writing = () => stroke(page, 'pen', Array.from({ length: 60 }, (_, i): P => [c.x + 40 + i * 7, c.y + 100 + Math.sin(i * 1.3) * 10, 0.5]));
  await writing();
  // back and forth along it, five times, some 300ms a pass
  const across: P[] = Array.from({ length: 5 }, (_, k) => line(k % 2 ? c.x + 460 : c.x + 30, c.y + 100 + k * 3, k % 2 ? c.x + 30 : c.x + 460, c.y + 100 + k * 3, 16).slice(k ? 1 : 0)).flat();
  await stroke(page, 'pen', across, { ms: 20 });
  expect(await shapes(page)).toHaveLength(0);
  // a loose zigzag along it, moving on further than it goes up and down
  await writing();
  const zig: P[] = Array.from({ length: 13 }, (_, i) => [c.x + 30 + i * 36, c.y + (i % 2 ? 125 : 75), 0.5]);
  await stroke(page, 'pen', zig.flatMap((p, i) => (i ? line(zig[i - 1][0], zig[i - 1][1], p[0], p[1], 4).slice(1) : [p])), { ms: 15 });
  expect(await shapes(page)).toHaveLength(0);
});

test('a small mark under a scratch goes; a long stroke it only crosses stays', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('p');
  await stroke(page, 'pen', line(c.x + 138, c.y + 82, c.x + 142, c.y + 86, 3));
  await stroke(page, 'pen', line(c.x + 20, c.y + 100, c.x + 600, c.y + 100));
  expect(await shapes(page)).toHaveLength(2);
  await stroke(page, 'pen', scratch(c.x + 120, c.y + 55, 40, 60));
  const left = await shapes(page);
  expect(left).toHaveLength(1);
  expect(left[0].pts.length).toBeGreaterThan(3);
});

/** A loop round a box (a lasso's way): `n` points on an ellipse. */
const loop = (x: number, y: number, w: number, h: number, n = 24): P[] =>
  Array.from({ length: n + 1 }, (_, i) => [x + w / 2 + (w / 2) * Math.cos((2 * Math.PI * i) / n), y + h / 2 + (h / 2) * Math.sin((2 * Math.PI * i) / n), 0.5]);

/** A pen with its side button held, along points. */
async function barrel(page: Page, pts: P[]) {
  await page.evaluate((pts) => {
    const fire = (type: string, x: number, y: number, buttons: number, button: number) =>
      (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent(type, { pointerType: 'pen', pointerId: 7, isPrimary: true, clientX: x, clientY: y, pressure: 0.5, buttons, button, bubbles: true, cancelable: true, composed: true }));
    fire('pointermove', pts[0][0], pts[0][1], 0, -1);
    fire('pointerdown', pts[0][0], pts[0][1], 3, 2);
    for (const [x, y] of pts.slice(1)) fire('pointermove', x, y, 3, -1);
    const [x1, y1] = pts[pts.length - 1];
    fire('pointerup', x1, y1, 0, 2);
    // (the right-click a browser makes of it)
    (document.elementFromPoint(x1, y1) ?? document.body).dispatchEvent(new MouseEvent('contextmenu', { clientX: x1, clientY: y1, button: 2, bubbles: true, cancelable: true }));
  }, pts);
}

test('a pen with the select tool selects (a drag round some too); a box drawn by pen keeps the tool, no label to type, and a press away from it lets it go before the next', async ({ page }) => {
  const c = await diagram(page);
  // the box tool, by pen: a box, no label editor, still the box tool
  await stroke(page, 'pen', line(c.x + 40, c.y + 40, c.x + 160, c.y + 96));
  expect(await sk(page, (s) => [s.tool, s.editing, s.sel.length])).toEqual(['rect', null, 1]);
  // the next press away from it: the box let go, nothing drawn
  await stroke(page, 'pen', line(c.x + 240, c.y + 40, c.x + 360, c.y + 96));
  expect(await sk(page, (s) => s.sel.length)).toBe(0);
  expect(await shapes(page)).toHaveLength(1);
  await stroke(page, 'pen', line(c.x + 240, c.y + 40, c.x + 360, c.y + 96));
  expect((await shapes(page)).map((s) => s.k)).toEqual(['rect', 'rect']);
  await page.keyboard.press('v');
  await stroke(page, 'pen', [[c.x + 100, c.y + 60]]);
  expect(await sk(page, (s) => s.sel.length)).toBe(1);
  // a lasso round both
  await stroke(page, 'pen', loop(c.x + 10, c.y + 10, c.x + 400 - c.x, 130));
  expect(await sk(page, (s) => s.sel.length)).toBe(2);
  expect(await shapes(page)).toHaveLength(2);
});

test('a box just drawn by pen moves when pressed just outside its lines or on them away from a handle, resizes by a side’s handle, and is let go by a press inside it; a small one shows only its corners’ handles but still resizes by a side and moves from just outside', async ({ page }) => {
  const c = await diagram(page);
  await stroke(page, 'pen', line(c.x + 40, c.y + 40, c.x + 160, c.y + 96));
  const box0 = (await shapes(page))[0];
  expect(await sk(page, (s) => s.handles().map((h: any) => h.h))).toEqual(['nw', 'ne', 'sw', 'se', 'n', 's', 'w', 'e', 'rot']);
  // a little way above its top line, dragged down: it moves, nothing drawn
  await stroke(page, 'pen', line(c.x + 68, c.y + 14, c.x + 68, c.y + 54));
  let s = await shapes(page);
  expect(s).toHaveLength(1);
  expect(s[0].y).toBeGreaterThan(box0.y + 30);
  expect([s[0].w, s[0].h]).toEqual([box0.w, box0.h]);
  // its right side's handle: wider, as tall
  await stroke(page, 'pen', line(c.x + s[0].x + s[0].w, c.y + s[0].y + s[0].h / 2, c.x + s[0].x + s[0].w + 40, c.y + s[0].y + s[0].h / 2 + 20));
  const wide = (await shapes(page))[0];
  expect(wide.w).toBeGreaterThan(box0.w + 30);
  expect([wide.x, wide.y, wide.h]).toEqual([s[0].x, s[0].y, s[0].h]);
  // its top line, away from its handle: it moves
  await stroke(page, 'pen', line(c.x + wide.x + 24, c.y + wide.y, c.x + wide.x + 24, c.y + wide.y - 20));
  const up = (await shapes(page))[0];
  expect(up.y).toBeLessThan(wide.y - 12);
  expect([up.x, up.w, up.h]).toEqual([wide.x, wide.w, wide.h]);
  // its top handle: taller, as wide
  await stroke(page, 'pen', line(c.x + up.x + up.w / 2, c.y + up.y, c.x + up.x + up.w / 2, c.y + up.y - 20));
  const tall = (await shapes(page))[0];
  expect(tall.h).toBeGreaterThan(up.h + 12);
  expect([tall.x, tall.w, tall.y + tall.h]).toEqual([up.x, up.w, up.y + up.h]);
  // a little way in from its left side: it moves too
  await stroke(page, 'pen', line(c.x + tall.x + 24, c.y + tall.y + tall.h / 2, c.x + tall.x + 64, c.y + tall.y + tall.h / 2));
  const went = (await shapes(page))[0];
  expect(went.x).toBeGreaterThan(tall.x + 24);
  expect([went.y, went.w, went.h]).toEqual([tall.y, tall.w, tall.h]);
  // a press in its middle: let go, nothing drawn
  await stroke(page, 'pen', [[c.x + went.x + went.w / 2, c.y + went.y + went.h / 2]]);
  expect(await sk(page, (s) => s.sel.length)).toBe(0);
  expect(await shapes(page)).toHaveLength(1);
  // a small box: its corners' handles only
  await stroke(page, 'pen', line(c.x + 300, c.y + 40, c.x + 336, c.y + 70));
  const small = (await shapes(page))[1];
  expect(await sk(page, (s) => s.handles().map((h: any) => h.h))).toEqual(['nw', 'ne', 'sw', 'se', 'rot']);
  // its right side still widens it
  await stroke(page, 'pen', line(c.x + small.x + small.w, c.y + small.y + small.h / 2, c.x + small.x + small.w + 20, c.y + small.y + small.h / 2));
  const wider = (await shapes(page))[1];
  expect(wider.w).toBeGreaterThan(small.w + 12);
  expect([wider.x, wider.y, wider.h]).toEqual([small.x, small.y, small.h]);
  // and from a little way below it (past its bottom handle, now it's wide enough for one), it moves
  await stroke(page, 'pen', line(c.x + wider.x + wider.w / 2, c.y + wider.y + wider.h + 15, c.x + wider.x + wider.w / 2 + 40, c.y + wider.y + wider.h + 55));
  const moved = (await shapes(page))[1];
  expect(moved.y).toBeGreaterThan(wider.y + 24);
  expect([moved.w, moved.h]).toEqual([wider.w, wider.h]);
  expect(await shapes(page)).toHaveLength(2);
});

test('the cursor over a selected box shows what a press there does: resize from a corner or a side, move on it or just outside it', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('r');
  await drag(page, [c.x + 40, c.y + 40], [c.x + 160, c.y + 120]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await page.mouse.click(c.x + 100, c.y + 80);
  const cursor = async (x: number, y: number) => {
    await page.mouse.move(c.x + x, c.y + y);
    return page.locator('svg.canvas').last().evaluate((el) => getComputedStyle(el).cursor);
  };
  const b = (await shapes(page))[0];
  expect(await cursor(b.x, b.y)).toBe('nwse-resize');
  expect(await cursor(b.x + b.w, b.y)).toBe('nesw-resize');
  expect(await cursor(b.x + b.w / 2, b.y + b.h)).toBe('ns-resize');
  expect(await cursor(b.x + b.w, b.y + b.h / 2)).toBe('ew-resize');
  // (on a side away from its handle: it moves)
  expect(await cursor(b.x + b.w / 4, b.y)).toBe('move');
  expect(await cursor(b.x + b.w / 2, b.y + b.h / 2)).toBe('move');
  // (just outside it)
  expect(await cursor(b.x + b.w + 20, b.y + b.h / 2)).toBe('move');
  expect(await cursor(b.x + b.w + 100, b.y + b.h / 2)).toBe('default');
});

test('the pen’s side button lassoes what it goes round, whatever the tool, with no right-click menu', async ({ page }) => {
  const c = await diagram(page);
  await stroke(page, 'pen', line(c.x + 40, c.y + 40, c.x + 160, c.y + 96));
  // (a tap away from it lets it go first)
  await stroke(page, 'pen', [[c.x + 300, c.y + 200]]);
  await stroke(page, 'pen', line(c.x + 240, c.y + 40, c.x + 360, c.y + 96));
  await page.keyboard.press('p');
  // round the first box only
  await barrel(page, loop(c.x + 30, c.y + 20, 140, 96));
  const ids = (await shapes(page)).map((s) => s.id);
  expect(await sk(page, (s) => s.sel)).toEqual([ids[0]]);
  expect(await sk(page, (s) => [s.tool, s.lasso])).toEqual(['pen', null]);
  await expect(page.locator('.menu')).toHaveCount(0);
  expect(await shapes(page)).toHaveLength(2);
  // on a shape: it's picked, and dragged along
  const before = (await shapes(page))[1].x;
  await barrel(page, line(c.x + 300, c.y + 68, c.x + 340, c.y + 68));
  expect(await sk(page, (s) => s.sel)).toEqual([ids[1]]);
  expect((await shapes(page))[1].x).toBeGreaterThan(before + 30);
});

/** The pen's side button pressed with the pen in the air (as some drivers send it), along points: each `true` touches down there. */
async function airBarrel(page: Page, pts: [number, number, boolean][], wait = 0) {
  // (all at once, but for a wait before it's let go: a short press is a fraction of a second)
  const fire = (evs: [string, number, number, boolean, number, number][]) =>
    page.evaluate((evs) => {
      for (const [type, x, y, down, button, buttons] of evs)
        (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent(type, { pointerType: 'pen', pointerId: 7, isPrimary: true, clientX: x, clientY: y, pressure: down ? 0.5 : 0, buttons, button, bubbles: true, cancelable: true, composed: true }));
    }, evs);
  const [x0, y0] = pts[0], [x1, y1] = pts[pts.length - 1];
  const press: [string, number, number, boolean, number, number][] = [
    ['pointermove', x0, y0, false, -1, 0],
    ['pointerdown', x0, y0, false, 2, 2],
    ...pts.slice(1).map(([x, y, down]): [string, number, number, boolean, number, number] => ['pointermove', x, y, down, -1, down ? 3 : 2]),
  ];
  const up: [string, number, number, boolean, number, number] = ['pointerup', x1, y1, false, 2, 0];
  if (!wait) return fire([...press, up]);
  await fire(press);
  await page.waitForTimeout(wait);
  await fire([up]);
}

test('the side button pressed with the pen in the air moves nothing till the tip touches down; a short press opens the ring, though the pen moved, and another away from its items closes it', async ({ page }) => {
  const c = await diagram(page);
  await stroke(page, 'pen', line(c.x + 40, c.y + 40, c.x + 160, c.y + 96));
  await stroke(page, 'pen', [[c.x + 300, c.y + 200]]);
  const box = (await shapes(page))[0];
  // pressed over the box, the pen hovering on: nothing moves
  await airBarrel(page, [[c.x + 100, c.y + 68, false], [c.x + 130, c.y + 80, false], [c.x + 160, c.y + 90, false]]);
  await expect(page.locator('.radial .middle')).toBeVisible();
  expect((await shapes(page))[0]).toMatchObject({ x: box.x, y: box.y });
  // pressed again in its middle, or away from it: closed, nothing chosen
  const before = await sk(page, (s) => [s.tool, s.sel.length, s.stroke, s.width]);
  for (const away of [false, true]) {
    if (away) {
      await airBarrel(page, [[c.x + 100, c.y + 68, false]]);
      await expect(page.locator('.radial .middle')).toBeVisible();
    }
    const mid = (await page.locator('.radial .middle').boundingBox())!;
    const [ix, iy] = [mid.x + mid.width / 2 + (away ? 260 : 0), mid.y + mid.height / 2];
    await airBarrel(page, [[ix, iy, false]]);
    await expect(page.locator('.radial .middle')).toHaveCount(0);
    await expect(page.locator('.menu')).toHaveCount(0);
    expect(await sk(page, (s) => [s.tool, s.sel.length, s.stroke, s.width])).toEqual(before);
  }
  // held longer, hovering: no ring, nothing moved
  await airBarrel(page, [[c.x + 100, c.y + 68, false], [c.x + 130, c.y + 80, false]], 400);
  await page.waitForTimeout(100);
  await expect(page.locator('.radial .middle')).toHaveCount(0);
  expect((await shapes(page))[0]).toMatchObject({ x: box.x, y: box.y });
  // the tip down on it, the button held: it's dragged along from there
  await airBarrel(page, [[c.x + 60, c.y + 20, false], [c.x + 100, c.y + 68, true], [c.x + 120, c.y + 68, true], [c.x + 140, c.y + 68, true]]);
  expect((await shapes(page))[0].x).toBeGreaterThan(box.x + 30);
  await page.waitForTimeout(100);
  await expect(page.locator('.radial .middle')).toHaveCount(0);
});

test('the side button lassoes what is drawn on the note too', async ({ page }) => {
  await type(page, 'some text to draw on');
  await stroke(page, 'pen', line(300, 200, 400, 200));
  await stroke(page, 'pen', line(300, 260, 400, 260));
  await barrel(page, loop(280, 180, 140, 40));
  expect(await sk(page, (s) => s.sel.length)).toBe(1);
});

test('the diagram grows to hold what is drawn below it; its bottom edge drags', async ({ page }) => {
  const c = await diagram(page);
  const h0 = await ed(page, (e) => e.blk.h);
  expect(h0).toBe(280);
  await page.keyboard.press('p');
  await drag(page, c.at(100, 200), c.at(120, 275));
  const h1 = await ed(page, (e) => e.blk.h);
  expect(h1).toBeGreaterThan(280);
  const g = (await page.locator('.dgrip').boundingBox())!;
  await drag(page, [g.x + g.width / 2, g.y + 3], [g.x + g.width / 2, g.y + 103]);
  expect(await ed(page, (e) => e.blk.h)).toBeGreaterThan(h1 + 90);
  // not above what's drawn
  await drag(page, [g.x + g.width / 2, g.y + 103], [g.x + g.width / 2, c.y - 200]);
  expect(await ed(page, (e) => e.blk.h)).toBeGreaterThanOrEqual(275);
});

test('a click on the text leaves the diagram; a click on the diagram goes into it, to select', async ({ page }) => {
  await type(page, 'some text');
  await page.keyboard.press('Enter');
  const c = await diagram(page);
  await page.mouse.click(...c.at(100, 60));
  await page.keyboard.press('Escape');
  const t = (await page.locator('.block').first().boundingBox())!;
  await page.mouse.click(t.x + 20, t.y + t.height / 2);
  expect(await mode(page)).toBe('text');
  expect(await ed(page, (e) => e.b)).toBe(0);
  await page.mouse.click(...c.at(100, 60));
  expect(await mode(page)).toBe('sketch');
  expect(await sk(page, (s) => [s.tool, s.sel.length])).toEqual(['select', 1]);
});

test('the text tool: a click, then type; an empty text goes', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('t');
  await page.mouse.click(...c.at(300, 150));
  await page.keyboard.type('note');
  await page.keyboard.press('Enter');
  let list = await shapes(page);
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ k: 'text', label: 'note' });
  expect(list[0].w).toBeGreaterThan(20);
  await page.keyboard.press('t');
  await page.mouse.click(...c.at(100, 220));
  await page.keyboard.press('Escape');
  list = await shapes(page);
  expect(list).toHaveLength(1);
});

test('a new text shows only its field, the hint in full, and its frame once typed', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('t');
  await page.mouse.click(...c.at(300, 150));
  const field = page.locator('.lbl-edit .field');
  await expect(field).toBeVisible();
  await expect(page.locator('.selbox')).toHaveCount(0);
  // (the hint isn't cut short: the field is as wide as it)
  expect(await field.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect((await field.boundingBox())!.width).toBeGreaterThan(110);
  await page.keyboard.type('note');
  await page.keyboard.press('Enter');
  await expect(page.locator('.selbox')).toHaveCount(1);
});

test('a double-click on a box types its label; the keyboard alone makes and labels boxes', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('Enter'); // nothing selected: a new box, its label to type
  await page.keyboard.type('alpha');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+ArrowRight');
  await page.keyboard.type('beta');
  await page.keyboard.press('Enter');
  // tab goes round the shapes: beta, its arrow, then round to alpha
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const list = await shapes(page);
  expect(list.filter((s) => s.k === 'rect').map((s) => s.label)).toEqual(['alpha', 'beta']);
  expect(await sk(page, (s) => s.sel)).toEqual([list[0].id]);
  const b = list[0];
  await page.mouse.dblclick(c.x + b.x + b.w / 2, c.y + b.y + b.h / 2);
  await page.keyboard.press('Control+a');
  await page.keyboard.type('gamma');
  await page.keyboard.press('Enter');
  expect((await shapes(page))[0].label).toBe('gamma');
});

test('shapes copy and paste as shapes, joined lines with them', async ({ page }) => {
  const c = await diagram(page);
  await page.mouse.click(...c.at(100, 60));
  await page.keyboard.press('Control+ArrowRight');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+a');
  const copied = await page.evaluate(() => {
    let got = '';
    (window as any).__nx.ed.clipboard.copy({ clipboardData: { setData: (_: string, t: string) => (got = t) }, preventDefault() {} }, false);
    return got;
  });
  expect(JSON.parse(copied).shapes).toHaveLength(3);
  await page.evaluate((t) => (window as any).__nx.ed.clipboard.paste({ clipboardData: { getData: () => t, files: [] }, preventDefault() {} }), copied);
  const list = await shapes(page);
  expect(list).toHaveLength(6);
  const line2 = list[5];
  expect([line2.a.to, line2.b.to]).toEqual([list[3].id, list[4].id]);
});

test('a diagram is kept with the note (after a reload)', async ({ page }) => {
  const c = await diagram(page);
  await page.mouse.click(...c.at(100, 60));
  await page.keyboard.type('kept');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect.poll(() => ed(page, (e) => e.dirty), { timeout: 5000 }).toBe(false);
  await page.reload();
  await until(page, () => (window as any).__nx);
  const list = await shapes(page);
  expect(list).toHaveLength(1);
  expect(list[0].label).toBe('kept');
  await expect(page.locator('svg.canvas .label')).toHaveText('kept');
});

// ── on the note ──

test('ctrl+shift+d draws on the note; a drawing is pinned to the line under it', async ({ page }) => {
  await type(page, 'first line of text');
  await page.keyboard.press('Enter');
  await type(page, 'second line');
  await page.keyboard.press('Control+Shift+d');
  expect(await mode(page)).toBe('sketch');
  await expect(page.locator('.status .mode')).toHaveText('SKETCH');
  await expect(page.locator('.toolbar .b-pen')).toHaveClass(/here/);
  // (the drawing bar, with no label)
  await expect(page.locator('.sbar')).toBeVisible();
  await expect(page.locator('.sbar .where')).toHaveCount(0);
  const second = (await page.locator('.block').nth(1).boundingBox())!;
  await drag(page, [second.x + 10, second.y + second.height / 2], [second.x + 200, second.y + second.height / 2 + 4]);
  const [s] = await ink(page);
  // pinned to the first character of the second line
  expect(s.at).toBe(await ed(page, (e) => e.doc.blocks[1].items[0].id));
  await page.keyboard.press('Escape');
  expect(await mode(page)).toBe('text');
  await expect(page.locator('.note-ink path')).toHaveCount(1);
});

test('drawing on the note shows the edges of what a PDF shows (the text’s, as on screen), and ink past them fades; the setting hides them', async ({ page }) => {
  await type(page, 'some text');
  const edge = page.locator('.sheet .edge');
  // (not while typing)
  await expect(edge).toHaveCount(0);
  await page.keyboard.press('Control+Shift+d');
  await expect(edge).toHaveCount(2);
  // where the text starts and ends on screen (the page less its padding)
  const pg = (await page.locator('.page').boundingBox())!;
  const left = (await page.locator('.block .ch').first().boundingBox())!.x;
  const width = await ed(page, (e) => e.paper.width);
  expect(Math.abs(left + width - (pg.x + pg.width - 32))).toBeLessThan(2);
  expect(Math.abs((await edge.nth(0).boundingBox())!.x - left)).toBeLessThan(2);
  expect(Math.abs((await edge.nth(1).boundingBox())!.x - (left + width))).toBeLessThan(2);
  // the ink is masked: inside the edges as it is, outside faded
  const t = (await page.locator('.block').first().boundingBox())!;
  await drag(page, [t.x + 10, t.y + 10], [left + width + 20, t.y + 14]);
  await expect(page.locator('.note-ink path')).toHaveCount(1);
  const id = await page.locator('.note-ink g[mask]').getAttribute('mask');
  const rects = page.locator(`mask${id!.slice(4, -1)} rect`);
  await expect(rects).toHaveCount(2);
  expect(Number(await rects.nth(1).getAttribute('width'))).toBe(width);
  expect(Math.abs(Number(await rects.nth(1).getAttribute('x')) - (left - pg.x))).toBeLessThan(2);
  // zoomed, still the text's edges
  await page.evaluate(() => (window as any).__nx.ed.setZoom(1.25));
  await page.waitForTimeout(300);
  const right = (await page.locator('.page').boundingBox())!;
  expect(Math.abs((await edge.nth(1).boundingBox())!.x - (right.x + right.width - 32))).toBeLessThan(2);
  // turned off: no edges and no fading
  await page.evaluate(() => (window as any).__nx.ed.updateConfig({ sketch: { ...(window as any).__nx.ed.globalConfig.sketch, guides: false } }));
  await expect(edge).toHaveCount(0);
  await expect(page.locator('.note-ink g[mask]')).toHaveCount(0);
  // (and the ink stays)
  await expect(page.locator('.note-ink path')).toHaveCount(1);
});

test('nothing is drawn beside the page: a stroke started there draws nothing, one going past its side is cut off there; the eraser still works there', async ({ page }) => {
  await type(page, 'some text');
  const pg = (await page.locator('.page').boundingBox())!;
  // (low enough to be clear of the drawing bar over the page, and its shadow, wider than the page)
  const y = pg.y + 160;
  // (the window wider than the page: room beside it)
  expect(pg.x).toBeGreaterThan(60);
  await stroke(page, 'pen', line(pg.x - 50, y, pg.x - 10, y + 20));
  expect(await ink(page)).toHaveLength(0);
  // from the page out past its right side: drawn as it went, shown cut off at the side
  await stroke(page, 'pen', line(pg.x + pg.width - 100, y, pg.x + pg.width + 60, y + 10));
  const [s] = await ink(page);
  const xs = (s.pts as number[]).filter((_, i) => i % 3 === 0);
  expect(Math.max(...xs) + (await ed(page, (e) => e.sketch.textLeft()))).toBeGreaterThan(pg.width + 40);
  expect(await page.locator('.note-ink').evaluate((el) => getComputedStyle(el).clipPath)).toMatch(/inset\(-100000px 0px/);
  // (the part past the side not drawn: the window there as empty as beside the page)
  const shot = await page.screenshot({ clip: { x: pg.x + pg.width + 10, y: y - 10, width: 40, height: 30 } });
  const empty = await page.screenshot({ clip: { x: pg.x + pg.width + 10, y: y + 200, width: 40, height: 30 } });
  expect(shot.equals(empty)).toBe(true);
  // ink beside the page from before (older notes): the eraser takes it from there
  await page.evaluate((w) => {
    const e = (window as any).__nx.ed;
    const ink = e.doc.ink[0];
    // (a short stroke a little way past the page's right side, as high as the first; kept
    // from the text's left edge)
    const x = w - e.sketch.textLeft();
    e.doc.ink = [...e.doc.ink, { ...ink, id: 'outside', pts: [x + 20, ink.pts[1], 0.5, x + 70, ink.pts[1] + 4, 0.5] }];
    e.touch();
  }, pg.width);
  await expect(page.locator('.note-ink path')).toHaveCount(2);
  const out = (await page.locator('.note-ink path').nth(1).boundingBox())!;
  expect(out.x + out.width).toBeGreaterThan(pg.x + pg.width);
  const ex = pg.x + pg.width + 40, ey = out.y + out.height / 2;
  await stroke(page, 'pen', line(ex, ey - 30, ex, ey + 30), { eraser: true });
  await expect.poll(async () => (await ink(page)).map((q) => q.id)).not.toContain('outside');
});

test('the page scrolls on a screen past the lowest drawing, so there’s always room to draw on below it', async ({ page }) => {
  await type(page, 'some text');
  const sc = page.locator('.scroller');
  const height = () => sc.evaluate((e) => e.scrollHeight);
  const view = await sc.evaluate((e) => e.clientHeight);
  // (a pen once used: a screen below the text already)
  const t = (await page.locator('.block').first().boundingBox())!;
  await stroke(page, 'pen', line(t.x, t.y + 20, t.x + 100, t.y + 30));
  await penAway(page);
  for (let i = 0; i < 3; i++) {
    // down to the bottom, and a stroke there
    await sc.evaluate((e) => (e.scrollTop = e.scrollHeight));
    const h = await height();
    const y = view - 60;
    await stroke(page, 'pen', line(t.x + 40, y, t.x + 200, y + 20));
    await penAway(page);
    // (room again under it: a screen past it)
    expect(await height()).toBeGreaterThan(h + view / 2);
  }
});

test('a drawing on the note goes where its line goes', async ({ page }) => {
  await type(page, 'one');
  await page.keyboard.press('Enter');
  await type(page, 'two');
  const two = (await page.locator('.block').nth(1).boundingBox())!;
  await stroke(page, 'pen', line(two.x, two.y + 8, two.x + 150, two.y + 12));
  await page.keyboard.press('Escape');
  const top = async () => (await page.locator('.note-ink path').first().boundingBox())!.y;
  const lineTop = async () => (await page.locator('.block').nth(1).boundingBox())!.y;
  const gap = (await top()) - (await lineTop());
  // a paragraph above (enter at the start of the note): it moves down with "two"
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect.poll(async () => Math.round((await top()) - (await page.locator('.block').nth(3).boundingBox())!.y)).toBe(Math.round(gap));
  // its line deleted: the drawing stays (on the line before)
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Shift+Home');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  expect(await ink(page)).toHaveLength(1);
  const ids = await ed(page, (e) => e.doc.blocks.map((b: any) => b.id));
  expect(ids).toContain((await ink(page))[0].at);
});

test('a pen on the note draws without asking; typing goes back to the text', async ({ page }) => {
  await type(page, 'notes');
  const t = (await page.locator('.block').first().boundingBox())!;
  await stroke(page, 'pen', line(t.x, t.y + 30, t.x + 120, t.y + 40));
  expect(await mode(page)).toBe('sketch');
  expect(await ink(page)).toHaveLength(1);
  expect((await ink(page))[0]).toMatchObject({ k: 'ink', pen: true });
  await page.keyboard.type('!');
  expect(await mode(page)).toBe('text');
  expect(await text(page)).toBe('notes!');
});

test('on the note, a zigzag along a written word scratches it out; a long stroke through it does not', async ({ page }) => {
  await type(page, 'notes');
  const t = (await page.locator('.block').first().boundingBox())!;
  // a "word": a wavy stroke along the line, and another below
  const word = (y: number): P[] => Array.from({ length: 25 }, (_, i) => [t.x + 40 + i * 6, y + Math.sin(i) * 6, 0.5]);
  await stroke(page, 'pen', word(t.y + 40));
  await stroke(page, 'pen', word(t.y + 120));
  expect(await ink(page)).toHaveLength(2);
  // (a long stroke down through both: drawn)
  await stroke(page, 'pen', line(t.x + 100, t.y + 20, t.x + 100, t.y + 220));
  expect(await ink(page)).toHaveLength(3);
  // up and down along the first word, moving on about half its height with each pass
  const zig: P[] = Array.from({ length: 11 }, (_, i) => [t.x + 30 + i * 15, t.y + (i % 2 ? 15 : 65), 0.5]);
  await stroke(page, 'pen', zig.flatMap((p, i) => (i ? line(zig[i - 1][0], zig[i - 1][1], p[0], p[1], 4).slice(1) : [p])));
  const left = await ink(page);
  // (the word went; the word below and the long stroke through both stayed)
  expect(left).toHaveLength(2);
});

test('undo takes back a stroke on the note; it is kept with the note', async ({ page }) => {
  await type(page, 'notes');
  const t = (await page.locator('.block').first().boundingBox())!;
  await stroke(page, 'pen', line(t.x, t.y + 30, t.x + 120, t.y + 40));
  await stroke(page, 'pen', line(t.x, t.y + 60, t.x + 120, t.y + 70));
  expect(await ink(page)).toHaveLength(2);
  await page.keyboard.press('Control+z');
  expect(await ink(page)).toHaveLength(1);
  await page.keyboard.press('Escape');
  await expect.poll(() => ed(page, (e) => e.dirty), { timeout: 5000 }).toBe(false);
  await page.reload();
  await until(page, () => (window as any).__nx);
  expect(await ink(page)).toHaveLength(1);
  await expect(page.locator('.note-ink path')).toHaveCount(1);
});

test('with the pen setting off, a pen on the note is a pointer as any other', async ({ page }) => {
  await page.evaluate(() => { const e = (window as any).__nx.ed; e.updateConfig({ sketch: { ...e.config.sketch, penDraws: false } }); });
  await type(page, 'notes');
  const t = (await page.locator('.block').first().boundingBox())!;
  await stroke(page, 'pen', line(t.x, t.y + 10, t.x + 120, t.y + 12));
  expect(await mode(page)).toBe('text');
  expect(await ink(page)).toHaveLength(0);
});

// ── fingers ──

test('no pen used yet: a finger draws', async ({ page }) => {
  await type(page, 'notes');
  await page.keyboard.press('Control+Shift+d');
  const t = (await page.locator('.block').first().boundingBox())!;
  await stroke(page, 'touch', line(t.x, t.y + 30, t.x + 120, t.y + 40));
  expect(await ink(page)).toHaveLength(1);
  expect((await ink(page))[0].pen).toBeUndefined();
});

test('once a pen has been used, a finger scrolls instead (and a tap still places the caret)', async ({ page }) => {
  for (let i = 0; i < 40; i++) await page.keyboard.press('Enter');
  await type(page, 'end');
  await page.keyboard.press('Control+Home');
  await type(page, 'start');
  const t = (await page.locator('.block').first().boundingBox())!;
  await stroke(page, 'pen', line(t.x, t.y + 40, t.x + 50, t.y + 45));
  await page.keyboard.press('Escape');
  await penAway(page);
  expect(await sk(page, (s) => s.touchDraws)).toBe(false);
  const scroll = () => page.locator('.scroller').evaluate((e) => e.scrollTop);
  await page.locator('.scroller').evaluate((e) => (e.scrollTop = 0));
  await stroke(page, 'touch', line(t.x + 200, t.y + 400, t.x + 200, t.y + 100));
  expect(await scroll()).toBeGreaterThan(200);
  expect(await ink(page)).toHaveLength(1);
  // a tap: the caret there
  // (once the flick has stopped coasting)
  await page.keyboard.press('Control+End');
  await page.waitForTimeout(1500);
  await page.locator('.scroller').evaluate((e) => (e.scrollTop = 0));
  const first = (await page.locator('.block').first().boundingBox())!;
  await stroke(page, 'touch', [[first.x + 30, first.y + first.height / 2]]);
  expect(await ed(page, (e) => [e.mode, e.b])).toEqual(['text', 0]);
  // and in drawing mode, a finger scrolls too
  await page.keyboard.press('Control+Shift+d');
  await stroke(page, 'touch', line(t.x + 200, t.y + 400, t.x + 200, t.y + 100));
  expect(await scroll()).toBeGreaterThan(200);
  expect(await ink(page)).toHaveLength(1);
});

test('a palm while the pen is near does nothing', async ({ page }) => {
  await type(page, 'notes');
  const t = (await page.locator('.block').first().boundingBox())!;
  await stroke(page, 'pen', line(t.x, t.y + 30, t.x + 60, t.y + 35));
  // the pen hovers: a palm comes down and moves
  await stroke(page, 'touch', line(t.x + 100, t.y + 200, t.x + 300, t.y + 260));
  expect(await ink(page)).toHaveLength(1);
});

test('the finger setting: draw always', async ({ page }) => {
  await type(page, 'notes');
  const t = (await page.locator('.block').first().boundingBox())!;
  await stroke(page, 'pen', line(t.x, t.y + 30, t.x + 60, t.y + 35));
  await penAway(page);
  await page.evaluate(() => { const e = (window as any).__nx.ed; e.updateConfig({ sketch: { ...e.config.sketch, touch: 'draw' } }); });
  await stroke(page, 'touch', line(t.x + 100, t.y + 80, t.x + 300, t.y + 90));
  expect(await ink(page)).toHaveLength(2);
});

test('a second finger turns a finger stroke into a scroll', async ({ page }) => {
  await type(page, 'notes');
  await page.keyboard.press('Control+Shift+d');
  const t = (await page.locator('.block').first().boundingBox())!;
  await stroke(page, 'touch', line(t.x, t.y + 30, t.x + 60, t.y + 35), { id: 11, up: false });
  await stroke(page, 'touch', line(t.x + 100, t.y + 80, t.x + 100, t.y + 60), { id: 12 });
  await page.evaluate(([x, y]) => document.elementFromPoint(x, y)!.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', pointerId: 11, clientX: x, clientY: y, bubbles: true })), [t.x + 60, t.y + 35]);
  expect(await ink(page)).toHaveLength(0);
});

// ── the bars ──

test('the toolbar: diagram makes one, the pen draws on the note and stops', async ({ page }) => {
  await type(page, 'x');
  await page.locator('.toolbar .b-diagram').click();
  expect(await ed(page, (e) => e.doc.blocks.some((b: any) => b.kind === 'diagram'))).toBe(true);
  await page.keyboard.press('Escape');
  await page.locator('.toolbar .b-pen').click();
  expect(await sk(page, (s) => s.on?.kind)).toBe('free');
  await page.locator('.toolbar .b-pen').click();
  expect(await mode(page)).toBe('text');
});

test('the drawing bar picks tools and styles, and is done', async ({ page }) => {
  await diagram(page);
  await page.locator('.sbar button[aria-label="ellipse"]').click();
  expect(await sk(page, (s) => s.tool)).toBe('ellipse');
  await page.locator('.sbar button[aria-label="blue colour"]').click();
  await page.locator('.sbar button[aria-label="dashed"]').click();
  expect(await sk(page, (s) => [s.color, s.dash])).toEqual(['blue', true]);
  await page.locator('.sbar .done').click();
  expect(await mode(page)).toBe('text');
});

test('laid out for the PDF: what is drawn on the note stays with its line', async ({ page }) => {
  await type(page, 'one');
  await page.keyboard.press('Enter');
  await type(page, 'two');
  const two = (await page.locator('.block').nth(1).boundingBox())!;
  await stroke(page, 'pen', line(two.x, two.y + 8, two.x + 150, two.y + 12));
  await page.keyboard.press('Escape');
  const gap = async () => (await page.locator('.note-ink path').first().boundingBox())!.y - (await page.locator('.block').nth(1).boundingBox())!.y;
  const before = await gap();
  await page.evaluate(() => (window as any).__nx.ed.paper.beginPrint());
  await expect.poll(async () => Math.round(await gap())).toBe(Math.round(before));
  await page.evaluate(() => (window as any).__nx.ed.paper.endPrint());
});

test('snapping on, shapes keep to the diagram’s grid; alt held, they go where they are put', async ({ page }) => {
  await ed(page, (e) => e.updateConfig({ sketch: { ...e.config.sketch, snap: true } }));
  const c = await diagram(page);
  await drag(page, c.at(43, 37), c.at(203, 109));
  await page.keyboard.press('Escape');
  let [s] = await shapes(page);
  expect(s).toMatchObject({ x: 40, y: 40, w: 160, h: 72 });
  await page.keyboard.press('v');
  // moved by 13, 5: by 16, 8
  await drag(page, c.at(100, 70), c.at(113, 75));
  [s] = await shapes(page);
  expect([s.x, s.y]).toEqual([56, 48]);
  await drag(page, c.at(120, 70), c.at(123, 77), ['Alt']);
  [s] = await shapes(page);
  expect([s.x, s.y]).toEqual([59, 55]);
});

test('right-click while drawing: what can be done to the shape there, or what can be drawn', async ({ page }) => {
  const c = await diagram(page);
  await page.mouse.click(...c.at(100, 60));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.mouse.click(...c.at(100, 60), { button: 'right' });
  const names = () => page.locator('.dmenu .opt .name').allInnerTexts();
  expect((await names()).slice(0, 4)).toEqual(['type its label', 'duplicate', 'bring to front', 'send to back']);
  await page.locator('.dmenu .opt', { hasText: 'duplicate' }).click();
  expect(await shapes(page)).toHaveLength(2);
  // on nothing: the tools
  await page.mouse.click(...c.at(500, 220), { button: 'right' });
  expect((await names()).slice(0, 2)).toEqual(['draw a box', 'draw an ellipse']);
  await page.locator('.dmenu .opt', { hasText: 'draw a diamond' }).click();
  expect(await sk(page, (s) => s.tool)).toBe('diamond');
  // a click elsewhere closes it without drawing
  await page.mouse.click(...c.at(500, 220), { button: 'right' });
  await page.mouse.click(...c.at(400, 200));
  await expect(page.locator('.dmenu')).toHaveCount(0);
  expect(await shapes(page)).toHaveLength(2);
});

test('a right-click on a diagram from the text goes into it, with its menu', async ({ page }) => {
  const c = await diagram(page);
  await page.mouse.click(...c.at(100, 60));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  expect(await mode(page)).toBe('text');
  await page.mouse.click(...c.at(100, 60), { button: 'right' });
  expect(await mode(page)).toBe('sketch');
  await expect(page.locator('.dmenu .opt', { hasText: 'bring to front' })).toBeVisible();
});

test('a label on an arrow: enter on it, or a double-click; it sits on the line', async ({ page }) => {
  const c = await diagram(page);
  await page.mouse.click(...c.at(100, 60));
  await page.keyboard.press('Control+ArrowRight');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab'); // the arrow
  const sel = await sk(page, (s) => s.selected[0].k);
  expect(sel).toBe('line');
  await page.keyboard.press('Enter');
  await page.keyboard.type('yes');
  await page.keyboard.press('Enter');
  const line = (await shapes(page)).find((s) => s.k === 'line');
  expect(line.label).toBe('yes');
  await expect(page.locator('svg.canvas .label.on-line')).toHaveText('yes');
});

test('] and [ bring the selection to the front and send it to the back', async ({ page }) => {
  const c = await diagram(page);
  await page.mouse.click(...c.at(100, 60));
  await page.keyboard.press('Escape');
  await page.keyboard.press('r');
  await page.mouse.click(...c.at(300, 60));
  await page.keyboard.press('Escape');
  const [a, b] = await shapes(page);
  await page.keyboard.press('[');
  expect((await shapes(page)).map((s) => s.id)).toEqual([b.id, a.id]);
  await page.keyboard.press(']');
  expect((await shapes(page)).map((s) => s.id)).toEqual([a.id, b.id]);
});

// ── the pen's extras ──

/** A pen along points, held still at the end for a moment before it lifts. */
async function held(page: Page, pts: P[], ms = 800) {
  await stroke(page, 'pen', pts, { up: false });
  await page.waitForTimeout(ms);
  const [x, y] = pts[pts.length - 1];
  await page.evaluate(([x, y]) => document.elementFromPoint(x, y)!.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'pen', pointerId: 7, clientX: x, clientY: y, bubbles: true })), [x, y]);
}
const circle = (cx: number, cy: number, rx: number, ry: number, n = 40): P[] =>
  Array.from({ length: n + 1 }, (_, i) => [cx + rx * Math.cos((i / n) * 2 * Math.PI) + Math.sin(i * 5) * 1.5, cy + ry * Math.sin((i / n) * 2 * Math.PI), 0.5]);

test('a rough circle held still at its end becomes an ellipse; lifted at once, it stays a stroke', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('p');
  await held(page, circle(c.x + 200, c.y + 120, 70, 40));
  let list = await shapes(page);
  expect(list.map((s) => s.k)).toEqual(['ellipse']);
  expect(list[0].w).toBeGreaterThan(120);
  await stroke(page, 'pen', circle(c.x + 450, c.y + 120, 60, 40));
  list = await shapes(page);
  expect(list.map((s) => s.k)).toEqual(['ellipse', 'ink']);
});

test('a rough line held still becomes a line; between two boxes it joins them', async ({ page }) => {
  const c = await diagram(page);
  await page.mouse.click(...c.at(100, 60));
  await page.keyboard.press('Escape');
  await page.keyboard.press('r');
  await page.mouse.click(...c.at(420, 60));
  await page.keyboard.press('Escape');
  await page.keyboard.press('p');
  await held(page, line(c.x + 110, c.y + 62, c.x + 410, c.y + 58, 20));
  const list = await shapes(page);
  const ln = list.find((s) => s.k === 'line');
  expect([ln.a.to, ln.b.to]).toEqual([list[0].id, list[1].id]);
});

test('on the note too: a box drawn by pen and held', async ({ page }) => {
  await type(page, 'notes');
  const t = (await page.locator('.block').first().boundingBox())!;
  const x = t.x + 40, y = t.y + 60;
  const sq: P[] = [...line(x, y, x + 120, y, 10), ...line(x + 120, y, x + 120, y + 70, 6).slice(1), ...line(x + 120, y + 70, x, y + 70, 10).slice(1), ...line(x, y + 70, x, y + 2, 6).slice(1)];
  await held(page, sq);
  expect((await ink(page)).map((s) => s.k)).toEqual(['rect']);
});

test('the highlighter: wide, see-through strokes', async ({ page }) => {
  await type(page, 'highlight these words');
  await page.keyboard.press('Control+Shift+d');
  await page.keyboard.press('h');
  const t = (await page.locator('.block').first().boundingBox())!;
  await drag(page, [t.x + 5, t.y + t.height / 2], [t.x + 150, t.y + t.height / 2]);
  const [s] = await ink(page);
  expect(s).toMatchObject({ k: 'ink', hl: true });
  await expect(page.locator('.note-ink path.hl')).toHaveCount(1);
  expect(Number(await page.locator('.note-ink path.hl').getAttribute('stroke-width'))).toBeGreaterThan(10);
});

test('the highlighter held still at the end of a rough line straightens it, and it stays a highlight', async ({ page }) => {
  await type(page, 'highlight these words');
  await page.keyboard.press('Control+Shift+d');
  await page.keyboard.press('h');
  const t = (await page.locator('.block').first().boundingBox())!;
  const y = t.y + t.height / 2;
  await held(page, line(t.x + 5, y, t.x + 150, y + 3, 20).map(([x, y], i) => [x, y + (i % 2 ? 2 : -2), 0.5] as P));
  const [s] = await ink(page);
  expect(s).toMatchObject({ k: 'ink', hl: true });
  expect(s.pts.length).toBe(6);
  await expect(page.locator('.note-ink path.hl')).toHaveCount(1);
});

test('on the note, a line joined to a deleted box lets go too', async ({ page }) => {
  await type(page, 'notes');
  await page.keyboard.press('Control+Shift+d');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+ArrowRight');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Delete');
  const list = await ink(page);
  expect(list.map((s) => s.k)).toEqual(['rect', 'line']);
  expect(list[1].b.to).toBeUndefined();
});

test('backspace in the empty caption of a diagram takes it away; undo brings it back', async ({ page }) => {
  await type(page, 'above');
  await page.keyboard.press('Enter');
  const c = await diagram(page);
  await page.mouse.click(...c.at(100, 60));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  expect(await ed(page, (e) => [e.mode, e.blk.kind])).toEqual(['text', 'diagram']);
  await page.keyboard.press('Backspace');
  expect(await ed(page, (e) => e.doc.blocks.map((b: any) => b.kind))).toEqual(['p', 'p']);
  await page.keyboard.press('Control+z');
  expect(await ed(page, (e) => e.doc.blocks.map((b: any) => b.kind))).toEqual(['p', 'diagram', 'p']);
  expect(await shapes(page)).toHaveLength(1);
});

test('a box grows to hold its label; with no room to the right, the next box goes below', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('Enter'); // a first box, at the left
  await page.keyboard.type('a rather long label for a box');
  await page.keyboard.press('Enter');
  let [s] = await shapes(page);
  expect(s.x).toBeLessThan(60);
  expect(s.w).toBeGreaterThan(160);
  // right, right, right…: until there's no room, then down
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Control+ArrowRight');
    await page.keyboard.press('Escape');
  }
  const boxes = (await shapes(page)).filter((x) => x.k === 'rect');
  const w = await ed(page, (e) => e.blk.w);
  for (const b of boxes) expect(b.x + b.w).toBeLessThanOrEqual(w);
  expect(Math.max(...boxes.map((b) => b.y))).toBeGreaterThan(s.y);
});

test('no snapping by default: an arrow ends where it’s put on a box, and moves with the box', async ({ page }) => {
  const c = await diagram(page);
  await drag(page, c.at(40, 40), c.at(200, 120));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  // an arrow from the open space to a spot inside the box, off its middle
  await page.keyboard.press('a');
  await drag(page, c.at(400, 200), c.at(80, 60));
  const box = (await shapes(page))[0];
  const arrow = (await shapes(page))[1];
  expect(arrow.b.to).toBe(box.id);
  expect(Math.abs(arrow.b.x - 80)).toBeLessThanOrEqual(1);
  expect(Math.abs(arrow.b.y - 60)).toBeLessThanOrEqual(1);
  // the tip drawn there, not on the box's edge
  const tip = await page.evaluate(() => {
    const l = document.querySelector('svg.canvas .k-line line')!;
    return [+l.getAttribute('x2')!, +l.getAttribute('y2')!];
  });
  expect(Math.hypot(tip[0] - 80, tip[1] - 60)).toBeLessThan(6);
  // the box moved: the tip with it, at the same spot on it
  await page.keyboard.press('v');
  await drag(page, c.at(150, 100), c.at(250, 130));
  const moved = (await shapes(page))[0];
  const tip2 = await page.evaluate(() => {
    const l = document.querySelector('svg.canvas .k-line line')!;
    return [+l.getAttribute('x2')!, +l.getAttribute('y2')!];
  });
  expect(Math.hypot(tip2[0] - (80 + moved.x - box.x), tip2[1] - (60 + moved.y - box.y))).toBeLessThan(6);
});

test('a box just drawn with the pen is resized by its handle, with the pen, the tool still the box', async ({ page }) => {
  const c = await diagram(page);
  await stroke(page, 'pen', line(c.x + 40, c.y + 40, c.x + 160, c.y + 100));
  const [b0] = await shapes(page);
  expect(await sk(page, (s) => [s.tool, s.sel.length])).toEqual(['rect', 1]);
  // its bottom-right handle, dragged out by the pen
  const r = await page.locator('svg.canvas circle.handle').evaluateAll((hs) => hs.map((h) => h.getBoundingClientRect()).map((b) => [b.x + b.width / 2, b.y + b.height / 2]));
  const se = r.reduce((a, b) => (b[0] + b[1] > a[0] + a[1] ? b : a));
  await stroke(page, 'pen', line(se[0], se[1], se[0] + 60, se[1] + 30));
  const all = await shapes(page);
  expect(all).toHaveLength(1);
  expect(all[0].w).toBeGreaterThan(b0.w + 40);
  expect(await sk(page, (s) => s.tool)).toBe('rect');
});

test('a pen stroke made dashed shows dashed', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('p');
  await stroke(page, 'pen', line(c.x + 60, c.y + 80, c.x + 360, c.y + 120, 20));
  expect((await shapes(page))[0]).toMatchObject({ k: 'ink', pen: true });
  await page.keyboard.press('v');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('-');
  expect((await shapes(page))[0].dash).toBe(true);
  const dashes = await page.evaluate(() => getComputedStyle(document.querySelector('svg.canvas .k-ink .stroke')!).strokeDasharray);
  expect(dashes).not.toBe('none');
});

test('ctrl on a corner handle resizes a box from its middle, and shift with it keeps its proportions', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('r');
  await drag(page, c.at(100, 60), c.at(200, 120));
  await page.keyboard.press('Escape');
  const se = async () => (await sk(page, (s) => s.handles()))!.find((x: any) => x.h === 'se').p;
  let h = await se();
  await drag(page, c.at(h.x, h.y), c.at(h.x + 20, h.y + 10), ['Control']);
  let [b] = await shapes(page);
  // (its middle where it was, grown both ways)
  expect(b.x + b.w / 2).toBeCloseTo(150, 0);
  expect(b.y + b.h / 2).toBeCloseTo(90, 0);
  expect(b.w).toBeGreaterThan(130);
  const ratio = b.w / b.h;
  h = await se();
  await drag(page, c.at(h.x, h.y), c.at(h.x + 30, h.y + 2), ['Control', 'Shift']);
  [b] = await shapes(page);
  expect(b.x + b.w / 2).toBeCloseTo(150, 0);
  expect(b.w / b.h).toBeCloseTo(ratio, 1);
});

test('a line can end in two bars or a cross, and , puts a mark at each of its bends; LaTeX draws them as they are', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('l');
  await drag(page, c.at(60, 40), c.at(300, 160));
  // (> goes through an arrowhead, a filled one, a bar, two bars...)
  for (let i = 0; i < 4; i++) await page.keyboard.press('>');
  let [l] = await shapes(page);
  expect(l.tip).toBe('dbar');
  for (let i = 0; i < 3; i++) await page.keyboard.press('>');
  [l] = await shapes(page);
  expect(l.tip).toBe('cross');
  await page.keyboard.press('b');
  await page.keyboard.press(',');
  [l] = await shapes(page);
  expect(l.via).toHaveLength(1);
  expect(l.bends).toBe('arrow');
  // (the bar shows the bends' mark too, the line having one)
  await expect(page.locator('.sbar button[aria-label^="mark at each bend"]')).toBeVisible();
  await expect(page.locator('svg.canvas path.head')).toHaveCount(2);
  const tex: string = await page.evaluate(() => (window as any).__nx.tex());
  // (the cross's two strokes and the bend's arrowhead, drawn in TikZ as on the page)
  expect(tex.match(/\\draw\[line cap=round, line join=round/g)).toHaveLength(3);
});

test('r on a selected box rounds its corners, and r again makes them square', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('r');
  await drag(page, c.at(100, 60), c.at(220, 120));
  await page.keyboard.press('Escape');
  await page.keyboard.press('r');
  let [b] = await shapes(page);
  expect(b.round).toBe(true);
  await expect(page.locator('svg.canvas rect.stroke')).toHaveAttribute('rx', '12');
  const tex: string = await page.evaluate(() => (window as any).__nx.tex());
  expect(tex).toContain('.. controls');
  await page.keyboard.press('r');
  [b] = await shapes(page);
  expect(b.round).toBeUndefined();
});

test('z draws a selected line as a wave, a zigzag, a spring and a ruler, then straight again', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('l');
  await drag(page, c.at(40, 80), c.at(340, 80));
  for (const form of ['wave', 'zigzag', 'coil', 'ruler', undefined]) {
    await page.keyboard.press('z');
    const [l] = await shapes(page);
    expect(l.form).toBe(form);
    if (form && form !== 'ruler') await expect(page.locator('svg.canvas polyline.stroke')).toHaveCount(1);
  }
  // (a ruler's numbers: one every fifth tick, 0 to 7 along 300 pixels)
  await page.keyboard.press('z');
  await page.keyboard.press('z');
  await page.keyboard.press('z');
  await page.keyboard.press('z');
  await expect(page.locator('svg.canvas text.tick')).toHaveCount(8);
  await expect(page.locator('svg.canvas text.tick').first()).toHaveText('0');
});

test('@ draws a spiral, and n on it gives it a turn more', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('@');
  await drag(page, c.at(100, 40), c.at(200, 140));
  let [s] = await shapes(page);
  expect(s.k).toBe('spiral');
  await page.keyboard.press('n');
  [s] = await shapes(page);
  expect(s.turns).toBe(4);
  await expect(page.locator('.sbar .sides .count')).toHaveText('4');
  const tex: string = await page.evaluate(() => (window as any).__nx.tex());
  expect(tex).toMatch(/\\draw\[semithick, line cap=round\] plot\[smooth, tension=0\.5\] coordinates/);
});

test('. marks a point where it’s clicked, . again on it gives it the next sign, and its label goes at its right', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('.');
  await page.mouse.click(...c.at(150, 100));
  let [p] = await shapes(page);
  expect(p).toMatchObject({ k: 'point', x: 145, y: 95, w: 10, h: 10 });
  await page.keyboard.press('.');
  [p] = await shapes(page);
  expect(p.sym).toBe('plus');
  await page.keyboard.press('Enter');
  await page.keyboard.type('A');
  await page.keyboard.press('Enter');
  const label = (await page.locator('svg.canvas .label').boundingBox())!;
  expect(label.x).toBeGreaterThan(c.x + 155);
});

test('a diagram’s right-click menu saves it as a PDF of its own, and copies it as TikZ with what it needs', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const c = await diagram(page);
  await page.keyboard.press('r');
  await drag(page, c.at(100, 60), c.at(200, 120));
  await page.keyboard.press('Escape');
  await page.keyboard.press('>');
  const choose = async (what: string) => {
    await page.mouse.click(...c.at(500, 220), { button: 'right' });
    await page.locator('.dmenu .opt', { hasText: what }).click();
  };
  await page.keyboard.press('a');
  await drag(page, c.at(220, 90), c.at(320, 90));
  await page.keyboard.press('Escape');
  const dl = page.waitForEvent('download');
  await choose('save the diagram as a PDF');
  const d = await dl;
  expect(d.suggestedFilename()).toMatch(/ diagram\.pdf$/);
  const parts: Uint8Array[] = [];
  for await (const ch of (await d.createReadStream()) as unknown as AsyncIterable<Uint8Array>) parts.push(ch);
  expect(await new Blob(parts as BlobPart[]).text()).toMatch(/^%PDF-/);
  await choose('copy the diagram as TikZ');
  await expect(page.locator('.status .msg, .toast')).toContainText('TikZ');
  const tikz: string = await page.evaluate(() => navigator.clipboard.readText());
  expect(tikz).toMatch(/^% needs \\usepackage\{tikz\}/);
  expect(tikz).toContain('\\begin{tikzpicture}');
  expect(tikz).toContain('rectangle');
  expect(tikz.trim().endsWith('\\end{tikzpicture}')).toBe(true);
});

// ── snapping to shapes, and joints ──

/** Two lines drawn with the mouse: the second starting a little off the first's end. */
async function corner(page: Page, c: Awaited<ReturnType<typeof diagram>>, mods: string[] = []) {
  await page.keyboard.press('l');
  await drag(page, c.at(40, 40), c.at(200, 40));
  await page.keyboard.press('l');
  await drag(page, c.at(203, 43), c.at(200, 160), mods);
  return shapes(page);
}

test('a line started near another line’s end starts exactly there; dragging that point moves both ends', async ({ page }) => {
  const c = await diagram(page);
  const [l1, l2] = await corner(page, c);
  expect([l2.a.x, l2.a.y]).toEqual([l1.b.x, l1.b.y]);
  // the joint taken hold of (nothing selected first): both lines go with it
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await drag(page, c.at(200, 40), c.at(260, 90));
  const [m1, m2] = await shapes(page);
  expect([m1.b.x, m1.b.y]).toEqual([260, 90]);
  expect([m2.a.x, m2.a.y]).toEqual([260, 90]);
  expect([m1.a.x, m2.b.y]).toEqual([40, 160]);
  // one undo step
  await page.keyboard.press('Control+z');
  expect((await shapes(page))[1].a).toMatchObject({ x: l1.b.x, y: l1.b.y });
});

test('a line moved takes the ends joined to it along; ctrl held, it comes away from them', async ({ page }) => {
  const c = await diagram(page);
  const [l1, l2] = await corner(page, c);
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await drag(page, c.at(100, 40), c.at(100, 70));
  let [m1, m2] = await shapes(page);
  expect(m1.a.y).toBe(70);
  expect([m2.a.x, m2.a.y]).toEqual([m1.b.x, m1.b.y]);
  expect(m2.b).toEqual(l2.b);
  await drag(page, c.at(100, 70), c.at(100, 100), ['Control']);
  [m1, m2] = await shapes(page);
  expect(m1.a.y).toBe(100);
  expect(m2.a.y).toBe(70);
  expect(l1.k).toBe('line');
});

test('a line ending on another line’s middle stays on it as that line moves', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('l');
  await drag(page, c.at(40, 40), c.at(240, 40));
  await page.keyboard.press('l');
  await drag(page, c.at(140, 160), c.at(141, 44));
  const [l1, l2] = await shapes(page);
  expect(l2.b).toMatchObject({ to: l1.id, y: 40 });
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await drag(page, c.at(80, 40), c.at(80, 90));
  const tip = await page.evaluate(() => {
    const l = document.querySelectorAll('svg.canvas .k-line line')[1];
    return [+l.getAttribute('x2')!, +l.getAttribute('y2')!];
  });
  expect(Math.abs(tip[1] - 90)).toBeLessThan(1);
});

test('ctrl held while drawing, or snapping switched off with s, a line ends exactly where it is put', async ({ page }) => {
  const c = await diagram(page);
  const [l1, l2] = await corner(page, c, ['Control']);
  expect([l2.a.x, l2.a.y]).toEqual([203, 43]);
  expect(l1.b.x).toBe(200);
  await page.keyboard.press('Escape');
  await page.keyboard.press('s');
  expect(await ed(page, (e) => [e.config.sketch.join, e.message])).toEqual([false, expect.stringContaining('snapping to shapes off')]);
  await page.keyboard.press('l');
  await drag(page, c.at(203, 163), c.at(300, 200));
  const l3 = (await shapes(page))[2];
  expect([l3.a.x, l3.a.y]).toEqual([203, 163]);
  await page.keyboard.press('s');
  expect(await ed(page, (e) => e.config.sketch.join)).toBe(true);
});

test('from the keyboard: arrows move a line with the ends joined to it; with snapping off, alone', async ({ page }) => {
  const c = await diagram(page);
  await corner(page, c);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
  let [m1, m2] = await shapes(page);
  expect(m1.b.y).toBe(43);
  expect([m2.a.x, m2.a.y]).toEqual([m1.b.x, m1.b.y]);
  await page.keyboard.press('s');
  await page.keyboard.press('Shift+ArrowDown');
  [m1, m2] = await shapes(page);
  expect(m1.b.y).toBe(53);
  expect(m2.a.y).toBe(43);
});

test('a box moved near another snaps its corner to the other’s', async ({ page }) => {
  const c = await diagram(page);
  await drag(page, c.at(40, 40), c.at(140, 100));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('r');
  await drag(page, c.at(300, 40), c.at(400, 100));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  // its left side brought to 3 px from the first box's right
  await page.keyboard.press('v');
  await drag(page, c.at(350, 70), c.at(193, 72));
  const [a, b] = await shapes(page);
  expect([b.x, b.y]).toEqual([a.x + a.w, a.y]);
});

test('with "pen pressure" off the pen draws an even line, and with "hold to straighten" off a held line stays as drawn', async ({ page }) => {
  await ed(page, (e) => e.updateConfig({ sketch: { ...e.globalConfig.sketch, pressure: false, straighten: false } }));
  const c = await diagram(page);
  await page.keyboard.press('p');
  await stroke(page, 'pen', Array.from({ length: 30 }, (_, i): P => [c.x + 60 + i * 8, c.y + 120 + Math.sin(i / 3) * 20, 0.1 + (i / 30) * 0.9]));
  const [s] = await shapes(page);
  expect(new Set(s.pts.filter((_: number, i: number) => i % 3 === 2))).toEqual(new Set([0.5]));
  await held(page, line(c.x + 40, c.y + 200, c.x + 300, c.y + 220, 20));
  expect((await shapes(page)).map((x) => x.k)).toEqual(['ink', 'ink']);
});

test('a pen’s straightened line snaps to another line’s end', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('l');
  await drag(page, c.at(40, 40), c.at(200, 40));
  await page.keyboard.press('p');
  await held(page, line(c.x + 204, c.y + 44, c.x + 300, c.y + 160, 20));
  const [l1, l2] = await shapes(page);
  expect(l2.k).toBe('line');
  expect([l2.a.x, l2.a.y]).toEqual([l1.b.x, l1.b.y]);
});
