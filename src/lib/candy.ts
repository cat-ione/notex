// The small touches of "animations: extra", where you wouldn't expect any: a letter typed rises
// into its place, pasted text comes in as a wave from left to right, the caret gives a small
// beat as you type and a pop when the mode changes, and a ticked box sends out one soft ring.
//
// It watches the page for what's added (a MutationObserver) rather than being told by the
// editor, so nothing in the editor knows about it, and it costs nothing at the other levels (it
// isn't running). A burst of many letters at once is a note opened or an undo: that's left
// alone. (Element.animate is made 1.6× longer at this level, see config.ts: the times here are
// before that.)

/** More letters than this added at once: not typing or a paste. */
const BURST = 400;
/** A paste's wave: this long between one letter and the next, and no longer than this in all. */
const WAVE_STEP = 6, WAVE_MOST = 360;

let layer: HTMLDivElement | null = null;

function overlay(): HTMLDivElement {
  if (layer?.isConnected) return layer;
  layer = document.createElement('div');
  layer.className = 'nx-candy';
  layer.setAttribute('aria-hidden', 'true');
  document.body.appendChild(layer);
  return layer;
}

/** One soft ring going out from a point and fading. */
export function ring(x: number, y: number, colour: string, size = 30) {
  const el = document.createElement('i');
  el.className = 'nx-ring';
  el.style.cssText = `left:${x}px;top:${y}px;width:${size}px;height:${size}px;border-color:${colour}`;
  overlay().appendChild(el);
  const a = el.animate(
    [
      { transform: 'translate(-50%, -50%) scale(0.4)', opacity: 0.55 },
      { transform: 'translate(-50%, -50%) scale(1)', opacity: 0 },
    ],
    { duration: 320, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' },
  );
  a.onfinish = a.oncancel = () => el.remove();
}

/** A letter rising a little into its place as it fades in. */
function rise(el: HTMLElement, delay: number) {
  // (an inline letter can't be moved by a transform: moved by `top`, which doesn't lay the
  // line out again)
  el.style.position = 'relative';
  const a = el.animate(
    [
      { top: '0.22em', opacity: 0 },
      { top: '0', opacity: 1 },
    ],
    { duration: 110, delay, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)', fill: 'backwards' },
  );
  a.onfinish = a.oncancel = () => el.style.removeProperty('position');
}

/** The caret squashed and back, about its middle: added onto its own transform, which is where it is. */
function squash(caret: Element | null, keys: Keyframe[], duration: number) {
  caret?.animate(keys, { duration, easing: 'ease-out', composite: 'add' });
}
/** The caret's small beat as a letter goes in. */
const beat = (caret: Element | null) => squash(caret, [{ transform: 'scaleY(1.14)' }, { transform: 'scaleY(1)' }], 140);

const isLetter = (n: Node): n is HTMLElement => n instanceof HTMLElement && n.classList.contains('ch') && !n.classList.contains('wall');

/** The touches on a page until the returned function is called. */
export function candy(page: HTMLElement): { stop: () => void; modeChanged: () => void } {
  const caret = () => page.querySelector(':scope > .caret');
  const watch = new MutationObserver((records) => {
    // (laid out for paper: nothing should move)
    if (document.documentElement.classList.contains('nx-print')) return;
    const added: HTMLElement[] = [], ticked: HTMLElement[] = [];
    for (const r of records) {
      if (r.type === 'attributes') {
        if (r.target instanceof HTMLElement && r.target.getAttribute('aria-checked') === 'true') ticked.push(r.target);
        continue;
      }
      for (const n of r.addedNodes) if (isLetter(n)) added.push(n);
    }
    if (added.length && added.length <= BURST) {
      const step = Math.min(WAVE_STEP, WAVE_MOST / added.length);
      added.forEach((el, i) => rise(el, i * step));
      if (added.length < 4) beat(caret());
    }
    for (const t of ticked) {
      const r = t.getBoundingClientRect();
      ring(r.left + r.width / 2, r.top + r.height / 2, getComputedStyle(t).borderTopColor);
    }
  });
  watch.observe(page, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-checked'] });
  return {
    stop: () => watch.disconnect(),
    // (a pop: the caret takes its new shape and colour with a little give)
    modeChanged: () => squash(caret(), [{ transform: 'scale(1.8, 0.7)' }, { transform: 'scale(0.9, 1.1)', offset: 0.5 }, { transform: 'scale(1, 1)' }], 260),
  };
}

/**
 * A list's highlight that glides from row to row as the choice moves (the pointer over the rows,
 * or the arrow keys), instead of jumping: `use:glide={on}` on the rows' parent. The row chosen
 * keeps its own look; only its background is drawn by a box under the rows that moves to it.
 * (`cls`: the class the chosen row has, sel unless said.)
 */
export function glide(list: HTMLElement, opts: boolean | { on: boolean; cls: string }) {
  let stop: (() => void) | undefined;
  const set = (o: typeof opts) => {
    stop?.();
    stop = (typeof o === 'boolean' ? o : o.on) ? start(list, typeof o === 'boolean' ? 'sel' : o.cls) : undefined;
  };
  set(opts);
  return { update: set, destroy: () => stop?.() };
}

function start(list: HTMLElement, cls: string): () => void {
  const box = document.createElement('div');
  box.className = 'nx-glide';
  box.setAttribute('aria-hidden', 'true');
  list.prepend(box);
  list.classList.add('nx-gliding');
  let shown: Element | null = null;
  const place = () => {
    const row = list.querySelector<HTMLElement>(`:scope > .${cls}`);
    if (row === shown && row) return;
    if (!row) return void ((box.style.opacity = '0'), (shown = null));
    // (the row's own look, read with the gliding off for a moment: its background, edge and corners)
    // (and without its own fade, which would give the colour part way)
    row.style.transition = 'none';
    list.classList.remove('nx-gliding');
    const css = getComputedStyle(row);
    box.style.background = css.backgroundColor;
    box.style.boxShadow = css.boxShadow === 'none' ? (parseFloat(css.borderLeftWidth) ? `inset ${css.borderLeftWidth} 0 0 ${css.borderLeftColor}` : 'none') : css.boxShadow;
    box.style.borderRadius = css.borderRadius;
    list.classList.add('nx-gliding');
    void row.offsetWidth;
    row.style.removeProperty('transition');
    // (the first time, or after none was chosen: there at once, not gliding in from the top)
    box.classList.toggle('jump', !shown);
    box.style.transform = `translate(${row.offsetLeft}px, ${row.offsetTop}px)`;
    box.style.width = `${row.offsetWidth}px`;
    box.style.height = `${row.offsetHeight}px`;
    box.style.opacity = '1';
    if (!shown) void box.offsetWidth, box.classList.remove('jump');
    shown = row;
  };
  const watch = new MutationObserver(() => place());
  watch.observe(list, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  place();
  return () => {
    watch.disconnect();
    box.remove();
    list.classList.remove('nx-gliding');
  };
}
