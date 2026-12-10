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

// ── braces beside the text ──

const command = async (page: Page, name: string) => {
  await type(page, String.fromCharCode(92) + name);
  await page.keyboard.press('Enter');
};

/** A brace's and its note's boxes, and the box of the text it's beside. */
async function brace(page: Page) {
  await page.waitForTimeout(500); // (drawn in, the note eased into place)
  const note = page.locator('.dlabel[data-id]');
  return {
    b: (await page.locator('svg.marks .line').first().boundingBox())!,
    note: (await note.count()) ? (await note.first().boundingBox())! : null,
    one: await rectOfText(page, 'the start of it all leads to the end'),
    two: await rectOfText(page, 'and a second line with words'),
  };
}

test('a brace on the right of two selected lines, past the longer one, its note at the tip', async ({ page }) => {
  await page.keyboard.press('Control+a');
  await command(page, 'rightbrace');
  await page.keyboard.press('l');
  await type(page, 'both of these');
  await page.keyboard.press('Enter');
  const { b, note, one, two } = await brace(page);
  expect(b.x).toBeGreaterThan(Math.max(one.x + one.w, two.x + two.w));
  expect(b.x).toBeLessThan(Math.max(one.x + one.w, two.x + two.w) + 12);
  expect(b.y).toBeLessThan(one.cy);
  expect(b.y + b.height).toBeGreaterThan(two.cy);
  expect(note!.x).toBeGreaterThanOrEqual(b.x + b.width);
  expect(Math.abs(note!.y + note!.height / 2 - (b.y + b.height / 2))).toBeLessThan(3);
});

test('a note being typed stays where its text starts as it grows, and is centred on its shape once done', async ({ page }) => {
  await page.keyboard.press('Control+Shift+ArrowLeft');
  await command(page, 'brace');
  await page.keyboard.press('l');
  await type(page, 'n');
  await page.waitForTimeout(300);
  // where it's drawn, every frame
  await page.evaluate(() => {
    const w = window as any;
    w.lefts = [];
    const tick = () => {
      const l = document.querySelector('.dlabel.noting');
      if (l) w.lefts.push(l.getBoundingClientRect().left);
      if (!w.doneTyping) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  for (const c of 'ote under the last word') {
    await page.keyboard.type(c);
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(200);
  const lefts: number[] = await page.evaluate(() => ((window as any).doneTyping = true, (window as any).lefts));
  expect(lefts.length).toBeGreaterThan(10);
  expect(Math.max(...lefts) - Math.min(...lefts)).toBeLessThan(0.5);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  const centred = await ed(page, (e) => {
    const m = e.doc.marks[0], g = e.markGeos[m.id];
    const l = document.querySelector(`.dlabel[data-id="${m.id}"]`)!.getBoundingClientRect(), o = e.page.getBoundingClientRect();
    return { label: m.label, off: l.left + l.width / 2 - o.left - (g.bounds.x + g.bounds.w / 2) };
  });
  expect(centred.label).toBe('note under the last word');
  expect(Math.abs(centred.off)).toBeLessThan(2);
});

test('a brace on the left is in the margin, its note under it', async ({ page }) => {
  await page.keyboard.press('Control+a');
  await command(page, 'leftbrace');
  await page.keyboard.press('l');
  await type(page, 'both of these lines');
  await page.keyboard.press('Enter');
  const { b, note, one, two } = await brace(page);
  expect(b.x + b.width).toBeLessThan(one.x);
  expect(note!.x).toBeGreaterThan(0);
  expect(note!.x >= two.x + two.w || note!.x + note!.width <= two.x || note!.y >= two.cy + 6).toBe(true);
});

test('a brace beside part of a line goes past the rest of it, and past text typed after it', async ({ page }) => {
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+Shift+ArrowRight');
  await command(page, 'rightbrace');
  await page.keyboard.press('Escape');
  const before = await brace(page);
  expect(before.b.x).toBeGreaterThan(before.two.x + before.two.w);
  await page.keyboard.press('Control+End');
  await type(page, ' and more');
  const after = await brace(page);
  const more = await rectOfText(page, 'more');
  expect(after.b.x).toBeGreaterThan(more.x + more.w);
});

test('a brace beside lines takes in another line, and lets go of it', async ({ page }) => {
  await page.keyboard.press('Enter');
  await type(page, 'a third');
  await page.keyboard.press('Shift+Home');
  await command(page, 'rightbrace');
  const lines = () => ed(page, (e) => e.doc.blocks.map((b: any) => b.items.some((i: any) => e.doc.marks[0].at.includes(i.id))));
  expect(await lines()).toEqual([false, false, true]);
  await page.keyboard.press('Control+Shift+ArrowLeft');
  expect(await lines()).toEqual([false, true, true]);
  await page.keyboard.press('Shift+ArrowLeft');
  expect(await lines()).toEqual([false, true, false]);
  // its handle, dragged down
  await page.waitForTimeout(300);
  const h = (await page.locator('.marks .handle').nth(1).boundingBox())!;
  const third = await rectOfText(page, 'third');
  await drag(page, { x: h.x + h.width / 2, y: h.y + h.height / 2 }, { x: third.cx, y: third.cy }, []);
  expect(await lines()).toEqual([false, true, true]);
});

test('alt+shift+drag down the lines puts a brace beside them, once a brace was drawn last', async ({ page }) => {
  await page.keyboard.press('Shift+Home');
  await command(page, 'rightbrace');
  await page.keyboard.press('Delete');
  const a = await rectOfText(page, 'start'), b = await rectOfText(page, 'second');
  await drag(page, { x: a.cx, y: a.cy }, { x: b.cx, y: b.cy }, ['Alt', 'Shift']);
  expect(await ed(page, (e) => e.doc.marks.map((m: any) => [m.kind, e.doc.blocks.map((b: any) => m.at.includes(b.id))]))).toEqual([['rightbrace', [true, true]]]);
});

test('a brace on the left of a list is past its bullets, its note right under it, and there on paper too', async ({ page }) => {
  await page.keyboard.press('Enter');
  await type(page, '- first item');
  await page.keyboard.press('Enter');
  await type(page, 'second item');
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('Shift+Home');
  await command(page, 'leftbrace');
  await page.keyboard.press('l');
  await type(page, 'the items');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await type(page, 'text under the list');
  const { b, note } = await brace(page);
  const item = await rectOfText(page, 'second item'), under = await rectOfText(page, 'text under the list');
  expect(b.x + b.width).toBeLessThan(item.x - 16);
  // (it doesn't push the text down, then follow it)
  expect(note!.y - (b.y + b.height)).toBeLessThan(12);
  expect(under.y - (item.y + item.h)).toBeLessThan(60);
  // in the paper's margin, where it would be cut off: room is made for it there
  const bleed = await ed(page, (e) => {
    e.paper.beginPrint();
    const past = -Math.min(...Object.values(e.markGeos).map((g: any) => g.bounds.x));
    const room = parseFloat(getComputedStyle(e.page).marginLeft);
    e.paper.endPrint();
    return { past, room };
  });
  expect(bleed.past).toBeGreaterThan(0);
  expect(bleed.room).toBeGreaterThan(bleed.past);
});

test('a brace stays beside its lines as they are typed on, split, cleared and joined', async ({ page }) => {
  await page.keyboard.press('Enter');
  await type(page, 'third');
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('Shift+Home');
  await command(page, 'rightbrace');
  await page.keyboard.press('Escape');
  const lines = () => ed(page, (e) => (e.drawings.followLines(), e.doc.blocks.map((b: any) => e.doc.marks[0].at.includes(b.id))));
  expect(await lines()).toEqual([false, true, true]);
  await page.keyboard.press('Control+End');
  // (long enough to wrap: the brace reaches down to its last row)
  await type(page, ' and a good deal more typed on the end of it, until the line is too long for the page and has to go on under itself');
  const { b } = await brace(page);
  const last = await rectOfText(page, 'itself');
  expect(b.y + b.height).toBeGreaterThan(last.cy);
  // (all of it cleared, then typed again)
  await ed(page, (e) => void ((e.anchor = { b: 2, o: 0 }), e.touch()));
  await page.keyboard.press('Backspace');
  expect(await ed(page, (e) => e.doc.blocks[2].items.length)).toBe(0);
  await type(page, 'new');
  expect(await lines()).toEqual([false, true, true]);
  // enter after its last line starts one that isn't braced; in the middle of a line, both halves are
  await page.keyboard.press('Enter');
  await type(page, 'out');
  expect(await lines()).toEqual([false, true, true, false]);
  await ed(page, (e) => void ((e.b = 1), (e.o = 5), (e.anchor = null), e.touch()));
  await page.keyboard.press('Enter');
  expect(await lines()).toEqual([false, true, true, true, false]);
});

test('a brace beside lines moves up and down by lines, and changed to a box and back is as it was', async ({ page }) => {
  await page.keyboard.press('Shift+Home');
  await command(page, 'rightbrace');
  const { b, one } = await brace(page);
  const at = () => ed(page, (e) => e.doc.marks[0].at.slice());
  const grab = { x: b.x + b.width / 2, y: b.y + 4 };
  await drag(page, grab, { x: grab.x, y: one.cy }, []);
  const first = await ed(page, (e) => e.doc.blocks[0].id);
  expect((await at())[0]).toBe(first);
  const was = await at();
  await page.keyboard.press('t');
  expect((await at()).length).toBe('thestartofitallleadstotheend'.length);
  await page.keyboard.press('Shift+T');
  expect(await at()).toEqual(was);
});

test('\\left and \\right still line the text up; the braces come after', async ({ page }) => {
  for (const [typed, first, then] of [['left', 'flushleft', 'leftbrace'], ['rig', 'flushright', 'rightbrace']]) {
    await type(page, String.fromCharCode(92) + typed);
    const names = await ed(page, (e) => e.commands.paletteItems.map((i: any) => i.name));
    expect(names[0]).toBe(first);
    expect(names).toContain(then);
    await page.keyboard.press('Escape');
  }
});

test('on a phone the bar of a brace is clear of the toolbar, and of the brace', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.keyboard.press('Control+a');
  await command(page, 'rightbrace');
  const { b } = await brace(page);
  const bar = (await page.locator('.dbar').boundingBox())!;
  expect(bar.y).toBeGreaterThanOrEqual(30);
  expect(bar.y >= b.y + b.height || bar.y + bar.height <= b.y).toBe(true);
});

// ── a note with no shape ──

test('\\note puts a note on the selected words with no shape drawn: typed at once, under them once done; the words keep their clicks', async ({ page }) => {
  await page.keyboard.press('Control+Shift+ArrowLeft');
  await command(page, 'note');
  expect(await ed(page, (e) => !!e.noteEd.note)).toBe(true);
  await type(page, 'many');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  expect(await ed(page, (e) => e.doc.marks.map((m: any) => [m.kind, m.label]))).toEqual([['note', 'many']]);
  await page.waitForTimeout(500);
  const words = await rectOfText(page, 'words');
  const note = (await page.locator('.dlabel[data-id]', { hasText: 'many' }).boundingBox())!;
  expect(Math.abs(note.x + note.width / 2 - words.cx)).toBeLessThan(2);
  expect(note.y).toBeGreaterThanOrEqual(words.y + words.h - 1);
  expect(note.y).toBeLessThan(words.y + words.h + 12);
  // nothing drawn round the words
  expect(await page.locator('svg.marks g.note .line').evaluate((l) => getComputedStyle(l).stroke)).toMatch(/transparent|rgba\(0, 0, 0, 0\)/);
  // a click on the words' edge puts the caret there; the note selects it
  await page.mouse.click(words.cx, words.y + 1);
  expect(await ed(page, (e) => [e.mode, e.styling])).toEqual(['text', null]);
  await page.locator('.dlabel[data-id]', { hasText: 'many' }).click();
  expect(await ed(page, (e) => [e.mode, e.styling === e.doc.marks[0].id])).toEqual(['style', true]);
});

test('a note with no shape left empty goes away, and going through the shapes skips it for a shape with no note', async ({ page }) => {
  await page.keyboard.press('Control+Shift+ArrowLeft');
  await command(page, 'note');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  expect(await ed(page, (e) => [e.mode, e.doc.marks.length])).toEqual(['text', 0]);
  await page.keyboard.press('Control+Shift+ArrowLeft');
  await command(page, 'box');
  const kinds: string[] = [];
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('t');
    kinds.push(await ed(page, (e) => e.doc.marks[0].kind));
  }
  expect(kinds).not.toContain('note');
  expect(kinds[kinds.length - 1]).toBe('box');
  // with a note, it's one of them
  await page.keyboard.press('l');
  await type(page, 'these');
  await page.keyboard.press('Enter');
  for (let i = 0; i < 8; i++) await page.keyboard.press('t');
  expect(await ed(page, (e) => e.doc.marks[0].kind)).toBe('note');
});
