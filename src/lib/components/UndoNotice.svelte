<script lang="ts">
  // What an undo or redo just did, at the bottom of the pane, for a change that may not show
  // where you're looking (a folded section, another part of the note).
  import { fade, fly } from 'svelte/transition';
  import type { Editor } from '$lib/editor.svelte';

  let { ed }: { ed: Editor } = $props();
</script>

{#if ed.undoNote}
  <div class="undonote-at">
    {#key ed.undoNote.n}
      <div class="undonote" role="status" in:fly={{ y: 6, duration: 160 }} out:fade={{ duration: 150 }}>
        <span class="did">{ed.undoNote.redo ? '↷ redone' : '↶ undone'}</span>
        <span class="what">{ed.undoNote.text}</span>
        <span class="back">{ed.undoNote.redo ? 'ctrl+z undo' : 'ctrl+y redo'}</span>
      </div>
    {/key}
  </div>
{/if}

<style>
  /* an undo's or a redo's note: in the middle at the bottom, over the page */
  /* (one cell: a note still fading out stays where it was, under the new one, not beside it) */
  /* (at the bottom of its pane) */
  .undonote-at {
    position: absolute;
    bottom: 12px;
    left: 0;
    right: 0;
    z-index: 21;
    display: grid;
    justify-items: center;
    pointer-events: none;
  }
  .undonote-at > :global(*) {
    grid-area: 1 / 1;
  }
  .undonote-at > :global(:not([inert])) {
    z-index: 1;
  }
  /* (set off from the page: tinted with the accent, an accent edge, the key that reverses it) */
  .undonote {
    display: flex;
    align-items: baseline;
    gap: 12px;
    max-width: min(80ch, 90vw);
    padding: 7px 14px 7px 11px;
    border: 1px solid color-mix(in srgb, var(--accent) 40%, var(--border));
    border-left: 3px solid var(--accent);
    border-radius: 4px;
    background: color-mix(in srgb, var(--accent) 12%, var(--panel));
    color: var(--fg);
    font-family: var(--mono);
    font-size: 12.5px;
    box-shadow: 0 10px 32px rgba(0, 0, 0, 0.45);
  }
  .undonote .did {
    color: var(--accent);
    font-weight: 700;
    font-size: 11px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .undonote .what {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .undonote .back {
    color: var(--muted);
    font-size: 11px;
    white-space: nowrap;
  }
</style>
