import { describe, expect, it } from 'vitest';
import { freePath, notePath } from './vault.svelte';

describe('the notes folder', () => {
  it('a note’s file is in its folder, named as the note is', () => {
    expect(notePath({ name: 'Limits', title: 'Limits of sequences', folder: 'math/analysis' })).toBe('math/analysis/Limits.ntx');
    expect(notePath({ name: 'a/b: c?', title: '', folder: '' })).toBe('a-b- c-.ntx');
  });

  it('an untitled note is named by its first line, and keeps that name as its first line changes', () => {
    expect(notePath({ name: 'untitled', title: 'Week 3', folder: '' })).toBe('Week 3.ntx');
    expect(notePath({ name: 'untitled', title: '', folder: 'x' })).toBe('x/untitled.ntx');
    expect(notePath({ name: 'untitled', title: 'Week 3, groups', folder: 'algebra', disk: 'Week 3.ntx' })).toBe('algebra/Week 3.ntx');
  });

  it('a file already there (in any case) gets a number after its name', () => {
    expect(freePath('a/Limits.ntx', new Set())).toBe('a/Limits.ntx');
    expect(freePath('a/Limits.ntx', new Set(['a/limits.ntx', 'a/limits 2.ntx']))).toBe('a/Limits 3.ntx');
  });
});
