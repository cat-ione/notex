// BibTeX: a .bib file's entries read in (@book{rudin, author = {Walter Rudin}, …}), and each
// written out as a note writes a source, [@rudin]: W. Rudin. *Principles of…*. McGraw-Hill, 1976.
// A small reader, not a full one: @string abbreviations and # joins are read, @comment and
// @preamble skipped, and LaTeX in a field (accents, dashes, braces) made plain text.

/** An entry: its type (book, article…), its key, and its fields by name, as plain text. */
export type Source = { type: string; key: string; fields: Record<string, string> };

const MONTHS: Record<string, string> = { jan: 'January', feb: 'February', mar: 'March', apr: 'April', may: 'May', jun: 'June', jul: 'July', aug: 'August', sep: 'September', oct: 'October', nov: 'November', dec: 'December' };

/** A .bib file's entries, in order (one written twice: the later wins). */
export function parseBib(text: string): Source[] {
  const strings: Record<string, string> = { ...MONTHS };
  const out = new Map<string, Source>();
  let i = 0;
  const space = () => {
    while (i < text.length && /\s/.test(text[i])) i++;
  };
  /** Whether an entry starts at `i` (on a line of its own): one before it that was never closed ends there. */
  const entryAt = (i: number) => text[i] === '@' && /(^|\n)[ \t]*$/.test(text.slice(Math.max(0, i - 40), i)) && /^@[a-zA-Z]+\s*[{(]/.test(text.slice(i, i + 40));
  /** A braced or quoted value, or a bare word (a number, an @string's name), raw. */
  const value = (): string => {
    space();
    if (text[i] === '{') {
      let depth = 0;
      const from = i + 1;
      for (; i < text.length; i++) {
        if (entryAt(i)) return text.slice(from, i);
        if (text[i] === '\\') i++;
        else if (text[i] === '{') depth++;
        else if (text[i] === '}' && !--depth) break;
      }
      return text.slice(from, i++);
    }
    if (text[i] === '"') {
      const from = ++i;
      let depth = 0;
      for (; i < text.length; i++) {
        if (entryAt(i)) return text.slice(from, i);
        if (text[i] === '\\') i++;
        else if (text[i] === '{') depth++;
        else if (text[i] === '}') depth--;
        else if (text[i] === '"' && !depth) break;
      }
      return text.slice(from, i++);
    }
    const m = /^[^\s,}#)]+/.exec(text.slice(i));
    if (!m) return '';
    i += m[0].length;
    return strings[m[0].toLowerCase()] ?? m[0];
  };
  /** Values joined with #. */
  const joined = (): string => {
    let v = value();
    for (space(); text[i] === '#'; space()) i++, (v += value());
    return v;
  };
  while ((i = text.indexOf('@', i)) >= 0) {
    const head = /^@\s*([a-zA-Z]+)\s*([{(])/.exec(text.slice(i));
    if (!head) {
      i++;
      continue;
    }
    const type = head[1].toLowerCase(), close = head[2] === '{' ? '}' : ')';
    i += head[0].length;
    if (type === 'comment' || type === 'preamble') {
      // (skipped, braces and all)
      i--;
      if (close === '}') value();
      else i = text.indexOf(')', i) + 1 || text.length;
      continue;
    }
    if (type === 'string') {
      space();
      const name = /^[^\s=]+/.exec(text.slice(i))?.[0] ?? '';
      i += name.length;
      space();
      if (text[i] === '=') i++;
      strings[name.toLowerCase()] = joined();
      space();
      if (text[i] === close) i++;
      continue;
    }
    space();
    const key = /^[^\s,})]*/.exec(text.slice(i))![0];
    i += key.length;
    const fields: Record<string, string> = {};
    for (;;) {
      space();
      if (text[i] === ',') i++;
      space();
      if (entryAt(i)) break;
      if (i >= text.length || text[i] === close) {
        i++;
        break;
      }
      const name = /^[^\s=,}]+/.exec(text.slice(i))?.[0];
      if (!name) {
        i++;
        continue;
      }
      i += name.length;
      space();
      if (text[i] !== '=') continue;
      i++;
      fields[name.toLowerCase()] = plain(joined());
    }
    if (key) out.set(key, { type, key, fields });
  }
  return [...out.values()];
}

const ACCENTS: Record<string, string> = { '"': '̈', "'": '́', '`': '̀', '^': '̂', '~': '̃', '=': '̄', '.': '̇', u: '̆', v: '̌', H: '̋', c: '̧', k: '̨', r: '̊' };
const LETTERS: Record<string, string> = { ss: 'ß', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', o: 'ø', O: 'Ø', aa: 'å', AA: 'Å', l: 'ł', L: 'Ł', i: 'ı', j: 'ȷ', '&': '&', '%': '%', $: '$', '#': '#', _: '_', '{': '{', '}': '}' };

/** A field's LaTeX as plain text: accents as letters (\"{o} ö), -- as a dash, the braces and spaces tidied. */
export function plain(tex: string): string {
  return tex
    .replace(/\\([`'^"~=.])\s*\{?\\?([a-zA-Z])\}?/g, (m, a: string, l: string) => (l + ACCENTS[a]).normalize('NFC'))
    // (a letter's accent, \v{c} or \v c: not \url or \cite)
    .replace(/\\([uvHckr])(?:\{\\?([a-zA-Z])\}|\s+([a-zA-Z]))/g, (m, a: string, l?: string, l2?: string) => ((l ?? l2)! + ACCENTS[a]).normalize('NFC'))
    .replace(/\\(ss|ae|AE|oe|OE|aa|AA|[oOlLij])(?![a-zA-Z])\s*/g, (m, l: string) => LETTERS[l])
    .replace(/\\([&%$#_{}])/g, (m, c: string) => LETTERS[c])
    .replace(/\\(?:emph|textit|textbf|textsc|textrm|mathrm|text|url|path)\s*/g, '')
    .replace(/---/g, '—')
    .replace(/--/g, '–')
    .replace(/~/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A source's people (author = {Rudin, Walter and Stein, E. M.}): each as first names then last. */
export function people(field: string | undefined): { first: string; last: string }[] {
  if (!field) return [];
  return field
    .split(/\s+and\s+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      if (p.includes(',')) {
        const [last, first = ''] = p.split(',').map((s) => s.trim());
        return { first, last };
      }
      const words = p.split(/\s+/);
      // (von Neumann: lowercase words before the last name are part of it)
      let k = words.length - 1;
      while (k > 0 && /^[a-z]/.test(words[k - 1])) k--;
      return { first: words.slice(0, k).join(' '), last: words.slice(k).join(' ') };
    });
}

/** Names as a reference lists them: W. Rudin, E. M. Stein and R. Shakarchi. */
function names(field: string | undefined): string {
  const ps = people(field).map(({ first, last }) => {
    const initials = first
      .split(/[\s.]+/)
      .filter(Boolean)
      .map((w) => (w.includes('-') ? w.split('-').map((x) => `${x[0]}.`).join('-') : `${w[0]}.`))
      .join(' ');
    return initials ? `${initials} ${last}` : last;
  });
  return ps.length <= 1 ? (ps[0] ?? '') : `${ps.slice(0, -1).join(', ')} and ${ps.at(-1)}`;
}

/** A source written out, as the note writes one (markdown: a book's title in italics). */
export function formatSource(s: Source): string {
  const f = s.fields;
  const who = names(f.author) || (f.editor ? `${names(f.editor)} (ed.)` : '');
  const title = f.title ?? '';
  const year = f.year ?? f.date?.slice(0, 4) ?? '';
  const parts: string[] = [];
  if (who) parts.push(who);
  const whole = /^(book|booklet|manual|phdthesis|mastersthesis|thesis|proceedings|collection|mvbook)$/.test(s.type);
  if (title) parts.push(whole ? `*${title}*` : `“${title}”`);
  const where: string[] = [];
  const journal = f.journal ?? f.journaltitle;
  if (journal) where.push(`*${journal}*${f.volume ? ` ${f.volume}` : ''}${f.number ? ` (${f.number})` : ''}${f.pages ? `, ${f.pages.replace(/-+/g, '–')}` : ''}`);
  else if (f.booktitle) where.push(`In *${f.booktitle}*${f.pages ? `, ${f.pages.replace(/-+/g, '–')}` : ''}`);
  if (s.type === 'phdthesis') where.push('PhD thesis');
  if (s.type === 'mastersthesis') where.push('Master’s thesis');
  const by = f.publisher ?? f.school ?? f.institution ?? f.organization;
  if (by) where.push(by);
  if (f.edition) where.push(/^\d+$/.test(f.edition) ? `${ordinal(+f.edition)} ed.` : f.edition);
  if (year) where.push(year);
  if (where.length) parts.push(where.join(', '));
  const link = f.doi ? `https://doi.org/${f.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//, '')}` : (f.url ?? (f.eprint && /arxiv/i.test(f.archiveprefix ?? f.eprinttype ?? '') ? `https://arxiv.org/abs/${f.eprint}` : ''));
  const text = parts.map((p) => p.replace(/[.\s]+$/, '')).join('. ') + (parts.length ? '.' : '');
  return link ? `${text} ${link}` : text;
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** A short line about a source, for a list to pick from: Rudin 1976, Principles of Mathematical Analysis. */
export function describeSource(s: Source): string {
  const last = people(s.fields.author ?? s.fields.editor).map((p) => p.last);
  const who = last.length > 2 ? `${last[0]} et al.` : last.join(' and ');
  const year = s.fields.year ?? s.fields.date?.slice(0, 4) ?? '';
  return [[who, year].filter(Boolean).join(' '), s.fields.title].filter(Boolean).join(', ');
}

/**
 * A source's first author and year, for citing by author and year (Rudin 1976, Erdős et al.
 * 1960), read from how it's written out: the names come first, up to a comma, the title (in
 * quotes or italics) or the end of a sentence; the year is the last one in it (null: none).
 */
export function authorYear(text: string): string | null {
  const years = text.replace(/https?:\/\/\S+/g, '').match(/\b(1[5-9]\d\d|20\d\d)\b/g);
  if (!years) return null;
  const year = years[years.length - 1];
  const names = text.split(/,\s|[“"*]|(?<=\p{L}{2})\.\s/u)[0].trim();
  const more = /\s(and|&)\s|et al/i.test(names);
  const first = names.split(/\s+(?:and|&)\s+/)[0];
  // (its surname: the last word that isn't an initial, W. or J.-P.)
  const surname = first.split(/\s+/).filter((w) => !/^(\p{Lu}\.-?)+$/u.test(w) && !/^et$|^al\.?$/.test(w)).pop();
  return surname ? `${surname}${more ? ' et al.' : ''} ${year}` : year;
}
