// Study mode: a note's hints and solutions hidden, each behind its name and a button to show
// it, so a problem can be tried first. Part of the Editor (see editor.svelte.ts).

import { ANSWER_BOX, type Id } from '../model';
import type { Editor } from '../editor.svelte';

export class Study {
  constructor(private ed: Editor) {}

  /** The hints and solutions shown again (tapped), by box id: for now only, not kept. */
  shown = $state<Record<Id, true>>({});

  /** Which blocks are hidden: every line of a hint or solution not shown, in study mode. */
  hidden = $derived.by(() => {
    const on = this.ed.config.study;
    return this.ed.doc.blocks.map((b) => on && !!b.box && ANSWER_BOX.has(b.box.k) && !this.shown[b.box.id]);
  });

  /** \study: hints and solutions hidden (each hidden again), or all shown. */
  toggle() {
    const on = !this.ed.config.study;
    this.shown = {};
    this.ed.switchNoteSetting('study', on);
    this.keepOut(this.ed.b);
    this.ed.flash(on ? 'study mode: hints and solutions hidden, tap one to show it' : 'study mode off: hints and solutions shown');
  }

  show(id: Id) {
    this.shown = { ...this.shown, [id]: true };
  }

  /** The hint or solution line `b` is in shown, or hidden again (its button, clicked or tapped). */
  showOrHide(b: number) {
    const box = this.ed.doc.blocks[b]?.box;
    if (!box) return;
    if (this.hidden[b]) this.show(box.id);
    else this.hide(box.id);
  }

  /** The hint or solution line `b` is in shown, if it's hidden (gone to by a search, a reference, the outline). */
  showAt(b: number) {
    const box = this.ed.doc.blocks[b]?.box;
    if (box && this.hidden[b]) this.show(box.id);
  }

  /** A hint or solution hidden again (study mode on). */
  hide(id: Id) {
    const { [id]: _, ...rest } = this.shown;
    this.shown = rest;
    this.keepOut(this.ed.b);
  }

  /**
   * After an action: the caret never rests in a hidden box. Moved into one, it goes on past the
   * hidden lines (down) or to the line before them (up); put there by an edit (a line joined to
   * the one above), the box is shown, with what was typed.
   */
  keepOut(from: number, edited = false) {
    const hidden = this.hidden, blocks = this.ed.doc.blocks, b = this.ed.b;
    if (!hidden[b]) return;
    let a = b, z = b;
    while (a > 0 && hidden[a - 1]) a--;
    while (z + 1 < blocks.length && hidden[z + 1]) z++;
    const after = z + 1 < blocks.length ? z + 1 : -1, before = a - 1;
    const to = edited ? -1 : from < a ? (after >= 0 ? after : before) : before >= 0 ? before : after;
    if (to < 0) return this.show(blocks[b].box!.id);
    this.ed.b = to;
    this.ed.o = to < a ? blocks[to].items.length : 0;
    this.ed.anchor = null;
  }
}
