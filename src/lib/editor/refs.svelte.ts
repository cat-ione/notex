// Numbered formulas, boxes, figures, tables and sections, and references to them: numbering on
// or off, within headings or through the note, a reference put in or followed, and references
// kept up to date. Part of the Editor (see editor.svelte.ts); what each thing is called is ed.labels.

import { OBJ, headingText, tableCaptionOf } from '../markdown';
import { isTableCaption } from '../numbering';
import { alignedOf, toLatex } from '../math/latex';
import { cleanTag, isFigure, isRefItem, math, NUMBERED_BOX, uid, type Id, type MathItem, type MSym, setItem, spliceItems } from '../model';
import type { Editor } from '../editor.svelte';
import { plainText } from './shared';

export class References {
  constructor(private ed: Editor) {}

  /** Number formulas and boxes within each # heading, (2.5) and Theorem 2.3, or through the note. */
  toggleNumbering() {
    const within = this.ed.config.numbering !== 'heading';
    this.ed.switchNoteSetting('numbering', within ? 'heading' : 'through');
    this.ed.flash(within ? 'numbering restarts at each heading, like (2.5) and Theorem 2.3' : 'numbering runs through the whole note, like (1) and Theorem 1');
  }

  /** Number this note's headings, 2 and 2.1 ({-} at a heading's end leaves it out), or not. */
  toggleHeadingNumbers() {
    const on = !this.ed.config.headings;
    this.ed.switchNoteSetting('headings', on);
    this.ed.flash(on ? 'headings numbered 1, 1.1, … (add {-} to a heading to skip it)' : 'headings not numbered');
  }

  /** References show what they point at now (a renumbering, or a target gone: ?). */
  relabelRefs() {
    const labels = this.ed.labels;
    for (const blk of this.ed.doc.blocks) {
      // a block's cached snapshot is what it holds now (any change forgets it), and walking
      // it is far quicker than reading every character through the live block's proxies
      const snap = this.ed.cachedSnap(blk);
      const items = snap && snap.items.length === blk.items.length ? snap.items : blk.items;
      for (let o = 0; o < items.length; o++)
        if (isRefItem(items[o])) {
          const s = (blk.items[o] as MathItem).root[0] as MSym;
          const want = labels.get(s.ref!) ?? (/^\(/.test(s.v) ? '(?)' : '??');
          if (s.v !== want) (s.v = want), this.ed.forget(blk);
        }
    }
  }

  /** Number the display formula at the caret (or take its number off). */
  toggleEqNumber() {
    const m = this.displayAt();
    if (!m) return this.ed.flash('put the caret on a display formula ($$) to number it');
    this.ed.checkpoint();
    if (m.num) delete m.num, delete m.rows;
    else m.num = true;
    this.ed.forgetBlock(this.ed.blk);
  }

  /** Number each row of the display formula at the caret (equations lined up with \aligned), or number it as one again. */
  toggleRows() {
    const m = this.displayAt();
    if (!m) return this.ed.flash('put the caret on a display formula ($$) to number its rows');
    if (!m.rows && !alignedOf(m.root)) return this.ed.flash('only equations lined up with \\aligned have rows to number');
    this.ed.checkpoint();
    if (m.rows) delete m.rows;
    else (m.rows = true), (m.num = true), delete m.tag;
    this.ed.forgetBlock(this.ed.blk);
    this.ed.flash(m.rows ? 'each row numbered' : 'numbered as one');
  }

  /** The display formula at the caret (in it, or on its line). */
  private displayAt(): MathItem | null {
    const m = this.ed.mathItem ?? (this.ed.blk.items[0]?.t === 'm' ? (this.ed.blk.items[0] as MathItem) : null);
    return m?.display ? m : null;
  }

  /** \tag: the field asking for a tag of its own for the display formula at the caret, (1a) or (*), in place of its number. */
  askTag() {
    const m = this.displayAt();
    if (!m) return this.ed.flash('put the caret on a display formula ($$) to tag it');
    const b = this.ed.b, r = this.ed.el(m.id, b)?.getBoundingClientRect();
    this.ed.menus.ask = {
      x: r ? r.right - 240 : 120, y: r ? r.bottom + 4 : 120, width: 240, label: 'tag', value: m.tag ?? '',
      placeholder: '1a, *, or nothing for its number', hint: 'enter tags it · esc closes',
      done: (v) => this.setTag(m.id, v),
    };
  }

  /** A display formula's tag set (empty: its number again, if it's numbered). */
  setTag(id: Id, typed: string) {
    const b = this.ed.doc.blocks.findIndex((x) => x.items[0]?.id === id);
    const m = this.ed.doc.blocks[b]?.items[0];
    if (!m || m.t !== 'm') return;
    const tag = cleanTag(typed);
    if ((m.tag ?? '') === tag) return;
    this.ed.checkpoint();
    const { tag: _, ...rest } = m;
    setItem(this.ed.doc.blocks[b], 0, tag ? { ...rest, tag } : rest);
    this.ed.forgetBlock(this.ed.doc.blocks[b]);
    this.ed.flash(tag ? `tagged (${tag})` : m.num ? 'numbered again' : 'tag taken off');
  }

  /**
   * Everything a reference can point at, in the note's order: numbered boxes, display formulas,
   * pictures and diagrams with a caption, tables with one, and headings (last, while headings
   * aren't numbered: a long note has many).
   */
  refTargets(): { id: Id; name: string; desc: string; b: number }[] {
    const out: { id: Id; name: string; desc: string; b: number }[] = [], later: typeof out = [];
    const labels = this.ed.labels, seen = new Set<string>();
    const unique = (n: string) => {
      let k = n, i = 2;
      while (seen.has(k)) k = `${n} ${i++}`;
      seen.add(k);
      return k;
    };
    this.ed.doc.blocks.forEach((blk, b) => {
      const box = blk.box;
      if (box && NUMBERED_BOX.has(box.k) && this.ed.boxStarts(b))
        out.push({ id: box.id, name: unique(labels.get(box.id)!.toLowerCase()), desc: plainText(blk.items).replace(OBJ, '…').slice(0, 60), b });
      const m = blk.items[0];
      if (m?.t === 'm' && m.display && m.root.length) {
        const tex = toLatex(m.root).replace(/\s+/g, ' ').trim();
        out.push({ id: m.id, name: unique(labels.get(m.id) ?? 'formula'), desc: tex.slice(0, 60) + (m.num ? '' : '  (numbers it)'), b });
      }
      // (unnumbered, figures and tables are numbered when one is referred to, and headings too)
      const what = isFigure(blk.kind) && blk.items.length ? 'figure' : isTableCaption(this.ed.doc.blocks, b) ? 'table' : this.ed.sections.level(blk) ? 'section' : null;
      if (what) {
        const text = (what === 'section' ? headingText(blk.items) : plainText(blk.items).slice(what === 'table' ? tableCaptionOf(plainText(blk.items)) : 0)).replace(OBJ, '…').trim();
        const numbered = labels.has(blk.id);
        (what === 'section' && !numbered ? later : out).push({ id: blk.id, name: unique(numbered ? labels.get(blk.id)!.toLowerCase() : what), desc: text.slice(0, 60) + (numbered ? '' : what === 'section' ? '  (numbers headings)' : '  (numbers figures and tables)'), b });
      }
    });
    return [...out, ...later];
  }

  /** A reference to `id` at the caret (an unnumbered formula gets its number; a figure, a table or a heading, the note numbers them). */
  insertRef(id: Id) {
    this.ed.checkpoint();
    for (const blk of this.ed.doc.blocks) {
      const m = blk.items[0];
      if (m?.t === 'm' && m.id === id && !m.num) (m.num = true), this.ed.forgetBlock(blk);
    }
    const b = this.ed.doc.blocks.findIndex((x) => x.id === id);
    if (b >= 0 && !this.ed.labels.has(id)) {
      const heading = !!this.ed.sections.level(this.ed.doc.blocks[b]);
      this.ed.switchNoteSetting(heading ? 'headings' : 'page.figureNumbers', true);
      this.ed.flash(heading ? 'headings are numbered now, so references to them have a number' : 'figures and tables are numbered now, so references to them have a number');
    }
    const label = this.ed.labels.get(id) ?? '?';
    this.ed.deleteSelection();
    spliceItems(this.ed.blk, this.ed.o, 0, [math([{ k: 'sym', id: uid(), v: label, ref: id }])]);
    this.ed.o++;
  }

  /** \\theoremprefix, \\theoremsuffix: the field asking what goes before (or after) theorems' numbers in this note. */
  askTheoremAffix(which: 'prefix' | 'suffix') {
    const r = this.ed.page?.getBoundingClientRect();
    this.ed.menus.ask = {
      x: r ? r.left + r.width / 2 - 130 : 120, y: r ? r.top + 80 : 120, width: 260, label: which === 'prefix' ? 'before theorem numbers' : 'after theorem numbers', value: this.ed.config.theorems?.[which] ?? '',
      placeholder: which === 'prefix' ? 'A. for Theorem A.1, or nothing' : '′ for Lemma 3′, or nothing', hint: 'enter sets it · esc closes',
      done: (v) => {
        this.ed.switchNoteSetting(`theorems.${which}`, v.trim().slice(0, 20));
        this.ed.flash(`theorems numbered like Theorem ${this.ed.config.theorems.prefix}1${this.ed.config.theorems.suffix}`);
      },
    };
  }

  /** The reference beside the caret (after it, else before it), if there is one: where it is. */
  refAt(): { b: number; o: number; sym: MSym } | null {
    const items = this.ed.blk.items;
    for (const o of [this.ed.o - 1, this.ed.o]) if (isRefItem(items[o])) return { b: this.ed.b, o, sym: (items[o] as MathItem).root[0] as MSym };
    return null;
  }

  /** \reftext: the field asking for words of its own for the reference beside the caret, shown in place of its number. */
  askRefText() {
    const at = this.refAt();
    if (!at) return this.ed.flash('put the caret beside a reference to give it words of its own');
    const r = this.ed.el(this.ed.blk.items[at.o].id, at.b)?.getBoundingClientRect();
    this.ed.menus.ask = {
      x: r ? r.left : 120, y: r ? r.bottom + 4 : 120, width: 260, label: 'shown as', value: at.sym.say ?? '',
      placeholder: `the main lemma, or nothing for ${at.sym.v}`, hint: 'enter sets it · esc closes',
      done: (v) => this.setRefText(at.b, at.o, v),
    };
  }

  /** Reference item `o` of block `b` shown as `typed` (nothing: as its number again), still pointing where it did. */
  setRefText(b: number, o: number, typed: string) {
    const blk = this.ed.doc.blocks[b], it = blk?.items[o];
    if (!it || !isRefItem(it)) return;
    const s = it.root[0] as MSym, say = typed.replace(/\s+/g, ' ').trim().slice(0, 200);
    if ((s.say ?? '') === say) return;
    this.ed.checkpoint();
    const { say: _, ...rest } = s;
    setItem(blk, o, { ...it, root: [say ? { ...rest, say } : rest] });
    this.ed.forgetBlock(blk);
    this.ed.flash(say ? `shown as “${say}”` : `shown as ${s.v} again`);
  }

  /** Go to what a reference points at. */
  followRef(id: Id) {
    const b = this.ed.doc.blocks.findIndex((x) => x.box?.id === id || x.items[0]?.id === id || x.id === id);
    if (b < 0) return this.ed.flash('the formula, theorem, figure, table or heading it refers to was deleted');
    this.ed.sections.unfoldTo(b);
    this.ed.anchor = null;
    this.ed.setMode('text');
    this.ed.b = b;
    this.ed.o = 0;
  }
}
