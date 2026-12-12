// Settings for all notes and a note's own: the two tabs of the settings panel.
import { test, expect, open, fresh, ed, type, text } from './helpers';
import type { Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

const row = (page: Page, label: string) => page.locator('.scrim .row', { has: page.locator('.label', { hasText: new RegExp(`^${label}$`) }) });
const fontSize = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--font-size').trim());

test('this note’s own text size: set in its tab, over all notes’; del puts it back to theirs', async ({ page }) => {
  await page.keyboard.press('Control+,');
  await page.keyboard.press('Tab');
  await expect(page.locator('.scrim .tab.on')).toHaveText('this note');
  // (as all notes have it: faded)
  await expect(row(page, 'text size').locator('.value')).toHaveClass(/inherited/);
  await row(page, 'text size').hover();
  await page.keyboard.press('ArrowRight');
  await expect(row(page, 'text size').locator('.value')).toContainText('17px');
  await expect(row(page, 'text size').locator('.value')).not.toHaveClass(/inherited/);
  expect(await fontSize(page)).toBe('17px');
  expect(await ed(page, (e) => [e.doc.settings, e.globalConfig.fontSize])).toEqual([{ fontSize: 17 }, 16]);
  await page.keyboard.press('Delete');
  await expect(row(page, 'text size').locator('.value')).toHaveClass(/inherited/);
  expect(await fontSize(page)).toBe('16px');
  expect(await ed(page, (e) => e.doc.settings)).toBeUndefined();
});

test('a change for all notes leaves what a note sets itself as it is', async ({ page }) => {
  await page.keyboard.press('Control+,');
  await page.locator('.scrim .tab', { hasText: 'this note' }).click();
  await row(page, 'close brackets').click();
  await page.locator('.scrim .tab', { hasText: 'app' }).click();
  await row(page, 'close brackets').click();
  await row(page, 'close brackets').click();
  await row(page, 'text size').locator('.value button').last().click();
  expect(await ed(page, (e) => [e.globalConfig.typing.pairBrackets, e.config.typing.pairBrackets, e.globalConfig.fontSize, e.config.fontSize])).toEqual([true, false, 17, 17]);
});

test('a note’s own setting is undone as an edit, and opening another note follows all notes again', async ({ page }) => {
  await page.keyboard.press('Control+,');
  // (the panel's keys are its own once it's open)
  await expect(page.locator('.scrim .tab.on')).toBeVisible();
  await page.keyboard.press('Tab');
  await row(page, 'text size').locator('.value button').last().click();
  await page.keyboard.press('Escape');
  // (each as it settles: the page's style follows a moment after, slower when the machine's busy)
  await expect.poll(() => fontSize(page)).toBe('17px');
  await page.keyboard.press('Control+z');
  await expect.poll(() => fontSize(page)).toBe('16px');
  await page.keyboard.press('Control+y');
  await expect.poll(() => fontSize(page)).toBe('17px');
  await fresh(page);
  await expect.poll(() => fontSize(page)).toBe('16px');
});

test('two tabs: the app and this note; tab goes from one to the other', async ({ page }) => {
  await page.keyboard.press('Control+,');
  await expect(page.locator('.scrim .tab.on')).toHaveText('app');
  // the app's: every setting, the bars and the config file as well as what a note can set
  await expect(row(page, 'toolbar')).toHaveCount(1);
  await expect(row(page, 'edit config file…')).toHaveCount(1);
  await expect(row(page, 'text size')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(page.locator('.scrim .tab.on')).toHaveText('this note');
  await expect(row(page, 'toolbar')).toHaveCount(0);
  await expect(row(page, 'text size')).toHaveCount(1);
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('.scrim .tab.on')).toHaveText('app');
});

test('settings are in categories: the sidebar follows the chosen one, and a click on one goes to it', async ({ page }) => {
  await page.keyboard.press('Control+,');
  const cats = page.locator('.scrim .cats .cat');
  await expect(cats.first()).toHaveText('appearance');
  await expect(page.locator('.scrim .cat.on')).toHaveText('appearance');
  await cats.filter({ hasText: 'drawing & pen' }).click();
  await expect(page.locator('.scrim .cat.on')).toHaveText('drawing & pen');
  await expect(page.locator('.scrim .row.sel .label')).toHaveText(/^snap to the grid$/);
  await expect(page.locator('.scrim .section[data-cat="drawing"]')).toBeInViewport();
  // pgdn: the next category; in this note, only those a note has settings in
  await page.keyboard.press('PageDown');
  await expect(page.locator('.scrim .cat.on')).toHaveText('interface');
  await page.keyboard.press('PageUp');
  await expect(page.locator('.scrim .cat.on')).toHaveText('drawing & pen');
  await page.keyboard.press('Tab');
  await expect(page.locator('.scrim .cat.on')).toHaveText('drawing & pen');
  await expect(cats.filter({ hasText: 'interface' })).toHaveCount(0);
});

test('typing finds a setting by its name or what it does; esc clears what was typed, then closes', async ({ page }) => {
  await page.keyboard.press('Control+,');
  await page.keyboard.type('pressure');
  await expect(page.locator('.scrim .search')).toHaveValue('pressure');
  await expect(page.locator('.scrim .list .row')).toHaveCount(1);
  await expect(page.locator('.scrim .row.sel .label')).toHaveText('pen pressure');
  await page.keyboard.press('ArrowRight');
  expect(await ed(page, (e) => e.globalConfig.sketch.pressure)).toBe(false);
  // (what it does: "thicker" is only in its description)
  await page.locator('.scrim .search').fill('thicker');
  await expect(page.locator('.scrim .row.sel .label')).toHaveText('pen pressure');
  await page.locator('.scrim .search').fill('zzz');
  await expect(page.locator('.scrim .none')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.scrim .search')).toHaveValue('');
  await expect(page.locator('.scrim .list .row').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.scrim')).toHaveCount(0);
});

test('substitutions are in both tabs, the app’s and this note’s', async ({ page }) => {
  await page.keyboard.press('Control+,');
  await expect(row(page, 'substitutions…')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(page.locator('.scrim .tab.on')).toHaveText('this note');
  await expect(row(page, 'substitutions…')).toHaveCount(1);
});

test('a note’s own line spacing, display formulas at the left and their numbers there too', async ({ page }) => {
  await page.keyboard.press('Control+,');
  await page.keyboard.press('Tab');
  await row(page, 'line spacing').locator('.value button').last().click();
  await row(page, 'display formulas').click();
  await row(page, 'formula numbers').click();
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('.page')!).lineHeight)).toBe(`${16 * 2.2}px`);
  expect(await ed(page, (e) => e.doc.settings)).toEqual({ lineHeight: 2.2, formulas: { align: 'left', numbers: 'left' } });
  await type(page, '$$x = 1');
  await page.keyboard.press('Escape');
  await type(page, String.fromCharCode(92) + 'number');
  await page.keyboard.press('Enter');
  await expect(page.locator('.eqn')).toHaveText('(1)');
  const at = await page.evaluate(() => {
    const m = document.querySelector('.math.display')!, n = m.querySelector('.eqn')!, k = m.querySelector('.katex-html, .katex')!.getBoundingClientRect();
    const box = m.getBoundingClientRect();
    return { num: n.getBoundingClientRect().left - box.left, formula: k.left - box.left, width: box.width };
  });
  expect(at.num).toBeLessThan(4);
  expect(at.formula).toBeLessThan(at.width / 4);
});

test('lists as you type, switched off: - and a space stay as typed', async ({ page }) => {
  await ed(page, (e) => e.updateConfig({ typing: { ...e.globalConfig.typing, listShortcuts: false } }));
  await type(page, '- not a list');
  expect(await ed(page, (e) => [e.blk.kind, e.blk.items.map((i: any) => i.ch).join('')])).toEqual(['p', '- not a list']);
});

test('the caret stays solid when "caret blinks" is off', async ({ page }) => {
  await type(page, 'a');
  await expect(page.locator('.caret.resting')).toHaveCount(1);
  await ed(page, (e) => e.updateConfig({ ui: { ...e.globalConfig.ui, caretBlink: false } }));
  await expect(page.locator('.caret.resting')).toHaveCount(0);
  await expect(page.locator('.caret')).toHaveCount(1);
});

test('a substitution for all notes switched off in this note: typed as it is here, still made in another note', async ({ page }) => {
  await page.keyboard.press('Control+,');
  await page.locator('.scrim .tab', { hasText: 'this note' }).click();
  await row(page, 'substitutions…').click();
  await expect(page.locator('.scrim .tab.on')).toHaveText('this note');
  const arrow = page.locator('.scrim .row', { has: page.locator('.trigger', { hasText: /^->$/ }) });
  // (as all notes have it: faded, and switched in place of removed)
  await expect(arrow).toHaveClass(/inherited/);
  await arrow.locator('.switch').click();
  await expect(arrow.locator('.switch')).toHaveText('off');
  expect(await ed(page, (e) => [e.doc.settings, e.globalConfig.snippets.text['->']])).toEqual([{ snippets: { text: { '->': false } } }, '→']);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  // undone as an edit
  await page.keyboard.press('Control+z');
  await expect.poll(() => ed(page, (e) => e.doc.settings)).toBeUndefined();
  await page.keyboard.press('Control+y');
  await expect.poll(() => ed(page, (e) => e.doc.settings)).toEqual({ snippets: { text: { '->': false } } });
  await type(page, 'a -> b');
  expect(await text(page)).toBe('a -> b');
  await fresh(page);
  await type(page, 'a -> b');
  expect(await text(page)).toBe('a → b');
});

test('a substitution added in this note works only in it, and a group switched for it alone', async ({ page }) => {
  await page.keyboard.press('Control+,');
  await page.locator('.scrim .tab', { hasText: 'this note' }).click();
  await row(page, 'substitutions…').click();
  await page.locator('.scrim .form .kind').click(); // (math → text)
  await page.locator('.scrim .form input.trigger').fill('iff');
  await page.locator('.scrim .form input.to').fill('if and only if');
  await page.keyboard.press('Enter');
  const greek = page.locator('.scrim .row', { has: page.locator('.label', { hasText: /^greek letters$/ }) });
  const was = await ed(page, (e) => e.globalConfig.typing.substitutions.greek);
  await greek.click();
  await expect(greek).not.toHaveClass(/inherited/);
  expect(await ed(page, (e) => [e.config.typing.substitutions.greek, e.globalConfig.typing.substitutions.greek, e.config.snippets.text.iff, e.globalConfig.snippets.text.iff])).toEqual([!was, was, 'if and only if', undefined]);
  // the app's tab: the same page for all notes, where neither is
  await page.locator('.scrim .tab', { hasText: 'app' }).click();
  await expect(page.locator('.scrim .row .trigger', { hasText: /^iff$/ })).toHaveCount(0);
  await expect(greek.locator('.switch')).toHaveText(was ? 'on' : 'off');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await type(page, 'a iff b');
  expect(await text(page)).toBe('a if and only if b');
  await fresh(page);
  await type(page, 'a iff b');
  expect(await text(page)).toBe('a iff b');
});

test('the math font setting draws formulas’ letters and digits in that typeface, and KaTeX’s own again', async ({ page }) => {
  await type(page, '$x^2 + 1$ ');
  const fontOf = () => page.locator('.math .mathnormal').first().evaluate((el) => getComputedStyle(el).fontFamily);
  expect(await fontOf()).toMatch(/^KaTeX_Math/);
  await page.evaluate(() => { const e = (window as any).__nx.ed; e.updateConfig({ formulas: { ...e.config.formulas, font: 'libertinus' } }); });
  await expect.poll(fontOf).toMatch(/^"?nx Libertinus/);
  // (the face itself, bundled and loaded once it's used)
  await expect.poll(() => page.evaluate(() => document.fonts.check('italic 16px "nx Libertinus"'))).toBe(true);
  await page.evaluate(() => { const e = (window as any).__nx.ed; e.updateConfig({ formulas: { ...e.config.formulas, font: '' } }); });
  await expect.poll(fontOf).toMatch(/^KaTeX_Math/);
});

test('the room round each level of heading and between paragraphs, from the settings: on the page in lines of text, as usual again', async ({ page }) => {
  await type(page, '## A heading');
  await page.keyboard.press('Enter');
  await type(page, 'one');
  await page.keyboard.press('Enter');
  await type(page, 'two');
  const room = () => page.evaluate(() => {
    const [h, p] = [document.querySelector('.block.h2')!, document.querySelectorAll('.block.p')[1]!];
    return { above: parseFloat(getComputedStyle(h).marginTop), below: parseFloat(getComputedStyle(h).paddingBottom), para: parseFloat(getComputedStyle(p).paddingBottom) };
  });
  const usual = await room();
  await page.evaluate(() => { const e = (window as any).__nx.ed; e.updateConfig({ spacing: { ...e.config.spacing, h2: '2/1', p: '0/0.5' } }); });
  const lh = await ed(page, (e) => e.config.fontSize * e.config.lineHeight);
  await expect.poll(room).toEqual({ above: lh * 2, below: lh, para: lh / 2 });
  await page.evaluate(() => { const e = (window as any).__nx.ed; e.updateConfig({ spacing: { h1: '', h2: '', h3: '', p: '' } }); });
  await expect.poll(room).toEqual(usual);
});
