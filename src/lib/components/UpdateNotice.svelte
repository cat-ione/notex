<script lang="ts">
  // A newer build of the desktop app, offered in the corner above the status bar (see updates.ts).
  // It never takes the keys: typing goes on in the note, and it waits until it's clicked.
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import type { Workspace } from '$lib/workspace.svelte';
  import { APP_NAME } from '$lib/channel';

  let { ws }: { ws: Workspace } = $props();

  // (the offer it was opened for, kept as it slides away; a newer one is a new notice, see App)
  // svelte-ignore state_referenced_locally
  const offer = ws.update!;
  /** Downloading: how much has come (0..1), else null; and what went wrong, if it did. */
  let got = $state<number | null>(null);
  let failed = $state('');

  async function install() {
    got = 0;
    failed = '';
    try {
      await offer.install((done) => (got = done));
    } catch (e) {
      got = null;
      failed = `couldn't install it: ${e}`;
    }
  }
</script>

<!-- (clicks don't take the focus, so the keys stay in the note) -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside class="update" role="status" aria-label="update" onmousedown={(e) => e.preventDefault()} transition:fly={{ y: 8, duration: 160, easing: cubicOut }}>
  <div class="top">
    <span class="what">{APP_NAME} {offer.version} is available</span>
    {#if got === null}<button class="x" aria-label="close" title="later" onclick={() => (ws.update = null)}>×</button>{/if}
  </div>
  {#if got !== null}
    <div class="sub">{got < 1 ? `downloading… ${Math.round(got * 100)}%` : 'installing, then notex restarts…'}</div>
    <div class="bar"><span style="width: {Math.round(got * 100)}%"></span></div>
  {:else}
    <div class="sub">{failed || `you have ${offer.current}. Your notes are saved first, and notex restarts into it.`}</div>
    <div class="actions">
      <button class="later" onclick={() => (ws.update = null)}>later</button>
      <button class="main" onclick={install}>{failed ? 'try again' : 'update and restart'}</button>
    </div>
  {/if}
</aside>

<style>
  .update {
    position: fixed;
    right: 16px;
    bottom: 40px;
    z-index: 24;
    width: min(300px, calc(100vw - 32px));
    padding: 10px 12px;
    background: var(--panel);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: 8px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
    font-family: var(--mono);
    font-size: 12px;
  }
  .top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  .what {
    color: var(--accent);
    font-weight: 700;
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
  .sub {
    margin: 4px 0 8px;
    color: var(--muted);
    line-height: 1.45;
  }
  .bar {
    height: 3px;
    background: var(--border);
    border-radius: 2px;
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: var(--accent);
    transition: width 0.2s;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
  button.later,
  button.main {
    padding: 4px 10px;
    font: inherit;
    color: var(--fg);
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 5px;
    cursor: pointer;
  }
  button.later {
    border-color: transparent;
    color: var(--muted);
  }
  button.main:hover {
    border-color: var(--accent);
  }
</style>
