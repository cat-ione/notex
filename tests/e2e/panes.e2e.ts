// Panes side by side: notes (each with an editor of its own) and PDFs; the active one takes the
// keys, a press in another makes it active, ctrl+alt+← → go between them; a note opens in one
// pane at most; the bar between two shares their room.
import { test, expect, open, fresh, type, saved, rectOfText } from './helpers';
import { jsPDF } from 'jspdf';
import type { Page } from '@playwright/test';

const B = String.fromCharCode(92);
const SHOT = '';

/** A PDF of a problem set's two pages, as bytes. */
function problemSet(): number[] {
  const d = new jsPDF({ unit: 'pt', format: 'a4' });
  d.setFontSize(22);
  d.text('Problem set 3', 60, 90);
  d.setFontSize(14);
  d.text('1. Show that every compact metric space is complete.', 60, 140);
  d.addPage('a4');
  d.text('2. Find the closure of Q in R.', 60, 90);
  return Array.from(new Uint8Array(d.output('arraybuffer')));
}

/** The next file picked (a file input's) is this one. */
async function willPick(page: Page, name: string, bytes: number[]) {
  await page.evaluate(
    ([name, bytes]) => {
      const click = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function (this: HTMLInputElement) {
        if (this.type !== 'file') return click.call(this);
        HTMLInputElement.prototype.click = click;
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array(bytes as number[])], name as string, { type: 'application/pdf' }));
        this.files = dt.files;
        this.dispatchEvent(new Event('change'));
      };
    },
    [name, bytes] as [string, number[]],
  );
}

/** Each pane: its kind, its note's text (a PDF's name), and whether it's the active one. */
const panes = (page: Page) =>
  page.evaluate(() =>
    (window as any).__nx.ws.panes.map((p: any) => ({
      kind: p.kind,
      text: p.kind === 'note' ? p.ed.doc.blocks.map((b: any) => b.items.map((i: any) => i.ch ?? '$').join('')).join('\n') : p.name,
      active: p.id === (window as any).__nx.ws.activeId,
    })),
  );

/** A note kept in the browser, with this text typed. */
async function note(page: Page, text: string) {
  await fresh(page);
  await type(page, text);
  await saved(page);
}

test.beforeEach(async ({ page }) => {
  await open(page);
});

test('ctrl+\\ opens a note in a pane beside this one; keys go to the active pane, a click in the other makes it active', async ({ page }) => {
  await note(page, 'Topology');
  await note(page, 'Today');
  await page.keyboard.press('Control+' + B);
  await expect.poll(() => page.evaluate(() => (window as any).__nx.ed.palette?.open)).toBe('pane');
  await type(page, 'Topology');
  await page.keyboard.press('Enter');
  await expect(page.locator('.pane')).toHaveCount(2);
  expect(await panes(page)).toEqual([
    { kind: 'note', text: 'Today', active: false },
    { kind: 'note', text: 'Topology', active: true },
  ]);
  await page.keyboard.press('End');
  await type(page, ' is fun');
  // a click in the left pane: it's active, and typing goes there
  // (the end of its line: the caret after Today)
  const line = (await page.locator('.pane').first().locator('.block').first().boundingBox())!;
  await page.mouse.click(line.x + line.width - 4, line.y + line.height / 2);
  await type(page, '!');
  expect(await panes(page)).toEqual([
    { kind: 'note', text: 'Today!', active: true },
    { kind: 'note', text: 'Topology is fun', active: false },
  ]);
  await expect(page.locator('.pane.active .phead .name')).toHaveText('Today!');
  // ctrl+alt+→: the next pane
  await page.keyboard.press('Control+Alt+ArrowRight');
  expect((await panes(page)).map((p: any) => p.active)).toEqual([false, true]);
  if (SHOT) await page.screenshot({ path: SHOT + 'panes-notes.png' });
});

test('a note already open in a pane is gone to, not opened twice', async ({ page }) => {
  await note(page, 'Alpha');
  await note(page, 'Beta');
  await page.keyboard.press('Control+' + B);
  await type(page, 'Alpha');
  await page.keyboard.press('Enter');
  await expect(page.locator('.pane')).toHaveCount(2);
  // in the Alpha pane, open Beta from the list: the Beta pane becomes active
  await page.keyboard.press('Control+o');
  await page.locator('.panel input').fill('Beta');
  await expect(page.locator('.panel .row .name').first()).toHaveText('Beta');
  await page.keyboard.press('Enter');
  await expect.poll(() => panes(page)).toEqual([
    { kind: 'note', text: 'Beta', active: true },
    { kind: 'note', text: 'Alpha', active: false },
  ]);
  // and asking for a pane with it: the same
  await page.keyboard.press('Control+' + B);
  await type(page, 'Alpha');
  await page.keyboard.press('Enter');
  await expect(page.locator('.pane')).toHaveCount(2);
  await expect.poll(async () => (await panes(page)).map((p: any) => p.active)).toEqual([false, true]);
});

test('\\pdfpane shows a PDF’s pages in a pane; the bar between shares the room; \\closepane closes it', async ({ page }) => {
  await fresh(page);
  await type(page, 'Solutions');
  await willPick(page, 'problem set 3.pdf', problemSet());
  await type(page, B + 'pdfpane');
  await page.keyboard.press('Enter');
  const pdf = page.locator('.pane').nth(1);
  await expect(pdf.locator('.pdf img')).toHaveCount(2);
  await expect(pdf.locator('.phead .name')).toHaveText('problem set 3');
  await expect(pdf.locator('.phead .what')).toHaveText('· 2 pages');
  // (the PDF active: typing doesn't go into the note beside it)
  await type(page, 'xyz');
  expect((await panes(page))[0].text).toBe('Solutions');
  const w = (await pdf.boundingBox())!.width;
  const bar = (await page.locator('.work > .bar').boundingBox())!;
  await page.mouse.move(bar.x + bar.width / 2, bar.y + 200);
  await page.mouse.down();
  await page.mouse.move(bar.x - 120, bar.y + 200, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await pdf.boundingBox())!.width).toBeGreaterThan(w + 100);
  if (SHOT) await page.screenshot({ path: SHOT + 'panes-pdf.png' });
  // back in the note: typing goes there, and \closepane from the PDF closes it
  const at = await rectOfText(page, 'Solutions');
  await page.mouse.click(at.x + at.w + 2, at.cy);
  await type(page, ' one');
  expect((await panes(page))[0].text).toBe('Solutions one');
  await pdf.click();
  await page.keyboard.press('Control+k');
  await type(page, 'closepane');
  await page.keyboard.press('Enter');
  await expect(page.locator('.pane')).toHaveCount(1);
  // (the last note's pane can't be closed, and has no header)
  await expect(page.locator('.phead')).toHaveCount(0);
});

test('shift+ctrl+click on a [[link]] opens that note in a pane beside', async ({ page }) => {
  await note(page, 'Groups');
  await fresh(page);
  await type(page, 'see [[Groups]] for more');
  const at = await rectOfText(page, 'Groups');
  await page.keyboard.down('Control');
  await page.keyboard.down('Shift');
  await page.mouse.click(at.cx, at.cy);
  await page.keyboard.up('Shift');
  await page.keyboard.up('Control');
  await expect(page.locator('.pane')).toHaveCount(2);
  // (the pane opens, then the note is read into it)
  await expect.poll(async () => (await panes(page))[1]).toEqual({ kind: 'note', text: 'Groups', active: true });
});

test('each pane takes its own note’s look: one note in the paper theme, the other as all notes are', async ({ page }) => {
  await note(page, 'Light');
  await page.evaluate(() => (window as any).__nx.ed.setNoteSetting('theme', 'paper'));
  await note(page, 'Dark');
  await page.keyboard.press('Control+' + B);
  await type(page, 'Light');
  await page.keyboard.press('Enter');
  await expect(page.locator('.pane')).toHaveCount(2);
  const themes = () => page.locator('.pane-note').evaluateAll((es) => es.map((e) => (e as HTMLElement).dataset.theme));
  await expect.poll(themes).toEqual(['midnight', 'paper']);
  const bg = () => page.locator('.pane-note').evaluateAll((es) => es.map((e) => getComputedStyle(e).backgroundColor));
  const [a, b] = await bg();
  expect(a).not.toBe(b);
});

test('a long note scrolls inside its pane; the window itself doesn’t, with one pane or two', async ({ page }) => {
  await fresh(page);
  await type(page, 'line\n'.repeat(50));
  const scrolls = () =>
    page.evaluate(() => ({
      window: document.documentElement.scrollHeight > window.innerHeight + 1,
      panes: [...document.querySelectorAll('.scroller')].map((s) => s.scrollHeight > s.clientHeight),
    }));
  expect(await scrolls()).toEqual({ window: false, panes: [true] });
  await page.keyboard.press('Control+' + B);
  await type(page, 'another');
  await page.keyboard.press('Enter');
  await expect(page.locator('.pane')).toHaveCount(2);
  expect((await scrolls()).window).toBe(false);
});

test('after a reload the panes come back as they were: their notes, a PDF, their widths and the active one', async ({ page }) => {
  await note(page, 'Left note');
  await page.keyboard.press('Control+' + B);
  await type(page, 'Right note');
  await page.keyboard.press('Enter');
  await expect(page.locator('.pane')).toHaveCount(2);
  // (a new note: its name a heading, the caret on the line under it)
  await type(page, 'edited');
  await willPick(page, 'problem set 3.pdf', problemSet());
  await type(page, B + 'pdfpane');
  await page.keyboard.press('Enter');
  await expect(page.locator('.pane').nth(2).locator('.pdf img')).toHaveCount(2);
  // the middle one active, and wider than it was
  const mid = await rectOfText(page, 'edited');
  await page.mouse.click(mid.x + mid.w + 2, mid.cy);
  const bar = (await page.locator('.work > .bar').first().boundingBox())!;
  await page.mouse.move(bar.x + 2, bar.y + 300);
  await page.mouse.down();
  await page.mouse.move(bar.x - 80, bar.y + 300, { steps: 4 });
  await page.mouse.up();
  const widths = () => page.locator('.pane').evaluateAll((es) => es.map((e) => Math.round(e.getBoundingClientRect().width)));
  const before = await widths();
  await page.waitForTimeout(800);
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  await expect(page.locator('.pane')).toHaveCount(3);
  await expect(page.locator('.pane').nth(2).locator('.pdf img')).toHaveCount(2);
  expect(await panes(page)).toEqual([
    { kind: 'note', text: 'Left note', active: false },
    { kind: 'note', text: '# Right note\nedited', active: true },
    { kind: 'pdf', text: 'problem set 3', active: false },
  ]);
  const after = await widths();
  after.forEach((w, k) => expect(Math.abs(w - before[k]), `pane ${k}`).toBeLessThan(3));
});

test('a PDF pane closed: its file is no longer kept', async ({ page }) => {
  await fresh(page);
  await willPick(page, 'problem set 3.pdf', problemSet());
  await type(page, B + 'pdfpane');
  await page.keyboard.press('Enter');
  await expect(page.locator('.pane').nth(1).locator('.pdf img')).toHaveCount(2);
  const kept = () =>
    page.evaluate(
      () =>
        new Promise<number>((ok) => {
          const r = indexedDB.open('notex-pdfs', 1);
          r.onupgradeneeded = () => r.result.createObjectStore('pdfs', { keyPath: 'id' });
          r.onsuccess = () => {
            const n = r.result.transaction('pdfs').objectStore('pdfs').count();
            n.onsuccess = () => (ok(n.result), r.result.close());
          };
        }),
    );
  expect(await kept()).toBe(1);
  await page.locator('.pane').nth(1).locator('.phead .close').click();
  await expect(page.locator('.pane')).toHaveCount(1);
  await expect.poll(kept).toBe(0);
});

test('a file that isn’t a PDF dropped on a PDF pane: the PDF there stays', async ({ page }) => {
  await fresh(page);
  await willPick(page, 'problem set 3.pdf', problemSet());
  await type(page, B + 'pdfpane');
  await page.keyboard.press('Enter');
  const pdf = page.locator('.pane').nth(1).locator('.pdf');
  await expect(pdf.locator('img')).toHaveCount(2);
  await pdf.evaluate((el) => {
    const data = new DataTransfer();
    data.items.add(new File(['not a PDF at all'], 'broken.pdf', { type: 'application/pdf' }));
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('.status')).toContainText("couldn't read that PDF");
  await expect(page.locator('.pane')).toHaveCount(2);
  await expect(pdf.locator('img')).toHaveCount(2);
});

test('a kept PDF that can’t be opened after a reload: its pane says so, and the file is still kept', async ({ page }) => {
  await fresh(page);
  await willPick(page, 'problem set 3.pdf', problemSet());
  await type(page, B + 'pdfpane');
  await page.keyboard.press('Enter');
  await expect(page.locator('.pane').nth(1).locator('.pdf img')).toHaveCount(2);
  /** How many PDFs are kept (`damage`: each one's file spoilt). */
  const kept = (damage: boolean) =>
    page.evaluate(
      (damage) =>
        new Promise<number>((ok) => {
          const r = indexedDB.open('notex-pdfs', 1);
          r.onsuccess = () => {
            const t = r.result.transaction('pdfs', 'readwrite'), s = t.objectStore('pdfs'), all = s.getAll();
            all.onsuccess = () => damage && all.result.forEach((p) => s.put({ ...p, bytes: new TextEncoder().encode('gone bad').buffer }));
            t.oncomplete = () => (ok(all.result.length), r.result.close());
          };
        }),
      damage,
    );
  await kept(true);
  await page.waitForTimeout(800);
  await page.reload();
  await page.waitForFunction(() => (window as any).__nx);
  await expect(page.locator('.pane').nth(1)).toContainText('Couldn’t open this PDF');
  expect(await kept(false)).toBe(1);
});

test.describe('another view of the same note', () => {
  /** Each note pane's text, line by line. */
  const texts = () => (window as any).__nx.ws.panes.filter((p: any) => p.kind === 'note').map((p: any) => p.ed.doc.blocks.map((b: any) => b.items.map((i: any) => i.ch ?? '$').join('')).join('|'));

  test('ctrl+shift+\ shows the note again beside it: what’s typed in either shows in both, and the other’s caret stays on its line', async ({ page }) => {
    await fresh(page);
    await type(page, 'one\ntwo\nthree');
    await page.keyboard.press('Control+Shift+' + B);
    await expect(page.locator('.pane')).toHaveCount(2);
    await expect(page.locator('.pane').nth(1).locator('.phead')).toContainText('another view');
    // in the new view: a line at the top
    await page.keyboard.press('Control+Home');
    await type(page, 'zero\n');
    expect(await page.evaluate(texts)).toEqual(['zero|one|two|three', 'zero|one|two|three']);
    await expect(page.locator('.pane').first().locator('.block')).toHaveCount(4);
    // the first view's caret: still at the end of three, wherever that went
    const left = await page.evaluate(() => { const ed = (window as any).__nx.ws.panes[0].ed; return [ed.b, ed.o]; });
    expect(left).toEqual([3, 5]);
    // typing there: in both
    await page.locator('.pane').first().locator('.block').nth(3).click({ position: { x: 200, y: 10 } });
    await type(page, '!');
    expect(await page.evaluate(texts)).toEqual(['zero|one|two|three!', 'zero|one|two|three!']);
    // one undo for both: the last edit, whichever view it was in
    await page.keyboard.press('Control+z');
    expect(await page.evaluate(texts)).toEqual(['zero|one|two|three', 'zero|one|two|three']);
  });

  test('ctrl+\\ with the note being written gives another view of it: no pane opened and closed again', async ({ page }) => {
    await note(page, 'Groups');
    // (every pane there is, as panes come and go)
    await page.evaluate(() => {
      const w = window as any;
      w.__most = 0;
      new MutationObserver(() => (w.__most = Math.max(w.__most, document.querySelectorAll('.pane').length))).observe(document.body, { childList: true, subtree: true });
    });
    await page.keyboard.press('Control+' + B);
    await expect(page.locator('.palette .opt .name').first()).toHaveText('Groups');
    await page.keyboard.press('Enter');
    await expect(page.locator('.pane')).toHaveCount(2);
    await expect(page.locator('.pane').nth(1).locator('.phead')).toContainText('another view');
    await page.waitForTimeout(400);
    await expect(page.locator('.pane')).toHaveCount(2);
    expect(await page.evaluate(() => (window as any).__most)).toBe(2);
  });

  test('after a reload the two views are still one note; closing one leaves the other with it', async ({ page }) => {
    await fresh(page);
    await type(page, 'shared');
    await page.keyboard.press('Control+Shift+' + B);
    await expect(page.locator('.pane')).toHaveCount(2);
    await page.waitForTimeout(800);
    await page.reload();
    await page.waitForFunction(() => (window as any).__nx);
    await expect(page.locator('.pane')).toHaveCount(2);
    await page.keyboard.press('End');
    await type(page, ' note');
    expect(await page.evaluate(texts)).toEqual(['shared note', 'shared note']);
    await page.locator('.pane').nth(1).locator('.phead .close').click();
    await expect(page.locator('.pane')).toHaveCount(1);
    await page.keyboard.press('End');
    await type(page, '!');
    expect(await page.evaluate(texts)).toEqual(['shared note!']);
  });

  test('another note opened in one view: that view has it, the other keeps the first', async ({ page }) => {
    await note(page, 'Other');
    await fresh(page);
    await type(page, 'First');
    await saved(page);
    await page.keyboard.press('Control+Shift+' + B);
    await expect(page.locator('.pane')).toHaveCount(2);
    await page.keyboard.press('Control+o');
    await page.locator('.panel input').fill('Other');
    await expect(page.locator('.panel .row .name').first()).toHaveText('Other');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(texts)).toEqual(['First', 'Other']);
    await page.keyboard.press('End');
    await type(page, '!');
    expect(await page.evaluate(texts)).toEqual(['First', 'Other!']);
  });
});
