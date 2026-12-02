// Templates for new notes: markdown kept in the settings (config.templates), each made into a
// note by its own command (\newlecture). `{{date}}` is today's date, and the caret starts at
// `{{cursor}}` (else at the end).

import { markdownToDoc } from './mdfile';
import { block, type Doc } from './model';

/** The templates there are to start with (the settings can change them, or add others). */
export const DEFAULT_TEMPLATES: Record<string, string> = {
  lecture: '# {{cursor}}\n\n{{date}} · #lecture\n\n## Summary\n\n',
  problemset: '# {{cursor}}\n\n{{date}} · #problems\n\n> [!problem]\n> \n',
};

/** A template's command: `new` and its name in lower case, letters and digits only (\newproblemset). */
export const templateCommand = (name: string) => 'new' + name.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** A date as the templates write it: 2 December 2026. */
export const longDate = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

// (where the caret goes, through the markdown: a character nothing types)
const CARET = '';

/** A template made into a note: today's date in it, and where the caret starts. */
export function fromTemplate(text: string, now = new Date()): { doc: Doc; b: number; o: number } {
  const filled = text.replace(/\{\{\s*date\s*\}\}/g, longDate(now)).replace(/\{\{\s*cursor\s*\}\}/, CARET);
  const doc = markdownToDoc(filled);
  if (!doc.blocks.length) doc.blocks.push(block());
  for (const [b, blk] of doc.blocks.entries()) {
    const o = blk.items.findIndex((it) => it.t === 'c' && it.ch === CARET);
    if (o >= 0) {
      blk.items.splice(o, 1);
      return { doc, b, o };
    }
  }
  // (no {{cursor}}: at the end, on a line of its own)
  const last = doc.blocks[doc.blocks.length - 1];
  if (last.items.length || last.kind !== 'p') doc.blocks.push(block());
  return { doc, b: doc.blocks.length - 1, o: 0 };
}
