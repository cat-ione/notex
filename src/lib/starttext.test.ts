import { describe, expect, it } from 'vitest';
import { fromStartText } from './starttext';
import { BUILTIN_PRESETS } from './presets';
import { plainText } from './editor.svelte';

const lines = (t: ReturnType<typeof fromStartText>) => t.doc.blocks.map((b) => plainText(b.items));
const DAY = new Date(2026, 11, 2);

describe('a preset’s text', () => {
  it('{{date}} is today’s date, and the caret starts at {{cursor}}', () => {
    const t = fromStartText('# Lecture {{cursor}}\n\n{{ date }} · #lecture\n', DAY);
    expect(lines(t)).toEqual(['# Lecture ', '2 December 2026 · #lecture']);
    expect([t.b, t.o]).toEqual([0, 10]);
  });

  it('without {{cursor}}, the caret starts on a line after the rest', () => {
    const t = fromStartText('# Notes\n', DAY);
    expect(lines(t)).toEqual(['# Notes', '']);
    expect([t.b, t.o]).toEqual([1, 0]);
  });

  it('the problem set starts with a problem box', () => {
    const t = fromStartText(BUILTIN_PRESETS.find((p) => p.name === 'problemset')!.text!, DAY);
    expect(t.doc.blocks.some((b) => b.box?.k === 'problem')).toBe(true);
    expect([t.b, t.o]).toEqual([0, 2]);
  });
});
