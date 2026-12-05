import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, forNote } from './config';
import { BUILTIN_PRESETS, describeSetup } from './presets';

const preset = (name: string) => forNote(DEFAULT_CONFIG, BUILTIN_PRESETS.find((p) => p.name === name)!.settings);

describe('presets', () => {
  it('papers and reports turn the notebook tools off, and keep typing', () => {
    for (const p of BUILTIN_PRESETS.filter((p) => p.group === 'writing').map((p) => p.name).concat('labreport', 'exam'))
      expect(preset(p).allow, p).toEqual({ typing: true, drawing: false, annotations: false, links: false, checklists: false, pdfpages: false });
  });

  it('papers and reports set their headings in the text font, and notes keep the code font', () => {
    for (const p of BUILTIN_PRESETS.filter((p) => p.group === 'writing').map((p) => p.name).concat('labreport', 'exam'))
      expect(preset(p).fonts.heading, p).toBe('body');
    expect(preset('lecture').fonts.heading).toBe('');
    expect(preset('article').fonts).toEqual({ prose: '"Times New Roman", Times, "Nimbus Roman", serif', mono: '', heading: 'body' });
  });

  it('a problem set keeps drawing and annotations for the working, and nothing else of a notebook', () => {
    expect(preset('problemset').allow).toEqual({ typing: true, drawing: true, annotations: true, links: false, checklists: false, pdfpages: false });
  });

  it('notes and drawings allow everything they did', () => {
    for (const p of ['blank', 'lecture', 'math', 'meeting', 'reading', 'journal', 'cheatsheet', 'cards', 'canvas']) expect(Object.values(preset(p).allow).every(Boolean), p).toBe(true);
  });

  it('say what a note has off in a few words, counting past two', () => {
    expect(describeSetup(preset('whiteboard'))).toBe('infinite canvas · typing and annotations turned off');
    expect(describeSetup(preset('essay'))).toMatch(/· drawing, annotations and 3 more turned off$/);
  });
});
