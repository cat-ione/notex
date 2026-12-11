// Text's colours on the page: a character's class says its colour (k-red, k-e8871e) and its
// highlight's (hk-green), and the rule for each colour is written into a stylesheet of its
// own the first time it's used. A class string per character is all the page sets up for
// it (see NotePane.svelte), so colours chosen freely cost no more than the inks.

import { TEXT_COLOURS } from './model';

/** Colours to choose from besides the inks: mid tones, which read on a dark page and on paper. */
export const MORE_COLOURS = ['#e8871e', '#c9a227', '#6fa832', '#14a3a3', '#3b82f6', '#6366f1', '#e0569b', '#a0703c', '#8a8a8a', '#111111'];
/** Highlights to choose from besides the inks: light, so the text over them reads. */
export const MORE_HIGHLIGHTS = ['#ffd54f', '#ffab40', '#b9f6ca', '#80deea', '#f8bbd0', '#d1c4e9'];

const named = (c: string) => (TEXT_COLOURS as readonly string[]).includes(c);
const written = new Set<string>();
let sheet: CSSStyleSheet | null = null;

/** Write the rule for a class into the page's stylesheet for colours (made when first needed). */
function rule(cls: string, css: string) {
  if (written.has(cls) || typeof document === 'undefined') return;
  written.add(cls);
  if (!sheet) {
    const el = document.createElement('style');
    el.id = 'nx-text-colours';
    document.head.append(el);
    sheet = el.sheet;
  }
  // (`html` before it: over the page's own rule for a highlight, whatever order they load in)
  sheet?.insertRule(`html .ch.${cls} { ${css} }`, sheet.cssRules.length);
}

/** The class a text colour gives a character (an ink's rule is the page's own). */
export function colourClass(k: string): string {
  if (named(k)) return `k-${k}`;
  if (!/^#[0-9a-f]{6}$/.test(k)) return '';
  const cls = `k-${k.slice(1)}`;
  rule(cls, `color: ${k};`);
  return cls;
}

/** The class a highlight's colour gives a highlighted character. */
export function highlightClass(hk: string): string {
  const c = named(hk) ? `var(--ink-${hk})` : /^#[0-9a-f]{6}$/.test(hk) ? hk : '';
  if (!c) return '';
  const cls = `hk-${hk.replace('#', '')}`;
  // (an ink as see-through as the usual highlight; a colour chosen as it is, a little see-through)
  rule(`hl.${cls}`, `background: color-mix(in srgb, ${c} ${named(hk) ? 32 : 70}%, transparent);`);
  return cls;
}

/** A colour as #rrggbb, from what's typed (#f80, f80, #FF8800…), or null if it isn't one. */
export function parseHex(s: string): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s.trim());
  if (!m) return null;
  const h = m[1].toLowerCase();
  return '#' + (h.length === 3 ? [...h].map((c) => c + c).join('') : h);
}
