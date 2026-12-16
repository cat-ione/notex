import { describe, expect, it } from 'vitest';
import { withPlace, type Place } from './places';

const at = (b: number, o = 0, top = 0): Place => ({ b, o, top });

describe('places', () => {
  it('a note left again moves to the front with its new place', () => {
    const list = withPlace(withPlace([], 'a', at(1)), 'b', at(2));
    expect(withPlace(list, 'a', at(5, 3, 40))).toEqual([['a', at(5, 3, 40)], ['b', at(2)]]);
  });

  it('only the most recently left notes are kept', () => {
    let list: [string, Place][] = [];
    for (const n of ['a', 'b', 'c', 'd']) list = withPlace(list, n, at(0), 3);
    expect(list.map(([n]) => n)).toEqual(['d', 'c', 'b']);
  });
});
