// Eye candy for "animations: extra": letters pop in with sparks as they're typed, deleted ones
// fall away as dust, a ticked box throws confetti, a new formula glows, a mode change sends a
// ring out from the caret. None of it is needed: it's there because someone asked for too much.
//
// It watches the page for what's added and taken away (a MutationObserver) rather than being
// told by the editor, so nothing in the editor knows about it, and it costs nothing at the other
// levels (it isn't running). A burst of many letters at once is a note opened, an undo or a big
// paste: that's left alone. (Element.animate is made 1.6× longer at this level, see config.ts:
// the times here are before that.)

/** At most this many sparks at once (typing fast doesn't pile them up). */
const MOST = 160;
/** More letters than this added at once: not typing. */
const BURST = 30;

let layer: HTMLDivElement | null = null;
let live = 0;

function overlay(): HTMLDivElement {
  if (layer?.isConnected) return layer;
  layer = document.createElement('div');
  layer.className = 'nx-candy';
  layer.setAttribute('aria-hidden', 'true');
  document.body.appendChild(layer);
  return layer;
}

/** The colours sparks come in: the theme's (the pane's own, if it has one). */
function colours(from: Element): string[] {
  const css = getComputedStyle(from);
  return ['--accent', '--ink-red', '--ink-green', '--ink-blue', '--ink-purple', '--arrow'].map((v) => css.getPropertyValue(v).trim()).filter(Boolean);
}

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

type Spark = { x: number; y: number; dx: number; dy: number; size: number; colour: string; time: number; spin?: number; square?: boolean; delay?: number; fall?: number };

function spark(s: Spark) {
  if (live >= MOST) return;
  const el = document.createElement('i');
  el.className = 'nx-spark';
  el.style.cssText = `left:${s.x}px;top:${s.y}px;width:${s.size}px;height:${s.square ? s.size * 0.5 : s.size}px;background:${s.colour};color:${s.colour};border-radius:${s.square ? '1px' : '50%'}`;
  overlay().appendChild(el);
  live++;
  const fall = s.fall ?? 0;
  const a = el.animate(
    [
      { transform: 'translate(-50%, -50%) scale(1) rotate(0deg)', opacity: 1 },
      { transform: `translate(calc(-50% + ${s.dx * 0.7}px), calc(-50% + ${s.dy * 0.7}px)) scale(0.9) rotate(${(s.spin ?? 0) * 0.6}deg)`, opacity: 1, offset: 0.55 },
      { transform: `translate(calc(-50% + ${s.dx}px), calc(-50% + ${s.dy + fall}px)) scale(0.2) rotate(${s.spin ?? 0}deg)`, opacity: 0 },
    ],
    { duration: s.time, delay: s.delay ?? 0, easing: 'cubic-bezier(0.15, 0.7, 0.3, 1)', fill: 'backwards' },
  );
  const done = () => (el.remove(), live--);
  a.onfinish = done;
  a.oncancel = done;
}

/** Sparks flying out of a point, all ways. */
export function burst(x: number, y: number, cols: string[], n = 5, reach = 26) {
  for (let i = 0; i < n; i++) {
    const t = rand(0, Math.PI * 2), r = rand(reach * 0.4, reach);
    spark({ x, y, dx: Math.cos(t) * r, dy: Math.sin(t) * r - reach * 0.3, size: rand(2.5, 5), colour: pick(cols), time: rand(260, 420) });
  }
}

/** Confetti: up out of a point, then falling and turning. */
export function confetti(x: number, y: number, cols: string[], n = 26) {
  for (let i = 0; i < n; i++) {
    const t = rand(-Math.PI * 0.95, -Math.PI * 0.05), r = rand(30, 90);
    spark({ x, y, dx: Math.cos(t) * r, dy: Math.sin(t) * r, fall: rand(40, 90), size: rand(5, 9), colour: pick(cols), time: rand(600, 900), spin: rand(-540, 540), square: true });
  }
}

/** Dust: a few grey specks falling from where a letter was. */
function dust(x: number, y: number, colour: string) {
  for (let i = 0; i < 3; i++) spark({ x: x + rand(-3, 3), y, dx: rand(-10, 10), dy: rand(14, 30), size: rand(2, 3.5), colour, time: rand(360, 520) });
}

/** A ring going out from a point and fading, in a colour. */
export function ring(x: number, y: number, colour: string) {
  const el = document.createElement('i');
  el.className = 'nx-ring';
  el.style.cssText = `left:${x}px;top:${y}px;border-color:${colour};box-shadow:0 0 12px ${colour}`;
  overlay().appendChild(el);
  const a = el.animate(
    [
      { transform: 'translate(-50%, -50%) scale(0.1)', opacity: 0.9 },
      { transform: 'translate(-50%, -50%) scale(1)', opacity: 0 },
    ],
    { duration: 380, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' },
  );
  a.onfinish = a.oncancel = () => el.remove();
}

/** A letter dropping into its place, flashing the accent colour, with a glow that fades. */
function pop(el: HTMLElement, accent: string, delay: number) {
  // (an inline letter can't be scaled or moved by a transform: moved by `top`, which doesn't
  // lay the line out again)
  el.style.position = 'relative';
  const a = el.animate(
    [
      { top: '-0.7em', opacity: 0, color: accent, textShadow: `0 0 14px ${accent}` },
      { top: '0.12em', opacity: 1, color: accent, textShadow: `0 0 10px ${accent}`, offset: 0.55 },
      { top: '-0.04em', offset: 0.8 },
      { top: '0', textShadow: '0 0 0 transparent' },
    ],
    { duration: 300, delay, easing: 'ease-out', fill: 'backwards' },
  );
  a.onfinish = a.oncancel = () => el.style.removeProperty('position');
}

/** A formula just made: it glows and settles. */
function glow(el: HTMLElement, accent: string) {
  el.animate(
    [
      { filter: `drop-shadow(0 0 0 transparent) brightness(1.8)`, opacity: 0.2 },
      { filter: `drop-shadow(0 0 8px ${accent}) brightness(1.3)`, opacity: 1, offset: 0.4 },
      { filter: 'drop-shadow(0 0 0 transparent) brightness(1)' },
    ],
    { duration: 520, easing: 'ease-out' },
  );
}

const isLetter = (n: Node): n is HTMLElement => n instanceof HTMLElement && n.classList.contains('ch') && !n.classList.contains('wall');
const isFormula = (n: Node): n is HTMLElement => n instanceof HTMLElement && n.classList.contains('math');

/**
 * Eye candy on a page until the returned function is called: letters typed and taken away,
 * boxes ticked, formulas made.
 */
export function candy(page: HTMLElement): () => void {
  const watch = new MutationObserver((records) => {
    // (laid out for paper: nothing should move)
    if (document.documentElement.classList.contains('nx-print')) return;
    const added: HTMLElement[] = [], formulas: HTMLElement[] = [], ticked: HTMLElement[] = [];
    let removed = 0;
    for (const r of records) {
      if (r.type === 'attributes') {
        if (r.target instanceof HTMLElement && r.target.getAttribute('aria-checked') === 'true') ticked.push(r.target);
        continue;
      }
      for (const n of r.addedNodes) {
        if (isLetter(n)) added.push(n);
        else if (isFormula(n)) formulas.push(n);
      }
      for (const n of r.removedNodes) if (isLetter(n) || isFormula(n)) removed++;
    }
    if (!added.length && !formulas.length && !ticked.length && !removed) return;
    const cols = colours(page);
    const accent = cols[0] ?? 'currentColor';
    if (added.length && added.length <= BURST) {
      added.forEach((el, i) => {
        pop(el, accent, i * 14);
        const r = el.getBoundingClientRect();
        // (a space has nothing to spark, but still a puff)
        if (r.width || r.height) burst(r.left + r.width / 2, r.top + r.height * 0.55, cols, added.length > 4 ? 2 : 5);
      });
    }
    if (formulas.length && formulas.length <= 4)
      for (const f of formulas) {
        glow(f, accent);
        const r = f.getBoundingClientRect();
        burst(r.left + r.width / 2, r.top + r.height / 2, cols, 10, 40);
      }
    if (removed && removed <= BURST && !added.length) {
      const c = page.querySelector(':scope > .caret')?.getBoundingClientRect();
      if (c) dust(c.left + c.width / 2, c.top + c.height * 0.6, getComputedStyle(page).getPropertyValue('--muted').trim() || 'gray');
    }
    for (const t of ticked) {
      const r = t.getBoundingClientRect();
      confetti(r.left + r.width / 2, r.top + r.height / 2, cols);
    }
  });
  watch.observe(page, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-checked'] });
  return () => watch.disconnect();
}
