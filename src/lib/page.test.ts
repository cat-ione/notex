import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE, withDefaults } from './config';
import { fillFields, headsOf, isPaged, noteFields, pageNumber, paginate, sheetGeo, slotShift } from './page';
import { roman } from './numbering';

const geo = { pitch: 1000, top: 100, bottom: 900 };
/** Units of the given heights, one after another from the page's top. */
const stack = (...hs: number[]) => {
  let y = 0;
  return hs.map((h) => {
    const u = { top: y, h };
    y += h;
    return u;
  });
};

describe('page', () => {
  it('knows which notes are on paper', () => {
    expect(isPaged(DEFAULT_PAGE)).toBe(false);
    expect(isPaged({ ...DEFAULT_PAGE, size: 'canvas' })).toBe(false);
    expect(isPaged({ ...DEFAULT_PAGE, size: 'Letter' })).toBe(true);
  });

  it('measures a sheet in CSS pixels, its margins and columns', () => {
    const g = sheetGeo({ ...DEFAULT_PAGE, size: 'Letter', columns: 2 })!;
    expect(g.w).toBe(816);
    expect(g.h).toBe(1056);
    expect(g.textW).toBe(816 - 192);
    expect(g.colW * 2 + g.colGap).toBeCloseTo(g.textW);
  });

  it('turns a sheet sideways in landscape', () => {
    const g = sheetGeo({ ...DEFAULT_PAGE, size: 'A4', landscape: true })!;
    expect(g.w).toBeGreaterThan(g.h);
  });

  it('starts the first block below the top margin', () => {
    const r = paginate(stack(50, 50), geo);
    expect(r.push).toEqual([100, 0]);
    expect(r.sheets).toBe(1);
  });

  it('moves a block that would straddle a page break to the next page', () => {
    // 100 + 400 + 300 = 800, then 200 more would end at 1000, past 900
    const r = paginate(stack(400, 300, 200), geo);
    expect(r.push[2]).toBe(1000 + 100 - 800);
    expect(r.slot).toEqual([0, 0, 1]);
    expect(r.sheets).toBe(2);
  });

  it('starts a new page before a block marked to, unless it is at a page top already', () => {
    const units = stack(100, 100, 100).map((u, i) => ({ ...u, breakBefore: i > 0 }));
    const r = paginate(units, geo);
    expect(r.slot).toEqual([0, 1, 2]);
  });

  it('keeps a heading with what follows it', () => {
    const units = stack(700, 50, 200).map((u, i) => ({ ...u, keep: i === 1 }));
    const r = paginate(units, geo);
    expect(r.slot).toEqual([0, 1, 1]);
  });

  it('leaves a block taller than a page where it starts at a page top', () => {
    const r = paginate(stack(1200), geo);
    expect(r.push).toEqual([100]);
  });

  it('puts the title a third of the way down a page of its own, and the rest on the next', () => {
    const r = paginate(stack(80, 40, 30), geo, { titleGroup: 2, titlePage: true });
    expect(r.push[0]).toBeCloseTo(100 + (800 - 120) / 3);
    expect(r.slot).toEqual([0, 0, 1]);
  });

  it('fills columns before the next sheet', () => {
    const r = paginate(stack(500, 500, 500), { ...geo, columns: 2 });
    expect(r.slot).toEqual([0, 1, 2]);
    expect(r.sheets).toBe(2);
    expect(slotShift(1, 2, 1000, 300)).toEqual({ x: 300, y: -1000 });
    expect(slotShift(2, 2, 1000, 300)).toEqual({ x: 0, y: -1000 });
  });

  it('starts the first sheet’s other columns below a title across them', () => {
    const r = paginate(stack(100, 600, 300), { ...geo, columns: 2 }, { titleGroup: 1 });
    // the title ends at 200; the second column of the first sheet starts below it
    expect(r.slot).toEqual([0, 0, 1]);
    expect(800 + r.push[2] - 1000).toBeGreaterThanOrEqual(200);
  });

  it('writes page numbers in roman numerals', () => {
    expect(roman(4)).toBe('iv');
    expect(roman(1994)).toBe('mcmxciv');
    expect(pageNumber(0, { numberFrom: 1, numberStyle: 'roman' })).toBe('i');
    expect(pageNumber(2, { numberFrom: 0, numberStyle: 'arabic' })).toBe('2');
  });

  it('fills in a header’s fields and leaves unknown ones as typed', () => {
    expect(fillFields('{author} · p. {page} of {pages} {nope}', { author: 'Ada', page: '2', pages: '5' })).toBe('Ada · p. 2 of 5 {nope}');
  });

  it('gives each sheet its header and footer, none on the first when asked', () => {
    const c = withDefaults({ details: { author: 'Ada', course: '', instructor: '', date: '1 May' } });
    const p = { ...c.page, header: { left: '{author}', center: '', right: '{section}' }, firstHeader: false };
    const heads = headsOf(p, 3, noteFields(c, 'Notes'), (k) => `S${k}`);
    expect(heads[0].header).toEqual(['', '', '']);
    expect(heads[1].header).toEqual(['Ada', '', 'S1']);
    expect(heads[2].footer[1]).toBe('3');
  });

  it('gives a run of pages its own header and footer, and fills in the ## and ### headings a page is in', () => {
    const c = withDefaults({});
    const run = { from: 1, to: 2, header: { left: 'A: {subsection}', center: '', right: '' }, footer: { left: '', center: '', right: '' } };
    const p = { ...c.page, header: { left: '{section} / {subsubsection}', center: '', right: '' }, firstHeader: false, ranges: [run] };
    const secs = [
      { section: 'One', subsection: 'Sub', subsubsection: '' },
      { section: 'One', subsection: 'Sub', subsubsection: 'Deep' },
      { section: 'Two', subsection: '', subsubsection: 'x' },
    ];
    const heads = headsOf(p, 3, noteFields(c, 'Notes'), (k) => secs[k]);
    // (the first page too: the run starts there)
    expect(heads.map((h) => h.header[0])).toEqual(['A: Sub', 'A: Sub', 'Two / x']);
    expect(heads[0].footer[1]).toBe('');
    expect(heads[2].footer[1]).toBe('3');
  });
});
