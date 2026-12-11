// Pasting text from elsewhere: a chat answer, a web page, another notes app, a LaTeX
// source. Its math comes in as formulas ($…$, $$…$$, \(…\), \[…\]); its markdown as the
// text it is (notex reads **bold**, `code`, # headings and ``` fences from the text), lists
// as lists (- / 1. / a) / (i)…, nested by indentation).

import { chars, math, type BlockKind, type Item, type ListMarker } from './model';
import { parseMarker } from './numbering';
import { parseLatex } from './math/parse';

export type PastedBlock = { kind: BlockKind; indent?: number; marker?: ListMarker; start?: number; more?: true; items: Item[] };

/**
 * One line of text as items: formulas from $…$ / $$…$$ (not prices: `$5 and $10` stays
 * text, as in pandoc: no space just inside the dollars, no digit right after the closing
 * one); `code` as it is, dollars and all.
 */
export function inlineItems(line: string): Item[] {
  const out: Item[] = [];
  let at = 0;
  for (const m of line.matchAll(/(`+)[^`]+?\1/g)) {
    out.push(...withMath(line.slice(at, m.index)), ...chars(m[0]));
    at = m.index! + m[0].length;
  }
  return [...out, ...withMath(line.slice(at))];
}

function withMath(line: string): Item[] {
  const out: Item[] = [];
  let last = 0;
  const prose = (s: string) => out.push(...chars(s));
  for (const m of line.matchAll(/\$\$([^$]+)\$\$|\$(?![\s$])([^$\n]*?[^\s$\\])\$(?!\d)|\$(?![\s$])([^$\s])\$(?!\d)/g)) {
    prose(line.slice(last, m.index));
    out.push(math(parseLatex((m[1] ?? m[2] ?? m[3]).trim()).row, !!m[1]));
    last = m.index! + m[0].length;
  }
  prose(line.slice(last));
  return out;
}

/** LaTeX's \(…\) and \[…\] as dollars, and a display formula spread over lines on one line. */
function normalizeMath(text: string): string {
  return text
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, m: string) => `$$${m.replace(/\s*\n\s*/g, ' ').trim()}$$`)
    .replace(/\$\$([\s\S]*?)\$\$/g, (_, m: string) => `$$${m.replace(/\s*\n\s*/g, ' ').trim()}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, m: string) => `$${m.replace(/\s*\n\s*/g, ' ').trim()}$`);
}

/**
 * Pasted text as paragraphs. Several lines: markdown's headings and lists become
 * structure (indented items nest, two spaces or a tab a level) and blank lines between
 * paragraphs go (notex spaces paragraphs itself). One line: just its text and math.
 */
export function parsePaste(text: string): PastedBlock[] {
  text = text.replace(/\r\n?/g, '\n');
  // fenced code: its fences and lines as they are (no math read in it, blank lines kept)
  const fences: PastedBlock[][] = [];
  text = text.replace(/^[ \t]*(```[\w+#.-]*)[ \t]*\n([\s\S]*?)\n?[ \t]*```[ \t]*$/gm, (_, open: string, body: string) => {
    const lines = [open, ...body.replace(/\t/g, '  ').split('\n'), '```'];
    fences.push(lines.map((l): PastedBlock => ({ kind: 'p', items: chars(l) })));
    return `\u0000${fences.length - 1}`;
  });
  const lines = normalizeMath(text).split('\n');
  if (lines.length === 1 && !fences.length) return [{ kind: 'p', items: inlineItems(lines[0]) }];
  const out: PastedBlock[] = [];
  // each depth's numbering style so far (an item's v) is Roman after iv), a letter after u))
  const styles: (ListMarker | '1.' | undefined)[] = [];
  const counts: number[] = [];
  // the list items so far that a line can go on in, by depth: where each one's text starts
  const open: { col: number; blk: PastedBlock }[] = [];
  for (const raw of lines) {
    const fence = /^\u0000(\d+)$/.exec(raw);
    if (fence) {
      out.push(...fences[+fence[1]]);
      open.length = 0;
      continue;
    }
    if (!raw.trim()) continue;
    const line = raw.replace(/\t/g, '  ');
    let m: RegExpExecArray | null;
    const item = /^(\s*)([-*+]|\d+[.)]|\(?[a-z]{1,5}[.)])\s+(.*)$/.exec(line);
    const indent = item ? Math.min(4, Math.floor(item[1].length / 2)) : 0;
    const bullet = !!item && /^[-*+]$/.test(item[2]);
    const mk = item && !bullet ? parseMarker(item[2], styles[indent]) : null;
    if ((m = /^\s*(#{1,6})\s+(.*)$/.exec(line))) out.push({ kind: 'p', items: inlineItems(`${m[1]} ${m[2]}`) });
    else if (item && (bullet || mk)) {
      // (a number that isn't the next one, 5. first or 1. again: the count starts from it)
      const style = mk ? (mk.marker ?? '1.') : undefined, next = style && styles[indent] === style ? (counts[indent] ?? 0) + 1 : 1;
      out.push({ kind: mk ? 'ol' : 'li', ...(indent ? { indent } : {}), ...(mk?.marker ? { marker: mk.marker } : {}), ...(mk && mk.n !== next ? { start: mk.n } : {}), items: inlineItems(item[3]) });
      styles.length = counts.length = indent + 1;
      styles[indent] = style;
      counts[indent] = mk?.n ?? 0;
      while (open.length && (open[open.length - 1].blk.indent ?? 0) >= indent) open.pop();
      open.push({ col: item[1].length + item[2].length + 1, blk: out[out.length - 1] });
      continue;
    }
    // under an item's text, with no marker: a line going on in that item
    const lead = /^ */.exec(line)![0].length;
    while (open.length && open[open.length - 1].col > lead) open.pop();
    const on = open[open.length - 1]?.blk;
    if (on && !m) {
      out.push({ kind: on.kind, ...(on.indent ? { indent: on.indent } : {}), ...(on.marker ? { marker: on.marker } : {}), more: true, items: inlineItems(line.trim()) });
      styles.length = (on.indent ?? 0) + 1;
      continue;
    }
    open.length = 0;
    if (!m) out.push({ kind: 'p', items: inlineItems(line.trim()) });
    styles.length = 0;
  }
  return out.length ? out : [{ kind: 'p', items: [] }];
}

