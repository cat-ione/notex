import { describe, expect, it } from 'vitest';
import { kept } from './history';

const H = 3_600_000, D = 24 * H, now = 100 * D;

describe('which versions are kept', () => {
  it('every one from the last day', () => {
    const times = Array.from({ length: 30 }, (_, k) => now - k * 10 * 60_000);
    expect(kept(times, now).size).toBe(30);
  });
  it('the newest an hour for the week before, the newest a day before that', () => {
    // (four an hour, two days ago; four a day, twenty days ago)
    const hours = [0, 10, 20, 30].map((m) => now - 2 * D - 40 * 60_000 + m * 60_000);
    const days = [0, 3, 6, 9].map((h) => now - 20 * D - 12 * H + h * H);
    const keep = kept([...hours, ...days], now);
    expect([...keep].sort()).toEqual([3, 7]);
  });
  it('200 at most, the newest', () => {
    const times = Array.from({ length: 300 }, (_, k) => now - k * 60_000);
    const keep = kept(times, now);
    expect(keep.size).toBe(200);
    expect(keep.has(0) && !keep.has(299)).toBe(true);
  });
});
