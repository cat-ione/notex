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

  it('a file or folder already there by a name notex wouldn’t give it stays where it is', () => {
    expect(notePath({ name: 'Why?', title: '', folder: 'Q: A', disk: 'Q: A/Why?.ntx' })).toBe('Q: A/Why?.ntx');
    expect(notePath({ name: 'Why?', title: '', folder: 'Q: A' })).toBe('Q- A/Why-.ntx');
  });

  it('a file already there gets a number after its name', async () => {
    expect(await freePath('a/v1.2.ntx', () => true)).toBe('a/v1.2.ntx');
    const there = ['a/Limits.ntx', 'a/Limits 2.ntx'];
    expect(await freePath('a/Limits.ntx', (p) => !there.includes(p))).toBe('a/Limits 3.ntx');
  });
});
