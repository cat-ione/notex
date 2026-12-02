// Citations: [@key] shown as its number, with pages and several sources; sources read from a
// .bib file, listed when [@ is typed, and written out under References when cited.
import type { Page } from '@playwright/test';
import { test, expect, open, fresh, type, text, kinds, ed } from './helpers';

const BS = String.fromCharCode(92);
const BIB = [
  '@book{rudin, author = {Rudin, Walter}, title = {Principles of Mathematical Analysis}, publisher = {McGraw-Hill}, year = 1976}',
  `@article{erdos, author = {Paul Erd${BS}H{o}s and Alfr${BS}'ed R${BS}'enyi}, title = {On random graphs}, journal = {Publ. Math.}, volume = 6, year = 1959}`,
].join('\n');

/** A .bib file read in, as \importbib or a drop would. */
const readBib = (page: Page, bib = BIB) =>
  page.evaluate((bib) => (window as any).__nx.ed.cites.importBib([new File([bib], 'refs.bib')]), bib);

const labels = (page: Page) => page.locator('.ch.cn').evaluateAll((els) => els.map((e) => e.getAttribute('data-n')));

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

test('a citation shows its number, with a page, and one of several sources shows each', async ({ page }) => {
  await type(page, 'see [@rudin, p. 12] and [@stein; @rudin].');
  await page.keyboard.press('Home');
  await expect.poll(() => labels(page)).toEqual(['1, p. 12', '2, 1']);
});

test('typing [@ lists the sources read from a .bib file; picking one cites it and writes it out under References', async ({ page }) => {
  await readBib(page);
  await expect.poll(() => ed(page, (e) => e.message)).toContain('2 sources added');
  await type(page, 'by [@');
  await expect(page.locator('.palette')).toBeVisible();
  await expect(page.locator('.palette .opt').first()).toContainText('rudin');
  await type(page, 'erd');
  await page.keyboard.press('Enter');
  await expect(page.locator('.palette')).toBeHidden();
  await type(page, ' and');
  expect(await text(page)).toBe('by [@erdos] and\n## References\n[@erdos]: P. Erdős and A. Rényi. “On random graphs”. *Publ. Math.* 6, 1959.');
  expect((await kinds(page))[1]).toBe('h2');
  // (a second one goes under the first)
  await type(page, ' [@rud,');
  await type(page, ' p. 3');
  expect((await text(page)).split('\n')).toEqual([
    'by [@erdos] and [@rudin, p. 3]',
    '## References',
    '[@erdos]: P. Erdős and A. Rényi. “On random graphs”. *Publ. Math.* 6, 1959.',
    '[@rudin]: W. Rudin. *Principles of Mathematical Analysis*. McGraw-Hill, 1976.',
  ]);
  // (its tooltip says what it is)
  await expect(page.locator('.ch.cn').first()).toHaveAttribute('title', /Erdős and A\. Rényi/);
});

test('; after a source goes on to the next, listed again', async ({ page }) => {
  await readBib(page);
  await type(page, '[@rud;');
  await expect(page.locator('.palette')).toBeVisible();
  await type(page, 'erd');
  await page.keyboard.press('Enter');
  expect((await text(page)).split('\n')[0]).toBe('[@rudin; @erdos]');
});

test('\\references writes out every source cited, those not in your sources left to fill in', async ({ page }) => {
  await readBib(page);
  await page.evaluate(() => (window as any).__nx.ed.updateConfig({ suggestSources: false }));
  await type(page, 'see [@rudin] and [@zorn].');
  await type(page, BS + 'references');
  await page.keyboard.press('Enter');
  expect((await text(page)).split('\n').slice(1)).toEqual(['## References', '[@rudin]: W. Rudin. *Principles of Mathematical Analysis*. McGraw-Hill, 1976.', '[@zorn]: ']);
  await expect.poll(() => ed(page, (e) => e.message)).toContain('2 sources written out');
});

test('a .bib file dropped on the page is read into your sources', async ({ page }) => {
  await page.evaluate((bib) => {
    const dt = new DataTransfer();
    dt.items.add(new File([bib], 'refs.bib'));
    document.querySelector('.scroller')!.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, BIB);
  await expect.poll(() => ed(page, (e) => e.message)).toContain('2 sources added');
  expect(await ed(page, (e) => e.cites.listed().map((s: { name: string }) => s.name))).toEqual(['rudin', 'erdos']);
});

test('in LaTeX, a page is \\cite[p.~12]{…} and the sources written out a bibliography', async ({ page }) => {
  await readBib(page);
  await type(page, 'see [@rud,');
  await type(page, ' p. 12');
  const tex: string = await page.evaluate(() => (window as any).__nx.tex());
  expect(tex).toContain(String.raw`see \cite[p.~12]{rudin}`);
  expect(tex).toContain(String.raw`\bibitem{rudin} W. Rudin. \emph{Principles of Mathematical Analysis}. McGraw-Hill, 1976.`);
});
