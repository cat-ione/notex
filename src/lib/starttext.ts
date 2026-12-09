// A preset's text to start a new note with (presets.ts): markdown, where `{{date}}` is today's
// date and the caret starts at `{{cursor}}` (else at the end).

import { markdownToDoc } from './mdfile';
import { block, type Doc, spliceItems } from './model';

/** A date as a preset's text writes it: 2 December 2026. */
export const longDate = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

// (where the caret goes, through the markdown: a character nothing types)
const CARET = '';

/** A preset's text made into a note: today's date in it, and where the caret starts. */
export function fromStartText(text: string, now = new Date()): { doc: Doc; b: number; o: number } {
  const filled = text.replace(/\{\{\s*date\s*\}\}/g, longDate(now)).replace(/\{\{\s*cursor\s*\}\}/, CARET);
  const doc = markdownToDoc(filled);
  if (!doc.blocks.length) doc.blocks.push(block());
  for (const [b, blk] of doc.blocks.entries()) {
    const o = blk.items.findIndex((it) => it.t === 'c' && it.ch === CARET);
    if (o >= 0) {
      spliceItems(blk, o, 1);
      return { doc, b, o };
    }
  }
  // (no {{cursor}}: at the end, on a line of its own)
  const last = doc.blocks[doc.blocks.length - 1];
  if (last.items.length || last.kind !== 'p') doc.blocks.push(block());
  return { doc, b: doc.blocks.length - 1, o: 0 };
}
