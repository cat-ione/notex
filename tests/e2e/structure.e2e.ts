// Structure for lecture notes: boxes to tick, theorem boxes and quotes, numbered formulas and
// references to them, links, folding and the outline, find and replace, struck and
// highlighted text.
import { test, expect, open, fresh, type, text, kinds, ed, formulas, rectOfText, saved, until } from './helpers';
import type { Page } from '@playwright/test';

const B = String.fromCharCode(92);

test.beforeEach(async ({ page }) => {
  await open(page);
  await fresh(page);
});

/** Run a text command from the palette. */
async function command(page: Page, name: string) {
  await type(page, B + name);
  await page.keyboard.press('Enter');
}

type Seen = { kind: string; check?: boolean; box: string | null; fold: boolean };
const blocks = (page: Page): Promise<Seen[]> => ed(page, (e) => e.doc.blocks.map((b: any) => ({ kind: b.kind, check: b.check, box: b.box?.k ?? null, fold: !!b.fold })));

test.describe('struck and highlighted text', () => {
  test('~~ and == around words strike them out and highlight them', async ({ page }) => {
    await type(page, 'a ~~no~~ and ==yes== b');
    await page.keyboard.press('Home');
    await expect(page.locator('.ch.s')).toHaveCount(2);
    await expect(page.locator('.ch.hl')).toHaveCount(3);
  });
  test('ctrl+shift+x and ctrl+shift+h put the markers round a selection', async ({ page }) => {
    await type(page, 'one two');
    await page.keyboard.press('Shift+Control+ArrowLeft');
    await page.keyboard.press('Control+Shift+x');
    expect(await text(page)).toBe('one ~~two~~');
    await page.keyboard.press('Control+Shift+h');
    expect(await text(page)).toBe('one ~~==two==~~');
  });
});

test.describe('boxes to tick', () => {
  test('- [ ] starts one, Enter goes on with another, unticked', async ({ page }) => {
    await type(page, '- [ ] milk\neggs');
    expect(await text(page)).toBe('milk\neggs');
    expect((await blocks(page)).map((b) => [b.kind, b.check])).toEqual([['li', false], ['li', false]]);
    await expect(page.locator('.tick')).toHaveCount(2);
  });
  test('[x] starts a ticked one; ctrl+enter ticks and unticks; a click on the box too', async ({ page }) => {
    await type(page, '[x] done\n[] open');
    expect((await blocks(page)).map((b) => b.check)).toEqual([true, false]);
    await page.keyboard.press('Control+Enter');
    expect((await blocks(page)).map((b) => b.check)).toEqual([true, true]);
    await page.locator('.tick').first().click();
    expect((await blocks(page)).map((b) => b.check)).toEqual([false, true]);
    // (the caret stayed where it was)
    expect(await ed(page, (e) => e.b)).toBe(1);
    await page.keyboard.press('Control+z');
    expect((await blocks(page)).map((b) => b.check)).toEqual([true, true]);
  });
  test('a ticked item is struck through', async ({ page }) => {
    await type(page, '[x] done');
    await expect(page.locator('.block.done')).toHaveCount(1);
  });
  test('Enter on an empty one ends the list; Backspace at its start takes the box away first', async ({ page }) => {
    await type(page, '[ ] a\n');
    await page.keyboard.press('Enter');
    expect((await blocks(page)).map((b) => [b.kind, b.check])).toEqual([['li', false], ['p', undefined]]);
    await page.keyboard.press('Backspace');
    await type(page, '\n[ ] b');
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');
    expect((await blocks(page)).at(-1)).toMatchObject({ kind: 'li', check: undefined });
    await page.keyboard.press('Backspace');
    expect((await blocks(page)).at(-1)).toMatchObject({ kind: 'p' });
  });
  test('kept with the note', async ({ page }) => {
    await type(page, '[x] kept\n[ ] too');
    await saved(page);
    await page.reload();
    await until(page, () => (window as any).__nx);
    expect((await blocks(page)).map((b) => b.check)).toEqual([true, false]);
  });
});

test.describe('shift+enter stays in the list item or box', () => {
  const lines = (page: Page) => ed(page, (e) => e.doc.blocks.map((b: any) => `${b.kind}${b.indent ?? ''}${b.more ? '+' : ''} ${b.items.map((i: any) => i.ch).join('')}`.trim()));
  test('in a box, an empty line too: only Enter leaves it', async ({ page }) => {
    await command(page, 'theorem');
    await type(page, 'one');
    for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+Enter');
    await type(page, 'two');
    expect((await blocks(page)).map((b) => b.box)).toEqual(['theorem', 'theorem', 'theorem', 'theorem']);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    expect((await blocks(page)).at(-1)!.box).toBeNull();
  });
  test('in a numbered list, a line without a number; Enter goes on with the next one', async ({ page }) => {
    await type(page, '1. one');
    await page.keyboard.press('Shift+Enter');
    await type(page, 'more');
    await page.keyboard.press('Enter');
    await type(page, 'two');
    expect(await lines(page)).toEqual(['ol one', 'ol+ more', 'ol two']);
    expect(await page.locator('.block.ol').evaluateAll((els) => els.map((x) => (x as HTMLElement).dataset.n ?? ''))).toEqual(['1.', '', '2.']);
    const tex = await page.evaluate(() => (window as any).__nx.tex());
    expect(tex.match(/begin.enumerate/g)).toHaveLength(1);
    expect(tex.match(/.item /g)).toHaveLength(2);
    // alt+up takes an item past the whole one above
    await page.keyboard.press('Alt+ArrowUp');
    expect(await lines(page)).toEqual(['ol two', 'ol one', 'ol+ more']);
  });
  test('an empty bullet too; Enter on an empty line is the next bullet, then out of the list', async ({ page }) => {
    await type(page, '- ');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.press('Shift+Enter');
    expect(await lines(page)).toEqual(['li', 'li+', 'li+']);
    await expect(page.locator('.block.li.more')).toHaveCount(2);
    expect(await page.locator('.block.li.more').first().evaluate((x) => getComputedStyle(x, '::after').content)).toBe('none');
    await page.keyboard.press('Enter');
    expect(await lines(page)).toEqual(['li', 'li+', 'li']);
    await page.keyboard.press('Enter');
    expect(await lines(page)).toEqual(['li', 'li+', 'p']);
  });
  test('Tab nests the whole item, Backspace at the line’s start joins it to the one above, undo brings it back', async ({ page }) => {
    await type(page, '- a\n');
    await type(page, 'b');
    await page.keyboard.press('Shift+Enter');
    await type(page, 'c');
    await page.keyboard.press('Tab');
    expect(await lines(page)).toEqual(['li a', 'li1 b', 'li1+ c']);
    await page.keyboard.press('Control+z');
    expect(await lines(page)).toEqual(['li a', 'li b', 'li+ c']);
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Backspace');
    expect(await lines(page)).toEqual(['li a', 'li bc']);
  });
  test('with a box to tick, ctrl+enter on any of its lines ticks the item', async ({ page }) => {
    await type(page, '[ ] a');
    await page.keyboard.press('Shift+Enter');
    await type(page, 'b');
    await page.keyboard.press('Control+Enter');
    expect((await blocks(page)).map((b) => b.check)).toEqual([true, undefined]);
    await expect(page.locator('.tick')).toHaveCount(1);
    await expect(page.locator('.block.done')).toHaveCount(2);
    await page.keyboard.press('Enter');
    expect((await blocks(page)).map((b) => b.check)).toEqual([true, undefined, false]);
  });
});

test.describe('boxes: theorems, proofs, quotes', () => {
  test('\\theorem makes the line a numbered box; Enter goes on in it; Enter on an empty line leaves it', async ({ page }) => {
    await command(page, 'theorem');
    await type(page, 'Let x.\nThen y.\n');
    await page.keyboard.press('Enter');
    await type(page, 'after');
    expect((await blocks(page)).map((b) => b.box)).toEqual(['theorem', 'theorem', null]);
    await expect(page.locator('.boxhead')).toHaveText(['Theorem 1.']);
  });
  test('a line typed starting with Theorem. , Def: or Pf. goes in that box; backspace right after puts back what was typed; the setting turns it off', async ({ page }) => {
    await type(page, 'Theorem. Every bounded sequence has a convergent subsequence.\n\n');
    await type(page, 'Def: A set is compact if every cover has a finite subcover.\n\n');
    await type(page, 'Pf. ');
    expect((await blocks(page)).map((b) => b.box)).toEqual(['theorem', 'definition', 'proof']);
    expect(await text(page)).toBe('Every bounded sequence has a convergent subsequence.\nA set is compact if every cover has a finite subcover.\n');
    await expect(page.locator('.boxhead')).toHaveText(['Theorem 1.', 'Definition 2.', 'Proof.']);
    // (taken back: the words as typed, no box)
    await page.keyboard.press('Backspace');
    expect((await blocks(page)).map((b) => b.box)).toEqual(['theorem', 'definition', null]);
    expect((await text(page)).split('\n')[2]).toBe('Pf. ');
    // (only at a line's start, and only those words)
    await page.keyboard.press('Enter');
    await type(page, 'Note: this stays. Proof. so does this');
    expect((await blocks(page)).map((b) => b.box)).toEqual(['theorem', 'definition', null, null]);
    await page.evaluate(() => (window as any).__nx.ed.updateConfig({ typing: { ...(window as any).__nx.ed.globalConfig.typing, boxShortcuts: false } }));
    await page.keyboard.press('Enter');
    await type(page, 'Lemma. stays as typed');
    expect((await blocks(page)).at(-1)!.box).toBe(null);
  });
  test('the short names from LaTeX find the boxes: \\thm a theorem (not the theme), \\defn a definition, \\pf a proof', async ({ page }) => {
    const theme = await ed(page, (e) => e.config.theme);
    await command(page, 'thm');
    await type(page, 'one\n\n');
    await command(page, 'defn');
    await type(page, 'two\n\n');
    await command(page, 'pf');
    await type(page, 'three');
    expect((await blocks(page)).map((b) => b.box)).toEqual(['theorem', 'definition', 'proof']);
    expect(await ed(page, (e) => e.config.theme)).toBe(theme);
  });
  test('theorems, lemmas and definitions count together; proofs and quotes are not numbered', async ({ page }) => {
    await command(page, 'theorem');
    await type(page, 'one\n\n');
    await command(page, 'definition');
    await type(page, 'two\n\n');
    await command(page, 'proof');
    await type(page, 'three\n\n');
    await command(page, 'lemma');
    await type(page, 'four');
    await expect(page.locator('.boxhead')).toHaveText(['Theorem 1.', 'Definition 2.', 'Proof.', 'Lemma 3.']);
    await expect(page.locator('.qed')).toHaveCount(1);
  });
  test('problems and exercises count on their own; (4) first gives one its number, shown only on its line, and the next counts on', async ({ page }) => {
    await command(page, 'theorem');
    await type(page, 'one\n\n');
    await command(page, 'problem');
    await type(page, '(4) Show it.\n\n');
    await command(page, 'problem');
    await type(page, 'Next.\n\n');
    await command(page, 'exercise');
    await type(page, '(2.7) Try.');
    await expect(page.locator('.boxhead')).toHaveText(['Theorem 1.', 'Problem 4.', 'Problem 5.', 'Exercise 2.7.']);
    // the number given is markers: hidden away from the caret, shown on its line
    const given = page.locator('.block[data-box="problem"]').first().locator('.ch.mk');
    await expect(given).toHaveCount(4);
    await expect(page.locator('.block[data-box="problem"]').first().locator('.ch.mk.show')).toHaveCount(0);
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.block[data-box="problem"]').first().locator('.ch.mk.show')).toHaveCount(4);
  });
  test('a heading’s {-} shows while the caret is on it, as its # does', async ({ page }) => {
    await type(page, '# Aside {-}\ntext');
    await expect(page.locator('.block.h1 .ch.mk.show')).toHaveCount(0);
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('.block.h1 .ch.mk.show')).toHaveCount(2 + 4);
  });
  test('the same command again takes the line out of its box; another kind changes the whole box', async ({ page }) => {
    await command(page, 'theorem');
    await type(page, 'a\nb');
    await command(page, 'lemma');
    expect((await blocks(page)).map((b) => b.box)).toEqual(['lemma', 'lemma']);
    await command(page, 'lemma');
    expect((await blocks(page)).map((b) => b.box)).toEqual(['lemma', null]);
  });
  test('> at a line’s start makes a quote, joining one just above; Backspace at its start leaves it', async ({ page }) => {
    await type(page, '> said\n');
    await page.keyboard.press('Enter');
    await type(page, '> more');
    expect(await text(page)).toBe('said\nmore');
    const ids = await ed(page, (e) => e.doc.blocks.map((b: any) => b.box?.id ?? null));
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toBe(ids[0]);
    // its first line out of it: the rest stays a quote
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');
    expect((await blocks(page)).map((b) => b.box)).toEqual([null, 'quote']);
  });
  test('kept with the note', async ({ page }) => {
    await command(page, 'example');
    await type(page, 'kept');
    await saved(page);
    await page.reload();
    await until(page, () => (window as any).__nx);
    await expect(page.locator('.boxhead')).toHaveText(['Example 1.']);
  });
});

test('a display formula is in the middle of the page in a box and in a list; typed after text in a box, it stays in the box', async ({ page }) => {
  const formula = async () => (await type(page, '$$x=1'), await page.keyboard.press('Escape'));
  await formula();
  await page.keyboard.press('Enter');
  await command(page, 'theorem');
  await type(page, 'so ');
  await formula();
  await page.keyboard.press('Enter');
  await type(page, '- item');
  await page.keyboard.press('Shift+Enter');
  await formula();
  expect((await blocks(page)).map((b) => b.box)).toEqual([null, 'theorem', 'theorem', 'theorem', 'theorem']);
  // (how far the middle of what's drawn, its glyphs, is from the middle of the page)
  const off = () =>
    page.locator('.math.display').evaluateAll((els) => els.map((x) => {
      const walk = document.createTreeWalker(x, NodeFilter.SHOW_TEXT), range = document.createRange();
      let left = Infinity, right = -Infinity;
      while (walk.nextNode()) {
        if (!walk.currentNode.textContent!.trim() || walk.currentNode.parentElement!.closest('.katex-mathml')) continue;
        range.selectNodeContents(walk.currentNode);
        const r = range.getBoundingClientRect();
        if (r.width) (left = Math.min(left, r.left)), (right = Math.max(right, r.right));
      }
      const p = x.closest('.block')!.getBoundingClientRect();
      return Math.abs((left + right) / 2 - (p.left + p.right) / 2);
    }));
  expect(await off()).toHaveLength(3);
  for (const d of await off()) expect(d).toBeLessThan(1);
});

test("a box's band is one even tint from its first line to its last: no gap above a display formula, and no line tinted twice where two lines meet", async ({ page }) => {
  await type(page, 'Theorem. one\n' + Array.from({ length: 12 }, (_, i) => 'row ' + i).join('\n') + '\n$$x=1');
  await page.keyboard.press('Escape');
  await type(page, ' and so\n\nafter');
  expect((await blocks(page)).filter((b) => b.box)).toHaveLength(14);
  // (the toolbar back, so the page stays where it is)
  await page.mouse.move(5, 700);
  await expect(page.locator('.toolbar')).not.toHaveClass(/quiet/);
  // where the lines meet, and the rows either side, at the band's right (in its padding: no text there)
  const at = await page.locator('.page .block.boxed').evaluateAll((els) => {
    const rs = els.map((e) => e.getBoundingClientRect());
    return { x: Math.floor(rs[0].right - 8), mid: Math.floor(rs[0].top + rs[0].height / 2), meets: rs.slice(1).map((r) => Math.floor(r.top)) };
  });
  const pixel = (y: number) => page.screenshot({ clip: { x: at.x, y, width: 1, height: 1 } });
  const tint = await pixel(at.mid);
  for (const y of at.meets) for (const dy of [-1, 0, 1]) expect((await pixel(y + dy)).equals(tint), `the band ${dy} from where a line starts, at ${y}`).toBe(true);
});

test.describe('numbered formulas and references', () => {
  /** A display formula of `keys`, then back to a new line of text. */
  async function display(page: Page, keys: string) {
    await type(page, '$$');
    await type(page, keys);
    await page.keyboard.press('Escape');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('End');
  }

  test('\\ref lists what can be referred to; picking a formula numbers it and puts (1) here', async ({ page }) => {
    await display(page, 'E=mc^2');
    await type(page, '\nby ');
    await command(page, 'ref');
    await expect(page.locator('.palette .opt .name').first()).toHaveText('formula');
    await page.keyboard.press('Enter');
    await expect(page.locator('.eqn')).toHaveText('(1)');
    await expect(page.locator('.math.ref')).toHaveText('(1)');
    // the caret is after it, in the text
    await type(page, ' done');
    expect((await text(page)).split('\n').at(-1)).toMatch(/^by \$.*\$ done$/);
  });
  test('a reference follows its formula’s number as formulas come and go', async ({ page }) => {
    await display(page, 'a');
    await type(page, '\n');
    await command(page, 'ref');
    await page.keyboard.press('Enter');
    await expect(page.locator('.math.ref')).toHaveText('(1)');
    // a numbered formula before it
    await page.keyboard.press('Control+Home');
    await display(page, 'b');
    // (on the new formula's line)
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('ArrowDown');
    await command(page, 'number');
    await expect(page.locator('.eqn')).toHaveText(['(1)', '(2)']);
    await expect(page.locator('.math.ref')).toHaveText('(2)');
  });
  test('\\tag gives a display formula a tag of its own, (1a) in place of its number; references follow, and an empty tag gives the number back', async ({ page }) => {
    await display(page, 'a');
    await command(page, 'number');
    await type(page, '\n');
    await display(page, 'b');
    await command(page, 'number');
    await type(page, '\nsee ');
    await command(page, 'ref');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.locator('.eqn')).toHaveText(['(1)', '(2)']);
    await expect(page.locator('.math.ref')).toHaveText('(2)');
    // the first one tagged: the second is (1) now, and so is the reference to it
    await page.keyboard.press('Control+Home');
    await command(page, 'tag');
    const field = page.getByRole('textbox', { name: 'tag' });
    await expect(field).toBeFocused();
    await page.keyboard.type('(1a)');
    await page.keyboard.press('Enter');
    await expect(field).toHaveCount(0);
    await expect(page.locator('.eqn')).toHaveText(['(1a)', '(1)']);
    await expect(page.locator('.math.ref')).toHaveText('(1)');
    expect(await ed(page, (e) => e.doc.blocks[0].items[0].tag)).toBe('1a');
    expect(await page.evaluate(() => (window as any).__nx.tex())).toContain(String.raw`\tag{1a}`);
    // asked again, the field has it; emptied, the number comes back
    await command(page, 'tag');
    await expect(field).toHaveValue('1a');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Enter');
    await expect(page.locator('.eqn')).toHaveText(['(1)', '(2)']);
    // undo puts the tag back; esc in the field changes nothing
    await page.keyboard.press('Control+z');
    await expect(page.locator('.eqn')).toHaveText(['(1a)', '(1)']);
    await command(page, 'tag');
    await page.keyboard.type('zz');
    await page.keyboard.press('Escape');
    await expect(field).toHaveCount(0);
    await expect(page.locator('.eqn')).toHaveText(['(1a)', '(1)']);
  });
  test('\\tag typed in a display formula asks for its tag, as in LaTeX', async ({ page }) => {
    await type(page, '$$');
    await type(page, 'x');
    await command(page, 'tag');
    await page.keyboard.type('*');
    await page.keyboard.press('Enter');
    await expect(page.locator('.eqn')).toHaveText('(*)');
    // (the formula as it was, with no \tag typed into it)
    expect(await page.evaluate(() => (window as any).__nx.formulas())).toEqual(['x']);
  });
  test('a line “Table: …” right under a table is its caption, in the middle; \\ref to it numbers figures and tables and says Table 1', async ({ page }) => {
    await type(page, '| a | b |');
    await page.keyboard.press('Enter');
    await type(page, '| --- | --- |');
    await page.keyboard.press('Enter');
    await type(page, '1');
    await page.keyboard.press('ArrowDown'); // out of the table: a line under it
    await type(page, 'Table: the sizes');
    const cap = page.locator('.page > .block.tcap');
    await expect(cap).toHaveCount(1);
    expect(await cap.evaluate((el) => getComputedStyle(el).textAlign)).toBe('center');
    // (its Table: is markers, as its number says it; no number while figures aren't numbered)
    expect(await ed(page, (e) => e.blk.items.slice(0, 7).every((i: any) => i.m))).toBe(true);
    await expect(cap.locator('.fignum')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await type(page, 'see ');
    await command(page, 'ref');
    await type(page, 'table');
    await page.keyboard.press('Enter');
    await expect(page.locator('.math.ref')).toHaveText('Table 1');
    await expect(cap.locator('.fignum')).toHaveText('Table 1.');
    expect(await ed(page, (e) => e.config.page.figureNumbers)).toBe(true);
    // ctrl+click on the reference goes to the caption
    const r = (await page.locator('.math.ref').boundingBox())!;
    await page.keyboard.down('Control');
    await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    await page.keyboard.up('Control');
    expect(await ed(page, (e) => e.b)).toBe(await ed(page, (e) => e.doc.blocks.findIndex((b: any) => b.items.map((i: any) => i.ch).join('') === 'Table: the sizes')));
    // a line that isn't next to a table is only text
    await page.keyboard.press('Control+End');
    await type(page, '\nTable: not a caption');
    await expect(cap).toHaveCount(1);
  });
  test('a reference to a heading numbers the headings and says Section 1, and follows it as headings come', async ({ page }) => {
    await type(page, '# Groups\nsee ');
    await command(page, 'ref');
    await type(page, 'section');
    await page.keyboard.press('Enter');
    await expect(page.locator('.math.ref')).toHaveText('Section 1');
    expect(await ed(page, (e) => e.config.headings)).toBe(true);
    // a heading moved up above it (alt+↑ twice)
    await page.keyboard.press('End');
    await type(page, '\n# Sets');
    await expect(page.locator('.math.ref')).toHaveText('Section 1');
    await page.keyboard.press('Alt+ArrowUp');
    await page.keyboard.press('Alt+ArrowUp');
    expect((await text(page)).split('\n')[0]).toBe('# Sets');
    await expect(page.locator('.math.ref')).toHaveText('Section 2');
  });
  test('a reference to a theorem says Theorem 1; ctrl+click goes there; arrows step over it', async ({ page }) => {
    await command(page, 'theorem');
    await type(page, 'big\n\n');
    await type(page, 'see ');
    await command(page, 'ref');
    await type(page, 'theorem');
    await page.keyboard.press('Enter');
    await expect(page.locator('.math.ref')).toHaveText('Theorem 1');
    await type(page, '.');
    // ← steps over it as one thing (no formula to edit)
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    expect(await ed(page, (e) => [e.mode, e.o])).toEqual(['text', 4]);
    const r = await page.locator('.math.ref').boundingBox();
    await page.keyboard.down('Control');
    await page.mouse.click(r!.x + r!.width / 2, r!.y + r!.height / 2);
    await page.keyboard.up('Control');
    expect(await ed(page, (e) => [e.b, e.mode])).toEqual([0, 'text']);
  });
  test('\\numberwithin numbers within each # heading, references too; undo, or the setting, puts it back', async ({ page }) => {
    await type(page, '# A\n');
    await display(page, 'a');
    await command(page, 'number');
    await type(page, '\n# B\n');
    await display(page, 'b');
    await command(page, 'number');
    await type(page, '\nsee ');
    await command(page, 'ref');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.locator('.eqn')).toHaveText(['(1)', '(2)']);
    await expect(page.locator('.math.ref')).toHaveText('(2)');
    await command(page, 'numberwithin');
    await expect(page.locator('.eqn')).toHaveText(['(1.1)', '(2.1)']);
    await expect(page.locator('.math.ref')).toHaveText('(2.1)');
    expect(await ed(page, (e) => e.doc.settings)).toEqual({ numbering: 'heading' });
    await page.keyboard.press('Control+z');
    await expect(page.locator('.math.ref')).toHaveText('(2)');
    // the settings' "this note" tab says which, and switches it
    await page.keyboard.press('Control+,');
    await page.locator('.scrim .tab', { hasText: 'this note' }).click();
    const row = page.locator('.scrim .row', { has: page.locator('.label', { hasText: /^numbering$/ }) });
    await expect(row.locator('.value')).toContainText('through the note');
    await row.click();
    await expect(row.locator('.value')).toContainText('within headings');
    await page.keyboard.press('Escape');
    await expect(page.locator('.math.ref')).toHaveText('(2.1)');
    expect(await ed(page, (e) => e.globalConfig.numbering)).toBe('through');
  });
  test('Backspace takes a reference away whole', async ({ page }) => {
    await display(page, 'a');
    await type(page, '\n');
    await command(page, 'ref');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Backspace');
    expect(await ed(page, (e) => [e.mode, e.blk.items.length])).toEqual(['text', 0]);
  });
});

test.describe('links', () => {
  test('a web address is a link; ctrl+click opens it', async ({ page }) => {
    await page.evaluate(() => ((window as any).opened = [], (window.open = ((u: string) => ((window as any).opened.push(u), null)) as any)));
    await type(page, 'see https://example.com/x. ok');
    await expect(page.locator('.ch.ln')).toHaveCount('https://example.com/x'.length);
    const r = await rectOfText(page, 'example');
    await page.keyboard.down('Control');
    await page.mouse.click(r.cx, r.cy);
    await page.keyboard.up('Control');
    expect(await page.evaluate(() => (window as any).opened)).toEqual(['https://example.com/x']);
  });
  test('[[a note]] opens that note (a new one when there is none yet)', async ({ page }) => {
    await type(page, 'go to [[Fourier]] now');
    await page.keyboard.press('Home');
    await expect(page.locator('.ch.ln')).toHaveCount(7);
    const r = await rectOfText(page, 'Fourier');
    await page.keyboard.down('Control');
    await page.mouse.click(r.cx, r.cy);
    await page.keyboard.up('Control');
    await expect.poll(() => ed(page, (e) => e.file.name)).toBe('Fourier');
    expect(await text(page)).toBe('# Fourier\n');
  });
});

test.describe('folding and the outline', () => {
  async function sections(page: Page) {
    await type(page, '# One\na\nb\n## Sub\nc\n# Two\nd');
  }
  test('ctrl+. folds the section under a heading (its subsections too); again, unfolds it', async ({ page }) => {
    await sections(page);
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('Control+.');
    expect((await blocks(page)).map((b) => b.fold)).toEqual([true, false, false, false, false, false, false]);
    await expect(page.locator('.block.folded')).toHaveCount(4);
    await expect(page.locator('.foldinfo')).toHaveText('⋯ 4 lines');
    // ↓ from the heading goes past what's folded
    await page.keyboard.press('ArrowDown');
    expect(await ed(page, (e) => e.b)).toBe(5);
    await page.keyboard.press('ArrowUp');
    expect(await ed(page, (e) => e.b)).toBe(0);
    await page.keyboard.press('Control+.');
    await expect(page.locator('.block.folded')).toHaveCount(0);
  });
  test('ctrl+. on a list item folds the items under it, and in a box the rest of the box, its first line showing', async ({ page }) => {
    await type(page, '- top\n  - one\n  - two\n');
    await page.keyboard.press('Shift+Tab');
    await type(page, 'next');
    expect(await ed(page, (e) => e.doc.blocks.map((b: any) => b.indent ?? 0))).toEqual([0, 1, 1, 0]);
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('Control+.');
    expect((await blocks(page)).map((b) => b.fold)).toEqual([true, false, false, false]);
    await expect(page.locator('.block.folded')).toHaveCount(2);
    await expect(page.locator('.foldinfo')).toHaveText('⋯ 2 lines');
    await expect(page.locator('.foldbtn.folded')).toHaveCount(1);
    // ↓ goes past them; nothing folds under an item with nothing under it
    await page.keyboard.press('ArrowDown');
    expect(await ed(page, (e) => e.b)).toBe(3);
    await page.keyboard.press('Control+.');
    expect((await blocks(page)).map((b) => b.fold)).toEqual([true, false, false, false]);
    // a box: from its last line, the box folds to its first
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await type(page, 'Theorem. one\ntwo\nthree');
    const n = (await blocks(page)).length;
    expect((await blocks(page)).slice(-3).map((b) => b.box)).toEqual(['theorem', 'theorem', 'theorem']);
    await page.keyboard.press('Control+.');
    expect((await blocks(page))[n - 3].fold).toBe(true);
    await expect(page.locator('.block.folded')).toHaveCount(4);
    expect(await ed(page, (e) => e.b)).toBe(n - 3);
    // (clicked, its fold mark opens it)
    await page.locator(`.foldbtn[data-fold="${n - 3}"]`).dispatchEvent('mousedown');
    expect((await blocks(page))[n - 3].fold).toBe(false);
  });
  test('Enter at the end of a folded heading unfolds it, the new line first in its section', async ({ page }) => {
    await sections(page);
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('Control+.');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await type(page, 'new');
    expect((await text(page)).split('\n')).toEqual(['# One', 'new', 'a', 'b', '## Sub', 'c', '# Two', 'd']);
    await expect(page.locator('.block.folded')).toHaveCount(0);
  });
  test('the fold mark folds with the mouse; a folded section stays folded in the file', async ({ page }) => {
    await sections(page);
    await page.locator('.foldbtn').first().dispatchEvent('mousedown', { button: 0 });
    await expect(page.locator('.block.folded')).toHaveCount(4);
    await saved(page);
    await page.reload();
    await until(page, () => (window as any).__nx);
    await expect(page.locator('.block.folded')).toHaveCount(4);
  });
  test('the fold mark sits in the middle of its heading’s line at every level, and a click near its edge still folds', async ({ page }) => {
    for (const line of ['# One', 'a', '## Two', 'b', '### Three', 'c']) await type(page, line + '\n');
    for (const kind of ['h1', 'h2', 'h3']) {
      const head = page.locator(`.block.${kind}`).first();
      const mark = (await head.locator('.foldbtn').boundingBox())!;
      const ch = (await head.locator('.ch:not(.mk)').first().boundingBox())!;
      expect(Math.abs(mark.y + mark.height / 2 - (ch.y + ch.height / 2))).toBeLessThan(2);
      expect(mark.width).toBeGreaterThanOrEqual(24);
    }
    const mark = (await page.locator('.block.h3 .foldbtn').boundingBox())!;
    await page.mouse.click(mark.x + 3, mark.y + 3);
    await expect(page.locator('.block.h3 .foldbtn.folded')).toHaveCount(1);
  });
  test('\\numberheadings numbers the headings, the outline too; {-} at the end of one leaves it out, its {-} faded like the #', async ({ page }) => {
    for (const line of ['# One', '## Sub', 'text', '# Aside {-}', '# Two']) await type(page, line + '\n');
    await command(page, 'numberheadings');
    await expect(page.locator('.secnum')).toHaveText(['1', '1.1', '2']);
    // (the caret elsewhere: the {-} is a marker, as the #s are)
    const aside = page.locator('.block.h1').nth(1);
    expect(await aside.locator('.ch.mk').count()).toBe(2 + 4);
    await page.keyboard.press('Control+Shift+o');
    await expect(page.locator('.outline .item .text')).toHaveText(['1 One', '1.1 Sub', 'Aside', '2 Two']);
    // undone as an edit, and kept with the note
    expect(await ed(page, (e) => e.doc.settings)).toEqual({ headings: true });
    await page.keyboard.press('Control+z');
    await expect(page.locator('.secnum')).toHaveCount(0);
  });
  test('with the caret on a heading, its fold mark moves left of the #s, clear of them, and a click on it folds', async ({ page }) => {
    for (const line of ['# One', 'a', '## Two', 'b', '### Three', 'c']) await type(page, line + '\n');
    for (const kind of ['h1', 'h2', 'h3']) {
      await page.locator(`.block.${kind} .ch:not(.mk)`).first().click();
      const head = page.locator(`.block.${kind}`);
      await expect(head.locator('.ch.mk.show').first()).toBeVisible();
      const mark = (await head.locator('.foldbtn').boundingBox())!;
      const hash = (await head.locator('.ch.mk.show').first().boundingBox())!;
      expect(mark.x + mark.width).toBeLessThanOrEqual(hash.x + 1);
      // what's under its middle is the mark itself (not a # over it, nor the page through a clip)
      expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.classList.contains('foldbtn'), { x: mark.x + mark.width / 2, y: mark.y + mark.height / 2 })).toBe(true);
    }
    const mark = (await page.locator('.block.h3 .foldbtn').boundingBox())!;
    await page.mouse.click(mark.x + mark.width / 2, mark.y + mark.height / 2);
    await expect(page.locator('.block.h3 .foldbtn.folded')).toHaveCount(1);
  });
  test('folding a section hides a table in it too, and unfolding shows it as a table again', async ({ page }) => {
    // (a header and its separator, typed out: a table)
    await type(page, '# Data\n| a | b |\n| --- | --- |\n1');
    await expect(page.locator('.block.tr').first()).toBeVisible();
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('Control+.');
    await expect(page.locator('.block.tr')).not.toHaveCount(0);
    for (const row of await page.locator('.block.tr').all()) await expect(row).toBeHidden();
    await page.keyboard.press('Control+.');
    await expect(page.locator('.block.tr').first()).toBeVisible();
    expect(await page.locator('.block.tr').first().evaluate((e) => getComputedStyle(e).display)).toBe('table-row');
  });
  test('find unfolds what it finds', async ({ page }) => {
    await sections(page);
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('Control+.');
    await page.keyboard.press('Control+f');
    await page.keyboard.type('c');
    await expect(page.locator('.block.folded')).toHaveCount(0);
  });
  test('ctrl+shift+o shows the outline: headings and theorems; a click goes there', async ({ page }) => {
    await sections(page);
    await page.keyboard.press('Enter');
    await command(page, 'theorem');
    await type(page, 'big');
    await page.keyboard.press('Control+Shift+O');
    await expect(page.locator('.outline .item .text')).toHaveText(['One', 'Sub', 'Two', 'Theorem 1 · big']);
    await page.locator('.outline .item', { hasText: 'Sub' }).dispatchEvent('mousedown');
    expect(await ed(page, (e) => [e.b, e.o])).toEqual([3, 0]);
    await expect(page.locator('.outline .item.here')).toHaveText(/Sub/);
    await page.keyboard.press('Control+Shift+O');
    await expect(page.locator('.outline')).toHaveCount(0);
  });
  test('[lines 4] is four ruled lines to write an answer on, its text hidden but where the caret is; \\lines puts three', async ({ page }) => {
    await type(page, 'Prove it.\n[lines 4]\nnext');
    const lines = page.locator('.page > .block.answerlines');
    await expect(lines).toHaveCount(1);
    const h = (await lines.boundingBox())!.height, line = (await page.locator('.page > .block').first().boundingBox())!.height;
    expect(h).toBeGreaterThan(line * 3);
    // (away from it its text doesn't show; on it, it does)
    await expect(lines.locator('.ch.mk:not(.show)')).toHaveCount(9);
    await page.keyboard.press('ArrowUp');
    await expect(lines.locator('.ch.mk.show')).toHaveCount(9);
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowDown');
    await type(page, String.fromCharCode(92) + 'lines');
    await page.keyboard.press('Enter');
    await expect(page.locator('.page > .block.answerlines')).toHaveCount(2);
    const tex: string = await page.evaluate(() => (window as any).__nx.tex());
    expect(tex.match(/\\hrulefill/g)).toHaveLength(7);
  });
  test('\\blank puts a blank to type the answer in, alt+arrows make it longer or shorter, \\blank20 a long one; underscores typed are a line too', async ({ page }) => {
    const B = String.fromCharCode(92);
    await type(page, 'The answer is ');
    await type(page, B + 'blank');
    await page.keyboard.press('Enter');
    await type(page, '.');
    const formula = async () => (await formulas(page))[0].replace(/ /g, '');
    const blank = (l: string, a = '') => B + 'underline{' + B + `hspace{${l}em}` + B + `mathclap{${a}}` + B + `hspace{${l}em}}`;
    expect(await formula()).toBe(blank('3'));
    // (in the text: alt+→ beside it makes it longer)
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Alt+ArrowRight');
    expect(await formula()).toBe(blank('3.5'));
    // typed in: the answer in it, the line going on after it; alt+← in it, shorter
    await page.keyboard.press('ArrowLeft');
    expect(await ed(page, (e) => e.mode)).toBe('math');
    await type(page, '42');
    await page.keyboard.press('Alt+ArrowLeft');
    expect(await formula()).toBe(blank('3', '42'));
    // (a click on the line's far left: into the answer, after it)
    await page.keyboard.press('Escape');
    const box = (await page.locator('.page .math').first().boundingBox())!;
    await page.mouse.click(box.x + 4, box.y + box.height / 2);
    expect(await ed(page, (e) => [e.mode, e.mc.path.length, e.mc.off])).toEqual(['math', 1, 2]);
    // a long one
    await page.keyboard.press('Escape');
    await page.keyboard.press('End');
    await type(page, ' and ');
    await type(page, B + 'blank20');
    await page.keyboard.press('Enter');
    expect(((await formulas(page))[1]).replace(/ /g, '')).toBe(blank('5'));
    // underscores in a row are a line in the text, as long as they are
    await page.keyboard.press('Enter');
    await type(page, 'Name: ________');
    await expect(page.locator('.page .ch.bl')).toHaveCount(8);
  });
  test('\\lines5 puts five answer lines; their buttons give a line more or fewer', async ({ page }) => {
    await type(page, 'Prove it.\n');
    await type(page, String.fromCharCode(92) + 'lines5');
    await page.keyboard.press('Enter');
    const lines = page.locator('.page > .block.answerlines');
    await expect(lines).toHaveCount(1);
    expect(await ed(page, (e) => e.doc.blocks[1].items.map((i: any) => i.ch).join(''))).toBe('[lines 5]');
    await lines.hover();
    await lines.locator('.linesbtns [aria-label="a line more"]').dispatchEvent('mousedown');
    expect(await ed(page, (e) => e.doc.blocks[1].items.map((i: any) => i.ch).join(''))).toBe('[lines 6]');
    await lines.locator('.linesbtns [aria-label="a line fewer"]').dispatchEvent('mousedown');
    await lines.locator('.linesbtns [aria-label="a line fewer"]').dispatchEvent('mousedown');
    expect(await ed(page, (e) => e.doc.blocks[1].items.map((i: any) => i.ch).join(''))).toBe('[lines 4]');
  });
  test('[lot] lists the tables by their captions, numbering them; [lof] the captioned figures, none yet; a click goes there; LaTeX lists them', async ({ page }) => {
    await type(page, '[lot]\n[lof]\n');
    await type(page, '| a | b |');
    await page.keyboard.press('Enter');
    await type(page, '| --- | --- |');
    await page.keyboard.press('Enter');
    await type(page, '1');
    await page.keyboard.press('ArrowDown');
    await type(page, 'Table: the sizes');
    const lists = page.locator('.tocbody');
    await expect(lists.nth(0).locator('.tochead')).toHaveText('Tables');
    await expect(lists.nth(0).locator('.tocrow .tt')).toHaveText(['Table 1  the sizes']);
    await expect(lists.nth(1).locator('.tochead')).toHaveText('Figures');
    await expect(lists.nth(1).locator('.none')).toHaveCount(1);
    // (the caption numbered on the page too, as the list says it)
    await expect(page.locator('.page > .block.tcap .fignum')).toHaveText('Table 1.');
    await page.keyboard.press('Control+Home');
    await lists.nth(0).locator('.tocrow').dispatchEvent('mousedown');
    expect(await ed(page, (e) => e.blk.items.map((c: any) => c.ch).join(''))).toBe('Table: the sizes');
    const tex: string = await page.evaluate(() => (window as any).__nx.tex());
    expect(tex).toContain('\\listoftables');
    expect(tex).toContain('\\listoffigures');
  });
  test('[toc] on a line of its own lists the headings after it, deeper ones set in; a click goes there', async ({ page }) => {
    await type(page, '[toc]\n');
    await sections(page);
    const rows = page.locator('.tocrow');
    await expect(rows.locator('.tt')).toHaveText(['One', 'Sub', 'Two']);
    const x = async (i: number) => (await rows.nth(i).locator('.tt').boundingBox())!.x;
    expect(await x(1)).toBeGreaterThan(await x(0));
    await rows.nth(2).dispatchEvent('mousedown');
    expect(await ed(page, (e) => e.blk.items.map((c: any) => c.ch).join(''))).toBe('# Two');
  });
});

test.describe('find and replace', () => {
  test('ctrl+h: Enter replaces the match and goes to the next; ctrl+alt+enter replaces them all', async ({ page }) => {
    await type(page, 'cat and cat\ncat');
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('Control+h');
    await page.keyboard.type('cat');
    await page.locator('.findbar .with input').fill('dog');
    await page.locator('.findbar .with input').press('Enter');
    expect(await text(page)).toBe('dog and cat\ncat');
    await page.locator('.findbar .with input').press('Control+Alt+Enter');
    expect(await text(page)).toBe('dog and dog\ndog');
    await page.keyboard.press('Escape');
    // (closed: the keys go to the note again)
    await expect(page.locator('.findbar')).toHaveCount(0);
    await page.keyboard.press('Control+z');
    expect(await text(page)).toBe('dog and cat\ncat');
  });

  test('the replace field goes under find, the bar no wider for it', async ({ page }) => {
    await type(page, 'cat');
    await page.keyboard.press('Control+f');
    const width = () => page.locator('.findbar').evaluate((e) => e.getBoundingClientRect().width);
    const alone = await width();
    await page.keyboard.press('Control+h');
    await expect(page.locator('.findbar .with input')).toBeVisible();
    expect(await width()).toBe(alone);
  });

  test('with the bar open, a click on the page types there again; its matches stay highlighted', async ({ page }) => {
    await type(page, 'cat and cat');
    await page.keyboard.press('Control+f');
    await page.keyboard.type('cat');
    const r = (await page.locator('.block .ch').first().boundingBox())!;
    await page.mouse.click(r.x + 1, r.y + r.height / 2);
    await page.keyboard.type('a ');
    expect(await text(page)).toBe('a cat and cat');
    await expect(page.locator('.findbar')).toBeVisible();
    expect(await ed(page, (e) => e.find?.q)).toBe('cat');
    // and back to it
    await page.keyboard.press('Control+f');
    await expect(page.locator('.findbar input').first()).toBeFocused();
  });
});

test('the notes list finds notes by what they say, shows the line, and opening one finds it there', async ({ page }) => {
  await type(page, 'first note\nthe Parseval identity holds');
  await saved(page);
  await page.keyboard.press('Control+n');
  // (the new note's setup: Enter takes the preset chosen)
  await page.keyboard.press('Enter');
  await type(page, 'second note');
  await saved(page);
  await page.keyboard.press('Control+o');
  await page.keyboard.type('parseval');
  await expect(page.locator('.panel .row .snippet')).toHaveText('the Parseval identity holds');
  await expect(page.locator('.panel .row .snippet .hit')).toHaveText('Parseval');
  await page.keyboard.press('Enter');
  await expect.poll(() => text(page)).toBe('first note\nthe Parseval identity holds');
  await expect(page.locator('.findbar input').first()).toHaveValue('parseval');
  expect(await ed(page, (e) => [e.b, e.anchor?.o, e.o])).toEqual([1, 4, 12]);
});

test.describe('markdown files', () => {
  test('a markdown file dropped on the page opens as a note: callouts as boxes, - [ ] as boxes to tick, $$ as formulas', async ({ page }) => {
    const md = '# Lecture 3\n\n> [!theorem] Parseval\n> The sum of squares.\n\n- [x] read\n- [ ] solve\n\n$$\nE = mc^2 \\tag{1}\n$$\n';
    await page.evaluate((md) => {
      const dt = new DataTransfer();
      dt.items.add(new File([md], 'lecture 3.md', { type: 'text/markdown' }));
      document.querySelector('.scroller')!.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, md);
    await expect.poll(() => ed(page, (e) => e.file.name)).toBe('lecture 3');
    expect((await blocks(page)).map((b) => [b.kind, b.box, b.check ?? null])).toEqual([
      ['h1', null, null],
      ['p', 'theorem', null],
      ['li', null, true],
      ['li', null, false],
      ['p', null, null],
    ]);
    await expect(page.locator('.boxhead')).toHaveText(['Theorem 1.']);
    await expect(page.locator('.eqn')).toHaveText('(1)');
  });
  test('\\copymarkdown copies the note as markdown', async ({ page }) => {
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => void ((window as any).copied = t) } }));
    await type(page, '# Notes\n[ ] milk\n');
    await page.keyboard.press('Enter');
    await type(page, '> said');
    await command(page, 'copymarkdown');
    await expect.poll(() => page.evaluate(() => (window as any).copied)).toBe('# Notes\n\n- [ ] milk\n\n> said\n');
  });
});

test('every kind of block survives an undo and redo', async ({ page }) => {
  await command(page, 'theorem');
  await type(page, 'a\n\n[ ] b');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  expect(await kinds(page)).toEqual(['p', 'li']);
});

test('--- alone on a line is a horizontal line: its dashes shown only where the caret is; LaTeX a rule', async ({ page }) => {
  await type(page, 'above');
  await page.keyboard.press('Enter');
  await type(page, '---');
  await page.keyboard.press('Enter');
  await type(page, 'below');
  const rule = page.locator('.page > .block').nth(1);
  await expect(rule).toHaveClass(/\brule\b/);
  await expect(rule.locator('.ch').first()).toBeHidden();
  // a line drawn across
  const line = await rule.evaluate((el) => getComputedStyle(el, '::after').borderTopWidth);
  expect(line).toBe('1px');
  // the caret on it: its dashes, to edit
  await page.keyboard.press('ArrowUp');
  await expect(rule.locator('.ch').first()).toBeVisible();
  // *** and ___ too; not with words
  for (const [t, is] of [['***', true], ['___', true], ['-- -', false], ['--- a', false]] as const) {
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Home');
    // (gone first: a * typed over a selection wraps it)
    await page.keyboard.press('Backspace');
    await type(page, t);
    await page.keyboard.press('ArrowDown');
    if (is) await expect(rule).toHaveClass(/\brule\b/);
    else await expect(rule).not.toHaveClass(/\brule\b/);
    await page.keyboard.press('ArrowUp');
  }
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Home');
  await type(page, '---');
  const tex: string = await page.evaluate(() => (window as any).__nx.tex());
  expect(tex).toContain(String.raw`\noindent\rule{\linewidth}{0.4pt}`);
  expect(tex).not.toContain('---');
});

test.describe('linking notes', () => {
  /** A note kept in the browser, its first line `title` (and so its name in the list). */
  async function note(page: Page, lines: string) {
    await fresh(page);
    await type(page, lines);
    await saved(page);
  }
  test('[[ lists the notes: typing narrows them, enter links the one chosen', async ({ page }) => {
    await note(page, 'Fourier series');
    await note(page, 'Group theory #algebra');
    await fresh(page);
    await type(page, 'see [[');
    await expect(page.locator('.palette .opt .name')).toHaveText(['Group theory #algebra', 'Fourier series']);
    await type(page, 'four');
    await expect(page.locator('.palette .opt .name')).toHaveText(['Fourier series']);
    await page.keyboard.press('Enter');
    await type(page, ' now');
    expect(await text(page)).toBe('see [[Fourier series]] now');
  });
  test('a name that is no note yet: ] links it as typed; esc keeps what was typed', async ({ page }) => {
    await type(page, 'a [[New idea]] b');
    expect(await text(page)).toBe('a [[New idea]] b');
    await type(page, ' [[draft');
    await page.keyboard.press('Escape');
    expect(await text(page)).toBe('a [[New idea]] b [[draft]]');
  });
  test('[[a note#a heading]] opens the note at that heading; [[#a heading]] goes there in this note', async ({ page }) => {
    await note(page, '# Notes\nintro\n## Convergence\nDirichlet');
    await fresh(page);
    await page.evaluate(() => (window as any).__nx.ed.updateConfig({ suggestNotes: false }));
    await type(page, 'see [[Notes#convergence]]\n## Here\nx\n[[#Here]]');
    const r = await rectOfText(page, 'Here', 1);
    await page.keyboard.down('Control');
    await page.mouse.click(r.cx, r.cy);
    await page.keyboard.up('Control');
    expect(await ed(page, (e) => e.b)).toBe(1);
    const n = await rectOfText(page, 'convergence');
    await page.keyboard.down('Control');
    await page.mouse.click(n.cx, n.cy);
    await page.keyboard.up('Control');
    await expect.poll(() => text(page)).toBe('# Notes\nintro\n## Convergence\nDirichlet');
    expect(await ed(page, (e) => e.b)).toBe(2);
    await page.evaluate(() => (window as any).__nx.ed.updateConfig({ suggestNotes: true }));
  });
  test('the backlinks command lists the notes that link here, and opens the one picked', async ({ page }) => {
    await note(page, 'Topology');
    await note(page, 'Week 1, see [[topology]]');
    await note(page, 'Week 2, nothing');
    await note(page, 'Week 3 [[Topology|the topology note]]');
    await page.keyboard.press('Control+o');
    await page.locator('.panel .row .name', { hasText: /^Topology$/ }).click();
    await expect.poll(() => text(page)).toBe('Topology');
    await command(page, 'backlinks');
    await expect(page.locator('.palette .opt .name')).toHaveText(['Week 3 [[Topology|the topology note]]', 'Week 1, see [[topology]]']);
    await page.keyboard.press('Enter');
    await expect.poll(() => text(page)).toBe('Week 3 [[Topology|the topology note]]');
  });
});

test.describe('footnotes and citations', () => {
  async function write(page: Page) {
    await type(page, 'Compact sets are closed[^1], see [@rudin] and [@munkres].');
    await page.keyboard.press('Enter');
    await type(page, 'Again [@rudin].');
    await page.keyboard.press('Enter');
    await type(page, '[^1]: In a Hausdorff space.');
    await page.keyboard.press('Enter');
    await type(page, '[@munkres]: J. Munkres, Topology.');
    await page.keyboard.press('Enter');
    await type(page, '[@rudin]: W. Rudin, Principles.');
  }

  test('[^1] shows as a raised 1, [@rudin] as its number in the order cited; their lines are smaller', async ({ page }) => {
    await write(page);
    await page.keyboard.press('Control+Home');
    const label = page.locator('.block').first().locator('.ch.fn');
    await expect(label).toHaveText('1');
    expect(await label.evaluate((e) => getComputedStyle(e).verticalAlign)).toBe('super');
    const nums = (b: number) => page.locator('.block').nth(b).locator('.ch.cn').evaluateAll((es) => es.map((e) => getComputedStyle(e, '::after').content));
    await expect.poll(() => nums(1)).toEqual(['"[1]"']);
    // (the caret moved off the first line: its citations show as numbers too)
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => nums(0)).toEqual(['"[1]"', '"[2]"']);
    await expect.poll(() => nums(4)).toEqual(['"[1]"']);
    await expect(page.locator('.block.refdef')).toHaveCount(3);
    // the text is just what was typed
    expect((await text(page)).split('\n')[0]).toBe('Compact sets are closed[^1], see [@rudin] and [@munkres].');
  });

  test('ctrl+click on a footnote goes to where it’s written out, and from there back', async ({ page }) => {
    await write(page);
    const at = await page.locator('.block').first().locator('.ch.fn').boundingBox();
    await page.keyboard.down('Control');
    await page.mouse.click(at!.x + at!.width / 2, at!.y + at!.height / 2);
    await page.keyboard.up('Control');
    await expect.poll(() => ed(page, (e) => e.b)).toBe(2);
    const back = await page.locator('.block').nth(2).locator('.ch.fn').boundingBox();
    await page.keyboard.down('Control');
    await page.mouse.click(back!.x + back!.width / 2, back!.y + back!.height / 2);
    await page.keyboard.up('Control');
    await expect.poll(() => ed(page, (e) => [e.b, e.o])).toEqual([0, 27]);
  });

  test('LaTeX export makes them \\footnote and \\cite, and the sources a bibliography', async ({ page }) => {
    await write(page);
    const tex: string = await page.evaluate(() => (window as any).__nx.tex());
    expect(tex).toContain(B + 'footnote{In a Hausdorff space.}');
    expect(tex).toContain(`see ${B}cite{rudin} and ${B}cite{munkres}.`);
    expect(tex).toContain(`${B}bibitem{rudin} W. Rudin, Principles.\n  ${B}bibitem{munkres} J. Munkres, Topology.`);
  });
});

test('a reference shown in words of its own (\\reftext) still goes to what it refers to, keeps up with its number, and is a link in LaTeX', async ({ page }) => {
  const B = String.fromCharCode(92);
  await type(page, 'intro');
  await page.keyboard.press('Enter');
  await type(page, '$$x=1');
  await type(page, B + 'number');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await type(page, 'see ' + B + 'ref');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.locator('.nx-ref').first()).toHaveText('(1)');
  await type(page, B + 'reftext');
  await page.keyboard.press('Enter');
  await page.keyboard.type('the first equation');
  await page.keyboard.press('Enter');
  await expect(page.locator('.nx-ref').first()).toHaveText('the first equation');
  expect(await page.evaluate(() => (window as any).__nx.tex() as string)).toMatch(/see \\hyperref\[[^\]]+\]\{the first equation\}/);
  // (still its target's number underneath, as it changes)
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await type(page, '$$y=2');
  await page.evaluate(() => (window as any).__nx.ed.refs.toggleEqNumber());
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => (window as any).__nx.ed.doc.blocks.flatMap((b: any) => b.items).find((i: any) => i.t === 'm' && i.root[0]?.ref)?.root[0].v)).toBe('(2)');
  await expect(page.locator('.nx-ref').first()).toHaveText('the first equation');
  // nothing: its number again
  await page.keyboard.press('Control+End');
  await type(page, B + 'reftext');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  await expect(page.locator('.nx-ref').first()).toHaveText('(2)');
});

test('theorems numbered with something before and after their numbers, Theorem A.1′, and references to them the same', async ({ page }) => {
  const B = String.fromCharCode(92);
  await type(page, 'Theorem. Every x is x.');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await type(page, 'by ' + B + 'ref');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.locator('.boxhead').first()).toHaveText('Theorem 1.');
  await type(page, B + 'theoremprefix');
  // (the field where the palette was: just under the caret)
  const at = (await ed(page, (e) => e.caret.r)) as { x: number; y: number; h: number };
  const page0 = (await page.locator('.page').boundingBox())!;
  await page.keyboard.press('Enter');
  const field2 = (await page.locator('.ask').boundingBox())!;
  expect(Math.abs(field2.y - (page0.y + at.y + at.h + 6))).toBeLessThan(40);
  expect(Math.abs(field2.x - (page0.x + at.x))).toBeLessThan(80);
  await page.keyboard.type('A.');
  await page.keyboard.press('Enter');
  await page.evaluate(() => (window as any).__nx.ed.switchNoteSetting('theorems.suffix', '′'));
  await expect(page.locator('.boxhead').first()).toHaveText('Theorem A.1′.');
  await expect(page.locator('.nx-ref').first()).toHaveText('Theorem A.1′');
  expect(await ed(page, (e) => e.doc.settings?.theorems)).toEqual({ prefix: 'A.', suffix: '′' });
});
