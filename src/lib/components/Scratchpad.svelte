<script lang="ts">
  // The scratchpad (alt+s, see Workspace.toggleScratch): a note of its own over the window, for
  // working something out on the side. It's kept in the browser as it is till it's cleared, and
  // isn't one of your notes. Keys go to it while it's open (see App); alt+s, esc, ✕ or a click
  // outside it closes it.
  import type { Workspace } from '$lib/workspace.svelte';
  import type { Editor } from '$lib/editor.svelte';
  import NotePane from './NotePane.svelte';
  import { label } from '$lib/keymap';

  let { ws, ed }: { ws: Workspace; ed: Editor } = $props();

  const key = $derived(label('A-s', 'any', ws.globalConfig.keys.bound));
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="scrim" onpointerdown={(e) => e.target === e.currentTarget && ws.closeScratch()}>
  <div class="pad" role="dialog" aria-modal="true" aria-label="scratchpad">
    <header>
      <span class="sigil">✎</span>
      <span class="title">scratchpad</span>
      <span class="what">kept till you clear it</span>
      <button class="clear" data-tip="clear the scratchpad (ctrl+z brings it back)" onclick={() => ws.clearScratch()}>clear</button>
      <button class="close" data-tip="close the scratchpad  {key}" aria-label="close the scratchpad" onclick={() => ws.closeScratch()}>✕</button>
    </header>
    <NotePane {ed} />
  </div>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 35;
    display: grid;
    place-items: center;
    padding: 3vh 3vw;
    background: var(--scrim);
    font-family: var(--mono);
    font-size: 12.5px;
  }
  .pad {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 8px;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--border);
    background: var(--panel);
    color: var(--muted);
  }
  .sigil {
    color: var(--accent);
  }
  .title {
    color: var(--fg);
    font-weight: 700;
  }
  .what {
    flex: 1;
  }
  button {
    padding: 3px 10px;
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
  .close {
    padding: 3px 8px;
  }
</style>
