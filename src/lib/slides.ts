// Lecture slides to write on: a PDF's pages, each a diagram with the page as its picture behind
// (see NotePane.svelte), so the pen, the highlighter, shapes and text all draw on it, with a line
// after each for notes. Read by pdf.js, loaded only when a PDF is opened.

import { block, type Block, type Doc } from './model';

/** A page as a picture: a JPEG's data URL, and the page's size (points). */
export type Page = { src: string; w: number; h: number };

/** How wide a page is drawn, in pixels (sharp enough to zoom into a little; not too big to keep). */
const PX = 1400;

/** A PDF's pages as pictures, one by one (`each`: how many are done, of how many). */
export async function pdfPages(data: ArrayBuffer, each?: (done: number, count: number) => void): Promise<Page[]> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
  const pages: Page[] = [];
  try {
    for (let k = 1; k <= doc.numPages; k++) {
      const page = await doc.getPage(k);
      const size = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: PX / size.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const c = canvas.getContext('2d')!;
      // (white behind: a page's own background is often none, and a JPEG has no see-through)
      c.fillStyle = '#fff';
      c.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: c, viewport: vp }).promise;
      pages.push({ src: canvas.toDataURL('image/jpeg', 0.85), w: size.width, h: size.height });
      page.cleanup();
      each?.(k, doc.numPages);
    }
  } finally {
    await doc.destroy();
  }
  return pages;
}

/** A diagram's width for a slide (a page as wide as the text, as a diagram is). */
export const SLIDE_W = 720;

/** The pages as blocks to write in: each a diagram (the page behind it), then a line for notes. */
export function slideBlocks(pages: Page[]): Block[] {
  return pages.flatMap((p) => [Object.assign(block([], 'diagram'), { w: SLIDE_W, h: Math.round((SLIDE_W * p.h) / p.w), shapes: [], src: p.src }), block()]);
}

/** A note of the slides alone. */
export const slidesDoc = (pages: Page[]): Doc => ({ blocks: slideBlocks(pages), arrows: [], marks: [] });
