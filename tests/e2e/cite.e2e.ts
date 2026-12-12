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

test('\\addsource cites a source by its DOI: looked up, kept in your sources, and written out under References', async ({ page }) => {
  const asked: string[] = [];
  await page.route('https://api.crossref.org/**', (route) => {
    asked.push(route.request().url());
    return route.fulfill({ json: { message: { type: 'book', title: ['Principles of Mathematical Analysis'], author: [{ given: 'Walter', family: 'Rudin' }], issued: { 'date-parts': [[1976]] }, publisher: 'McGraw-Hill' } } });
  });
  await type(page, 'see ');
  await type(page, BS + 'addsource');
  await page.keyboard.press('Enter');
  await page.keyboard.type('https://doi.org/10.1000/rudin');
  await page.keyboard.press('Enter');
  await expect.poll(() => text(page)).toBe('see [@rudin1976]\n## References\n[@rudin1976]: W. Rudin. *Principles of Mathematical Analysis*. McGraw-Hill, 1976.');
  expect(asked).toEqual(['https://api.crossref.org/works/10.1000%2Frudin']);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('notex.sources') ?? '[]').map((s: any) => s.key))).toEqual(['rudin1976']);
  // (not found: said so, and nothing typed)
  await page.route('https://openlibrary.org/**', (route) => route.fulfill({ json: {} }));
  await page.keyboard.press('Control+End');
  await type(page, BS + 'addsource');
  await page.keyboard.press('Enter');
  await page.keyboard.type('978-0-07-054235-8');
  await page.keyboard.press('Enter');
  await expect.poll(() => ed(page, (e) => e.message)).toContain('nothing found for ISBN 9780070542358');
});

test('sources written in APA’s style, cited by author and year in it, and \\rewritesources writes them in Chicago’s', async ({ page }) => {
  await readBib(page);
  await page.evaluate(() => {
    const e = (window as any).__nx.ed;
    e.setNoteSetting('sourceStyle', 'apa');
    e.setNoteSetting('cites', 'author-year');
  });
  await type(page, 'by [@erd');
  await page.keyboard.press('Enter');
  expect((await text(page)).split('\n')[2]).toBe('[@erdos]: Erdős, P., & Rényi, A. (1959). On random graphs. *Publ. Math.*, *6*.');
  await page.keyboard.press('Home');
  await expect.poll(async () => (await labels(page))[0]).toBe('Erdős et al., 1959');
  await page.evaluate(() => (window as any).__nx.ed.setNoteSetting('sourceStyle', 'chicago'));
  await page.keyboard.press('Control+End');
  await type(page, BS + 'rewritesources');
  await page.keyboard.press('Enter');
  expect((await text(page)).split('\n')[2]).toBe('[@erdos]: Erdős, Paul, and Alfréd Rényi. 1959. “On random graphs.” *Publ. Math.* 6.');
  await expect.poll(() => ed(page, (e) => e.message)).toContain('1 source written again (Chicago)');
});

test('with a list of sources in each # section, a source cited goes in the list of the section it’s cited in', async ({ page }) => {
  await readBib(page);
  const lines = ['# One', 'see [@erdos]', '## Primary sources', '[@erdos]: P. Erdős. On random graphs, 1959.', '# Two', 'also ', '## Secondary sources', '[@zorn]: M. Zorn, 1935.'];
  for (const [i, line] of lines.entries()) {
    if (i) await page.keyboard.press('Enter');
    await page.evaluate((l) => (window as any).__nx.ed.typeText(l), line);
  }
  await expect.poll(() => kinds(page)).toEqual(['h1', 'p', 'h2', 'p', 'h1', 'p', 'h2', 'p']);
  await page.evaluate(() => {
    const e = (window as any).__nx.ed;
    e.b = 5;
    e.o = e.blk.items.length;
  });
  await type(page, '[@rud');
  await page.keyboard.press('Enter');
  expect((await text(page)).split('\n').slice(5)).toEqual([
    'also [@rudin]',
    '## Secondary sources',
    '[@zorn]: M. Zorn, 1935.',
    '[@rudin]: W. Rudin. *Principles of Mathematical Analysis*. McGraw-Hill, 1976.',
  ]);
  const tex = await page.evaluate(() => (window as any).__nx.tex() as string);
  expect(tex.match(/begin\{thebibliography\}/g)?.length).toBe(2);
  expect(tex).toContain(String.raw`\renewcommand{\refname}{Secondary sources}`);
});
