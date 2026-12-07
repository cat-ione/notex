<script lang="ts">
  // The tour (\tour, or offered at the first start): a card with one thing to try at a time, in a
  // note of its own, kept beside where you're looking: next to the palette while it's open, else
  // just below the caret's line. A step goes on by itself once it's been done (see TOUR in
  // onboarding.ts), or with next; esc on the card, or "end tour", stops it. In the web version the
  // tour took the welcome note's place (it holds one note), so the welcome note comes back after.
  import type { Workspace } from '$lib/workspace.svelte';
  import { tourSteps, type TourState } from '$lib/onboarding';
  import { keepsNotes, oneNote } from '$lib/vault.svelte';

  let { ws }: { ws: Workspace } = $props();

  const TOUR = tourSteps(keepsNotes());
  const i = $derived(ws.tour ?? 0);
  const step = $derived(TOUR[i]);
  const last = $derived(i === TOUR.length - 1);
  /** Whether the palette has been open since this step began (the second step waits for it to close). */
  let paletteWasOpen = $state(false);
  let shownFor = -1;

  const now = $derived.by((): TourState => {
    const ed = ws.ed;
    void ed.version;
    let formulas = 0;
    for (const b of ed.doc.blocks) for (const it of b.items) if (it.t === 'm' && it.root.length) formulas++;
    return { palette: ed.palette ? ed.palette.query : null, paletteWasOpen, formulas, inMath: ed.mode === 'math', arrows: ed.doc.arrows.length };
  });

  $effect(() => {
    if (shownFor !== i) {
      shownFor = i;
      paletteWasOpen = !!ws.ed.palette;
    }
    if (now.palette !== null) paletteWasOpen = true;
    if (step?.done?.(now)) next();
  });

  /** Where the card is (none yet: the corner, as before it's measured). */
  let card = $state<HTMLElement>();
  let at = $state<{ x: number; y: number } | null>(null);

  $effect(() => {
    let frame = requestAnimationFrame(function follow() {
      place();
      frame = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(frame);
  });

  /** Puts the card beside the palette or below the caret (read each frame: both move as you type). */
  function place() {
    if (!card) return;
    const pane = document.querySelector('.pane-note.active');
    const w = card.offsetWidth, h = card.offsetHeight, gap = 14, edge = 8;
    const vw = window.innerWidth, vh = window.innerHeight;
    const clampX = (x: number) => Math.max(edge, Math.min(vw - w - edge, x));
    const clampY = (y: number) => Math.max(edge, Math.min(vh - h - edge, y));
    const pal = pane?.querySelector('.palette')?.getBoundingClientRect();
    const caret = pane?.querySelector('.caret')?.getBoundingClientRect();
    let x: number, y: number;
    if (pal && pal.width) {
      // (beside it, on whichever side has room; with neither, on the caret's other side)
      y = clampY(pal.top);
      if (pal.right + gap + w <= vw - edge) x = pal.right + gap;
      else if (pal.left - gap - w >= edge) x = pal.left - gap - w;
      else {
        x = clampX(pal.left);
        y = clampY(caret && pal.top > caret.top ? caret.top - gap - h : pal.bottom + gap);
      }
    } else if (caret && caret.height) {
      // (a line below the caret's, so the line being typed stays in view; it follows the caret
      // across only once the caret leaves it, so it doesn't slide along with each letter)
      y = caret.bottom + gap + h <= vh - edge ? caret.bottom + gap : clampY(caret.top - gap - h);
      x = at && caret.left >= at.x && caret.left <= at.x + w ? at.x : clampX(caret.left - 24);
    } else return;
    if (!at || Math.abs(at.x - x) > 0.5 || Math.abs(at.y - y) > 0.5) at = { x, y };
  }

  function next() {
    if (ws.tour === null) return;
    if (last) end();
    else ws.tour = i + 1;
  }
  function end() {
    ws.tour = null;
    if (oneNote()) void ws.ed.openWelcome({ ask: false });
  }
</script>

{#if step}
  <aside class="tour" class:placed={at} bind:this={card} style={at ? `left: ${at.x}px; top: ${at.y}px;` : ''} aria-label="tour" aria-live="polite">
    <div class="top">
      <span class="n">{i + 1} / {TOUR.length}</span>
      <button class="x" aria-label="end tour" title="end tour" onclick={end}>×</button>
    </div>
    <h3>{step.title}</h3>
    <p>{step.text}</p>
    {#if step.keys}<div class="keys">{#each step.keys as k (k)}<kbd>{k}</kbd>{/each}</div>{/if}
    <div class="actions">
      {#if step.done}<span class="hint">{step.hint}</span>{/if}
      <button class="next" onclick={next}>{last ? 'done' : step.done ? 'skip' : 'next'}</button>
    </div>
  </aside>
{/if}

<style>
  .tour {
    position: fixed;
    right: 16px;
    bottom: 40px;
    z-index: 25;
    width: min(340px, calc(100vw - 32px));
    padding: 12px 14px;
    background: var(--panel);
    color: var(--fg);
    border: 1px solid var(--accent);
    border-radius: 8px;
    box-shadow: 0 16px 40px rgba(0, 0, 0, 0.45);
    font-family: var(--mono);
    font-size: 12px;
  }
  .tour.placed {
    right: auto;
    bottom: auto;
    transition:
      left 0.16s ease-out,
      top 0.16s ease-out;
  }
  @media (prefers-reduced-motion: reduce) {
    .tour.placed {
      transition: none;
    }
  }
  .top {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .n {
    color: var(--muted);
    font-size: 11px;
  }
  .x {
    padding: 0 4px;
    font: inherit;
    font-size: 15px;
    color: var(--muted);
    background: none;
    border: none;
    cursor: pointer;
  }
  h3 {
    margin: 4px 0 6px;
    font-size: 13.5px;
    color: var(--accent);
  }
  p {
    margin: 0 0 8px;
    line-height: 1.5;
  }
  .keys {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 8px;
  }
  kbd {
    padding: 1px 6px;
    border: 1px solid var(--border);
    border-radius: 4px;
    color: var(--accent);
    font-family: inherit;
  }
  .actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
  }
  .hint {
    margin-right: auto;
    color: var(--muted);
    font-size: 11px;
  }
  .next {
    padding: 4px 12px;
    font: inherit;
    color: var(--fg);
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 5px;
    cursor: pointer;
  }
  .next:hover {
    border-color: var(--accent);
  }
</style>
