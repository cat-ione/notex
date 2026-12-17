// Exercises: hints and solutions, and study mode hiding them.
import { test, expect, open, fresh, type, ed, until } from './helpers';
import type { Page } from '@playwright/test';

const B = String.fromCharCode(92);

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

/** Run a text command from the palette. */
async function command(page: Page, name: string) {
  await type(page, B + name);
  await page.keyboard.press('Enter');
}
const boxes = (page: Page): Promise<(string | null)[]> => ed(page, (e) => e.doc.blocks.map((b: any) => b.box?.k ?? null));

/** A problem with a hint and a solution of two lines (each typed on a new line of the box before), and a line after them. */
async function exercise(page: Page) {
  await type(page, 'Problem. Add 1 to 10.\nHint. Pair them up.\nSolution. It is 55.\nTen pairs of 11, halved.\n\nafter');
}

test('Hint. and Solution. typed on a new line of a problem start its hint and its solution, boxes of their own', async ({ page }) => {
  await exercise(page);
  expect(await boxes(page)).toEqual(['problem', 'hint', 'solution', 'solution', null]);
  await expect(page.locator('.boxhead')).toHaveText(['Problem 1.', 'Hint.', 'Solution.']);
  // (only in a problem: in a theorem, a line that starts so is a line of it)
  await type(page, '\nTheorem. Big.\nSolution. no');
  expect((await boxes(page)).slice(-2)).toEqual(['theorem', 'theorem']);
});

test('\\study hides hints and solutions behind a button that shows them; the caret goes past them, and \\study again shows them all', async ({ page }) => {
  await exercise(page);
  await command(page, 'study');
  expect(await ed(page, (e) => e.doc.settings)).toEqual({ study: true });
  const reveal = page.locator('.reveal');
  await expect(reveal).toHaveText(['show', 'show']);
  await expect(page.locator('.block.unseen')).toHaveCount(3);
  // (their names stay, their lines don't)
  await expect(page.locator('.boxhead')).toHaveText(['Problem 1.', 'Hint.', 'Solution.']);
  await expect(page.locator('.block.unseen .ch').first()).toBeHidden();
  await expect(page.locator('.block.unseen').last()).toBeHidden();
  // ↑ from the line after goes past them to the problem, ↓ back
  await page.keyboard.press('ArrowUp');
  expect(await ed(page, (e) => e.b)).toBe(0);
  await page.keyboard.press('ArrowDown');
  expect(await ed(page, (e) => e.b)).toBe(4);
  // the solution shown: ↑ goes into it; hidden again, past it
  await reveal.nth(1).click();
  await expect(reveal).toHaveText(['show', 'hide']);
  await expect(page.locator('.block.unseen')).toHaveCount(1);
  await page.keyboard.press('ArrowUp');
  expect(await ed(page, (e) => e.b)).toBe(3);
  await reveal.nth(1).click();
  await expect(page.locator('.block.unseen')).toHaveCount(3);
  expect(await ed(page, (e) => e.b)).toBe(0);
  // on paper (a PDF), what's hidden is left out, and so are the buttons
  await page.evaluate(() => document.documentElement.classList.add('nx-print'));
  await expect(page.locator('.block.unseen').first()).toBeHidden();
  await expect(reveal.first()).toBeHidden();
  await page.evaluate(() => document.documentElement.classList.remove('nx-print'));
  // off again: all shown, no buttons
  await page.keyboard.press('Control+End');
  await command(page, 'study');
  await expect(reveal).toHaveCount(0);
  await expect(page.locator('.block.unseen')).toHaveCount(0);
  expect(await ed(page, (e) => e.doc.settings)).toBeUndefined();
});

test('a hidden hint hides its formulas with its words, on its first line as on the rest', async ({ page }) => {
  await type(page, 'Problem. Add 1 to 10.\nHint. Pair $n$ with $11-n$.\nThere are $5$ pairs.\n\nafter');
  expect(await boxes(page)).toEqual(['problem', 'hint', 'hint', null]);
  const math = page.locator('.block[data-box="hint"] .math');
  await expect(math).toHaveCount(3);
  await command(page, 'study');
  await expect(page.locator('.boxhead')).toHaveText(['Problem 1.', 'Hint.']);
  for (const m of await math.all()) await expect(m).toBeHidden();
  // (shown again, they're all back)
  await page.locator('.reveal').click();
  for (const m of await math.all()) await expect(m).toBeVisible();
});

/** A long note with a problem and its hint far down it, in study mode, the caret at the top and the hint's button scrolled to. */
async function farDown(page: Page) {
  await type(page, 'top\n' + 'line\n'.repeat(60) + 'Problem. Add 1 to 10.\nHint. Pair them up.\n\n' + 'after\n'.repeat(40));
  await command(page, 'study');
  await page.keyboard.press('Control+Home');
  // (an action keeps the caret in view for a moment after it: scrolled away once that's over)
  await page.waitForTimeout(400);
  const reveal = page.locator('.reveal');
  await reveal.scrollIntoViewIfNeeded();
  expect(await page.locator('.scroller').evaluate((e) => e.scrollTop)).toBeGreaterThan(1000);
  // (where the button is on the screen: the page may scroll by the toolbar's height as the
  // toolbar fades or comes back with the mouse, but what's on it stays where it is)
  const at = async () => (await reveal.boundingBox())!.y;
  const y = await at();
  return { reveal, stays: async () => expect(Math.abs((await at()) - y)).toBeLessThan(1) };
}

test('show and hide on a hint far down the note leave the view where it is, the caret out of sight above', async ({ page }) => {
  const { reveal, stays } = await farDown(page);
  for (const now of ['hide', 'show']) {
    await reveal.click();
    await expect(reveal).toHaveText(now);
    await page.waitForTimeout(400);
    await stays();
  }
  expect(await ed(page, (e) => [e.b, e.o])).toEqual([0, 0]);
});

test('a finger tapping a hint’s button shows it, as a click does, while a pen draws', async ({ page }) => {
  const { reveal, stays } = await farDown(page);
  // (a pen used here: fingers scroll the page, a tap acting as a click)
  await ed(page, (e) => (e.sketch.penSeen = true));
  const b = (await reveal.boundingBox())!;
  await page.evaluate(([x, y]) => {
    for (const type of ['pointerdown', 'pointerup'])
      document.elementFromPoint(x, y)!.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 31, isPrimary: true, clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1, button: 0, bubbles: true, cancelable: true, composed: true }));
  }, [b.x + b.width / 2, b.y + b.height / 2]);
  await expect(reveal).toHaveText('hide');
  await page.waitForTimeout(400);
  await stays();
  expect(await ed(page, (e) => [e.b, e.o])).toEqual([0, 0]);
});

test('a search for words in a hidden solution shows it', async ({ page }) => {
  await exercise(page);
  await command(page, 'study');
  await page.keyboard.press('Control+f');
  // (in one go: typed a letter at a time, h finds the hint first, and shows it)
  await page.keyboard.insertText('halved');
  await page.keyboard.press('Enter');
  await expect(page.locator('.reveal')).toHaveText(['show', 'hide']);
  await expect(page.locator('.block.unseen')).toHaveCount(1);
});

test('hints and solutions go to LaTeX each in a switch, \\hintsfalse and \\solutionsfalse, that leaves them out', async ({ page }) => {
  await exercise(page);
  const tex: string = await page.evaluate(() => (window as any).__nx.tex());
  expect(tex).toContain(B + 'ifhints\n' + B + 'begin{hint}');
  expect(tex).toContain(B + 'newif' + B + 'ifsolutions');
});

test('alt+p pins a problem to the top of the screen while writing its solution far below it; a click on it goes back to it, and × unpins it', async ({ page }) => {
  await type(page, 'Problem. Add 1 to 10.\n\n' + Array.from({ length: 60 }, (_, i) => 'line ' + i).join('\n'));
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Alt+p');
  expect(await ed(page, (e) => e.doc.blocks[0].box)).toMatchObject({ k: 'problem', pin: true });
  // (the problem in view: no copy over it)
  const pinned = page.locator('.pinned');
  await expect(pinned).toHaveCount(0);
  // scrolled away with the wheel, the caret still in it: it stays at the top; scrolled back, the problem itself
  await page.mouse.move(400, 400);
  await expect(page.locator('.toolbar')).not.toHaveClass(/quiet/);
  // (once the caret is no longer followed after alt+p, as a person's wheel would come)
  await page.waitForTimeout(400);
  await page.mouse.wheel(0, 500);
  await expect(pinned).toBeVisible();
  expect(await ed(page, (e) => e.b)).toBe(0);
  await page.mouse.wheel(0, -1000);
  await expect(pinned).toHaveCount(0);
  // far below it: the problem at the top, as the page draws it, and nothing in it the page's own
  await page.keyboard.press('Control+End');
  await type(page, '\nSolution. Pair them up');
  await expect(pinned).toBeVisible();
  await expect(pinned.locator('.boxhead')).toHaveText('Problem 1.');
  await expect(pinned).toContainText('Add 1 to 10.');
  await expect(pinned.locator('[data-nx], [data-bid]')).toHaveCount(0);
  // (at the top of the pane's view, which moves up as the toolbar fades)
  await until(page, () => Math.abs(document.querySelector('.pinned')!.getBoundingClientRect().top - document.querySelector('.scroller')!.getBoundingClientRect().top) < 2);
  // the caret going up stays in view under it, not behind it
  for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowUp');
  await expect(pinned).toBeVisible();
  const caretTop = await ed(page, (e) => e.page.getBoundingClientRect().top + e.caret.r.y);
  expect(caretTop).toBeGreaterThanOrEqual((await pinned.boundingBox())!.y + (await pinned.boundingBox())!.height);
  // a click on it: back up to the problem (the caret left where it was)
  const b = await ed(page, (e) => e.b);
  // (the mouse moved: the toolbar back, and the copy under it)
  await page.mouse.move(300, 300);
  await expect(page.locator('.toolbar')).not.toHaveClass(/quiet/);
  await until(page, () => document.querySelector('.pinned')!.getBoundingClientRect().top >= document.querySelector('.toolbar')!.getBoundingClientRect().bottom);
  await pinned.click({ position: { x: 40, y: 10 } });
  await expect(pinned).toHaveCount(0);
  await expect(page.locator('.page .block.boxed').first()).toBeInViewport();
  expect(await ed(page, (e) => e.b)).toBe(b);
  // × unpins it
  await page.keyboard.press('Control+End');
  await expect(pinned).toBeVisible();
  await pinned.locator('.unpin').click();
  await expect(pinned).toHaveCount(0);
  expect(await ed(page, (e) => e.doc.blocks[0].box.pin)).toBeUndefined();
});


test('a pinned box stops at the top as it scrolls up, and at the bottom as it scrolls down: the copy shows just where the box is, each line where the page draws it (no gap above a display formula), on screen and on paper', async ({ page }) => {
  // (on paper, the box on the first sheet)
  const lines = (w: string) => Array.from({ length: 20 }, (_, i) => w + ' ' + i).join('\n');
  await type(page, lines('before') + '\n\nProblem. Add 1 to 10.');
  await page.keyboard.press('Alt+p');
  await type(page, '\nShow your work:\n$$x^2+1');
  await page.keyboard.press('Escape');
  await type(page, ' and check it\n\n' + lines('after'));
  expect(await ed(page, (e) => e.doc.blocks.filter((b: any) => b.box?.pin).length)).toBe(3);
  // (the mouse moved: the toolbar back, and the top of the view where it stays)
  await page.mouse.move(300, 300);
  await expect(page.locator('.toolbar')).not.toHaveClass(/quiet/);
  /** The note scrolled so the box is `d` in from the view's top or bottom edge: where the box's lines are then, and the copy's. */
  const boxAt = (edge: 'top' | 'bottom', d: number) =>
    page.evaluate(
      async ([edge, d]) => {
        const sc = document.querySelector('.scroller') as HTMLElement;
        const top = () => sc.getBoundingClientRect().top + (parseFloat(getComputedStyle(sc).paddingTop) || 0);
        const bottom = () => sc.getBoundingClientRect().top + sc.clientHeight;
        const box = () => [...sc.querySelectorAll('.page .block.boxed')].map((b) => b.getBoundingClientRect());
        const off = () => {
          const b = box();
          return edge === 'top' ? b[0].top - (top() + d) : b[b.length - 1].bottom - (bottom() - d);
        };
        // (again while the page still moves, as it's laid out on paper; the copy follows on the next frame)
        for (let k = 0; k < 10 && (k === 0 || Math.abs(off()) >= 1); k++) {
          sc.scrollTop += off();
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        }
        const at = (r: DOMRect) => ({ x: r.left, y: r.top, w: r.width, h: r.height, bottom: r.bottom });
        const pin = document.querySelector('.pinned');
        return { top: top(), bottom: bottom(), low: !!pin?.classList.contains('low'), box: box().map(at), copy: [...document.querySelectorAll('.pinned .block')].map((b) => at(b.getBoundingClientRect())) };
      },
      [edge, d] as const,
    );
  for (const paper of [false, true]) {
    if (paper) {
      await ed(page, (e) => (e.config.page.size = 'A4'));
      await until(page, () => document.querySelector('.scroller.paged'));
    }
    for (const edge of ['top', 'bottom'] as const) {
      // a little in from where the copy goes (6px in from the edge): the box itself
      expect((await boxAt(edge, 9)).copy).toHaveLength(0);
      // a little past it: the copy, just where the box was
      const at = await boxAt(edge, 3);
      expect(at.copy).toHaveLength(3);
      expect(at.low).toBe(edge === 'bottom');
      if (edge === 'top') expect(at.copy[0].y - at.top).toBeCloseTo(6, 1);
      else expect(at.bottom - at.copy[2].bottom).toBeCloseTo(6, 1);
      // each line where the page has it: as far across, as wide, as far down the box, as tall
      for (const [i, c] of at.copy.entries()) {
        const b = at.box[i];
        expect([c.x, c.w, c.y - at.copy[0].y, c.h].map((v) => v.toFixed(1))).toEqual([b.x, b.w, b.y - at.box[0].y, b.h].map((v) => v.toFixed(1)));
      }
      // and on out of view, it stays at that edge
      const far = await boxAt(edge, -300);
      expect([far.copy.length, far.low]).toEqual([3, edge === 'bottom']);
    }
  }
});

test('right-click on the pinned box: go back to it, or unpin it from where you are; alt+p outside a box unpins it too', async ({ page }) => {
  await type(page, 'Problem. Add 1 to 10.\n\n' + Array.from({ length: 60 }, (_, i) => 'line ' + i).join('\n'));
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Alt+p');
  await page.keyboard.press('Control+End');
  const pinned = page.locator('.pinned');
  await expect(pinned).toBeVisible();
  const opt = (s: string) => page.locator('.dmenu .opt', { hasText: s });
  /** A right-click on it, as a mouse comes to it: the toolbar back first, and the copy under it (the faded toolbar is over it till then). */
  const rightClick = async () => {
    await page.mouse.move(300, 300);
    await expect(page.locator('.toolbar')).not.toHaveClass(/quiet/);
    await until(page, () => document.querySelector('.pinned')!.getBoundingClientRect().top >= document.querySelector('.toolbar')!.getBoundingClientRect().bottom);
    await pinned.click({ button: 'right', position: { x: 60, y: 12 } });
  };
  // go to the box
  await rightClick();
  await expect(page.locator('.dmenu .opt')).toHaveCount(2);
  await opt('go to the box').click();
  await expect(pinned).toHaveCount(0);
  await expect(page.locator('.page .block.boxed').first()).toBeInViewport();
  // unpin it, the note staying where it is
  await page.keyboard.press('Control+End');
  await expect(pinned).toBeVisible();
  await rightClick();
  const scrolled = await page.locator('.scroller').evaluate((s) => s.scrollTop);
  await opt('unpin the box').click();
  await expect(pinned).toHaveCount(0);
  expect(await ed(page, (e) => e.doc.blocks[0].box.pin)).toBeUndefined();
  expect(Math.abs((await page.locator('.scroller').evaluate((s) => s.scrollTop)) - scrolled)).toBeLessThan(2);
  // pinned again: alt+p with the caret far below it, out of any box, unpins it
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Alt+p');
  await page.keyboard.press('Control+End');
  await expect(pinned).toBeVisible();
  await page.keyboard.press('Alt+p');
  await expect(pinned).toHaveCount(0);
  expect(await ed(page, (e) => e.doc.blocks[0].box.pin)).toBeUndefined();
});
