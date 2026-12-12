// The markdown in a note's text, as Obsidian reads it: the markers (** * ` # ```) are
// characters like any other, and what they mean (bold, a heading, a code block) is read
// from the text after every edit (Editor.derive). Shown or hidden is the renderer's call.

/**
 * A character's meaning: bold, italic, code, struck, highlighted, a link's, whether it's one
 * of the markers; a footnote's label ([^1]); a citation's first bracket, which shows its
 * number ([@rudin] as [1]); a blank to fill in (three underscores or more).
 */
export const BOLD = 1, ITALIC = 2, CODE = 4, MARK = 8, STRIKE = 16, HIGHLIGHT = 32, LINK = 64, FOOT = 256, CITE = 512, UNDER = 1024, SUP = 2048, SUB = 4096, BLANK = 8192;

/** One styled span: items start..end (exclusive), the first `open` and last `close` of them markers; `style`: a text style's (bold… code), not a link's or a reference's. */
export type Span = { start: number; end: number; open: number; close: number; style?: true };
/**
 * A link: items start..end (its markers included: the first `open` and last `close`), to a
 * note by name (`note`) or a web address.
 */
export type Link = { start: number; end: number; open: number; close: number; to: string; note: boolean };
/** What a list of contents lists: the headings, the figures or the tables. */
export type ContentsKind = 'toc' | 'lof' | 'lot';
/**
 * A list of contents alone on a line: a table of contents, `[toc]` (as many markdown editors write
 * it), `[[toc]]` or `\tableofcontents`; a list of figures, `[lof]` or `\listoffigures`; of tables,
 * `[lot]` or `\listoftables`. Null: not one.
 */
export function contentsOf(text: string): ContentsKind | null {
  const m = /^\s*(?:\[(toc|lof|lot)\]|\[\[toc\]\]|\\(tableofcontents|listoffigures|listoftables))\s*$/i.exec(text);
  if (!m) return null;
  const k = (m[1] ?? m[2] ?? 'toc').toLowerCase();
  return k === 'lof' || k === 'listoffigures' ? 'lof' : k === 'lot' || k === 'listoftables' ? 'lot' : 'toc';
}
export const isContents = (text: string) => contentsOf(text) !== null;

/** What a paragraph that is a list of contents lists (see contentsOf), or null. */
export const contentsKind = (blk: { kind: string; items: { t: string; ch?: string }[] }): ContentsKind | null =>
  blk.kind === 'p' && blk.items.length >= 5 && blk.items.length < 20 && blk.items.every((i) => i.t === 'c') ? contentsOf(blk.items.map((i) => i.ch).join('')) : null;
/** A paragraph that is a list of contents: of headings, figures or tables. */
export const contentsBlock = (blk: { kind: string; items: { t: string; ch?: string }[] }) => contentsKind(blk) !== null;

/**
 * A footnote ([^1], pandoc's) or a citation ([@rudin]): items start..end, its key, and whether
 * it's where the footnote or the source is written out (a line starting [^1]: or [@rudin]:).
 * `cites`: each source a citation names, with a page or a chapter after it, as pandoc writes
 * them: [@rudin, p. 12] or [@rudin; @stein, ch. 2] (`key` is the first).
 */
export type Ref = { start: number; end: number; kind: 'foot' | 'cite'; key: string; def: boolean; cites: Cite[] };
export type Cite = { key: string; loc: string };

/** What isn't a character (a formula) in the text handed to these. */
export const OBJ = '￼';

/** Items as the text these read: a formula is OBJ. */
export const itemsText = (items: readonly { t: string; ch?: string }[]) => items.map((i) => (i.t === 'c' ? i.ch : OBJ)).join('');

const space = (c: string | undefined) => c === undefined || /\s/.test(c);
const wordChar = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c);

/**
 * Inline markdown of a paragraph's text: `code` (a run of backticks to the next run as
 * long), then ***both***, **bold**, *italic*, __bold__, _italic_, ~~struck~~, ==highlighted==,
 * ++underlined++, ^superscript^ and ~subscript~ (pandoc's) (exact runs, no space just inside;
 * underscores not inside words). Code holds no markers or
 * formulas; emphasis may hold code, formulas and emphasis of the other kind. Links:
 * [[a note]], [[a note|what shows]], [text](address) and bare https:// addresses (not in
 * code). Flags per character, the spans and the links.
 */
export function parseInline(text: string): { flags: Uint16Array; spans: Span[]; links: Link[]; refs: Ref[] } {
  const n = text.length;
  const flags = new Uint16Array(n);
  const spans: Span[] = [];
  /** Characters a marker can't be: in code, or already a marker. */
  const used = new Uint8Array(n);
  const runAt = (i: number, c: string) => {
    let L = 0;
    while (text[i + L] === c) L++;
    return L;
  };

  for (let i = 0; i < n; ) {
    if (text[i] !== '`') {
      i++;
      continue;
    }
    const L = runAt(i, '`');
    let close = -1;
    for (let j = i + L; j < n; ) {
      if (text[j] === OBJ) break;
      if (text[j] !== '`') {
        j++;
        continue;
      }
      const K = runAt(j, '`');
      if (K === L) {
        close = j;
        break;
      }
      j += K;
    }
    if (close < 0 || close === i + L) {
      i += L;
      continue;
    }
    for (let k = i; k < close + L; k++) (flags[k] |= CODE), (used[k] = 1);
    for (let k = 0; k < L; k++) (flags[i + k] |= MARK), (flags[close + k] |= MARK);
    spans.push({ start: i, end: close + L, open: L, close: L, style: true });
    i = close + L;
  }

  // links: their markers hidden but while the caret is at them, what shows is the link's
  const links: Link[] = [];
  /** No character from `a` to `b` taken already, or a formula (but in `words`, from one to the other: a link's words may hold one, not its address). */
  const free = (a: number, b: number, words = [0, 0]) => {
    for (let k = a; k < b; k++) if (used[k] || (text[k] === OBJ && (k < words[0] || k >= words[1]))) return false;
    return true;
  };
  const link = (start: number, end: number, open: number, close: number, to: string, note: boolean) => {
    for (let k = start; k < end; k++) used[k] = 1;
    for (let k = start + open; k < end - close; k++) flags[k] |= LINK;
    for (let k = 0; k < open; k++) flags[start + k] |= MARK;
    for (let k = 1; k <= close; k++) flags[end - k] |= MARK;
    if (open || close) spans.push({ start, end, open, close });
    links.push({ start, end, open, close, to, note });
  };
  for (const m of text.matchAll(/\[\[([^[\]|\n]+?)(?:\|([^[\]\n]+?))?\]\]/g)) {
    const a = m.index!, z = a + m[0].length, open = m[2] ? 3 + m[1].length : 2;
    // (a formula may be in what it says, [[a note|its words]], not in the note's name)
    if (free(a, z, m[2] ? [a + open, z - 2] : undefined)) link(a, z, open, 2, m[1].trim(), true);
  }
  for (const m of text.matchAll(/\[([^[\]\n]+)\]\((\S+?)\)/g)) {
    const a = m.index!, z = a + m[0].length;
    if (free(a, z, [a + 1, a + 1 + m[1].length])) link(a, z, 1, m[2].length + 3, m[2], false);
  }
  for (const m of text.matchAll(/\bhttps?:\/\/[^\s<>"\uFFFC]+/g)) {
    const a = m.index!;
    // (not the punctuation after it, or a closing bracket it didn't open)
    let z = a + m[0].length;
    while (z > a && /[.,;:!?'"]/.test(text[z - 1])) z--;
    if (text[z - 1] === ')' && !text.slice(a, z).includes('(')) z--;
    if (free(a, z)) link(a, z, 0, 0, text.slice(a, z), false);
  }

  // footnotes and citations: [^1] and [@rudin], and at a line's start, [^1]: and [@rudin]:
  // where they're written out. Their markers hide; a footnote's label shows raised, a
  // citation as its number (drawn by its first bracket). A citation may give a page and name
  // more sources: [@rudin, p. 12; @stein].
  const refs: Ref[] = [];
  for (const m of text.matchAll(CITE_RE)) {
    const a = m.index!, z = a + m[0].length, foot = m[1] === '^', more = !!m[3];
    if (foot && more) continue;
    const def = a === 0 && !!m[4] && !more;
    // (a ] : in the middle of a line is a reference followed by a colon)
    const end = def ? z : z - (m[4]?.length ?? 0);
    if (!free(a, end)) continue;
    // (written out, the space after its colon stays in sight, between its label and its text)
    const marks = def && /\s$/.test(m[4]) ? end - 1 : end;
    for (let k = a; k < end; k++) used[k] = 1;
    for (let k = a; k < marks; k++) flags[k] |= MARK;
    if (foot) for (let k = a + 2; k < a + 2 + m[2].length; k++) flags[k] = (flags[k] & ~MARK) | FOOT;
    else flags[a] |= CITE;
    spans.push({ start: a, end, open: 2, close: end - a - 2 - m[2].length });
    refs.push({ start: a, end, kind: foot ? 'foot' : 'cite', key: m[2], def, cites: foot ? [{ key: m[2], loc: '' }] : citesOf(text.slice(a + 1, end - 1)) });
  }

  // a blank to fill in: three underscores or more in a row (never emphasis), drawn as a line as
  // long as they are, made longer or shorter by typing or deleting them
  for (let i = 0; i < n; i++) {
    if (text[i] !== '_' || used[i]) continue;
    const run = runAt(i, '_');
    if (run >= 3 && ![...Array(run).keys()].some((k) => used[i + k])) for (let k = 0; k < run; k++) flags[i + k] |= BLANK;
    i += run - 1;
  }

  const kinds: [string, number, number][] = [
    ['*', 3, BOLD | ITALIC],
    ['*', 2, BOLD],
    ['_', 2, BOLD],
    ['*', 1, ITALIC],
    ['_', 1, ITALIC],
    ['~', 2, STRIKE],
    ['=', 2, HIGHLIGHT],
    ['+', 2, UNDER],
    ['^', 1, SUP],
    ['~', 1, SUB],
  ];
  for (const [c, L, style] of kinds)
    for (let i = 0; i < n; i++) {
      if (text[i] !== c || used[i] || text[i - 1] === c) continue;
      const run = runAt(i, c);
      if (run !== L || [...Array(L).keys()].some((k) => used[i + k])) {
        i += run - 1;
        continue;
      }
      if (space(text[i + L]) || (c === '_' && wordChar(text[i - 1]))) continue;
      let close = -1;
      for (let j = i + L + 1; j < n; j++) {
        if (text[j] !== c || used[j] || text[j - 1] === c) continue;
        const K = runAt(j, c);
        if (K === L && !space(text[j - 1]) && !(c === '_' && wordChar(text[j + L])) && ![...Array(L).keys()].some((k) => used[j + k])) {
          close = j;
          break;
        }
        j += K - 1;
      }
      if (close < 0) continue;
      for (let k = i + L; k < close; k++) flags[k] |= style;
      for (let k = 0; k < L; k++) {
        flags[i + k] |= MARK;
        flags[close + k] |= MARK;
        used[i + k] = used[close + k] = 1;
      }
      spans.push({ start: i, end: close + L, open: L, close: L, style: true });
      i = close + L - 1;
    }
  return { flags, spans, links, refs };
}

/** A heading line: `# ` to `###### ` at its start (the #s and the space are its prefix). */
export function headingOf(text: string): { level: number; prefix: number } | null {
  const m = /^(#{1,6}) /.exec(text);
  return m ? { level: m[1].length, prefix: m[0].length } : null;
}

/**
 * A heading left unnumbered: `{-}` (or pandoc's `{.unnumbered}`) at its end, as `# Aside {-}`.
 * How many characters at its end say so (the spaces before it too), 0 if none.
 */
export function unnumberedOf(text: string): number {
  return /\s*\{(?:-|\.unnumbered)\}\s*$/.exec(text)?.[0].length ?? 0;
}

/** A heading's words, as the outline and links name it: without its #s or `{-}`, a formula as “…”. */
export function headingText(items: readonly { t: string; ch?: string }[]): string {
  const text = itemsText(items);
  return text
    .slice(0, text.length - unnumberedOf(text))
    .replace(/^#{1,6}\s*/, '')
    .replaceAll(OBJ, '…')
    .trim();
}

/** A horizontal line: `---`, `***` or `___` (three or more) alone on a line. */
export const isRule = (text: string) => /^ {0,3}(?:-{3,}|\*{3,}|_{3,}) *$/.test(text);

/** A paragraph that is a horizontal line (its text one, and no formula in it). */
export const ruleBlock = (blk: { kind: string; items: { t: string; ch?: string }[] }) =>
  blk.kind === 'p' && blk.items.length >= 3 && blk.items.length < 40 && blk.items.every((i) => i.t === 'c') && isRule(blk.items.map((i) => i.ch).join(''));

/**
 * A table's caption as pandoc writes it, `Table: Results`: how many characters at the start of a
 * line say so (0 if none). It's one only right above or below a table (see numbering.ts).
 */
export const tableCaptionOf = (text: string) => /^Table: ?/.exec(text)?.[0].length ?? 0;

/** A page break: `\newpage` (LaTeX's and pandoc's), `\pagebreak` or `\clearpage` alone on a line. */
export const isPageBreak = (text: string) => /^\s*\\(?:newpage|pagebreak|clearpage)\s*$/.test(text);

/** Lines to write an answer on, alone on a line: `[lines]` (three of them) or `[lines 5]`. How many (0: not that). */
export function answerLinesOf(text: string): number {
  const m = /^\s*\[lines(?:\s+(\d{1,2}))?\]\s*$/i.exec(text);
  return m ? Math.max(1, Math.min(30, +(m[1] ?? 3))) : 0;
}
/** A paragraph of lines to write on (see answerLinesOf): how many, or 0. */
export const linesBlock = (blk: { kind: string; items: { t: string; ch?: string }[] }) =>
  blk.kind === 'p' && blk.items.length >= 7 && blk.items.length < 14 && blk.items.every((i) => i.t === 'c') ? answerLinesOf(blk.items.map((i) => i.ch).join('')) : 0;

/** A paragraph that is a page break (its text one: see isPageBreak). */
export const pageBreakBlock = (blk: { kind: string; items: { t: string; ch?: string }[] }) =>
  blk.kind === 'p' && blk.items.length >= 8 && blk.items.length < 20 && blk.items.every((i) => i.t === 'c') && isPageBreak(blk.items.map((i) => i.ch).join(''));

/**
 * A footnote or a citation: [^1], [@rudin], [@rudin, p. 12; @stein, ch. 2]; at a line's start,
 * with a colon, where one is written out. 1: ^ or @, 2: the (first) key, 3: the rest of a
 * citation (pages, more sources), 4: the colon.
 */
const CITE_RE = /\[(\^|@)([^\]\s[@^;,]+)((?:,[^\][;@]*)?(?:;[ \t]*@[^\]\s[@^;,]+(?:,[^\][;@]*)?)*)\](:[ \t]?)?/g;

/** The sources a citation names, from what's between its brackets: @rudin, p. 12; @stein. */
export function citesOf(inner: string): Cite[] {
  return inner.split(';').flatMap((part) => {
    const m = /^\s*@([^,\s]+)\s*(?:,\s*(.*?))?\s*$/.exec(part);
    return m ? [{ key: m[1], loc: m[2] ?? '' }] : [];
  });
}

/** Where a footnote or a source is written out: a line starting [^1]: or [@rudin]: (its kind and key), else null. */
export function refDefOf(text: string): { kind: 'foot' | 'cite'; key: string } | null {
  const m = /^\[(\^|@)([^\]\s[@^;,]+)\]:/.exec(text);
  return m ? { kind: m[1] === '^' ? 'foot' : 'cite', key: m[2] } : null;
}

/** A paragraph where a footnote or a source is written out (see refDefOf). */
export const refDefBlock = (blk: { kind: string; items: { t: string; ch?: string }[] }) => {
  const [a, b] = blk.items;
  if (blk.kind !== 'p' || a?.ch !== '[' || (b?.ch !== '^' && b?.ch !== '@')) return false;
  let text = '';
  for (const it of blk.items.slice(0, 80)) text += it.t === 'c' ? it.ch : OBJ;
  return !!refDefOf(text);
};

/**
 * The lists of sources a note has: each run of sources written out ([@rudin]: …, blank lines
 * between them going on with it), from the heading over it if there's one, to its last source.
 */
export function sourceLists(blocks: readonly { kind: string; items: { t: string; ch?: string }[] }[]): { head: number; from: number; to: number }[] {
  const out: { head: number; from: number; to: number }[] = [];
  for (let b = 0; b < blocks.length; b++) {
    if (!refDefBlock(blocks[b]) || refDefOf(itemsText(blocks[b].items.slice(0, 80)))?.kind !== 'cite') continue;
    const last = out.at(-1);
    let gap = last ? last.to + 1 : -1;
    while (last && gap < b && !blocks[gap].items.length) gap++;
    if (last && gap === b) {
      last.to = b;
      continue;
    }
    let h = b - 1;
    while (h >= 0 && !blocks[h].items.length) h--;
    out.push({ head: h >= 0 && /^h[123]$/.test(blocks[h].kind) ? h : -1, from: b, to: b });
  }
  return out;
}

/**
 * Each citation's number, by its key: 1, 2… in the order they're first cited in the text
 * (where sources are written out doesn't count). `texts`: the note's paragraphs' text.
 */
export function citationNumbers(texts: string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of texts) {
    if (!t.includes('[@')) continue;
    for (const r of parseInline(t).refs) if (r.kind === 'cite' && !r.def) for (const c of r.cites) if (!out.has(c.key)) out.set(c.key, out.size + 1);
  }
  return out;
}

/** An opening code fence (```, ```python): its language ('' for none); null if it isn't one. */
export function fenceOf(text: string): string | null {
  const m = /^```[ \t]*([\w+#.-]*)[ \t]*$/.exec(text);
  return m ? m[1] : null;
}

/** A closing code fence: ``` alone. */
export const closesFence = (text: string) => /^```[ \t]*$/.test(text);
