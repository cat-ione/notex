// The page's small animations that depend on what changed, not on an element being made: CSS
// can't tell a line just made from one moved, re-made by an undo, shown by unfolding or there
// because a note was opened, and would play for all of them. These watch the page (a
// MutationObserver) and play only for what was put in by an edit: a new line fades in, a line
// made a list item has its bullet pop in, a box to tick pops in and its mark pops when ticked.
// At "extra", a few more: a letter typed rises into place, the caret gives a beat as you type
// and squashes when it goes into or out of math, a ticked box sends out a ring, and the formula
// frame opens out from the caret.
//
// What counts as put in: a line, when no lines were taken away at the same time (lines joined,
// lines moved, another note opened all take lines away); a letter, when nothing at all was
// (text typed over, or moved to a new line by enter, takes letters away). A line made a list
// item, or a box ticked, is a change to a line that stays, which none of those make. (Element.animate is made shorter at "subtle", see config.ts.)

import type { Animations } from './config';

/** More new lines than this at once: a paste or a note opened, not one line made. */
const MOST_LINES = 20;
/** More letters than this at once: not typing (a paste, a template). */
const MOST_LETTERS = 3;
/** Overshoot, for what pops in. */
const SPRING = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
const OUT = 'cubic-bezier(0.2, 0.8, 0.3, 1)';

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
function ring(x: number, y: number, colour: string, size = 30) {
  const el = document.createElement('i');
  el.className = 'nx-ring';
  el.style.cssText = `left:${x}px;top:${y}px;width:${size}px;height:${size}px;border-color:${colour}`;
  overlay().appendChild(el);
  const a = el.animate(
    [
      { transform: 'translate(-50%, -50%) scale(0.4)', opacity: 0.55 },
      { transform: 'translate(-50%, -50%) scale(1)', opacity: 0 },
    ],
    { duration: 320, easing: OUT },
  );
  a.onfinish = a.oncancel = () => el.remove();
}

const isLetter = (n: Node): n is HTMLElement => n instanceof HTMLElement && n.classList.contains('ch') && !n.classList.contains('wall');
const isFormula = (n: Node): n is HTMLElement => n instanceof HTMLElement && n.classList.contains('math');
const isBlock = (n: Node): n is HTMLElement => n instanceof HTMLElement && n.classList.contains('block');
const tokens = (cls: string | null) => new Set((cls ?? '').split(/\s+/));

/** The page's animations until `stop`; `modeChanged` from the mode before to the one now. */
export function candy(page: HTMLElement, level: Exclude<Animations, 'none'>) {
  const pop = level !== 'subtle';
  const extra = level === 'extra';
  const caret = () => page.querySelector<HTMLElement>(':scope > .caret');
  // (one at a time on the caret: added onto its own transform, where it is, so two at once would add up)
  let squashing: Animation | undefined;
  function squash(keys: Keyframe[], duration: number) {
    squashing?.cancel();
    squashing = caret()?.animate(keys, { duration, easing: 'ease-out', composite: 'add' });
  }

  /** Something appearing: grown from nothing with a little overshoot, or (subtle) faded in. */
  function appear(el: Element, pseudo?: string, from = 'scale(0)') {
    el.animate(pop ? [{ transform: from, opacity: 0 }] : [{ opacity: 0 }], { duration: pop ? 240 : 160, easing: pop ? SPRING : 'ease-out', pseudoElement: pseudo });
  }

  function ticked(t: HTMLElement, on: boolean) {
    // the box gives as it's ticked or unticked, by click or key alike, and the mark pops in
    if (pop) t.animate([{ transform: on ? 'scale(0.78)' : 'scale(0.88)' }], { duration: 260, easing: SPRING });
    if (on) appear(t, '::after', 'rotate(45deg) scale(0)');
    if (on && extra) {
      const r = t.getBoundingClientRect();
      ring(r.left + r.width / 2, r.top + r.height / 2, getComputedStyle(t).borderTopColor);
    }
  }

  /** A letter typed: risen a little into place (moved by `top`, as an inline letter can't be transformed). */
  function rise(el: HTMLElement) {
    // (one with a background of its own, in inline code say, fades instead: its piece of the background would hop)
    const still = getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)';
    if (!still) el.style.position = 'relative';
    const a = el.animate(still ? [{ opacity: 0 }] : [{ top: '0.2em', opacity: 0 }], { duration: 130, easing: OUT });
    if (!still) a.onfinish = a.oncancel = () => el.style.removeProperty('position');
  }

  const watch = new MutationObserver((records) => {
    // (laid out for paper: nothing should move)
    if (document.documentElement.classList.contains('nx-print')) return;
    const lines: HTMLElement[] = [], letters: HTMLElement[] = [], ticks: HTMLElement[] = [], frames: HTMLElement[] = [];
    // (lines taken away: lines joined, moved, another note opened; letters taken away: also text
    // moved to a new line by enter in the middle of one, or typed over)
    let tookLines = false, tookLetters = false;
    const toggled: [HTMLElement, boolean][] = [], listed: HTMLElement[] = [];
    for (const r of records) {
      if (r.type === 'attributes') {
        const t = r.target as HTMLElement;
        if (r.attributeName === 'aria-checked' && t.classList.contains('tick')) {
          const on = t.getAttribute('aria-checked') === 'true';
          if ((r.oldValue === 'true') !== on) toggled.push([t, on]);
        } else if (r.attributeName === 'class' && isBlock(t)) {
          // (made a list item: it wasn't one, it is now)
          const was = tokens(r.oldValue);
          if ((t.classList.contains('li') && !was.has('li')) || (t.classList.contains('ol') && !was.has('ol'))) listed.push(t);
        }
        continue;
      }
      for (const n of r.removedNodes) {
        if (isBlock(n)) tookLines = true;
        else if (isLetter(n) || isFormula(n)) tookLetters = true;
      }
      for (const n of r.addedNodes) {
        if (isBlock(n)) lines.push(n);
        else if (isLetter(n)) letters.push(n);
        else if (n instanceof HTMLElement && n.classList.contains('tick')) ticks.push(n);
        else if (n instanceof HTMLElement && n.classList.contains('mathframe')) frames.push(n);
      }
    }
    for (const [t, on] of toggled) ticked(t, on);
    // a line made a list item, or given a box to tick (by `- ` or `[ ] `, which go from the text:
    // that's taken away, but the line was changed, not made again; one just made isn't here)
    for (const b of listed) if (!lines.includes(b)) appear(b, '::after');
    for (const t of ticks) appear(t);
    // (a single keyframe: to whatever it is, faded or not in focus mode)
    if (!tookLines && lines.length <= MOST_LINES) for (const b of lines) b.animate([{ opacity: 0 }], { duration: 160, easing: 'ease-out' });
    if (extra && !tookLines && !tookLetters && letters.length && letters.length <= MOST_LETTERS) {
      letters.forEach(rise);
      squash([{ transform: 'scaleY(1.12)' }, { transform: 'scaleY(1)' }], 140);
    }
    // the formula frame: opening out from where the caret is in it
    if (extra)
      for (const f of frames) {
        const c = caret()?.getBoundingClientRect(), r = f.getBoundingClientRect();
        f.style.transformOrigin = c ? `${Math.max(0, Math.min(r.width, c.left - r.left))}px 50%` : '';
        f.animate([{ transform: 'scaleX(0.6)', opacity: 0 }, { transform: 'scaleX(1)', opacity: 1 }], { duration: 200, easing: OUT, composite: 'add' });
      }
  });
  watch.observe(page, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-checked', 'class'], attributeOldValue: true });
  return {
    stop: () => watch.disconnect(),
    modeChanged(from: string, to: string) {
      // (into or out of math: the caret takes its new shape with a little give; not for the palette and such)
      if (!extra || !((from === 'text' && to === 'math') || (from === 'math' && to === 'text'))) return;
      squash([{ transform: 'scale(1.7, 0.75)' }, { transform: 'scale(0.92, 1.06)', offset: 0.55 }, { transform: 'scale(1, 1)' }], 260);
    },
  };
}

// ── a list's highlight, gliding from row to row ──

/**
 * A list's highlight that glides from row to row as the choice moves (the pointer over the rows,
 * or the arrow keys), instead of jumping: `use:glide={on}` on the rows' parent, or
 * `use:glide={{ on, cls }}` when the row chosen has another class than `sel`. The row keeps its
 * own look: only its background, borders and shadow are drawn by a box under the rows that
 * moves to it. It jumps instead of gliding when it wasn't to be seen where it was (the list
 * scrolled to another part of it), when rows came or went (a filter typed), or when the same row
 * moved.
 */
export function glide(list: HTMLElement, opts: boolean | { on: boolean; cls: string }) {
  let stop: (() => void) | undefined;
  let now = '';
  const set = (o: typeof opts) => {
    const [on, cls] = typeof o === 'boolean' ? [o, 'sel'] : [o.on, o.cls];
    if (`${on} ${cls}` === now) return;
    now = `${on} ${cls}`;
    stop?.();
    stop = on ? start(list, cls) : undefined;
  };
  set(opts);
  return { update: set, destroy: () => stop?.() };
}

const LOOK = ['backgroundColor', 'boxShadow', 'borderRadius', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderTopStyle', 'borderRightStyle', 'borderBottomStyle', 'borderLeftStyle', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor'] as const;

/** Where on the screen a list's rows can be seen: the list, cut by what scrolls or clips round it. */
function seen(el: HTMLElement): DOMRect {
  let { left, top, right, bottom } = el.getBoundingClientRect();
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (getComputedStyle(p).overflow === 'visible') continue;
    const r = p.getBoundingClientRect();
    (left = Math.max(left, r.left)), (top = Math.max(top, r.top)), (right = Math.min(right, r.right)), (bottom = Math.min(bottom, r.bottom));
  }
  return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
}

function start(list: HTMLElement, cls: string): () => void {
  const box = document.createElement('div');
  box.className = 'nx-glide';
  box.setAttribute('aria-hidden', 'true');
  // (after the rows, not before: a style for the first row still finds it)
  list.append(box);
  list.dataset.glide = cls;
  const positioned = getComputedStyle(list).position !== 'static';
  if (!positioned) list.style.position = 'relative';
  let shown: HTMLElement | null = null;
  let at = '';

  const place = (reshuffled = false) => {
    const row = list.querySelector<HTMLElement>(`:scope > .${CSS.escape(cls)}`);
    if (!row || !row.offsetWidth) {
      box.style.opacity = '0';
      shown = null;
      return;
    }
    // the row's own look, read with the gliding off for a moment (and without its own fade,
    // which would give a colour part way)
    row.style.transition = 'none';
    delete list.dataset.glide;
    const css = getComputedStyle(row);
    for (const k of LOOK) box.style[k] = css[k];
    list.dataset.glide = cls;
    void row.offsetWidth;
    row.style.removeProperty('transition');

    const where = `${row.offsetLeft} ${row.offsetTop} ${row.offsetWidth} ${row.offsetHeight}`;
    if (row === shown && where === at) return;
    // glides only to another row, from where it could be seen, and not while rows come and go
    // under it (a filter typed: the row it was on may be another one now)
    let slide = false;
    if (shown && row !== shown && !reshuffled && box.style.opacity !== '0') {
      const b = box.getBoundingClientRect(), v = seen(list);
      slide = b.bottom > v.top && b.top < v.bottom && b.right > v.left && b.left < v.right;
    }
    box.classList.toggle('jump', !slide);
    box.style.transform = `translate(${row.offsetLeft}px, ${row.offsetTop}px)`;
    box.style.width = `${row.offsetWidth}px`;
    box.style.height = `${row.offsetHeight}px`;
    box.style.opacity = '1';
    if (!slide) void box.offsetWidth;
    shown = row;
    at = where;
  };

  // (on the next frame, once whatever the change brought has happened: a category picked scrolls
  // the list there just after, and from the row it was on, now scrolled away, it jumps)
  let frame = 0, shuffled = false;
  const later = (reshuffled = false) => {
    shuffled ||= reshuffled;
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0;
      place(shuffled);
      shuffled = false;
    });
  };
  const watch = new MutationObserver((records) => later(records.some((m) => m.type === 'childList' && m.target === list)));
  watch.observe(list, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] });
  // (a theme changed while it's open: the row's colours with it)
  const theme = new MutationObserver(() => later());
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
  const userStyle = document.getElementById('nx-user-style');
  if (userStyle) theme.observe(userStyle, { childList: true, characterData: true, subtree: true });
  // (the list's width changed: a scrollbar came, the window narrowed)
  const size = new ResizeObserver(() => later());
  size.observe(list);
  place();
  return () => {
    cancelAnimationFrame(frame);
    watch.disconnect();
    theme.disconnect();
    size.disconnect();
    box.remove();
    delete list.dataset.glide;
    if (!positioned) list.style.removeProperty('position');
  };
}
