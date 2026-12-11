import { test, expect, open, fresh, type, text, kinds, ed } from './helpers';

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

test('plain text, undo and redo', async ({ page }) => {
  await type(page, 'Lecture 3: groups');
  expect(await text(page)).toBe('Lecture 3: groups');
  await page.keyboard.press('Enter');
  await type(page, 'second line');
  expect(await text(page)).toBe('Lecture 3: groups\nsecond line');
  await page.keyboard.press('Control+z');
  expect(await text(page)).not.toContain('second line');
  await page.keyboard.press('Control+y');
  expect(await text(page)).toBe('Lecture 3: groups\nsecond line');
});

test('home and end go to the start and end of the line on the screen, and pressed again, of the paragraph', async ({ page }) => {
  const words = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ');
  await type(page, words);
  const at = () => ed(page, (e) => e.o);
  const top = (o: number) => page.evaluate((o) => { const e = (window as any).__nx.ed; return e.stopRect(e.b, Math.min(o, e.blk.items.length - 1)).top; }, o);
  // (a long paragraph, over several lines: the caret on its last line)
  expect(await top(0)).toBeLessThan(await top(words.length));
  await page.keyboard.press('Home');
  const lineStart = await at();
  expect(lineStart).toBeGreaterThan(0);
  expect(words[lineStart - 1]).toBe(' ');
  await page.keyboard.press('Home');
  expect(await at()).toBe(0);
  // the first line's end: before the space it wrapped after; again, the paragraph's end
  await page.keyboard.press('End');
  const lineEnd = await at();
  expect(words[lineEnd]).toBe(' ');
  expect(await top(lineEnd - 1)).toBe(await top(0));
  expect(await top(lineEnd + 1)).toBeGreaterThan(await top(0));
  await page.keyboard.press('End');
  expect(await at()).toBe(words.length);
  // shift+home selects to the line's start
  await page.keyboard.press('Shift+Home');
  expect(await ed(page, (e) => e.anchor?.o)).toBe(words.length);
  expect(await at()).toBe(lineStart);
});

test('headings, bullets, numbered lists and nesting', async ({ page }) => {
  await type(page, '# Title');
  await page.keyboard.press('Enter');
  await type(page, '## Section');
  await page.keyboard.press('Enter');
  await type(page, '- first');
  await page.keyboard.press('Enter');
  await type(page, 'second');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await type(page, 'nested');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+Tab');
  await type(page, 'back out');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // an empty item ends the list
  expect((await kinds(page)).at(-1)).toBe('p');
  await type(page, '1. one');
  await page.keyboard.press('Enter');
  await type(page, 'two');
  expect(await kinds(page)).toEqual(['h1', 'h2', 'li', 'li', 'li:1', 'li', 'ol', 'ol']);
  // numbers are counted on
  const nums = await page.locator('.block.ol').evaluateAll((els) => els.map((e) => e.getAttribute('data-n')));
  expect(nums).toEqual(['1.', '2.']);
});

test('a list starts at the number typed; \\restart numbers an item 1 again, and again counts it on; LaTeX sets its count', async ({ page }) => {
  await type(page, '5. five');
  await page.keyboard.press('Enter');
  await type(page, 'six');
  await page.keyboard.press('Enter');
  await type(page, 'seven');
  const nums = () => page.locator('.block.ol').evaluateAll((els) => els.map((e) => e.getAttribute('data-n')));
  expect(await nums()).toEqual(['5.', '6.', '7.']);
  await type(page, String.fromCharCode(92) + 'restart');
  await page.keyboard.press('Enter');
  expect(await nums()).toEqual(['5.', '6.', '1.']);
  const tex: string = await page.evaluate(() => (window as any).__nx.tex());
  expect(tex).toContain('\\setcounter{enumi}{4}');
  expect(tex).toContain('\\setcounter{enumi}{0}');
  await type(page, String.fromCharCode(92) + 'restart');
  await page.keyboard.press('Enter');
  expect(await nums()).toEqual(['5.', '6.', '7.']);
});

test('spaces before a list’s marker nest the item, as in markdown, as deep as one under the item above', async ({ page }) => {
  await type(page, '- a\n  - b\nc\n\n\n');
  await type(page, '1. one\n   1. sub\n\n\n');
  // (nothing above to nest under: an item of its own)
  await type(page, '\n    - alone');
  expect(await kinds(page)).toEqual(['li', 'li:1', 'li:1', 'ol', 'ol:1', 'p', 'li']);
  expect(await text(page)).toBe('a\nb\nc\none\nsub\n\nalone');
});

test('a problem set: 1. then a) b) under it, (i) (ii) under those, each going on with Enter; b) typed goes on too', async ({ page }) => {
  await type(page, '1. Groups\n');
  await page.keyboard.press('Tab');
  await type(page, 'a) closure\nassociativity\n');
  await page.keyboard.press('Tab');
  await type(page, '(i) left\nright\n');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await type(page, 'Rings\n\n');
  // typed by hand, item by item, as on paper
  await type(page, 'a. first\n\n');
  await type(page, 'b. second');
  const nums = await page.locator('.block.ol').evaluateAll((els) => els.map((e) => [e.getAttribute('data-n'), getComputedStyle(e, '::after').content]));
  expect(nums.map(([n]) => n)).toEqual(['1.', 'a)', 'b)', '(i)', '(ii)', '2.', 'a.', 'b.']);
  expect(nums[3][1]).toBe('"(i)"');
  expect(await text(page)).toBe(['Groups', 'closure', 'associativity', 'left', 'right', 'Rings', 'first', 'second'].join('\n'));
  // the label's right edge where the text starts, however long it is
  const edges = await page.locator('.block.ol[data-depth="2"]').evaluateAll((els) => els.map((e) => e.querySelector('.ch')!.getBoundingClientRect().left));
  expect(edges[0]).toBe(edges[1]);
});

test('markdown: bold, italic and code, markers hidden away from the caret', async ({ page }) => {
  await type(page, 'a **bold** and *slanted* and `code` word');
  await page.keyboard.press('Home');
  const styles = await ed(page, (e) => {
    const items = e.doc.blocks[0].items;
    const run = (s: string) => {
      const line = items.map((i: any) => i.ch).join('');
      const at = line.indexOf(s);
      return items.slice(at, at + s.length);
    };
    return { b: run('bold').every((i: any) => i.b), i: run('slanted').every((i: any) => i.i), c: run('code').every((i: any) => i.c) };
  });
  expect(styles).toEqual({ b: true, i: true, c: true });
  // the caret is at the start: no markers on screen
  await expect(page.locator('.ch.mk:visible')).toHaveCount(0);
  // next to "bold": its markers show
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  await expect(page.locator('.ch.mk:visible')).toHaveCount(4);
  await expect(page.locator('.ch.b').first()).toHaveCSS('font-weight', '700');
});

test('the markers at the caret still show when room is made under them for a drawing', async ({ page }) => {
  await type(page, 'a **bold** word');
  await page.keyboard.press('Home');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  await expect(page.locator('.ch.mk:visible')).toHaveCount(4);
  // room after the first marker, as a note under it would make (the marker is drawn afresh)
  await ed(page, (e) => {
    const star = e.doc.blocks[0].items.find((i: any) => i.ch === '*');
    e.setRoom({ ...e.room, [star.id]: { below: 0 } });
  });
  await expect(page.locator('.nx-sp.below')).toHaveCount(1);
  await expect(page.locator('.ch.mk:visible')).toHaveCount(4);
});

test('brackets and quotes come in pairs, and backspace takes both', async ({ page }) => {
  await type(page, 'f(x');
  expect(await text(page)).toBe('f(x)');
  await type(page, ')');
  expect(await text(page)).toBe('f(x)');
  await type(page, ' (');
  expect(await text(page)).toBe('f(x) ()');
  await page.keyboard.press('Backspace');
  expect(await text(page)).toBe('f(x) ');
  await type(page, '"hi');
  expect(await text(page)).toBe('f(x) "hi"');
});

test('ctrl+b with a selection makes it bold', async ({ page }) => {
  await type(page, 'make this bold');
  for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Control+b');
  const bold = await ed(page, (e) => e.doc.blocks[0].items.filter((i: any) => i.b && !i.m).map((i: any) => i.ch).join(''));
  expect(bold).toBe('bold');
});

test('find highlights every match and moves between them', async ({ page }) => {
  await type(page, 'one fish two fish');
  await page.keyboard.press('Enter');
  await type(page, 'red fish');
  await page.keyboard.press('Control+f');
  await page.keyboard.type('fish');
  await expect(page.locator('.findhit')).toHaveCount(3);
  await expect(page.locator('.findbar .count')).toHaveText('1/3');
  await page.keyboard.press('Enter');
  await expect(page.locator('.findbar .count')).toHaveText('2/3');
  await page.keyboard.press('Escape');
  await expect(page.locator('.findbar')).toHaveCount(0);
});

test('alt+up moves a paragraph up', async ({ page }) => {
  await type(page, 'first');
  await page.keyboard.press('Enter');
  await type(page, 'second');
  await page.keyboard.press('Alt+ArrowUp');
  expect(await text(page)).toBe('second\nfirst');
});

test('a click and then backspace takes one character, and leaves nothing selected', async ({ page }) => {
  await type(page, 'hello world');
  const box = (await page.locator('.ch').nth(5).boundingBox())!;
  await page.mouse.click(box.x + 1, box.y + box.height / 2);
  await page.keyboard.press('Backspace');
  expect(await text(page)).toBe('hell world');
  expect(await ed(page, (e) => e.selection)).toBeNull();
  await page.keyboard.press('Delete');
  expect(await text(page)).toBe('hellworld');
});

test('copying gives Word and OneNote the formulas as equations (MathML) with the bold kept, and plain-text apps the LaTeX; the setting turns it off', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await type(page, 'so **big** and $x^2');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  const read = () =>
    page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      const get = async (t: string) => (item.types.includes(t) ? (await item.getType(t)).text() : null);
      return { plain: await get('text/plain'), html: await get('text/html') };
    });
  const got = await read();
  expect(got.plain).toBe('so **big** and $x^{2}$');
  expect(got.html).toContain('<b>big</b>');
  expect(got.html).toContain('<msup><mi>x</mi><mn>2</mn></msup>');
  await ed(page, (e) => e.updateConfig({ copyEquations: false }));
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  expect((await read()).html).toBeNull();
});
