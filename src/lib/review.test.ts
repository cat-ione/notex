// Bugs found in the review of 8 December 2026 (docs/review-2026-12-08.md): each test says what
// should happen, and fails till it's fixed. `it.fails` keeps the run green, and turns it red once
// the bug is gone: make it a plain `it` then, and move it to the module's own tests.
import { describe, expect, it } from 'vitest';
import { block, chars, type Doc } from './model';
import { deserialize, serialize } from './format';
import { kept } from './history';
import { cleanPath, fileName, folderPath } from './library';
import { markdownToDoc } from './mdfile';
import { latexToDoc } from './teximport';
import { parseBib } from './bib';
import { speak } from './math/speech';

const line = (b: Doc['blocks'][number]) => b.items.map((i) => (i.t === 'c' ? i.ch : '$')).join('');
const lines = (d: Doc) => d.blocks.map(line);
const MIN = 60_000, DAY = 24 * 60 * MIN;

describe('review: files and names', () => {
  it.fails('a note’s file name has no backslash (on Windows, a folder)', () => {
    expect(fileName('a\\b')).not.toContain('\\');
  });

  it.fails('a path read from a zip stays in the notes folder', () => {
    expect(cleanPath('a/../../evil').split('/')).not.toContain('..');
  });

  it.fails('a folder’s name is one Windows can make: no : or ? in it, no dot at its end', () => {
    expect([folderPath('', 'Week 1.'), folderPath('', 'Q: why?')].join()).not.toMatch(/[:?]|\.$|\.,/);
  });

  it.fails('a file from a newer notex isn’t opened as if it were this one’s (what it adds would be lost on the next save)', () => {
    const file = JSON.stringify({ format: 'notex', version: 9, blocks: [{ kind: 'timeline', content: ['x'], events: [1, 2] }], arrows: [], later: { a: 1 } });
    let out = '';
    try {
      out = serialize(deserialize(file));
    } catch {
      return;
    }
    expect(out).toContain('events');
  });

  it.fails('a markdown table in a code block is still code when the note is opened again', () => {
    const was = ['```', '| a | b |', '| - | - |', '| 1 | 2 |', '```'];
    const back = deserialize(serialize({ blocks: was.map((l) => block(chars(l))), arrows: [], marks: [] }));
    expect(lines(back)).toEqual(was);
  });
});

describe('review: past versions', () => {
  it.fails('a long day of edits, a version a minute, doesn’t throw away yesterday’s and last week’s', () => {
    const now = 1_800_000_000_000;
    const today = Array.from({ length: 260 }, (_, k) => now - k * MIN);
    const before = [2, 3, 5, 9, 20].map((d) => now - d * DAY);
    const keep = kept([...today, ...before], now);
    expect(before.filter((_, k) => keep.has(today.length + k))).toHaveLength(before.length);
  });
});

describe('review: reading other files', () => {
  it.fails('text after a $$ that closes a formula doesn’t take the paragraphs after it into a formula', () => {
    expect(lines(markdownToDoc('$$\nx=1\n$$ where x is real.\n\nImportant.\n\n$$\ny\n$$'))).toContain('Important.');
  });

  it.fails('a LaTeX title with $’ in it is only the title', () => {
    const d = latexToDoc(String.raw`\title{The $p$'th root}\begin{document}\maketitle Body.\end{document}`);
    expect(line(d.blocks[0])).toMatch(/^# The \$.th root$/);
  });

  it.fails('an unclosed brace in one BibTeX entry doesn’t swallow the next', () => {
    const r = JSON.stringify(parseBib('@book{b, title = {Broken, year = 2001}\n@book{c, title = {Fine}, year = 2002}'));
    expect(r).toMatch(/"key":"c"/);
  });

  it.fails('a formula ending in a lone backslash can be read aloud', () => {
    expect(() => speak('a\\')).not.toThrow();
  });
});
