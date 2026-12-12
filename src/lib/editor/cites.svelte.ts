// Citations: [@rudin] shown as [1] ([@rudin, p. 12] as [1, p. 12]), what each source is
// (written out in the note as [@rudin]: …, or in your sources, see sources.svelte.ts), the
// sources listed when [@ is typed, and citing one writing it out under the note's References.
// Part of the Editor (see editor.svelte.ts).

import type { Editor } from '../editor.svelte';
import { type PaletteItem, plainText } from './shared';
import { block, chars, type Block, type Doc, type Item } from '../model';
import { citationNumbers, citesOf, refDefBlock, refDefOf, sourceLists } from '../markdown';
import { authorYear, citeLabel, describeSource, formatSource, people } from '../bib';
import { idOf, lookUp } from '../lookup';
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

  /**
   * A source's first author and year (Rudin 1976; Rudin, 1976 in APA's style): from your sources'
   * fields, else as the note writes it out; its key if neither says.
   */
  authorYearOf(key: string): string {
    const style = this.ed.config.sourceStyle ?? 'plain';
    const s = this.written().has(key) ? null : sources.find(key);
    if (s && people(s.fields.author ?? s.fields.editor).length) return citeLabel(s, style);
    const ay = authorYear(this.sourceText(key));
    return ay ? (style === 'apa' ? ay.replace(/ (\d{4})$/, ', $1') : ay) : key;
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
    const style = ed.config.sourceStyle ?? 'plain';
    const lines = keys.filter((k, n) => keys.indexOf(k) === n && !written.has(k)).flatMap((k) => {
      const s = sources.find(k);
      return s ? [`[@${k}]: ${formatSource(s, style)}`] : blanks ? [`[@${k}]: `] : [];
    });
    if (!lines.length) return 0;
    const blocks = ed.doc.blocks;
    // (with several lists, the one in the # section the caret is in, else the last one; none: a References heading)
    // (or a References heading with none under it yet, in that section first)
    const lists = sourceLists(blocks), here = this.h1Before(ed.b);
    const heads = blocks.flatMap((b, k) => (/^h[123]$/.test(b.kind) && REFERENCES.test(plainText(b.items)) ? [k] : []));
    const mine = lists.filter((l) => this.h1Before(l.from) === here).at(-1);
    const head = heads.find((k) => this.h1Before(k) === here) ?? -1;
    let at = mine ? mine.to : head >= 0 ? head : lists.length ? lists.at(-1)!.to : (heads[0] ?? -1);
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

  /** The # heading block `b` is under (-1: none). */
  private h1Before(b: number): number {
    for (let k = Math.min(b, this.ed.doc.blocks.length - 1); k >= 0; k--) if (this.ed.doc.blocks[k].kind === 'h1') return k;
    return -1;
  }

  /** \addsource: the field asking for a DOI, an ISBN or a PubMed id, looked up and cited at the caret. */
  askSource() {
    if (this.ed.mode !== 'text') return this.ed.flash('put the caret in text to cite a source there');
    const r = this.ed.page?.getBoundingClientRect();
    this.ed.menus.ask = {
      x: r ? r.left + r.width / 2 - 170 : 120, y: r ? r.top + 80 : 120, width: 340, label: 'source', value: '',
      placeholder: 'a DOI, an ISBN or a PubMed id', hint: 'enter looks it up (at Crossref, Open Library or PubMed) · esc closes',
      done: (v) => void this.addSource(v),
    };
  }

  /** A source looked up by its DOI, ISBN or PubMed id, kept in your sources, cited at the caret and written out. */
  async addSource(typed: string) {
    if (!typed.trim()) return;
    if (!idOf(typed)) return this.ed.flash('that isn’t a DOI (10.…/…), an ISBN or a PubMed id');
    const ed = this.ed, at = { b: ed.b, o: ed.o, blk: ed.blk };
    ed.flash('looking it up…');
    let s;
    try {
      s = await lookUp(typed, (k) => !!sources.find(k) || this.written().has(k));
    } catch (e) {
      return ed.flash(e instanceof Error ? e.message : 'the lookup failed');
    }
    sources.put(s);
    // (the caret where it was, if that line is still there)
    if (ed.doc.blocks[at.b] === at.blk) (ed.b = at.b), (ed.o = Math.min(at.o, at.blk.items.length));
    ed.setMode('text');
    ed.checkpoint();
    ed.typeText(`[@${s.key}]`);
    this.writeOut([s.key]);
    ed.touch();
    ed.flash(`cited ${describeSource(s)} as [@${s.key}], and kept in your sources`);
  }

  /** \rewritesources: the sources written out in the note that are in your sources, written again in the note's style. */
  rewriteSources() {
    const ed = this.ed, style = ed.config.sourceStyle ?? 'plain';
    const changes: { b: number; text: string }[] = [];
    ed.doc.blocks.forEach((blk, b) => {
      if (!refDefBlock(blk)) return;
      const text = plainText(blk.items), d = refDefOf(text), s = d?.kind === 'cite' ? sources.find(d.key) : undefined;
      const want = s && `[@${s.key}]: ${formatSource(s, style)}`;
      if (want && want !== text) changes.push({ b, text: want });
    });
    if (!changes.length) return ed.flash('no sources to write again (only those in your sources can be)');
    ed.checkpoint();
    for (const { b, text } of changes) ed.doc.blocks[b] = block(chars(text));
    ed.derive(0, ed.doc.blocks.length);
    ed.touch();
    ed.flash(`${changes.length} source${changes.length === 1 ? '' : 's'} written again (${style === 'apa' ? 'APA' : style === 'chicago' ? 'Chicago' : 'short'})`);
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
