import { expect, it } from 'vitest';
import editor from './editor.svelte.ts?raw';
import pane from './components/NotePane.svelte?raw';

// Over budget: move an area into a part (src/lib/editor/) or a component, don't raise the number.
for (const [name, text, most] of [['editor.svelte.ts', editor, 2000], ['NotePane.svelte', pane, 2100]] as const)
  it(`${name} has at most ${most} lines`, () => {
    const lines = text.split('\n').length;
    expect(lines).toBeGreaterThan(1000);
    expect(lines).toBeLessThanOrEqual(most);
  });
