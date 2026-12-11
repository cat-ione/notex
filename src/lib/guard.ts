// The page checked against the note in the browser tests (`?guard`, which the tests' `open`
// adds): a little after each layout, each block's characters on the page, in order, with their
// text and styles, as the note has them. A difference is thrown as an error, which fails the test.
// It's there for how the page learns what changed (a changed character is a new object, see
// spliceItems in model.ts): a change it wasn't told of shows as a difference.

import { tick } from 'svelte';
import { PageLayout } from './editor/layout.svelte';
import type { Editor } from './editor.svelte';
import type { Char } from './model';
import { colourClass, highlightClass } from './textcolour';

export function guard() {
  const layout = PageLayout.prototype.layout;
  const waiting = new Map<Editor, ReturnType<typeof setTimeout>>();
  let told = false;
  PageLayout.prototype.layout = function (this: PageLayout, ...a: Parameters<typeof layout>) {
    const r = layout.apply(this, a);
    // (the editor the layout is for: a private field, reached here only)
    const ed = (this as unknown as { ed: Editor }).ed;
    clearTimeout(waiting.get(ed));
    waiting.set(ed, setTimeout(() => void check(ed), 60));
    return r;
  };
  async function check(ed: Editor) {
    waiting.delete(ed);
    await tick();
    if (!differs(ed)) return;
    // (once more after what's pending: only a difference that lasts)
    await new Promise((r) => setTimeout(r, 100));
    await tick();
    const d = differs(ed);
    if (d && !told) {
      told = true;
      setTimeout(() => {
        throw new Error(`the page differs from the note: ${d}`);
      });
    }
  }
}

/** How the page differs from the note (the first difference), or null if it doesn't. */
export function differs(ed: Editor): string | null {
  const page = ed.page;
  if (!page?.isConnected) return null;
  for (const blk of ed.doc.blocks) {
    const el = page.querySelector(`[data-bid="${CSS.escape(blk.id)}"]`);
    if (!el) continue;
    const shown = [...el.querySelectorAll<HTMLElement>('.ch[data-nx]')].filter((c) => !c.parentElement?.closest('.math'));
    const want = blk.items.filter((i): i is Char => i.t === 'c');
    if (shown.length !== want.length) return `block ${blk.id} has ${shown.length} characters on the page and ${want.length} in the note`;
    for (let k = 0; k < want.length; k++) {
      const c = want[k], e = shown[k];
      const at = `block ${blk.id}, character ${k} (“${c.ch}”)`;
      if (e.dataset.nx !== c.id) return `${at} is ${e.dataset.nx} on the page and ${c.id} in the note`;
      if (!c.src && e.textContent !== c.ch) return `${at} shows “${e.textContent}”`;
      // (a marker shows as one, whatever else it is)
      const flags: [string, boolean][] = c.m
        ? [['mk', true]]
        : [['mk', false], ['b', !!c.b], ['i', !!c.i], ['s', !!c.s], ['hl', !!c.h], ['ln', !!c.l], ['fn', !!c.fn], ['u', !!c.u], ['sup', !!c.sup], ['sub', !c.sup && !!c.sub]];
      flags.push(['cn', !!c.cn], ['c', !!c.c]);
      if (c.k) flags.push([colourClass(c.k), true]);
      if (c.h && !c.m && c.hk) flags.push([highlightClass(c.hk), true]);
      for (const [name, on] of flags) if (e.classList.contains(name) !== on) return `${at} is ${on ? 'not ' : ''}“${name}” on the page`;
    }
  }
  return null;
}
