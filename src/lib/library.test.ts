import { describe, expect, it } from 'vitest';
import { cleanPath, exportNames, folderName, folderPath, newName, parentOf, titleOf, within } from './library';
import { block, chars } from './model';

describe('folders', () => {
  it('a folder’s parent and its own name come from its path', () => {
    expect(parentOf('math/analysis/limits')).toBe('math/analysis');
    expect(parentOf('math')).toBe('');
    expect(folderName('math/analysis')).toBe('analysis');
    expect(folderName('math')).toBe('math');
  });

  it('a folder is within itself and its parents, and everything is within the top', () => {
    expect(within('math/analysis', 'math')).toBe(true);
    expect(within('math', 'math')).toBe(true);
    expect(within('mathematics', 'math')).toBe(false);
    expect(within('math', 'math/analysis')).toBe(false);
    expect(within('anything', '')).toBe(true);
  });

  it('a new folder’s name has no slashes and no spaces at its ends', () => {
    expect(folderPath('math', ' analysis ')).toBe('math/analysis');
    expect(folderPath('', 'a/b')).toBe('a-b');
    expect(folderPath('math', '   ')).toBe('');
  });

  it('a path typed or read from a zip is cleaned up', () => {
    expect(cleanPath(' math / analysis/')).toBe('math/analysis');
    expect(cleanPath('')).toBe('');
  });
});

describe('a note named by its preset', () => {
  it('is New and the preset’s name in title case', () => {
    expect(newName('lecture notes')).toBe('New Lecture Notes');
    expect(newName('IEEE paper')).toBe('New IEEE Paper');
    expect(newName('note')).toBe('New Note');
  });

  it('till it has a first line, which names it instead', () => {
    const doc = { blocks: [block(chars('# '))], arrows: [], marks: [], kind: 'lecture notes' };
    expect(titleOf(doc)).toBe('New Lecture Notes');
    expect(titleOf({ ...doc, blocks: [block(chars('# Limits'))] })).toBe('Limits');
    expect(titleOf({ ...doc, kind: undefined })).toBe('');
    // (the preset's own lines, like a date, don't name it; a heading further down does)
    // (no heading at all: its first line, as an untitled note's)
    expect(titleOf({ ...doc, blocks: [block(chars('5 December · #lecture'))] })).toBe('5 December · #lecture');
    expect(titleOf({ ...doc, blocks: [block(chars('# ')), block(chars('5 December'))] })).toBe('New Lecture Notes');
    expect(titleOf({ ...doc, blocks: [block(chars('5 December')), block(chars('## Limits'))] })).toBe('Limits');
    expect(titleOf({ ...doc, blocks: [block(chars('# ')), block(chars('## Summary'))] })).toBe('New Lecture Notes');
  });
});

describe('exporting notes', () => {
  const row = (name: string, folder: string, updated: number, title = '') => ({ name, title, folder, updated, doc: name });

  it('names each file as the list shows the note, in its folder, the latest first and none twice', () => {
    const files = exportNames([row('limits', 'math', 1), row('untitled', '', 3, 'Groups: a set'), row('limits', 'math', 2), row('Limits', '', 4)]);
    expect(files.map((f) => f.name)).toEqual(['Limits.ntx', 'Groups- a set.ntx', 'math/limits.ntx', 'math/limits (2).ntx']);
  });
});
