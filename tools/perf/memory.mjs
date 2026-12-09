// Memory per character: the JS heap and Blink's own (the page's elements and their layout),
// after a garbage collection, with a large note open against an almost empty one; then what
// typing and Enter add to it.
//
//   pnpm build && pnpm preview          # in another terminal
//   node tools/perf/memory.mjs [--paras=165] [--snapshot]
//
// 165 paragraphs of 400 characters is about 11,000 words. --snapshot also sorts a heap
// snapshot of a smaller note (20 paragraphs) by kind of object, plain objects by their keys
// (Svelte's signals are plain objects: {f, v, reactions, equals, rv, wv}), and another of what's
// left of it once an almost empty note has taken its place.
// URL=… measures another server (the default is the build: http://127.0.0.1:4173/?lab).
// Uses playwright-core; set CHROME to a Chromium/Chrome executable if needed.

import { chromium } from 'playwright-core';

const arg = (name, d) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? d;
const PARAS = Number(arg('paras', 165));
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' });
const page = await browser.newPage();
await page.setViewportSize({ width: 1100, height: 900 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
// (polled: the page's security policy blocks waitForFunction, which evaluates a string)
const until = async (f) => {
  while (!(await page.evaluate(f).catch(() => false))) await page.waitForTimeout(50);
};
await page.goto(process.env.URL ?? 'http://127.0.0.1:4173/?lab');
await until(() => !!window.__nx);
const cdp = await page.context().newCDPSession(page);
await cdp.send('HeapProfiler.enable');

const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r))));
/** The heaps after collecting garbage (MB), and how many elements the page has. */
async function heaps() {
  await page.waitForTimeout(1500);
  for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
  const h = await cdp.send('Runtime.getHeapUsage');
  const { nodes } = await cdp.send('Memory.getDOMCounters');
  return { js: h.usedSize / 2 ** 20, blink: (h.embedderHeapUsedSize ?? 0) / 2 ** 20, nodes };
}
const chars = () =>
  page.evaluate(() => window.__nx.ed.doc.blocks.reduce((n, b) => n + b.items.filter((i) => i.t === 'c').length, 0));
const open = async (paras) => {
  const t = Date.now();
  await page.evaluate((p) => window.__nx.loadBig(p), paras ? { paras, chars: 400 } : { paras: 1, chars: 10, mathEvery: 0, displayEvery: 0 });
  await frame();
  return Date.now() - t;
};

await open(0);
const base = await heaps();
const openMs = await open(PARAS);
const n = await chars();
const big = await heaps();
const row = (label, a, b, per, unit) =>
  console.log(
    `${label.padEnd(30)} JS ${(b.js - a.js).toFixed(1).padStart(7)} MB  Blink ${(b.blink - a.blink).toFixed(1).padStart(7)} MB  elements ${String(b.nodes - a.nodes).padStart(7)}` +
      (per ? `   per ${unit}: JS ${((1024 * (b.js - a.js)) / per).toFixed(2)} KB, Blink ${((1024 * (b.blink - a.blink)) / per).toFixed(2)} KB, ${((b.nodes - a.nodes) / per).toFixed(1)} elements` : ''),
  );
console.log(`\n${PARAS} paragraphs, ${n} characters (about ${Math.round(n / 6)} words), opened in ${openMs} ms`);
console.log(`an almost empty note: JS ${base.js.toFixed(1)} MB, Blink ${base.blink.toFixed(1)} MB, ${base.nodes} elements\n`);
row('the note open', base, big, n, 'character');

// typing in the middle of the note: the undo steps and caches it keeps
await page.evaluate(() => {
  const ed = window.__nx.ed, b = Math.floor(ed.doc.blocks.length / 2);
  ed.placeCaret(b, Math.floor(ed.doc.blocks[b].items.length / 2));
});
await page.click('.page', { position: { x: 5, y: 5 } }).catch(() => {});
await page.evaluate(() => {
  const ed = window.__nx.ed, b = Math.floor(ed.doc.blocks.length / 2);
  ed.placeCaret(b, Math.floor(ed.doc.blocks[b].items.length / 2));
});
for (let i = 0; i < 200; i++) await page.keyboard.press(i % 6 === 5 ? ' ' : 'abcdefghij'[i % 10]);
const typed = await heaps();
row('then 200 characters typed', big, typed, 200, 'key');
for (let i = 0; i < 20; i++) await page.keyboard.press('Enter'), await page.keyboard.press('x');
const entered = await heaps();
row('then Enter and x, 20 times', typed, entered, 20, 'Enter');

// another note in its place: what's left of this one should go
await open(0);
const after = await heaps();
row('then an almost empty note again', base, after);

/** A heap snapshot sorted by kind of object, the 30 biggest; `per`: characters to count them per. */
async function snapshot(label, per) {
  const parts = [];
  const take = (e) => parts.push(e.chunk);
  cdp.on('HeapProfiler.addHeapSnapshotChunk', take);
  await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false, captureNumericValue: false });
  cdp.off('HeapProfiler.addHeapSnapshotChunk', take);
  const snap = JSON.parse(parts.join(''));
  const m = snap.snapshot.meta, nf = m.node_fields.length, ef = m.edge_fields.length;
  const [ti, ni, si, eci] = ['type', 'name', 'self_size', 'edge_count'].map((f) => m.node_fields.indexOf(f));
  const [eti, eni] = ['type', 'name_or_index'].map((f) => m.edge_fields.indexOf(f));
  const types = m.node_types[ti], etypes = m.edge_types[eti];
  const by = new Map();
  let total = 0;
  for (let i = 0, e = 0; i < snap.nodes.length; i += nf) {
    const type = types[snap.nodes[i + ti]], size = snap.nodes[i + si], ec = snap.nodes[i + eci];
    let name = snap.strings[snap.nodes[i + ni]];
    if (type === 'object' && name === 'Object') {
      // (a plain object: by its first keys)
      const keys = [];
      for (let k = 0; k < ec && keys.length < 6; k++) if (etypes[snap.edges[e + k * ef + eti]] === 'property') keys.push(snap.strings[snap.edges[e + k * ef + eni]]);
      name = `{${keys.join(', ')}}`;
    }
    e += ec * ef;
    const k = `${type} ${name.slice(0, 70)}`;
    const v = by.get(k) ?? { n: 0, size: 0 };
    v.n++, (v.size += size), (total += size);
    by.set(k, v);
  }
  console.log(`\nheap snapshot, ${label}: ${(total / 2 ** 20).toFixed(1)} MB in all; the most by kind:`);
  for (const [k, v] of [...by].sort((a, b) => b[1].size - a[1].size).slice(0, 30))
    console.log(`  ${(v.size / 2 ** 20).toFixed(2).padStart(7)} MB  ${String(v.n).padStart(8)} (${(v.n / per).toFixed(2)} per character)  ${k}`);
}

if (process.argv.includes('--snapshot')) {
  // (in a page loaded afresh, so nothing of the notes before is in it)
  await page.reload();
  await until(() => !!window.__nx);
  await open(20);
  await heaps();
  const sn = await chars();
  await snapshot(`20 paragraphs (${sn} characters)`, sn);
  // what's still held of it once another note has taken its place
  await open(0);
  await heaps();
  await snapshot(`after an almost empty note took its place (counted per character of the note before)`, sn);
}

console.log(errs.length ? `\nerrors: ${errs.join('; ')}` : '\nno errors');
await browser.close();
