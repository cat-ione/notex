<script lang="ts">
  // The tour (\tour, or offered at the first start): a card at the corner with one thing to try
  // at a time, in a note of its own. A step goes on by itself once it's been done (see TOUR in
  // onboarding.ts), or with next; esc on the card, or "end tour", stops it.
  import type { Workspace } from '$lib/workspace.svelte';
  import { tourSteps, type TourState } from '$lib/onboarding';
  import { keepsNotes } from '$lib/vault.svelte';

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
    for (const b of ed.doc.blocks) for (const it of b.items) if (it.t === 'm') formulas++;
    return { palette: ed.palette ? ed.palette.query : null, paletteWasOpen, formulas, arrows: ed.doc.arrows.length };
  });

  $effect(() => {
    if (shownFor !== i) {
      shownFor = i;
      paletteWasOpen = !!ws.ed.palette;
    }
    if (now.palette !== null) paletteWasOpen = true;
    if (step?.done?.(now)) next();
  });

  function next() {
    if (ws.tour === null) return;
    if (last) end();
    else ws.tour = i + 1;
  }
  function end() {
    ws.tour = null;
  }
</script>

{#if step}
  <aside class="tour" aria-label="tour" aria-live="polite">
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
