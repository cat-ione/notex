// Works offline and installs as an app: the service worker keeps the app on the device.
import { test, expect, open, fresh, type, text, saved } from './helpers';
import type { Page } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });

/** Open the app and wait until its service worker serves it. */
async function installed(page: Page) {
  await open(page, '', { welcome: true });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.waitForFunction(() => (window as any).__nx);
}

test('once visited, it opens with no connection', async ({ page, context }) => {
  await installed(page);
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  await expect(page.locator('.block.h1')).toContainText('notex');
  await expect(page.locator('.math .katex').first()).toBeVisible();
  await expect(page.locator('.nx-err')).toHaveCount(0);
});

test('a new version shows on a plain reload (the page is asked of the network first)', async ({ page }) => {
  await installed(page);
  // the kept copy is an older version's
  await page.evaluate(async () => {
    const cache = await caches.open((await caches.keys()).find((k) => k.startsWith('notex-'))!);
    const old = (await (await cache.match('/'))!.text()).replace('<head>', '<head><meta name="nx-old" content="1">');
    await cache.put('/', new Response(old, { headers: { 'content-type': 'text/html' } }));
  });
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect(page.locator('meta[name="nx-old"]')).toHaveCount(0);
  // (the copy kept to open offline is still the one kept with its own files)
  expect(await page.evaluate(async () => (await (await (await caches.open((await caches.keys()).find((k) => k.startsWith('notex-'))!)).match('/'))!.text()).includes('nx-old'))).toBe(true);
});

test('a tab still open on the version before loads the rest of it from the copy kept', async ({ page }) => {
  await installed(page);
  await page.evaluate(async () => {
    const now = (await caches.keys()).find((k) => k.startsWith('notex-'))!;
    const was = await caches.open(`${now}-before`);
    await was.put('/_app/immutable/chunks/gone.js', new Response('export default 1', { headers: { 'content-type': 'text/javascript' } }));
  });
  expect(await page.evaluate(async () => (await fetch('/_app/immutable/chunks/gone.js')).text())).toBe('export default 1');
});

test('offline, math renders in its own fonts', async ({ page, context }) => {
  await installed(page);
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  await page.evaluate(() => document.fonts.ready);
  const katexFonts = await page.evaluate(() => [...document.fonts].filter((f) => f.family.includes('KaTeX') && f.status === 'loaded').length);
  expect(katexFonts).toBeGreaterThan(0);
});

test('offline, notes are written and kept as usual', async ({ page, context }) => {
  await installed(page);
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  await fresh(page);
  await type(page, 'written on the train');
  await saved(page);
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  expect(await text(page)).toBe('written on the train');
});

test('offline, any address in the app opens it', async ({ page, context }) => {
  await installed(page);
  await context.setOffline(true);
  await page.goto('/?lab&library&from=bookmark');
  await page.waitForFunction(() => (window as any).__nx);
  await expect(page.locator('.block.h1')).toContainText('notex');
});

test('it can be installed: a manifest with its name and icons', async ({ page, request }) => {
  await open(page, '', { welcome: true });
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBeTruthy();
  const url = new URL(href!, page.url());
  const manifest = await (await request.get(url.href)).json();
  expect(manifest).toMatchObject({ name: 'notex', display: 'standalone', start_url: './' });
  const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
  expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
  for (const icon of manifest.icons) {
    const res = await request.get(new URL(icon.src, url).href);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('image/png');
  }
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', /^#/);
});

test('without the service worker, nothing is cached (the tests run that way)', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  await open(page, '', { welcome: true });
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
  await context.close();
});
