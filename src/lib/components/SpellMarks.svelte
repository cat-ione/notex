<script lang="ts">
  // The words spelled wrong on the page, each with a wavy line under it (see editor/spell.svelte.ts).
  import type { Rect } from '$lib/geom';

  let { rects }: { rects: Rect[] } = $props();
</script>

{#each rects as r, i (i)}
  <div class="spellbad" style="transform: translate({r.x}px, {r.y + r.h - 2}px); width: {r.w}px;"></div>
{/each}

<style>
  .spellbad {
    position: absolute;
    left: 0;
    top: 0;
    height: 4px;
    pointer-events: none;
    --c: var(--ink-red, #e5534b);
    background:
      linear-gradient(45deg, transparent 65%, var(--c) 80%, transparent 90%),
      linear-gradient(135deg, transparent 5%, var(--c) 15%, transparent 25%),
      linear-gradient(135deg, transparent 45%, var(--c) 55%, transparent 65%),
      linear-gradient(45deg, transparent 25%, var(--c) 35%, transparent 50%);
    background-repeat: repeat-x;
    background-size: 6px 4px;
  }
  /* (not on paper) */
  :global(html.nx-print) .spellbad {
    display: none;
  }
</style>
