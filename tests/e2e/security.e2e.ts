// A note from someone else can't bring links, styles or scripts into the page: formulas
// trust only the commands the editor writes itself.
import { test, expect, open } from './helpers';

test('a crafted note renders its formulas inert', async ({ page }) => {
  let dialogs = 0;
  page.on('dialog', (d) => (dialogs++, d.dismiss()));
  await open(page, '', { welcome: true });
  await page.evaluate(() => {
    const ed = (window as any).__nx.ed;
    const sym = (v: string) => ({ k: 'sym', id: 's' + Math.random(), v });
    const m = (v: string) => ({ t: 'm', id: 'm' + Math.random(), display: false, root: [sym(v)] });
    ed.load(
      {
        blocks: [{ id: 'b1', kind: 'p', items: [m('\\href{javascript:alert(1)}{click}'), m('\\htmlStyle{color:red;background:url(https://example.com/x)}{y}'), m('\\htmlClass{evil}{z}'), m('\\url{javascript:alert(2)}')] }],
        arrows: [],
        marks: [],
      },
      { path: null, name: 'crafted' },
    );
  });
  await page.waitForTimeout(300);
  await expect(page.locator('.math a')).toHaveCount(0);
  await expect(page.locator('.math [style*="red"]')).toHaveCount(0);
  await expect(page.locator('.evil')).toHaveCount(0);
  await page.locator('.math').first().click({ force: true });
  expect(dialogs).toBe(0);
});

test("the editor's own commands still work: ids on nodes and its classes", async ({ page }) => {
  await open(page, '', { welcome: true });
  // the welcome note's formulas map glyphs back to nodes, and the caret shows while editing
  expect(await page.locator('.math [data-nx]').count()).toBeGreaterThan(10);
  await page.keyboard.press('Control+n');
  // (the new note's setup: Enter takes the preset chosen)
  await page.keyboard.press('Enter');
  await page.keyboard.type('$x');
  await expect(page.locator('.math .nx-caret')).toHaveCount(1);
});

test('the web version runs only its own scripts: one from another site, or written into the page, is refused', async ({ page }) => {
  await open(page);
  const got = await page.evaluate(
    () =>
      new Promise<{ ran: boolean; refused: string[] }>((done) => {
        const refused: string[] = [];
        document.addEventListener('securitypolicyviolation', (e) => refused.push(e.effectiveDirective));
        const inline = document.createElement('script');
        inline.textContent = 'window.__ran = true';
        document.body.append(inline);
        const away = document.createElement('script');
        away.src = 'https://scripts.example/steal.js';
        document.body.append(away);
        setTimeout(() => done({ ran: !!(window as any).__ran, refused }), 500);
      }),
  );
  expect(got.ran).toBe(false);
  expect(got.refused.filter((d) => d.startsWith('script-src'))).toHaveLength(2);
});
