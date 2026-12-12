// A 3D graph as a web page of its own: its surfaces, lines and points as they are in notex (each
// patch's corners in the -1..1 box, its colour), and a small viewer that turns it as the pointer
// drags and zooms it as the wheel turns, drawing it on a canvas back to front. One file, nothing
// fetched: it opens anywhere, offline, to show a graph to someone who hasn't notex.

import { solidOf, type PlotSpec, type View } from './plot';
import { scaleRgb } from './colorscale';
import { escapeHtml } from '../escape';

/** What the page is made from: the graph read, its title, each function's colour (0–255 each), how see-through it is, coloured by height or not, how it's turned. */
export type GraphPage = { title: string; rgb: (i: number) => number[]; opacity: number; heat: boolean; view: View };

/** The viewer: G is the graph (see graphHtml). (Plain script, as the page has nothing else to load.) */
const VIEWER = `
const cv = document.getElementById('g'), cx = cv.getContext('2d');
let az = G.view[0], el = G.view[1], zoom = 1;
const L = (() => { const l = [-0.5, 0.6, 0.8], n = Math.hypot(...l); return l.map((v) => v / n); })();
const normal = (p) => {
  let nx = 0, ny = 0, nz = 0;
  for (let c = 0; c < p.length; c += 3) {
    const d = (c + 3) % p.length;
    nx += (p[c + 1] - p[d + 1]) * (p[c + 2] + p[d + 2]);
    ny += (p[c + 2] - p[d + 2]) * (p[c] + p[d]);
    nz += (p[c] - p[d]) * (p[c + 1] + p[d + 1]);
  }
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
};
G.surf.forEach((s) => s.push(normal(s[1])));
function draw() {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr)) cv.width = Math.round(w * dpr);
  if (cv.height !== Math.round(h * dpr)) cv.height = Math.round(h * dpr);
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cx.clearRect(0, 0, w, h);
  const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), ce = Math.cos(e), se = Math.sin(e);
  const k = (Math.min(w, h) / 3.6) * zoom, ox = w / 2, oy = h / 2;
  const at = (x, y, z) => { const across = x * ca - y * sa, away = x * sa + y * ca; return [ox + across * k, oy - (z * ce + away * se) * k, -away * ce + z * se]; };
  const [sx, sy, sz] = G.scale;
  // the box: its edges, then what's in it back to front, then its axes' names and ends
  cx.strokeStyle = 'rgba(0,0,0,0.18)';
  cx.lineWidth = 1;
  for (const [p, q] of [[[-1, -1, -1], [1, -1, -1]], [[-1, 1, -1], [1, 1, -1]], [[-1, -1, 1], [1, -1, 1]], [[-1, 1, 1], [1, 1, 1]], [[-1, -1, -1], [-1, 1, -1]], [[1, -1, -1], [1, 1, -1]], [[-1, -1, 1], [-1, 1, 1]], [[1, -1, 1], [1, 1, 1]], [[-1, -1, -1], [-1, -1, 1]], [[1, -1, -1], [1, -1, 1]], [[-1, 1, -1], [-1, 1, 1]], [[1, 1, -1], [1, 1, 1]]]) {
    const u = at(p[0] * sx, p[1] * sy, p[2] * sz), v = at(q[0] * sx, q[1] * sy, q[2] * sz);
    cx.beginPath(); cx.moveTo(u[0], u[1]); cx.lineTo(v[0], v[1]); cx.stroke();
  }
  const items = [];
  for (const [rgb, p, n] of G.surf) {
    const pts = [];
    let near = 0;
    for (let c = 0; c < p.length; c += 3) { const q = at(p[c], p[c + 1], p[c + 2]); pts.push(q); near += q[2]; }
    const vn = [n[0] * ca - n[1] * sa, n[2] * ce + (n[0] * sa + n[1] * ca) * se, -(n[0] * sa + n[1] * ca) * ce + n[2] * se];
    const lit = Math.min(1, Math.abs(vn[0] * L[0] + vn[1] * L[1] + vn[2] * L[2])), t = G.heat ? 0.55 + 0.45 * lit : 0.25 + 0.75 * lit;
    items.push({ near: near / pts.length, pts, fill: 'rgb(' + rgb.map((v) => Math.round(v * t)).join(',') + ')' });
  }
  for (const [rgb, p, wd] of G.lines) {
    const u = at(p[0], p[1], p[2]), v = at(p[3], p[4], p[5]);
    items.push({ near: (u[2] + v[2]) / 2 + 0.002, line: [u, v], stroke: 'rgb(' + rgb.join(',') + ')', wd });
  }
  for (const [rgb, p] of G.dots) { const u = at(p[0], p[1], p[2]); items.push({ near: u[2] + 0.004, dot: u, fill: 'rgb(' + rgb.join(',') + ')' }); }
  items.sort((p, q) => p.near - q.near);
  cx.lineJoin = 'round';
  cx.lineCap = 'round';
  for (const it of items) {
    cx.beginPath();
    if (it.line) {
      cx.globalAlpha = 1; cx.moveTo(it.line[0][0], it.line[0][1]); cx.lineTo(it.line[1][0], it.line[1][1]);
      cx.strokeStyle = it.stroke; cx.lineWidth = it.wd; cx.stroke();
    } else if (it.dot) {
      cx.globalAlpha = 1; cx.arc(it.dot[0], it.dot[1], 3.5, 0, 2 * Math.PI); cx.fillStyle = it.fill; cx.fill();
    } else {
      cx.globalAlpha = G.opacity;
      it.pts.forEach((q, j) => (j ? cx.lineTo(q[0], q[1]) : cx.moveTo(q[0], q[1])));
      cx.closePath(); cx.fillStyle = it.fill; cx.fill();
      cx.strokeStyle = it.fill; cx.lineWidth = 0.6; cx.stroke();
    }
  }
  cx.globalAlpha = 1;
  cx.fillStyle = '#555';
  cx.font = 'italic 14px Georgia, serif';
  cx.textAlign = 'center';
  const name = (s, x, y, z) => { const q = at(x, y, z); cx.fillText(s, q[0], q[1]); };
  name('x', 0, -sy * 1.25, -sz);
  name('y', sx * 1.25, 0, -sz);
  name('z', -sx * 1.12, -sy * 1.12, 0);
  cx.font = '11px system-ui, sans-serif';
  cx.fillStyle = '#888';
  const num = (v) => String(+v.toPrecision(3));
  name(num(G.ranges[0][0]), -sx, -sy * 1.12, -sz); name(num(G.ranges[0][1]), sx, -sy * 1.12, -sz);
  name(num(G.ranges[1][0]), sx * 1.12, -sy, -sz); name(num(G.ranges[1][1]), sx * 1.12, sy, -sz);
  name(num(G.ranges[2][0]), -sx * 1.12, -sy * 1.12, -sz); name(num(G.ranges[2][1]), -sx * 1.12, -sy * 1.12, sz);
}
let drag = null;
cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, az, el }; cv.setPointerCapture(e.pointerId); });
cv.addEventListener('pointermove', (e) => {
  if (!drag) return;
  az = drag.az + (e.clientX - drag.x) / 2;
  el = Math.max(-90, Math.min(90, drag.el + (e.clientY - drag.y) / 2));
  requestAnimationFrame(draw);
});
cv.addEventListener('pointerup', () => (drag = null));
cv.addEventListener('wheel', (e) => { e.preventDefault(); zoom = Math.max(0.2, Math.min(8, zoom * Math.exp(-e.deltaY * 0.002))); requestAnimationFrame(draw); }, { passive: false });
cv.addEventListener('dblclick', () => { az = G.view[0]; el = G.view[1]; zoom = 1; draw(); });
addEventListener('resize', draw);
draw();
`;

/** A 3D graph as a web page of its own (see the top of this file): its title, the graph turning in it. */
export function graphHtml(spec: PlotSpec, o: GraphPage): string {
  const solid = solidOf(spec, 48);
  const { patches, units, from, scale } = solid;
  const r = (v: number) => Math.round(v * 1000) / 1000;
  const surf: [number[], number[]][] = [], lines: [number[], number[], number][] = [], dots: [number[], number[]][] = [];
  patches.forEach((q, k) => {
    const p: number[] = [];
    let z = 0;
    for (let c = from[k]; c < from[k + 1]; c++) p.push(r(units[c * 3]), r(units[c * 3 + 1]), r(units[c * 3 + 2])), (z += units[c * 3 + 2]);
    const rgb = q.i < 0 ? [90, 90, 90] : o.rgb(q.i).map(Math.round);
    if (q.dot) dots.push([rgb, p]);
    else if (q.line) lines.push([rgb, p, q.thin ? 1 : 2]);
    // (coloured by height: the colour of its middle's height)
    else surf.push([o.heat ? scaleRgb((z / (from[k + 1] - from[k]) / (scale[2] || 1) + 1) / 2) : rgb, p]);
  });
  const ranges = solid.ranges.map(([a, b]) => [+a.toPrecision(4), +b.toPrecision(4)]);
  // (as script: nothing in it can end the script early)
  const data = JSON.stringify({ surf, lines, dots, scale: scale.map(r), ranges, opacity: Math.max(0.05, Math.min(1, o.opacity)), heat: o.heat, view: o.view }).replace(/</g, '\\u003c');
  const title = escapeHtml(o.title || 'graph');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  html, body { margin: 0; height: 100%; background: #fff; font-family: system-ui, sans-serif; color: #222; }
  body { display: flex; flex-direction: column; }
  h1 { margin: 14px 18px 0; font: 600 16px system-ui, sans-serif; white-space: pre-line; }
  p { margin: 4px 18px 0; font-size: 12px; color: #777; }
  canvas { flex: 1; width: 100%; min-height: 0; touch-action: none; cursor: grab; }
</style>
</head>
<body>
<h1>${title}</h1>
<p>drag to turn it, scroll to zoom, double-click to start again</p>
<canvas id="g"></canvas>
<script>
const G = ${data};
${VIEWER}
</script>
</body>
</html>
`;
}
