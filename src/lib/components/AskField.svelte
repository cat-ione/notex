<script lang="ts">
  // A line asked for in a small field (ed.menus.ask), under the caret or where it was asked
  // from: an image's address (\imagelink, or the toolbar's image menu), a formula's tag (\tag).
  // Enter takes what's typed, esc or a click elsewhere closes it.
  import { onMount, untrack } from 'svelte';
  import type { Editor } from '$lib/editor.svelte';
  import { keepInside } from '$lib/geom';

  let { ed }: { ed: Editor } = $props();

  let field: HTMLInputElement | undefined = $state();
  // (what it asks, as it was when it opened: it's gone from the editor as enter takes it)
  const ask = untrack(() => ed.menus.ask!);
  let value = $state(ask.value ?? '');
  let w = $state(ask.width ?? 372), h = $state(72);
  // (kept inside the window)
  const x = $derived(keepInside(ask.x, w, window.innerWidth, 8));
  const y = $derived(keepInside(ask.y, h, window.innerHeight, 8));

  function key(e: KeyboardEvent) {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      ed.menus.ask = null;
      ask.done(value);
      ed.touch();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      ed.menus.ask = null;
    }
  }
  onMount(() => {
    field?.focus();
    field?.select();
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="ask" style="left: {x}px; top: {y}px; width: {(ask.width ?? 372) - 12}px;" bind:offsetWidth={w} bind:offsetHeight={h} onmousedown={(e) => e.stopPropagation()}>
  <input bind:this={field} bind:value type={ask.url ? 'url' : 'text'} placeholder={ask.placeholder} aria-label={ask.label} spellcheck="false" onkeydown={key} onpaste={(e) => e.stopPropagation()} onblur={() => ed.menus.ask === ask && (ed.menus.ask = null)} />
  <span class="hint">{ask.hint}</span>
</div>

<style>
  .ask {
    position: fixed;
    z-index: 40;
    display: flex;
    flex-direction: column;
    gap: 4px;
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
