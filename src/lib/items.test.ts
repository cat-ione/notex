import { expect, it } from 'vitest';

// A block's items change only through spliceItems, appendItems and setItem (model.ts), and a
// changed character is a new object: the list's own methods on a block's items, or a field set on
// a character in place, would change the note without the page being told.
const sources = import.meta.glob<string>(['./**/*.ts', './**/*.svelte', '!./**/*.test.ts', '!./model.ts'], { query: '?raw', import: 'default', eager: true });
// (the new note dialog's preset groups have items too, not a block's)
const OTHER = new Set(['./components/NoteSetup.svelte']);

it("a block's items change only through the helpers in model.ts", () => {
  const found: string[] = [];
  for (const [path, text] of Object.entries(sources)) {
    if (OTHER.has(path)) continue;
    text.split('\n').forEach((line, i) => {
      if (/\.items\.(splice|push|unshift|shift|pop|reverse|sort|fill|copyWithin)\(|\.items\[[^\]]+\]\s*=[^=]/.test(line)) found.push(`${path}:${i + 1}  ${line.trim()}`);
    });
  }
  expect(Object.keys(sources).length).toBeGreaterThan(100);
  expect(found).toEqual([]);
});
