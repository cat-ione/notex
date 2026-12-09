import { describe, expect, it } from 'vitest';
import { frontMatter, obsidianToMarkdown, picturesIn, readVault, VaultFiles, type VaultContext, type VaultSource } from './obsidian';

const vaultOf = (paths: string[], folder = 'Vault'): VaultContext => ({ files: new VaultFiles(paths), folder, image: (p) => `data:image/png;base64,${p.length}` });
const PATHS = ['Home.md', 'math/Limits.md', 'math/Series.md', 'physics/Limits.md', 'attachments/graph.png', 'math/pic one.png', 'papers/a.pdf'];
const conv = (text: string, from = 'math/Series.md', paths = PATHS) => obsidianToMarkdown(text, from, vaultOf(paths));

describe('an Obsidian note as markdown notex reads', () => {
  it('its front matter taken off, its tags kept as a line of #tags', () => {
    expect(frontMatter('---\ntags: [calc, exam]\naliases: x\n---\n# Title').body).toBe('# Title');
    expect(frontMatter('---\ntags:\n  - one\n  - "#two"\n---\nhi').tags).toEqual(['one', 'two']);
    expect(conv('---\ntags: calc\n---\nText')).toBe('#calc\n\nText');
    expect(conv('no front matter\n---\nhere')).toBe('no front matter\n---\nhere');
  });
  it('comments and block ids taken out', () => {
    expect(conv('a %%hidden%% b\n%%\nmany\nlines\n%%\nc ^abc123\n^quote-1')).toBe('a  b\n\nc\n');
  });
  it('a power at a line’s end isn’t a block id', () => {
    expect(conv('the square $x ^2$\n\nso x ^2')).toBe('the square $x ^2$\n\nso x ^2');
  });
  it('[[links]] find the note by its name, with its folders when two notes share it', () => {
    expect(conv('see [[Home]] and [[Series|this]]')).toBe('see [[Home]] and [[Series|this]]');
    expect(conv('[[Limits]] here')).toBe('[[Vault/math/Limits]] here');
    expect(conv('[[physics/Limits#Rules]]')).toBe('[[Vault/physics/Limits#Rules]]');
    expect(conv('[[Home.md]] [[Home#^block]] [[#Intro]] [[Missing note]]')).toBe('[[Home]] [[Home]] [[#Intro]] [[Missing note]]');
  });
  it('a note embedded is a link to it, a picture embedded the picture on a line of its own', () => {
    expect(conv('![[Home]]')).toBe('[[Home]]');
    expect(conv('![[graph.png|300]]')).toBe('![](data:image/png;base64,21)');
    expect(conv('before ![[graph.png]] after')).toBe('before \n![](data:image/png;base64,21)\nafter');
    expect(conv('> [!note]\n> ![[graph.png]]')).toBe('> [!note]\n> ![](data:image/png;base64,21)');
    expect(conv('![[nowhere.png]]')).toBe('![[nowhere.png]]');
  });
  it('markdown links to notes and pictures, by a path from the note', () => {
    expect(conv('[the home](../Home.md) and [web](https://x.org)')).toBe('[[Home|the home]] and [web](https://x.org)');
    expect(conv('![](pic%20one.png)')).toBe('![](data:image/png;base64,16)');
    expect(conv('[paper](../papers/a.pdf)')).toBe('[paper](../papers/a.pdf)');
  });
  it('code left as it is, ~~~ fences as ```', () => {
    expect(conv('`[[Home]] %%x%%`\n~~~py\n[[Home]] ^id\n~~~')).toBe('`[[Home]] %%x%%`\n```py\n[[Home]] ^id\n```');
  });
  it('the pictures a note shows, found to be read first', () => {
    expect([...picturesIn('![[graph.png]] ![](pic%20one.png) ![[Home]]', 'math/Series.md', new VaultFiles(PATHS))]).toEqual(['attachments/graph.png', 'math/pic one.png']);
  });
});

describe('a vault read in', () => {
  const files: Record<string, string> = {
    'Home.md': '# Home\n\nSee [[Limits]] and ![[graph.png]].',
    'math/Limits.md': '---\ntags: [calc]\n---\n$$\\lim_{x\\to 0} x$$',
    'graph.png': 'png',
    'board.canvas': '{}',
  };
  const src: VaultSource = {
    name: 'Vault',
    list: async () => Object.keys(files).map((path, i) => ({ path, time: 1000 + i })),
    text: async (p) => files[p],
    bytes: async (p) => new Blob([files[p]]),
  };
  it('each note in the folders it has in the vault, under one named after the vault, pictures in them', async () => {
    const r = await readVault(src, { folder: 'Vault', picture: async () => 'data:image/png;base64,AA' });
    expect(r.notes.map((n) => `${n.folder}/${n.name}`)).toEqual(['Vault/Home', 'Vault/math/Limits']);
    expect(r.pictures).toBe(1);
    expect(r.other).toBe(1);
    const home = r.notes[0].doc.blocks;
    expect(home.some((b) => b.kind === 'img' && b.src === 'data:image/png;base64,AA')).toBe(true);
    expect(r.notes[1].doc.blocks.some((b) => b.items.some((i) => i.t === 'm' && i.display))).toBe(true);
    expect(r.notes[1].updated).toBe(1001);
  });
  it('notes already here left out', async () => {
    const r = await readVault(src, { folder: 'Vault', skip: (f, n) => f === 'Vault' && n === 'Home', picture: async () => 'x' });
    expect(r.notes.map((n) => n.name)).toEqual(['Limits']);
    expect(r.same).toBe(1);
  });
});
