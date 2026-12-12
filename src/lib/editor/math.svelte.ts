// Typing in a formula: each key in math (a fraction from /, scripts, brackets, commands from \,
// a matrix's rows and columns, the selection within it), and the tips for it. Part of the Editor
// (see editor.svelte.ts); the formula's caret and selection stay there (ed.mc, ed.msel).

import { untrack } from 'svelte';
import type { Editor } from '../editor.svelte';
import { CMDS, GREEK_LEADER, OPENERS, SUB_GROUPS } from '../math/defs';
import { cdEdit, type CdEdit } from '../math/cd';
import * as M from '../math/edit';
import { type Doc, type MathItem, type MCmd, type MRow, cmd, sym, spliceItems } from '../model';
import { definitions } from '../math/definitions';
import { endsInOperator } from '../math/automath';
import type { Defs } from '../math/read';
import type { Shape } from '../sketch/shapes';
import { type MCursor, toLatex } from '../math/latex';

/** Which way each arrow key goes, in rows and columns. */
const KEY_WAY: Record<string, [number, number]> = { Left: [0, -1], Right: [0, 1], Up: [-1, 0], Down: [1, 0] };

export class MathTyping {
  constructor(private ed: Editor) {}

  /**
   * A change to the arrow (or loop) of the commutative diagram cell the caret is in (see cdEdit),
   * what it is now said in the status bar. Whether the caret is in one.
   */
  cdEdit(e: CdEdit): boolean {
    const item = this.ed.mathItem, cur = this.ed.mc;
    const g = item && M.gridAt(item.root, cur);
    if (!g || g.node.name !== 'cd') return false;
    this.ed.checkpoint('style');
    const top = cur.path.length === g.d + 1, r = cdEdit(g.node, cur.path[g.d].s, top ? cur.off : null, e);
    // (an arrow typed at the start of the cell: the caret kept where it was in it)
    if (r.typed && top) cur.off++;
    else if (r.typed) cur.path = cur.path.map((st, i) => (i === g.d + 1 ? { ...st, i: st.i + 1 } : st));
    this.ed.flash(r.said);
    return true;
  }

  /**
   * The selections a selection grew out of, at the edge of a box (the innermost first): a
   * step back the other way returns to the one before, inside the box again.
   */
  private grown: { path: MCursor['path']; anchor: number; off: number; edge: number; dir: 1 | -1 }[] = [];


  /**
   * The formula as it would be with `k` typed as itself (see takeBack): for a key that may
   * make something else (a `/` a fraction, a letter a symbol: `xx` ×, `pi` π), not for brackets
   * and scripts, which Backspace takes away as it is.
   */
  private mathLiteral(root: MRow, cur: MCursor, k: string): ((after: MRow) => { root: MRow; cur: MCursor }) | null {
    if (`^_"'()[]{}|`.includes(k) || OPENERS[k]) return null;
    const lit = { root: structuredClone($state.snapshot(root)) as MRow, cur: structuredClone($state.snapshot(cur)) as MCursor };
    const prev = M.rowAt(root, cur.path)[cur.off - 1];
    // (made once typed: a symbol the key took into a longer name is spelt out, `int` not ∈t)
    return (after) => {
      M.typeLiteral(lit.root, lit.cur, k, !!prev && !M.hasNode(after, prev.id));
      return lit;
    };
  }

  mathKey(k: string): boolean {
    const item = this.ed.mathItem!;
    const root = item.root;
    const cur = this.ed.mc;
    const leader = this.ed.pending === ';';
    this.ed.pending = '';
    // a key that isn't typing ends LaTeX-style scripts in progress (the caret may go anywhere)
    if (k.length !== 1 && cur.auto) cur.auto = undefined;

    if (leader && k.length === 1) {
      this.ed.checkpoint('type');
      M.settleAuto(root, cur, '\\'); // a symbol: one thing of its own
      if (k === ';') M.insertNode(root, cur, sym(';'));
      else if (GREEK_LEADER[k]) M.insertNode(root, cur, sym('\\' + GREEK_LEADER[k]));
      else M.typeChar(root, cur, k);
      return true;
    }
    const text = M.inTextSlot(root, cur);

    // the end of a formula made by auto-math: space (, ; :) carries on in the text
    if (this.ed.typing.island === item.id && /^[ ,;:.!?]$/.test(k) && !this.ed.mathSelRange) {
      // (out of a script it doesn't continue first: `x^2.` but `x^1.5`)
      M.settleAuto(root, cur, k);
      // (a space after an operator is the formula's own: `x^2 + 1` goes on to the 1)
      if (!cur.path.length && !(k === ' ' && endsInOperator(root, cur.off))) {
        this.ed.exitMath(true);
        // (and an operator after the space carries the formula on: see rejoinIsland)
        if (k === ' ') this.ed.typing.leftIsland(item.id);
        return this.ed.typing.textKey(k);
      }
    }
    if (this.ed.typing.island && this.ed.typing.island !== item.id) this.ed.typing.island = null;

    // in a commutative diagram: alt+arrows move an arrow's head (a loop round its object), alt+shift+arrows bend it
    const cdk = /^A-(S-)?(Left|Right|Up|Down)$/.exec(k);
    if (cdk && this.cdEdit(cdk[1] ? { bend: KEY_WAY[cdk[2]] } : { head: KEY_WAY[cdk[2]] })) return true;

    // in a blank, or beside one: alt+→ makes it longer, alt+← shorter
    if (k === 'A-Right' || k === 'A-Left') {
      const blank = M.blankAt(root, cur);
      if (!blank) return true;
      this.ed.checkpoint('style');
      M.resizeBlank(blank, k === 'A-Right' ? 2 : -2);
      return true;
    }

    // Selection inside the formula.
    if (/^((C-)?S-(Left|Right)|S-(Up|Home|End)|C-a)$/.test(k)) {
      this.extendMathSel(k);
      return true;
    }
    const range = this.ed.mathSelRange;
    if (range) {
      const { s, e } = range;
      const wrapper = text ? null : k === '/' ? cmd('frac', [[], []]) : OPENERS[k] ? cmd(OPENERS[k], [[]]) : null;
      if (k === '\\') return this.ed.commands.openPalette('math'), true; // the chosen command wraps the selection
      this.ed.msel = null;
      if (wrapper) {
        this.ed.checkpoint();
        M.wrapRange(root, cur, s, e, wrapper);
        return true;
      }
      if (k === 'Escape') return true;
      if (k === 'Left' || k === 'Right') {
        cur.off = k === 'Left' ? s : e;
        return true;
      }
      if (k === 'Backspace' || k === 'Delete' || k.length === 1) {
        this.ed.checkpoint();
        M.takeRange(root, cur, s, e);
        if (k.length !== 1) return true;
      }
    } else this.ed.msel = null;

    switch (k) {
      case 'Escape': this.ed.exitMath(true); return true;
      case 'Left': case 'A-h': if (!M.moveLeft(root, cur)) this.ed.exitMath(false); return true;
      case 'Right': case 'A-l': if (!M.moveRight(root, cur)) this.ed.exitMath(true); return true;
      case 'C-Left': if (!M.wordMove(root, cur, -1)) this.ed.exitMath(false); return true;
      case 'C-Right': if (!M.wordMove(root, cur, 1)) this.ed.exitMath(true); return true;
      case 'Up': case 'A-k': M.moveVert(root, cur, 'up'); return true;
      case 'Down': case 'A-j': M.moveVert(root, cur, 'down'); return true;
      case 'Home': cur.path = []; cur.off = 0; return true;
      case 'End': cur.path = []; cur.off = root.length; return true;
      case 'Tab': if (!M.nextSlot(root, cur)) this.ed.exitMath(true); return true;
      case 'S-Tab': if (!M.prevSlot(root, cur)) this.ed.exitMath(false); return true;
      case 'C-z': this.ed.undo(); return true;
      case 'C-y': case 'C-S-z': this.ed.redo(); return true;
      case 'Backspace':
        if (this.ed.config.typing.takeBack && this.ed.typing.takeBackNow()) return true;
        this.ed.checkpoint('type');
        if (!M.backspace(root, cur)) {
          if (!root.length) { spliceItems(this.ed.blk, this.ed.o, 1); this.ed.setMode('text'); }
          else this.ed.exitMath(false);
        }
        return true;
      case 'Delete': this.ed.checkpoint('type'); M.deleteForward(root, cur); return true;
      // a whole piece (as Ctrl+arrows move); at the edge of a box, as Backspace / Delete
      case 'C-Backspace': case 'C-Delete': {
        const d = k === 'C-Delete' ? 1 : -1;
        const to = { path: [...cur.path], off: cur.off };
        if (cur.off === (d > 0 ? M.rowAt(root, cur.path).length : 0) || !M.wordMove(root, to, d)) return this.mathKey(d > 0 ? 'Delete' : 'Backspace');
        this.ed.checkpoint();
        M.takeRange(root, cur, Math.min(cur.off, to.off), Math.max(cur.off, to.off));
        return true;
      }
      case 'Enter':
        if (M.gridNext(root, cur, 'row')) return true;
        this.ed.exitMath(true);
        return true;
    }
    if (text && k.length === 1) {
      this.ed.checkpoint('type');
      M.typeChar(root, cur, k);
      return true;
    }
    switch (k) {
      case '$':
        if (!root.length && !item.display && !this.ed.noteEd.note) {
          // `$$` → display math
          spliceItems(this.ed.blk, this.ed.o, 1);
          const back = this.ed.typing.lineNow('$$');
          this.ed.insertMath(true);
          this.ed.typing.substituted(back);
        } else this.ed.exitMath(true);
        return true;
      case ' ':
        M.space(root, cur);
        this.ed.lastKind = ''; // (an undo step ends with the word)
        return true;
      case ';': this.ed.pending = ';'; return true;
      case '\\': this.ed.commands.openPalette('math'); return true;
      case '&': if (M.gridNext(root, cur, 'col')) return true; break;
    }
    if (k.length === 1) {
      this.ed.checkpoint('type');
      const scripts = cur.auto?.length ?? 0;
      const asTyped = this.mathLiteral(root, cur, k);
      M.typeChar(root, cur, k);
      const literal = asTyped?.(root);
      if (literal && toLatex(literal.root) !== toLatex(root)) {
        const { b, o } = this.ed;
        this.ed.typing.substituted(() => {
          item.root.splice(0, item.root.length, ...literal.root);
          this.ed.b = b;
          this.ed.o = o;
          this.ed.mc = literal.cur;
          this.ed.setMode('math');
        });
      }
      if (cur.auto?.some((a) => a.grouped)) this.ed.learned('script-group');
      else if (/^[a-zA-Z0-9]$/.test(k) && (cur.auto?.length ?? 0) < scripts) this.ed.tip('script-group', 'use x^(…) for a superscript longer than one character');
      if (/^[a-zA-Z]$/.test(k)) this.nameTip(root, cur);
      return true;
    }
    return false;
  }

  /** Typed a name that a switched-off substitution group knows (alpha, sqrt, sin): say how to get it. */
  private nameTip(root: MRow, cur: MCursor) {
    const r = M.rowAt(root, cur.path);
    let w = '';
    for (let i = cur.off - 1; i >= 0 && w.length <= 8; i--) {
      const n = r[i];
      if (n.k !== 'sym' || n.src || !/^[a-zA-Z]$/.test(n.v)) break;
      w = n.v + w;
    }
    if (w.length < 3 || M.isSubstitution(w)) return;
    const g = SUB_GROUPS.find((g) => !g.template && g.subs[w] !== undefined && !this.ed.config.typing.substitutions[g.id]);
    if (g) this.ed.tip('sub-names', `type \\${w} for the symbol, or turn on ${g.label} in settings › substitutions`, 2);
  }

  private extendMathSel(k: string) {
    const root = this.ed.mathItem!.root;
    const cur = this.ed.mc;
    if (k === 'C-a') {
      cur.path = [];
      this.ed.msel = 0;
      cur.off = root.length;
      return;
    }
    if (this.ed.msel === null) (this.ed.msel = cur.off), (this.grown = []);
    // back the way it grew, from the edge it grew to: the selection it grew out of
    const back = k === 'S-Left' || k === 'C-S-Left' ? 1 : k === 'S-Right' || k === 'C-S-Right' ? -1 : 0;
    const top = this.grown[this.grown.length - 1];
    if (top && back === top.dir && cur.off === top.edge && cur.path.length === top.path.length - 1) {
      this.grown.pop();
      cur.path = top.path;
      this.ed.msel = top.anchor;
      cur.off = top.off;
      return;
    }
    const row = M.rowAt(root, cur.path);
    const script = (i: number) => row[i]?.k === 'cmd' && !!CMDS[(row[i] as MCmd).name]?.script;
    // At the edge of a box, grow to the whole enclosing structure.
    const grow = (dir: 1 | -1) => {
      const st = cur.path[cur.path.length - 1];
      if (!st) return;
      this.grown.push({ path: cur.path.map((x) => ({ ...x })), anchor: this.ed.msel!, off: cur.off, edge: 0, dir });
      cur.path = cur.path.slice(0, -1);
      const parent = M.rowAt(root, cur.path);
      let [s, e] = [st.i, st.i + 1];
      while (e < parent.length && parent[e].k === 'cmd' && CMDS[(parent[e] as MCmd).name]?.script) e++;
      [this.ed.msel, cur.off] = dir === 1 ? [s, e] : [e, s];
      this.grown[this.grown.length - 1].edge = cur.off;
    };
    switch (k) {
      case 'S-Left':
        if (cur.off === 0) return grow(-1);
        cur.off--;
        while (cur.off > 0 && script(cur.off)) cur.off--;
        return;
      case 'S-Right':
        if (cur.off === row.length) return grow(1);
        cur.off++;
        while (cur.off < row.length && script(cur.off)) cur.off++;
        return;
      // by whole pieces, as Ctrl+arrows move (out of the box at its edge)
      case 'C-S-Left': case 'C-S-Right': {
        const d = k === 'C-S-Right' ? 1 : -1;
        if (cur.off === (d > 0 ? row.length : 0)) return grow(d);
        const c = { path: [...cur.path], off: cur.off };
        M.wordMove(root, c, d);
        cur.off = c.off;
        return;
      }
      case 'S-Up': return grow(1);
      case 'S-Home': cur.off = 0; return;
      case 'S-End': cur.off = row.length; return;
    }
  }

  // ── working a formula out, with what the note defines ──

  /**
   * What the note defines (a = 2, f(x) = …), for its graphs: worked out again after an edit,
   * only in a note with a graph, and the very same while the formulas that define things are
   * (so a graph isn't drawn again for every key typed elsewhere).
   */
  plotDefs = $derived.by((): Defs | null => {
    void this.ed.version;
    return untrack(() => this.graphDefs());
  });
  private defsMemo: { doc: Doc; edits: number; key: string; defs: Defs | null } | null = null;
  /** Each formula's LaTeX, by its snapshot (shared while its line is unchanged: see Editor.snapshot). */
  private texOf = new WeakMap<MRow, string>();
  private graphDefs(): Defs | null {
    const memo = this.defsMemo, live = this.ed.doc;
    // (another note opened is another doc, though nothing's edited yet)
    if (memo?.doc === live && memo.edits === this.ed.edits) return memo.defs;
    const isPlot = (s: Shape) => s.k === 'plot';
    if (!live.blocks.some((b) => b.shapes?.some(isPlot)) && !live.ink?.some(isPlot)) {
      this.defsMemo = { doc: live, edits: this.ed.edits, key: '', defs: null };
      return null;
    }
    // (read from the note's snapshot: plain copies, only the lines edited copied afresh, which on
    // every key is far quicker than reading every formula of the live note)
    const doc = this.ed.snapshot();
    const fs: string[] = [];
    for (const blk of doc.blocks)
      for (const it of blk.items)
        if (it.t === 'm' && it.root.some((n) => n.k === 'sym' && n.v === '=')) {
          let tex = this.texOf.get(it.root);
          if (tex === undefined) this.texOf.set(it.root, (tex = toLatex(it.root)));
          fs.push(tex);
        }
    const key = fs.join('\n');
    const defs = memo?.key === key && memo.defs ? memo.defs : definitions(fs);
    this.defsMemo = { doc: live, edits: this.ed.edits, key, defs };
    return defs;
  }
}
