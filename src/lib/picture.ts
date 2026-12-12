// A formula or a diagram as a picture of its own, as it looks on the page: an SVG (its fonts in
// it, so it shows the same anywhere), a PNG at twice the size, or a PDF of its own size (the
// picture at four times the size in it), on the page's background, for a slide, a message or a
// document. html-to-image draws it (as for a PDF), loaded when used.

import type { Editor } from './editor.svelte';
import { baseName, saveBlobFile } from './files';

/** What's drawn only while editing: the selection's handles and frame, the caret. */
const LEAVE_OUT = ['handle', 'stalk', 'selbox', 'marquee', 'lasso', 'snapat', 'nx-caret'];

/** The colour behind an element: its own, or the nearest one behind it that isn't see-through. */
function backgroundOf(el: Element | null): string {
  for (; el; el = el.parentElement) {
    const c = getComputedStyle(el).backgroundColor;
    if (c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c)) return c;
  }
  return '#ffffff';
}

/** An element drawn as a picture. */
export async function pictureOf(el: Element, kind: 'svg' | 'png', pixelRatio = 2): Promise<Blob> {
  const { toSvg, toBlob, getFontEmbedCSS } = await import('html-to-image');
  const node = el as HTMLElement;
  const fontEmbedCSS = await getFontEmbedCSS(node);
  // (its size as laid out, as an inline formula has none of its own to measure; a formula with a
  // little room round it, as its letters can reach past its box)
  const r = el.getBoundingClientRect(), room = el instanceof SVGSVGElement ? 0 : 6;
  const o = {
    fontEmbedCSS,
    backgroundColor: backgroundOf(el),
    pixelRatio,
    width: Math.ceil(r.width) + room * 2,
    height: Math.ceil(r.height) + room * 2,
    style: { display: 'inline-block', margin: '0', padding: `${room}px`, boxSizing: 'border-box' },
    filter: (n: HTMLElement) => !(n.classList && LEAVE_OUT.some((c) => n.classList.contains(c))),
  };
  // (a diagram's shapes keep their colours only written on them, as for a PDF; its grid isn't drawn)
  const svg = el instanceof SVGSVGElement;
  const put = svg ? await (await import('./pdf')).inlineSvgStyles(el.parentElement!, () => {}) : () => {};
  if (svg) o.style = { ...o.style, backgroundImage: 'none' } as typeof o.style;
  try {
    if (kind === 'png') {
      const b = await toBlob(node, o);
      if (!b) throw new Error('nothing to draw');
      return b;
    }
    const url = await toSvg(node, o);
    return new Blob([decodeURIComponent(url.slice(url.indexOf(',') + 1))], { type: 'image/svg+xml' });
  } finally {
    put();
  }
}

/** An element as a PDF a page of its own size, the picture in it at four times the size (sharp in print). */
async function pdfOf(el: Element): Promise<Blob> {
  const png = await pictureOf(el, 'png', 4);
  const [{ jsPDF }, img] = await Promise.all([import('jspdf'), createImageBitmap(png)]);
  // (its size on the page, in points)
  const w = (img.width / 4) * 0.75, h = (img.height / 4) * 0.75;
  const pdf = new jsPDF({ unit: 'pt', format: [w, h], orientation: w > h ? 'landscape' : 'portrait', compress: true });
  pdf.addImage(new Uint8Array(await png.arrayBuffer()), 'PNG', 0, 0, w, h);
  return pdf.output('blob');
}

/** Where a formula (by its id) or a diagram (by its block's id) is drawn on the page: the part to picture. */
function elementOf(ed: Editor, id: string, what: 'formula' | 'diagram'): Element | null {
  const root = ed.page ?? document;
  if (what === 'diagram') return root.querySelector(`svg.canvas[data-nx="${id}"]`);
  const m = root.querySelector(`.math[data-nx="${id}"]`);
  // (a display formula is as wide as the page: only what's typeset)
  return m?.querySelector('.katex') ?? m;
}

/**
 * The formula the caret is in (out of it first, so the caret isn't in the picture), or a diagram,
 * copied as a PNG or saved as an SVG, a PNG or a PDF.
 */
export async function picture(ed: Editor, what: 'formula' | 'diagram', how: 'copy' | 'svg' | 'png' | 'pdf', id?: string) {
  const target = id ?? (what === 'formula' ? ed.mathItem?.id : ed.sketch.on?.kind === 'block' ? ed.sketch.on.id : undefined);
  if (!target) return ed.flash(what === 'formula' ? 'not in a formula' : 'not in a diagram');
  if (what === 'formula' && ed.mode === 'math') ed.exitMath(true);
  if (what === 'diagram') ed.sketch.sel = [];
  // (laid out again without the caret or the selection first)
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const el = elementOf(ed, target, what);
  if (!el) return ed.flash(`couldn't find the ${what}`);
  try {
    const b = how === 'pdf' ? await pdfOf(el) : await pictureOf(el, how === 'svg' ? 'svg' : 'png');
    if (how === 'copy') {
      await navigator.clipboard.write([new ClipboardItem({ [b.type]: b })]);
      return ed.flash(`${what} copied as a picture`);
    }
    const name = `${(ed.fileName || 'note').replace(/\.\w+$/, '')} ${what}`;
    const where = await saveBlobFile(name, b, how === 'svg' ? { ext: 'svg', label: 'SVG picture' } : how === 'pdf' ? { ext: 'pdf', label: 'PDF' } : { ext: 'png', label: 'PNG picture' });
    if (where) ed.flash(`saved ${baseName(where)}`);
  } catch (e) {
    ed.flash(`couldn't make the picture: ${e}`);
  }
}
