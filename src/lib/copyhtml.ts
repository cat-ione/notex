// What a copy gives the apps that read formatted text (Word, OneNote, an email): the lines as
// HTML, bold, italic, headings and lists kept, and the formulas as MathML, which Word and
// OneNote paste as equations of their own. (Plain-text apps get the text with $LaTeX$, as before.)

import katex from 'katex';
import { toLatex } from './math/latex';
import type { BlockKind, Item, MRow } from './model';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * A formula as MathML. (The LaTeX it's made from, which MathML can carry beside it, is left
 * out: an app that doesn't read MathML would show it as well.) One KaTeX can't read: its LaTeX.
 */
export function mathML(root: MRow, display = false): string {
  const tex = toLatex(root);
  const html = katex.renderToString(tex, { output: 'mathml', displayMode: display, throwOnError: false, strict: 'ignore' });
  const m = /<math[\s\S]*<\/math>/.exec(html);
  return m ? m[0].replace(/<annotation[\s\S]*?<\/annotation>/g, '') : esc(display ? `$$${tex}$$` : `$${tex}$`);
}

/** A run of text and formulas as HTML: its markdown's markers left out, its styles as tags. */
export function itemsHtml(items: Item[]): string {
  let out = '';
  let open: string[] = [];
  const tagsOf = (c: Item) => (c.t !== 'c' ? [] : [c.b && 'b', c.i && 'i', c.c && 'code', c.s && 's', c.u && 'u', c.h && 'mark', c.sup && 'sup', c.sub && 'sub'].filter((t): t is string => !!t));
  const close = () => {
    out += open.map((t) => `</${t}>`).reverse().join('');
    open = [];
  };
  for (const it of items) {
    if (it.t === 'c' && it.m) continue;
    const tags = tagsOf(it);
    if (tags.join() !== open.join()) {
      close();
      out += tags.map((t) => `<${t}>`).join('');
      open = tags;
    }
    out += it.t === 'm' ? mathML(it.root, it.display) : it.src ? `<img src="${esc(it.src)}" alt="">` : esc(it.ch);
  }
  close();
  return out;
}

/**
 * Lines copied as an HTML fragment: each a paragraph, a heading or a list item (items next to
 * each other in one list, a line going on in one after a <br>), a code line in <pre>.
 */
export function blocksHtml(lines: { kind: BlockKind; items: Item[]; more?: boolean }[]): string {
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  for (const { kind, items, more } of lines) {
    if (more && list) {
      out.push(out.pop()!.replace(/<\/li>$/, () => `<br>${itemsHtml(items)}</li>`));
      continue;
    }
    const want = kind === 'li' ? 'ul' : kind === 'ol' ? 'ol' : null;
    if (list && want !== list) out.push(`</${list}>`), (list = null);
    if (want && !list) out.push(`<${want}>`), (list = want);
    const body = itemsHtml(items);
    if (want) out.push(`<li>${body}</li>`);
    else if (kind === 'h1' || kind === 'h2' || kind === 'h3') out.push(`<${kind}>${body}</${kind}>`);
    else if (kind === 'code') out.push(`<pre>${esc(items.map((i) => (i.t === 'c' ? i.ch : `$${toLatex(i.root)}$`)).join(''))}</pre>`);
    else if (kind !== 'fence') out.push(`<p>${body}</p>`);
  }
  if (list) out.push(`</${list}>`);
  return out.join('');
}
