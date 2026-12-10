// The toolbar and the status bar: the toolbar's buttons do what their keys do (without
// taking the caret off the page), it fades while typing, and both bars can be hidden.
import { test, expect, open, fresh, type, text, ed, until } from './helpers';
import type { Page } from '@playwright/test';

const button = (page: Page, id: string) => page.locator(`.toolbar .b-${id}`);

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

test('the toolbar is there, with the file menu and every button, each with its keys', async ({ page }) => {
  await expect(page.locator('.toolbar')).toBeVisible();
  await expect(button(page, 'files')).toHaveText('file');
  for (const id of ['explorer', 'files', 'math', 'draw', 'image', 'find', 'pdf', 'settings', 'help', 'hide']) await expect(button(page, id)).toBeVisible();
  await expect(button(page, 'find')).toHaveAttribute('data-tip-key', 'ctrl+f');
  await expect(button(page, 'draw')).toHaveAttribute('data-tip-key', 'ctrl+d');
  // hovering shows what it does and its keys
  await button(page, 'find').hover();
  await expect(page.locator('.tip')).toContainText('find');
  await expect(page.locator('.tip')).toContainText('ctrl+f');
});

test('math puts a formula where the caret is, and typing goes into it', async ({ page }) => {
  await type(page, 'area ');
  await button(page, 'math').click();
  expect(await ed(page, (e) => e.mode)).toBe('math');
  await type(page, 'r^2');
  await type(page, '$');
  await type(page, ' grows');
  expect(await text(page)).toBe('area $r^{2}$ grows');
});

test('the buttons leave the caret where it was', async ({ page }) => {
  await type(page, 'one two');
  await page.keyboard.press('Home');
  const before = await ed(page, (e) => [e.b, e.o]);
  await button(page, 'find').click();
  await page.keyboard.press('Escape');
  expect(await ed(page, (e) => [e.b, e.o])).toEqual(before);
  await type(page, 'X');
  expect(await text(page)).toBe('Xone two');
});

test('draw opens the draw menu', async ({ page }) => {
  await type(page, 'something');
  await button(page, 'draw').click();
  await expect(page.locator('.palette')).toBeVisible();
  await expect(page.locator('.palette .opt').first()).toBeVisible();
  await page.keyboard.press('Escape');
});

test('find, settings and help open their panels', async ({ page }) => {
  await button(page, 'find').click();
  await expect(page.locator('.findbar')).toBeVisible();
  await page.keyboard.press('Escape');
  await button(page, 'settings').click();
  await expect(page.locator('.scrim .panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.scrim .panel')).toHaveCount(0);
  const help = await button(page, 'help').boundingBox();
  await button(page, 'help').click();
  await expect(page.locator('.help')).toBeVisible();
  // a click outside it (on ? again, say) closes it
  await page.mouse.click(help!.x + help!.width / 2, help!.y + help!.height / 2);
  await expect(page.locator('.help')).toHaveCount(0);
});

/** An entry of the toolbar's files menu, clicked. */
async function fromFiles(page: Page, entry: string) {
  await button(page, 'files').click();
  await page.locator('.dmenu .opt', { hasText: entry }).first().click();
}

test('the file menu: recent notes lists the notes; new note starts one', async ({ page }) => {
  await type(page, 'first');
  await expect.poll(() => ed(page, (e) => e.dirty)).toBe(false);
  await fromFiles(page, 'recent notes…');
  await expect(page.locator('.panel .row .name').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await fromFiles(page, 'new note');
  await page.keyboard.press('Enter');
  await expect.poll(() => text(page)).toBe('');
});

test('the file menu keeps its width as the mouse goes over its entries, the widest too', async ({ page }) => {
  await type(page, 'a note with a name long enough to be the widest entry in the menu');
  await expect.poll(() => ed(page, (e) => e.dirty)).toBe(false);
  await page.keyboard.press('Control+n');
  // (the new note's setup: Enter takes the preset chosen)
  await page.keyboard.press('Enter');
  await button(page, 'files').click();
  const menu = page.locator('.dmenu');
  await expect(menu).toBeVisible();
  const width = async () => (await menu.boundingBox())!.width;
  const before = await width();
  for (const opt of await menu.locator('.opt').all()) {
    await opt.hover();
    expect(await width()).toBe(before);
  }
});

test('in a browser tab, which keeps ctrl+n for a new window, alt+n starts a new note and the menus say so', async ({ page }) => {
  await type(page, 'first');
  await page.keyboard.press('Alt+n');
  // (the new note's setup: Enter takes the preset chosen)
  await page.keyboard.press('Enter');
  await expect.poll(() => text(page)).toBe('');
  await type(page, 'second');
  expect(await text(page)).toBe('second');
  await button(page, 'files').click();
  await expect(page.locator('.dmenu .opt', { hasText: 'new note' }).first()).toContainText('alt+n');
  await page.keyboard.press('Escape');
  // (installed as an app, the window passes ctrl+n on: that's the one shown)
  await page.evaluate(() => {
    const was = window.matchMedia;
    window.matchMedia = (q: string) => (q.includes('standalone') ? ({ matches: true } as MediaQueryList) : was.call(window, q));
  });
  await button(page, 'files').click();
  await expect(page.locator('.dmenu .opt', { hasText: 'new note' }).first()).toContainText('ctrl+n');
});

test('pdf, in the browser, saves a PDF file (no print dialog: there is no printing)', async ({ page }) => {
  await page.evaluate(() => {
    (window as any).__prints = 0;
    window.print = () => void (window as any).__prints++;
    // (what's downloaded, kept to look at)
    const make = URL.createObjectURL;
    URL.createObjectURL = (b: Blob | MediaSource) => (((window as any).__blob = b), make(b));
  });
  await type(page, 'a short note with $x^2$ in it');
  await expect(button(page, 'print')).toHaveCount(0);
  await expect(button(page, 'pdf')).toHaveAttribute('data-tip-key', 'ctrl+p');
  const download = page.waitForEvent('download', { timeout: 60_000 });
  await button(page, 'pdf').click();
  await page.locator('[role=dialog] button.primary').click();
  const d = await download;
  expect(d.suggestedFilename()).toBe('a short note with x² in it.pdf');
  expect(await page.evaluate(() => (window as any).__blob.slice(0, 5).text())).toBe('%PDF-');
  // (the paper layout undone, no dialog opened)
  expect(await page.evaluate(() => (window as any).__prints)).toBe(0);
  await expect(page.locator('.nx-page-push')).toHaveCount(0);
  // (once the finished sheets have shown a moment)
  await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('nx-print'))).toBe(false);
});

test('save from the file menu downloads the note in the browser', async ({ page }) => {
  await type(page, 'keep');
  const download = page.waitForEvent('download');
  await fromFiles(page, 'download');
  expect((await download).suggestedFilename()).toBe('keep.ntx');
});

test('the toolbar fades while typing and comes back when the mouse moves', async ({ page }) => {
  await page.mouse.move(500, 400);
  await type(page, 'typing along');
  await expect(page.locator('.toolbar')).toHaveClass(/quiet/);
  await page.mouse.move(520, 410);
  await expect(page.locator('.toolbar')).not.toHaveClass(/quiet/);
  // shortcuts and arrows don't fade it
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Control+a');
  await expect(page.locator('.toolbar')).not.toHaveClass(/quiet/);
});

test('faded, the toolbar gives its room to the note, which shows where it was; the text stays put as it goes and comes back', async ({ page }) => {
  await page.mouse.move(500, 400);
  for (let i = 0; i < 40; i++) {
    await type(page, `line ${i}`);
    await page.keyboard.press('Enter');
  }
  const at = () =>
    page.evaluate(() => {
      const scroller = document.querySelector('.scroller')!.getBoundingClientRect();
      const caret = document.querySelector('.caret')!.getBoundingClientRect();
      // the first line of the note that shows, and where
      const line = [...document.querySelectorAll('.page .block')].find((b) => b.getBoundingClientRect().bottom > scroller.top)!;
      return { top: scroller.top, caret: caret.top, line: line.textContent, lineTop: line.getBoundingClientRect().top };
    });
  // (typing all along: it's gone already; the mouse brings it back)
  await page.mouse.move(520, 410);
  await expect.poll(async () => (await at()).top).toBeGreaterThan(20);
  await type(page, 'x');
  await page.waitForTimeout(100);
  const fading = await at();
  expect(fading.top).toBeGreaterThan(20);
  // faded out: the note from the top of the window, as it was on the screen
  await expect.poll(async () => (await at()).top, { timeout: 3000 }).toBeLessThan(1);
  const gone = await at();
  expect(Math.abs(gone.caret - fading.caret)).toBeLessThan(0.5);
  const lineThen = await page.evaluate((t) => [...document.querySelectorAll('.page .block')].find((b) => b.textContent === t)!.getBoundingClientRect().top, fading.line);
  expect(Math.abs(lineThen - fading.lineTop)).toBeLessThan(0.5);
  // (and where the bar was, the lines above)
  expect(gone.lineTop).toBeLessThan(fading.lineTop);
  // back: as it was
  await page.mouse.move(500, 400);
  await expect.poll(async () => (await at()).top).toBeGreaterThan(20);
  const back = await at();
  expect(Math.abs(back.caret - fading.caret)).toBeLessThan(0.5);
  expect(back.line).toBe(fading.line);
  expect(Math.abs(back.lineTop - fading.lineTop)).toBeLessThan(0.5);
});

test('at the top of a note the text stays put too as the toolbar goes and comes back', async ({ page }) => {
  await page.mouse.move(500, 400);
  await type(page, 'at the top');
  const caret = () => page.evaluate(() => document.querySelector('.caret')!.getBoundingClientRect().top);
  await page.waitForTimeout(300);
  const was = await caret();
  await expect.poll(() => page.evaluate(() => document.querySelector('.scroller')!.getBoundingClientRect().top), { timeout: 3000 }).toBeLessThan(1);
  expect(Math.abs((await caret()) - was)).toBeLessThan(0.5);
  await page.mouse.move(520, 410);
  await expect.poll(() => page.evaluate(() => document.querySelector('.scroller')!.getBoundingClientRect().top)).toBeGreaterThan(20);
  expect(Math.abs((await caret()) - was)).toBeLessThan(0.5);
});

test('with two panes, their names fade with the toolbar and both pages reach up under them, the text staying put', async ({ page }) => {
  await page.mouse.move(500, 400);
  for (let i = 0; i < 30; i++) {
    await type(page, `line ${i}`);
    await page.keyboard.press('Enter');
  }
  await type(page, String.fromCharCode(92) + 'duplicate');
  await page.keyboard.press('Enter');
  await expect(page.locator('.pane')).toHaveCount(2);
  await page.mouse.move(520, 410);
  const tops = () => page.evaluate(() => [...document.querySelectorAll('.scroller')].map((s) => s.getBoundingClientRect().top));
  const caret = () => page.evaluate(() => [...document.querySelectorAll('.caret')].map((c) => c.getBoundingClientRect().top));
  await expect.poll(async () => Math.min(...(await tops()))).toBeGreaterThan(40);
  await type(page, 'x');
  await page.waitForTimeout(200);
  const was = await caret();
  await expect.poll(async () => Math.max(...(await tops())), { timeout: 3000 }).toBeLessThan(1);
  await expect(page.locator('.phead').first()).toHaveCSS('opacity', '0');
  (await caret()).forEach((y, k) => expect(Math.abs(y - was[k])).toBeLessThan(0.5));
  // back, and a pane's name still closes it where it was
  await page.mouse.move(500, 400);
  await expect.poll(async () => Math.min(...(await tops()))).toBeGreaterThan(40);
  (await caret()).forEach((y, k) => expect(Math.abs(y - was[k])).toBeLessThan(0.5));
  await page.locator('.pane').nth(1).locator('.phead .close').click();
  await expect(page.locator('.pane')).toHaveCount(1);
});

test('a finger on the faded toolbar brings it back rather than pressing the button no one can see', async ({ page }) => {
  await page.mouse.move(500, 400);
  await type(page, 'typing along');
  await expect(page.locator('.toolbar')).toHaveClass(/quiet/);
  await page.locator('.toolbar .b-find').evaluate((b) => {
    const r = b.getBoundingClientRect(), at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true };
    b.dispatchEvent(new PointerEvent('pointerdown', { ...at, pointerType: 'touch', pointerId: 7, isPrimary: true, buttons: 1 }));
    b.dispatchEvent(new PointerEvent('pointerup', { ...at, pointerType: 'touch', pointerId: 7, isPrimary: true }));
    b.dispatchEvent(new MouseEvent('click', at));
  });
  await expect(page.locator('.toolbar')).not.toHaveClass(/quiet/);
  expect(await ed(page, (e) => !!e.find)).toBe(false);
  // with the toolbar there, a tap presses it
  await page.locator('.toolbar .b-find').click();
  expect(await ed(page, (e) => !!e.find)).toBe(true);
});

test('set to stay, it stays while typing', async ({ page }) => {
  await page.evaluate(() => (window as any).__nx.ed.updateConfig({ ui: { toolbar: true, fadeToolbar: false, statusBar: true } }));
  await type(page, 'typing along');
  await expect(page.locator('.toolbar')).not.toHaveClass(/quiet/);
});

test('▴ hides the toolbar, \\toolbar brings it back, and it stays as set after a reload', async ({ page }) => {
  await button(page, 'hide').click();
  await expect(page.locator('.toolbar')).toHaveCount(0);
  // the note's name moves to the status bar
  await expect(page.locator('.status .file')).toContainText('New Note');
  await page.reload();
  await until(page, () => (window as any).__nx);
  await expect(page.locator('.toolbar')).toHaveCount(0);
  await type(page, '\\toolbar');
  await page.keyboard.press('Enter');
  await expect(page.locator('.toolbar')).toBeVisible();
  await expect(page.locator('.status .file')).toHaveCount(0);
});

test('the status bar can be hidden; messages then show in the corner', async ({ page }) => {
  await type(page, '\\statusbar');
  await page.keyboard.press('Enter');
  await expect(page.locator('.status')).toHaveCount(0);
  await page.evaluate(() => (window as any).__nx.ed.flash('saved somewhere'));
  await expect(page.locator('.toast')).toHaveText('saved somewhere');
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 6000 });
  await page.reload();
  await until(page, () => (window as any).__nx);
  await expect(page.locator('.status')).toHaveCount(0);
});

test('both bars from the settings', async ({ page }) => {
  await page.keyboard.press('Control+,');
  await page.locator('.scrim .tab', { hasText: 'app' }).click();
  const row = (label: string) => page.locator('.scrim .row', { has: page.locator('.label', { hasText: new RegExp(`^${label}$`) }) });
  await row('toolbar').click();
  await expect(page.locator('.toolbar')).toHaveCount(0);
  await row('status bar').click();
  await expect(page.locator('.status')).toHaveCount(0);
  await row('toolbar').click();
  await row('status bar').click();
  await expect(page.locator('.toolbar')).toBeVisible();
  await expect(page.locator('.status')).toBeVisible();
});

test('with both bars hidden the page fills the window', async ({ page }) => {
  const before = await page.locator('.scroller').evaluate((e) => e.getBoundingClientRect().height);
  await page.evaluate(() => (window as any).__nx.ed.updateConfig({ ui: { toolbar: false, fadeToolbar: true, statusBar: false } }));
  await expect(page.locator('.toolbar')).toHaveCount(0);
  const after = await page.locator('.scroller').evaluate((e) => e.getBoundingClientRect().height);
  expect(after).toBe(800);
  expect(after).toBeGreaterThan(before);
});

test('narrow windows show the glyphs only, and they still work', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 700 });
  await expect(button(page, 'find').locator('.l')).toBeHidden();
  await button(page, 'find').click();
  await expect(page.locator('.findbar')).toBeVisible();
  // nothing spills out of the bar
  const fits = await page.locator('.toolbar').evaluate((e) => e.scrollWidth <= e.clientWidth);
  expect(fits).toBe(true);
});

test('the toolbar is not printed', async ({ page }) => {
  await page.evaluate(() => (window as any).__nx.ed.paper.beginPrint());
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.toolbar')).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => (window as any).__nx.ed.paper.endPrint());
});

test('with the draw menu open, another button closes it and does its thing', async ({ page }) => {
  await type(page, 'something');
  await button(page, 'draw').click();
  await expect(page.locator('.palette')).toBeVisible();
  await button(page, 'find').click();
  await expect(page.locator('.palette')).toHaveCount(0);
  await expect(page.locator('.findbar')).toBeVisible();
  expect(await ed(page, (e) => e.mode)).not.toBe('palette');
});

test('draw again closes the draw menu', async ({ page }) => {
  await type(page, 'something');
  await button(page, 'draw').click();
  await expect(page.locator('.palette')).toBeVisible();
  await button(page, 'draw').click();
  await expect(page.locator('.palette')).toHaveCount(0);
  // and typing goes to the page again
  await type(page, '!');
  expect(await text(page)).toBe('something!');
});

test('with the right-click menu open, a button closes it and acts', async ({ page }) => {
  await type(page, 'area ');
  await page.locator('.block').first().click({ button: 'right' });
  await expect(page.locator('.dmenu')).toBeVisible();
  await button(page, 'math').click();
  await expect(page.locator('.dmenu')).toHaveCount(0);
  expect(await ed(page, (e) => e.mode)).toBe('math');
});

test('with settings open, help closes them and opens; settings again just closes', async ({ page }) => {
  await button(page, 'settings').click();
  await expect(page.locator('.scrim .panel')).toBeVisible();
  await button(page, 'help').click();
  await expect(page.locator('.scrim .panel')).toHaveCount(0);
  await expect(page.locator('.help')).toBeVisible();
  await button(page, 'settings').click();
  await expect(page.locator('.help')).toHaveCount(0);
  await expect(page.locator('.scrim .panel')).toBeVisible();
  await button(page, 'settings').click();
  await expect(page.locator('.scrim .panel')).toHaveCount(0);
});

test('the files button opens and closes its menu; with the notes list open, its new note closes the list and starts a note', async ({ page }) => {
  await type(page, 'kept');
  await expect.poll(() => ed(page, (e) => e.dirty)).toBe(false);
  await button(page, 'files').click();
  await expect(page.locator('.dmenu')).toBeVisible();
  await button(page, 'files').click();
  await expect(page.locator('.dmenu')).toHaveCount(0);
  await page.keyboard.press('Control+o');
  await expect(page.locator('.panel .list')).toBeVisible();
  await fromFiles(page, 'new note');
  // (the new note's setup: Enter takes the preset chosen)
  await page.keyboard.press('Enter');
  await expect(page.locator('.panel .list')).toHaveCount(0);
  await expect.poll(() => text(page)).toBe('');
});

test('the buttons stay put as the note is saved and changed', async ({ page }) => {
  const at = () => button(page, 'draw').boundingBox().then((b) => b!.x);
  await expect.poll(() => ed(page, (e) => e.dirty)).toBe(false);
  const saved = await at();
  await type(page, 'x');
  expect(await ed(page, (e) => e.dirty)).toBe(true);
  expect(await at()).toBe(saved);
  await expect.poll(() => ed(page, (e) => e.dirty)).toBe(false);
  expect(await at()).toBe(saved);
});

test('focus mode hides both bars and fades the other paragraphs; again, all as it was, the settings untouched', async ({ page }) => {
  await type(page, 'one');
  await page.keyboard.press('Enter');
  await type(page, 'two');
  const opacity = (n: number) => page.locator('.block').nth(n).evaluate((e) => Number(getComputedStyle(e).opacity));
  await page.keyboard.press('Control+Shift+f');
  await expect(page.locator('.toolbar')).toBeHidden();
  await expect(page.locator('.status')).toBeHidden();
  await expect.poll(() => opacity(0)).toBeLessThan(0.5);
  expect(await opacity(1)).toBe(1);
  // (the caret goes up: that paragraph comes forward)
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => opacity(0)).toBe(1);
  await expect.poll(() => opacity(1)).toBeLessThan(0.5);
  expect(await ed(page, (e) => [e.globalConfig.ui.toolbar, e.globalConfig.ui.statusBar])).toEqual([true, true]);
  await page.keyboard.press('Control+Shift+f');
  await expect(page.locator('.toolbar')).toBeVisible();
  await expect(page.locator('.status')).toBeVisible();
  await expect.poll(() => opacity(1)).toBe(1);
});

test('focus mode with fading off in the settings only hides the bars', async ({ page }) => {
  await type(page, 'one');
  await page.keyboard.press('Enter');
  await type(page, 'two');
  await page.evaluate(() => { const e = (window as any).__nx.ed; e.updateConfig({ ui: { ...e.globalConfig.ui, focusFade: false } }); });
  await page.keyboard.press('Control+Shift+f');
  await expect(page.locator('.toolbar')).toBeHidden();
  await page.waitForTimeout(400);
  expect(await page.locator('.block').first().evaluate((e) => Number(getComputedStyle(e).opacity))).toBe(1);
});

test('the toolbar’s words show while they fit, and only its symbols when they don’t; nothing runs off it', async ({ page }) => {
  for (const w of [1280, 1000, 900, 760, 620, 480]) {
    await page.setViewportSize({ width: w, height: 400 });
    await page.mouse.move(w / 2, 200);
    await page.waitForTimeout(150);
    const { words, over } = await page.evaluate(() => {
      const bar = document.querySelector('.toolbar')!, right = bar.getBoundingClientRect().right;
      const words = [...bar.querySelectorAll('.l')].some((l) => (l as HTMLElement).offsetWidth > 0);
      const over = [...bar.querySelectorAll('.b')].filter((b) => b.getBoundingClientRect().right > right + 0.5).map((b) => b.className);
      return { words, over };
    });
    expect(over, `${w}px: buttons past the edge`).toEqual([]);
    if (w >= 1280) expect(words, `${w}px: the words shown`).toBe(true);
    if (w <= 620) expect(words, `${w}px: the symbols only`).toBe(false);
  }
});

test('the toolbar’s \\ commands opens the palette, as \\ does (math’s in a formula), and again closes it', async ({ page }) => {
  const cmd = button(page, 'commands');
  await expect(cmd).toContainText('commands');
  await cmd.click();
  await expect(page.locator('.palette')).toBeVisible();
  expect(await ed(page, (e) => e.palette?.ctx)).toBe('text');
  await cmd.click();
  await expect(page.locator('.palette')).toHaveCount(0);
  await type(page, '$x');
  await cmd.click();
  expect(await ed(page, (e) => e.palette?.ctx)).toBe('math');
});

test('after a finger, the status bar tells of a finger held rather than a right-click', async ({ page }) => {
  await type(page, 'hello');
  const box = (await page.locator('.pane-note.active .page').boundingBox())!;
  await page.locator('.pane-note.active .page').dispatchEvent('pointerdown', { pointerType: 'touch', clientX: box.x + 40, clientY: box.y + 20, isPrimary: true, button: 0 });
  await page.locator('.pane-note.active .page').dispatchEvent('pointerup', { pointerType: 'touch', clientX: box.x + 40, clientY: box.y + 20, isPrimary: true, button: 0 });
  await page.mouse.move(box.x + 60, box.y + 30);
  await expect.poll(() => ed(page, (e) => e.pointer)).toBe('touch');
  await ed(page, (e) => (e.input = 'mouse'));
  await expect(page.locator('.status .keys')).toContainText('hold a finger still for the ring menu');
  await expect(page.locator('.status .keys')).not.toContainText('right-click');
});
