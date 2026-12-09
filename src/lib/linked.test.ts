import { describe, expect, it } from 'vitest';
import { isLink, shown } from './linked.svelte';
import { imageReply, openBefore } from './files';

describe('images from links', () => {
  it('a link shows as itself in a browser, and not at all with the setting off; a kept image always shows', () => {
    const url = 'https://pictures.example/dot.gif', kept = 'data:image/gif;base64,R0lGOD';
    expect(shown(url, true)).toBe(url);
    expect(shown(url, false)).toBeUndefined();
    expect(shown(kept, false)).toBe(kept);
    expect(shown(undefined, true)).toBeUndefined();
    // (a file's address, as a markdown import can have, or anything else that isn't an image's: not loaded)
    expect(['figs/one.png', 'javascript:alert(1)', 'data:text/html,<b>'].map((s) => shown(s, true))).toEqual([undefined, undefined, undefined]);
    expect([url, 'HTTP://x.example/a.png', kept, 'blob:x', undefined].map(isLink)).toEqual([true, true, false, false, false]);
  });

  it('the desktop app sends an image as its kind, a newline, then its bytes', async () => {
    const b = imageReply(new Uint8Array([...new TextEncoder().encode('image/png\n'), 0x89, 0x50, 10, 3]));
    expect(b.type).toBe('image/png');
    expect([...new Uint8Array(await b.arrayBuffer())]).toEqual([0x89, 0x50, 10, 3]);
  });
});

describe('what an older notex had open', () => {
  it('the notes folder, the recent files and the files open in panes are handed to the desktop app', () => {
    const kept = new Map<string, string>([
      ['notex.root', 'C:/notes'],
      ['notex.recent', JSON.stringify([{ path: 'C:/docs/essay.ntx', name: 'essay' }, { id: 'n1', name: 'kept in the browser' }])],
      ['notex.pane.p1.file', JSON.stringify({ path: 'D:/work/proof.ntx', name: 'proof' })],
      ['notex.pane.p2.file', JSON.stringify({ path: null, name: 'untitled' })],
      ['notex.file', JSON.stringify({ path: 'C:/docs/essay.ntx', name: 'essay' })],
      ['notex.zoom', '1.2'],
    ]);
    const was = (globalThis as any).localStorage;
    (globalThis as any).localStorage = { getItem: (k: string) => kept.get(k) ?? null, key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
    try {
      expect(openBefore()).toEqual({ files: ['C:/docs/essay.ntx', 'D:/work/proof.ntx'], dirs: ['C:/notes'] });
    } finally {
      (globalThis as any).localStorage = was;
    }
    // (no storage at all: nothing)
    expect(openBefore()).toEqual({ files: [], dirs: [] });
  });
});
