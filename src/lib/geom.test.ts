import { describe, expect, it } from 'vitest';
import { keepInside } from './geom';

describe('a menu kept inside the window', () => {
  it('stays where it was put when it fits, and moves in from an edge when it does not', () => {
    expect(keepInside(100, 200, 1000)).toBe(100);
    expect(keepInside(900, 200, 1000)).toBe(796);
    expect(keepInside(-50, 200, 1000, 8)).toBe(8);
  });

  it('round a middle: a ring at the edge moves in by as much as it sticks out', () => {
    const r = 50;
    expect(keepInside(990 - r, 2 * r, 1000, 8) + r).toBe(942);
    expect(keepInside(500 - r, 2 * r, 1000, 8) + r).toBe(500);
  });
});
