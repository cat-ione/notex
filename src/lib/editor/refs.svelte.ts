// Numbered formulas and boxes, and references to them: numbering on or off, within headings
// or through the note, a reference put in or followed, and references kept up to date. Part of
// the Editor (see editor.svelte.ts); what each thing is called is ed.labels.

import { OBJ } from '../markdown';
import { toLatex } from '../math/latex';
import { isRefItem, math, NUMBERED_BOX, uid, type Id, type MathItem, type MSym, spliceItems } from '../model';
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
    const m = this.ed.mathItem ?? (this.ed.blk.items[0]?.t === 'm' ? (this.ed.blk.items[0] as MathItem) : null);
    if (!m || !m.display) return this.ed.flash('put the caret on a display formula ($$) to number it');
    this.ed.checkpoint();
    if (m.num) delete m.num;
    else m.num = true;
    this.ed.forgetBlock(this.ed.blk);
  }

  /** Everything a reference can point at, in the note's order: numbered boxes and display formulas. */
  refTargets(): { id: Id; name: string; desc: string; b: number }[] {
    const out: { id: Id; name: string; desc: string; b: number }[] = [];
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
    });
    return out;
  }

  /** A reference to `id` at the caret (an unnumbered formula gets its number). */
  insertRef(id: Id) {
    this.ed.checkpoint();
    for (const blk of this.ed.doc.blocks) {
      const m = blk.items[0];
      if (m?.t === 'm' && m.id === id && !m.num) (m.num = true), this.ed.forgetBlock(blk);
    }
    const label = this.ed.labels.get(id) ?? '?';
    this.ed.deleteSelection();
    spliceItems(this.ed.blk, this.ed.o, 0, [math([{ k: 'sym', id: uid(), v: label, ref: id }])]);
    this.ed.o++;
  }

  /** Go to what a reference points at. */
  followRef(id: Id) {
    const b = this.ed.doc.blocks.findIndex((x) => x.box?.id === id || x.items[0]?.id === id);
    if (b < 0) return this.ed.flash('the formula or theorem it refers to was deleted');
    this.ed.sections.unfoldTo(b);
    this.ed.anchor = null;
    this.ed.setMode('text');
    this.ed.b = b;
    this.ed.o = 0;
  }
}
