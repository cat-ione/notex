<script lang="ts">
  // Resetting notex (see reset.ts), asked in a way a stray key can't answer: the reset button
  // only works once "reset" is typed, and enter does nothing until then. Esc, or cancel, keeps
  // everything.
  import type { Workspace } from '$lib/workspace.svelte';
  import { requestReset } from '$lib/reset';
  import { isDesktop } from '$lib/files';

  let { ws }: { ws: Workspace } = $props();

  const desktop = isDesktop();
  let typed = $state('');
  const sure = $derived(typed.trim().toLowerCase() === 'reset');
  let field = $state<HTMLInputElement>();

  $effect(() => field?.focus());

  function key(e: KeyboardEvent) {
    if (e.key === 'Escape') ws.resetting = false;
    else if (e.key === 'Enter') {
      if (e.target instanceof HTMLButtonElement) return; // (a button chosen with tab)
      if (sure && e.target === field) requestReset();
    }
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
</script>

<svelte:window onkeydown={key} />

<div class="scrim">
  <div class="panel" role="alertdialog" aria-modal="true" aria-label="reset notex">
    <header><span class="title">reset notex</span></header>
    <section>
      <h2>Reset notex to a fresh install?</h2>
      {#if desktop}
        <p>Your settings, the notes folder chosen, the copies of your notes notex keeps (and their history) and the PDFs open in panes are cleared, and notex starts again.</p>
        <p class="stays">The note files in your notes folder stay as they are. Choose the folder again to see them.</p>
      {:else}
        <p>Your settings, the note kept in this browser (and its history) and the PDFs open in panes are cleared, and notex starts again.</p>
        <p class="stays">Download the note first (ctrl+s) to keep it.</p>
      {/if}
      <label>
        <span>type <b>reset</b> to confirm</span>
        <input bind:this={field} bind:value={typed} spellcheck="false" autocomplete="off" aria-label="type reset to confirm" />
      </label>
      <div class="actions">
        <button onclick={() => (ws.resetting = false)}>cancel</button>
        <button class="danger" disabled={!sure} onclick={requestReset}>reset notex</button>
      </div>
    </section>
  </div>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 40;
    display: grid;
    place-items: center;
    padding: 16px;
    background: var(--scrim);
    font-family: var(--mono);
    font-size: 12.5px;
  }
  .panel {
    width: min(500px, 100%);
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
    color: var(--danger, #e06c75);
    font-weight: 700;
    font-size: 14px;
  }
  section {
    padding: 18px 20px 20px;
  }
  h2 {
    margin: 0 0 10px;
    font-size: 15px;
    font-weight: 700;
  }
  p {
    margin: 0 0 10px;
    line-height: 1.55;
    color: var(--muted);
  }
  .stays {
    color: var(--fg);
  }
  label {
    display: grid;
    gap: 6px;
    margin-top: 14px;
    color: var(--muted);
  }
  label b {
    color: var(--fg);
  }
  input {
    padding: 6px 8px;
    font: inherit;
    color: var(--fg);
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 5px;
    outline: none;
  }
  input:focus {
    border-color: var(--accent);
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 16px;
  }
  button {
    padding: 6px 14px;
    font: inherit;
    color: var(--fg);
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 5px;
    cursor: pointer;
  }
  button:hover {
    border-color: var(--accent);
  }
  button.danger {
    border-color: var(--danger, #e06c75);
    color: var(--danger, #e06c75);
    font-weight: 700;
  }
  button.danger:disabled {
    opacity: 0.4;
    cursor: default;
  }
</style>
