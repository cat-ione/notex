// Spell check: the words spelled wrong in the text near the screen, underlined; suggestions
// for one on right-click, or going from one to the next (F7); words you add kept in the
// settings. The dictionary is read in a worker (spell.worker.ts) the first time a note is
// checked, and shared by every pane. Part of the Editor (see editor.svelte.ts).

import { byLine, relTo, type Rect } from '../geom';
import { MATH_WORDS, spellLangOf, spellWords, type SpellLang, type Word } from '../spell';
import type { SpellAnswer, SpellAsk } from '../spell.worker';
import { charWith, chars, editItems, type Char, type Item } from '../model';
import type { Editor } from '../editor.svelte';

/** The checker: one dictionary for the window, and what's known of each word asked about. */
class Checker {
  private worker: Worker | null = null;
  /** The language loaded, and your own words in it. */
  private lang: SpellLang | null = null;
  private own = new Set<string>();
  /** Words asked about: spelled right or not (absent: not asked yet; null: waiting). */
  private known = new Map<string, boolean | null>();
  /** Words to ask about, sent together a moment after the first. */
  private queue = new Set<string>();
  private sending: ReturnType<typeof setTimeout> | null = null;
  private waits = new Map<number, (a: SpellAnswer) => void>();
  private next = 1;
  /** The panes to lay out again when answers come (each pane's Spell, held weakly: a pane closed goes). */
  private panes = new Set<WeakRef<Spell>>();
  /** Questions asked and not yet answered; and those waiting (`ensure`) till none are. */
  private flying = 0;
  private settled: (() => void)[] = [];

  /** Check in `lang`, knowing `own` words too (a change of language starts again). */
  use(lang: SpellLang, own: readonly string[], pane: Spell) {
    if (![...this.panes].some((r) => r.deref() === pane)) this.panes.add(new WeakRef(pane));
    const gone = [...this.own].some((w) => !own.includes(w));
    if (lang === this.lang && !gone) {
      for (const w of own) if (!this.own.has(w)) this.add(w);
      return;
    }
    this.worker?.terminate();
    this.known.clear();
    this.queue.clear();
    for (const [, f] of this.waits) f({ id: 0, ok: [] });
    this.waits.clear();
    this.flying = 0;
    this.lang = lang;
    this.own = new Set(own);
    try {
      this.worker = new Worker(new URL('../spell.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      this.worker = null;
      return;
    }
    this.worker.onmessage = (e: MessageEvent<SpellAnswer>) => {
      const a = e.data;
      if ('failed' in a) return;
      const f = this.waits.get(a.id);
      this.waits.delete(a.id);
      f?.(a);
    };
    this.ask({ load: lang, words: [...MATH_WORDS, ...own] });
  }

  private ask(m: SpellAsk) {
    this.worker?.postMessage(m);
  }

  /** Whether `w` is spelled right; undefined while that isn't known (it's asked now). */
  ok(w: string): boolean | undefined {
    const k = this.known.get(w);
    if (k !== undefined) return k ?? undefined;
    if (!this.worker) return true;
    this.known.set(w, null);
    this.queue.add(w);
    this.sending ??= setTimeout(() => this.send(), 30);
    return undefined;
  }

  private send() {
    this.sending = null;
    const words = [...this.queue];
    this.queue.clear();
    if (!words.length || !this.worker) return;
    const id = this.next++;
    this.flying++;
    this.waits.set(id, (a) => {
      this.flying = Math.max(0, this.flying - 1);
      if ('ok' in a) words.forEach((w, i) => this.known.has(w) && this.known.set(w, a.ok[i] ?? true));
      for (const r of this.panes) {
        const p = r.deref();
        if (p) p.answered();
        else this.panes.delete(r);
      }
      if (!this.queue.size && !this.sending && !this.flying) for (const f of this.settled.splice(0)) f();
    });
    this.ask({ id, check: words });
  }

  /** Once every word of `words` is known (asked now if it isn't). */
  ensure(words: string[]): Promise<void> {
    const left = words.filter((w) => this.ok(w) === undefined);
    if (!left.length || !this.worker) return Promise.resolve();
    return new Promise((r) => this.settled.push(r));
  }

  /** What `w` might have been meant to be (none without a dictionary). */
  suggest(w: string): Promise<string[]> {
    if (!this.worker) return Promise.resolve([]);
    const id = this.next++;
    return new Promise((r) => {
      this.waits.set(id, (a) => r('list' in a ? a.list : []));
      this.ask({ id, suggest: w });
    });
  }

  /** Know `w` from now on. */
  add(w: string) {
    this.own.add(w);
    this.known.set(w, true);
    this.ask({ add: w });
  }
}

const checker = new Checker();

/** A word right-clicked, or gone to with F7: where it is, and its suggestions (null till they come). */
export type SpellWord = { b: number; s: number; e: number; w: string; list: string[] | null };

export class Spell {
  constructor(private ed: Editor) {}

  /** Each block's words, found from its items (a new list, after an edit: found again). */
  private words = new WeakMap<readonly Item[], Word[]>();
  /** The word spelled wrong that the menu is for. */
  word = $state<SpellWord | null>(null);

  /** The language the note is checked in, or null with spell check off. */
  get lang(): SpellLang | null {
    return spellLangOf(this.ed.config.spell?.lang, typeof navigator === 'undefined' ? undefined : navigator.language);
  }

  /** Answers came: the underlines drawn again. */
  answered() {
    if (this.ed.page) this.ed.pageLayout.again();
  }

  /** The words of block `b` to check (none in code). */
  private wordsOf(b: number): Word[] {
    const blk = this.ed.doc.blocks[b];
    if (!blk || blk.kind === 'code' || blk.kind === 'fence') return [];
    let ws = this.words.get(blk.items);
    if (!ws) this.words.set(blk.items, (ws = spellWords(blk.items)));
    return ws;
  }

  /** Whether `w` is spelled right as far as is known (asked if it isn't). */
  private ok(w: string, lang: SpellLang): boolean | undefined {
    checker.use(lang, this.ed.globalConfig.spell.words, this);
    return checker.ok(w);
  }

  /** The words of block `b` spelled wrong (those still being checked aren't), but the one being typed. */
  wrong(b: number): Word[] {
    const lang = this.lang;
    if (!lang) return [];
    const typing = this.ed.mode === 'text' && !this.ed.selection && b === this.ed.b ? this.ed.o : -1;
    return this.wordsOf(b).filter((w) => !(typing >= w.s && typing <= w.e) && this.ok(w.w, lang) === false);
  }

  /** The underlines for blocks `from` to `to` (page coordinates). */
  rects(origin: DOMRect, from: number, to: number): Rect[] {
    if (!this.lang || this.ed.paper.printing) return [];
    const out: Rect[] = [];
    for (let b = from; b <= to && out.length < 2000; b++) {
      const items = this.ed.doc.blocks[b]?.items;
      for (const w of this.wrong(b)) for (const r of byLine(this.ed.rectsOfIds(items.slice(w.s, w.e).map((i) => i.id)))) out.push(relTo(r, origin));
    }
    return out;
  }

  /** The word spelled wrong at item `o` of block `b` (or just before it), if there is one. */
  wrongAt(b: number, o: number): Word | null {
    const lang = this.lang;
    if (!lang) return null;
    return this.wordsOf(b).find((w) => o >= w.s && o <= w.e && this.ok(w.w, lang) === false) ?? null;
  }

  /** The menu is opening at item `o` of block `b`: on a word spelled wrong, its suggestions are asked for. */
  menuAt(b: number, o: number) {
    const w = this.wrongAt(b, o);
    this.word = w ? { b, s: w.s, e: w.e, w: w.w, list: null } : null;
    if (w) void checker.suggest(w.w).then((list) => {
      if (this.word?.b === b && this.word.s === w.s && this.word.w === w.w) this.word = { ...this.word, list };
    });
  }

  /** The word the menu is for, if the text there is still that word. */
  private current(): SpellWord | null {
    const sw = this.word;
    const items = sw && this.ed.doc.blocks[sw.b]?.items;
    if (!sw || !items) return null;
    const now = items.slice(sw.s, sw.e).map((it) => (it.t === 'c' ? it.ch : '')).join('').replace(/’/g, "'");
    return now === sw.w ? sw : null;
  }

  /** `sw` written as `to`: only the letters that differ replaced, so what's drawn on the rest stays on it, and their styles kept. */
  fix(sw: SpellWord, to: string) {
    const cur = this.current();
    if (!cur || cur.b !== sw.b || cur.s !== sw.s || cur.w !== sw.w) return;
    const blk = this.ed.doc.blocks[sw.b];
    const old = blk.items.slice(sw.s, sw.e) as Char[];
    const was = old.map((c) => c.ch), want = [...to];
    let a = 0;
    while (a < was.length && a < want.length && was[a] === want[a]) a++;
    let z = 0;
    while (z < was.length - a && z < want.length - a && was[was.length - 1 - z] === want[want.length - 1 - z]) z++;
    // (new letters take the styles the markdown can't say from the letter they replace: colour, underline…)
    const like = old[Math.min(a, old.length - 1)];
    const keep: Partial<Char> = { k: like.k, ff: like.ff, fz: like.fz, u: like.u, sup: like.sup, sub: like.sub };
    const fresh = chars(want.slice(a, want.length - z).join('').replace(/'/g, was.includes('’') ? '’' : "'")).map((c) => charWith(c, keep));
    this.ed.checkpoint();
    editItems(blk, (l) => void l.splice(sw.s + a, was.length - a - z, ...fresh));
    this.ed.forgetBlock(blk);
    this.ed.derive(sw.b, sw.b);
    this.ed.b = sw.b;
    this.ed.o = sw.s + want.length;
    this.ed.anchor = null;
    this.word = null;
    this.ed.touch();
  }

  /** Know the menu's word from now on (kept in the settings, for every note). */
  learn(sw: SpellWord) {
    const words = this.ed.globalConfig.spell.words;
    if (!words.includes(sw.w)) this.ed.setConfig('spell.words', [...words, sw.w]);
    checker.add(sw.w);
    this.word = null;
    this.ed.pageLayout.again();
    this.ed.flash(`“${sw.w}” added to the dictionary`);
  }

  /** The menu's entries for the word it's on: its suggestions, and adding it to the dictionary. */
  menuActions(): { name: string; desc: string; run: () => void; off?: boolean; more?: string }[] {
    const sw = this.current();
    if (!sw) return [];
    const list = sw.list;
    const fixes = list === null ? [{ name: 'spelling', desc: 'finding suggestions…', run: () => {}, off: true }] : list.length ? list.map((s) => ({ name: `spell:${s}`, desc: s, run: () => this.fix(sw, s) })) : [{ name: 'spelling', desc: 'no suggestions', run: () => {}, off: true }];
    return [...fixes, { name: 'learnword', desc: `add “${sw.w}” to the dictionary`, run: () => this.learn(sw) }];
  }

  /** Go to the next word spelled wrong after the caret (round to the start), selected, with the menu open on it. */
  async next() {
    const lang = this.lang;
    if (!lang) return this.ed.flash('spell check is off (settings › typing)');
    const blocks = this.ed.doc.blocks, n = blocks.length;
    const all: string[] = [];
    for (let b = 0; b < n; b++) for (const w of this.wordsOf(b)) all.push(w.w);
    checker.use(lang, this.ed.globalConfig.spell.words, this);
    await checker.ensure(all);
    const from = { b: this.ed.b, o: this.ed.selection ? this.ed.selection.e.o : this.ed.o };
    for (let k = 0; k <= n; k++) {
      const b = (from.b + k) % n;
      const hit = this.wordsOf(b).find((w) => (k > 0 || w.s >= from.o) && checker.ok(w.w) === false && !(k === n && w.s >= from.o));
      if (!hit) continue;
      this.ed.withFrame(() => {
        this.ed.b = b;
        this.ed.anchor = { b, o: hit.s };
        this.ed.o = hit.e;
        this.ed.setMode('text');
        this.ed.touch();
      });
      this.ed.menus.openSpellMenu(b, hit);
      return;
    }
    this.ed.flash('no spelling mistakes');
  }
}
