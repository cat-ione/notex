// Tables under random editing: seeded random sequences of keys, clicks, drags, pastes, undo
// and the table's own commands (rows and columns, merging and splitting, lines, shading, a line
// dragged) in and around a table. After every step every table must still be whole: each row
// between walls, with its header's cells, no wall anywhere but in a row, the caret shown in a
// cell it can be in, no text hidden in a cell a merge takes in. A failure prints the seed, the
// steps and the note before and after.
import { test, expect, open, fresh, type } from './helpers';
import type { Page } from '@playwright/test';

/** A small seeded random number generator (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Row = { b: number; head: boolean; walls: number[]; len: number; table: number };
type State = { text: string[]; rows: Row[]; b: number; o: number; mode: string; anchor: { b: number; o: number } | null; leaks: number[]; caret: string; hidden: string[] };

const state = (page: Page): Promise<State> =>
  page.evaluate(async () => {
    const nx = (window as any).__nx;
    const e = nx.ed;
    // (laid out: the caret where it's drawn)
    await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f)));
    const blocks = e.doc.blocks;
    // the caret: shown, in its cell (not one a merge takes in)
    let caret = '';
    if (e.mode === 'text' && e.tables.tableRow()) {
      const c = e.tables.cellAt(e.b, e.o);
      const td = document.querySelector(`[data-bid="${blocks[e.b].id}"] > .td[data-c="${c}"]`);
      if (!e.caret) caret = `no caret at ${e.b}:${e.o}`;
      else if (!td || getComputedStyle(td).display === 'none') caret = `the caret in a cell a merge takes in, at ${e.b}:${e.o}`;
      else {
        const p = document.querySelector('.page')!.getBoundingClientRect(), r = td.getBoundingClientRect();
        const x = e.caret.r.x + p.left, y = e.caret.r.y + p.top;
        if (x < r.left - 2 || x > r.right + 2 || y < r.top - 2 || y > r.bottom + 2) caret = `the caret outside its cell at ${e.b}:${e.o}`;
      }
    }
    // text in the places merges take in (it would be hidden)
    const hidden: string[] = [];
    blocks.forEach((blk: any, b: number) => {
      const t = blk.kind === 'tr' && blk.head ? e.tables.grid(b) : null;
      if (!t) return;
      t.g.rows.forEach((rb: number, i: number) => {
        e.tables.cellSpans(rb).forEach(([s, z]: [number, number], c: number) => {
          const o = t.g.owner[i][c];
          if ((o[0] !== i || o[1] !== c) && z > s) hidden.push(`text in row ${rb}'s cell ${c}, which a merge takes in`);
        });
      });
    });
    const rows: Row[] = [];
    let table = -1;
    blocks.forEach((blk: any, b: number) => {
      if (blk.kind !== 'tr') return;
      if (blk.head || blocks[b - 1]?.kind !== 'tr') table = b;
      rows.push({ b, head: !!blk.head, walls: blk.items.flatMap((i: any, o: number) => (i.cell ? [o] : [])), len: blk.items.length, table });
    });
    return {
      text: blocks.map((blk: any) => (blk.kind === 'tr' ? '▦ ' : '') + blk.items.map((i: any) => (i.t === 'c' ? (i.cell ? '‖' : i.ch) : '§')).join('')),
      rows,
      b: e.b,
      o: e.o,
      mode: e.mode,
      anchor: e.anchor,
      caret,
      hidden,
      // cell walls anywhere but a table row
      leaks: blocks.flatMap((blk: any, b: number) => (blk.kind !== 'tr' && blk.items.some((i: any) => i.cell) ? [b] : [])),
    };
  });

/** What's wrong with the tables now ([] when nothing). */
function problems(s: State): string[] {
  const out: string[] = [];
  for (const b of s.leaks) out.push(`a cell wall outside a table, in line ${b}: ${JSON.stringify(s.text[b])}`);
  const heads = new Map<number, number>();
  for (const r of s.rows) {
    if (r.walls[0] !== 0 || r.walls[r.walls.length - 1] !== r.len - 1 || r.walls.length < 2) out.push(`row ${r.b} not between walls: ${JSON.stringify(s.text[r.b])}`);
    if (r.b === r.table && !r.head) out.push(`table at ${r.b} has no header`);
    if (r.head) heads.set(r.table, r.walls.length);
  }
  for (const r of s.rows) {
    const n = heads.get(r.table);
    if (n !== undefined && r.walls.length !== n) out.push(`row ${r.b} has ${r.walls.length - 1} cells, its header ${n - 1}: ${JSON.stringify(s.text[r.b])}`);
  }
  const here = s.rows.find((r) => r.b === s.b);
  if (s.mode === 'text' && here && (s.o <= here.walls[0] || s.o >= here.len)) out.push(`caret off the cells: row ${s.b} at ${s.o} in ${JSON.stringify(s.text[s.b])}`);
  if (s.caret) out.push(s.caret);
  out.push(...s.hidden);
  return out;
}

/** The table's own commands, as the table bar and the palette run them. */
const TABLE_OPS = ['row^', 'row+', 'col<', 'col+', 'row-', 'col-', 'merge', 'merge', 'split', 'split', 'v-top', 'even', 'fit', 'center', 'lines', 'lines', 'style', 'shade', 'drag'];
async function tableStep(page: Page, r: () => number): Promise<string> {
  const op = TABLE_OPS[Math.floor(r() * TABLE_OPS.length)], a = r(), b = r();
  if (op === 'drag') {
    // a line between columns (or under a row) of a cell, dragged
    const at = await page.evaluate(([a, b]) => {
      const tds = [...document.querySelectorAll('.ntable .td')].filter((td) => getComputedStyle(td).display !== 'none');
      const td = tds[Math.floor(a * tds.length)];
      if (!td) return null;
      const rr = td.getBoundingClientRect();
      return b < 0.7 ? { x: rr.right - 1, y: rr.top + rr.height / 2, dx: Math.round((b - 0.35) * 200), dy: 0 } : { x: rr.left + rr.width / 2, y: rr.bottom - 1, dx: 0, dy: Math.round((b - 0.85) * 200) };
    }, [a, b]);
    if (!at) return 'drag: no table';
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + at.dx, at.y + at.dy, { steps: 3 });
    await page.mouse.up();
    return `drag a line at ${Math.round(at.x)},${Math.round(at.y)} by ${at.dx},${at.dy}`;
  }
  return page.evaluate(([op, a, b]) => {
    const e = (window as any).__nx.ed, t = e.tables;
    const styles = ['thin', 'thick', 'double', 'dashed', 'dotted', 'none'];
    const sides = ['all', 'outside', 'inside', 'insideh', 'insidev', 'top', 'bottom', 'left', 'right', 'none'];
    let what = op;
    if (e.mode !== 'text') return `${op}: not in text`;
    if (op === 'split') (t.split(1 + Math.floor(a * 3), 1 + Math.floor(b * 2)), (what = `split ${1 + Math.floor(a * 3)} × ${1 + Math.floor(b * 2)}`));
    else if (op === 'lines') (t.lineStyle = styles[Math.floor(b * 6)]), t.lines(sides[Math.floor(a * 10)]), (what = `lines ${sides[Math.floor(a * 10)]} ${styles[Math.floor(b * 6)]}`);
    else if (op === 'style') t.setLineStyle(styles[Math.floor(a * 6)]), (what = `style ${styles[Math.floor(a * 6)]}`);
    else if (op === 'shade') t.shade(a < 0.3 ? undefined : '#ffd54f');
    else t.tableCommand(op);
    e.touch();
    return what;
  }, [op, a, b] as const);
}

const KEYS = [
  'Control+Enter', 'Shift+Enter',
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Shift+ArrowLeft', 'Shift+ArrowRight', 'Shift+ArrowUp', 'Shift+ArrowDown',
  'Shift+Home', 'Shift+End', 'Control+ArrowLeft', 'Control+ArrowRight', 'Control+Shift+ArrowRight', 'Backspace', 'Delete', 'Control+Backspace',
  'Control+Delete', 'Enter', 'Tab', 'Shift+Tab', 'Control+z', 'Control+y', 'Alt+ArrowUp', 'Alt+ArrowDown',
];
const TYPED = ['a', 'b', 'x', ' ', ' ', '|', '-', '1', 'Q'];

async function step(page: Page, r: () => number): Promise<string> {
  const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  if (r() < 0.15) return tableStep(page, r);
  const roll = r();
  if (roll < 0.45) {
    const k = pick(KEYS);
    await page.keyboard.press(k);
    return k;
  }
  if (roll < 0.75) {
    const c = pick(TYPED);
    await page.keyboard.press(c === ' ' ? 'Space' : c);
    return `type ${JSON.stringify(c)}`;
  }
  // somewhere in the note: a character, a pipe, the end of a line
  const pt = await page.evaluate((u) => {
    const chars = [...document.querySelectorAll('.page .block .ch, .page .block .eol')];
    const el = chars[Math.floor(u[0] * chars.length)];
    const rr = el.getBoundingClientRect();
    return { x: rr.left + rr.width * u[1], y: rr.top + rr.height / 2 };
  }, [r(), r()]);
  if (roll < 0.82) {
    await page.mouse.click(pt.x, pt.y);
    return `click ${Math.round(pt.x)},${Math.round(pt.y)}`;
  }
  if (roll < 0.88) {
    const kind = pick(['shift', 'double', 'triple']);
    if (kind === 'shift') {
      await page.keyboard.down('Shift');
      await page.mouse.click(pt.x, pt.y);
      await page.keyboard.up('Shift');
    } else await page.mouse.click(pt.x, pt.y, { clickCount: kind === 'double' ? 2 : 3 });
    return `${kind}-click ${Math.round(pt.x)},${Math.round(pt.y)}`;
  }
  if (roll < 0.96) {
    const to = await page.evaluate((u) => {
      const chars = [...document.querySelectorAll('.page .block .ch, .page .block .eol')];
      const rr = chars[Math.floor(u * chars.length)].getBoundingClientRect();
      return { x: rr.left + rr.width / 2, y: rr.top + rr.height / 2 };
    }, r());
    await page.mouse.move(pt.x, pt.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    return `drag ${Math.round(pt.x)},${Math.round(pt.y)} → ${Math.round(to.x)},${Math.round(to.y)}`;
  }
  const text = pick(['pasted', 'two\nlines', 'a|b', '| p | q |\n| - | - |\n| 1 | 2 |']);
  await page.evaluate((t) => (window as any).__nx.ed.clipboard.paste({ clipboardData: { getData: (k: string) => (k === 'text/plain' ? t : ''), types: ['text/plain'], files: [] }, preventDefault() {} }), text);
  return `paste ${JSON.stringify(text)}`;
}

// (6 here, 24 on CI, spread over its machines; more for a longer hunt: FUZZ_SEEDS=200
// FUZZ_STEPS=300 pnpm test:e2e table-fuzz)
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = Number(env.FUZZ_SEEDS ?? (env.CI ? 24 : 6)), STEPS = Number(env.FUZZ_STEPS ?? 150), FROM = Number(env.FUZZ_FROM ?? 1);

for (const seed of Array.from({ length: SEEDS }, (_, i) => i + FROM)) {
  test(`a table survives random editing (seed ${seed})`, async ({ page, errors }) => {
    test.setTimeout(60_000 + STEPS * 1000);
    const stacks: string[] = [];
    page.on('pageerror', (e) => stacks.push((e.stack ?? '').split('\n').slice(0, 8).join('\n')));
    await open(page);
    await fresh(page);
    await type(page, 'Above the table.');
    await page.keyboard.press('Enter');
    await type(page, '| name | value |');
    await page.keyboard.press('Enter');
    await type(page, '| --- | --- |');
    await page.keyboard.press('Enter');
    await type(page, 'alpha');
    await page.keyboard.press('Tab');
    await type(page, '1');
    await page.keyboard.press('Enter');
    await type(page, 'beta');
    await page.keyboard.press('Tab');
    await type(page, '2');
    await page.keyboard.press('ArrowDown');
    await type(page, 'Below the table.');
    await page.keyboard.press('Control+Home');
    const r = rng(seed);
    const log: string[] = [];
    let prev = await state(page);
    expect(prev.rows).toHaveLength(3);
    expect(problems(prev)).toEqual([]);
    for (let i = 0; i < STEPS; i++) {
      const what = await step(page, r);
      log.push(what);
      if (env.FUZZ_TRACE === String(seed)) {
        const t = await state(page);
        console.log(`${i} ${what}  →  ${t.b}:${t.o}${t.anchor ? ` (${t.anchor.b}:${t.anchor.o})` : ''}\n` + t.text.map((x, k) => `    ${k} ${x}`).join('\n'));
      }
      const s = await state(page);
      // (the whole table selected and deleted, or undone out of existence, is fine)
      const gone = !s.rows.length;
      const bad = [...problems(s), ...errors.map((m) => `error: ${m}`), ...stacks];
      if (bad.length) {
        throw new Error(
          [`seed ${seed}, step ${i}: ${what}`, ...bad, '', `(caret before: ${prev.b}:${prev.o}${prev.anchor ? `, anchor ${prev.anchor.b}:${prev.anchor.o}` : ''}, ${prev.mode})`, 'before:', ...prev.text.map((t, k) => `  ${k}${k === prev.b ? '*' : ' '} ${t}`), 'after:', ...s.text.map((t, k) => `  ${k}${k === s.b ? '*' : ' '} ${t}`), '', 'steps:', ...log.slice(-15).map((l) => '  ' + l)].join('\n'),
        );
      }
      if (gone) break;
      prev = s;
    }
  });
}
