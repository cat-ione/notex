// What a copy gives the apps that read formatted text (Word, OneNote, an email): the lines as
// HTML, bold, italic, headings and lists kept, and the formulas as MathML, which Word and
// OneNote paste as equations of their own. (Plain-text apps get the text with $LaTeX$, as before.)

import katex from 'katex';
import { escapeHtml as esc } from './escape';
import { toLatex } from './math/latex';
import { TEXT_SIZE_EM, type BlockKind, type Item, type MRow } from './model';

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
/** The inks as the light theme has them (a document elsewhere is on white). */
const INKS: Record<string, string> = { red: '#c92a2a', green: '#2b8a3e', blue: '#1971c2', purple: '#862e9c' };
/** A text colour as a colour for a document elsewhere: an ink's, or #rrggbb as it is. */
const wordColour = (k: string) => INKS[k] ?? (/^#[0-9a-f]{6}$/.test(k) ? k : '');

export function itemsHtml(items: Item[]): string {
  let out = '';
  let open: string[] = [];
  // (a colour as a span round the rest; a highlight's colour on its <mark>)
  const tagsOf = (c: Item) =>
    c.t !== 'c'
      ? []
      : [
          c.k && wordColour(c.k) && `span style="color: ${wordColour(c.k)}"`,
          c.ff && `span style="font-family: ${{ serif: 'Georgia, serif', sans: 'Calibri, Arial, sans-serif', mono: 'Consolas, monospace' }[c.ff]}"`,
          c.fz && `span style="font-size: ${TEXT_SIZE_EM[c.fz]}em"`,
          c.b && 'b', c.i && 'i', c.c && 'code', c.s && 's', c.u && 'u',
          c.h && (c.hk && wordColour(c.hk) ? `mark style="background: ${wordColour(c.hk)}"` : 'mark'),
          c.sup && 'sup', c.sub && 'sub',
        ].filter((t): t is string => !!t);
  const close = () => {
    out += open.map((t) => `</${t.split(' ')[0]}>`).reverse().join('');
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
 * A line to copy: what it is, and its text (a table's row: its `cells`, `aligns` a column each,
 * `looks` each cell's merge and shading; `src`: a picture, its text the caption; `rtl`: it runs
 * right to left).
 */
export type HtmlLine = { kind: BlockKind; items: Item[]; more?: boolean; indent?: number; check?: boolean; src?: string; head?: boolean; cells?: Item[][]; aligns?: ('left' | 'center' | 'right' | null)[]; looks?: CellHtml[]; rtl?: boolean };
/** A table cell as copied: how many columns and rows it takes, whether another's merge takes it in (it isn't copied then), its shading. */
export type CellHtml = { span: number; down: number; covered: boolean; bg?: string };

/**
 * Lines copied as an HTML fragment: each a paragraph, a heading or a list item (items next to
 * each other in one list, deeper ones in a list inside the item above, a line going on in one
 * after a <br>, a box to tick as ☐ or ☑), a code line in <pre>, rows next to each other in one
 * table, a picture with its caption under it.
 */
export function blocksHtml(lines: HtmlLine[]): string {
  let out = '', table = false, aligns: HtmlLine['aligns'] = [];
  /** The lists open here, each inside the last one's open item. */
  const lists: { tag: 'ul' | 'ol'; depth: number }[] = [];
  const endList = () => void (out += `</li></${lists.pop()!.tag}>`);
  for (const l of lines) {
    const { kind, items } = l, depth = l.indent ?? 0, dir = l.rtl ? ' dir="rtl"' : '';
    if (table && kind !== 'tr') (out += '</table>'), (table = false);
    if (l.more && lists.length) {
      while (lists.length > 1 && lists.at(-1)!.depth > depth) endList();
      out += `<br>${itemsHtml(items)}`;
      continue;
    }
    if (kind === 'li' || kind === 'ol') {
      const tag = kind === 'li' ? 'ul' : 'ol';
      while (lists.length && (lists.at(-1)!.depth > depth || (lists.at(-1)!.depth === depth && lists.at(-1)!.tag !== tag))) endList();
      if (lists.at(-1)?.depth === depth) out += '</li>';
      else (out += `<${tag}>`), lists.push({ tag, depth });
      out += `<li${dir}>${l.check === undefined ? '' : l.check ? '☑ ' : '☐ '}${itemsHtml(items)}`;
      continue;
    }
    while (lists.length) endList();
    if (kind === 'tr') {
      if (table && l.head) (out += '</table>'), (table = false);
      if (!table) (out += '<table border="1" style="border-collapse: collapse">'), (table = true), (aligns = l.aligns ?? []);
      const cell = l.head ? 'th' : 'td';
      // (merged cells as one, the places they take in left out, as Word has them)
      const td = (c: Item[], k: number) => {
        const look = l.looks?.[k];
        if (look?.covered) return '';
        const style = [aligns?.[k] ? `text-align: ${aligns[k]}` : '', look?.bg ? `background-color: ${look.bg}` : ''].filter(Boolean).join('; ');
        const attrs = (look && look.span > 1 ? ` colspan="${look.span}"` : '') + (look && look.down > 1 ? ` rowspan="${look.down}"` : '') + (style ? ` style="${style}"` : '');
        return `<${cell}${attrs}>${itemsHtml(c)}</${cell}>`;
      };
      out += `<tr>${(l.cells ?? [items]).map(td).join('')}</tr>`;
    } else if (kind === 'h1' || kind === 'h2' || kind === 'h3') out += `<${kind}${dir}>${itemsHtml(items)}</${kind}>`;
    else if (kind === 'code') out += `<pre>${esc(items.map((i) => (i.t === 'c' ? i.ch : `$${toLatex(i.root)}$`)).join(''))}</pre>`;
    else if (kind === 'img' && l.src) out += `<p><img src="${esc(l.src)}" alt=""></p>${items.length ? `<p>${itemsHtml(items)}</p>` : ''}`;
    else if (kind !== 'fence') out += `<p${dir}>${itemsHtml(items)}</p>`;
  }
  if (table) out += '</table>';
  while (lists.length) endList();
  return out;
}
