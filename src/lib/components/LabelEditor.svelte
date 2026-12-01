<script lang="ts">
  // Typing a shape's label (or a text, or what a graph plots), over it: typed as a drawing's note
  // is (see NoteTyping.editShape), with the page's own letters, formulas and caret, so math in it
  // is typed and clicked in as on the page. Enter, Esc or Tab is done (shift+enter a new line);
  // ctrl+arrow is done and adds a box beside it, joined by an arrow, to type in next.
  import { untrack } from 'svelte';
  import { NOTE_B, type Editor } from '$lib/editor.svelte';
  import { labelled, lineLabelBox, lookupIn, type BoxShape, type LineShape } from '$lib/sketch/shapes';
  import MathView from './MathView.svelte';

  let { ed }: { ed: Editor } = $props();

  // (the shape being labelled when this opened: a new one is a new editor)
  const id = untrack(() => ed.sketch.editing!);
  const shape = $derived(ed.sketch.shapes().find((s) => s.id === id) as BoxShape | LineShape | undefined);
  const isText = $derived(shape?.k === 'text');
  // a graph: what to plot, at its top left (the graph showing as it's typed)
  const isPlot = $derived(shape?.k === 'plot');
  // (a line's label: a box round its middle)
  const at = $derived(!shape ? null : ed.sketch.pageBox(shape.k === 'line' ? lineLabelBox(shape, lookupIn(ed.sketch.shapes())) : shape));
  const note = $derived(ed.noteEd.note?.id === id ? ed.noteEd.note : null);
  const empty = $derived(!note || note.blk.items.every((it) => (it.t === 'm' ? !it.root.length : it.ch === '\n')));
  const hint = $derived(isPlot ? 'y = sin x   (shift+enter: another; x: -pi..pi)' : isText ? 'text, $ for math' : 'label, $ for math');

  function down(e: MouseEvent) {
    if (e.button > 1) return;
    e.stopPropagation();
    e.preventDefault();
    if (e.button === 0) ed.noteDown(id, e);
  }
</script>

{#if shape && at && labelled(shape) && note}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="lbl-edit" class:text={isText || isPlot} class:plot={isPlot} style="left: {at.x + (isPlot ? 6 : 0)}px; top: {at.y + (isPlot ? 6 : 0)}px; width: {isText || isPlot ? 'max-content' : `${at.w}px`}; height: {isText || isPlot ? 'auto' : `${at.h}px`}; --c: {shape.color ? `var(--ink-${shape.color})` : 'var(--fg)'}">
    <div class="field noting" class:empty onmousedown={down} data-hint={empty ? hint : null}>{#each note.blk.items as it, o (it.id)}{#if it.t === 'c'}<span class="ch" class:b={it.b} class:i={it.i} class:lsel={ed.isSelected(NOTE_B, o)} data-nx={it.id}>{it.ch}</span>{:else}<MathView item={it} cursor={ed.drawings.inFormula && ed.o === o ? ed.mc : null} sel={ed.drawings.inFormula && ed.o === o ? ed.mathSelRange : null} selected={ed.isSelected(NOTE_B, o)} />{/if}{/each}<span class="eol">&#8203;</span></div>
  </div>
{/if}

<style>
  .lbl-edit {
    position: absolute;
    z-index: 9;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
  }
  .field {
    position: relative;
    max-width: 100%;
    min-width: 6ch;
    min-height: 1.3em;
    padding: 2px 6px;
    box-sizing: border-box;
    border: 1px dashed var(--accent);
    border-radius: 4px;
    background: color-mix(in srgb, var(--bg) 85%, transparent);
    color: var(--c);
    font-family: var(--prose);
    font-size: 15px;
    line-height: 1.3;
    text-align: center;
    /* every space counts, and shift+enter's new lines */
    white-space: pre-wrap;
    cursor: text;
    pointer-events: auto;
  }
  .text .field {
    text-align: left;
    min-width: 12ch;
    white-space: pre;
  }
  .plot .field {
    min-width: 30ch;
    background: color-mix(in srgb, var(--bg) 92%, transparent);
  }
  /* (nothing typed yet: what to type, under the caret) */
  .field.empty::before {
    content: attr(data-hint);
    position: absolute;
    left: 6px;
    right: 6px;
    top: 2px;
    color: var(--muted);
    font-family: var(--mono);
    font-size: 12px;
    line-height: calc(15px * 1.3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    pointer-events: none;
  }
  .plot .field.empty::before {
    left: 3ch;
  }
  .ch.b {
    font-weight: 700;
  }
  .ch.i {
    font-style: italic;
  }
  .eol {
    display: inline-block;
    width: 0;
  }
  .lsel,
  .field :global(.nx-sel),
  .field :global(.math.selected) {
    background: var(--text-sel);
    border-radius: 2px;
  }
</style>
