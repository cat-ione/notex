// A note as it's read in (a file, a backup) put right, so whatever is in it can be drawn: a file
// can be merged by git, edited by hand, or made by someone to do harm. What's wrong is taken out or
// given its default, the rest is left as it is.

import { isImageSrc } from './images';
import { CMDS } from './math/defs';
import { mendLook } from './math/cd';
import { INKS } from './marks';
import { block, uid, type Arrow, type Block, type BlockKind, type Doc, type Id, type Item, type Mark, type MRow } from './model';
import { AXES_STYLES, BOX_KINDS, END_MARKS, LINE_FORMS, POINT_SYMS, WIDTHS, isBox, type AxesLook, type BoxShape, type LineShape, type Shape } from './sketch/shapes';

const KINDS: BlockKind[] = ['p', 'h1', 'h2', 'h3', 'li', 'ol', 'code', 'fence', 'img', 'tr', 'diagram'];
const BOXES: string[] = BOX_KINDS;
const isInk = (c: unknown) => (INKS as readonly unknown[]).includes(c);
const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const isPt = (p: unknown) => !!p && typeof p === 'object' && isNum((p as { x: unknown }).x) && isNum((p as { y: unknown }).y);

/** A colour that isn't one of the inks: none (it's written into styles as it is). */
function mendInk(s: { color?: string }) {
  if (s.color !== undefined && !isInk(s.color)) delete s.color;
}

/** A formula's row: its symbols and commands, each command's slots too (deeper than any formula: cut off). */
function mendRow(row: unknown, depth = 0): MRow {
  if (!Array.isArray(row) || depth > 200) return [];
  const out: MRow = [];
  for (const n of row as MRow) {
    if (!n || typeof n !== 'object') continue;
    if (typeof n.id !== 'string') n.id = uid();
    if (n.k === 'sym') {
      // (an arrow of a commutative diagram: how it's drawn, kept where it makes sense)
      if (n.cd !== undefined) {
        const look = mendLook(n.cd);
        if (look) n.cd = look;
        else delete n.cd;
      }
      // (a reference's words of its own: words)
      if (n.say !== undefined && (typeof n.say !== 'string' || !n.say.trim())) delete n.say;
      if (typeof n.v === 'string') out.push(n);
    } else if (n.k === 'cmd' && Array.isArray(n.slots)) {
      n.slots = n.slots.map((s) => mendRow(s, depth + 1));
      if (n.cols !== undefined && !(Number.isInteger(n.cols) && n.cols > 0)) n.cols = 1;
      // (a blank's length: a number, 2 to 80 halves of an em)
      if (n.width !== undefined && !(isNum(n.width) && n.width >= 2 && n.width <= 80)) delete n.width;
      // (an array's columns are letters, l, c or r; a grid's lines are where they are, by number)
      if (n.align !== undefined && (typeof n.align !== 'string' || !/^[lcr]*$/.test(n.align))) n.align = typeof n.align === 'string' ? n.align.replace(/[^lcr]/g, '') : undefined;
      for (const key of ['vlines', 'hlines'] as const) {
        if (n[key] === undefined) continue;
        const ok = Array.isArray(n[key]) ? n[key].filter((k) => Number.isInteger(k) && k >= 0) : [];
        if (ok.length) n[key] = ok;
        else delete n[key];
      }
      // (a command this notex doesn't have: what's in it)
      if (Object.hasOwn(CMDS, n.name)) out.push(n);
      else out.push(...n.slots.flat());
    }
  }
  return out.length === row.length && out.every((n, i) => n === row[i]) ? (row as MRow) : out;
}

/** Shapes that can be drawn, each with an id of its own. */
export function mendShapes<S extends Shape>(list: unknown, seen = new Set<Id>()): S[] {
  if (!Array.isArray(list)) return [];
  return (list as S[]).filter((s) => {
    if (!s || typeof s !== 'object') return false;
    if (s.k === 'ink' ? !Array.isArray(s.pts) || !s.pts.every(isNum) : s.k === 'line' ? !isPt(s.a) || !isPt(s.b) : !BOXES.includes(s.k) || ![s.x, s.y, s.w, s.h].every(isNum)) return false;
    if (typeof s.id !== 'string' || seen.has(s.id)) s.id = uid();
    seen.add(s.id);
    mendInk(s);
    const b = s as Partial<BoxShape>;
    if (b.label !== undefined && typeof b.label !== 'string') delete b.label;
    if (b.opacity !== undefined && !isNum(b.opacity)) delete b.opacity;
    if (b.colors !== undefined) b.colors = Array.isArray(b.colors) ? b.colors.map((c) => (isInk(c) ? c : null)) : undefined;
    // (a graph's axes: each as it can be, the rest as usual)
    if (b.axes !== undefined) {
      const a = b.axes && typeof b.axes === 'object' ? (b.axes as Record<string, unknown>) : {};
      const ok: AxesLook = {
        ...(AXES_STYLES.includes(a.style as never) ? { style: a.style as AxesLook['style'] } : {}),
        ...(a.arrows === true ? { arrows: true as const } : {}),
        ...(Number.isInteger(a.ticks) && a.ticks && Math.abs(a.ticks as number) <= 2 ? { ticks: a.ticks as number } : {}),
        ...(a.minor === true ? { minor: true as const } : {}),
        ...(a.numbers === 'small' || a.numbers === 'large' || a.numbers === 'none' ? { numbers: a.numbers } : {}),
        ...(a.grid === false ? { grid: false as const } : {}),
      };
      if (Object.keys(ok).length) b.axes = ok;
      else delete b.axes;
    }
    // (a graph's trajectories: on or not, from points each two numbers)
    if (b.flow !== undefined && b.flow !== true) delete b.flow;
    if (b.floor !== undefined && b.floor !== true) delete b.floor;
    if (b.colorScale !== undefined && b.colorScale !== true) delete b.colorScale;
    if (b.starts !== undefined) {
      const ok = Array.isArray(b.starts) ? b.starts.filter((p) => Array.isArray(p) && p.length === 2 && p.every(isNum)).slice(0, 100) : [];
      if (ok.length) b.starts = ok.map(([x, y]) => [x, y] as [number, number]);
      else delete b.starts;
    }
    // (a graph's curves' own lines: a thickness of 1 to 3, dashed or dotted)
    if (b.looks !== undefined)
      b.looks = Array.isArray(b.looks)
        ? b.looks.map((l) => {
            if (!l || typeof l !== 'object') return null;
            const out = { ...(WIDTHS.includes(l.width!) ? { width: l.width } : {}), ...(l.dash === true || l.dash === 'dot' ? { dash: l.dash } : {}) };
            return Object.keys(out).length ? out : null;
          })
        : undefined;
    // (dashed or dotted, else solid; a line's marks, those there are)
    if (s.dash !== undefined && s.dash !== true && s.dash !== 'dot') delete s.dash;
    // (a group is a name, as an id is)
    if (s.group !== undefined && (typeof s.group !== 'string' || !s.group)) delete s.group;
    if ('sides' in s && s.sides !== undefined && (s.k !== 'polygon' || !Number.isInteger(s.sides) || (s.sides as number) < 3 || (s.sides as number) > 12)) delete (s as BoxShape).sides;
    // (a free polygon's corners: three or more, each a point)
    if (isBox(s as Shape) && (s as BoxShape).pts !== undefined) {
      const b = s as BoxShape, ok = s.k === 'polygon' && Array.isArray(b.pts) ? b.pts.filter(isPt).map((p) => ({ x: p.x, y: p.y })) : [];
      if (ok.length >= 3) b.pts = ok;
      else delete b.pts;
    }
    // (an arc's angles are numbers of degrees, and it's a pie slice or it isn't)
    if (isBox(s as Shape)) {
      const a = s as BoxShape;
      for (const key of ['from', 'to'] as const) if (a[key] !== undefined && (a.k !== 'arc' || !isNum(a[key]))) delete a[key];
      if (a.pie !== undefined && (a.k !== 'arc' || a.pie !== true)) delete a.pie;
      // (a box's round corners, a spiral's turns, a point's sign)
      if (a.round !== undefined && (a.k !== 'rect' || a.round !== true)) delete a.round;
      if (a.turns !== undefined && (a.k !== 'spiral' || !Number.isInteger(a.turns) || a.turns < 1 || a.turns > 12)) delete a.turns;
      if (a.sym !== undefined && (a.k !== 'point' || !(POINT_SYMS as unknown[]).includes(a.sym))) delete a.sym;
    }
    // (turned by a number of degrees, or not at all)
    if ('rot' in s && s.rot !== undefined && (!isNum(s.rot) || !s.rot || s.k === 'plot')) delete (s as BoxShape).rot;
    if (s.k === 'line') {
      const l = s as LineShape, ok = (v: unknown, none: boolean) => (END_MARKS as unknown[]).includes(v) || (none && v === 'none');
      if (l.tail !== undefined && !ok(l.tail, true)) delete l.tail;
      if (l.tip !== undefined && !ok(l.tip, true)) delete l.tip;
      if (l.mid !== undefined && !ok(l.mid, false)) delete l.mid;
      if (l.bends !== undefined && !ok(l.bends, false)) delete l.bends;
      if (l.form !== undefined && !(LINE_FORMS as unknown[]).includes(l.form)) delete l.form;
      // (its bend points: those that are points, and none at all rather than an empty list)
      if (l.smooth !== undefined && l.smooth !== true) delete l.smooth;
      if (l.via !== undefined) {
        const via = Array.isArray(l.via) ? l.via.filter(isPt).map((p) => ({ x: p.x, y: p.y })) : [];
        if (via.length) l.via = via;
        else delete l.via;
      }
    }
    return true;
  });
}

/** A note put right (see above), in place. */
export function mendDoc(doc: Doc): Doc {
  const seen = new Set<Id>(), shapes = new Set<Id>();
  const own = (x: { id: Id }) => {
    if (typeof x.id !== 'string' || seen.has(x.id)) x.id = uid();
    seen.add(x.id);
  };
  const good = (i: Item) => !!i && typeof i === 'object' && (i.t === 'c' ? typeof i.ch === 'string' : i.t === 'm');
  doc.blocks = (doc.blocks as Block[]).filter((b) => b && typeof b === 'object');
  for (const b of doc.blocks) {
    own(b);
    if (!KINDS.includes(b.kind)) b.kind = 'p';
    if (!Array.isArray(b.items)) b.items = [];
    if (!b.items.every(good)) b.items = b.items.filter(good);
    for (const i of b.items) {
      own(i);
      if (i.t === 'm') i.root = mendRow(i.root);
    }
    // (an image's address, or a file's beside the note, as a markdown import's figs/one.png, which
    // is kept but not loaded: see linked.svelte.ts; nothing else, as javascript:)
    if (b.src !== undefined && !(isImageSrc(b.src) || (typeof b.src === 'string' && !/^[a-z][\w+.-]*:/i.test(b.src)))) delete b.src;
    if (b.shapes) b.shapes = mendShapes(b.shapes, shapes);
  }
  if (!doc.blocks.length) doc.blocks.push(block());
  const ids = (l: unknown) => Array.isArray(l) && l.every((x) => typeof x === 'string');
  doc.arrows = (Array.isArray(doc.arrows) ? doc.arrows : []).filter((a: Arrow) => a && ids(a.from) && ids(a.to));
  doc.marks = (Array.isArray(doc.marks) ? doc.marks : []).filter((m: Mark) => m && ids(m.at));
  for (const d of [...doc.arrows, ...doc.marks]) {
    own(d);
    mendInk(d);
    if (typeof d.label !== 'string') d.label = '';
  }
  if (doc.ink) doc.ink = mendShapes(doc.ink, shapes);
  return doc;
}
