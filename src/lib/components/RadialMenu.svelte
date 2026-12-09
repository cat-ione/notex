<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { fade } from 'svelte/transition';
  import type { Editor } from '$lib/editor.svelte';
  import Icon from './Icon.svelte';
  import { keepInside } from '$lib/geom';

  // A ring of choices round the pen or finger (the pen's side button tapped, a finger held
  // down): the tools, or what can be done to what's selected. Tap one, or slide to it and
  // lift, or press the pen's side button over it; tap the middle or away from the ring, or press
  // the side button there, to close it. Which item a pointer is on comes
  // from where it is (its distance and angle from the middle), not from what's under it: a
  // finger keeps the element it went down on.
  let { ed }: { ed: Editor } = $props();

  const ITEM = 23;
  // (the last one shown, while it goes: it's gone from the editor already)
  let kept = untrack(() => ed.ring.menu!);
  const m = $derived.by(() => (ed.ring.menu ? (kept = ed.ring.menu) : kept));
  const n = $derived(m.items.length);
  /** How far round the ring is turned (clockwise from the first item at the top): enough to put an item that goes at the bottom there. */
  const turn = $derived.by(() => {
    const b = m.items.findIndex((it) => it.bottom);
    return b < 0 ? 0 : Math.PI - (2 * Math.PI * b) / n;
  });
  // (round enough for its items to sit apart)
  const R = $derived(Math.max(76, (n * 54) / (2 * Math.PI)));
  /** The middle's radius: as big as fits inside the items, one of them swollen (not so big it's a lot of empty space). */
  const MID = $derived(Math.min(65, R - ITEM * 1.32 - 8));
  // (kept on the screen: a ring at the edge moves in)
  const cx = $derived(keepInside(m.x - R - ITEM, 2 * (R + ITEM), window.innerWidth, 8) + R + ITEM);
  const cy = $derived(keepInside(m.y - R - ITEM, 2 * (R + ITEM), window.innerHeight, 8) + R + ITEM);
  /** Where an item sits, and how big, with the one hovered `h` grown and its neighbours
   * pushed aside along the ring (the one hovered stays put, so a tap lands where it aimed). */
  const place = (i: number, h: number | null) => {
    let a = -Math.PI / 2 + (2 * Math.PI * i) / n + turn;
    let s = 1;
    if (h !== null && h >= 0 && n > 1) {
      // (the way round the ring, either side of the one hovered)
      let d = (((i - h) % n) + n) % n;
      if (d > n / 2) d -= n;
      const k = Math.abs(d);
      if (k === 0) s = 1.32;
      else if (k <= 2) (a += (Math.sign(d) * (k === 1 ? 14 : 5)) / R), (s = k === 1 ? 0.86 : 0.95);
    }
    return { x: cx + R * Math.cos(a), y: cy + R * Math.sin(a), s };
  };
  /** The item at a point (nearest, if near enough), -1 for the middle, null for nothing. */
  function itemAt(x: number, y: number): number | null {
    const d = Math.hypot(x - cx, y - cy);
    if (d < MID) return -1;
    if (d > R + ITEM + 18) return null;
    let best = 0, bd = Infinity;
    for (let i = 0; i < n; i++) {
      const p = place(i, hover), e = Math.hypot(x - p.x, y - p.y);
      if (e < bd) (bd = e), (best = i);
    }
    return bd < ITEM + 20 ? best : null;
  }

  let hover = $state<number | null>(null);
  /** The press that opened the ring (lifting it in the middle leaves the ring open, to tap). */
  let opener = $state<number | null>(null);
  /** A press that started on the ring (its lift chooses). */
  let pressed = false;
  /**
   * Has the press that opened it slid away from where it opened? Only then does its lift choose:
   * a ring pushed in from the window's edge can have an item under it at once.
   */
  let slid = false;
  const from = untrack(() => ({ x: m.x, y: m.y }));
  /** Where the pointer last was (a ring of its own, as for colours, opens there). */
  let last: { x: number; y: number } | null = null;

  function pick(i: number | null) {
    if (i === null || i === -1) return ed.ring.close();
    const it = m.items[i];
    if (!it || it.off) return;
    ed.ring.pick(it, last ?? undefined);
    // (a ring of its own, round the pointer: it's in its middle)
    if (it.sub) hover = -1;
  }

  onMount(() => {
    opener = m.pointer ?? null;
    // (closed, it's still there a moment as it fades: the page has the pointer and keys back at once)
    const move = (e: PointerEvent) => {
      if (!ed.ring.menu) return;
      last = { x: e.clientX, y: e.clientY };
      hover = itemAt(e.clientX, e.clientY);
      if (e.buttons && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 16) slid = true;
      // (a press already down when the ring came, its own down unseen (a long press, the
      // browser's right-click): it's the one that opened it, its lift on an item chooses; not
      // the pen with its side button held, which chose as it was pressed and opened this ring)
      if (e.buttons && !(e.buttons & 2) && opener === null && !pressed && hover !== null) opener = e.pointerId;
    };
    const down = (e: PointerEvent) => {
      if (!ed.ring.menu) return;
      last = { x: e.clientX, y: e.clientY };
      const i = itemAt(e.clientX, e.clientY);
      // (the press that opened it is over, though its lift went unseen: this one is a tap of its own)
      if (e.pointerId === opener) opener = null;
      e.preventDefault();
      e.stopPropagation();
      // the pen's side button again, in the air or touching: over an item it chooses it, anywhere
      // else it closes the ring
      if (e.pointerType === 'pen' && (e.button === 2 || (e.buttons & 2) !== 0)) {
        ed.sketch.barrelPressed();
        hover = i;
        return pick(i);
      }
      if (i === null) return ed.ring.close();
      pressed = true;
      hover = i;
    };
    const up = (e: PointerEvent) => {
      if (!ed.ring.menu) return;
      last = { x: e.clientX, y: e.clientY };
      const i = itemAt(e.clientX, e.clientY);
      // the press that opened it, lifted in the middle (or nowhere), or where it opened: stay, to be tapped
      if (e.pointerId === opener) {
        opener = null;
        if (i === -1 || i === null || !slid) return;
      } else if (!pressed) return;
      pressed = false;
      e.preventDefault();
      e.stopPropagation();
      pick(i);
    };
    const key = (e: KeyboardEvent) => {
      if (ed.ring.menu && e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), ed.ring.close());
    };
    // (before the page sees them: the ring is on top of everything)
    const o = { capture: true, passive: false };
    window.addEventListener('pointermove', move, o);
    window.addEventListener('pointerdown', down, o);
    window.addEventListener('pointerup', up, o);
    window.addEventListener('keydown', key, o);
    return () => {
      window.removeEventListener('pointermove', move, o);
      window.removeEventListener('pointerdown', down, o);
      window.removeEventListener('pointerup', up, o);
      window.removeEventListener('keydown', key, o);
    };
  });

  const shown = $derived(hover !== null && hover >= 0 ? m.items[hover]?.label : m.title);
</script>

<div class="radial" class:closing={!ed.ring.menu} style="left: {cx}px; top: {cy}px; --r: {R}px; --rr: {R + ITEM + 8}px; --mid: {MID}px" out:fade={{ duration: 150 }} role="menu" aria-label={m.title}>
  <div class="ring"></div>
  <div class="track"></div>
  <div class="middle" class:hot={hover === -1}><span>{shown ?? ''}</span></div>
  {#each m.items as it, i (it.label)}
    {@const p = place(i, hover)}
    <div
      class="item"
      class:hot={hover === i}
      class:on={it.on}
      class:off={it.off}
      style="--x: {p.x - cx}px; --y: {p.y - cy}px; --s: {p.s}; --i: {i}; {it.color ? `--dot: ${it.color}` : ''}"
      role="menuitem"
      aria-label={it.label}
    >
      {#if it.color}<span class="dot"></span>{:else if it.width}<span class="wline" style="height: {it.width}px"></span>{:else if it.icon}<Icon name={it.icon} size={20} />{/if}
    </div>
  {/each}
</div>

<style>
  /* Bubbles: they fly out from the middle one after another and spring into place; the one
     hovered swells and nudges its neighbours aside; closing, they fall back into the middle. */
  .radial {
    position: fixed;
    z-index: 60;
    width: 0;
    height: 0;
    font-family: var(--mono);
    touch-action: none;
    user-select: none;
    --spring: cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  .ring {
    position: absolute;
    left: calc(var(--rr) * -1);
    top: calc(var(--rr) * -1);
    width: calc(var(--rr) * 2);
    height: calc(var(--rr) * 2);
    border-radius: 50%;
    background: radial-gradient(circle, color-mix(in srgb, var(--panel) 80%, transparent) 0 30%, color-mix(in srgb, var(--panel) 55%, transparent) 60%, transparent 72%);
    backdrop-filter: blur(3px);
    -webkit-mask: radial-gradient(circle, #000 60%, transparent 72%);
    mask: radial-gradient(circle, #000 60%, transparent 72%);
    animation: grow 220ms ease-out backwards;
  }
  /* (the circle the bubbles sit on) */
  .track {
    position: absolute;
    left: calc(var(--r) * -1);
    top: calc(var(--r) * -1);
    width: calc(var(--r) * 2);
    height: calc(var(--r) * 2);
    box-sizing: border-box;
    border-radius: 50%;
    border: 1px dashed color-mix(in srgb, var(--border) 70%, transparent);
    animation: grow 260ms var(--spring) backwards;
  }
  .middle {
    position: absolute;
    left: calc(var(--mid) * -1);
    top: calc(var(--mid) * -1);
    width: calc(var(--mid) * 2);
    height: calc(var(--mid) * 2);
    box-sizing: border-box;
    border-radius: 50%;
    display: grid;
    place-items: center;
    text-align: center;
    font-size: 12px;
    line-height: 1.2;
    color: var(--fg);
    background: var(--panel);
    border: 1px solid var(--border);
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
    animation: grow 200ms var(--spring) backwards;
    transition: border-color 120ms ease, transform 160ms var(--spring);
  }
  .middle.hot {
    border-color: var(--accent);
    transform: scale(1.08);
  }
  .middle span {
    /* (the widest a line can be and stay inside the circle, at about a line above or below the middle) */
    max-width: calc(var(--mid) * 1.7);
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .item {
    position: absolute;
    left: 0;
    top: 0;
    width: 46px;
    height: 46px;
    margin: -23px 0 0 -23px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    font-size: 19px;
    /* (its glyphs as text, in its colours: not a coloured emoji) */
    font-variant-emoji: text;
    color: var(--fg);
    background: var(--bg);
    border: 1px solid var(--border);
    box-shadow: 0 3px 10px rgba(0, 0, 0, 0.22);
    transform: translate(var(--x), var(--y)) scale(var(--s));
    transition: transform 220ms var(--spring), background-color 120ms ease, border-color 120ms ease, box-shadow 160ms ease, opacity 140ms ease;
    animation: fly 300ms var(--spring) calc(var(--i) * 14ms) backwards;
  }
  .item.on {
    color: var(--accent);
    border-color: var(--accent);
  }
  .item.hot {
    z-index: 1;
    background: var(--sel-bg);
    border-color: var(--accent);
    color: var(--accent);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3), 0 0 0 4px color-mix(in srgb, var(--accent) 22%, transparent);
  }
  .item.off {
    opacity: 0.35;
  }
  .closing .item {
    transform: translate(0, 0) scale(0.3);
    opacity: 0;
    transition-duration: 140ms;
    transition-timing-function: ease-in;
  }
  .closing .middle,
  .closing .track {
    transform: scale(0.6);
    transition: transform 140ms ease-in;
  }
  .wline {
    width: 22px;
    border-radius: 3px;
    background: currentColor;
  }
  .dot {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--dot);
    box-shadow: 0 0 0 2px var(--bg), 0 0 0 3px var(--border);
  }
  @keyframes fly {
    from {
      transform: translate(0, 0) scale(0.2);
      opacity: 0;
    }
  }
  @keyframes grow {
    from {
      transform: scale(0.4);
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .radial * {
      animation: none !important;
      transition: none !important;
    }
  }
</style>
