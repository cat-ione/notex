// A commutative diagram's arrows that KaTeX can't draw in a cell, on the page: diagonal, bent,
// longer than a step, two between the same objects, and loops. KaTeX draws the diagram as an
// array, so each is drawn over it, from the edge of one object to the other's (cdLatex marks the
// objects with data-nxcd, and puts the arrow's label in its cell with data-nxfrom and data-nxto
// saying which objects it joins, and how it's drawn; a loop's label says its object, nxloop).

/** One stroke over a formula, as SVG path data: dashed, or faint (an arrow drawn while its diagram is edited). */
export type CdPath = { d: string; dash?: boolean; faint?: boolean };
/** Where arrows are drawn over a formula, and the lines' width, in px from the formula's corner. */
export type CdLines = { paths: CdPath[]; width: number };

type Pt = { x: number; y: number };
const add = (a: Pt, b: Pt, k = 1): Pt => ({ x: a.x + b.x * k, y: a.y + b.y * k });
const unit = (a: Pt, b: Pt): Pt => {
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
};
/** `u` turned by `deg` towards its left (as the page is drawn, y down). */
const turn = (u: Pt, deg: number): Pt => {
  const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  return { x: u.x * c + u.y * s, y: u.y * c - u.x * s };
};
const left = (u: Pt): Pt => ({ x: u.y, y: -u.x });
const f = (n: number) => n.toFixed(1);
const poly = (ps: Pt[]) => ps.map((p, i) => `${i ? 'L' : 'M'}${f(p.x)} ${f(p.y)}`).join('');
/** A cubic Bézier's points, `n` steps. */
const cubic = (a: Pt, b: Pt, c: Pt, d: Pt, n = 24): Pt[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, s = 1 - t;
    return { x: s * s * s * a.x + 3 * s * s * t * b.x + 3 * s * t * t * c.x + t * t * t * d.x, y: s * s * s * a.y + 3 * s * s * t * b.y + 3 * s * t * t * c.y + t * t * t * d.y };
  });
/** A line moved `by` to its left, point by point. */
const beside = (ps: Pt[], by: number): Pt[] =>
  ps.map((p, i) => {
    const u = unit(ps[Math.max(0, i - 1)], ps[Math.min(ps.length - 1, i + 1)]);
    return add(p, left(u), by);
  });

/**
 * The arrows of the diagrams in formula `root` (its element on the page), each with its head and
 * its style; their labels are moved beside them, at the left of where they go (as tikz-cd puts
 * them), or the side the diagram says.
 */
export function cdDiagonals(root: HTMLElement): CdLines {
  const at = root.getBoundingClientRect();
  // (the page may be scaled: the lines are drawn in the formula's own pixels)
  const k = at.width ? root.offsetWidth / at.width : 1;
  const fs = parseFloat(getComputedStyle(root).fontSize) || 16;
  const gap = 0.2 * fs, head = 0.32 * fs, wing = 0.18 * fs, apart = 0.2 * fs;
  const box = (r: DOMRect) => ({ x: (r.left + r.width / 2 - at.left) * k, y: (r.top + r.height / 2 - at.top) * k, w: (r.width / 2) * k, h: (r.height / 2) * k });
  type Box = ReturnType<typeof box>;
  // (how far along from a box's centre towards a point the line leaves the box, with a gap)
  const leaves = (b: Box, dx: number, dy: number) => Math.min(dx ? (b.w + gap) / Math.abs(dx) : Infinity, dy ? (b.h + gap) / Math.abs(dy) : Infinity);
  const edge = (b: Box, u: Pt) => add(b, u, leaves(b, u.x, u.y));
  const paths: CdPath[] = [];
  /** The label `el` put with its middle `off` from `p` towards `n` (a unit vector), clear of the line. */
  const place = (el: HTMLElement, p: Pt, n: Pt) => {
    el.style.position = 'relative';
    el.style.left = el.style.top = '';
    const l = box(el.getBoundingClientRect());
    const off = Math.abs(n.x) * l.w + Math.abs(n.y) * l.h + gap / 2;
    el.style.left = `${f(p.x + n.x * off - l.x)}px`;
    el.style.top = `${f(p.y + n.y * off - l.y)}px`;
  };
  /** A line's strokes, as its style has them: its line (two for a double one), its head, its tail. */
  const stroke = (ps: Pt[], style: string, dash: boolean, faint: boolean) => {
    const end = ps.at(-1)!, start = ps[0];
    const tip = unit(ps.at(-2)!, end), back = unit(ps[1], start);
    const double = /^(Rightarrow|Leftrightarrow|equal)$/.test(style);
    const arrowHead = (p: Pt, u: Pt, w = double ? wing * 1.6 : wing) => {
      const b = add(p, u, -head * (double ? 1.1 : 1)), n = left(u);
      return poly([add(b, n, w), p, add(b, n, -w)]);
    };
    let line = double ? poly(beside(ps, apart / 2)) + poly(beside(ps, -apart / 2)) : poly(ps);
    let marks = '';
    if (style !== 'equal') marks += arrowHead(end, tip);
    if (style === 'two heads') marks += arrowHead(add(end, tip, -head * 0.8), tip);
    if (/leftrightarrow/i.test(style)) marks += arrowHead(start, back);
    if (style === 'maps to') marks += poly([add(start, left(back), wing), add(start, left(back), -wing)]);
    if (style === 'hook') {
      // (a half circle at its start, curling over to its left)
      const r = wing * 0.9, n = left(unit(start, ps[1])), o = add(start, n, 2 * r);
      marks += `M${f(start.x)} ${f(start.y)}C${f(start.x + back.x * r * 1.33)} ${f(start.y + back.y * r * 1.33)} ${f(o.x + back.x * r * 1.33)} ${f(o.y + back.y * r * 1.33)} ${f(o.x)} ${f(o.y)}`;
    }
    if (dash) {
      paths.push({ d: line, dash: true, ...(faint ? { faint } : {}) });
      line = '';
    }
    if (line + marks) paths.push({ d: line + marks, ...(faint ? { faint } : {}) });
  };
  for (const label of root.querySelectorAll<HTMLElement>('[data-nxfrom]')) {
    const ds = label.dataset;
    const a = root.querySelector(`[data-nxcd="${ds.nxfrom}"]`), b = root.querySelector(`[data-nxcd="${ds.nxto}"]`);
    if (!a || !b) continue;
    const p = box(a.getBoundingClientRect()), q = box(b.getBoundingClientRect());
    const bend = +(ds.nxbend ?? 0), shift = +(ds.nxshift ?? 0) * (apart * 1.6), side = +(ds.nxside ?? 1);
    const faint = ds.nxghost === '1', u = unit(p, q);
    let ps: Pt[];
    if (bend) {
      // bent: leaving at `bend` degrees to the left of the straight line, coming in the same, as TikZ's bend left
      const out = turn(u, bend), into = turn({ x: -u.x, y: -u.y }, -bend);
      const s = edge(p, out), e = edge(q, into), len = Math.hypot(e.x - s.x, e.y - s.y);
      if (len < gap) continue;
      ps = cubic(s, add(s, out, len * 0.3915), add(e, into, len * 0.3915), e);
    } else {
      const dx = q.x - p.x, dy = q.y - p.y, t1 = leaves(p, dx, dy), t2 = leaves(q, dx, dy);
      // (objects so close their boxes meet: no room for an arrow)
      if (t1 + t2 >= 1) continue;
      const n = left(u);
      ps = [add({ x: p.x + dx * t1, y: p.y + dy * t1 }, n, shift), add({ x: q.x - dx * t2, y: q.y - dy * t2 }, n, shift)];
    }
    stroke(ps, ds.nxstyle ?? '', ds.nxdash === '1', faint);
    if (faint) continue;
    // the label: off the line's middle, at the left of where it goes (or its other side)
    const mid = ps[Math.floor(ps.length / 2)], du = ps.length > 2 ? unit(ps[Math.floor(ps.length / 2) - 1], ps[Math.floor(ps.length / 2) + 1]) : u;
    const n = left(du);
    place(label, ps.length > 2 ? mid : { x: (ps[0].x + ps[1].x) / 2, y: (ps[0].y + ps[1].y) / 2 }, { x: n.x * side, y: n.y * side });
  }
  // loops: from the object's edge and back, on its side
  const SIDE: Record<string, Pt> = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
  for (const label of root.querySelectorAll<HTMLElement>('[data-nxloop]')) {
    const ds = label.dataset, a = root.querySelector(`[data-nxcd="${ds.nxloop}"]`);
    if (!a) continue;
    const p = box(a.getBoundingClientRect()), v = SIDE[ds.nxside ?? 'up'] ?? SIDE.up, reach = 1.5 * fs;
    // (clockwise: out at its left, back at its right, as seen from the object)
    let [o1, o2] = [turn(v, 25), turn(v, -25)];
    if (ds.nxacw === '1') [o1, o2] = [o2, o1];
    const s = edge(p, o1), e = edge(p, o2);
    const ps = cubic(s, add(s, turn(v, ds.nxacw === '1' ? -40 : 40), reach), add(e, turn(v, ds.nxacw === '1' ? 40 : -40), reach), e);
    stroke(ps, '', ds.nxdash === '1', false);
    place(label, ps[Math.floor(ps.length / 2)], v);
  }
  return { paths, width: Math.max(1, 0.06 * fs) };
}
