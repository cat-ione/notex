import { describe, expect, it } from 'vitest';
import { DEFAULT_TEMPLATES, fromTemplate, templateCommand } from './templates';
import { plainText } from './editor.svelte';

const lines = (t: ReturnType<typeof fromTemplate>) => t.doc.blocks.map((b) => plainText(b.items));
const DAY = new Date(2026, 11, 2);

describe('templates', () => {
  it('a template’s command is new and its name, letters and digits only', () => {
    expect(templateCommand('lecture')).toBe('newlecture');
    expect(templateCommand('Problem set 2')).toBe('newproblemset2');
  });

  it('{{date}} is today’s date, and the caret starts at {{cursor}}', () => {
    const t = fromTemplate('# Lecture {{cursor}}\n\n{{ date }} · #lecture\n', DAY);
    expect(lines(t)).toEqual(['# Lecture ', '2 December 2026 · #lecture']);
    expect([t.b, t.o]).toEqual([0, 10]);
  });

  it('without {{cursor}}, the caret starts on a line after the rest', () => {
    const t = fromTemplate('# Notes\n', DAY);
    expect(lines(t)).toEqual(['# Notes', '']);
    expect([t.b, t.o]).toEqual([1, 0]);
  });

  it('the problem set starts with a problem box', () => {
    const t = fromTemplate(DEFAULT_TEMPLATES.problemset, DAY);
    expect(t.doc.blocks.some((b) => b.box?.k === 'problem')).toBe(true);
    expect([t.b, t.o]).toEqual([0, 2]);
  });
});
