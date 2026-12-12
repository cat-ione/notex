// Formatting as in a word processor: the format menu (the toolbar's, and the right-click
// menu's), a paragraph's alignment, an image's and a table's place across the page.
import { test, expect, open, fresh, type, ed, rectOfText, tapRing } from './helpers';
import type { Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

const B = String.fromCharCode(92);
/** A block's text-align, as the page shows it. */
const alignOf = (page: Page, n = 0) => page.locator('.page > .block').nth(n).evaluate((el) => getComputedStyle(el).textAlign);
/** Choose an entry of the menu that's open. */
const choose = (page: Page, name: string) => page.locator('.dmenu .opt', { hasText: new RegExp(`^${name}`) }).click();

/** A 40 × 20 PNG put in at the caret, as a paste or a drop would. */
async function image(page: Page) {
  await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 40, height: 20 });
    c.getContext('2d')!.fillRect(0, 0, 40, 20);
    const blob = await new Promise<Blob>((ok) => c.toBlob((b) => ok(b!), 'image/png'));
    await (window as any).__nx.ed.clipboard.insertImages([blob]);
  });
  await expect(page.locator('.figure img')).toHaveCount(1);
}

test('the toolbar’s format menu centres a paragraph, ticks the choice, and ctrl+z puts it back', async ({ page }) => {
  await type(page, 'a title in the middle');
  await page.locator('.toolbar .b-format').click();
  await expect(page.locator('.dmenu .opt', { hasText: 'bold' })).toBeVisible();
  await choose(page, 'centre');
  expect(await alignOf(page)).toBe('center');
  await page.locator('.toolbar .b-format').click();
  await expect(page.locator('.dmenu .opt', { hasText: /^centre/ }).locator('.on')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  expect(await alignOf(page)).toMatch(/^(left|start)$/);
});

test('the palette aligns every paragraph the selection touches, and justifies', async ({ page }) => {
  await type(page, 'one');
  await page.keyboard.press('Enter');
  await type(page, 'two');
  await page.keyboard.press('Shift+ArrowUp');
  await type(page, B + 'flushright');
  await page.keyboard.press('Enter');
  expect([await alignOf(page, 0), await alignOf(page, 1)]).toEqual(['right', 'right']);
  await page.keyboard.press('ArrowDown');
  await type(page, B + 'justify');
  await page.keyboard.press('Enter');
  expect(await ed(page, (e) => e.doc.blocks.map((b: any) => b.align))).toEqual(['right', 'justify']);
});

test('right-click, format: the format menu opens where the menu was', async ({ page }) => {
  await type(page, 'some words');
  const box = (await page.locator('.page > .block').first().boundingBox())!;
  await page.mouse.click(box.x + 20, box.y + box.height / 2, { button: 'right' });
  await choose(page, 'format');
  await expect(page.locator('.dmenu .opt', { hasText: /^align right/ })).toBeVisible();
  await choose(page, 'align right');
  expect(await alignOf(page)).toBe('right');
});

test('an image goes in the middle; the format menu puts it at the left, then the right', async ({ page }) => {
  await image(page);
  await page.keyboard.press('ArrowUp');
  expect(await ed(page, (e) => e.blk.kind)).toBe('img');
  const left = async () => {
    const [img, block] = await Promise.all([page.locator('.figure img').boundingBox(), page.locator('.block.img').boundingBox()]);
    return Math.round(img!.x - block!.x);
  };
  expect(await left()).toBeGreaterThan(50);
  await page.locator('.toolbar .b-format').click();
  await choose(page, 'image at the left');
  expect(await left()).toBe(0);
  await type(page, B + 'flushright');
  await page.keyboard.press('Enter');
  const [img, block] = await Promise.all([page.locator('.figure img').boundingBox(), page.locator('.block.img').boundingBox()]);
  expect(Math.round(block!.x + block!.width - img!.x - img!.width)).toBeLessThanOrEqual(1);
});

test('a table can be put in the middle of the page or at its right, its rows together', async ({ page }) => {
  await type(page, B + 'table');
  await page.keyboard.press('Enter');
  await type(page, 'a');
  const rows = page.locator('.block.tr');
  const pageBox = async () => {
    const p = (await page.locator('.page').boundingBox())!;
    const pad = await page.locator('.page').evaluate((el) => [parseFloat(getComputedStyle(el).paddingLeft), parseFloat(getComputedStyle(el).paddingRight)]);
    return { left: p.x + pad[0], right: p.x + p.width - pad[1] };
  };
  await type(page, B + 'tablecenter');
  await page.keyboard.press('Enter');
  const { left, right } = await pageBox();
  await expect.poll(async () => {
    const r = (await rows.first().boundingBox())!;
    return Math.round(r.x - left - (right - r.x - r.width));
  }).toBeLessThanOrEqual(2);
  const xs = await rows.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().x)));
  expect(new Set(xs).size).toBe(1);
  await page.locator('.toolbar .b-format').click();
  await choose(page, 'table at the right');
  await expect.poll(async () => {
    const r = (await rows.first().boundingBox())!;
    return Math.round(right - r.x - r.width);
  }).toBeLessThanOrEqual(1);
  // (typing in it still goes where the caret shows)
  await type(page, 'bc');
  expect(await ed(page, (e) => e.doc.blocks.find((b: any) => b.kind === 'tr').items.filter((i: any) => !i.cell).map((i: any) => i.ch).join(''))).toMatch(/^abc/);
});

test('tab indents a paragraph a step, shift+tab takes it back, and its text moves with it', async ({ page }) => {
  await type(page, 'an aside');
  const x = () => page.locator('.page > .block').first().locator('.ch').first().evaluate((el) => Math.round(el.getBoundingClientRect().x));
  const at = await x();
  await page.keyboard.press('Tab');
  expect(await ed(page, (e) => e.blk.indent)).toBe(1);
  expect(await x()).toBeGreaterThan(at + 10);
  await page.keyboard.press('Shift+Tab');
  expect(await ed(page, (e) => e.blk.indent)).toBeUndefined();
  expect(await x()).toBe(at);
});

test('space before steps through half a line, one and two, then back to the usual', async ({ page }) => {
  await type(page, 'one');
  await page.keyboard.press('Enter');
  await type(page, 'two');
  const pad = () => page.locator('.page > .block').nth(1).evaluate((el) => parseFloat(getComputedStyle(el).paddingTop));
  const lh = await page.locator('.page > .block').nth(1).evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
  const step = async () => {
    await page.locator('.toolbar .b-format').click();
    await page.locator('.dmenu .opt', { hasText: /^space before/ }).click();
  };
  await step();
  expect(Math.round(await pad())).toBe(Math.round(lh / 2));
  await step();
  expect(Math.round(await pad())).toBe(Math.round(lh));
  await page.locator('.toolbar .b-format').click();
  await expect(page.locator('.dmenu .opt', { hasText: /^space before: 1 line/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await step();
  await step();
  expect(await ed(page, (e) => e.blk.before)).toBeUndefined();
  expect(await pad()).toBe(0);
});

/** The note's first line as text. */
const line = (page: Page) => ed(page, (e) => e.doc.blocks[0].items.map((i: any) => i.ch).join(''));
/** Select the last `n` characters typed. */
const selectBack = async (page: Page, n: number) => {
  for (let i = 0; i < n; i++) await page.keyboard.press('Shift+ArrowLeft');
};

test('ctrl+u underlines the selection between ++ markers, and again takes them off', async ({ page }) => {
  await type(page, 'mind this');
  await selectBack(page, 4);
  await page.keyboard.press('Control+u');
  expect(await line(page)).toBe('mind ++this++');
  await expect(page.locator('.ch.u')).toHaveCount(4);
  await page.keyboard.press('Control+u');
  expect(await line(page)).toBe('mind this');
});

test('the format menu raises and lowers text: 2^nd^ and H~2~O', async ({ page }) => {
  await type(page, '2nd');
  await selectBack(page, 2);
  await page.locator('.toolbar .b-format').click();
  await choose(page, 'superscript');
  expect(await line(page)).toBe('2^nd^');
  await expect(page.locator('.ch.sup')).toHaveCount(2);
  const [big, small] = await Promise.all([page.locator('.ch').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize)), page.locator('.ch.sup').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize))]);
  expect(small).toBeLessThan(big);
});

test('selected text coloured red stays red as you type on from it, and clear formatting takes it all off', async ({ page }) => {
  await type(page, 'a **warning** here');
  await selectBack(page, 13);
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await page.locator('.toolbar .b-format').click();
  await choose(page, 'red text');
  const red = await page.evaluate(() => getComputedStyle(document.querySelector('.page')!).getPropertyValue('--ink-red').trim());
  const colour = await page.locator('.ch.k-red').first().evaluate((el) => getComputedStyle(el).color);
  expect(colour).toBe(await page.evaluate((c) => {
    const d = document.createElement('span');
    d.style.color = c;
    document.body.append(d);
    const out = getComputedStyle(d).color;
    d.remove();
    return out;
  }, red));
  // (the caret at the end of the red text: typing goes on in red)
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('End');
  await selectBack(page, 5);
  await page.keyboard.press('ArrowLeft');
  await type(page, '!');
  expect(await ed(page, (e) => e.doc.blocks[0].items.filter((i: any) => i.k === 'red').length)).toBe(12);
  // clear formatting: the bold's markers and the colour go
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await type(page, B + 'clearformatting');
  await page.keyboard.press('Enter');
  expect(await line(page)).toBe('a warning! here');
  expect(await ed(page, (e) => e.doc.blocks[0].items.some((i: any) => i.k))).toBe(false);
});

test('more colours… colours the selected text in a colour typed as #rrggbb, which is kept among the colours to pick', async ({ page }) => {
  await type(page, 'a navy word');
  await page.keyboard.press('Control+ArrowLeft');
  await selectBack(page, 5);
  await page.locator('.toolbar .b-format').click();
  await choose(page, 'more colours…');
  const picker = page.locator('.cpick');
  await expect(picker).toBeVisible();
  // (the field has the keys: what's typed there isn't the note's)
  await page.keyboard.type('#123456');
  await expect(picker.locator('.preview')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(picker).toBeHidden();
  expect(await line(page)).toBe('a navy word');
  expect(await ed(page, (e) => e.doc.blocks[0].items.map((i: any) => (i.k ? i.ch : '')).join(''))).toBe('navy ');
  expect(await page.locator('.ch.k-123456').first().evaluate((el) => getComputedStyle(el).color)).toBe('rgb(18, 52, 86)');
  // (remembered: offered the next time, here and in another note)
  expect(await ed(page, (e) => e.globalConfig.recentColours)).toEqual(['#123456']);
  await page.locator('.toolbar .b-format').click();
  await choose(page, 'more colours…');
  await expect(picker.locator('.sw[aria-label="#123456"]')).toBeVisible();
  // a swatch clicked takes its colour at once; esc leaves it as it was
  await picker.locator('.sw[aria-label="green"]').click();
  await expect(picker).toBeHidden();
  expect(await ed(page, (e) => e.doc.blocks[0].items.filter((i: any) => i.k === 'green').length)).toBe(5);
  await page.locator('.toolbar .b-format').click();
  await choose(page, 'more colours…');
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  expect(await line(page)).toBe('a navy word');
  // one undo for each colour
  await page.keyboard.press('Control+z');
  expect(await ed(page, (e) => e.doc.blocks[0].items.filter((i: any) => i.k === '#123456').length)).toBe(5);
  await page.keyboard.press('Control+z');
  expect(await ed(page, (e) => e.doc.blocks[0].items.some((i: any) => i.k))).toBe(false);
});

test('highlight colour… highlights the selected text in a colour, ==…== put round it, and one undo takes both off', async ({ page }) => {
  await type(page, 'a key idea');
  await page.keyboard.press('Control+ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await selectBack(page, 3);
  await page.locator('.toolbar .b-format').click();
  await choose(page, 'highlight colour…');
  await page.locator('.cpick .sw[aria-label="#80deea"]').click();
  expect(await line(page)).toBe('a ==key== idea');
  const lit = page.locator('.ch.hl.hk-80deea');
  await expect(lit).toHaveCount(3);
  const bg = await lit.first().evaluate((el) => getComputedStyle(el).backgroundColor);
  const usual = await page.evaluate(() => {
    const d = Object.assign(document.createElement('span'), { className: 'ch hl' });
    document.querySelector('.page')!.append(d);
    const out = getComputedStyle(d).backgroundColor;
    d.remove();
    return out;
  });
  expect(bg).not.toBe(usual);
  // typed on inside it: the same colour
  await page.keyboard.press('ArrowRight');
  await type(page, 's');
  expect(await line(page)).toBe('a ==keys== idea');
  await expect(lit).toHaveCount(4);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await line(page)).toBe('a key idea');
});

test('a long press on selected text puts its colour and its highlight in the ring menu', async ({ page }) => {
  await type(page, 'pen colours');
  await selectBack(page, 7);
  const r = await rectOfText(page, 'colours');
  // (a long press is a right-click from a touch screen)
  await page.evaluate(([x, y]) => document.elementFromPoint(x, y)!.dispatchEvent(new PointerEvent('contextmenu', { pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true })), [r.cx, r.cy]);
  await tapRing(page, 'text colour');
  await tapRing(page, 'purple');
  expect(await ed(page, (e) => e.doc.blocks[0].items.filter((i: any) => i.k === 'purple').length)).toBe(7);
  await page.evaluate(([x, y]) => document.elementFromPoint(x, y)!.dispatchEvent(new PointerEvent('contextmenu', { pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true })), [r.cx, r.cy]);
  await tapRing(page, 'highlight');
  await tapRing(page, 'more…');
  await expect(page.locator('.cpick')).toBeVisible();
  await page.locator('.cpick .sw[aria-label="#ffd54f"]').click();
  expect(await line(page)).toBe('pen ==colours==');
  await expect(page.locator('.ch.hl.hk-ffd54f')).toHaveCount(7);
});

// ── images ──

/** A 1×1 GIF, short enough to type. */
const DOT = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs=';

test('![caption](address) typed alone on a line becomes the image, the caption under it', async ({ page }) => {
  await type(page, `![a dot](${DOT})`);
  await expect(page.locator('.figure img')).toHaveCount(1);
  expect(await ed(page, (e) => [e.doc.blocks[0].kind, e.doc.blocks[0].src, e.doc.blocks[0].items.map((i: any) => i.ch).join(''), e.b])).toEqual(['img', DOT, 'a dot', 1]);
  // (one undo step takes it back to the text)
  await page.keyboard.press('Control+z');
  expect(await ed(page, (e) => e.doc.blocks[0].kind)).toBe('p');
});

test('typed in a line of text, ![](address) is an image in the line, the height of the text', async ({ page }) => {
  await type(page, `see ![](${DOT}) here`);
  await expect(page.locator('.ch .iimg')).toHaveCount(1);
  expect(await line(page)).toBe('see ￼ here');
  const [img, ch] = await Promise.all([page.locator('.iimg').boundingBox(), page.locator('.ch').first().boundingBox()]);
  expect(img!.height).toBeGreaterThan(ch!.height * 0.6);
  expect(img!.height).toBeLessThan(ch!.height * 1.6);
});

test('the toolbar’s image menu takes an image’s link in a field, and enter puts it in', async ({ page }) => {
  await page.locator('.toolbar .b-image').click();
  await choose(page, 'image from a link');
  const field = page.getByLabel('image address');
  await expect(field).toBeFocused();
  await field.fill(DOT);
  await field.press('Enter');
  await expect(field).toHaveCount(0);
  await expect(page.locator('.figure img')).toHaveCount(1);
  expect(await ed(page, (e) => e.doc.blocks[0].src)).toBe(DOT);
});

test('an image the text wraps round: the paragraph after it runs beside it', async ({ page }) => {
  await image(page);
  await type(page, 'words that wrap round the picture at the left, '.repeat(3));
  await page.keyboard.press('Control+Home');
  expect(await ed(page, (e) => e.blk.kind)).toBe('img');
  await page.locator('.toolbar .b-format').click();
  await choose(page, 'wrap text, image at the left');
  const [img, first] = await Promise.all([page.locator('.figure img').boundingBox(), page.locator('.page > .block').nth(1).locator('.ch').first().boundingBox()]);
  expect(first!.x).toBeGreaterThan(img!.x + img!.width);
  expect(first!.y).toBeLessThan(img!.y + img!.height);
  await type(page, B + 'nowrap');
  await page.keyboard.press('Enter');
  expect(await ed(page, (e) => e.doc.blocks[0].float)).toBeUndefined();
});

test('with images from links off, an image from a link in a note isn’t loaded, so its site can’t tell the note was opened', async ({ page }) => {
  let asked = 0;
  await page.route('https://pictures.example/**', (r) => (asked++, r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>' })));
  const show = (src: string) =>
    page.evaluate((src) => {
      const e = (window as any).__nx.ed;
      e.doc.blocks = [{ id: 'im', kind: 'img', items: [], src }, { id: 'p1', kind: 'p', items: [] }];
      e.b = 1;
      e.o = 0;
      e.touch();
    }, src);
  await page.evaluate(() => (window as any).__nx.ed.updateConfig({ linkImages: false }));
  await show('https://pictures.example/a.gif');
  await page.waitForTimeout(400);
  await expect(page.locator('.figure img')).toHaveAttribute('alt', 'image from a link, not loaded');
  expect(asked).toBe(0);
  // (on, as it is unless turned off: the browser loads it)
  await page.evaluate(() => (window as any).__nx.ed.updateConfig({ linkImages: true }));
  await expect.poll(() => page.locator('.figure img').evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
  expect(asked).toBe(1);
});

test('markdown images pasted in become images', async ({ page }) => {
  await page.evaluate((dot) => (window as any).__nx.ed.clipboard.pasteText(`a ![](${dot}) b`), DOT);
  await expect(page.locator('.ch .iimg')).toHaveCount(1);
  expect(await line(page)).toBe('a ￼ b');
});

test('the selected text in a typeface or a size of its own: from the palette, typed on in, and in LaTeX', async ({ page }) => {
  await type(page, 'a big word');
  for (let k = 0; k < 4; k++) await page.keyboard.press('Shift+ArrowLeft');
  await type(page, String.fromCharCode(92) + 'textlarger');
  await page.keyboard.press('Enter');
  await expect(page.locator('.status .msg, .toast')).toContainText('large text');
  await type(page, String.fromCharCode(92) + 'textlarger');
  await page.keyboard.press('Enter');
  await type(page, String.fromCharCode(92) + 'seriftext');
  await page.keyboard.press('Enter');
  await expect(page.locator('.ch.fz-Large.ff-serif')).toHaveCount(4);
  // (typed on after it, in the same)
  await page.keyboard.press('End');
  await type(page, 's');
  await expect(page.locator('.ch.fz-Large.ff-serif')).toHaveCount(5);
  const tex = await page.evaluate(() => (window as any).__nx.tex() as string);
  expect(tex).toContain('a big {\\Large \\textrm{words}}');
  // back to the usual
  for (let k = 0; k < 5; k++) await page.keyboard.press('Shift+ArrowLeft');
  await type(page, String.fromCharCode(92) + 'clearformatting');
  await page.keyboard.press('Enter');
  await expect(page.locator('.ch.fz-Large, .ch.ff-serif')).toHaveCount(0);
});

test('a bulleted list in another style of bullet, and a numbered one numbered with its levels together; new items go on in them', async ({ page }) => {
  await type(page, '- one');
  await page.keyboard.press('Enter');
  await type(page, 'two');
  await type(page, String.fromCharCode(92) + 'bullets');
  await page.keyboard.press('Enter');
  await expect(page.locator('.block.li[data-bullet="dot"]')).toHaveCount(2);
  await type(page, String.fromCharCode(92) + 'bullets');
  await page.keyboard.press('Enter');
  await expect(page.locator('.block.li[data-bullet="circle"]')).toHaveCount(2);
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await type(page, 'three');
  await expect(page.locator('.block.li[data-bullet="circle"]')).toHaveCount(3);
  // a numbered list, nested, numbered 1., 1.1., 2.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await type(page, '1. first');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await type(page, 'inner');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+Tab');
  await type(page, 'second');
  await type(page, String.fromCharCode(92) + 'numberlevels');
  await page.keyboard.press('Enter');
  expect(await page.locator('.block.ol').evaluateAll((els) => els.map((e) => e.getAttribute('data-n')))).toEqual(['1.', '1.1.', '2.']);
  const tex = await page.evaluate(() => (window as any).__nx.tex() as string);
  expect(tex).toContain('\\begin{itemize}[label=$\\circ$]');
  expect(tex).toContain('\\begin{enumerate}[label*=\\arabic*.]');
});
