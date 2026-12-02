import { describe, expect, it } from 'vitest';
import { CMDS, MATH_PALETTE, type Inserter } from './defs';
import { toLatex } from './latex';
import { parseLatex } from './parse';
import { sym, type MNode, type MRow } from '../model';

/** The nodes an entry of the palette puts in. */
const nodesOf = (ins: Inserter): MNode[] => ('node' in ins ? [ins.node()] : ins.nodes());
/** Every empty slot in `row` (however deep) filled by `fill`; \text's with words (it holds no math). */
function filled(row: MRow, fill: () => MRow): MRow {
  for (const n of row)
    if (n.k === 'cmd')
      n.slots = n.slots.map((s) => (s.length ? filled(s, fill) : CMDS[n.name]?.text ? [...'if x'].map((c) => sym(c)) : fill()));
  return row;
}
/** The formula's LaTeX, and that LaTeX read back and written out again. */
const twice = (row: MRow) => {
  const once = toLatex(row);
  return [once, toLatex(parseLatex(once).row)];
};

describe('a formula written as LaTeX reads back as the same formula', () => {
  it.each(Object.keys(MATH_PALETTE))('\\%s', (name) => {
    const row = filled(nodesOf(MATH_PALETTE[name]), () => [sym('x')]);
    const [once, again] = twice(row);
    expect(again).toBe(once);
  });

  it('with the palette’s commands inside each other', () => {
    // (a small seeded random number generator, mulberry32, so a failure can be run again)
    let seed = 20261202;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const names = Object.keys(MATH_PALETTE);
    const random = (depth: number): MRow => {
      if (depth <= 0 || rand() < 0.3) return [sym(['x', 'y', '2', '+', 'a'][Math.floor(rand() * 5)])];
      const row = nodesOf(MATH_PALETTE[names[Math.floor(rand() * names.length)]]);
      if (rand() < 0.5) row.push(sym('+'), ...random(depth - 1));
      return filled(row, () => random(depth - 1));
    };
    for (let n = 0; n < 2000; n++) {
      const [once, again] = twice(random(3));
      expect(again, once).toBe(once);
    }
  });
});
