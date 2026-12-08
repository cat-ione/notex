import { describe, expect, it } from 'vitest';
import { welcomeDoc } from './welcome';
import { itemsText } from './markdown';

describe('the welcome note', () => {
  it('names its commands with their backslashes (one left out of the source takes a letter with it)', () => {
    for (const touch of [false, true]) {
      const lines = welcomeDoc(touch).blocks.map((b) => itemsText(b.items));
      expect(lines.filter((t) => [...t].some((c) => c < ' ' && c !== String.fromCharCode(9)))).toEqual([]);
      expect(lines.join(' ')).toContain(String.raw`use \rightbrace or \leftbrace to`);
    }
  });
});
