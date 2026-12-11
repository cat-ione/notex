import { test, expect, open, fresh, type, text, formulas, ed } from './helpers';

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

/** Type a formula after $ and leave it with $. */
async function formula(page: import('@playwright/test').Page, keys: string) {
  await type(page, '$');
  await type(page, keys);
  await type(page, '$');
}

test('scripts take one thing, as in LaTeX', async ({ page }) => {
  await formula(page, 'x^2+1');
  expect(await formulas(page)).toEqual(['x^{2}+1']);
});

test('a space after a squared denominator leaves the fraction, as it does after a plain one', async ({ page }) => {
  await formula(page, '\\sum_(n=1)^\\infty 1/n^2 = \\pi^2/6');
  expect(await formulas(page)).toEqual(['\\sum _{n=1}^{\\infty }\\frac{1}{n^{2}}=\\frac{\\pi ^{2}}{6}']);
});

test('the math palette shows what each command makes, typeset beside it', async ({ page }) => {
  await type(page, '$\\Z');
  const row = (name: string) => page.locator('.palette .opt', { has: page.locator('.name', { hasText: new RegExp(`^${name}$`) }) });
  await expect(row('Z').locator('.glyph .katex')).toContainText('Z');
  await page.keyboard.press('Control+a');
  await type(page, 'oint');
  await expect(row('oint').locator('.glyph')).toContainText('∮');
  // (a structure: its empty boxes drawn)
  await page.keyboard.press('Control+a');
  await type(page, 'frac');
  expect((await row('frac').locator('.glyph').textContent())!.match(/□/g)).toHaveLength(2);
  await page.screenshot({ path: 'test-results/palette-glyphs.png' });
});

test('a slash makes a fraction of what came before', async ({ page }) => {
  await formula(page, 'a/b');
  expect(await formulas(page)).toEqual(['\\frac{a}{b}']);
});

test('brackets group a script and a numerator', async ({ page }) => {
  await formula(page, 'e^(-x^2/2)');
  expect(await formulas(page)).toEqual(['e^{-\\frac{x^{2}}{2}}']);
});

test('sums and integrals with limits', async ({ page }) => {
  await formula(page, '\\int_0^1 f(x) dx');
  await type(page, ' and ');
  await formula(page, '\\sum_(n=1)^\\infty  1/n^2');
  const [int, sum] = (await formulas(page)).map((f) => f.replace(/\s/g, ''));
  expect(int).toMatch(/^\\int_\{0\}\^\{1\}/);
  expect(sum).toMatch(/^\\sum_\{n=1\}\^\{\\infty\}/);
  expect(sum).toContain('\\frac{1}{n^{2}}');
});

test('\\int comes with empty limits to fill (space: lower, upper, on); \\intop is bare', async ({ page }) => {
  await formula(page, '\\int 0 1 f(x) dx');
  await type(page, ' and ');
  await formula(page, '\\sum n=1 \\infty  a_n');
  await type(page, ' and ');
  await formula(page, '\\intop f');
  const [int, sum, bare] = (await formulas(page)).map((f) => f.replace(/\s/g, ''));
  expect(int).toMatch(/^\\int_\{0\}\^\{1\}f/);
  expect(sum).toMatch(/^\\sum_\{n=1\}\^\{\\infty\}a_\{n\}/);
  expect(bare).toBe('\\intf');
});

test('greek letters by name', async ({ page }) => {
  await formula(page, '\\alpha +\\beta ');
  expect((await formulas(page))[0].replace(/\s/g, '')).toBe('\\alpha+\\beta');
});

test('text keeps going after a formula', async ({ page }) => {
  await type(page, 'so ');
  await formula(page, 'x^2');
  await type(page, ' grows');
  expect(await text(page)).toBe('so $x^{2}$ grows');
});

test('$$ makes a display formula', async ({ page }) => {
  await type(page, '$$');
  await type(page, 'E=mc^2');
  await page.keyboard.press('Escape');
  const display = await ed(page, (e) => e.doc.blocks.flatMap((b: any) => b.items.filter((i: any) => i.t === 'm').map((m: any) => m.display)));
  expect(display).toEqual([true]);
  expect(await formulas(page)).toEqual(['E=mc^{2}']);
});

test('x^2 typed in a sentence becomes math by itself', async ({ page }) => {
  await type(page, 'the term a_n vanishes');
  expect(await text(page)).toBe('the term $a_{n}$ vanishes');
});

test('x^2 typed in a sentence takes in the math around it: f(x) = x^2 + 1 is one formula', async ({ page }) => {
  await type(page, 'so f(x) = x^2 + 1 for all x');
  expect(await text(page)).toBe('so $f(x)=x^{2}+1$ for all x');
  // a bracket's group before the ^, and an operator after the space carries the formula on
  await page.keyboard.press('Enter');
  await type(page, 'then (a+b)^2 >= 0, as said');
  expect((await text(page)).split('\n')[1]).toBe(String.raw`then $(a+b)^{2}\ge 0$, as said`);
  // (prose before stays prose: a comma, everyday words)
  await page.keyboard.press('Enter');
  await type(page, 'for all x, the term in y^2 is');
  expect((await text(page)).split('\n')[2]).toBe('for all x, the term in $y^{2}$ is');
});

test('backspace right after an operator carries the auto-math formula on leaves the operator in the text', async ({ page }) => {
  await type(page, 'we get x^2 -');
  await page.keyboard.press('Backspace');
  await type(page, ' which is less');
  expect(await text(page)).toBe('we get $x^{2}$ - which is less');
});

test('the formula renders without errors, with its caret while editing', async ({ page }) => {
  await type(page, '$');
  await type(page, '\\sqrt x');
  await expect(page.locator('.math .katex')).toHaveCount(1);
  await expect(page.locator('.math .nx-caret')).toHaveCount(1);
  await expect(page.locator('.nx-err')).toHaveCount(0);
  await type(page, '$');
  await expect(page.locator('.math .nx-caret')).toHaveCount(0);
});

test('LaTeX export has the formulas', async ({ page }) => {
  await type(page, 'Energy: ');
  await formula(page, 'E=mc^2');
  const tex = await page.evaluate(() => (window as any).__nx.tex());
  expect(tex).toContain('$E=mc^{2}$');
});

test('\\dsum, \\dint, \\dlim: big operators at display size in a sentence, limits under and over', async ({ page }) => {
  const B = String.fromCharCode(92);
  await type(page, 'big $');
  await type(page, B + 'dsum');
  await page.keyboard.press('Enter');
  await type(page, 'n=1 N a_n');
  await type(page, '$ in a sentence');
  expect(await formulas(page)).toEqual([String.raw`{\displaystyle \sum _{n=1}^{N}}a_{n}`]);
  // the lower limit under the sign, not beside it
  const at = await page.evaluate(() => {
    const els = [...document.querySelectorAll('.math [data-nx]')].filter((e) => !e.querySelector('[data-nx]'));
    const r = (t: string) => els.find((e) => e.textContent!.replace(/[\u200b\u2060]/g, '') === t)!.getBoundingClientRect();
    const sum = document.querySelector('.math .mop')!.getBoundingClientRect();
    return { sum: [sum.left, sum.right, sum.bottom], n: [r('n').left, r('n').top] };
  });
  expect(at.n[1]).toBeGreaterThan(at.sum[2] - 4);
  expect(at.n[0]).toBeLessThan(at.sum[1]);
  // kept, and written as LaTeX does
  const tex: string = await page.evaluate(() => (window as any).__nx.tex());
  expect(tex).toContain(String.raw`{\displaystyle \sum _{n=1}^{N}}`);
});

test('a ( typed before a ) on its own pairs with it, and backspace takes away one bracket at a time', async ({ page }) => {
  await type(page, '$x+1)');
  for (let k = 0; k < 4; k++) await page.keyboard.press('ArrowLeft');
  await type(page, '($');
  expect(await formulas(page)).toEqual(['(x+1)']);
  // (x)+1 → (x+1): the closing bracket taken away, and typed again further on
  await page.keyboard.press('Enter');
  await type(page, '$(x)+1');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await type(page, ')$');
  expect((await formulas(page))[1]).toBe('(x+1)');
});

test('delete takes away one bracket at a time too: before brackets the opening one, at the end inside them the closing one', async ({ page }) => {
  await type(page, '$a(b)c');
  for (let k = 0; k < 4; k++) await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Delete');
  await type(page, '$');
  expect(await formulas(page)).toEqual(['ab)c']);
  await page.keyboard.press('Enter');
  await type(page, '$a(b');
  await page.keyboard.press('Delete');
  await type(page, 'c)$');
  expect((await formulas(page))[1]).toBe('a(bc)');
});

test('for a screen reader: a formula says itself in words, the palette is a list of options, and messages are spoken', async ({ page }) => {
  await formula(page, 'x^2+1');
  await expect(page.locator('.math').first()).toHaveAttribute('aria-label', 'x squared plus 1');
  await expect(page.locator('.math').first()).toHaveAttribute('role', 'img');
  await type(page, ' ');
  await type(page, String.fromCharCode(92));
  await expect(page.locator('.palette [role="listbox"]')).toHaveCount(1);
  await expect(page.locator('.palette [role="option"][aria-selected="true"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.evaluate(() => (window as any).__nx.ed.flash('saved'));
  await expect(page.locator('[aria-live="polite"]')).toHaveText('saved');
});

test('a selection grown out of a box by shift+left goes back into it with shift+right', async ({ page }) => {
  await open(page);
  await fresh(page);
  await type(page, '$a+');
  await type(page, 'x^23');
  // the caret after the 3, in the exponent: select the 3 and the 2, then out to the whole x²³
  const sel = () => ed(page, (e) => ({ depth: e.mc.path.length, anchor: e.msel, off: e.mc.off }));
  expect((await sel()).depth).toBe(1);
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowLeft');
  expect(await sel()).toMatchObject({ depth: 0 });
  // back: inside the exponent again, the 2 and 3 selected as before
  await page.keyboard.press('Shift+ArrowRight');
  expect(await sel()).toEqual({ depth: 1, anchor: 2, off: 0 });
  await page.keyboard.press('Shift+ArrowRight');
  expect(await sel()).toEqual({ depth: 1, anchor: 2, off: 1 });
});

test('a formula as a picture: savepicture saves an SVG with its fonts in it and no caret, picture copies a PNG; the caret goes on after the formula', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const B = String.fromCharCode(92);
  await type(page, 'E = $mc^2');
  await type(page, B + 'savepicture');
  const dl = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  const d = await dl;
  expect(d.suggestedFilename()).toMatch(/ formula\.svg$/);
  const parts: Uint8Array[] = [];
  for await (const c of (await d.createReadStream()) as unknown as AsyncIterable<Uint8Array>) parts.push(c);
  const svg = await new Blob(parts as BlobPart[]).text();
  expect(svg).toContain('<svg');
  expect(svg).toContain('@font-face');
  expect(svg).not.toContain('nx-caret');
  // (as big as it is on the page, not nothing)
  expect(Number(/width="(\d+)/.exec(svg)![1])).toBeGreaterThan(20);
  // (out of the formula: typing goes on after it)
  expect(await ed(page, (e) => e.mode)).toBe('text');
  await page.keyboard.press('ArrowLeft');
  expect(await ed(page, (e) => e.mode)).toBe('math');
  await type(page, B + 'picture');
  await page.keyboard.press('Enter');
  await expect(page.locator('.status .msg, .toast')).toContainText('copied as a picture');
  const types = await page.evaluate(async () => (await navigator.clipboard.read())[0].types);
  expect(types).toContain('image/png');
});
