import { describe, expect, it } from 'vitest';
import { cleanPath, folderName, folderPath, parentOf, within } from './library';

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
