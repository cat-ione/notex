// The sources you cite from: .bib files read in (\importbib, or a .bib dropped on the page),
// kept in the browser (the desktop app's too) for every note. Typing [@ lists them, and citing
// one writes it out in the note (see editor/cites.svelte.ts), so a note keeps its own sources
// wherever it goes.

import { parseBib, type Source } from './bib';

const KEY = 'notex.sources';

function load(): Source[] {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(s) ? s : [];
  } catch {
    return [];
  }
}

class Library {
  list = $state<Source[]>(load());

  /** A source by its key (undefined: none). */
  find(key: string): Source | undefined {
    return this.list.find((s) => s.key === key);
  }

  /** A .bib file's sources added (one with a key already here replaced): how many it had. */
  add(bib: string): number {
    const read = parseBib(bib);
    if (!read.length) return 0;
    const keys = new Set(read.map((s) => s.key));
    this.list = [...this.list.filter((s) => !keys.has(s.key)), ...read];
    this.save();
    return read.length;
  }

  /** One source added (one with its key here already replaced). */
  put(s: Source) {
    this.list = [...this.list.filter((x) => x.key !== s.key), s];
    this.save();
  }

  /** Every source forgotten (the notes keep the ones written out in them). */
  clear() {
    this.list = [];
    this.save();
  }

  private save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.list));
    } catch {
      // (full, or not allowed: they stay for this session)
    }
  }
}

export const sources = new Library();
