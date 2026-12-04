import { test, expect, open, fresh, type, ed, rectOfText, drag } from './helpers';
import type { Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, 'the start of it all leads to the end');
  await page.keyboard.press('Enter');
  await type(page, 'and a second line with words');
});

/** The arrow's geometry in page coordinates and its target's, in the same coordinates. */
function arrowAt(page: Page) {
  return ed(page, (e) => {
    const a = e.doc.arrows[0];
    const g = e.arrowGeos[a.id];
    const origin = e.page.getBoundingClientRect();
    return { p0: g.p0, p2: g.p2, from: g.from, to: g.to, origin: { x: origin.left, y: origin.top } };
  });
}

test('alt+drag from one word to another draws an arrow between them', async ({ page }) => {
  const a = await rectOfText(page, 'start');
  const b = await rectOfText(page, 'end');
  await drag(page, { x: a.cx, y: a.cy }, { x: b.cx, y: b.cy }, ['Alt']);
  const arrows = await ed(page, (e) => e.doc.arrows.map((x: any) => ({ from: x.from, to: x.to })));
  expect(arrows).toHaveLength(1);
  expect(a.ids).toEqual(expect.arrayContaining(arrows[0].from));
  expect(b.ids).toEqual(expect.arrayContaining(arrows[0].to));
  await expect(page.locator('svg.arrows g.arrow')).toHaveCount(1);
  // its ends are at its words
  const g = await arrowAt(page);
  const near = (p: { x: number; y: number }, r: { x: number; y: number; w: number; h: number }) =>
    p.x >= r.x - 8 && p.x <= r.x + r.w + 8 && p.y >= r.y - 8 && p.y <= r.y + r.h + 8;
  expect(near(g.p0, g.from)).toBe(true);
  expect(near(g.p2, g.to)).toBe(true);
  expect(Math.abs(g.to.x + g.origin.x - b.x)).toBeLessThanOrEqual(4);
});

test('alt+shift+drag draws a shape over the text', async ({ page }) => {
  const a = await rectOfText(page, 'second');
  const b = await rectOfText(page, 'line');
  await drag(page, { x: a.x + 2, y: a.cy }, { x: b.x + b.w - 2, y: b.cy }, ['Alt', 'Shift']);
  const marks = await ed(page, (e) => e.doc.marks.map((m: any) => ({ kind: m.kind, n: m.at.length })));
  expect(marks).toHaveLength(1);
  expect(marks[0].n).toBeGreaterThan(0);
  await expect(page.locator('svg.marks g.mark').first()).toBeVisible();
});

test('a note on an arrow, its colour, and deleting it', async ({ page }) => {
  const a = await rectOfText(page, 'start');
  const b = await rectOfText(page, 'end');
  await drag(page, { x: a.cx, y: a.cy }, { x: b.cx, y: b.cy }, ['Alt']);
  await page.keyboard.press('l');
  await type(page, 'why');
  await page.keyboard.press('Enter');
  expect(await ed(page, (e) => e.doc.arrows[0].label)).toBe('why');
  await expect(page.locator('.dlabel:visible', { hasText: 'why' }).first()).toBeVisible();
  await page.keyboard.press('c');
  expect(await ed(page, (e) => e.doc.arrows[0].color)).toBeTruthy();
  await page.keyboard.press('Delete');
  expect(await ed(page, (e) => e.doc.arrows.length)).toBe(0);
  await expect(page.locator('.dlabel:visible')).toHaveCount(0);
});

test('an arrow’s head is filled in the arrow’s own colour', async ({ page }) => {
  const a = await rectOfText(page, 'start');
  const b = await rectOfText(page, 'end');
  await drag(page, { x: a.cx, y: a.cy }, { x: b.cx, y: b.cy }, ['Alt']);
  await page.keyboard.press('c');
  const colours = () =>
    page.evaluate(() => {
      const line = document.querySelector('svg.arrows g.arrow path')!;
      const id = line.getAttribute('marker-end')!.match(/#([^)]+)/)![1];
      const tip = document.getElementById(id)!.querySelector('path')!;
      return { line: getComputedStyle(line).stroke, fill: getComputedStyle(tip).fill, stroke: getComputedStyle(tip).stroke };
    });
  // (the line's colour fades in)
  await expect.poll(async () => { const c = await colours(); return c.fill === c.line; }).toBe(true);
  expect((await colours()).stroke).toBe('none');
  // and in the plain colour too
  await page.keyboard.press('Escape');
  await ed(page, (e) => { e.doc.arrows[0].color = undefined; e.touch(); });
  await expect.poll(async () => { const c = await colours(); return c.fill === c.line; }).toBe(true);
});

test('drawings stay on their words while the text around them changes', async ({ page }) => {
  const a = await rectOfText(page, 'start');
  const b = await rectOfText(page, 'end');
  await drag(page, { x: a.cx, y: a.cy }, { x: b.cx, y: b.cy }, ['Alt']);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const before = await arrowAt(page);
  // type in front of everything: both words move right
  await page.keyboard.press('Control+Home');
  await type(page, 'Look: ');
  await expect.poll(async () => (await arrowAt(page)).p0.x).toBeGreaterThan(before.p0.x + 10);
  const after = await arrowAt(page);
  const start = await rectOfText(page, 'start');
  expect(Math.abs(after.from.x + after.origin.x - start.x)).toBeLessThanOrEqual(4);
  // undo puts it back
  await page.keyboard.press('Control+z');
  await expect.poll(async () => Math.round((await arrowAt(page)).p0.x)).toBe(Math.round(before.p0.x));
});

test('drawing the arrow deletes nothing and is one undo step', async ({ page }) => {
  const a = await rectOfText(page, 'start');
  const b = await rectOfText(page, 'end');
  await drag(page, { x: a.cx, y: a.cy }, { x: b.cx, y: b.cy }, ['Alt']);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  expect(await ed(page, (e) => e.doc.arrows.length)).toBe(1);
  await page.keyboard.press('Control+z');
  expect(await ed(page, (e) => e.doc.arrows.length)).toBe(0);
});

// ── a highlight: under the text, but its edge takes a click ──

/** A highlight on "all leads" (line one), then back to the text. Its box on the page. */
async function highlighted(page: Page) {
  await page.keyboard.press('Control+Home');
  for (let i = 0; i < 4; i++) await page.keyboard.press('Control+ArrowRight');
  await page.keyboard.press('Control+Shift+ArrowRight');
  await page.keyboard.press('Control+Shift+ArrowRight');
  await type(page, String.fromCharCode(92) + 'highlight');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Home');
  expect(await ed(page, (e) => [e.doc.marks[0]?.kind, e.mode])).toEqual(['highlight', 'text']);
  return (await page.locator('.marks.under .mark').first().boundingBox())!;
}
const words = (page: Page) => ed(page, (e) => e.doc.marks[0].at.length);

/** A pen or finger along points on the page. */
async function along(page: Page, kind: 'pen' | 'touch', pts: [number, number][]) {
  await page.evaluate(([kind, pts]) => {
    const fire = (type: string, [x, y]: [number, number], b: number) =>
      (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent(type, { pointerType: kind, pointerId: 9, isPrimary: true, clientX: x, clientY: y, buttons: b, button: type === 'pointermove' ? -1 : 0, pressure: 0.5, bubbles: true, cancelable: true }));
    fire('pointerdown', pts[0], 1);
    for (const p of pts.slice(1)) fire('pointermove', p, 1);
    fire('pointerup', pts[pts.length - 1], 0);
  }, [kind, pts] as const);
  await page.waitForTimeout(100);
}
const endHandle = async (page: Page) => {
  const b = (await page.locator('.marks .handle').nth(1).boundingBox())!;
  return [b.x + b.width / 2, b.y + b.height / 2] as [number, number];
};

test('a highlight is selected by a click on its edge (in it, the click is the caret’s), and resized by its handles', async ({ page }) => {
  const box = await highlighted(page);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  expect(await ed(page, (e) => e.mode)).toBe('text');
  await page.mouse.click(box.x + box.width / 2, box.y + 1);
  expect(await ed(page, (e) => [e.mode, e.styling === e.doc.marks[0].id])).toEqual(['style', true]);
  const before = await words(page);
  const [x, y] = await endHandle(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 50, y, { steps: 5 });
  await page.mouse.up();
  expect(await words(page)).toBeGreaterThan(before);
});

for (const kind of ['pen', 'touch'] as const) {
  test(`a ${kind}: a tap on a highlight’s edge selects it (no ink), and its handle drags`, async ({ page }) => {
    const box = await highlighted(page);
    await along(page, kind, [[box.x + box.width / 2, box.y + 1]]);
    expect(await ed(page, (e) => [e.mode, !!e.styling, (e.doc.ink ?? []).length])).toEqual(['style', true, 0]);
    const before = await words(page);
    const [x, y] = await endHandle(page);
    // shorter: back over the last word
    await along(page, kind, Array.from({ length: 7 }, (_, i) => [x - i * 9, y] as [number, number]));
    expect(await words(page)).toBeLessThan(before);
    expect(await ed(page, (e) => (e.doc.ink ?? []).length)).toBe(0);
  });
}
