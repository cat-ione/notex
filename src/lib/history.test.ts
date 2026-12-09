import { describe, expect, it } from 'vitest';
import { kept, putPictures, takePictures } from './history';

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
  it('a note edited once a day for 150 days keeps a version from each day', () => {
    const times = Array.from({ length: 150 }, (_, k) => now + 300 * D - (k + 2) * D);
    expect(kept(times, now + 300 * D).size).toBe(150);
  });
  it('a busy day keeps a version an hour of it, and the newest from it in what room is left', () => {
    // (a version a minute today; one a day for 180 days before)
    const today = Array.from({ length: 300 }, (_, k) => now + 300 * D - k * 60_000);
    const days = Array.from({ length: 180 }, (_, k) => now + 300 * D - (k + 2) * D);
    const keep = kept([...today, ...days], now + 300 * D);
    expect(keep.size).toBe(200);
    expect(keep.has(0) && keep.has(1)).toBe(true);
    expect(days.filter((_, k) => keep.has(today.length + k)).length).toBeGreaterThanOrEqual(140);
  });
  it('200 at most, the newest', () => {
    const times = Array.from({ length: 300 }, (_, k) => now - k * 60_000);
    const keep = kept(times, now);
    expect(keep.size).toBe(200);
    expect(keep.has(0) && !keep.has(299)).toBe(true);
  });
});

describe('a note’s pictures kept apart from its versions', () => {
  const pic = (c: string) => `data:image/png;base64,${c.repeat(3000)}`;
  it('come out once each, and go back exactly where they were', async () => {
    const doc = JSON.stringify({ a: pic('A'), b: pic('B'), again: pic('A'), small: 'data:image/png;base64,AAAA', text: 'nxpic:not one' });
    const got = await takePictures(doc);
    expect(got.pics.size).toBe(2);
    expect(got.doc.length).toBeLessThan(500);
    expect(putPictures(got.doc, got.pics)).toBe(doc);
  });
  it('a note with none is as it was', async () => {
    expect(await takePictures('{"text":"hello"}')).toEqual({ doc: '{"text":"hello"}', pics: new Map() });
  });
});
