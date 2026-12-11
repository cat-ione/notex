// Shared pieces for the browser tests. The app is opened with `?lab`, which exposes the
// editor as window.__nx (src/lib/dev.ts) so a test can look at what typing produced.
import { test as base, expect, type Page } from '@playwright/test';

/** Every test fails on an uncaught error in the page. */
export const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await use(errors);
      expect(errors, 'errors in the page').toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/**
 * Wait until `f`, run in the page, is true. (As page.waitForFunction, which evaluates its function
 * from a string: the web version's security policy doesn't allow that.)
 */
export async function until(page: Page, f: () => unknown, timeout = 30_000) {
  await expect
    .poll(() => page.evaluate(f).then(Boolean, () => false), { timeout, intervals: [50, 100, 200] })
    .toBe(true);
}

/** Where an item of the ring menu is (by what it's called), once the ring has come to rest. */
export async function ringItem(page: Page, label: string) {
  const item = page.locator(`.radial .item[aria-label="${label}"]`);
  await expect(item).toBeVisible();
  // (where it comes to rest: the ring grows as it opens, and one going away shrinks)
  await until(page, () => [...document.querySelectorAll('.radial')].every((r) => !r.getAnimations({ subtree: true }).length));
  const b = (await item.boundingBox())!;
  return [b.x + b.width / 2, b.y + b.height / 2] as [number, number];
}

/** Tap an item of the ring menu (with the mouse), where it comes to rest. */
export async function tapRing(page: Page, label: string) {
  await page.mouse.click(...(await ringItem(page, label)));
}

/**
 * Open the app (fresh storage: a new test context) and wait for it to be ready. On an empty
 * note: drawing the welcome note, with every kind of drawing in it, took most of what a test
 * took. (`welcome`: as a new visitor opens it, the welcome note first, for a test of it.
 * `oneNote`: the web version as it is, holding one note; otherwise many notes are kept, as the
 * desktop app keeps them in its notes folder.)
 */
export async function open(page: Page, query = '', { welcome = false, oneNote = false } = {}) {
  // (many notes kept, as the desktop app keeps them; `oneNote`: the web version's one note)
  // (`guard`: the page checked against the note as the test goes, see src/lib/guard.ts)
  await page.goto(`/?lab&guard${welcome ? '' : '&blank'}${oneNote ? '' : '&library'}${query}`);
  await until(page, () => (window as any).__nx);
  // (the text's fonts, which an empty note hasn't asked for yet: else they come in as a test
  // types, and what it typed moves)
  await page.evaluate(async () => {
    const page = document.querySelector('.page');
    if (!page) return;
    const css = getComputedStyle(page);
    const fonts = [css.fontFamily, css.getPropertyValue('--mono').trim()].filter(Boolean);
    await Promise.all(fonts.flatMap((f) => ['', 'bold ', 'italic '].map((s) => document.fonts.load(`${s}16px ${f}`).catch(() => []))));
  });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(200);
}

/** A new empty note, caret in it. */
export async function fresh(page: Page) {
  await page.keyboard.press('Control+n');
  // (the new note's setup: Enter takes the preset chosen)
  await page.keyboard.press('Enter');
  await expect.poll(() => text(page)).toBe('');
}

/** Type like a person: one key at a time. */
export async function type(page: Page, s: string) {
  await page.keyboard.type(s);
}

/** The note as plain text: one line per block, a formula as its LaTeX in $…$. */
export function text(page: Page): Promise<string> {
  return page.evaluate(() => {
    const nx = (window as any).__nx;
    const tex: string[] = nx.formulas();
    let k = 0;
    return nx.ed.doc.blocks
      .map((b: any) => b.items.map((i: any) => (i.t === 'c' ? i.ch : `$${tex[k++]}$`)).join(''))
      .join('\n');
  });
}

/** Each block's kind (and depth, for nested list items). */
export function kinds(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as any).__nx.ed.doc.blocks.map((b: any) => b.kind + (b.indent ? `:${b.indent}` : '')));
}

/** Each formula's LaTeX, in order. */
export function formulas(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as any).__nx.formulas());
}

/** The editor's state, read with a function of it. */
export function ed<T>(page: Page, f: (ed: any) => T): Promise<T> {
  return page.evaluate(`(${f.toString()})(window.__nx.ed)`) as Promise<T>;
}

/** Wait until the note is saved (autosave runs a moment after the last edit). */
export async function saved(page: Page) {
  await expect.poll(() => ed(page, (e) => e.dirty), { timeout: 5000 }).toBe(false);
}

/** The screen rectangle of a run of text in the note (its `n`th occurrence). */
export function rectOfText(page: Page, s: string, n = 0) {
  return page.evaluate(
    ([s, n]) => {
      const ed = (window as any).__nx.ed;
      let seen = 0;
      for (const b of ed.doc.blocks) {
        const line = b.items.map((i: any) => (i.t === 'c' ? i.ch : '￼')).join('');
        let at = -1;
        while ((at = line.indexOf(s, at + 1)) >= 0) {
          if (seen++ !== n) continue;
          const rs = b.items.slice(at, at + (s as string).length).map((i: any) => document.querySelector(`[data-nx="${i.id}"]`)!.getBoundingClientRect());
          const x = Math.min(...rs.map((r: DOMRect) => r.left)), y = Math.min(...rs.map((r: DOMRect) => r.top));
          const x2 = Math.max(...rs.map((r: DOMRect) => r.right)), y2 = Math.max(...rs.map((r: DOMRect) => r.bottom));
          return { x, y, w: x2 - x, h: y2 - y, cx: (x + x2) / 2, cy: (y + y2) / 2, ids: b.items.slice(at, at + (s as string).length).map((i: any) => i.id) };
        }
      }
      throw new Error(`no "${s}" in the note`);
    },
    [s, n] as const,
  );
}

/** Drag with the mouse from one point to another, holding modifier keys. */
export async function drag(page: Page, a: { x: number; y: number }, b: { x: number; y: number }, mods: string[] = []) {
  await page.mouse.move(a.x, a.y);
  for (const m of mods) await page.keyboard.down(m);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 5 });
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
  for (const m of [...mods].reverse()) await page.keyboard.up(m);
}
