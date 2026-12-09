// Problems found by the review check of 9 December 2026 (docs/review-check-2026-12-09.md). Each is
// marked `it.fails`: it fails now, which is what the check found, and passes once it's fixed.
import { describe, expect, it } from 'vitest';
import { kept } from './history';

const H = 3_600_000, D = 24 * H, now = 400 * D;

describe('version history', () => {
  // RC-D2: since c7eb6e6, the hourly and daily versions share half the room (100), so a note edited
  // on more than 100 days loses its oldest daily versions, which the old rule kept (200 at most).
  it.fails('a note edited once a day for 150 days keeps a version from each day', () => {
    const times = Array.from({ length: 150 }, (_, k) => now - (k + 2) * D);
    expect(kept(times, now).size).toBe(150);
  });
});
