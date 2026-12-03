// What a math command looks like, typeset small: beside its name in the palette, so ∫ and ∮,
// ℤ and 𝒵 can be told apart before picking one.

import katex from 'katex';

// Only the commands the editor itself writes: ids on nodes and its own classes. A note file
// from someone else can't bring links, styles or other HTML into the page.
export const trust = (c: { command: string; class?: string }) =>
  c.command === '\\htmlData' || (c.command === '\\htmlClass' && /^(nx-[\w-]+\s*)+$/.test(c.class ?? ''));

const cache = new Map<string, string>();

/** LaTeX typeset as HTML, kept for the next time (the palette asks for the same ones again as you type). */
export function previewHtml(tex: string): string {
  let html = cache.get(tex);
  if (html === undefined) {
    try {
      html = katex.renderToString(tex, { throwOnError: false, trust, strict: 'ignore', output: 'html' });
    } catch {
      html = '';
    }
    cache.set(tex, html);
  }
  return html;
}
