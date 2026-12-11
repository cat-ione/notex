// A commutative diagram's diagonal arrows on the page: KaTeX draws the diagram as an array, which
// has no arrows across its cells, so each diagonal is a line drawn over it, from the edge of one
// object to the other's (cdLatex marks the objects with data-nxcd, and puts the arrow's label in
// its cell with data-nxfrom and data-nxto saying which objects it joins).

/** Where diagonal arrows are drawn over a formula: each as SVG path data, and the lines' width, in px from the formula's corner. */
export type CdLines = { paths: string[]; width: number };

/**
 * The diagonal arrows of the diagrams in formula `root` (its element on the page), each with its
 * head; their labels are moved beside them, at the left of where they go (as tikz-cd puts them).
 */
export function cdDiagonals(root: HTMLElement): CdLines {
  const at = root.getBoundingClientRect();
  // (the page may be scaled: the lines are drawn in the formula's own pixels)
  const k = at.width ? root.offsetWidth / at.width : 1;
  const fs = parseFloat(getComputedStyle(root).fontSize) || 16;
  const gap = 0.2 * fs, head = 0.32 * fs, wing = 0.18 * fs;
  const box = (r: DOMRect) => ({ x: (r.left + r.width / 2 - at.left) * k, y: (r.top + r.height / 2 - at.top) * k, w: (r.width / 2) * k, h: (r.height / 2) * k });
  // (how far along from a box's centre towards a point the line leaves the box, with a gap)
  const leaves = (b: ReturnType<typeof box>, dx: number, dy: number) => Math.min(dx ? (b.w + gap) / Math.abs(dx) : Infinity, dy ? (b.h + gap) / Math.abs(dy) : Infinity);
  const paths: string[] = [];
  for (const label of root.querySelectorAll<HTMLElement>('[data-nxfrom]')) {
    const a = root.querySelector(`[data-nxcd="${label.dataset.nxfrom}"]`), b = root.querySelector(`[data-nxcd="${label.dataset.nxto}"]`);
    if (!a || !b) continue;
    const p = box(a.getBoundingClientRect()), q = box(b.getBoundingClientRect());
    const dx = q.x - p.x, dy = q.y - p.y, t1 = leaves(p, dx, dy), t2 = leaves(q, dx, dy);
    // (objects so close their boxes meet: no room for an arrow)
    if (t1 + t2 >= 1) continue;
    const sx = p.x + dx * t1, sy = p.y + dy * t1, ex = q.x - dx * t2, ey = q.y - dy * t2;
    const len = Math.hypot(ex - sx, ey - sy), ux = (ex - sx) / len, uy = (ey - sy) / len;
    const f = (n: number) => n.toFixed(1);
    paths.push(
      `M${f(sx)} ${f(sy)}L${f(ex)} ${f(ey)}` +
        `M${f(ex - ux * head - uy * wing)} ${f(ey - uy * head + ux * wing)}L${f(ex)} ${f(ey)}L${f(ex - ux * head + uy * wing)} ${f(ey - uy * head - ux * wing)}`,
    );
    // the label: off the line's middle, at the left of where it goes (up and right of one going down and right)
    label.style.position = 'relative';
    label.style.left = label.style.top = '';
    const l = box(label.getBoundingClientRect()), nx = uy, ny = -ux;
    const off = Math.abs(nx) * l.w + Math.abs(ny) * l.h + gap / 2;
    label.style.left = `${f((sx + ex) / 2 + nx * off - l.x)}px`;
    label.style.top = `${f((sy + ey) / 2 + ny * off - l.y)}px`;
  }
  return { paths, width: Math.max(1, 0.06 * fs) };
}
