<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { fade } from 'svelte/transition';
  import type { Editor } from '$lib/editor.svelte';
  import type { GraphView } from '$lib/sketch/ongraph';
  import { keepInside } from '$lib/geom';

  // Zooming or panning a graph with the pen alone (chosen from the ring over a graph). Zoom: a
  // dial round where the ring was; the pen dragged round it, anywhere on the screen, zooms in
  // going clockwise and out going the other way, round the point the ring was on. Pan: a drag
  // anywhere moves what the graph shows. A press already down as it opens (the tip touched down
  // to choose it) goes straight on. A tap without a drag, Esc or the pen's side button: done.
  let { ed }: { ed: Editor } = $props();

  const R = 64;
  const d = untrack(() => ed.ring.dial!);
  const cx = keepInside(d.x - R, 2 * R, window.innerWidth, 24) + R;
  const cy = keepInside(d.y - R, 2 * R, window.innerHeight, 24) + R;

  /** How many times as big as when the dial opened. */
  let total = $state(1);
  /** Where the pen is round the dial (radians, 0 to the right, clockwise). */
  let knob = $state(-Math.PI / 2);
  /** A drag going on: the angle it was last at, how far it's turned, the graph as it was at its start. */
  let drag: { id: number; a: number; turn: number; base: number; from: GraphView; x0: number; y0: number; moved: boolean; went: boolean } | null = null;

  const close = () => (ed.ring.dial = null);
  const angle = (e: PointerEvent) => Math.atan2(e.clientY - cy, e.clientX - cx);

  function start(e: PointerEvent, went: boolean) {
    const from = ed.sketch.graphView2d(d.t, d.id);
    if (!from) return close();
    drag = { id: e.pointerId, a: angle(e), turn: 0, base: total, from, x0: e.clientX, y0: e.clientY, moved: false, went };
  }

  onMount(() => {
    const move = (e: PointerEvent) => {
      // (the press that chose it from the ring, still down: on from there)
      if (!drag && e.buttons & 1) start(e, true);
      if (!drag || e.pointerId !== drag.id) return;
      e.stopPropagation();
      if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 4) return;
      const first = !drag.moved;
      drag.moved = true;
      if (d.kind === 'pan') return ed.sketch.panGraph(d.t, d.id, drag.from, drag.x0, drag.y0, e.clientX, e.clientY, first);
      const a = angle(e);
      // (right by the middle the angle jumps about: only where it is is kept)
      if (Math.hypot(e.clientX - cx, e.clientY - cy) > 16) {
        let da = a - drag.a;
        if (da > Math.PI) da -= 2 * Math.PI;
        if (da < -Math.PI) da += 2 * Math.PI;
        drag.turn += da;
        knob = a;
      }
      drag.a = a;
      // (half a turn: twice as big)
      const k = 2 ** (drag.turn / Math.PI);
      total = drag.base * k;
      ed.sketch.zoomGraph(d.t, d.id, drag.from, d.x, d.y, k, first);
    };
    const down = (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.pointerType === 'pen' && (e.button === 2 || (e.buttons & 2) !== 0)) return ed.sketch.barrelPressed(), close();
      start(e, false);
    };
    const up = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      e.preventDefault();
      e.stopPropagation();
      const tap = !drag.moved && !drag.went;
      drag = null;
      if (tap) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), close());
    };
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
</script>

<div class="dial" class:pan={d.kind === 'pan'} style="left: {cx}px; top: {cy}px; --r: {R}px" out:fade={{ duration: 120 }} role="slider" aria-label={d.kind === 'zoom' ? 'zoom the graph' : 'pan the graph'} aria-valuenow={Math.round(total * 100) / 100}>
  {#if d.kind === 'zoom'}
    <div class="track"></div>
    <span class="end in">↻ +</span>
    <span class="end out">− ↺</span>
    <div class="knob" style="--a: {knob}rad"></div>
    <div class="middle"><b>×{total < 10 ? total.toFixed(1) : Math.round(total)}</b><small>tap to finish</small></div>
  {:else}
    <div class="middle"><b>✥</b><small>drag to pan<br />tap to finish</small></div>
  {/if}
</div>

<style>
  .dial {
    position: fixed;
    z-index: 60;
    width: 0;
    height: 0;
    font-family: var(--mono);
    touch-action: none;
    user-select: none;
    pointer-events: none;
    --spring: cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  .track {
    position: absolute;
    left: calc(var(--r) * -1 - 14px);
    top: calc(var(--r) * -1 - 14px);
    width: calc(var(--r) * 2 + 28px);
    height: calc(var(--r) * 2 + 28px);
    box-sizing: border-box;
    border-radius: 50%;
    border: 28px solid color-mix(in srgb, var(--panel) 85%, transparent);
    outline: 1px dashed color-mix(in srgb, var(--border) 80%, transparent);
    outline-offset: -15px;
    box-shadow: 0 8px 30px rgba(0, 0, 0, 0.3);
    backdrop-filter: blur(3px);
    animation: grow 260ms var(--spring) backwards;
  }
  .end {
    position: absolute;
    top: calc(var(--r) * -1 - 34px);
    font-size: 12px;
    color: var(--muted);
    white-space: nowrap;
    animation: grow 260ms var(--spring) 60ms backwards;
  }
  .end.in {
    left: 22px;
  }
  .end.out {
    right: 22px;
  }
  .knob {
    position: absolute;
    left: -11px;
    top: -11px;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--sel-bg);
    border: 1px solid var(--accent);
    box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent) 22%, transparent), 0 3px 10px rgba(0, 0, 0, 0.3);
    transform: rotate(var(--a)) translateX(var(--r));
  }
  .middle {
    position: absolute;
    left: -34px;
    top: -34px;
    width: 68px;
    height: 68px;
    border-radius: 50%;
    display: grid;
    place-content: center;
    gap: 2px;
    text-align: center;
    color: var(--fg);
    background: var(--panel);
    border: 1px solid var(--border);
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
    animation: grow 200ms var(--spring) backwards;
  }
  .middle b {
    font-size: 15px;
    font-weight: 600;
    color: var(--accent);
  }
  .middle small {
    font-size: 8.5px;
    line-height: 1.15;
    opacity: 0.75;
  }
  .pan .middle {
    left: -42px;
    top: -42px;
    width: 84px;
    height: 84px;
  }
  .pan .middle b {
    font-size: 20px;
  }
  @keyframes grow {
    from {
      transform: scale(0.4);
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .dial * {
      animation: none !important;
    }
  }
</style>
