// Notes on drawings never sit on the text, on each other, or under an arrow's tip: checked
// on the welcome note (which has every kind of drawing) in each theme, at two widths, and
// laid out for paper.
import { test, expect, open, ed, text } from './helpers';
import type { Page } from '@playwright/test';

type Hit = { what: string; a: string; b: string; area: number };

/** Everything that overlaps, as found on the page now. */
function collisions(page: Page): Promise<Hit[]> {
  return page.evaluate(() => {
    const nx = (window as any).__nx;
    const e = nx.ed;
    type R = { x: number; y: number; w: number; h: number };
    const R = (r: DOMRect): R => ({ x: r.left, y: r.top, w: r.width, h: r.height });
    const overlap = (a: R, b: R) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    const shrink = (r: R, d: number): R => ({ x: r.x + d, y: r.y + d, w: r.w - 2 * d, h: r.h - 2 * d });
    const labels = [...document.querySelectorAll<HTMLElement>('.dlabel')]
      .filter((l) => l.offsetParent && l.textContent?.trim())
      .map((l) => ({ text: l.textContent!.trim(), r: shrink(R(l.getBoundingClientRect()), 1) }));
    // the text's ink: each character, and each formula's glyphs (not its box's padding)
    const ink = [
      ...[...document.querySelectorAll<HTMLElement>('.page .block .ch')]
        .filter((c) => c.offsetParent && c.textContent!.trim())
        .map((c) => {
          // a character's box, trimmed to its glyph height (the line's spacing is not ink)
          const r = R(c.getBoundingClientRect());
          const pad = r.h * 0.18;
          return { text: c.textContent!, r: { x: r.x, y: r.y + pad, w: r.w, h: r.h - 2 * pad } };
        }),
      ...[...document.querySelectorAll<HTMLElement>('.page .block .math .katex-html .base')].map((m) => ({ text: '$' + (m.textContent ?? '').slice(0, 12) + '$', r: R(m.getBoundingClientRect()) })),
    ];
    const hits: Hit[] = [];
    for (const l of labels) {
      for (const c of ink) {
        const a = overlap(l.r, c.r);
        if (a > 4) hits.push({ what: 'note on text', a: l.text, b: c.text, area: Math.round(a) });
      }
    }
    for (let i = 0; i < labels.length; i++)
      for (let j = i + 1; j < labels.length; j++) {
        const a = overlap(labels[i].r, labels[j].r);
        if (a > 0) hits.push({ what: 'note on note', a: labels[i].text, b: labels[j].text, area: Math.round(a) });
      }
    const origin = e.page.getBoundingClientRect();
    for (const ar of e.doc.arrows) {
      const g = e.arrowGeos[ar.id];
      if (!g) continue;
      const tip = { x: g.p2.x + origin.left, y: g.p2.y + origin.top };
      for (const l of labels) {
        const r = shrink(l.r, -3);
        if (tip.x > r.x && tip.x < r.x + r.w && tip.y > r.y && tip.y < r.y + r.h) hits.push({ what: 'arrow tip on note', a: ar.label || 'arrow', b: l.text, area: 0 });
      }
      // the curve itself, through another drawing's note
      const path = document.querySelector<SVGPathElement>(`svg.arrows g.arrow[data-id="${ar.id}"] path:not(.hit):not(.leader):not(.box)`);
      const m = path?.getScreenCTM();
      if (!path || !m) continue;
      const len = path.getTotalLength();
      for (const l of labels) {
        if (l.text === ar.label) continue;
        for (let k = 0; k <= 40; k++) {
          const p = path.getPointAtLength((len * k) / 40);
          const x = m.a * p.x + m.c * p.y + m.e, y = m.b * p.x + m.d * p.y + m.f;
          if (x > l.r.x && x < l.r.x + l.r.w && y > l.r.y && y < l.r.y + l.r.h) {
            hits.push({ what: 'arrow through note', a: ar.label || 'arrow', b: l.text, area: 0 });
            break;
          }
        }
      }
    }
    return hits;
  });
}

/** Let the notes settle (they are placed over a few passes). */
async function settle(page: Page) {
  await page.evaluate(() => ((window as any).__nx.ed.pageLayout.cullScreens = Infinity));
  await page.evaluate(() => (window as any).__nx.ed.pageLayout.relayoutAll());
  await page.waitForTimeout(700);
}

for (const theme of ['midnight', 'paper', 'phosphor']) {
  for (const width of [1100, 760]) {
    test(`welcome note, ${theme}, ${width}px wide: notes clear of text and of each other`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, '', { welcome: true });
      await page.evaluate((theme) => (window as any).__nx.ed.updateConfig({ theme }), theme);
      await settle(page);
      expect(await page.locator('.dlabel:visible').count()).toBeGreaterThan(4);
      expect(await collisions(page)).toEqual([]);
    });
  }
  test(`welcome note laid out for paper in ${theme}: notes clear of text and of each other`, async ({ page }) => {
    await open(page, '', { welcome: true });
    await page.evaluate((theme) => (window as any).__nx.ed.updateConfig({ pdf: { theme, paper: 'A4' } }), theme);
    await page.evaluate(() => (window as any).__nx.ed.paper.beginPrint());
    expect(await collisions(page)).toEqual([]);
    await page.evaluate(() => (window as any).__nx.ed.paper.endPrint());
  });
}

test('on a touch screen the welcome note tells of taps and the toolbar, not keys, its drawings all there', async ({ page }) => {
  await open(page, '&touch', { welcome: true });
  const all = await text(page);
  expect(all).not.toMatch(/\bF1\b|Ctrl\+|Alt\+|right-click|\b[Cc]lick\b|\bTab\b|\bEsc\b/);
  const B = String.fromCharCode(92);
  expect(all).toContain(`choose ${B}arrow in ${B} commands in the toolbar, then tap where it starts and where it ends`);
  expect(all).toContain('tap anywhere');
  // (the ones further down too, which aren't laid out till they're scrolled to)
  await ed(page, (e) => ((e.pageLayout.cullScreens = Infinity), e.pageLayout.relayoutAll()));
  const counts = await ed(page, (e) => ({ arrows: e.doc.arrows.length, marks: e.doc.marks.length, drawnArrows: Object.keys(e.arrowGeos).length, drawnMarks: Object.keys(e.markGeos).length }));
  expect(counts.drawnMarks).toBe(counts.marks);
  expect(counts.drawnArrows).toBe(counts.arrows);
});

test('with a mouse the welcome note tells of keys', async ({ page }) => {
  await open(page, '', { welcome: true });
  const all = await text(page);
  expect(all).toContain('Press F1 at any time');
  expect(all).toContain('hold Alt and drag');
});


test('every drawing in the welcome note is drawn', async ({ page }) => {
  await open(page, '', { welcome: true });
  await settle(page);
  const counts = await ed(page, (e) => ({ arrows: e.doc.arrows.length, marks: e.doc.marks.length, drawnArrows: Object.keys(e.arrowGeos).length, drawnMarks: Object.keys(e.markGeos).length }));
  expect(counts.drawnArrows).toBe(counts.arrows);
  expect(counts.drawnMarks).toBe(counts.marks);
  // every kind of shape is shown off
  const kinds = await ed(page, (e) => [...new Set(e.doc.marks.map((m: any) => m.kind))].sort());
  expect(kinds).toEqual(['box', 'brace', 'circle', 'highlight', 'note', 'rightbrace', 'strike', 'underline']);
  await expect(page.locator('.nx-err')).toHaveCount(0);
  await expect(page.locator('.math .katex-error')).toHaveCount(0);
  // (its commutative diagram read as one, not as an array)
  expect(await ed(page, (e) => e.doc.blocks.some((b: any) => b.items.some((i: any) => i.t === 'm' && i.root.some((n: any) => n.name === 'cd'))))).toBe(true);
});

test('after a long paste, the caret is drawn where it is, once what was pasted is all drawn', async ({ page }) => {
  await open(page, '', { welcome: true });
  // the whole welcome note copied, and pasted at its end
  const all = await page.evaluate(() => {
    const e = (window as any).__nx.ed;
    e.selectAll();
    let t = '';
    e.clipboard.copy({ clipboardData: { setData: (k: string, v: string) => void (k === 'text/plain' && (t = v)) }, preventDefault() {} }, false);
    return t;
  });
  expect(all.length).toBeGreaterThan(2000);
  await page.keyboard.press('Control+End');
  await page.evaluate((t) => (window as any).__nx.ed.clipboard.paste({ clipboardData: { getData: (k: string) => (k === 'text/plain' ? t : ''), types: ['text/plain'], files: [] }, preventDefault() {} }), all);
  // (the caret glides to where it goes; then it's on the character before it)
  const off = () =>
    page.evaluate(() => {
      const e = (window as any).__nx.ed;
      const c = document.querySelector('.caret')!.getBoundingClientRect();
      const prev = e.doc.blocks[e.b].items[e.o - 1];
      const r = document.querySelector(`[data-nx="${prev.id}"]`)!.getBoundingClientRect();
      return Math.round(Math.abs(c.top - r.top) + Math.abs(c.left - r.right));
    });
  await expect.poll(off, { timeout: 3000 }).toBeLessThan(6);
});

test("notes moved by typing are placed properly once typing pauses, and then the page is left alone, however long measuring it takes", async ({ page }) => {
  await open(page, '', { welcome: true });
  await settle(page);
  await ed(page, (e) => {
    const w = window as any;
    w.layouts = 0;
    const layout = e.pageLayout.layout.bind(e.pageLayout);
    e.pageLayout.layout = () => (w.layouts++, layout());
    // measuring the page before its notes are placed, as slow as in a long note (it once
    // used up the time for placing them, every time: they were never placed properly, and
    // the page was laid out again and again for good)
    const near = e.pageLayout.nearScreen.bind(e.pageLayout);
    e.pageLayout.nearScreen = (o: DOMRect) => {
      const t = performance.now();
      while (performance.now() - t < 15);
      return near(o);
    };
    // the caret at the start of a paragraph with notes on it
    const noted = new Set(e.doc.marks.filter((m: any) => m.label).flatMap((m: any) => m.at));
    e.b = e.doc.blocks.findIndex((b: any) => b.items.some((it: any) => noted.has(it.id)));
    e.o = 0;
    e.anchor = null;
    e.touch();
  });
  await page.keyboard.type('ab');
  await page.waitForTimeout(1500);
  const n = await page.evaluate(() => (window as any).layouts);
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window as any).layouts)).toBe(n);
});

test('enter in a line with notes under it makes room for them at once, not some and none by turns till it gives up', async ({ page }) => {
  await open(page, '', { welcome: true });
  // a line with a note under it that would run into the heading under the line
  await page.evaluate(() =>
    (window as any).__nx.load([
      { title: 'first', parts: ['some words to put a note under, here'], marks: [{ kind: 'brace', at: { words: [1, 3] }, label: 'a note under these words' }] },
      { title: 'a heading right under it, wide enough to be in the way', parts: ['more'], marks: [] },
    ]),
  );
  await settle(page);
  // the caret just after the first character of the line with room made under it
  const found = await ed(page, (e) => {
    const id = Object.keys(e.spacers).find((k) => e.spacers[k].below > 0);
    if (!id) return false;
    e.b = e.doc.blocks.findIndex((b: any) => b.items.some((it: any) => it.id === id));
    e.o = 1;
    e.anchor = null;
    e.touch();
    return true;
  });
  expect(found).toBe(true);
  await page.waitForTimeout(500);
  // each change of the spacers on the page (and spacers added or taken away)
  await page.evaluate(() => {
    const w = window as any;
    w.roomChanges = 0;
    new MutationObserver((ms) => {
      if (ms.some((m) => (m.target as Element).matches?.('.nx-sp') || [...m.addedNodes, ...m.removedNodes].some((n) => (n as Element).matches?.('.nx-sp:not(.nx-probe)')))) w.roomChanges++;
    }).observe(document.querySelector('.page')!, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
  });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1000);
  const n = await page.evaluate(() => (window as any).roomChanges);
  expect(n).toBeLessThan(3);
  // and it's the room the line needs: laid out afresh, nothing changes
  await ed(page, (e) => e.pageLayout.relayoutAll());
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as any).roomChanges)).toBe(n);
});

test('room made under a line, or taken away, leaves a formula later in the line as it was (not typeset again)', async ({ page }) => {
  await open(page, '', { welcome: true });
  const note = { kind: 'brace', at: { words: [1, 3] }, label: 'a note under these words' };
  await page.evaluate(
    (note) =>
      (window as any).__nx.load([
        { title: 'first', parts: ['some words to put a note under, then ', { tex: 'x^2+1' }, ' and more'], marks: [note] },
        { title: 'a heading right under it, wide enough to be in the way', parts: ['more'], marks: [] },
      ]),
    note,
  );
  await settle(page);
  const roomUnder = () => ed(page, (e) => Object.values(e.spacers).some((s: any) => s.below > 0));
  const kept = () => page.evaluate(() => (document.querySelector('.page .math[data-nx]') as any)?.__kept === true);
  expect(await roomUnder()).toBe(true);
  await page.evaluate(() => ((document.querySelector('.page .math[data-nx]') as any).__kept = true));
  // (room is made after the last character the note is under: before the formula)
  // the note taken away: no room under the line, and the formula's the same element
  await ed(page, (e) => {
    (window as any).marks = e.doc.marks;
    e.doc.marks = [];
    e.touch();
  });
  await settle(page);
  expect(await roomUnder()).toBe(false);
  expect(await kept()).toBe(true);
  // and put back: room again, the formula still the same
  await ed(page, (e) => {
    e.doc.marks = (window as any).marks;
    e.touch();
  });
  await settle(page);
  expect(await roomUnder()).toBe(true);
  expect(await kept()).toBe(true);
});

test('a heading’s #s and its fold mark never overlap, the window wide or narrow; with room, the #s hang in the margin', async ({ page }) => {
  await open(page, '', { welcome: true });
  await page.keyboard.press('Control+n');
  // (the new note's setup: Enter takes the preset chosen)
  await page.keyboard.press('Enter');
  await page.keyboard.type('# Compactness');
  await page.keyboard.press('Enter');
  await page.keyboard.type('A set is compact when every open cover has a finite subcover.');
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('End');
  const seen = () =>
    page.evaluate(() => {
      const h = document.querySelector('.block.h1')!, mark = h.querySelector('.foldbtn')!.getBoundingClientRect();
      const hash = [...h.querySelectorAll('.ch')].find((c) => c.textContent === '#')!.getBoundingClientRect();
      const word = [...h.querySelectorAll('.ch')].find((c) => c.textContent === 'C')!.getBoundingClientRect();
      const body = document.querySelectorAll('.block')[1].querySelector('.ch')!.getBoundingClientRect();
      // (the mark itself is drawn in the middle of its box)
      const glyph = { left: mark.left + mark.width / 2 - 5, right: mark.left + mark.width / 2 + 5 };
      return { glyph, hash: { left: hash.left, right: hash.right }, word: word.left, body: body.left };
    });
  for (const w of [1100, 960, 900, 860, 820, 760, 640, 480]) {
    await page.setViewportSize({ width: w, height: 400 });
    await page.waitForTimeout(150);
    const s = await seen();
    expect(s.glyph.left, `${w}px: the mark on screen`).toBeGreaterThanOrEqual(0);
    expect(s.glyph.right <= s.hash.left || s.glyph.left >= s.hash.right, `${w}px: the mark clear of the #`).toBe(true);
    expect(s.hash.left, `${w}px: the # on screen`).toBeGreaterThanOrEqual(0);
    // (hanging: the heading's words where the text's are; not: moved along for the #, all of it)
    if (w >= 1100) expect(Math.abs(s.word - s.body), `${w}px: the #s hang`).toBeLessThan(2);
    else if (Math.abs(s.word - s.body) >= 2) expect(s.hash.left - s.body, `${w}px: the # at the line's start`).toBeGreaterThan(-2);
  }
});

test('a formula in a heading stays as it was when a click in the heading shows its #s, and one in an indented paragraph isn’t moved along by the indent', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Control+n');
  await page.keyboard.press('Enter');
  await ed(page, (e) => e.setNoteSetting('page.indent', true));
  await page.keyboard.type('# Limits of $f(x)$ at infinity\nFirst $f(x)$ here.\nThen $f(x)$ again.');
  // each formula's box, how far in its glyphs start, and the right of the space before it
  const formulas = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.page .block')].map((b) => {
        const m = b.querySelector('.math')!, box = m.getBoundingClientRect(), glyphs = m.querySelector('.katex')!.getBoundingClientRect();
        return { left: box.left, width: box.width, inset: glyphs.left - box.left, space: m.previousElementSibling!.getBoundingClientRect().right };
      }),
    );
  const [h, first, then] = await formulas();
  // (the second paragraph is indented, its formula with it, not inside its box)
  expect(then.inset).toBeCloseTo(first.inset, 0);
  expect(then.width).toBeCloseTo(first.width, 0);
  expect(h.inset).toBeCloseTo(first.inset, 0);
  const box = (await page.locator('.block.h1').boundingBox())!;
  await page.mouse.click(box.x + box.width - 10, box.y + box.height / 2);
  await expect(page.locator('.block.h1.hang')).toHaveCount(1);
  const [shown] = await formulas();
  expect(shown.left).toBeCloseTo(h.left, 0);
  expect(shown.width).toBeCloseTo(h.width, 0);
  expect(shown.inset).toBeCloseTo(h.inset, 0);
  expect(shown.left + shown.inset).toBeGreaterThanOrEqual(shown.space);
});

/** The last `n` words before the caret get a shape of `kind` and a note saying `text`. */
async function noteOn(page: Page, kind: string, n: number, text: string) {
  for (let i = 0; i < n; i++) await page.keyboard.press('Control+Shift+ArrowLeft');
  await page.keyboard.type(String.fromCharCode(92) + kind);
  await page.keyboard.press('Enter');
  await page.keyboard.press('l');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
}

/** How far each note runs into a box (a theorem's, a code block) it isn't in, or out of the one it's in. */
function intoBoxes(page: Page) {
  return ed(page, (e) => {
    const out: string[] = [];
    for (const l of document.querySelectorAll<HTMLElement>('.dlabel[data-id]')) {
      const n = l.getBoundingClientRect();
      const m = e.doc.marks.find((x: any) => x.id === l.dataset.id);
      const home = document.querySelector(`[data-nx="${m.at[0]}"]`)?.closest('.block');
      for (const b of document.querySelectorAll('.page .block.boxed, .page .block.code, .page .block.fence')) {
        const r = b.getBoundingClientRect();
        const by = b === home
          ? Math.max(0, n.bottom - r.bottom, r.top - n.top)
          : n.right > r.left && n.left < r.right ? Math.max(0, Math.min(n.bottom, r.bottom) - Math.max(n.top, r.top)) : 0;
        if (by > 0.5) out.push(`“${m.label}” ${b === home ? 'out of' : 'into'} ${b.className.match(/boxed|code|fence/)![0]} by ${by.toFixed(1)}px`);
      }
    }
    return out;
  });
}

test('a note keeps off a box next to its line where the box’s text doesn’t reach, and one in a box stays inside it', async ({ page }) => {
  await open(page);
  // a note under a line with a theorem right under it (its text short, clear of the note)
  await page.keyboard.type('some words to put a note under here and then more');
  await noteOn(page, 'brace', 3, 'a long note under these words here');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Theorem. Let x be real.');
  // a note over a line with the theorem's band over it, past its text
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('more words here and then a note over the last');
  await noteOn(page, 'circle', 1, 'a note over it');
  // a note under a definition's last line, and a code block under a note
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Def. some words to put a note under');
  await noteOn(page, 'brace', 3, 'a note in the box');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('words to put another note under here and then');
  await noteOn(page, 'brace', 3, 'a long note over the code under it');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('```');
  await page.keyboard.press('Enter');
  await page.keyboard.type('x = 1');
  await settle(page);
  expect(await ed(page, (e) => e.doc.marks.length)).toBe(4);
  expect(await intoBoxes(page)).toEqual([]);
});

// A note under its words makes room under their line. A circle's note over its word, or an
// arrow's over its curve, makes room over theirs: picking that one up moves its own line, and
// its drawing with it.
for (const { where, kind, words, side } of [
  { where: 'under its words', kind: 'note', words: [1, 3], side: 'below' },
  { where: 'over its word', kind: 'circle', words: [23, 23], side: 'above' },
  { where: 'on an arrow', kind: 'arrow', words: [23, 26], side: 'above' },
] as const) {
  test(`a note ${where} dragged over the text leaves the lines where they are, and stays under the pointer; the room made for it before goes once it’s picked up`, async ({ page }) => {
    await open(page, '', { welcome: true });
    await page.evaluate(({ kind, words }) => {
      const nx = (window as any).__nx;
      nx.load([
        {
          title: 'first',
          parts: ['some words to put a note under, then a long run of text that goes on for a few lines, so there are lines above and below the note to drag it over, and they all stay where they are as it goes past them'],
          marks: [{ kind: kind === 'arrow' ? 'box' : kind, at: { words }, label: 'a note on these words, long enough to wrap' }],
        },
        { title: 'a heading under it', parts: ['and a paragraph under the heading'], marks: [] },
      ]);
      if (kind !== 'arrow') return;
      // (from the first word to the last)
      const m = nx.ed.doc.marks.pop();
      nx.ed.doc.arrows.push({ id: m.id, from: [m.at[0]], to: [m.at.at(-1)], bend: 0.3, head: 'end', dash: false, boxed: false, label: m.label });
      nx.ed.touch();
    }, { kind, words: [...words] });
    await settle(page);
    // the room made on the lines, all told (some of it may be the shape's own)
    const room = () => ed(page, (e) => Object.values(e.spacers).reduce((n: number, s: any) => n + (s.below ?? 0) + (s.above ?? 0), 0) as number);
    const made = await room();
    // (on the side the note's on)
    expect(await ed(page, (e) => Object.values(e.spacers).flatMap((s: any) => Object.keys(s).filter((k) => s[k] > 0)))).toContain(side);
    // the top of each character on the page
    const tops = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.page .block .ch')].map((c) => Math.round(c.getBoundingClientRect().top)));
    const note = page.locator('.dlabel[data-id]').first();
    const centre = async () => {
      const b = (await note.boundingBox())!;
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    const start = await centre();
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    // (one move, then none: the note stays under the pointer as its line closes up)
    await page.mouse.move(start.x + 10, start.y + 2);
    await page.waitForTimeout(500);
    // picked up: placed by hand, so the line has no room made for it any more
    const left = await room();
    expect(left).toBeLessThan(made);
    if (kind === 'note') expect(left).toBe(0);
    const before = await tops();
    let c = await centre();
    expect(Math.abs(c.x - (start.x + 10))).toBeLessThan(2);
    expect(Math.abs(c.y - (start.y + 2))).toBeLessThan(2);
    // over the lines below, the heading, then the lines above
    for (const [dx, dy] of [[30, 20], [60, 45], [90, 70], [40, -10], [20, -30], [-20, -55]]) {
      await page.mouse.move(start.x + dx, start.y + dy, { steps: 4 });
      await page.waitForTimeout(250);
      expect(await tops()).toEqual(before);
      c = await centre();
      expect(Math.abs(c.x - (start.x + dx))).toBeLessThan(2);
      expect(Math.abs(c.y - (start.y + dy))).toBeLessThan(2);
    }
    await page.mouse.up();
    await page.waitForTimeout(500);
    expect(await tops()).toEqual(before);
    expect(await room()).toBe(left);
    expect(await ed(page, (e) => !![...e.doc.marks, ...e.doc.arrows][0].note)).toBe(true);
    // put back where notes go by themselves (alt+0): the room made for it again
    await ed(page, (e) => {
      delete [...e.doc.marks, ...e.doc.arrows][0].note;
      e.touch();
    });
    await settle(page);
    expect(await room()).toBe(made);
  });
}

for (const kind of ['note', 'arrow'] as const) {
  test(`a note moved by hand makes room in the text once alt+r (or the bar) says so: dragged then, the lines hold still till it’s let go, then make room where it is (${kind === 'note' ? 'a note with no shape' : 'an arrow’s note'})`, async ({ page }) => {
    await open(page, '', { welcome: true });
    await page.evaluate((kind) => {
      const nx = (window as any).__nx;
      nx.load([
        {
          title: 'first',
          parts: ['some words to put a note under, then a long run of text that goes on for a few lines, so there are lines under the note for it to be dragged onto. '.repeat(4)],
          marks: [{ kind: 'note', at: { words: [1, 3] }, label: 'a note on these words, long enough to wrap' }],
        },
      ]);
      if (kind !== 'arrow') return;
      // (from the first word to the last)
      const m = nx.ed.doc.marks.pop();
      nx.ed.doc.arrows.push({ id: m.id, from: [m.at[0]], to: [m.at.at(-1)], bend: 0.3, head: 'end', dash: false, boxed: false, label: m.label });
      nx.ed.touch();
    }, kind);
    await settle(page);
    const room = () => ed(page, (e) => Object.values(e.spacers).reduce((n: number, s: any) => n + (s.below ?? 0) + (s.above ?? 0), 0) as number);
    const tops = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.page .block .ch')].map((c) => Math.round(c.getBoundingClientRect().top)));
    // the characters the note is on (each trimmed to its glyph's height)
    const onText = () =>
      page.evaluate(() => {
        const n = document.querySelector('.dlabel[data-id]')!.getBoundingClientRect();
        return [...document.querySelectorAll<HTMLElement>('.page .block .ch')].filter((c) => {
          const r = c.getBoundingClientRect(), pad = r.height * 0.18;
          const w = Math.min(r.right, n.right) - Math.max(r.left, n.left), h = Math.min(r.bottom - pad, n.bottom) - Math.max(r.top + pad, n.top);
          return c.textContent!.trim() && w > 2 && h > 2;
        }).length;
      });
    const note = page.locator('.dlabel[data-id]').first();
    const centre = async () => {
      const b = (await note.boundingBox())!;
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    // the middle of the paragraph's `n`th line (from 0)
    const line = (n: number) =>
      page.evaluate((n) => {
        const ys = [...new Set([...document.querySelectorAll<HTMLElement>('.page .block:not(.h3) .ch')].map((c) => Math.round(c.getBoundingClientRect().top + c.getBoundingClientRect().height / 2)))];
        return ys.sort((a, b) => a - b)[n];
      }, n);
    // the note picked up, then dragged to where `to` says (asked once it's picked up), `during` checked on the way
    const drag = async (to: (c: { x: number; y: number }) => Promise<{ x: number; y: number }>, during?: () => Promise<void>) => {
      const c = await centre();
      await page.mouse.move(c.x, c.y);
      await page.mouse.down();
      await page.mouse.move(c.x + 6, c.y + 2, { steps: 2 });
      await page.waitForTimeout(300);
      await during?.();
      const t = await to(await centre());
      await page.mouse.move(t.x, t.y, { steps: 4 });
      await page.waitForTimeout(300);
      await during?.();
      await page.mouse.up();
      await page.waitForTimeout(500);
    };
    // moved onto the line under it: over the text, no room made
    await drag(async (c) => ({ x: c.x + 20, y: await line(1) }));
    expect(await room()).toBe(0);
    expect(await onText()).toBeGreaterThan(0);
    const over = await tops();
    // alt+r: the lines move apart for it, and it's on no text
    await page.keyboard.press('Alt+r');
    expect(await ed(page, (e) => [...e.doc.marks, ...e.doc.arrows][0].note.room)).toBe(true);
    await settle(page);
    expect(await room()).toBeGreaterThan(0);
    expect(await onText()).toBe(0);
    expect(await tops()).not.toEqual(over);
    await expect(page.locator('.dbar button[aria-label="room in the text for the note"]')).toHaveAttribute('aria-pressed', 'true');
    // dragged further down: the text holds still as it goes, then makes room where it's let go
    const held = await tops();
    await drag(async (c) => ({ x: c.x + 10, y: c.y + 25 }), async () => expect(await tops()).toEqual(held));
    await settle(page);
    expect(await ed(page, (e) => [...e.doc.marks, ...e.doc.arrows][0].note.room)).toBe(true);
    expect(await onText()).toBe(0);
    expect(await tops()).not.toEqual(held);
    // the bar's button lays it over the text again
    await page.locator('.dbar button[aria-label="room in the text for the note"]').click();
    expect(await ed(page, (e) => [...e.doc.marks, ...e.doc.arrows][0].note.room)).toBeUndefined();
    await settle(page);
    expect(await room()).toBe(0);
    expect(await onText()).toBeGreaterThan(0);
  });
}

test('a theme with another font has the text measured again for notes to keep clear of, though its lines keep their size', async ({ page }) => {
  await open(page, '', { welcome: true });
  // each paragraph's ink as kept, and as the page shows it now
  const stale = () =>
    page.evaluate(() => {
      const e = (window as any).__nx.ed;
      return e.withFrame(() =>
        [...document.querySelectorAll<HTMLElement>('.page > .block')].slice(0, 40).filter((el) => {
          const kept = e.blockInk(el).map((q: any) => Math.round(q.x + q.w)).sort().join();
          e.frame.ink.delete(el);
          e.inkCache.delete(el);
          return kept !== e.blockInk(el).map((q: any) => Math.round(q.x + q.w)).sort().join();
        }).length,
      );
    });
  await page.evaluate(() => (window as any).__nx.ed.withFrame(() => document.querySelectorAll('.page > .block').forEach((el) => (window as any).__nx.ed.blockInk(el))));
  await page.evaluate(() => (window as any).__nx.ed.updateConfig({ theme: 'phosphor' }));
  await page.waitForTimeout(300);
  expect(await stale()).toBe(0);
});
