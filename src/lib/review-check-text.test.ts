// Problems found by the review check of 9 December 2026 (docs/review-check-2026-12-09.md), in how
// the page reads markdown. Each is marked `it.fails`: it fails now, and passes once it's fixed.
import { describe, expect, it } from 'vitest';
import { chars, type Item } from './model';
import { parseInline } from './markdown';
import { plainText } from './editor/shared';

const formula = (id: string): Item => ({ t: 'm', id, root: [{ k: 'sym', id: `${id}s`, v: 'x' }], display: false });

describe('markdown read on the page', () => {
  // RC-T1: since 4141dd7 the page reads a formula as OBJ, as the exports do, and parseInline won't
  // let a link's text hold OBJ: a titled link with a formula in it is no longer a link.
  it.fails('a link whose words hold a formula is still a link with those words', () => {
    const items = [...chars('[proof that '), formula('f1'), ...chars(' is odd](https://example.org)')];
    const links = parseInline(plainText(items)).links;
    expect(links.map((l) => [l.start, l.end, l.to])).toEqual([[0, items.length, 'https://example.org']]);
  });
  it.fails('a [[note link]] with a formula in its name is still a link', () => {
    const items = [...chars('see [[limits of '), formula('f2'), ...chars(']]')];
    expect(parseInline(plainText(items)).links).toHaveLength(1);
  });
});
