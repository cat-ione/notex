// Matrices (and cases, aligned): made at a size, typed cell by cell, clicked into (empty
// cells too), rows and columns added and taken away by the palette, the right-click menu
// and Backspace.
import { test, expect, open, fresh, type, formulas, ed, drag } from './helpers';
import type { Page } from '@playwright/test';

const B = String.fromCharCode(92);

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

/** A formula with a matrix in it, from the palette (`name`), the caret in its first cell. */
async function matrix(page: Page, name = 'pmatrix') {
  await type(page, 'M = $');
  await type(page, B + name);
  await page.keyboard.press('Enter');
}
const env = (rows: string[][]) => (String.raw`\begin{pmatrix}` + rows.map((r) => r.join(' & ')).join(String.raw` \\ `) + String.raw`\end{pmatrix}`).replace(/\s+/g, ' ');
const tex = async (page: Page) => (await formulas(page))[0].replace(/\s+/g, ' ');
/** Which cell the caret is in: [row, column]. */
const cell = (page: Page) =>
  ed(page, (e) => {
    const step = e.mc.path[e.mc.path.length - 1];
    const node = e.mathItem.root[e.mc.path[0].i];
    return step ? [Math.floor(step.s / node.cols), step.s % node.cols] : null;
  });

/** Where each empty box and each letter of the formula is on the page. */
const boxes = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.math [data-nx], .math [data-nxslot]')]
      .filter((el) => !el.querySelector('[data-nx], [data-nxslot]'))
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { t: el.textContent!.replace(/[​⁠]/g, ''), x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }),
  );

test('a new matrix: a click on any of its empty cells puts the caret in that cell', async ({ page }) => {
  await matrix(page);
  for (const [i, want] of [[3, [1, 1]], [1, [0, 1]], [2, [1, 0]], [0, [0, 0]]] as const) {
    const empties = (await boxes(page)).filter((b) => b.t === '□');
    expect(empties).toHaveLength(4);
    // (in reading order: the boxes are listed column by column by KaTeX, so sort them)
    empties.sort((a, b) => a.y - b.y || a.x - b.x);
    await page.mouse.click(empties[i].x, empties[i].y);
    expect(await cell(page), `box ${i}`).toEqual(want);
  }
});

test('a click on a letter in the second row lands in its cell (not the row above’s)', async ({ page }) => {
  await matrix(page);
  await type(page, 'a&b');
  await page.keyboard.press('Enter');
  await type(page, 'c&d');
  await page.keyboard.press('Escape');
  await type(page, ' then');
  await page.locator('.math').first().click(); // into the formula: its editing layout
  for (const [t, want] of [['c', [1, 0]], ['b', [0, 1]], ['d', [1, 1]], ['a', [0, 0]]] as const) {
    const b = (await boxes(page)).find((b) => b.t === t)!;
    await page.mouse.click(b.x, b.y);
    expect(await cell(page), t).toEqual(want);
  }
});

test('made bigger: \\pmatrix3x3 and \\pmatrix4x4', async ({ page }) => {
  await matrix(page, 'pmatrix3x3');
  expect(await tex(page)).toBe(env([['', '', ''], ['', '', ''], ['', '', '']]));
  // (the sizes only when typed: not crowding the palette's list)
  await page.keyboard.press('Escape');
  await type(page, '$' + B);
  const names = await page.locator('.palette .opt .name').allInnerTexts();
  expect(names.some((n) => /\dx\d/.test(n))).toBe(false);
});

test('in a matrix, the palette adds and deletes rows and columns where the caret is', async ({ page }) => {
  await matrix(page);
  await type(page, 'a&b');
  await page.keyboard.press('Enter');
  await type(page, 'c&d');
  // the matrix's commands come first
  await type(page, B);
  expect((await page.locator('.palette .opt .name').allInnerTexts()).slice(0, 4)).toEqual(['addrow', 'deleterow', 'addcolumn', 'deletecolumn']);
  await type(page, 'addrow');
  await page.keyboard.press('Enter');
  await type(page, 'e');
  expect(await tex(page)).toBe(env([['a', 'b'], ['c', 'd'], ['', 'e']]));
  await type(page, B + 'addcolumn');
  await page.keyboard.press('Enter');
  expect(await tex(page)).toBe(env([['a', 'b', ''], ['c', 'd', ''], ['', 'e', '']]));
  await type(page, B + 'deletecolumn');
  await page.keyboard.press('Enter');
  await type(page, B + 'deleterow');
  await page.keyboard.press('Enter');
  expect(await tex(page)).toBe(env([['a', 'b'], ['c', 'd']]));
  // one undo each
  await page.keyboard.press('Control+z');
  expect(await tex(page)).toBe(env([['a', 'b'], ['c', 'd'], ['', 'e']]));
});

test('right-click in a matrix: its rows and columns', async ({ page }) => {
  await matrix(page);
  await type(page, 'a&b');
  const b = (await boxes(page)).find((x) => x.t === 'b')!;
  await page.mouse.click(b.x, b.y, { button: 'right' });
  await page.locator('.dmenu .opt', { hasText: 'add a column after this one' }).click();
  expect(await tex(page)).toBe(env([['a', 'b', ''], ['', '', '']]));
  // and not in a formula with no matrix
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await type(page, ' and $x+1$');
  const x = (await boxes(page)).find((q) => q.t === 'x')!;
  await page.mouse.click(x.x, x.y, { button: 'right' });
  await expect(page.locator('.dmenu')).toBeVisible();
  await expect(page.locator('.dmenu .opt', { hasText: 'add a row' })).toHaveCount(0);
});

test('backspace takes an empty row or column, never unwrapping the matrix', async ({ page }) => {
  await matrix(page);
  await type(page, 'a&b');
  await page.keyboard.press('Enter'); // a new empty row
  await page.keyboard.press('Enter'); // another
  expect(await tex(page)).toBe(env([['a', 'b'], ['', ''], ['', '']]));
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  expect(await tex(page)).toBe(env([['a', 'b']]));
  // the caret at the end of the row before: typing goes on there
  await type(page, 'c');
  expect(await tex(page)).toBe(env([['a', 'bc']]));
  await type(page, '&'); // a new empty column
  await page.keyboard.press('Backspace');
  expect(await tex(page)).toBe(env([['a', 'bc']]));
});

test('any size by its name: \pmatrix2x3, offered in the palette as it is typed', async ({ page }) => {
  await type(page, 'M = $' + B + 'bmatrix2x3');
  await expect(page.locator('.palette .opt .name').first()).toHaveText('bmatrix2x3');
  await page.keyboard.press('Enter');
  expect(await tex(page)).toBe(env([['', '', ''], ['', '', '']]).replace(/pmatrix/g, 'bmatrix'));
});

test('a size typed after a misspelt name is that matrix’s size: \\pmtrix3z4', async ({ page }) => {
  await type(page, 'M = $' + B + 'pmtrix3z4');
  await expect(page.locator('.palette .opt .name').first()).toHaveText('pmatrix3x4');
  await page.keyboard.press('Enter');
  expect(await tex(page)).toBe(env([['', '', '', ''], ['', '', '', ''], ['', '', '', '']]));
});

test('a size typed after the matrix the palette has highlighted is that matrix’s size, and a key after it ends the name', async ({ page }) => {
  await type(page, 'M = $' + B + 'bmat');
  await expect(page.locator('.palette .opt .name').first()).toHaveText('bmatrix');
  await type(page, '2*3');
  await expect(page.locator('.palette .opt .name').first()).toHaveText('bmatrix2x3');
  await type(page, ' ');
  expect(await tex(page)).toBe(env([['', '', ''], ['', '', '']]).replace(/pmatrix/g, 'bmatrix'));
});

test('a number after a command that takes no size still ends its name: \\alpha2', async ({ page }) => {
  await type(page, 'M = $' + B + 'alpha2');
  expect(await tex(page)).toBe(B + 'alpha 2');
});

test('a misspelt sized matrix typed in text starts a formula with it', async ({ page }) => {
  await type(page, B + 'vmatrx2x2');
  await expect(page.locator('.palette .opt .name').first()).toHaveText('vmatrix2x2');
  await page.keyboard.press('Enter');
  expect(await tex(page)).toBe(env([['', ''], ['', '']]).replace(/pmatrix/g, 'vmatrix'));
});

test('an augmented matrix: \\vline and \\hline put a line between the columns and under the row, drawn on the page; again takes them away', async ({ page }) => {
  await matrix(page);
  await type(page, 'a&b');
  await page.keyboard.press('Enter');
  await type(page, 'c&d');
  await type(page, B + 'vline');
  await page.keyboard.press('Enter');
  await type(page, B + 'hline');
  await page.keyboard.press('Enter');
  expect(await tex(page)).toBe(String.raw`\left(\begin{array}{c|c}a & b \\ \hline c & d\end{array}\right)`);
  // (KaTeX draws the lines)
  await expect(page.locator('.katex .vertical-separator')).toHaveCount(1);
  await expect(page.locator('.katex .katex-hline')).toHaveCount(1);
  // (the caret is still in its cell, and typing goes on there)
  await type(page, 'e');
  expect(await tex(page)).toContain(String.raw`c & de\end{array}`);
  await type(page, B + 'vline');
  await page.keyboard.press('Enter');
  expect(await tex(page)).toBe(String.raw`\left(\begin{array}{cc}a & b \\ \hline c & de\end{array}\right)`);
});

test('from the palette: transposed, and its brackets changed (the caret staying in its cell)', async ({ page }) => {
  await matrix(page);
  await type(page, 'a&b');
  await page.keyboard.press('Enter');
  await type(page, 'c&d&e');
  await type(page, B + 'transpose');
  await page.keyboard.press('Enter');
  expect(await tex(page)).toBe(env([['a', 'c'], ['b', 'd'], ['', 'e']]));
  expect(await cell(page)).toEqual([2, 1]);
  await type(page, B + 'brackets');
  await page.keyboard.press('Enter');
  expect(await tex(page)).toBe(env([['a', 'c'], ['b', 'd'], ['', 'e']]).replace(/pmatrix/g, 'bmatrix'));
  // (the kind it is now isn't offered)
  await type(page, B);
  const names = await page.locator('.palette .opt .name').allInnerTexts();
  expect(names).toContain('parens');
  expect(names).not.toContain('brackets');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  expect(await tex(page)).toBe(env([['a', 'c'], ['b', 'd'], ['', 'e']]));
});

test('cases are not a matrix: no transposing or brackets offered in them', async ({ page }) => {
  await matrix(page, 'cases');
  await type(page, B);
  const names = await page.locator('.palette .opt .name').allInnerTexts();
  expect(names.slice(0, 4)).toEqual(['addrow', 'deleterow', 'addcolumn', 'deletecolumn']);
  expect(names).not.toContain('transpose');
});

test('an array’s columns start on the left, and the palette lines the caret’s column up another way', async ({ page }) => {
  await matrix(page, 'array');
  await type(page, 'a&x+y');
  expect(await tex(page)).toContain(String.raw`\begin{array}{ll}a & x+y `);
  // the caret in the second column: centred, then a third column (as the second), set on the right
  await type(page, B + 'aligncenter');
  await page.keyboard.press('Enter');
  expect(await tex(page)).toContain(String.raw`\begin{array}{lc}`);
  await type(page, '&');
  await type(page, B + 'alignright');
  await page.keyboard.press('Enter');
  expect(await tex(page)).toContain(String.raw`\begin{array}{lcr}`);
  // undone, the column as it was
  await page.keyboard.press('Control+z');
  expect(await tex(page)).toContain(String.raw`\begin{array}{lcc}`);
});

test('a commutative diagram: \\cd, objects and the arrows between them typed cell by cell, each label over or beside its arrow', async ({ page }) => {
  await type(page, '$$');
  await type(page, `${B}cd `);
  for (const [k, v] of [['A', '&'], ['f', '&'], ['B', 'Enter'], ['g', '&'], ['', '&'], ['h', 'Enter'], ['C', '&'], ['k', '&'], ['D', '']] as const) {
    if (k) await type(page, k);
    if (v) await page.keyboard.press(v);
  }
  expect(await formulas(page)).toEqual([
    String.raw`\begin{array}{ccc}A & \xrightarrow{\;f\;} & B \\ \Big\downarrow\rlap{$\scriptstyle g$} &  & \Big\downarrow\rlap{$\scriptstyle h$} \\ C & \xrightarrow{\;k\;} & D\end{array}`,
  ]);
  // (drawn: the arrows are there, and nothing failed to render)
  await page.keyboard.press('Escape');
  await expect(page.locator('.math .katex-error')).toHaveCount(0);
  await expect(page.locator('.math .katex .x-arrow')).toHaveCount(2);
});

test('a commutative diagram with a diagonal arrow: drawn from object to object with its label at its side, shown as typed while edited, and written to LaTeX with tikz-cd', async ({ page }) => {
  await type(page, '$$');
  await type(page, `${B}cd `);
  for (const [k, v] of [['A', '&'], ['f', '&'], ['B', 'Enter'], ['', '&'], [`${B}searrow h`, '&'], ['g', 'Enter'], ['', '&'], ['', '&'], ['C', '']] as const) {
    if (k) await type(page, k);
    if (v) await page.keyboard.press(v);
  }
  expect((await formulas(page))[0].replace(/\s+/g, ' ')).toBe(
    String.raw`\begin{array}{ccc}A & \xrightarrow{\;f\;} & B \\ & \searrow h & \Big\downarrow\rlap{$\scriptstyle g$} \\ & & C\end{array}`,
  );
  // (while it's edited, the arrow is as typed: nothing drawn over it)
  await expect(page.locator('svg.cdarrows')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('svg.cdarrows path')).toHaveCount(1);
  await expect(page.locator('.math .katex-error')).toHaveCount(0);
  const at = await page.evaluate(() => {
    const rect = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { l: r.left, t: r.top, r: r.right, b: r.bottom, x: r.left + r.width / 2, y: r.top + r.height / 2 };
    };
    const svg = document.querySelector('svg.cdarrows')!.getBoundingClientRect();
    const [x1, y1, x2, y2] = document.querySelector('svg.cdarrows path')!.getAttribute('d')!.match(/-?[\d.]+/g)!.slice(0, 4).map(Number);
    const objects = [...document.querySelectorAll('[data-nxcd]')].filter((el) => el.textContent!.trim());
    return {
      line: { x1: x1 + svg.left, y1: y1 + svg.top, x2: x2 + svg.left, y2: y2 + svg.top },
      a: rect(objects.find((el) => el.textContent!.includes('A'))!),
      c: rect(objects.find((el) => el.textContent!.includes('C'))!),
      h: rect(document.querySelector('[data-nxfrom]')!),
    };
  });
  // from just outside A, down and right, to just outside C
  const { a, c } = at;
  expect([at.line.x1 > a.x && at.line.y1 > a.y, at.line.x1 >= a.r - 1 || at.line.y1 >= a.b - 1]).toEqual([true, true]);
  expect([at.line.x2 < c.x && at.line.y2 < c.y, at.line.x2 <= c.l + 1 || at.line.y2 <= c.t + 1]).toEqual([true, true]);
  expect(at.line.x2 - at.line.x1).toBeGreaterThan(20);
  // the label above and to the right of the line's middle, off it
  const { x1, y1, x2, y2 } = at.line;
  const side = (x2 - x1) * (at.h.y - y1) - (y2 - y1) * (at.h.x - x1);
  expect(side).toBeLessThan(0);
  expect(at.h.b).toBeLessThan(y1 + ((at.h.l - x1) * (y2 - y1)) / (x2 - x1) + 1);
  // clicked into, it's as typed again
  await page.locator('.math.display').click();
  await expect(page.locator('svg.cdarrows')).toHaveCount(0);
  await page.keyboard.press('Escape');
  // in LaTeX, a tikzcd environment
  const tex = await page.evaluate(() => (window as any).__nx.tex());
  expect(tex).toContain('\\begin{tikzcd}\nA \\arrow[r, "f"] \\arrow[dr, "h"] & B \\arrow[d, "g"] \\\\\n & C\n\\end{tikzcd}');
});

/** A square diagram from \cd: A f B, g and h down, C k D; the caret left in D. */
async function square(page: Page) {
  await type(page, '$$');
  await type(page, `${B}cd `);
  for (const [k, v] of [['A', '&'], ['f', '&'], ['B', 'Enter'], ['g', '&'], ['', '&'], ['h', 'Enter'], ['C', '&'], ['k', '&'], ['D', '']] as const) {
    if (k) await type(page, k);
    if (v) await page.keyboard.press(v);
  }
}
const cdTex = (page: Page) => page.evaluate(() => (window as any).__nx.tex() as string);

test('in a commutative diagram, alt+shift+arrow keys bend an arrow and alt+arrow keys move its head; drawn over it, faintly while it’s edited, and written to tikz-cd', async ({ page }) => {
  await square(page);
  // (the caret after f, in the cell between A and B)
  await ed(page, (e) => ((e.mc.path = [{ i: 0, s: 1 }]), (e.mc.off = 1)));
  await page.keyboard.press('Alt+Shift+ArrowUp');
  await expect(page.locator('.status .msg, .toast')).toContainText('bent up');
  expect(await ed(page, (e) => e.mathItem.root[0].slots[1].map((x: any) => [x.v, x.cd ?? null]))).toEqual([['\\rightarrow', { bend: 30 }], ['f', null]]);
  // (the caret stays after f, past the arrow put before it)
  expect(await ed(page, (e) => e.mc.off)).toBe(2);
  await expect(page.locator('svg.cdarrows path[opacity="0.4"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('svg.cdarrows path')).toHaveCount(1);
  await expect(page.locator('svg.cdarrows path[opacity]')).toHaveCount(0);
  await expect(page.locator('.math .katex-error')).toHaveCount(0);
  expect(await cdTex(page)).toContain('A \\arrow[r, "f", bend left] \\arrow[d, "g"] & B \\arrow[d, "h"]');
  // its head moved down a row, to D; the other way back; a third bend is more of it
  await page.locator('.math.display').click();
  await ed(page, (e) => ((e.mc.path = [{ i: 0, s: 1 }]), (e.mc.off = 2)));
  await page.keyboard.press('Alt+ArrowDown');
  await expect(page.locator('.status .msg, .toast')).toContainText('the arrow goes 1 right and 1 down');
  expect(await cdTex(page)).toContain('A \\arrow[dr, "f", bend left]');
  await page.keyboard.press('Alt+ArrowDown');
  await expect(page.locator('.status .msg, .toast')).toContainText('no object that way');
  await page.keyboard.press('Alt+ArrowUp');
  await page.keyboard.press('Alt+Shift+ArrowDown');
  await expect(page.locator('.status .msg, .toast')).toContainText('a straight arrow');
  expect(await ed(page, (e) => e.mathItem.root[0].slots[1][0].cd ?? null)).toBe(null);
  // dashed, from the palette
  await type(page, `${B}dashedarrow`);
  await page.keyboard.press('Enter');
  await expect(page.locator('.status .msg, .toast')).toContainText('a dashed arrow');
  await page.keyboard.press('Escape');
  await expect(page.locator('svg.cdarrows path[stroke-dasharray]')).toHaveCount(1);
  expect(await cdTex(page)).toContain('A \\arrow[r, "f", dashed]');
  // undone, step by step
  await page.keyboard.press('Control+z');
  expect(await cdTex(page)).toContain('A \\arrow[r, "f"]');
});

test('two arrows typed in one cell are drawn side by side, labelled ^ and _, and a loop typed after an object goes where there is room', async ({ page }) => {
  await type(page, '$$');
  await type(page, `${B}cd `);
  await type(page, `A${B}circlearrowright l`);
  await page.keyboard.press('&');
  await type(page, `${B}rightleftarrows ^F`);
  await page.keyboard.press('ArrowRight');
  await type(page, '_G');
  await page.keyboard.press('&');
  await type(page, 'B');
  await page.keyboard.press('Escape');
  await expect(page.locator('.math .katex-error')).toHaveCount(0);
  // a loop and two arrows over the diagram, their labels moved beside them
  await expect(page.locator('svg.cdarrows path')).toHaveCount(3);
  const at = await page.evaluate(() => {
    const box = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
    const labels = [...document.querySelectorAll('[data-nxfrom], [data-nxloop]')].map((el) => ({ t: el.textContent!.trim(), r: el.getBoundingClientRect() }));
    const obj = [...document.querySelectorAll('[data-nxcd]')].map((el) => ({ t: el.textContent!.trim(), r: el.getBoundingClientRect() }));
    return { labels, a: obj.find((o) => o.t === 'A')!.r, svg: box('svg.cdarrows') };
  });
  const lab = (t: string) => at.labels.find((l) => l.t === t)!.r;
  // F over the arrows, G under them, l over A
  expect(lab('F').bottom).toBeLessThan(lab('G').top);
  expect(lab('l').bottom).toBeLessThan(at.a.top);
  expect(await cdTex(page)).toContain('A \\arrow[loop above, "l"] \\arrow[r, "F", shift left] & B \\arrow[l, "G", shift left]');
  // the loop moved round to A's left with alt+←
  await page.locator('.math.display').click();
  await ed(page, (e) => ((e.mc.path = [{ i: 0, s: 0 }]), (e.mc.off = 1)));
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(page.locator('.status .msg, .toast')).toContainText('the loop at the left of its object');
  expect(await cdTex(page)).toContain('A \\arrow[loop left, "l"]');
});

// ── shapes on a matrix's cells ──

/** A 3×3 matrix of a…i, and the text after it. */
async function letters(page: Page) {
  await matrix(page, 'pmatrix3x3');
  await type(page, 'a&b&c');
  await page.keyboard.press('Enter');
  await type(page, 'd&e&f');
  await page.keyboard.press('Enter');
  await type(page, 'g&h&i');
  await page.keyboard.press('Escape');
  await type(page, ' is M.');
}
const letter = async (page: Page, t: string) => (await boxes(page)).find((b) => b.t === t)!;
/** Each shape's kind and the cells it's on (counted row by row). */
const shapes = (page: Page) =>
  ed(page, (e) => {
    const grid = e.doc.blocks[0].items.find((i: any) => i.t === 'm').root.find((n: any) => n.k === 'cmd');
    const cell = new Map(grid.slots.flatMap((sl: any[], s: number) => sl.map((n: any) => [n.id, s])));
    return e.doc.marks.map((m: any) => [m.kind, [...new Set(m.at.map((id: string) => cell.get(id) ?? id))].sort()]);
  });

test('alt+shift+drag from an entry of a matrix down to another draws the shape round that column; shift+→ takes in the next; typed in, it stays round the whole cells', async ({ page }) => {
  await letters(page);
  const b = await letter(page, 'b'), h = await letter(page, 'h');
  await drag(page, b, h, ['Alt', 'Shift']);
  expect(await shapes(page)).toEqual([['box', [1, 4, 7]]]);
  // round all three, and not round the columns beside it
  const r = (await page.locator('svg.marks .line').first().boundingBox())!;
  const [a, c] = [await letter(page, 'a'), await letter(page, 'c')];
  expect(r.y).toBeLessThan(b.y - 4);
  expect(r.y + r.height).toBeGreaterThan(h.y + 4);
  expect(r.x).toBeGreaterThan(a.x);
  expect(r.x + r.width).toBeLessThan(c.x);
  await page.keyboard.press('Shift+ArrowRight');
  expect(await shapes(page)).toEqual([['box', [1, 2, 4, 5, 7, 8]]]);
  await page.keyboard.press('Shift+ArrowLeft');
  expect(await shapes(page)).toEqual([['box', [1, 4, 7]]]);
  // typed in (after e), the shape takes in what's typed
  await page.keyboard.press('Escape');
  await page.mouse.click((await letter(page, 'e')).x + 3, (await letter(page, 'e')).y);
  await type(page, '+10');
  await page.keyboard.press('Escape');
  await expect.poll(() => ed(page, (e) => e.doc.marks[0].at.length)).toBe(6);
  expect(await shapes(page)).toEqual([['box', [1, 4, 7]]]);
});

test('choosing what to circle in a matrix, c takes in the column, the arrows move it, shift+arrows take in more cells, and r a whole row', async ({ page }) => {
  await letters(page);
  // into the formula, after h
  await page.mouse.click((await letter(page, 'h')).x + 3, (await letter(page, 'h')).y);
  await page.keyboard.press('Control+d');
  await type(page, 'circle');
  await page.keyboard.press('Enter');
  expect(await ed(page, (e) => e.mode)).toBe('pick');
  const loc = () => ed(page, (e) => { const l = e.pick.loc; return l.k === 'cells' ? [l.from, l.to] : l.k; });
  await page.keyboard.press('c');
  expect(await loc()).toEqual([[0, 1], [2, 1]]);
  await ed(page, (e) => (e.message = ''));
  await expect(page.locator('footer.status')).toContainText('c whole columns');
  await page.keyboard.press('ArrowRight');
  expect(await loc()).toEqual([[0, 2], [2, 2]]);
  await page.keyboard.press('Shift+ArrowLeft');
  expect(await loc()).toEqual([[0, 2], [2, 1]]);
  await page.keyboard.press('r');
  expect(await loc()).toEqual([[0, 0], [2, 2]]);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Alt+ArrowUp');
  expect(await loc()).toBe('node');
  await page.keyboard.press('Alt+ArrowDown');
  expect(await loc()).toBe('node');
  await page.keyboard.press('Shift+ArrowUp');
  expect(await loc()).toEqual([[0, 0], [0, 0]]);
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Enter');
  expect(await shapes(page)).toEqual([['circle', [0, 3, 6]]]);
  // and the LaTeX circles those cells
  const tex = await ed(page, () => (window as any).__nx.tex());
  expect(tex).not.toContain('could not be exported');
  expect(tex).toMatch(/node\[draw, ellipse[^\]]*fit=\(nx\d\)\(nx\d\)\(nx\d\)\]/);
});

test('a shape on one entry, its end dragged down to the entry below, is round both cells; dragged sideways, a shape on a column goes to the next column', async ({ page }) => {
  await letters(page);
  // a circle on b (by a click, as a finger or a pen would)
  await page.keyboard.press('Control+d');
  await type(page, 'circle');
  await page.keyboard.press('Enter');
  const b = await letter(page, 'b');
  await page.mouse.click(b.x, b.y);
  expect(await shapes(page)).toEqual([['circle', [1]]]);
  // its end handle, dragged to e
  const end = (await page.locator('svg.marks .handle').last().boundingBox())!;
  const e = await letter(page, 'e');
  await drag(page, { x: end.x + end.width / 2, y: end.y + end.height / 2 }, e);
  expect(await shapes(page)).toEqual([['circle', [1, 4]]]);
  // the shape dragged by its edge over to c's column
  const r = (await page.locator('svg.marks .line').first().boundingBox())!;
  const c = await letter(page, 'c');
  await drag(page, { x: r.x + 1, y: r.y + r.height / 2 }, c);
  expect(await shapes(page)).toEqual([['circle', [2, 5]]]);
});

test('\\numberrows numbers each row of lined-up equations, the next formula counting on; again numbers them as one', async ({ page }) => {
  await type(page, '$$');
  await type(page, `${B}aligned `);
  for (const [k, v] of [['a', '&'], ['=b', 'Enter'], ['', '&'], ['=c', '']] as const) {
    if (k) await type(page, k);
    if (v) await page.keyboard.press(v);
  }
  await type(page, `${B}numberrows`);
  await page.keyboard.press('Enter');
  expect(await ed(page, (e) => e.mathItem && [e.mathItem.num, e.mathItem.rows])).toEqual([true, true]);
  await page.keyboard.press('Escape');
  // a number on each row, inside the formula, and none beside it
  const shown = page.locator('.math.display').first();
  await expect(shown).toContainText('(1)');
  await expect(shown).toContainText('(2)');
  await expect(shown.locator('.eqn')).toHaveCount(0);
  await expect(page.locator('.math .katex-error')).toHaveCount(0);
  // (LaTeX: an align, numbering each row itself)
  const tex: string = await page.evaluate(() => (window as any).__nx.tex());
  expect(tex).toContain(String.raw`\begin{align}`);
  // again: numbered as one
  await page.keyboard.press('ArrowUp');
  await type(page, `${B}numberrows`);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.locator('.math.display .eqn').first()).toHaveText('(1)');
});
