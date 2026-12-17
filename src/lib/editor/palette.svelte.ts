// The command palette (\ or ctrl+k): what it lists for each context (math, text, drawing,
// a drawing's actions, what to refer to), finding by name or group word, and running a
// command. Part of the Editor (see editor.svelte.ts); what's open is ed.palette.

import { tick } from 'svelte';
import { MARK_KINDS } from '../marks';
import { matchAt, matchesWell, rank } from '../match';
import * as U from '../usage';
import { docToMarkdown } from '../mdfile';
import { headingOf } from '../markdown';
import * as F from '../files';
import { canUpdate, checkForUpdate } from '../updates';
import { askReset } from '../reset';
import { CHANNEL } from '../channel';
import { keepsNotes, oneNote, usesLibrary, vault } from '../vault.svelte';
import * as L from '../library';
import { sources } from '../sources.svelte';
import * as C from '../config';
import * as M from '../math/edit';
import { MATH_PALETTE, MATH_WORDS, SIZABLE, sizedMatrix } from '../math/defs';
import { parseLatex } from '../math/parse';
import { block, BOX_KINDS, ch, chars, cmd, isFigure, itemAt, itemLines, math, sym, TEXT_COLOURS, type BlockKind, type Doc, type MRow, spliceItems } from '../model';
import type { Editor } from '../editor.svelte';
import { picture } from '../picture';
/** A formula as a picture: its palette names, what each does, and how it's described. */
/**
 * A size typed after a name: pmatrix3x4, and with the letter between forgiven, pmtrix3z4 or
 * pmatrix3*4 (a letter, *, × or a comma between). `whole` false: one on its way too (pmtrix3, pmtrix3x).
 */
const sizeTyped = (q: string, whole = true) => (whole ? /^([a-zA-Z]+)([1-9])[a-zA-Z*×,]?([1-9])$/ : /^([a-zA-Z]+)([1-9])(?:[a-zA-Z*×,][1-9]?|[1-9])?$/).exec(q);
/** A sized command's name without its size: pmatrix3x3 is pmatrix. */
const unsized = (n: string) => n.replace(/\d+x\d+$/, '');
/**
 * The command a size was typed after, as its whole name (pmtrix3z4 is pmatrix3x4): the one that was
 * highlighted when the size began (`hint`, for those letters), else the name nearest the letters.
 */
function sizedName(q: string, hint?: { letters: string; name: string }): string | null {
  const m = sizeTyped(q);
  // (another command's whole name is that command, with its own number: blank20, lines12)
  if (!m || (!SIZABLE.includes(m[1]) && (MATH_PALETTE[m[1]] || m[1] === 'lines'))) return null;
  // (a near name only from a few letters: x2y3 is no matrix)
  const base = SIZABLE.includes(m[1]) ? m[1] : hint?.letters === m[1] ? hint.name : m[1].length >= 3 ? rank(SIZABLE, m[1])[0] : undefined;
  return base ? `${base}${m[2]}x${m[3]}` : null;
}
const PICTURES: [string, 'copy' | 'svg' | 'png' | 'pdf', string][] = [
  ['picture', 'copy', 'copy this formula as a picture (image)'],
  ['savepicture', 'svg', 'save this formula as a picture, an SVG image…'],
  ['savepng', 'png', 'save this formula as a PNG image…'],
  ['savepicturepdf', 'pdf', 'save this formula as a PDF of its own…'],
];
import { type PaletteEntry, type PaletteCtx, type PaletteItem, MATH_COMMON, MATH_WRAP, TABLE_ACTIONS, TABLE_LINES, gridActions, SIZED, plainText, keyLabel, describeInserter, inserterTex, TAGS, BOX_DESC, BOX_SHORT, MARK_DESC } from './shared';
import { EDGE_NAME } from './tables.svelte';

export class Palette {
  constructor(private ed: Editor) {}

  // ── palette ──

  get paletteItems(): PaletteItem[] {
    const p = this.ed.palette;
    if (!p) return [];
    const q = p.query;
    // what's been picked most (and lately) in this palette first, unless that's switched off
    const remember = this.ed.config.rememberCommands;
    const use = (n: string) => (remember ? U.score(p.ctx, n) : 0);
    const order = (names: string[]) => (remember ? U.byUse(p.ctx, names) : names);
    // (as typed: by name, forgiving a typo, or by a word of what it does)
    const find = (names: string[], desc?: (n: string) => string) => (q ? rank(names, q, use, desc) : order(names));
    // (what this note doesn't allow isn't listed: see `needs`)
    const draws = this.listable(this.drawCommands());
    const rankDraws = () => find(draws.map((c) => c.name), (n) => `${draws.find((c) => c.name === n)!.desc} draw drawing shape`).map((n) => draws.find((c) => c.name === n)!);
    if (p.ctx === 'draw') return rankDraws();
    if (p.ctx === 'note' || p.ctx === 'folder') {
      // (by name, or by a word of what's under it: its folder, its first line)
      const ns = p.notes ?? [];
      return (q ? rank(ns.map((n) => n.name), q, () => 0, (n) => ns.find((m) => m.name === n)!.desc) : ns.map((n) => n.name)).map((n) => ns.find((m) => m.name === n)!);
    }
    if (p.ctx === 'cite') {
      const ss = this.ed.cites.listed();
      return q ? rank(ss.map((s) => s.name), q, () => 0, (n) => ss.find((s) => s.name === n)!.desc).map((n) => ss.find((s) => s.name === n)!) : ss;
    }
    if (p.ctx === 'ref') {
      const ts = this.ed.refs.refTargets();
      // (in the note's order, nothing typed: not by use, which says little about what to refer to)
      return (q ? rank(ts.map((t) => t.name), q, () => 0, (n) => ts.find((t) => t.name === n)!.desc) : ts.map((t) => t.name)).map((n) => ({ name: n, desc: ts.find((t) => t.name === n)!.desc }));
    }
    if (p.ctx === 'style') {
      const acts = this.ed.styling ? this.ed.drawings.drawingActions(this.ed.styling).filter((a) => !a.keyOnly) : [];
      return find(acts.map((c) => c.name), (n) => acts.find((c) => c.name === n)!.desc).map((n) => {
        const c = acts.find((c) => c.name === n)!;
        return { name: c.name, desc: `${c.desc}  ${keyLabel(c.keys[0])}` };
      });
    }
    if (p.ctx === 'math') {
      const user = this.ed.config.snippets.math;
      const names = [...new Set([...Object.keys(user), ...Object.keys(MATH_PALETTE)])];
      // Drawing commands join in once something is typed, after the math ones (a math command of the same name wins).
      const extra = q ? rankDraws().filter((d) => !names.includes(d.name)) : [];
      // nothing typed yet: the likeliest first (what wraps a selection, with one)
      const first = this.ed.mathSelRange ? MATH_WRAP : MATH_COMMON;
      const listed = q ? names : [...first.filter((n) => names.includes(n)), ...names.filter((n) => !first.includes(n) && !SIZED.test(n))];
      // (what this note already uses counts too: a note full of \mathbb offers it early; found by
      // its name, or by what it's called in words: union finds \cup)
      const local = this.noteUse();
      const mathUse = (n: string) => use(n) + Math.min(10, local.get(n) ?? 0) * 0.3;
      const desc = (n: string) => `${MATH_WORDS[n] ?? ''} ${user[n] !== undefined ? '' : describeInserter(n).replace(/\\/g, '')}`;
      // (nothing typed: the most used first, the rest in the order listed)
      // (a size on its way, pmtrix3: found by the letters, the command the size is for first)
      const going = sizeTyped(q, false), rq = going ? going[1] : q;
      const ranked = rq ? rank(listed, rq, mathUse, desc) : [...listed].sort((a, b) => mathUse(b) - mathUse(a));
      const hinted = going && p.sizeFor?.letters === rq ? ranked.indexOf(p.sizeFor.name) : -1;
      if (hinted > 0) ranked.unshift(...ranked.splice(hinted, 1));
      // (a snippet's # is where the caret goes: a box there)
      const math = ranked.map((n) => ({ name: n, desc: user[n] !== undefined ? user[n] : describeInserter(n), tex: user[n] !== undefined ? user[n].replace(/#/g, '\\square ') : inserterTex(n) }));
      // in a matrix: its rows and columns first
      const at = this.ed.mathItem && M.gridAt(this.ed.mathItem.root, this.ed.mc);
      const grid = at ? gridActions(at.node.name) : [];
      const gridItems = find(grid.map(([, n]) => n), (n) => grid.find(([, m]) => m === n)![2]).map((n) => ({ name: n, desc: grid.find(([, m]) => m === n)![2] }));
      // (a matrix of any size, as typed: pmatrix2x3)
      // (and as near: pmtrix3z4 is pmatrix3x4)
      const sn = q && !names.includes(q) ? sizedName(q, p.sizeFor) : null;
      const sized = sn ? [{ name: sn, desc: `\\${unsized(sn)}  ${sn.replace(/^\D+/, '').replace('x', '×')}` }] : [];
      // (in a display formula: \tag, as in LaTeX, a tag of its own for it)
      const tag = q === 'tag' && this.ed.mathItem?.display ? [{ name: 'tag', desc: 'a tag of its own for this formula, (1a) or (*), in place of its number' }] : [];
      // (the formula as a picture, copied or saved: asked for by name, or by picture, image, svg, png)
      const pics = q.length >= 2 ? PICTURES.filter(([n, , d]) => n.startsWith(q) || d.includes(q)).map(([n, , d]) => ({ name: n, desc: d })) : [];
      // (in lined-up equations shown apart: \numberrows, a number on each row)
      const rows = q.length >= 3 && 'numberrows'.startsWith(q) && this.ed.mathItem?.display ? [{ name: 'numberrows', desc: 'number each row of these equations (again, the whole as one)' }] : [];
      // (a math command typed by its whole name first, before the matrix's actions it may look like)
      const exact = math.filter((m) => m.name === q && !grid.some(([, n]) => n === q));
      return [...exact, ...sized, ...tag, ...rows, ...pics, ...gridItems, ...math.filter((m) => m.name !== q && !grid.some(([, n]) => n === m.name)), ...extra];
    }
    const cmds = this.listable(this.textCommands());
    // what fits where the caret is comes first (as typed, an exact name still wins)
    const near = this.nearCommands();
    // (by its description, and the words of its group: draw finds every drawing command)
    const words = (n: string) => {
      const c = cmds.find((c) => c.name === n)!;
      return `${c.desc} ${c.tags ?? ''} ${TAGS[c.name] ?? ''} ${c.draw ? 'draw drawing shape' : ''}`;
    };
    // math's commands too, typed by name in text (frac, alpha, int: a formula starts with it)
    const maths = this.mathInText(q, cmds);
    // (and then text's only as typed, not by a near spelling: sum is ∑, not number)
    const ranked = find(cmds.map((c) => c.name), words).filter((n) => !maths.length || matchesWell(n, q, words(n)));
    // (a short name typed whole: that command first, as an exact name would be)
    const shorts = q ? cmds.filter((c) => c.short?.includes(q.toLowerCase())).map((c) => c.name) : [];
    // (\left and \right are alignment's as far as they're typed, not the braces')
    if (q.length > 2) shorts.push(...cmds.filter((c) => c.early?.startsWith(q.toLowerCase()) && !shorts.includes(c.name)).map((c) => c.name));
    const found = [...shorts, ...ranked.filter((n) => !shorts.includes(n))];
    const listed = !near
      ? found
      : q
        ? [...found.filter((n) => n === q || shorts.includes(n)), ...found.filter((n) => n !== q && !shorts.includes(n) && near.names.includes(n)), ...found.filter((n) => n !== q && !shorts.includes(n) && !near.names.includes(n))]
        : [...order(near.names), ...found.filter((n) => !near.names.includes(n))];
    const items = listed.map((n, i) => {
      const c = cmds.find((c) => c.name === n)!;
      const item: PaletteItem = { name: c.name, desc: c.desc, draw: c.draw };
      // (a line under what fits)
      if (near && !q && i === near.names.length) item.rule = true;
      return item;
    });
    // (a math command typed whole comes first, unless a text command has that name)
    const exact = maths.findIndex((m) => m.name === q);
    // (a matrix with its size, pmatrix3x4 or as near, pmtrix3z4: first)
    const sn = this.ed.config.allow.typing && !MATH_PALETTE[q] ? sizedName(q) : null;
    if (sn) return [{ name: sn, desc: `\\${unsized(sn)}  ${sn.replace(/^\D+/, '').replace('x', '×')}`, math: true }, ...items, ...maths];
    return exact >= 0 && !items.some((i) => i.name === q) ? [maths[exact], ...items, ...maths.filter((_, i) => i !== exact)] : [...items, ...maths];
  }

  /** The note's words, formulas and drawings, counted (as the status bar shows them). */
  private sayCounts() {
    const c = this.ed.counts();
    const n = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`;
    this.ed.flash(`${n(c.words, 'word')}, ${n(c.maths, 'formula')}, ${n(c.drawings, 'drawing')}`);
  }

  /**
   * Whether `q` is the whole name of a command for what's typed next (a style, a kind of line, a
   * box: bold␣, h1␣) or a math command's (alpha␣), and no other text command's name goes on from
   * it. The rest (new, open, save…) wait for enter: new may be the start of “new note”.
   */
  private isCommandName(q: string): boolean {
    const cmds = this.textCommands();
    const whole = cmds.some((c) => c.keep && (c.name === q || c.short?.includes(q))) || (!cmds.some((c) => c.name === q) && (this.ed.config.snippets.math[q] !== undefined || !!MATH_PALETTE[q]));
    return whole && !cmds.some((c) => c.name !== q && c.name.startsWith(q));
  }

  /** Math's commands that what's typed in text names (as a beginning, or whole inside, or by what it's called: integral finds int), to start a formula with. */
  private mathInText(q: string, cmds: PaletteEntry[]): PaletteItem[] {
    if (q.length < 2 || /\s/.test(q) || !this.ed.config.allow.typing) return [];
    const user = this.ed.config.snippets.math;
    const names = [...new Set([...Object.keys(user), ...Object.keys(MATH_PALETTE)])].filter((n) => !cmds.some((c) => c.name === n) && !SIZED.test(n));
    const said = (n: string) => MATH_WORDS[n] ?? '';
    const close = (n: string) => {
      const hit = matchAt(n, q);
      return (hit && hit.at(-1)! - hit[0] === hit.length - 1) || matchesWell('', q, said(n));
    };
    const use = (n: string) => (this.ed.config.rememberCommands ? U.score('math', n) : 0);
    return rank(names.filter(close), q, use, said)
      .slice(0, 8)
      .map((n) => ({ name: n, desc: user[n] !== undefined ? user[n] : describeInserter(n), tex: user[n] !== undefined ? user[n].replace(/#/g, '\\square ') : inserterTex(n), math: true }));
  }

  /**
   * The commands that fit where the caret is, to offer first: a table's, a selection's
   * (styles, drawing on it), a list's, a heading's. (In math, the math palette does instead.)
   */
  nearCommands(): { names: string[] } | null {
    if (this.ed.tables.tableRow()) return { names: TABLE_ACTIONS.map((a) => a[1]) };
    if (this.ed.cmdSel ?? this.ed.selection) return { names: ['bold', 'italic', 'inlinecode', 'textunderline', 'strikethrough', 'texthighlight', 'clearformatting', ...(this.ed.config.allow.annotations ? ['arrow', 'box', 'circle', 'highlight'] : [])] };
    const kind = this.ed.blk.kind;
    if (kind === 'li' || kind === 'ol') return { names: kind === 'li' ? ['ol', 'p'] : ['li', 'p'] };
    if (kind === 'h1' || kind === 'h2' || kind === 'h3') return { names: ['h1', 'h2', 'h3', 'p'].filter((k) => k !== kind) };
    return null;
  }

  /** The commands this note allows (the rest are only named, to say they're off). */
  private listable(cs: PaletteEntry[]): PaletteEntry[] {
    return cs.filter((c) => (!c.needs || this.ed.config.allow[c.needs]) && (!c.when || c.when()));
  }

  /** How often each math command is in this note's formulas (worked out when the palette opens). */
  private used: Map<string, number> | null = null;
  noteUse(): Map<string, number> {
    if (this.used) return this.used;
    // what each palette name puts in: a command's name, or a symbol
    const of = new Map<string, string[]>();
    for (const [n, ins] of Object.entries(MATH_PALETTE)) {
      const node = 'node' in ins ? ins.node() : ins.nodes()[0];
      const key = node.k === 'cmd' ? `cmd:${node.name}` : `sym:${node.v}`;
      of.set(key, [...(of.get(key) ?? []), n]);
    }
    const count = new Map<string, number>();
    const walk = (row: MRow) => {
      for (const node of row) {
        const key = node.k === 'cmd' ? `cmd:${node.name}` : `sym:${node.v}`;
        for (const n of of.get(key) ?? []) count.set(n, (count.get(n) ?? 0) + 1);
        if (node.k === 'cmd') node.slots.forEach(walk);
      }
    };
    for (const blk of this.ed.doc.blocks) for (const it of blk.items) if (it.t === 'm') walk(it.root);
    return (this.used = count);
  }

  /**
   * The notes listed in the palette: to link to (`open` false: [[ typed, picking one puts its
   * name in) or to open (`which`: the notes that link here). In the browser, the notes kept
   * here; on the desktop none are listed, a name is typed.
   */
  openNotes(open: boolean | 'pane', which?: 'backlinks') {
    this.openPalette('note');
    const p = this.ed.palette!;
    p.open = open;
    p.notes = [];
    if (!keepsNotes()) return;
    const here = this.ed.file;
    void (async () => {
      const all = await L.listNotes();
      const named = (n: L.NoteMeta) => L.shownName(n) || 'untitled';
      // (this note too, for a pane: another view of it)
      let ns = all.filter((n) => open === 'pane' || n.id !== here.id);
      // (a link names a note: an untitled one nothing names yet, empty or only New Exam, has
      // nothing to be linked by)
      if (!open) ns = ns.filter((n) => n.name !== 'untitled' || (n.title && !n.placeholder));
      if (which === 'backlinks') {
        // (by its name, or by its folder and name: [[math/limits]])
        const names = [here.name, L.titleOf(this.ed.doc)];
        const from = new Set(await L.linksTo(here.folder ? [...names, ...names.map((n) => `${here.folder}/${n}`)] : names));
        ns = ns.filter((n) => from.has(n.id));
        if (!ns.length) {
          if (this.ed.palette?.ctx === 'note') this.closePalette();
          return this.ed.flash(`no notes link here yet (add [[${here.name}]] to a note to link it)`);
        }
      }
      // (the palette may have been closed, or another opened, meanwhile)
      if (this.ed.palette !== p && this.ed.palette?.ctx !== 'note') return;
      // (a link names a note by its name: one whose name another note has too, by its folder's
      // path and its name, [[math/limits]]; each once)
      const shared = (n: L.NoteMeta) => ns.some((m) => m !== n && named(m).toLowerCase() === named(n).toLowerCase());
      const linkName = (n: L.NoteMeta) => (n.folder && shared(n) ? `${n.folder}/${named(n)}` : named(n));
      ns = ns.filter((n, k) => ns.findIndex((m) => linkName(m) === linkName(n)) === k);
      this.ed.palette!.notes = ns.map((n) => ({ name: linkName(n), desc: [n.folder && `in ${n.folder}`, n.title !== named(n) ? n.title : ''].filter(Boolean).join(' · ') }));
    })();
  }

  /** \move: the folders listed, to pick one for the open note ('/' the top, a name typed a new one). */
  async openFolders() {
    this.openPalette('folder');
    const p = this.ed.palette!;
    p.notes = [];
    const here = this.ed.file.folder ?? '';
    const [folders, notes] = await Promise.all([L.listFolders(), L.listNotes()]);
    if (this.ed.palette !== p) return;
    const count = (f: string) => notes.filter((n) => n.folder && L.within(n.folder, f)).length;
    p.notes = [...(here ? [{ name: '/', desc: 'the top, in no folder' }] : []), ...folders.filter((f) => f !== here).map((f) => ({ name: f, desc: `${count(f)} note${count(f) === 1 ? '' : 's'}` }))];
  }

  /**
   * A source's key put in a citation being typed ([@|), then `after`: ] closes it (stepping over
   * one already there), a comma or ; goes on (a page, another source). A source of yours is
   * written out under the note's References.
   */
  private putCite(key: string, after: string) {
    const ed = this.ed;
    ed.checkpoint('type');
    spliceItems(ed.blk, ed.o, 0, chars(key));
    ed.o += key.length;
    if (after === ']' && ed.typing.charAt(ed.o) === ']') ed.o++;
    else if (after === ';') (spliceItems(ed.blk, ed.o, 0, chars('; @')), (ed.o += 3));
    else (spliceItems(ed.blk, ed.o, 0, chars(after)), ed.o++);
    if (key) ed.cites.writeOut([key]);
    ed.touch();
  }

  /** A note's name put in a link being typed ([[|): the link closed after it (`typedClose`: a ] typed, which closes one bracket). */
  private putLink(name: string, typedClose: boolean) {
    const ed = this.ed;
    ed.checkpoint('type');
    spliceItems(ed.blk, ed.o, 0, chars(name));
    ed.o += name.length;
    // (closing brackets typed with the opening ones: already there, so stepped over)
    const have = ed.typing.charAt(ed.o) === ']' ? (ed.typing.charAt(ed.o + 1) === ']' ? 2 : 1) : 0;
    const want = typedClose ? 1 : 2;
    if (have < want) spliceItems(ed.blk, ed.o + have, 0, chars(']'.repeat(want - have)));
    ed.o += want;
  }

  openPalette(ctx: PaletteCtx) {
    this.used = null;
    this.ed.palette = { ctx, query: '', sel: 0, at: 0, mark: null };
    this.ed.paletteAt = null;
    this.ed.setMode('palette');
  }

  /** Choose the palette's `i`th item (a click on it). */
  pickPalette(i: number) {
    if (this.ed.palette) this.acceptPalette(this.paletteItems[i]);
  }

  closePalette() {
    this.ed.palette = null;
    this.ed.mode = this.ed.prevMode;
  }

  /** What's selected in the palette's query, as [start, end), or null. */
  get querySel(): [number, number] | null {
    const p = this.ed.palette;
    if (!p || p.mark === null || p.mark === p.at) return null;
    return [Math.min(p.at, p.mark), Math.max(p.at, p.mark)];
  }

  /** The caret in the query put at `to` (shift: the selection grown to it). */
  queryTo(to: number, shift = false) {
    const p = this.ed.palette!;
    to = Math.max(0, Math.min(p.query.length, to));
    if (shift) p.mark ??= p.at;
    else p.mark = null;
    p.at = to;
  }

  /** `text` typed into the query, over what's selected. */
  queryType(text: string) {
    const p = this.ed.palette!;
    const [s, e] = this.querySel ?? [p.at, p.at];
    p.query = p.query.slice(0, s) + text + p.query.slice(e);
    p.at = s + text.length;
    p.mark = null;
    p.sel = 0;
  }

  /** The selected part of the query (for copy, cut takes it out too). */
  queryCopy(cut: boolean): string {
    const r = this.querySel;
    if (!r) return '';
    const text = this.ed.palette!.query.slice(...r);
    if (cut) this.queryType('');
    return text;
  }

  /** The start of the word before the caret (dir -1), or the end of the one after it (1). */
  private queryWord(dir: -1 | 1): number {
    const p = this.ed.palette!;
    const q = p.query, w = (i: number) => /[\p{L}\p{N}]/u.test(q[i] ?? '');
    let i = p.at;
    if (dir < 0) {
      while (i > 0 && !w(i - 1)) i--;
      while (i > 0 && w(i - 1)) i--;
    } else {
      while (i < q.length && !w(i)) i++;
      while (i < q.length && w(i)) i++;
    }
    return i;
  }

  /** The word at the caret selected (a double-click). */
  queryWordAtCaret() {
    const p = this.ed.palette!;
    const q = p.query, w = (i: number) => /[\p{L}\p{N}]/u.test(q[i] ?? '');
    let s = p.at, e = p.at;
    while (s > 0 && w(s - 1)) s--;
    while (e < q.length && w(e)) e++;
    p.mark = s < e ? s : null;
    p.at = e;
  }

  /** The caret and selection keys in the query: arrows, home and end (ctrl: by words; shift: selecting). */
  private queryKey(k: string): boolean {
    const p = this.ed.palette!;
    const shift = /^(C-)?S-/.test(k);
    const r = this.querySel;
    switch (k.replace('S-', '')) {
      // (an arrow with a selection and no shift: to that end of it)
      case 'Left': this.queryTo(r && !shift ? r[0] : p.at - 1, shift); return true;
      case 'Right': this.queryTo(r && !shift ? r[1] : p.at + 1, shift); return true;
      case 'C-Left': this.queryTo(this.queryWord(-1), shift); return true;
      case 'C-Right': this.queryTo(this.queryWord(1), shift); return true;
      case 'Home': this.queryTo(0, shift); return true;
      case 'End': this.queryTo(p.query.length, shift); return true;
    }
    switch (k) {
      case 'C-a':
        p.mark = 0;
        p.at = p.query.length;
        return true;
      case 'Backspace': case 'C-Backspace': case 'Delete': case 'C-Delete':
        if (!r) {
          const back = k.endsWith('Backspace');
          const to = k.startsWith('C-') ? this.queryWord(back ? -1 : 1) : p.at + (back ? -1 : 1);
          this.queryTo(to, true);
        }
        this.queryType('');
        return true;
    }
    return false;
  }

  paletteKey(k: string): boolean {
    const p = this.ed.palette!;
    const items = this.paletteItems;
    switch (k) {
      case 'Escape':
        this.closePalette();
        // (a link's name, or a source's key, being typed stays typed)
        if ((p.ctx === 'note' && !p.open) || p.ctx === 'cite') if (p.query) this.ed.typeText(p.query);
        return true;
      case 'Backspace':
        // (nothing typed: the palette closes, as the \ that opened it is taken back)
        if (p.query) break;
        this.closePalette();
        return true;
      case 'Down': case 'C-n': case 'C-j': p.sel = Math.min(items.length - 1, p.sel + 1); return true;
      case 'Up': case 'C-p': case 'C-k': p.sel = Math.max(0, p.sel - 1); return true;
      case 'PageDown': p.sel = Math.min(items.length - 1, p.sel + 10); return true;
      case 'PageUp': p.sel = Math.max(0, p.sel - 10); return true;
      case 'Enter': case 'Tab': case ' ':
        // (what to refer to has spaces in its name: theorem 2)
        if (k === ' ' && (p.ctx === 'ref' || p.ctx === 'note' || p.ctx === 'cite' || p.ctx === 'folder')) break;
        // (text's: words apart, “new note”, unless what's typed is a command's name, “bold ”)
        if (k === ' ' && p.ctx === 'text' && !this.isCommandName(p.query)) {
          if (p.query.trim() && !p.query.endsWith(' ')) break;
          return true;
        }
        this.acceptPalette(items[p.sel]);
        return true;
    }
    if (this.queryKey(k)) return true;
    if (k.length === 1) {
      // a source's key ends: as typed, written out if it's one of yours (], a page after a comma, another source after ;)
      if (p.ctx === 'cite' && /[\],; ]/.test(k)) {
        // (the source picked, if what's typed is how its key starts: [@rud, is [@rudin,)
        const pick = items[p.sel]?.name;
        const key = pick && p.query && pick.toLowerCase().startsWith(p.query.toLowerCase()) ? pick : p.query;
        this.closePalette();
        this.putCite(key, k);
        // (and the next source's list)
        if (k === ';' && this.ed.cites.listed().length) this.openPalette('cite');
        return true;
      }
      // ]: the link's name as typed, closed
      if (p.ctx === 'note' && !p.open && (k === ']' || k === '|' || k === '#')) {
        this.closePalette();
        if (k === ']') this.putLink(p.query, true);
        else this.ed.typeText(p.query + k);
        return true;
      }
      if (p.ctx === 'math' && !p.query && !/[a-zA-Z]/.test(k)) {
        // `\,` `\;` `\{` … → raw single-char control sequences
        this.closePalette();
        this.ed.checkpoint();
        const item = this.ed.mathItem!;
        M.insertNode(item.root, this.ed.mc, sym('\\' + k));
        return true;
      }
      // (unless the name goes on with it: pmatrix3x3)
      // (or a size, after a command that takes one: pmatrix3x4, and as near, pmtrix3z4; the size's
      // command is the one highlighted as it begins)
      const sizable = (n?: string) => !!n && SIZABLE.includes(unsized(n));
      const sizing = p.ctx === 'math' && !!sizeTyped(p.query + k, false) && (/\d/.test(p.query) || sizable(items[p.sel]?.name));
      if (sizing && !/\d/.test(p.query)) p.sizeFor = { letters: p.query, name: unsized(items[p.sel].name) };
      const goesOn = (n: string) => sizing || n.startsWith(p.query + k);
      // (only typed at the end: a letter put in the middle of the name is only that)
      const atEnd = p.at === p.query.length && !this.querySel;
      if (p.ctx === 'math' && p.query && atEnd && !/[a-zA-Z]/.test(k) && !Object.keys(MATH_PALETTE).some(goesOn) && !Object.keys(this.ed.config.snippets.math).some(goesOn)) {
        // as in LaTeX, the name ends at the first non-letter: \int_0^1, \alpha^2, \sin(x)
        // (only the name as typed: an unknown one is a raw \name, not the closest suggestion)
        this.acceptPalette(undefined);
        if (k !== ' ') this.ed.menus.runKey(k);
        return true;
      }
      if (p.ctx === 'text' && !p.query && k === '\\') {
        this.closePalette();
        this.ed.checkpoint('type');
        spliceItems(this.ed.blk, this.ed.o, 0, [ch('\\')]);
        this.ed.o++;
        return true;
      }
      this.queryType(k);
      return true;
    }
    return true;
  }

  acceptPalette(picked: PaletteItem | undefined) {
    const p = this.ed.palette!;
    const name = picked?.name;
    // an exact name as typed wins, unless another item was chosen (arrowed to, clicked)
    const q = picked && picked.name !== this.paletteItems[0]?.name ? picked.name : p.query;
    this.closePalette();
    // (remembered, to come first next time)
    const picks = (n: string) => this.ed.config.rememberCommands && U.used(p.ctx, n);
    if (p.ctx === 'note') {
      // the note chosen, else the name as typed (a note to make)
      const to = (name ?? p.query).trim();
      if (!to) return;
      if (p.open === 'pane') return void this.ed.ws.openNoteInPane(to);
      if (p.open) return void this.ed.links.openNoteNamed(to);
      return this.putLink(to, false);
    }
    if (p.ctx === 'folder') {
      // the folder chosen, else the one typed (made if there's none)
      const to = (name ?? p.query).trim();
      const id = this.ed.file.id;
      if (!to || !id) return;
      return void (async () => {
        const folder = to === '/' ? '' : ((await L.listFolders()).find((f) => f.toLowerCase() === to.toLowerCase()) ?? L.cleanPath(to));
        if (folder) await this.ed.files.makeFolder(folder);
        await this.ed.files.moveKept(id, folder);
      })();
    }
    if (p.ctx === 'cite') {
      const key = (name ?? p.query).trim();
      if (key) this.putCite(key, ']');
      return;
    }
    if (p.ctx === 'ref') {
      const ts = this.ed.refs.refTargets();
      const t = ts.find((t) => t.name === q) ?? ts.find((t) => t.name === name);
      if (t) this.ed.refs.insertRef(t.id);
      else this.ed.flash(ts.length ? `nothing called ${q} to refer to` : 'nothing to refer to yet (number a display formula or add a theorem first)');
      return;
    }
    if (p.ctx === 'style') {
      const acts = this.ed.styling ? this.ed.drawings.drawingActions(this.ed.styling) : [];
      const c = acts.find((c) => c.name === q) ?? acts.find((c) => c.name === name);
      if (c) picks(c.name), c.run();
      else if (q) this.ed.flash(`unknown action “${q}”`);
      return;
    }
    if (p.ctx === 'draw' || picked?.draw) {
      const draws = this.drawCommands();
      const c = (p.ctx === 'draw' && draws.find((c) => c.name === q)) || draws.find((c) => c.name === name);
      if (!c) return void (q && this.ed.flash(`unknown drawing “${q}”`));
      if (c.needs && !this.ed.allowed(c.needs)) return;
      picks(c.name);
      this.ed.cmdSel = this.ed.selection;
      this.ed.anchor = null;
      c.run();
      this.ed.cmdSel = null;
      return;
    }
    // (a size typed after a command: pmatrix3x4, or as near, pmtrix3z4)
    const sized = [q, name].map((n) => n && sizedName(n, p.sizeFor)).find((n) => n && sizedMatrix(n)) ?? null;
    if (p.ctx === 'math') {
      const item = this.ed.mathItem!;
      // a matrix's rows and columns
      const at = M.gridAt(item.root, this.ed.mc), acts = at ? gridActions(at.node.name) : [];
      const exact = this.ed.config.snippets.math[q] !== undefined || !!MATH_PALETTE[q];
      const ga = acts.find(([, n]) => n === q) ?? (exact ? undefined : acts.find(([, n]) => n === name));
      if (ga) return picks(ga[1]), this.ed.menus.matrixCommand(ga[0]);
      if (item.display && (name === 'tag' || q === 'tag') && !MATH_PALETTE.tag) return picks('tag'), this.ed.refs.askTag();
      if (item.display && (name === 'numberrows' || q === 'numberrows')) return picks('numberrows'), this.ed.refs.toggleRows();
      const pic = PICTURES.find(([n]) => n === q) ?? PICTURES.find(([n]) => n === name);
      if (pic) return picks(pic[0]), void picture(this.ed, 'formula', pic[1]);
      this.ed.checkpoint();
      // Exact names win over the highlighted suggestion; user snippets win over built-ins.
      const user = this.ed.config.snippets.math;
      const key = user[q] !== undefined || MATH_PALETTE[q] ? q : name;
      if (key && (user[key] !== undefined || MATH_PALETTE[key])) picks(key);
      const range = this.ed.mathSelRange;
      this.ed.msel = null;
      if (range) {
        // With a selection, a structural command wraps it (\sqrt, \hat, \frac…); anything else replaces it.
        const ins = key && user[key] === undefined ? MATH_PALETTE[key] : undefined;
        const node = ins && 'node' in ins ? ins.node() : null;
        if (node?.k === 'cmd' && node.slots.length) {
          M.wrapRange(item.root, this.ed.mc, range.s, range.e, node, node.name === 'root' ? 1 : ((ins as { enter?: number }).enter ?? 0));
          return;
        }
        M.takeRange(item.root, this.ed.mc, range.s, range.e);
      }
      M.settleAuto(item.root, this.ed.mc, '\\');
      this.ed.learned('sub-names');
      if (key && user[key] !== undefined) M.insertParsed(item.root, this.ed.mc, parseLatex(user[key]));
      else if (key && MATH_PALETTE[key]) M.applyInserter(item.root, this.ed.mc, MATH_PALETTE[key]);
      else if (sized) picks(unsized(sized)), M.applyInserter(item.root, this.ed.mc, sizedMatrix(sized)!);
      else if (q) M.insertNode(item.root, this.ed.mc, sym('\\' + q));
      return;
    }
    // a math command, from text (typed whole, or chosen): a formula, started with it
    // (the query as typed, the palette closed by now: a size typed with a command, \blank20)
    const cmds = this.textCommands(p.query);
    if (!cmds.some((c) => c.name === q)) {
      const user = this.ed.config.snippets.math;
      const key = user[q] !== undefined || MATH_PALETTE[q] ? q : picked?.math ? picked.name : undefined;
      if (sized && !(key && (user[key] !== undefined || MATH_PALETTE[key])) && this.ed.config.allow.typing) {
        if (this.ed.config.rememberCommands) U.used('math', unsized(sized));
        this.ed.insertMath(false);
        const item = this.ed.mathItem;
        if (item) M.applyInserter(item.root, this.ed.mc, sizedMatrix(sized)!);
        return;
      }
      if (key && this.ed.config.allow.typing) {
        if (this.ed.config.rememberCommands) U.used('math', key);
        this.ed.insertMath(false);
        const item = this.ed.mathItem;
        if (!item) return;
        if (user[key] !== undefined) M.insertParsed(item.root, this.ed.mc, parseLatex(user[key]));
        else M.applyInserter(item.root, this.ed.mc, MATH_PALETTE[key]);
        return;
      }
    }
    const c = cmds.find((c) => c.name === (cmds.some((c) => c.name === q) ? q : name));
    // Drawing commands act on the selection, if any, and styles and kinds on it; everything else drops it.
    this.ed.cmdSel = this.ed.selection;
    if (!c?.keep) this.ed.anchor = null;
    // (a command this note turns off, typed by its name: said so)
    if (c?.needs && !this.ed.allowed(c.needs)) return void (this.ed.cmdSel = null);
    if (c) picks(c.name), c.run();
    else if (q) this.ed.flash(`unknown command “${q}”`);
    this.ed.cmdSel = null;
  }

  /** Commands available from `\` / `:` outside math. Intended to become user-extensible. */
  /** Drawing commands: in the text menu, the draw menu (Ctrl+D), and the math menu once you type. */
  drawCommands(): PaletteEntry[] {
    return [
      { name: 'arrow', desc: 'draw an arrow', run: () => this.ed.drawings.startArrow(), draw: true, needs: 'annotations' },
      ...MARK_KINDS.map((k): PaletteEntry => ({ name: k, desc: MARK_DESC[k], run: () => this.ed.drawings.startMark(k), draw: true, needs: 'annotations' })),
      { name: 'drawings', desc: 'select a drawing', run: () => this.ed.drawings.selectDrawingByHint(), draw: true, needs: 'annotations' },
    ];
  }

  textCommands(query = this.ed.palette?.query ?? ''): PaletteEntry[] {
    // (a selection's styles: listed with text selected)
    const selected = () => !!(this.ed.cmdSel ?? this.ed.selection);
    // (\blank20, \lines5: a blank or answer lines of a size, as typed)
    const sized = /^(blank|lines)(\d{1,2})$/.exec(query.trim());
    // (a blank put in the text at the caret, `w` halves of an em long, the caret after it)
    const putBlank = (w: number) => {
      if (this.ed.mode !== 'text') return;
      this.ed.checkpoint();
      spliceItems(this.ed.blk, this.ed.o, 0, [math([{ ...cmd('blank', [[]]), width: Math.max(2, Math.min(80, w)) }], false)]);
      this.ed.o++;
    };
    // (every paragraph the selection touches)
    // (every paragraph the selection touches; headings by their #s, code by fences around)
    const setKind = (kind: BlockKind) => () => {
      this.ed.checkpoint();
      const [first, last] = this.ed.lineRange;
      if (kind === 'code') {
        this.ed.doc.blocks.splice(last + 1, 0, block(chars('```')));
        this.ed.doc.blocks.splice(first, 0, block(chars('```')));
        this.ed.b++;
        if (this.ed.anchor) this.ed.anchor = { ...this.ed.anchor, b: this.ed.anchor.b + 1 };
        this.ed.derive(first, last + 2);
        return;
      }
      const list = kind === 'li' || kind === 'ol';
      const lines = new Set<number>();
      // (an item out of its list takes the lines going on in it along)
      for (let b = first; b <= last; b++) for (const l of kind === 'p' ? itemLines(this.ed.doc.blocks, b) : [b]) lines.add(l);
      // (in a list still, a line goes on in its item if that's among them too)
      const goOn = new Set([...lines].filter((b) => list && itemAt(this.ed.doc.blocks, b) !== b && itemAt(this.ed.doc.blocks, b) >= first));
      for (const b of lines) {
        const blk = this.ed.doc.blocks[b];
        if (isFigure(blk.kind) || blk.kind === 'code' || blk.kind === 'fence') continue;
        const had = headingOf(plainText(blk.items))?.prefix ?? 0;
        const want = /^h[1-3]$/.test(kind) ? '#'.repeat(+kind[1]) + ' ' : '';
        spliceItems(blk, 0, had, chars(want));
        if (b === this.ed.b) this.ed.o = Math.max(0, this.ed.o - had + want.length);
        if (this.ed.anchor?.b === b) this.ed.anchor = { b, o: Math.max(0, this.ed.anchor.o - had + want.length) };
        blk.kind = kind === 'li' || kind === 'ol' ? kind : 'p';
        if (blk.kind !== 'li') delete blk.check;
        if (!goOn.has(b)) delete blk.more;
        this.ed.forget(blk);
      }
      this.ed.derive(first, Math.max(...lines));
    };
    return [
      ...this.drawCommands(),
      { name: 'math', desc: 'inline math', run: () => this.ed.insertMath(false) },
      { name: 'display', desc: 'display math block', run: () => this.ed.insertMath(true) },
      { name: 'h1', desc: 'heading 1', run: setKind('h1'), keep: true },
      { name: 'h2', desc: 'heading 2', run: setKind('h2'), keep: true },
      { name: 'h3', desc: 'heading 3', run: setKind('h3'), keep: true },
      { name: 'p', desc: 'paragraph', run: setKind('p'), keep: true },
      { name: 'li', desc: 'list item', run: setKind('li'), keep: true, tags: 'bullet bullets dash list' },
      { name: 'ol', desc: 'numbered list item', run: setKind('ol'), keep: true, tags: 'numbers ordered list' },
      { name: 'bold', desc: 'bold  ctrl+b', run: () => this.ed.formatting.toggleStyle('b'), keep: true },
      { name: 'italic', desc: 'italic  ctrl+i', run: () => this.ed.formatting.toggleStyle('i'), keep: true },
      { name: 'code', desc: 'code block  ```', run: setKind('code'), keep: true },
      { name: 'table', desc: 'insert a table (tab moves to the next cell, enter adds a row)', run: () => this.ed.tables.insertTable() },
      // (characters that typed would make something else)
      { name: 'pagebreak', desc: 'start a new page here in the PDF', run: () => this.ed.insertPageBreak(), tags: 'newpage page break pdf print' },
      // (a blank is a formula to type the answer in, made longer or shorter with alt+arrows; \blank20 or
      // \lines5, typed, gives one of that length or that many lines)
      { name: 'blank', desc: 'a blank to fill in, the answer typed in it (alt+← → shorter, longer; \\blank20 for a long one)', run: () => putBlank(12), tags: 'answer gap fill underline worksheet exercise exam' },
      { name: 'lines', desc: 'lines to write an answer on, three (\\lines5 for five)', run: () => this.ed.insertBlocks([block(chars('[lines 3]')), block()]), tags: 'answer write blank worksheet exercise exam ruled' },
      ...(sized
        ? [sized[1] === 'blank'
            ? { name: sized[0], desc: `a blank to fill in, ${sized[2]} long`, run: () => putBlank(+sized[2]) }
            : { name: sized[0], desc: `${sized[2]} lines to write an answer on`, run: () => this.ed.insertBlocks([block(chars(`[lines ${Math.max(1, Math.min(30, +sized[2]))}]`)), block()]) }]
        : []),
      { name: 'dollar', desc: 'type a $ (not a formula)', run: () => this.ed.typeText('$') },
      { name: 'diagram', desc: 'insert a diagram for boxes, arrows and the pen (ctrl+shift+d draws in it)', run: () => this.ed.sketch.insertDiagram() },
      { name: 'graph', desc: 'insert a graph of functions or equations, like y = sin x or x^2 + y^2 = 1 (g in a diagram)', run: () => this.ed.sketch.insertGraph() },
      { name: 'sketch', desc: `${this.ed.sketch.on?.kind === 'free' ? 'stop drawing' : 'draw'} on the note (a pen always can)  ctrl+shift+d`, run: () => this.ed.sketch.toggleFree(), needs: 'drawing' },
      ...(this.ed.tables.tableRow()
        ? [
            ...TABLE_ACTIONS.map(([what, name, desc]): PaletteEntry => ({ name, desc, run: () => this.ed.tables.tableCommand(what), tags: 'table', ...(/^(v-|merge|split|even|fit)/.test(what) ? { keep: true as const } : {}) })),
            ...TABLE_LINES.map(([which, name, desc]): PaletteEntry => ({ name, desc: `${desc}, ${EDGE_NAME[this.ed.tables.lineStyle]} (\\linestyle changes the style)`, run: () => this.ed.tables.lines(which), keep: true, tags: 'table lines borders border' })),
            { name: 'linestyle', desc: `the next style for lines, ${EDGE_NAME[this.ed.tables.lineStyle]} now (thin, thick, double, dashed, dotted, no line); the lines just drawn change to it`, run: () => this.ed.tables.nextLineStyle(), keep: true as const, tags: 'table lines borders border' },
            { name: 'shading', desc: 'shade the cells (each time the next colour, then none)', run: () => this.ed.tables.nextShade(), keep: true as const, tags: 'table colour color fill background' },
          ]
        : []),
      // (a paragraph's alignment, or an image's or a table's place across the page)
      ...(this.ed.tables.tableRow()
        ? ([['left', 'tableleft', 'put this table at the left'], ['center', 'tablecenter', 'put this table in the middle of the page'], ['right', 'tableright', 'put this table at the right']] as const).map(([a, name, desc]): PaletteEntry => ({ name, desc, run: () => this.ed.formatting.placeTable(a), keep: true, early: a === 'center' ? undefined : a, tags: 'table align place format' }))
        : ([['left', 'flushleft', 'align the paragraph or image left'], ['center', 'center', 'centre the paragraph or image'], ['right', 'flushright', 'align the paragraph or image right'], ['justify', 'justify', 'justify the paragraph, both edges straight']] as const).map(([a, name, desc]): PaletteEntry => ({ name, desc, run: () => this.ed.formatting.align(a), keep: true, early: a === 'left' || a === 'right' ? a : undefined, tags: 'align alignment paragraph format centre' }))),
      { name: 'image', desc: 'insert an image (or paste / drop one)', run: () => void this.ed.clipboard.chooseImages() },
      { name: 'imagelink', desc: 'insert an image from its address on the web (or type ![caption](address))', run: () => this.ed.images.askLink(), tags: 'image picture url web link' },
      { name: 'inlineimage', desc: 'put an image in the line of text, the height of the text', run: () => void this.ed.images.chooseInline(), tags: 'image picture icon inline' },
      ...(this.ed.blk.kind === 'img'
        ? ([['left', 'wrapleft', 'the text after this image wraps round it, the image at the left'], ['right', 'wrapright', 'the text after this image wraps round it, the image at the right'], [null, 'nowrap', 'this image on a line of its own again']] as const).map(([side, name, desc]): PaletteEntry => ({ name, desc, run: () => this.ed.images.wrap(side), keep: true, tags: 'image wrap float text' }))
        : []),
      { name: 'indentmore', desc: 'indent the paragraph a step more (tab)', run: () => this.ed.formatting.indent(1), keep: true, tags: 'indent format paragraph' },
      { name: 'indentless', desc: 'indent the paragraph a step less (shift+tab)', run: () => this.ed.formatting.indent(-1), keep: true, tags: 'indent outdent format paragraph' },
      { name: 'spacebefore', desc: `room above the paragraph: ${this.ed.formatting.spaceWords('before')} (again for more)`, run: () => this.ed.formatting.space('before'), keep: true, tags: 'spacing space format paragraph' },
      { name: 'spaceafter', desc: `room below the paragraph: ${this.ed.formatting.spaceWords('after')} (again for more)`, run: () => this.ed.formatting.space('after'), keep: true, tags: 'spacing space format paragraph' },
      { name: 'inlinecode', desc: 'inline code  ctrl+e', run: () => this.ed.formatting.toggleStyle('c'), keep: true },
      { name: 'strikethrough', desc: 'strike text out ~~…~~  ctrl+shift+x', run: () => this.ed.formatting.toggleStyle('s'), keep: true },
      { name: 'textunderline', desc: 'underline text, a text style ++…++  ctrl+u', run: () => this.ed.formatting.toggleStyle('u'), keep: true },
      { name: 'superscript', desc: 'raise text ^…^ (2^nd^)', run: () => this.ed.formatting.toggleStyle('sup'), keep: true, tags: 'style format text raised' },
      { name: 'subscript', desc: 'lower text ~…~ (H~2~O)', run: () => this.ed.formatting.toggleStyle('sub'), keep: true, tags: 'style format text lowered' },
      ...TEXT_COLOURS.map((k): PaletteEntry => ({ name: `${k}text`, desc: `colour the selected text ${k}`, run: () => this.ed.formatting.colour(k), keep: true, tags: 'colour color style format text' })),
      { name: 'nocolour', desc: 'the selected text back in the usual colour', run: () => this.ed.formatting.colour(null), keep: true, tags: 'colour color style format text' },
      { name: 'colours', desc: 'colour the selected text: any colour, or #rrggbb', run: () => this.ed.formatting.openPicker('text'), tags: 'colour color colours colors picker hex style format text' },
      { name: 'highlightcolour', desc: 'highlight the selected text in a colour', run: () => this.ed.formatting.openPicker('highlight'), tags: 'colour color highlighter marker background picker hex style format text' },
      { name: 'clearformatting', desc: 'take every style off the selected text (bold, italic, colour, font, size…)', run: () => this.ed.formatting.clear(), keep: true, tags: 'style format text plain remove' },
      { name: 'seriftext', desc: 'the selected text in a serif typeface', run: () => this.ed.formatting.font('serif'), keep: true, when: selected, tags: 'font typeface style format text' },
      { name: 'sanstext', desc: 'the selected text in a sans serif typeface', run: () => this.ed.formatting.font('sans'), keep: true, when: selected, tags: 'font typeface style format text' },
      { name: 'monotext', desc: 'the selected text in a monospace typeface (not code)', run: () => this.ed.formatting.font('mono'), keep: true, when: selected, tags: 'font typeface style format text typewriter' },
      { name: 'usualfont', desc: 'the selected text back in the usual typeface', run: () => this.ed.formatting.font(null), keep: true, when: selected, tags: 'font typeface style format text' },
      { name: 'textsmaller', desc: 'the selected text a size smaller (again for smaller still)', run: () => this.ed.formatting.size(-1), keep: true, when: selected, tags: 'size font small smaller tiny style format text' },
      { name: 'textlarger', desc: 'the selected text a size larger (again for larger still)', run: () => this.ed.formatting.size(1), keep: true, when: selected, tags: 'size font large larger big bigger huge style format text' },
      { name: 'usualsize', desc: 'the selected text back at the usual size', run: () => this.ed.formatting.size(null), keep: true, when: selected, tags: 'size font style format text normal' },
      { name: 'texthighlight', desc: 'highlight text, a text style ==…==  ctrl+shift+h', run: () => this.ed.formatting.toggleStyle('h'), keep: true },
      { name: 'todo', desc: 'checkbox (ctrl+enter ticks it)', run: () => this.ed.lists.toggleTasks(), keep: true, needs: 'checklists' },
      { name: 'bullets', desc: 'another style of bullet for this list: •, ◦, ▪, –, ★, ➤ (again for the next)', run: () => this.ed.lists.nextBullet(), keep: true, when: () => this.ed.blk.kind === 'li', tags: 'list bullet bullets style marker format' },
      { name: 'numberlevels', desc: 'number this list with its levels together, 1., 1.1., 1.1.1. (again for each level on its own)', run: () => this.ed.lists.numberLevels(), keep: true, when: () => this.ed.blk.kind === 'ol', tags: 'list numbered numbering levels nested outline legal format' },
      { name: 'restart', desc: 'number this item 1 again (or, restarted, count on from the items above)', run: () => this.ed.lists.restartNumbering(), keep: true, tags: 'list numbered numbering start continue count' },
      ...BOX_KINDS.map((k): PaletteEntry => ({ name: k, desc: BOX_DESC[k], run: () => this.ed.lists.setBox(k), keep: true, tags: 'box environment structure', short: BOX_SHORT[k] })),
      { name: 'study', desc: this.ed.config.study ? 'study mode off: show the hints and solutions' : 'study mode: hide the hints and solutions until tapped (this note only)', run: () => this.ed.study.toggle(), tags: 'exercise problem hint solution answer hide quiz review revise' },
      { name: 'number', desc: 'number this display formula (1), (2)…', run: () => this.ed.refs.toggleEqNumber() },
      { name: 'numberrows', desc: 'number each row of these equations, lined up with \\aligned (again, the whole as one)', run: () => this.ed.refs.toggleRows(), tags: 'align equation rows lines numbers' },
      { name: 'tag', desc: 'a tag of its own for this display formula, (1a) or (*), in place of its number', run: () => this.ed.refs.askTag(), tags: 'number label equation' },
      { name: 'ref', desc: 'reference a numbered formula or theorem, like (3) or Theorem 2', run: () => this.openPalette('ref') },
      { name: 'addsource', desc: 'cite a source by its DOI, ISBN or PubMed id: looked up, kept in your sources and written out under References', run: () => this.ed.cites.askSource(), keep: true, tags: 'source cite citation doi isbn pubmed pmid bibliography reference look up' },
      { name: 'rewritesources', desc: 'write the sources in this note that are in your sources again, in the note’s style (short, APA or Chicago)', run: () => this.ed.cites.rewriteSources(), tags: 'source sources bibliography references style apa chicago' },
      { name: 'theoremprefix', desc: 'what goes before theorems’ numbers in this note, as A. for Theorem A.1', run: () => this.ed.refs.askTheoremAffix('prefix'), tags: 'theorem number numbering prefix appendix lemma definition' },
      { name: 'theoremsuffix', desc: 'what goes after theorems’ numbers in this note, as ′ for Lemma 3′', run: () => this.ed.refs.askTheoremAffix('suffix'), tags: 'theorem number numbering suffix prime lemma definition' },
      { name: 'reftext', desc: 'words of its own for the reference beside the caret, shown instead of its number (it still goes there)', run: () => this.ed.refs.askRefText(), keep: true, when: () => !!this.ed.refs.refAt(), tags: 'reference ref anchor link text label name' },
      {
        name: 'numberwithin',
        desc: this.ed.config.numbering === 'heading' ? 'number through the note again: (12), Theorem 7' : 'number within each # heading: (2.5), Theorem 2.3 (this note only)',
        run: () => this.ed.refs.toggleNumbering(),
        tags: 'numbering setting',
      },
      {
        name: 'numberheadings',
        desc: this.ed.config.headings ? 'stop numbering the headings' : 'number the headings: 1, 1.1, 1.1.1 ({-} at the end of one leaves it out; this note only)',
        run: () => this.ed.refs.toggleHeadingNumbers(),
        tags: 'numbering setting section',
      },
      { name: 'pane', desc: 'open a note in a new pane  ctrl+\\', run: () => this.openNotes('pane'), tags: 'split side beside open view' },
      { name: 'duplicate', desc: 'open this note in a second pane  ctrl+shift+\\', run: () => this.ed.ws.duplicate(), tags: 'split side beside view twin same note' },
      { name: 'pdfpane', desc: 'open a PDF in a new pane, like a problem set', run: () => void this.ed.ws.pickPdf(), tags: 'split side beside open view pdf problem set' },
      ...(this.ed.ws.panes.length > 1 ? [{ name: 'closepane', desc: 'close this pane', run: () => void this.ed.ws.close(this.ed.ws.activeId), tags: 'split side' }] : []),
      { name: 'link', desc: 'link to a note with [[note name]] (web addresses become links on their own)', run: () => (this.ed.typeText('[[]]', 2), this.ed.config.suggestNotes && this.openNotes(false)), needs: 'links' },
      ...(!keepsNotes() ? [] : [{ name: 'backlinks', desc: 'notes that link here', run: () => this.openNotes(true, 'backlinks'), tags: 'link', needs: 'links' as const }]),
      { name: 'fold', desc: 'fold or unfold the section under this heading, the rest of this box, or the items under this one  ctrl+.', run: () => this.ed.sections.toggleFold(), tags: 'collapse expand toggle hide' },
      { name: 'pin', desc: `${this.ed.blk.box?.pin ? 'unpin this box' : 'pin this box to the top of the screen, to keep it in view as you write under it'}  alt+p`, run: () => this.ed.lists.togglePin(), tags: 'box problem theorem keep sticky top' },
      { name: 'foldall', desc: 'fold every section', run: () => this.ed.sections.foldAll(true) },
      { name: 'unfoldall', desc: 'unfold every section', run: () => this.ed.sections.foldAll(false) },
      { name: 'outline', desc: `${this.ed.sections.showOutline ? 'hide' : 'show'} the outline of headings and theorems  ctrl+shift+o`, run: () => this.ed.sections.toggleOutline() },
      { name: 'find', desc: 'find text and math in the note  ctrl+f', run: () => this.ed.finder.openFind(), tags: 'search look for' },
      { name: 'spelling', desc: 'next spelling mistake, with suggestions  F7', run: () => void this.ed.spell.next(), tags: 'spell check spellcheck typo misspelled misspelling dictionary' },
      { name: 'spellcheck', desc: `turn spell check ${this.ed.globalConfig.spell.lang === 'off' ? 'on' : 'off'}`, run: () => this.ed.setConfig('spell.lang', this.ed.globalConfig.spell.lang === 'off' ? 'auto' : 'off'), tags: 'spelling typo misspelled dictionary underline' },
      { name: 'replace', desc: 'find and replace  ctrl+h', run: () => this.ed.finder.openFind(true), tags: 'search' },
      { name: 'undo', desc: 'undo the last change  ctrl+z', run: () => this.ed.undo(), tags: 'back revert' },
      { name: 'redo', desc: 'redo what was undone  ctrl+y', run: () => this.ed.redo() },
      { name: 'wordcount', desc: 'count the words, formulas and drawings in the note', run: () => this.sayCounts(), tags: 'words count statistics length how long' },
      { name: 'zoom', desc: `back to 100% (now ${Math.round(this.ed.zoom * 100)}%)  ctrl+0`, run: () => this.ed.setZoom(1) },
      { name: 'theme', desc: `next theme (${this.ed.config.theme})`, run: () => this.ed.cycleTheme(), tags: 'dark light mode colours colors look appearance' },
      { name: 'focus', desc: 'focus mode (hide the bars, fade other paragraphs)  ctrl+shift+f', run: () => this.ed.toggleFocus(), tags: 'zen distraction free hide bars' },
      { name: 'importbib', desc: 'read a .bib file into your sources, to cite with [@', run: () => void this.ed.cites.importBib(), tags: 'bibtex bibliography citation references zotero sources' },
      { name: 'references', desc: 'write out every source cited under References', run: () => this.ed.cites.fillReferences(), tags: 'bibliography citation sources cite' },
      { name: 'forgetsources', desc: 'forget the sources read from .bib files (notes keep theirs)', run: () => (sources.clear(), this.ed.flash('your sources are forgotten')), tags: 'bibtex bibliography citation clear' },
      { name: 'screenreader', desc: 'screen reader support (read the caret’s line, word or letter as you move)  alt+shift+z', run: () => this.ed.toggleScreenReader(), tags: 'accessibility blind speech nvda jaws voiceover narrator read aloud' },
      { name: 'settings', desc: 'settings  ctrl+,', run: () => (this.ed.showSettings = true), tags: 'preferences options font fonts text size' },
      { name: 'toolbar', desc: `${this.ed.config.ui.toolbar ? 'hide' : 'show'} the toolbar`, run: () => this.ed.toggleBar('toolbar') },
      { name: 'statusbar', desc: `${this.ed.config.ui.statusBar ? 'hide' : 'show'} the status bar`, run: () => this.ed.toggleBar('statusBar') },
      { name: 'substitutions', desc: 'edit substitutions', run: () => ((this.ed.settingsView = 'subs'), (this.ed.showSettings = true)) },
      { name: 'config', desc: 'edit the config file', run: () => this.ed.editConfig() },
      // (the LaTeX writer, TikZ for drawings and all: loaded when first asked for)
      { name: 'copylatex', desc: 'copy the note as LaTeX', tags: 'export tex', run: async () => this.ed.copyText((await import('../export')).docToLatex($state.snapshot(this.ed.doc) as Doc, this.ed.numbering, this.ed.config), 'LaTeX') },
      { name: 'markdown', desc: 'save a copy as markdown (.md), for Obsidian and the like', run: () => void this.ed.files.saveMarkdownCopy() },
      { name: 'copymarkdown', desc: 'copy the note as markdown', run: () => this.ed.copyText(docToMarkdown($state.snapshot(this.ed.doc) as Doc, this.ed.numbering).text, 'markdown') },
      { name: 'savepdf', desc: 'save as a PDF file  ctrl+p', run: () => this.ed.paper.askPdf(), tags: 'export print' },
      { name: 'new', desc: `new note  ${keyLabel(F.newNoteKeys()[0])}`, run: () => this.ed.files.newNote() },
      { name: 'pagesetup', desc: 'page setup: paper, margins, header and footer, columns, and which tools are on', run: () => (this.ed.setup = { mode: 'edit' }), tags: 'page paper size margins header footer columns a4 letter landscape canvas title layout allow typing drawing' },
      { name: 'copyas', desc: 'copy as…: a copy of this note set up another way (other paper, another kind of note)', run: () => (this.ed.setup = { mode: 'copy' }), tags: 'duplicate convert format preset' },
      { name: 'savepreset', desc: 'save this note’s setup and text as a preset for new notes', run: () => this.ed.files.saveAsPreset(), tags: 'preset template' },
      { name: 'latex', desc: 'save a copy as LaTeX (.tex)', run: () => void this.ed.files.saveLatexCopy(), tags: 'export tex' },
      { name: 'open', desc: 'open a note  ctrl+o', run: () => this.ed.files.openNote() },
      ...(vault.canPick() ? [{ name: 'notesfolder', desc: vault.on ? `the notes folder: “${vault.name}” (pick another to move your notes there)` : 'pick a folder on disk to save your notes in', run: () => void this.ed.files.chooseFolder(), tags: 'folder vault disk save root files' }] : []),
      ...(vault.canPick() ? [{ name: 'importobsidian', desc: 'import an Obsidian vault: every note in it, its folders and pictures', run: () => void this.ed.files.importObsidian(), tags: 'obsidian vault import markdown md folder' }] : []),
      // (the web version's one note: the notes kept by older versions can still be exported)
      ...(oneNote() ? [{ name: 'exportnotes', desc: 'save this note and any an older version kept in this browser to one zip file', run: () => void this.ed.files.exportNotes(), tags: 'backup zip download save all' }] : []),
      ...(!keepsNotes()
        ? []
        : [
            { name: 'importnotes', desc: 'import notes from a zip, .ntx or .md files', run: () => void this.ed.files.importNotes() },
            { name: 'exportnotes', desc: 'export every note to one zip file, in their folders', run: () => void this.ed.files.exportNotes(), tags: 'backup zip download save all' },
            { name: 'move', desc: 'move this note to another folder', run: () => this.ed.files.moveThis(), tags: 'folder file organize' },
            { name: 'explorer', desc: `${this.ed.ws.showExplorer ? 'hide' : 'show'} the notes explorer, a tree of your folders and notes  ctrl+shift+e`, run: () => this.ed.ws.toggleExplorer(), tags: 'folder tree sidebar files notes panel' },
          ]),
      ...(F.isDesktop()
        ? [
            { name: 'save', desc: 'save  ctrl+s', run: () => this.ed.files.saveNote() },
            { name: 'saveas', desc: 'save as…  ctrl+shift+s', run: () => this.ed.files.saveNoteAs() },
          ]
        : [{ name: 'save', desc: 'download the note as a .ntx file  ctrl+s', run: () => this.ed.files.saveNote(), tags: 'download export file share' }]),
      { name: 'welcome', desc: 'open the welcome note', run: () => this.ed.openWelcome() },
      { name: 'tour', desc: 'the basics again: the palette, drawing, the pen and the hints', run: () => this.ed.ws.showTour(), tags: 'tutorial help learn start basics' },
      { name: 'resetnotex', desc: 'reset notex to a fresh install (asked first; note files on disk stay)', run: () => askReset(this.ed.ws), tags: 'reset clear cache data fresh install start over' },
      ...(canUpdate() ? [{ name: 'checkupdates', desc: `look for a newer ${CHANNEL} build of notex now`, run: () => void checkForUpdate(this.ed.ws, false), tags: 'update upgrade version new' }] : []),
      { name: 'loadpdf', desc: 'insert PDF pages to write on, like lecture slides', run: () => void this.ed.files.insertSlides(), tags: 'open import pages slides lecture', needs: 'pdfpages' },
      { name: 'history', desc: 'note history: past versions of this note', run: () => void this.ed.history.show() },
      { name: 'forget', desc: 'forget which commands you use most', run: () => (U.forget(), this.ed.flash('command order reset')) },
      { name: 'help', desc: 'keyboard shortcuts  F1', run: () => (this.ed.showHelp = !this.ed.showHelp) },
      { name: 'scratchpad', desc: `${this.ed.scratch ? 'close' : 'open'} the scratchpad, a note on the side that's kept till you clear it  alt+s`, run: () => this.ed.ws.toggleScratch(), tags: 'scratch side jot quick working rough' },
      ...(this.ed.scratch ? [{ name: 'clearscratchpad', desc: 'clear the scratchpad (ctrl+z brings it back)', run: () => this.ed.ws.clearScratch(), tags: 'scratch empty' }] : []),
    ];
  }
}
