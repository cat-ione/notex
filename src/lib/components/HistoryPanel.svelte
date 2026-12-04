<script lang="ts">
  // A note's history (see NoteHistory): its versions on the left, newest first, the chosen one's
  // text on the right; ↑ ↓ choose, Enter restores it (one undo step), Esc closes.
  import { fly } from 'svelte/transition';
  import { glide } from '$lib/candy';
  import { animationsNow } from '$lib/config';
  import { cubicOut } from 'svelte/easing';
  import type { Editor } from '$lib/editor.svelte';
  import { when } from '$lib/editor/history.svelte';
  import { renderLabel } from '$lib/labels';

  let { ed }: { ed: Editor } = $props();
  const extra = $derived(animationsNow(ed.config.ui.animations) === 'extra');
  const h = $derived(ed.history);
  let listEl = $state<HTMLElement>();

  function key(e: KeyboardEvent) {
    if (e.key === 'Escape') h.close();
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') void h.choose(h.sel + (e.key === 'ArrowDown' ? 1 : -1));
    else if (e.key === 'Enter') void h.restore();
    else return;
    e.preventDefault();
    e.stopPropagation();
    // (the chosen one in view)
    requestAnimationFrame(() => listEl?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }));
  }
</script>

<svelte:window onkeydown={key} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="scrim" onmousedown={(e) => e.target === e.currentTarget && h.close()}>
  <div class="panel" role="dialog" aria-modal="true" aria-label="history" transition:fly={{ y: 8, duration: 180, easing: cubicOut }}>
    <header>
      <span class="title">note history</span>
      <span class="sub">past versions, saved every few minutes</span>
      <button class="close" onclick={() => h.close()}>close{#if ed.input === 'keys'} <kbd>esc</kbd>{/if}</button>
    </header>
    {#if !h.list.length}
      <p class="none">No past versions yet. One is saved every few minutes while you edit.</p>
    {:else}
      <div class="body">
        <ol class="list" bind:this={listEl} role="listbox" aria-label="versions" use:glide={{ on: extra, cls: 'on' }}>
          {#each h.list as v, k (v.id)}
            <li role="option" aria-selected={k === h.sel} class:on={k === h.sel} onclick={() => h.choose(k)} ondblclick={() => h.restore()}>
              <span class="when">{when(v.at)}</span>
              <span class="what">{v.title || 'untitled'} · {v.words} word{v.words === 1 ? '' : 's'}</span>
            </li>
          {/each}
        </ol>
        <div class="preview">
          <div class="text">
            {#each h.preview ?? [] as p, k (k)}<p>{#if p.trim()}{@html renderLabel(p)}{:else}&nbsp;{/if}</p>{/each}
          </div>
          <div class="actions">
            <button class="primary" onclick={() => h.restore()}>restore this version{#if ed.input === 'keys'} <kbd>⏎</kbd>{/if}</button>
          </div>
        </div>
      </div>
    {/if}
  </div>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 30;
    display: grid;
    place-items: center;
    background: var(--scrim);
    font-family: var(--mono);
    font-size: 12.5px;
  }
  .panel {
    width: min(900px, 94vw);
    height: min(640px, 88vh);
    display: flex;
    flex-direction: column;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 10px 12px 10px 16px;
    border-bottom: 1px solid var(--border);
  }
  .title {
    color: var(--accent);
    font-weight: 700;
    font-size: 14px;
  }
  .sub {
    flex: 1;
    color: var(--muted);
    font-size: 11.5px;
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
  .none {
    padding: 24px 18px;
    color: var(--muted);
  }
  .body {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(220px, 300px) 1fr;
  }
  .list {
    margin: 0;
    padding: 6px 0;
    list-style: none;
    overflow-y: auto;
    border-right: 1px solid var(--border);
  }
  li {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 7px 14px;
    cursor: pointer;
  }
  li:hover {
    background: color-mix(in srgb, var(--accent) 6%, transparent);
  }
  li.on {
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    box-shadow: inset 2px 0 var(--accent);
  }
  .when {
    color: var(--fg);
  }
  .what {
    color: var(--muted);
    font-size: 11.5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .preview {
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .text {
    flex: 1;
    overflow-y: auto;
    padding: 14px 18px;
    font-family: var(--prose);
    font-size: 15px;
    line-height: 1.45;
    color: var(--fg);
  }
  .text p {
    margin: 0 0 4px;
    white-space: pre-wrap;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    padding: 10px 14px;
    border-top: 1px solid var(--border);
  }
  @media (max-width: 640px) {
    .body {
      grid-template-columns: 1fr;
      grid-template-rows: 40% 1fr;
    }
    .list {
      border-right: none;
      border-bottom: 1px solid var(--border);
    }
  }
</style>
