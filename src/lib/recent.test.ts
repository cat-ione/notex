import { describe, expect, it } from 'vitest';
import { KEEP_RECENT, withRecent, type Recent } from './recent';

describe('recent notes', () => {
  it('the note opened goes first, once, by id or by path', () => {
    const list = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { path: '/x.ntx', name: 'x' }];
    expect(withRecent(list, { id: 'b', name: 'B, renamed' }).map((r) => r.name)).toEqual(['B, renamed', 'A', 'x']);
    expect(withRecent(list, { path: '/x.ntx', name: 'x' }).map((r) => r.name)).toEqual(['x', 'A', 'B']);
  });

  it('only so many are kept', () => {
    let list: Recent[] = [];
    for (let i = 0; i < KEEP_RECENT + 5; i++) list = withRecent(list, { id: String(i), name: String(i) });
    expect(list).toHaveLength(KEEP_RECENT);
    expect(list[0].name).toBe(String(KEEP_RECENT + 4));
  });

  it('as many as the setting says', () => {
    let list: Recent[] = [];
    for (let i = 0; i < 30; i++) list = withRecent(list, { id: String(i), name: String(i) }, 20);
    expect(list).toHaveLength(20);
  });
});
