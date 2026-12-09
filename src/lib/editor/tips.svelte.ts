// Tips in the status bar: one now and then for something you haven't used yet, each shown at
// most twice and never once you've used it. Part of the Editor (see editor.svelte.ts).

import type { Editor } from '../editor.svelte';

export class Tips {
  constructor(private ed: Editor) {}

  /** A tip in the status bar, for a few seconds (see show()). */
  text = $state('');
  private id = '';
  private timer: ReturnType<typeof setTimeout> | undefined;
  private last = -Infinity;
  /** How often each tip's moment came up this session (some wait for the second time). */
  private moments: Record<string, number> = {};
  /** Each tip: times shown, and whether you've since done what it suggests (then never again). */
  private log: Record<string, { shown?: number; learned?: true }> = (() => {
    try {
      return JSON.parse(localStorage.getItem('notex.tips') ?? '{}');
    } catch {
      return {};
    }
  })();

  private save() {
    try {
      localStorage.setItem('notex.tips', JSON.stringify(this.log));
    } catch {}
  }

  /**
   * The moment for a tip: show it, unless it's done its job (shown twice, or you've used
   * what it suggests), another tip was up in the last two minutes, a message is showing,
   * or this is before its `after`-th moment. Tips can be turned off in settings.
   */
  show(id: string, text: string, after = 1) {
    const n = (this.moments[id] = (this.moments[id] ?? 0) + 1);
    const rec = this.log[id] ?? {};
    if (!this.ed.config.tips || n < after || rec.learned || (rec.shown ?? 0) >= 2 || this.ed.message || performance.now() - this.last < 120_000) return;
    this.log[id] = { ...rec, shown: (rec.shown ?? 0) + 1 };
    this.save();
    this.last = performance.now();
    this.id = id;
    this.text = text;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => (this.text = ''), 7000);
  }

  /** A tip for right after a message (the message goes first; the tip follows it). */
  later(id: string, text: string, after = 1) {
    setTimeout(() => this.show(id, text, after), 3600);
  }

  /** You've done what a tip suggests: it won't come up again. */
  learned(id: string) {
    if (this.log[id]?.learned) return;
    this.log[id] = { ...this.log[id], learned: true };
    this.save();
    if (this.id === id) this.text = '';
  }
}
