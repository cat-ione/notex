import { describe, expect, it } from 'vitest';
import { bindKey, cannotBind, cleanBound, dragHeld, KEY_ACTIONS, keyLabel, keysOf, label, relabel, resetKey, resolve } from './keymap';

describe('keys as the app shows them', () => {
  it.each([
    ['C-S-e', 'ctrl+shift+e'],
    ['C--', 'ctrl+-'],
    ['A-Left', 'alt+←'],
    ['F1', 'F1'],
    ['S-F3', 'shift+F3'],
    ['Escape', 'esc'],
    ['C-\\', 'ctrl+\\'],
    ['S', 'S'],
    ['-', '-'],
  ])('%s is %s', (k, want) => expect(keyLabel(k)).toBe(want));
});

describe('a key you set', () => {
  it('is read as the action’s own key, where the action works', () => {
    const { bound } = bindKey({}, 'bold', 'C-S-b');
    expect(resolve('C-S-b', 'text', bound)).toBe('C-b');
    // (in a formula, bold isn't there: the key is just itself)
    expect(resolve('C-S-b', 'math', bound)).toBe('C-S-b');
  });

  it('leaves the action’s own key doing nothing, and other keys as they are', () => {
    const { bound } = bindKey({}, 'bold', 'C-S-b');
    expect(resolve('C-b', 'text', bound)).toBeNull();
    expect(resolve('C-i', 'text', bound)).toBe('C-i');
    expect(resolve('x', 'text', bound)).toBe('x');
  });

  it('for anywhere, works everywhere', () => {
    const { bound } = bindKey({}, 'find', 'F6');
    for (const ctx of ['text', 'math', 'sketch', 'style', 'other'] as const) expect(resolve('F6', ctx, bound)).toBe('C-f');
    expect(resolve('C-f', 'math', bound)).toBeNull();
  });

  it('is taken from the action that had it, where both work, and not from one elsewhere', () => {
    const r = bindKey({}, 'bold', 'C-i');
    expect(r.took.map((x) => x.id)).toEqual(['italic']);
    expect(keysOf('italic', r.bound)).toEqual([]);
    expect(resolve('C-i', 'text', r.bound)).toBe('C-b');
    // a drawing tool's letter and a selected drawing's are apart
    const t = bindKey({}, 'toolpen', 'c');
    expect(t.took.map((x) => x.id)).toEqual(['colour']);
    expect(keysOf('stylecolour', t.bound)).toEqual(['c']);
  });

  it('with shift held, selects as the move it stands for does', () => {
    const { bound } = bindKey({}, 'wordleft', 'A-b');
    expect(resolve('A-b', 'text', bound)).toBe('C-Left');
    expect(resolve('A-S-b', 'text', bound)).toBe('C-S-Left');
    expect(resolve('C-S-Left', 'text', bound)).toBeNull();
  });

  it('kept only while it differs: an action set back to its own keys, or reset, isn’t kept', () => {
    const { bound } = bindKey({}, 'bold', 'C-S-b');
    expect(resetKey(bound, 'bold')).toEqual({});
    expect(bindKey(bindKey({}, 'pdf', 'F9').bound, 'pdf', 'C-p').bound).toEqual({});
  });
});

describe('what a key can be', () => {
  it('where you type, needs ctrl or alt (or is a function key); while drawing, a letter does', () => {
    expect(cannotBind('bold', 'b')).toMatch(/types itself/);
    expect(cannotBind('bold', 'S-b')).toMatch(/types itself/);
    expect(cannotBind('bold', 'A-b')).toBe('');
    expect(cannotBind('find', 'F6')).toBe('');
    expect(cannotBind('toolpen', 'b')).toBe('');
    expect(cannotBind('nextbox', 'Tab')).toBe('');
  });

  it('never copy, cut or paste, or the keys that move and edit', () => {
    expect(cannotBind('bold', 'C-c')).toMatch(/clipboard/);
    expect(cannotBind('toolpen', 'Enter')).toMatch(/moving and editing/);
    expect(cannotBind('find', 'S-Left')).toMatch(/moving and editing/);
  });

  it('every action has a key of its own, and ids are unique', () => {
    expect(new Set(KEY_ACTIONS.map((x) => x.id)).size).toBe(KEY_ACTIONS.length);
    for (const x of KEY_ACTIONS) expect(x.keys.length, x.id).toBeGreaterThan(0);
  });
});

describe('the app’s keys said with yours', () => {
  const { bound } = bindKey(bindKey({}, 'bold', 'C-S-b').bound, 'toolpen', 'b');

  it('a key and a list of keys', () => {
    expect(label('C-b', 'text', bound)).toBe('ctrl+shift+b');
    expect(label('C-i', 'text', bound)).toBe('ctrl+i');
    expect(label('p', 'sketch', bound)).toBe('b');
    expect(relabel('ctrl+b  ctrl+i', 'text', bound, 'alt', 'list')).toBe('ctrl+shift+b  ctrl+i');
    expect(relabel('p / 7', 'sketch', bound, 'alt', 'list')).toBe('b / b');
  });

  it('in text, keys with ctrl and the like anywhere, a plain one only first in a hint’s part, never in a sentence', () => {
    expect(relabel('bold  Ctrl+B', 'text', bound)).toBe('bold  ctrl+shift+b');
    expect(relabel('v select · p pen · drag a pen line', 'sketch', bound, 'alt', 'hint')).toBe('v select · b pen · drag a pen line');
    expect(relabel('p is for pen', 'sketch', bound)).toBe('p is for pen');
    // (ctrl+b inside ctrl+shift+b isn't it)
    expect(relabel('ctrl+shift+bx', 'text', bound)).toBe('ctrl+shift+bx');
  });

  it('alt+drag with the drag key set', () => {
    expect(relabel('alt+drag draws an arrow, alt+shift+drag a shape', 'text', {}, 'ctrl+alt')).toBe('ctrl+alt+drag draws an arrow, ctrl+alt+shift+drag a shape');
    expect(dragHeld({ altKey: true, ctrlKey: false }, 'ctrl+alt')).toBe(false);
    expect(dragHeld({ altKey: true, ctrlKey: true }, 'ctrl+alt')).toBe(true);
    expect(dragHeld({ altKey: true, ctrlKey: false }, 'alt')).toBe(true);
  });
});

describe('keys from the config file', () => {
  it('only known actions and key names are kept', () => {
    expect(cleanBound({ bold: ['C-S-b', 3], nope: ['x'], italic: 'C-i', find: ['C-f'] })).toEqual({ bold: ['C-S-b'] });
    expect(cleanBound(null)).toEqual({});
  });
});
