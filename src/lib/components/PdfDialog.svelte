<script lang="ts">
  // Saving as a PDF: its theme, paper and margins chosen first, as they were the last time.
  // ↑ ↓ choose a row, ← → change it, Enter saves, Esc cancels (see Paper.askPdf).
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { untrack } from 'svelte';
  import type { Editor } from '$lib/editor.svelte';
  import { allThemes, PAPER_NAMES, PAPERS, showMargin, type Paper } from '$lib/config';
  import { pressesFocused } from './keys';

  let { ed }: { ed: Editor } = $props();

  // (as they were the last time, when it opened)
  const last = untrack(() => ed.globalConfig);
  let theme = $state(allThemes(last).includes(last.pdf.theme) ? last.pdf.theme : 'paper');
  let paper = $state<Paper>(last.pdf.paper);
  let margin = $state(last.pdf.margin);
  let row = $state(0);

  const cycle = <T,>(list: readonly T[], v: T, d: number) => list[(list.indexOf(v) + d + list.length) % list.length];
  // (a note on paper has its own paper and margins: only the theme to choose)
  const paged = untrack(() => ed.sheets.paged);
  const rows = [
    { name: 'theme', value: () => theme, change: (d: number) => (theme = cycle(allThemes(ed.globalConfig), theme, d)) },
    ...(paged
      ? []
      : [
          { name: 'paper', value: () => paper, change: (d: number) => (paper = cycle(PAPER_NAMES, paper, d)) },
          { name: 'margins', value: () => showMargin(margin), change: (d: number) => (margin = Math.round(Math.min(1.5, Math.max(0.3, margin + d * 0.1)) * 10) / 10) },
        ]),
  ];
  const sheet = untrack(() => ed.config.page);
  // how big the text comes out: as wide as on screen, shrunk to fit the paper (never grown)
  const size = $derived(Math.round(Math.min(1, ((PAPERS[paper].w - 2 * margin) * 96) / ed.paper.width) * 100));

  function save() {
    ed.paper.savePdf(paged ? { theme } : { theme, paper, margin });
  }

  function key(e: KeyboardEvent) {
    // (closed, fading out: the keys are the page's again)
    if (!ed.paper.asking || pressesFocused(e)) return;
    if (e.key === 'Escape') ed.paper.asking = false;
    else if (e.key === 'Enter') save();
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') row = (row + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') rows[row].change(e.key === 'ArrowRight' ? 1 : -1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
</script>

<svelte:window onkeydown={key} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="scrim" onmousedown={(e) => e.target === e.currentTarget && (ed.paper.asking = false)}>
  <div class="panel" role="dialog" aria-modal="true" aria-label="save as PDF" transition:fly={{ y: 8, duration: 180, easing: cubicOut }}>
    <header>
      <span class="title">save as PDF</span>
    </header>
    <div class="rows">
      {#each rows as r, k (r.name)}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="row" class:on={k === row} data-row={r.name} onpointerdown={() => (row = k)}>
          <span class="name">{r.name}</span>
          <button class="step" aria-label="{r.name}: previous" onclick={() => r.change(-1)}>‹</button>
          <span class="value">{r.value()}</span>
          <button class="step" aria-label="{r.name}: next" onclick={() => r.change(1)}>›</button>
        </div>
      {/each}
    </div>
    {#if paged}
      <p class="note">This note is on {sheet.size} paper{sheet.landscape ? ', landscape' : ''}: the PDF has its pages as they show. Change the paper in page setup (\pagesetup).</p>
    {:else}
      <p class="note">Lines break where they do on screen. The text comes out at {size}% of its size on screen.</p>
    {/if}
    <div class="actions">
      {#if ed.input === 'keys'}<span class="keys">↑ ↓ choose · ← → change</span>{/if}
      <button onclick={() => (ed.paper.asking = false)}>cancel{#if ed.input === 'keys'} <kbd>esc</kbd>{/if}</button>
      <button class="primary" onclick={save}>save{#if ed.input === 'keys'} <kbd>⏎</kbd>{/if}</button>
    </div>
  </div>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 30;
    display: grid;
    place-items: center;
    padding: 16px;
    background: var(--scrim);
    font-family: var(--mono);
    font-size: 12.5px;
  }
  .panel {
    width: min(420px, 100%);
    background: var(--panel);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: 8px;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
    overflow: hidden;
  }
  header {
    padding: 10px 16px;
    border-bottom: 1px solid var(--border);
  }
  .title {
    color: var(--accent);
    font-weight: 700;
    font-size: 14px;
  }
  .rows {
    padding: 8px 0;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 16px;
    border-left: 2px solid transparent;
  }
  .row.on {
    background: var(--sel-bg);
    border-left-color: var(--accent);
  }
  .name {
    flex: 1;
    color: var(--muted);
  }
  .value {
    min-width: 16ch;
    text-align: center;
  }
  .note {
    margin: 0;
    padding: 4px 16px 10px;
    color: var(--muted);
    font-size: 11.5px;
    line-height: 1.5;
  }
  .actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding: 10px 16px;
    border-top: 1px solid var(--border);
  }
  .keys {
    flex: 1;
    color: var(--muted);
    font-size: 11px;
  }
  button {
    font: inherit;
    color: var(--fg);
    background: none;
    border: 1px solid var(--border);
    border-radius: 5px;
    padding: 4px 10px;
    cursor: pointer;
  }
  button:hover {
    border-color: var(--accent);
  }
  /* (big enough for a finger or a pen) */
  .step {
    min-width: 32px;
    min-height: 28px;
    padding: 0 8px;
    color: var(--muted);
  }
  .primary {
    color: var(--accent);
    border-color: var(--accent);
  }
  kbd {
    margin-left: 6px;
    font: inherit;
    color: var(--muted);
    font-size: 11px;
  }
</style>
