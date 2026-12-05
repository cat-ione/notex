<script lang="ts">
  // What's drawn on top of the note: each shape where its block is now (see Sketcher.measure).
  // While drawing on the note, a sheet over the text takes the pointer (the text can't be
  // clicked through it; Esc, or the pen button, goes back to it).
  import type { Editor } from '$lib/editor.svelte';
  import SketchShapes from './SketchShapes.svelte';

  let { ed }: { ed: Editor } = $props();

  const sk = $derived(ed.sketch);
  const on = $derived(sk.on?.kind === 'free');
  const shapes = $derived(ed.doc.ink?.length || on ? sk.shapes({ kind: 'free' }) : []);
  // the paper's edges, while drawing on the note (as set): a PDF cuts off what's past them
  // (where the text starts, and the text's width on paper from there), so what's there is faded
  // (not on paper, where the sheet shows its edges, nor on an endless canvas)
  const edge = $derived(on && ed.config.sketch.guides && !ed.paper.printing && !ed.sheets.paged && !ed.sheets.canvas ? { left: sk.textLeft(), w: ed.paper.width } : null);
  const uid = $props.id();
  const mask = `nx-paper-${uid}`;
</script>

{#if shapes.length || on}
  <!-- (drawn at no zoom, shown at the page's: see Sketcher, free surface) -->
  <svg class="note-ink" class:endless={ed.sheets.canvas} aria-hidden="true">
    <g transform={ed.zoom === 1 ? undefined : `scale(${ed.zoom})`}>
      {#if edge !== null}
        <mask id={mask} maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000">
          <rect x="-100000" y="-100000" width="200000" height="200000" fill="#555" />
          <rect x={edge.left / ed.zoom} y="-100000" width={edge.w} height="200000" fill="#fff" />
        </mask>
      {/if}
      <g mask={edge === null ? undefined : `url(#${mask})`}>
      {#if on}
        <SketchShapes {shapes} defs={ed.mathEd.plotDefs} onslide={(id, n, v, first) => sk.slide(id, n, v, first)} ontype={(id, n, v, r) => sk.typeSlider(id, n, v, r)} sel={sk.sel} draft={sk.draft} marquee={sk.marquee} lasso={sk.lasso} snapAt={sk.snapAt} handles={sk.handles()} selBox={sk.selBox} editing={sk.editing} live={sk.editing && ed.noteEd.liveLabel(sk.editing)} turning={sk.turning} big={ed.pointer !== 'mouse'} />
      {:else}
        <SketchShapes {shapes} defs={ed.mathEd.plotDefs} onslide={(id, n, v, first) => sk.slide(id, n, v, first)} ontype={(id, n, v, r) => sk.typeSlider(id, n, v, r)} />
      {/if}
      </g>
    </g>
  </svg>
{/if}
{#if on}
  <div class="sheet tool-{sk.tool}" style:cursor={sk.cursor} data-sheet>
    {#if edge !== null}
      <div class="edge" data-edge="left" style:left="{edge.left}px"></div>
      <div class="edge" data-edge="right" style:left="{edge.left + edge.w * ed.zoom}px"></div>
    {/if}
  </div>
{/if}

<style>
  .note-ink {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    /* (cut off at the page's sides: what goes past them isn't seen, nor printed; up and down, free) */
    clip-path: inset(-100000px 0);
    pointer-events: none;
    z-index: 4;
  }
  /* (an endless canvas: nothing cut off) */
  .note-ink.endless {
    clip-path: none;
  }
  /* over the text while drawing on it: a pointer goes to the drawing */
  .sheet {
    position: absolute;
    inset: 0;
    z-index: 5;
    touch-action: none;
    cursor: crosshair;
    background: repeating-linear-gradient(transparent 0 23px, color-mix(in srgb, var(--accent) 4%, transparent) 23px 24px);
  }
  .sheet.tool-select {
    cursor: default;
    background: none;
  }
  /* the paper's edges (see edge) */
  .edge {
    position: absolute;
    top: 0;
    bottom: 0;
    border-left: 1px dashed color-mix(in srgb, var(--accent) 45%, transparent);
    pointer-events: none;
  }
  .sheet.tool-eraser {
    cursor: cell;
  }
</style>
