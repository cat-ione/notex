// A tablet's way: the ring menu round the pen or finger (the pen's side button tapped, a
// finger held, a long press), the ⋯ beside a selection, fingers tapped together for undo and
// redo.
import { test, expect, open, fresh, type, ed, text, rectOfText, drag } from './helpers';
import type { Page } from '@playwright/test';

const B = String.fromCharCode(92);

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

/** Pointer events for one pointer along points (pen: its side button held, if `barrel`). */
async function pointer(page: Page, kind: 'pen' | 'touch', pts: [number, number][], o: { id?: number; barrel?: boolean; hold?: number } = {}) {
  const id = o.id ?? (kind === 'pen' ? 7 : 31);
  const fire = (type: string, x: number, y: number) =>
    page.evaluate(([type, x, y, kind, id, barrel]) => {
      const held = type === 'pointerup' ? 0 : barrel ? 3 : 1;
      const button = type === 'pointermove' ? -1 : barrel ? 2 : 0;
      (document.elementFromPoint(x as number, y as number) ?? document.body).dispatchEvent(new PointerEvent(type as string, { pointerType: kind as string, pointerId: id as number, isPrimary: true, clientX: x as number, clientY: y as number, pressure: 0.5, buttons: held, button, bubbles: true, cancelable: true, composed: true }));
    }, [type, x, y, kind, id, !!o.barrel] as const);
  await fire('pointerdown', pts[0][0], pts[0][1]);
  if (o.hold) await page.waitForTimeout(o.hold);
  for (const [x, y] of pts.slice(1)) await fire('pointermove', x, y);
  const [x1, y1] = pts[pts.length - 1];
  await fire('pointerup', x1, y1);
}

/** Where an item of the ring is (by what it's called). */
async function ringItem(page: Page, label: string) {
  const item = page.locator(`.radial .item[aria-label="${label}"]`);
  await expect(item).toBeVisible();
  // (where it comes to rest: the ring grows as it opens, and one going away shrinks)
  await page.waitForFunction(() => [...document.querySelectorAll('.radial')].every((r) => !r.getAnimations({ subtree: true }).length));
  const b = (await item.boundingBox())!;
  return [b.x + b.width / 2, b.y + b.height / 2] as [number, number];
}

const shapes = (page: Page) => ed(page, (e) => JSON.parse(JSON.stringify(e.doc.blocks.find((b: any) => b.kind === 'diagram')?.shapes ?? [])));

async function diagram(page: Page) {
  await type(page, B + 'diagram');
  await page.keyboard.press('Enter');
  // (where it comes to rest: the page scrolls smoothly to it)
  const svg = page.locator('svg.canvas').last();
  let last = '';
  for (;;) {
    const box = (await svg.boundingBox())!;
    const at = `${box.x},${box.y}`;
    if (at === last) return box;
    last = at;
    await page.waitForTimeout(80);
  }
}

test('the pen’s side button tapped: the tools round the pen; tapping one takes it', async ({ page }) => {
  const c = await diagram(page);
  await pointer(page, 'pen', [[c.x + 300, c.y + 140]], { barrel: true });
  await expect(page.locator('.radial .middle')).toBeVisible();
  // (as it comes: pen, highlighter, arrow, box, ellipse, graph, eraser, colour)
  expect(await page.locator('.radial .item').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['pen', 'highlighter', 'arrow', 'box', 'ellipse', 'graph', 'eraser', 'colour']);
  // each tool looks as it does in the drawing bar
  for (const t of ['pen', 'highlighter', 'arrow', 'box', 'ellipse', 'graph', 'eraser'])
    expect(await page.locator(`.radial .item[aria-label="${t}"] svg`).innerHTML()).toBe(await page.locator(`.sbar button[aria-label="${t}"] svg`).innerHTML());
  const at = await ringItem(page, 'arrow');
  await pointer(page, 'touch', [at]);
  await expect(page.locator('.radial')).toHaveCount(0);
  expect(await ed(page, (e) => e.sketch.tool)).toBe('arrow');
});

test('the ring’s bubbles: the one hovered swells and pushes its neighbours aside, and stays where it was', async ({ page }) => {
  const c = await diagram(page);
  await pointer(page, 'pen', [[c.x + 300, c.y + 140]], { barrel: true });
  const labels = await page.locator('.radial .item').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!));
  const [prev, mid, next] = [labels[3], labels[4], labels[5]];
  const at = { prev: await ringItem(page, prev), mid: await ringItem(page, mid), next: await ringItem(page, next) };
  const size = async (l: string) => (await page.locator(`.radial .item[aria-label="${l}"]`).boundingBox())!.width;
  const w = await size(mid);
  await page.mouse.move(...at.mid);
  const after = { prev: await ringItem(page, prev), mid: await ringItem(page, mid), next: await ringItem(page, next) };
  expect(await size(mid)).toBeGreaterThan(w * 1.2);
  expect(Math.hypot(after.mid[0] - at.mid[0], after.mid[1] - at.mid[1])).toBeLessThan(1);
  for (const k of ['prev', 'next'] as const) expect(Math.hypot(after[k][0] - at.mid[0], after[k][1] - at.mid[1])).toBeGreaterThan(Math.hypot(at[k][0] - at.mid[0], at[k][1] - at.mid[1]) + 8);
  await expect(page.locator('.radial .middle')).toHaveText(mid);
});

test('the side button tapped on a shape: it’s picked, and the ring says what it is and what can be done to it', async ({ page }) => {
  const c = await diagram(page);
  await page.mouse.move(c.x + 60, c.y + 40);
  await page.mouse.down();
  await page.mouse.move(c.x + 200, c.y + 110, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  expect(await shapes(page)).toHaveLength(1);
  await pointer(page, 'pen', [[c.x + 130, c.y + 75]], { barrel: true });
  await expect(page.locator('.radial .item[aria-label="delete"]')).toBeVisible();
  // (what it is, in the middle)
  await expect(page.locator('.radial .middle')).toHaveText('box');
  await expect(page.locator('.radial .item[aria-label="dashed"]')).toHaveCount(0);
  // delete at the bottom, straight below the middle
  const [dx, dy] = await ringItem(page, 'delete');
  const mid = (await page.locator('.radial .middle').boundingBox())!;
  expect(dx).toBeCloseTo(mid.x + mid.width / 2, 0);
  expect(dy).toBeGreaterThan(mid.y + mid.height);
  await pointer(page, 'touch', [await ringItem(page, 'delete')]);
  expect(await shapes(page)).toHaveLength(0);
});

test('a finger held still (a pen once used): the ring; sliding to an item and lifting takes it', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('notex.penSeen', '1'));
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  await type(page, 'some text');
  // held, then slid up to where "pen" will be (at the top of the ring) and lifted
  await page.evaluate(() => {
    const fire = (type: string, x: number, y: number) =>
      (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 40, isPrimary: true, clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true }));
    fire('pointerdown', 500, 400);
    (window as any).fire = fire;
  });
  await page.waitForTimeout(650);
  await expect(page.locator('.radial .middle')).toBeVisible();
  const [x, y] = await ringItem(page, 'pen');
  await page.evaluate(([x, y]) => {
    (window as any).fire('pointermove', x, y);
    (window as any).fire('pointerup', x, y);
  }, [x, y]);
  await expect(page.locator('.radial')).toHaveCount(0);
  expect(await ed(page, (e) => [e.mode, e.sketch.tool, e.sketch.on?.kind])).toEqual(['sketch', 'pen', 'free']);
});

test('a ring pushed in from the window’s edge, an item under the finger at once: lifted where it opened, it chooses nothing and stays open', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('notex.penSeen', '1'));
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  await type(page, 'some text');
  const w = await page.evaluate(() => window.innerWidth);
  // (the ring's right-hand item, at the edge: pushed in, it's under the finger)
  const [x, y] = [w - 40, 400];
  await page.evaluate(([x, y]) => {
    const fire = (type: string, x: number, y: number) =>
      (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 41, isPrimary: true, clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true }));
    fire('pointerdown', x, y);
    (window as any).fire = fire;
  }, [x, y]);
  await page.waitForTimeout(650);
  await expect(page.locator('.radial .middle')).toBeVisible();
  await page.evaluate(([x, y]) => (window as any).fire('pointermove', x - 2, y), [x, y]);
  await expect(page.locator('.radial .item.hot')).toHaveCount(1);
  await page.evaluate(([x, y]) => (window as any).fire('pointerup', x - 2, y), [x, y]);
  await expect(page.locator('.radial .middle')).toBeVisible();
  expect(await ed(page, (e) => [e.sketch.active, e.mode])).toEqual([false, 'text']);
});

test('a long press (the browser’s right-click from a finger) opens the ring, not the menu', async ({ page }) => {
  await type(page, 'some text');
  await page.evaluate(() =>
    document.querySelector('.page')!.dispatchEvent(new PointerEvent('contextmenu', { pointerType: 'touch', clientX: 400, clientY: 300, bubbles: true, cancelable: true })),
  );
  await expect(page.locator('.radial .middle')).toBeVisible();
  await expect(page.locator('.menu')).toHaveCount(0);
  // the middle, or away from the ring: closed
  await pointer(page, 'touch', [[60, 600]]);
  await expect(page.locator('.radial')).toHaveCount(0);
});

test('colour opens a ring of colours round where it was chosen', async ({ page }) => {
  const c = await diagram(page);
  await pointer(page, 'pen', [[c.x + 300, c.y + 140]], { barrel: true });
  const at = await ringItem(page, 'colour');
  await pointer(page, 'touch', [at]);
  await expect(page.locator('.radial .item .dot')).toHaveCount(5);
  await ringItem(page, 'red');
  const m = (await page.locator('.radial .middle').boundingBox())!;
  expect(Math.hypot(m.x + m.width / 2 - at[0], m.y + m.height / 2 - at[1])).toBeLessThan(2);
  await pointer(page, 'touch', [await ringItem(page, 'red')]);
  expect(await ed(page, (e) => e.sketch.color)).toBe('red');
});

/** The pen's side button pressed in the air at a point, then the tip touched down (or not) and lifted. */
async function barrelThenTip(page: Page, [x, y]: [number, number], tip: boolean) {
  await page.evaluate(([x, y, tip]) => {
    const ev = (type: string, button: number, buttons: number, pressure: number) =>
      (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent(type, { pointerType: 'pen', pointerId: 7, isPrimary: true, clientX: x, clientY: y, pressure, buttons, button, bubbles: true, cancelable: true, composed: true }));
    ev('pointermove', -1, 0, 0);
    ev('pointerdown', 2, 2, 0);
    if (tip) ev('pointermove', 0, 3, 0.5), ev('pointermove', -1, 3, 0.5), ev('pointermove', 0, 2, 0);
    ev('pointerup', 2, 0, 0);
  }, [x, y, tip] as const);
}

test('the pen’s side button pressed over an item chooses it, in the air or with the tip down; pressed in the middle or away from the ring, it closes it', async ({ page }) => {
  const c = await diagram(page);
  await pointer(page, 'pen', [[c.x + 300, c.y + 140]], { barrel: true });
  await barrelThenTip(page, await ringItem(page, 'arrow'), false);
  await expect(page.locator('.radial')).toHaveCount(0);
  expect(await ed(page, (e) => e.sketch.tool)).toBe('arrow');
  // (into a ring of colours, the button held and the tip touching down: the tip lifted there chooses nothing more)
  await pointer(page, 'pen', [[c.x + 300, c.y + 140]], { barrel: true });
  await barrelThenTip(page, await ringItem(page, 'colour'), true);
  await expect(page.locator('.radial .item .dot')).toHaveCount(5);
  await barrelThenTip(page, await ringItem(page, 'red'), false);
  await expect(page.locator('.radial')).toHaveCount(0);
  expect(await ed(page, (e) => e.sketch.color)).toBe('red');
  // in the middle, or away from it: closed, nothing chosen
  for (const away of [false, true]) {
    await pointer(page, 'pen', [[c.x + 300, c.y + 140]], { barrel: true });
    const [mx, my] = await ringItem(page, 'pen').then(async () => {
      const b = (await page.locator('.radial .middle').boundingBox())!;
      return [b.x + b.width / 2, b.y + b.height / 2] as [number, number];
    });
    await barrelThenTip(page, away ? [mx + 260, my] : [mx, my], false);
    await expect(page.locator('.radial')).toHaveCount(0);
    expect(await ed(page, (e) => [e.sketch.tool, e.sketch.color])).toEqual(['arrow', 'red']);
  }
});

test('the pen’s eraser button tapped twice in the air undoes, and each tap after that undoes once more; once, it puts another tool down for the pen; pressed in the air, it erases nothing', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('p');
  for (const y of [40, 80, 120, 160]) await pointer(page, 'pen', [[c.x + 40, c.y + y], [c.x + 120, c.y + y], [c.x + 200, c.y + y]]);
  expect(await shapes(page)).toHaveLength(4);
  const tap = (x: number, y: number) =>
    page.evaluate(([x, y]) => {
      const ev = (type: string, button: number, buttons: number) =>
        (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent(type, { pointerType: 'pen', pointerId: 7, isPrimary: true, clientX: x, clientY: y, pressure: 0, buttons, button, bubbles: true, cancelable: true, composed: true }));
      ev('pointermove', -1, 0);
      ev('pointerdown', 5, 32);
      ev('pointerup', 5, 0);
    }, [x, y]);
  // once, over a stroke: nothing
  await tap(c.x + 120, c.y + 40);
  expect(await shapes(page)).toHaveLength(4);
  await page.waitForTimeout(600);
  // once, with another tool: back to the pen, nothing undone
  await page.keyboard.press('r');
  await tap(c.x + 300, c.y + 200);
  expect(await ed(page, (e) => e.sketch.tool)).toBe('pen');
  expect(await shapes(page)).toHaveLength(4);
  await page.waitForTimeout(600);
  // twice: undone once; a third and a fourth tap: once more each
  await tap(c.x + 300, c.y + 200);
  await tap(c.x + 300, c.y + 200);
  expect(await shapes(page)).toHaveLength(3);
  await tap(c.x + 300, c.y + 200);
  expect(await shapes(page)).toHaveLength(2);
  await tap(c.x + 300, c.y + 200);
  expect(await shapes(page)).toHaveLength(1);
  // (a pause: a new row of taps, the first undoing nothing)
  await page.waitForTimeout(600);
  await tap(c.x + 300, c.y + 200);
  expect(await shapes(page)).toHaveLength(1);
  // a pen whose driver sends the button only as the buttons of its moves as it hovers: the same
  await page.waitForTimeout(600);
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+y');
  expect(await shapes(page)).toHaveLength(3);
  const hoverTap = (x: number, y: number) =>
    page.evaluate(([x, y]) => {
      for (const buttons of [0, 32, 0])
        (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent('pointermove', { pointerType: 'pen', pointerId: 7, isPrimary: true, clientX: x, clientY: y, pressure: 0, buttons, button: buttons ? 5 : -1, bubbles: true, cancelable: true, composed: true }));
    }, [x, y]);
  await hoverTap(c.x + 300, c.y + 200);
  await hoverTap(c.x + 300, c.y + 200);
  expect(await shapes(page)).toHaveLength(2);
  // a pen whose driver sends it as the pen going and a new one coming in its place (a new pointer each time, its buttons saying nothing)
  await page.waitForTimeout(600);
  let id = 100;
  const swap = (x: number, y: number) =>
    page.evaluate(([x, y, id]) => {
      const el = document.elementFromPoint(x, y) ?? document.body;
      const ev = (type: string, pointerId: number) => el.dispatchEvent(new PointerEvent(type, { pointerType: 'pen', pointerId, isPrimary: true, clientX: x, clientY: y, pressure: 0, buttons: 0, button: -1, bubbles: true, cancelable: true, composed: true }));
      ev('pointermove', id);
      ev('pointerout', id);
      ev('pointerover', id + 1);
      ev('pointermove', id + 1);
    }, [x, y, id++]);
  // one tap (down, up), with another tool: back to the pen; a second: undone; a third: once more
  await page.keyboard.press('a');
  await swap(c.x + 300, c.y + 200);
  await swap(c.x + 300, c.y + 200);
  expect(await shapes(page)).toHaveLength(2);
  expect(await ed(page, (e) => e.sketch.tool)).toBe('pen');
  await swap(c.x + 300, c.y + 200);
  await swap(c.x + 300, c.y + 200);
  expect(await shapes(page)).toHaveLength(1);
  // (writing in between, a new pointer each stroke: no undo)
  await page.waitForTimeout(600);
  for (let i = 0; i < 4; i++) {
    await swap(c.x + 120, c.y + 200);
    await pointer(page, 'pen', [[c.x + 120, c.y + 200], [c.x + 140, c.y + 210]], { id: id });
  }
  expect(await shapes(page)).toHaveLength(5);
});

test('the ring menu’s items are set in settings, a ring for each place it opens: one put in comes last, one moved goes earlier, one taken out is gone', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+,');
  await page.locator('.panel .tab', { hasText: 'app' }).click();
  await page.locator('.panel .row', { hasText: 'ring menu' }).click();
  await expect(page.locator('.panel .title')).toContainText('ring menu');
  await page.locator('.panel .ringrow', { hasText: 'select' }).click();
  await page.locator('.panel .ringrow', { hasText: 'highlighter' }).click();
  await page.locator('.panel .ringrow', { hasText: 'select' }).hover();
  await page.locator('.panel .ringrow', { hasText: 'select' }).getByLabel('select: earlier').click();
  expect(await ed(page, (e) => e.globalConfig.sketch.ring.tools)).toEqual(['pen', 'arrow', 'rect', 'ellipse', 'plot', 'eraser', 'select', 'colour']);
  // the ring on a selection is set apart: tab to it (it has no dashed to start with), and duplicate taken out
  expect(await page.locator('.panel .tab').allTextContents()).toEqual(['empty', 'selection', 'graph']);
  await page.keyboard.press('Tab');
  await expect(page.locator('.panel .tab.on')).toHaveText('selection');
  await expect(page.locator('.panel .ringrow', { hasText: 'dashed' }).locator('.switch')).toHaveText('off');
  await page.locator('.panel .ringrow', { hasText: 'duplicate' }).click();
  // ↓ to the last row, out of sight at first: scrolled to
  const rows = await page.locator('.panel .row').count();
  for (let i = 0; i < rows && !/reset/.test(await page.locator('.panel .row.sel').innerText()); i++) await page.keyboard.press('ArrowDown');
  await expect(page.locator('.panel .row.sel')).toHaveText(/reset to the default/);
  await expect(page.locator('.panel .row.sel')).toBeInViewport({ ratio: 1 });
  expect(await page.locator('.panel').evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
  expect(await ed(page, (e) => e.globalConfig.sketch.ring.tools)).toEqual(['pen', 'arrow', 'rect', 'ellipse', 'plot', 'eraser', 'select', 'colour']);
  expect(await ed(page, (e) => e.globalConfig.sketch.ring.selection)).not.toContain('duplicate');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('.panel')).toHaveCount(0);
  await pointer(page, 'pen', [[c.x + 300, c.y + 140]], { barrel: true });
  await expect(page.locator('.radial .middle')).toBeVisible();
  expect(await page.locator('.radial .item').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['pen', 'arrow', 'box', 'ellipse', 'graph', 'eraser', 'select', 'colour']);
});

test('another tool taken, or the pen drawing again, lets go of what’s selected', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('p');
  await pointer(page, 'pen', [[c.x + 60, c.y + 40], [c.x + 120, c.y + 80], [c.x + 200, c.y + 110]]);
  // lassoed with the side button held, the pen still the tool
  const loop: [number, number][] = [[c.x + 40, c.y + 20], [c.x + 230, c.y + 20], [c.x + 230, c.y + 130], [c.x + 40, c.y + 130], [c.x + 40, c.y + 22]];
  await pointer(page, 'pen', loop, { barrel: true });
  expect(await ed(page, (e) => [e.sketch.tool, e.sketch.sel.length])).toEqual(['pen', 1]);
  await pointer(page, 'pen', [[c.x + 300, c.y + 60], [c.x + 340, c.y + 90], [c.x + 380, c.y + 120]]);
  expect(await ed(page, (e) => e.sketch.sel.length)).toBe(0);
  expect(await shapes(page)).toHaveLength(2);
  // selected, then the box tool taken from the ring: let go of
  await pointer(page, 'pen', loop, { barrel: true });
  expect(await ed(page, (e) => e.sketch.sel.length)).toBe(1);
  await page.evaluate(() => ((window as any).__nx.ed.sketch.tool = 'rect'));
  expect(await ed(page, (e) => e.sketch.sel.length)).toBe(0);
});

test('quick taps in an empty spot, with the pen or its side button held, are taps; a mouse’s double-click there makes a text', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('v');
  const [x, y] = [c.x + 300, c.y + 120];
  for (let i = 0; i < 2; i++) await pointer(page, 'pen', [[x, y]]);
  for (let i = 0; i < 2; i++) await pointer(page, 'pen', [[x, y]], { barrel: true });
  await page.keyboard.press('Escape');
  expect(await shapes(page)).toHaveLength(0);
  await page.keyboard.press('v');
  await page.mouse.dblclick(x, y);
  expect((await shapes(page)).map((s: any) => s.k)).toEqual(['text']);
});

test('two fingers tapped together undo, three redo', async ({ page }) => {
  await type(page, 'one');
  await page.keyboard.press('Enter');
  await type(page, 'two');
  const tap = (n: number) =>
    page.evaluate((n) => {
      const fire = (type: string, i: number) =>
        document.querySelector('.page')!.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 50 + i, isPrimary: i === 0, clientX: 300 + i * 60, clientY: 300, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true }));
      for (let i = 0; i < n; i++) fire('pointerdown', i);
      for (let i = 0; i < n; i++) fire('pointerup', i);
    }, n);
  const before = await text(page);
  await tap(2);
  expect(await text(page)).not.toBe(before);
  await tap(3);
  expect(await text(page)).toBe(before);
  // "finger taps undo" off: taps do nothing
  await ed(page, (e) => e.updateConfig({ sketch: { ...e.globalConfig.sketch, fingerTaps: false } }));
  await tap(2);
  expect(await text(page)).toBe(before);
});

test('a selection made with a pen has a ⋯ beside it, which opens what can be done to it', async ({ page }) => {
  const c = await diagram(page);
  await pointer(page, 'pen', [[c.x + 60, c.y + 40], [c.x + 120, c.y + 80], [c.x + 200, c.y + 110]]);
  await page.keyboard.press('v');
  await pointer(page, 'pen', [[c.x + 130, c.y + 75]]);
  await expect(page.locator('.selmore')).toBeVisible();
  const b = (await page.locator('.selmore').boundingBox())!;
  await pointer(page, 'touch', [[b.x + b.width / 2, b.y + b.height / 2]]);
  await expect(page.locator('.radial .item[aria-label="duplicate"]')).toBeVisible();
});

test('the pen’s side button pressed on the ⋯ in the air, held and slid to an item, chooses it as it’s let go; let go on the ⋯, the ring stays', async ({ page }) => {
  const c = await diagram(page);
  await pointer(page, 'pen', [[c.x + 60, c.y + 40], [c.x + 120, c.y + 80], [c.x + 200, c.y + 110]]);
  await page.keyboard.press('v');
  await pointer(page, 'pen', [[c.x + 130, c.y + 75]]);
  const b = (await page.locator('.selmore').boundingBox())!;
  const at: [number, number] = [b.x + b.width / 2, b.y + b.height / 2];
  const air = (evs: [string, number, number, number, number][]) =>
    page.evaluate((evs) => {
      for (const [type, x, y, buttons, button] of evs)
        (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent(type, { pointerType: 'pen', pointerId: 7, isPrimary: true, clientX: x, clientY: y, pressure: 0, buttons, button, bubbles: true, cancelable: true, composed: true }));
    }, evs);
  // let go where it was pressed: the ring stays, to choose from
  await air([['pointermove', ...at, 0, -1], ['pointerdown', ...at, 2, 2], ['pointerup', ...at, 0, 2]]);
  await expect(page.locator('.radial .middle')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.radial')).toHaveCount(0);
  // held, slid to duplicate in the air, let go there: duplicated
  await air([['pointermove', ...at, 0, -1], ['pointerdown', ...at, 2, 2]]);
  const [dx, dy] = await ringItem(page, 'duplicate');
  await air([['pointermove', (at[0] + dx) / 2, (at[1] + dy) / 2, 2, -1], ['pointermove', dx, dy, 2, -1], ['pointerup', dx, dy, 0, 2]]);
  await expect(page.locator('.radial')).toHaveCount(0);
  await expect(page.locator('.menu')).toHaveCount(0);
  expect(await shapes(page)).toHaveLength(2);
});

test('a long press’s ring (its press’s own down unseen): sliding to an item and lifting takes it', async ({ page }) => {
  await type(page, 'some text');
  // the browser's right-click from a finger held down, then the same finger slid and lifted
  await page.evaluate(() =>
    document.querySelector('.page')!.dispatchEvent(new PointerEvent('contextmenu', { pointerType: 'touch', pointerId: 44, clientX: 500, clientY: 400, bubbles: true, cancelable: true })),
  );
  await expect(page.locator('.radial .middle')).toBeVisible();
  const [x, y] = await ringItem(page, 'pen');
  await page.evaluate(([x, y]) => {
    const fire = (type: string, b: number) =>
      (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 44, isPrimary: true, clientX: x, clientY: y, buttons: b, bubbles: true, cancelable: true }));
    fire('pointermove', 1);
    fire('pointerup', 0);
  }, [x, y]);
  await expect(page.locator('.radial')).toHaveCount(0);
  expect(await ed(page, (e) => [e.mode, e.sketch.tool])).toEqual(['sketch', 'pen']);
});

test('a mouse’s long press stays a menu (only a still mouse is not a slide)', async ({ page }) => {
  await type(page, 'some text');
  await page.mouse.click(400, 120, { button: 'right' });
  await expect(page.locator('.dmenu')).toBeVisible();
  await expect(page.locator('.radial')).toHaveCount(0);
});

test('a pen has no ctrl to hold: the ring switches snapping to shapes off, and a line then ends where the pen put it', async ({ page }) => {
  const c = await diagram(page);
  await page.keyboard.press('l');
  await page.mouse.move(c.x + 40, c.y + 40);
  await page.mouse.down();
  await page.mouse.move(c.x + 200, c.y + 40, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  // (put in the ring, as it isn't at first)
  await page.evaluate(() => { const e = (window as any).__nx.ed; const ring = e.globalConfig.sketch.ring; e.updateConfig({ sketch: { ...e.globalConfig.sketch, ring: { ...ring, tools: [...ring.tools, 'snap'] } } }); });
  await pointer(page, 'pen', [[c.x + 300, c.y + 140]], { barrel: true });
  await pointer(page, 'pen', [await ringItem(page, 'snap to shapes')]);
  expect(await ed(page, (e) => e.config.sketch.join)).toBe(false);
  // (at once, as the ring fades: the pen draws, the ring has let go)
  await pointer(page, 'pen', [[c.x + 203, c.y + 43], [c.x + 250, c.y + 100], [c.x + 300, c.y + 160]]);
  const l2 = (await shapes(page))[1];
  expect([l2.a.x, l2.a.y]).toEqual([203, 43]);
});


test('a touch screen’s narrow toolbar shows each button’s word small under its symbol, and a finger held on one shows its tooltip', async ({ page }) => {
  await open(page, '&touch');
  await page.setViewportSize({ width: 800, height: 700 });
  const bar = page.locator('.toolbar');
  await expect(bar).toHaveClass(/stacked/);
  const seen = await bar.evaluate((b) => ({
    fits: b.scrollWidth <= b.clientWidth,
    // each button with a symbol: its word shown, under the symbol
    under: [...b.querySelectorAll('.b')].filter((x) => x.querySelector('.g')?.textContent?.trim()).map((x) => {
      const g = x.querySelector('.g')!.getBoundingClientRect(), l = x.querySelector('.l') as HTMLElement | null;
      return { b: x.className, under: !!l && l.offsetWidth > 0 && l.getBoundingClientRect().top >= g.bottom - 1 };
    }),
  }));
  expect(seen.fits).toBe(true);
  expect(seen.under.filter((u) => !u.under)).toEqual([]);
  // a finger held on find: its tooltip, and nothing else happens
  await page.locator('.toolbar .b-find').evaluate((el) => el.dispatchEvent(new PointerEvent('contextmenu', { pointerType: 'touch', bubbles: true, cancelable: true })));
  await expect(page.locator('[role="tooltip"]')).toContainText('find');
  await expect(page.locator('.findbar')).toHaveCount(0);
  await expect(page.locator('.radial')).toHaveCount(0);
  // (with a mouse at the same width: the symbols only)
  await open(page);
  await page.setViewportSize({ width: 800, height: 700 });
  await expect(bar).not.toHaveClass(/stacked/);
});

/** One pointer event, as a pen or a finger sends it (`lifted`: a pen's move in the air). */
const event = (page: Page, what: string, kind: 'pen' | 'touch', id: number, x: number, y: number, lifted = false) =>
  page.evaluate(([what, kind, id, x, y, lifted]) => {
    const up = lifted || /up|cancel/.test(what as string);
    (document.elementFromPoint(x as number, y as number) ?? document.body).dispatchEvent(new PointerEvent(what as string, { pointerType: kind as string, pointerId: id as number, isPrimary: true, clientX: x as number, clientY: y as number, pressure: up ? 0 : 0.5, buttons: up ? 0 : 1, button: what === 'pointermove' ? -1 : 0, bubbles: true, cancelable: true, composed: true }));
  }, [what, kind, id, x, y, lifted] as const);

test('a palm put down during a long stroke of the highlighter doesn’t end it', async ({ page }) => {
  const c = await diagram(page);
  await ed(page, (e) => void (e.sketch.tool = 'marker'));
  await event(page, 'pointerdown', 'pen', 7, c.x + 60, c.y + 60);
  await event(page, 'pointermove', 'pen', 7, c.x + 100, c.y + 60);
  // (longer than a pen is taken to be near after it was last seen hovering)
  await page.waitForTimeout(2300);
  await event(page, 'pointerdown', 'touch', 31, c.x + 200, c.y + 150);
  await event(page, 'pointermove', 'touch', 31, c.x + 200, c.y + 110);
  await event(page, 'pointermove', 'pen', 7, c.x + 200, c.y + 90);
  await event(page, 'pointerup', 'pen', 7, c.x + 200, c.y + 90);
  await event(page, 'pointerup', 'touch', 31, c.x + 200, c.y + 110);
  expect(await shapes(page)).toMatchObject([{ k: 'ink', hl: true }]);
});

test('a pen’s lift the browser never told of: the stroke is kept, and the pen goes on drawing', async ({ page }) => {
  const c = await diagram(page);
  await ed(page, (e) => void (e.sketch.tool = 'pen'));
  const line = async (id: number, y: number) => {
    await event(page, 'pointerdown', 'pen', id, c.x + 60, c.y + y);
    for (let k = 1; k <= 5; k++) await event(page, 'pointermove', 'pen', id, c.x + 60 + k * 20, c.y + y);
  };
  await line(7, 40);
  // (pressed again as another pointer, as a pen that went out of reach comes back)
  await line(8, 80);
  expect(await shapes(page)).toHaveLength(1);
  // (or seen in the air)
  await event(page, 'pointermove', 'pen', 8, c.x + 300, c.y + 160, true);
  const got = await shapes(page);
  expect(got).toHaveLength(2);
  expect(Math.max(...got[1].pts.filter((_: number, i: number) => i % 3 === 0))).toBeLessThan(200);
  await line(8, 120);
  await event(page, 'pointerup', 'pen', 8, c.x + 160, c.y + 120);
  expect(await shapes(page)).toHaveLength(3);
});

test('a second finger, or the browser taking a pointer away, leaves nothing half drawn', async ({ page }) => {
  const c = await diagram(page);
  await ed(page, (e) => void ((e.sketch.penSeen = false), (e.sketch.tool = 'rect')));
  const left = () => ed(page, (e) => [e.sketch.draft, e.sketch.marquee, e.sketch.lasso].filter(Boolean).length);
  await event(page, 'pointerdown', 'touch', 31, c.x + 60, c.y + 60);
  await event(page, 'pointermove', 'touch', 31, c.x + 160, c.y + 120);
  expect(await left()).toBe(1);
  await event(page, 'pointerdown', 'touch', 32, c.x + 260, c.y + 120);
  expect(await left()).toBe(0);
  await event(page, 'pointerup', 'touch', 31, c.x + 160, c.y + 120);
  await event(page, 'pointerup', 'touch', 32, c.x + 260, c.y + 120);
  await ed(page, (e) => void (e.sketch.tool = 'select'));
  await event(page, 'pointerdown', 'pen', 7, c.x + 60, c.y + 60);
  for (let k = 1; k < 5; k++) await event(page, 'pointermove', 'pen', 7, c.x + 60 + k * 20, c.y + 60 + k * 10);
  expect(await left()).toBe(1);
  await event(page, 'pointercancel', 'pen', 7, c.x + 140, c.y + 100);
  expect(await left()).toBe(0);
  expect(await shapes(page)).toEqual([]);
});

test('the pen pressed on an arrow or on its note selects it', async ({ page }) => {
  await type(page, 'the start leads to the end');
  const a = await rectOfText(page, 'start'), b = await rectOfText(page, 'end');
  await drag(page, { x: a.cx, y: a.cy }, { x: b.cx, y: b.cy }, ['Alt']);
  await page.keyboard.press('l');
  await type(page, 'why');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  expect(await ed(page, (e) => e.mode)).toBe('text');
  const note = (await page.locator('.dlabel').first().boundingBox())!;
  await pointer(page, 'pen', [[note.x + note.width / 2, note.y + note.height / 2]]);
  expect(await ed(page, (e) => [e.mode, !!e.styling, e.sketch.active])).toEqual(['style', true, false]);
  await page.keyboard.press('Escape');
  const at = await page.locator('.arrows path.hit').first().evaluate((p: SVGPathElement) => {
    const q = p.getPointAtLength(p.getTotalLength() * 0.3), m = p.getScreenCTM()!;
    return [q.x * m.a + m.e, q.y * m.d + m.f] as [number, number];
  });
  await pointer(page, 'pen', [at]);
  expect(await ed(page, (e) => [e.mode, !!e.styling, e.sketch.active])).toEqual(['style', true, false]);
  expect(await ed(page, (e) => e.doc.ink?.length ?? 0)).toBe(0);
});
