// A source looked up by its DOI, ISBN or PubMed id (\addsource): at Crossref, Open Library or
// PubMed, only when asked, and read into a source as a .bib file has them (see bib.ts), with a
// key made from its first author and year (rudin1976).

import type { Source } from './bib';
import { people } from './bib';

/** What an id typed is: a DOI (10.1000/xyz, or its doi.org address), an ISBN (10 or 13 digits), a PubMed id; null: none of these. */
export function idOf(typed: string): { kind: 'doi' | 'isbn' | 'pmid'; id: string } | null {
  const t = typed.trim();
  const doi = /^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/\S+)$/i.exec(t);
  if (doi) return { kind: 'doi', id: doi[1] };
  const pmid = /^(?:pmid:?\s*|https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/)?(\d{1,8})\/?$/i.exec(t);
  if (pmid) return { kind: 'pmid', id: pmid[1] };
  const isbn = t.replace(/^isbn(-1[03])?:?\s*/i, '').replace(/[\s-]/g, '');
  if (/^(\d{9}[\dXx]|\d{13})$/.test(isbn) && isbnOk(isbn)) return { kind: 'isbn', id: isbn.toUpperCase() };
  return null;
}

/** Whether an ISBN's check digit is right. */
function isbnOk(isbn: string): boolean {
  const d = [...isbn.toUpperCase()].map((c) => (c === 'X' ? 10 : +c));
  if (d.length === 10) return d.reduce((s, x, i) => s + x * (10 - i), 0) % 11 === 0;
  return d.reduce((s, x, i) => s + x * (i % 2 ? 3 : 1), 0) % 10 === 0;
}

/** A key for a source: its first author's surname and its year, in plain letters (rudin1976), with a letter after it if that's taken. */
export function keyFor(fields: Record<string, string>, taken: (key: string) => boolean): string {
  const last = people(fields.author ?? fields.editor)[0]?.last ?? fields.title?.split(/\s+/)[0] ?? 'source';
  const base =
    last
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z]/g, '') + (fields.year ?? '');
  const key = base || 'source';
  if (!taken(key)) return key;
  for (let i = 0; i < 26; i++) if (!taken(key + String.fromCharCode(97 + i))) return key + String.fromCharCode(97 + i);
  return `${key}${Date.now() % 1000}`;
}

const CROSSREF_TYPE: Record<string, string> = {
  'journal-article': 'article',
  book: 'book',
  monograph: 'book',
  'edited-book': 'book',
  'reference-book': 'book',
  'book-chapter': 'incollection',
  'book-section': 'incollection',
  'proceedings-article': 'inproceedings',
  dissertation: 'phdthesis',
  report: 'techreport',
};

const first = (v: unknown): string => (Array.isArray(v) ? String(v[0] ?? '') : typeof v === 'string' ? v : '').trim();
/** (only what there is: no empty fields) */
const fieldsOf = (o: Record<string, string | undefined>) => Object.fromEntries(Object.entries(o).filter((e): e is [string, string] => !!e[1]?.trim()).map(([k, v]) => [k, v.trim()]));
/** A title without the markup some carry (<i>, <sub>) and a full stop at its end. */
const cleanTitle = (t: string) => t.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').replace(/\.$/, '').trim();

/** A Crossref work (api.crossref.org/works/…'s message) as a source's type and fields. */
export function fromCrossref(m: Record<string, any>): Omit<Source, 'key'> {
  const type = CROSSREF_TYPE[m.type] ?? 'misc';
  const who = (list: unknown) =>
    Array.isArray(list)
      ? list
          .map((a) => (a.family ? (a.given ? `${a.family}, ${a.given}` : a.family) : (a.name ?? '')))
          .filter(Boolean)
          .join(' and ')
      : '';
  const date = m['published-print'] ?? m['published-online'] ?? m.published ?? m.issued;
  const year = date?.['date-parts']?.[0]?.[0];
  const container = first(m['container-title']);
  const sub = first(m.subtitle);
  const title = cleanTitle(first(m.title) + (sub ? `: ${sub}` : ''));
  return {
    type,
    fields: fieldsOf({
      author: who(m.author),
      editor: m.author ? undefined : who(m.editor),
      title,
      journal: type === 'article' ? container : undefined,
      booktitle: type === 'incollection' || type === 'inproceedings' ? container : undefined,
      volume: m.volume,
      number: m.issue,
      pages: m.page,
      year: year ? String(year) : undefined,
      publisher: type === 'article' ? undefined : m.publisher,
      edition: m['edition-number'],
      doi: m.DOI,
      isbn: first(m.ISBN),
    }),
  };
}

/** An Open Library book (its api/books data for one ISBN) as a source's type and fields. */
export function fromOpenLibrary(b: Record<string, any>, isbn: string): Omit<Source, 'key'> {
  const year = /\d{4}/.exec(String(b.publish_date ?? ''))?.[0];
  return {
    type: 'book',
    fields: fieldsOf({
      author: Array.isArray(b.authors) ? b.authors.map((a: any) => String(a.name ?? '')).filter(Boolean).join(' and ') : '',
      title: cleanTitle(String(b.title ?? '') + (b.subtitle ? `: ${b.subtitle}` : '')),
      publisher: Array.isArray(b.publishers) ? String(b.publishers[0]?.name ?? '') : '',
      address: Array.isArray(b.publish_places) ? String(b.publish_places[0]?.name ?? '') : '',
      year,
      isbn,
    }),
  };
}

/** A PubMed summary (esummary's result for one id) as a source's type and fields: names as PubMed writes them, Smith JA → Smith, J. A. */
export function fromPubmed(r: Record<string, any>, id: string): Omit<Source, 'key'> {
  const name = (n: string) => {
    const m = /^(.*?)\s+([A-Z]{1,4})$/.exec(n.trim());
    return m ? `${m[1]}, ${[...m[2]].map((c) => `${c}.`).join(' ')}` : n.trim();
  };
  const authors = Array.isArray(r.authors) ? r.authors.filter((a: any) => !a.authtype || a.authtype === 'Author').map((a: any) => name(String(a.name ?? ''))).filter(Boolean) : [];
  const doi = Array.isArray(r.articleids) ? r.articleids.find((a: any) => a.idtype === 'doi')?.value : undefined;
  return {
    type: 'article',
    fields: fieldsOf({
      author: authors.join(' and '),
      title: cleanTitle(String(r.title ?? '')),
      journal: String(r.fulljournalname ?? r.source ?? ''),
      volume: r.volume,
      number: r.issue,
      pages: r.pages,
      year: /\d{4}/.exec(String(r.pubdate ?? r.epubdate ?? ''))?.[0],
      doi,
      pmid: id,
    }),
  };
}

/** Where each kind of id is looked up (the web version's and the desktop app's security policies allow these). */
export const LOOKUP = {
  doi: (id: string) => `https://api.crossref.org/works/${encodeURIComponent(id)}`,
  isbn: (id: string) => `https://openlibrary.org/api/books?bibkeys=ISBN:${id}&format=json&jscmd=data`,
  pmid: (id: string) => `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${id}`,
};

/** A source looked up by the id typed, its key not yet taken; an error says what went wrong in plain words. */
export async function lookUp(typed: string, taken: (key: string) => boolean, get: typeof fetch = fetch): Promise<Source> {
  const what = idOf(typed);
  if (!what) throw new Error('that isn’t a DOI (10.…/…), an ISBN or a PubMed id');
  let res: Response;
  try {
    res = await get(LOOKUP[what.kind](what.id), { headers: { Accept: 'application/json' } });
  } catch {
    throw new Error('couldn’t reach the site to look it up (are you online?)');
  }
  if (res.status === 404) throw new Error(`no ${what.kind === 'doi' ? 'work with that DOI' : what.kind === 'isbn' ? 'book with that ISBN' : 'article with that PubMed id'} found`);
  if (!res.ok) throw new Error(`the lookup failed (${res.status}); try again later`);
  const json = await res.json();
  let read: Omit<Source, 'key'> | null = null;
  if (what.kind === 'doi' && json?.message) read = fromCrossref(json.message);
  if (what.kind === 'isbn' && json?.[`ISBN:${what.id}`]) read = fromOpenLibrary(json[`ISBN:${what.id}`], what.id);
  if (what.kind === 'pmid' && json?.result?.[what.id] && !json.result[what.id].error) read = fromPubmed(json.result[what.id], what.id);
  if (!read || !read.fields.title) throw new Error(`nothing found for ${what.kind === 'pmid' ? 'PubMed id' : what.kind.toUpperCase()} ${what.id}`);
  return { ...read, key: keyFor(read.fields, taken) };
}
