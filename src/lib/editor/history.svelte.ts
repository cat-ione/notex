// A note's history (see history.ts): versions kept as it's edited, and the panel to look back at
// them and restore one. Part of the Editor (see editor.svelte.ts).

import * as H from '../history';
import { deserialize, serialize } from '../format';
import { titleOf } from '../library';
import { toLatex } from '../math/latex';
import { noteId, type Doc } from '../model';
import type { Editor } from '../editor.svelte';


/** A note's words, for telling its versions apart. */
const wordsOf = (doc: Doc) => doc.blocks.reduce((n, b) => n + (b.items.map((it) => (it.t === 'c' ? it.ch : ' x ')).join('').match(/\S+/g)?.length ?? 0), 0);

export class NoteHistory {
  constructor(private ed: Editor) {}

  /** The panel's open. */
  open = $state(false);
  /** The note's versions, newest first, and the one chosen. */
  list = $state<Omit<H.Version, 'doc'>[]>([]);
  sel = $state(0);
  /** The chosen version, as its paragraphs say (formulas as LaTeX). */
  preview = $state<string[] | null>(null);
  /** The version last kept, of which note. */
  private last: { key: string; at: number; doc: string } | null = null;

  /** Which note's history: a file's, by its path; else the note's own (kept here). */
  key(): string {
    const f = this.ed.file;
    return f.path ? `file:${f.path}` : `note:${(f.id ??= noteId())}`;
  }

  /** The note as kept (what a version holds). */
  private saved(): string {
    return serialize(this.ed.snapshot(), this.ed.fileParts);
  }

  /**
   * Keep a version of the note as it is now, unless it's as the last one is, or (`soon`) one was
   * kept only minutes ago: as it's saved (see NoteFiles.persist), and at once before it's left
   * (another note opened, the page put away) or before a version replaces it.
   */
  async keep(soon = true) {
    if (typeof indexedDB === 'undefined' || this.ed.note.waiting === 'read') return;
    // (a version at most this often while a note's edited: the setting "save a version every")
    const EVERY = this.ed.config.files.historyMinutes * 60_000;
    try {
      const key = this.key(), now = Date.now();
      // (one kept only minutes ago: nothing to do, not even to write the note out)
      if (soon && this.last?.key === key && now - this.last.at < EVERY) return;
      const doc = this.saved(), d = this.ed.snapshot();
      if (this.last?.key !== key) {
        const v = await H.latest(key);
        this.last = v && { key, at: v.at, doc: v.doc };
      }
      if (this.last?.doc === doc || (soon && this.last && now - this.last.at < EVERY)) return;
      await H.addVersion({ note: key, at: now, title: titleOf(d), words: wordsOf(d), doc });
      this.last = { key, at: now, doc };
      this.failed = false;
    } catch (e) {
      // (said once, till one is kept again)
      if (!this.failed) this.ed.flash(`couldn't save a version of this note to its history: ${e}`);
      this.failed = true;
    }
  }
  /** The last version couldn't be kept. */
  private failed = false;

  /** The note now kept under another key (saved to a file): its versions go with it. */
  async moved(from: string) {
    const to = this.key();
    if (from === to) return;
    try {
      await H.moveVersions(from, to);
      if (this.last?.key === from) this.last.key = to;
    } catch {}
  }

  /** Open the panel: the note's versions, the newest chosen. */
  async show() {
    await this.keep(false);
    this.list = await H.versions(this.key());
    this.open = true;
    await this.choose(0);
  }

  close() {
    this.open = false;
    this.preview = null;
  }

  /** Choose version `k`: what it says, shown. */
  async choose(k: number) {
    if (!this.list.length) return void (this.preview = null);
    this.sel = Math.max(0, Math.min(this.list.length - 1, k));
    const v = await H.version(this.list[this.sel].id!);
    if (!v || !this.open) return;
    const doc = deserialize(v.doc);
    this.preview = doc.blocks.slice(0, 200).map((b) => b.items.map((it) => (it.t === 'c' ? it.ch : `$${toLatex(it.root)}$`)).join(''));
  }

  /** Restore the chosen version: the note as it was then (one undo step; the note as it is now kept as a version first). */
  async restore() {
    const v = this.list[this.sel] && (await H.version(this.list[this.sel].id!));
    if (!v) return;
    await this.keep(false);
    this.ed.replaceDoc(deserialize(v.doc));
    this.close();
    this.ed.flash(`restored the version from ${when(v.at)}`);
  }
}

/** When a version was kept, as the panel says it: 5 minutes ago, today 14:05, 3 Dec 14:05. */
export function when(t: number, now = Date.now()): string {
  const m = Math.round((now - t) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
  const d = new Date(t), today = new Date(now);
  const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return `today ${hm}`;
  const y = new Date(now - 86_400_000);
  if (d.toDateString() === y.toDateString()) return `yesterday ${hm}`;
  return `${d.toLocaleDateString([], { day: 'numeric', month: 'short', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) })} ${hm}`;
}
