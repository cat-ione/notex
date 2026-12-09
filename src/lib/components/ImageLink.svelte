<script lang="ts">
  // Asking for an image's address (\imagelink, or the toolbar's image menu): a field under the
  // caret. Enter puts the image in, Esc or a click elsewhere closes it.
  import { onMount } from 'svelte';
  import type { Editor } from '$lib/editor.svelte';
  import { keepInside } from '$lib/geom';

  let { ed }: { ed: Editor } = $props();

  let field: HTMLInputElement | undefined = $state();
  let value = $state('');
  let w = $state(372), h = $state(72);
  const at = $derived(ed.images.asking!);
  // (kept inside the window)
  const x = $derived(keepInside(at.x, w, window.innerWidth, 8));
  const y = $derived(keepInside(at.y, h, window.innerHeight, 8));

  function key(e: KeyboardEvent) {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      ed.images.fromLink(value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      ed.images.asking = null;
    }
  }
  onMount(() => field?.focus());
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="ilink" style="left: {x}px; top: {y}px;" bind:offsetWidth={w} bind:offsetHeight={h} onmousedown={(e) => e.stopPropagation()}>
  <input bind:this={field} bind:value type="url" placeholder="https://… an image’s address" aria-label="image address" spellcheck="false" onkeydown={key} onpaste={(e) => e.stopPropagation()} onblur={() => (ed.images.asking = null)} />
  <span class="hint">enter puts it in · esc closes</span>
</div>

<style>
  .ilink {
    position: fixed;
    z-index: 40;
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 360px;
    padding: 8px;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 6px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.4);
    font-family: var(--mono);
    font-size: 12px;
  }
  input {
    padding: 4px 6px;
    font: inherit;
    color: var(--fg);
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 4px;
    outline: none;
  }
  input:focus {
    border-color: var(--accent);
  }
  .hint {
    color: var(--muted);
    font-size: 11px;
  }
</style>
