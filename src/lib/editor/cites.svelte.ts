// Citations: [@rudin] shown as [1] ([@rudin, p. 12] as [1, p. 12]), what each source is
// (written out in the note as [@rudin]: …, or in your sources, see sources.svelte.ts), the
// sources listed when [@ is typed, and citing one writing it out under the note's References.
// Part of the Editor (see editor.svelte.ts).

import type { Editor, PaletteItem } from '../editor.svelte';
import { plainText } from '../editor.svelte';
import { block, chars, type Block, type Doc, type Item } from '../model';
import { citationNumbers, citesOf, refDefBlock, refDefOf } from '../markdown';
import { authorYear, describeSource, formatSource, people } from '../bib';
import { sources } from '../sources.svelte';
import * as F from '../files';

/** A heading the sources go under. */
const REFERENCES = /^#+\s*(references|bibliography|sources|works cited)\s*$/i;

export class Citations {
  constructor(private ed: Editor) {}

  /** The sources written out in the note ([@rudin]: …): each one's text, by key. */
  written(): Map<string, string> {
    return this.writtenNow;
  }
  // (worked out again after an edit, once, however many citations' tooltips read it)
  private writtenNow = $derived.by(() => this.scan());
  private scan(): Map<string, string> {
    const out = new Map<string, string>();
    for (const blk of this.ed.doc.blocks) {
      if (!refDefBlock(blk)) continue;
      const text = plainText(blk.items);
      const d = refDefOf(text);
      if (d?.kind === 'cite' && !out.has(d.key)) out.set(d.key, text.slice(text.indexOf(':') + 1).trim());
    }
    return out;
  }

  /** The numbers last worked out, for the note and its edits then; each line's text, by its snapshot ('': it cites nothing). */
  private last: { doc: Doc; edits: number; map: Map<string, number> } | null = null;
  private textOf = new WeakMap<Block, string>();

  /** Each citation's number by its key (the very same map while the numbers are). */
  numbers(): Map<string, number> {
    const { doc, edits } = this.ed, was = this.last;
    if (was?.doc === doc && was.edits === edits) return was.map;
    const text = (b: Block) => (b.kind !== 'code' && b.kind !== 'fence' && b.items.some((it) => it.t === 'c' && it.cn) ? plainText(b.items) : '');
    // (a line unchanged since its snapshot: read once, as a long note has a great many characters)
    const texts = doc.blocks.map((b) => {
      const snap = this.ed.cachedSnap(b);
      if (!snap || snap.items.length !== b.items.length) return text(b);
      let t = this.textOf.get(snap);
      if (t === undefined) this.textOf.set(snap, (t = text(snap)));
      return t;
    });
    let map = citationNumbers(texts.filter(Boolean));
    if (was && was.map.size === map.size && [...map].every(([k, n]) => was.map.get(k) === n)) map = was.map;
    this.last = { doc, edits, map };
    return map;
  }

  /** What a source is: as the note writes it out, else from your sources ('' if neither has it). */
  sourceText(key: string, written = this.written()): string {
    const w = written.get(key);
    if (w !== undefined) return w;
    const s = sources.find(key);
    return s ? formatSource(s) : '';
  }

  /** The sources the citation starting at `o` names (its first bracket), with their pages. */
  private citesAt(items: Item[], o: number) {
    let inner = '';
    for (let k = o + 1; k < items.length; k++) {
      const it = items[k];
      if (it.t !== 'c' || it.ch === ']') break;
      inner += it.ch;
    }
    return citesOf(inner);
  }

  /** A citation's label, drawn by its first bracket: its numbers (a key not yet cited as itself), and pages: 1, 3 or 1, p. 12; 3. */
  label(items: Item[], o: number): string {
    const cs = this.citesAt(items, o);
    // by author and year (the note's setting): Rudin 1976, p. 12; Erdős et al. 1959
    if (this.ed.config.cites === 'author-year') return cs.map((c) => `${this.authorYearOf(c.key)}${c.loc ? `, ${c.loc}` : ''}`).join('; ');
    const n = this.ed.citeNumbers;
    const one = (c: { key: string; loc: string }) => `${n.get(c.key) ?? c.key}${c.loc ? `, ${c.loc}` : ''}`;
    return cs.map(one).join(cs.some((c) => c.loc) ? '; ' : ', ');
  }

  /** A source's first author and year (Rudin 1976): from your sources' fields, else as the note writes it out; its key if neither says. */
  authorYearOf(key: string): string {
    const s = this.written().has(key) ? null : sources.find(key);
    if (s) {
      const last = people(s.fields.author ?? s.fields.editor).map((p) => p.last);
      const year = s.fields.year ?? s.fields.date?.slice(0, 4) ?? '';
      if (last.length) return `${last[0]}${last.length > 1 ? ' et al.' : ''}${year ? ` ${year}` : ''}`;
    }
    return authorYear(this.sourceText(key)) ?? key;
  }

  /** What a citation's sources are, for its tooltip. */
  tip(items: Item[], o: number): string {
    const written = this.written();
    const said = this.citesAt(items, o).map((c) => this.sourceText(c.key, written) || `no source written out for [@${c.key}] yet`);
    return [...said, 'ctrl+click: where it’s written out, and back'].join('\n');
  }

  /** The sources to cite, listed when [@ is typed: the note's own first, then yours. */
  listed(): PaletteItem[] {
    const written = this.written();
    const mine = [...written].map(([key, text]) => ({ name: key, desc: text.length > 80 ? `${text.slice(0, 79)}…` : text }));
    return [...mine, ...sources.list.filter((s) => !written.has(s.key)).map((s) => ({ name: s.key, desc: describeSource(s) }))];
  }

  /**
   * Sources written out in the note, under its References heading (made at the end if it has
   * none), each from your sources or left to fill in. Those written out already are left as
   * they are. How many were written.
   */
  writeOut(keys: string[], blanks = false): number {
    const ed = this.ed, written = this.written();
    const lines = keys.filter((k, n) => keys.indexOf(k) === n && !written.has(k)).flatMap((k) => {
      const s = sources.find(k);
      return s ? [`[@${k}]: ${formatSource(s)}`] : blanks ? [`[@${k}]: `] : [];
    });
    if (!lines.length) return 0;
    const blocks = ed.doc.blocks;
    let at = blocks.findIndex((b) => /^h[123]$/.test(b.kind) && REFERENCES.test(plainText(b.items)));
    const add = lines.map((l) => block(chars(l)));
    if (at < 0) {
      // (a last line left empty is used for the heading)
      const last = blocks.at(-1)!;
      if (!last.items.length && last.kind === 'p' && blocks.length - 1 !== ed.b) blocks.pop();
      add.unshift(block(chars('## References')));
      at = blocks.length;
    } else {
      // (after the sources under it already)
      at++;
      while (at < blocks.length && refDefBlock(blocks[at])) at++;
    }
    blocks.splice(at, 0, ...add);
    if (at <= ed.b) ed.b += add.length;
    ed.derive(at, at + add.length);
    return lines.length;
  }

  /** \references: every source cited but not written out, written out (from your sources, or left to fill in). */
  fillReferences() {
    const keys = [...this.ed.citeNumbers.keys()];
    if (!keys.length) return this.ed.flash('nothing cited yet (cite a source with [@key])');
    this.ed.checkpoint();
    const n = this.writeOut(keys, true);
    this.ed.touch();
    this.ed.flash(n ? `${n} source${n === 1 ? '' : 's'} written out under References` : 'every source cited is written out already');
  }

  /** \importbib: .bib files read into your sources. */
  async importBib(files?: File[]) {
    const picked = files ?? (await F.pickBrowserFiles('.bib,.bibtex,application/x-bibtex,text/x-bibtex'));
    if (!picked.length) return;
    let n = 0;
    for (const f of picked) n += sources.add(await f.text());
    this.ed.flash(n ? `${n} source${n === 1 ? '' : 's'} added: type [@ to cite one` : 'no sources found in that file (is it BibTeX?)');
  }
}
