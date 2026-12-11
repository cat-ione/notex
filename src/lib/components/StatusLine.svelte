<script lang="ts">
  import { untrack } from 'svelte';
  import { fade, fly } from 'svelte/transition';
  import type { Editor } from '$lib/editor.svelte';
  import { isPlot3d } from '$lib/sketch/plot';
  import { vault } from '$lib/vault.svelte';
  import { LABEL, HINTS, SKETCH_SEL, SKETCH_LINE, TURN, PAN, MOUSE, PICK_GRID, PICK_CELLS, pointerHint, forPointer } from '$lib/hints';

  let { ed }: { ed: Editor } = $props();

  // typing a note: NOTE, a label in a diagram: LABEL (in its math: MATH, as on the page)
  const name = $derived(ed.noteEd.note && ed.mode === 'text' ? (ed.noteEd.note.shape ? 'LABEL' : 'NOTE') : ed.mode === 'sketch' && ed.sketch.on?.kind === 'block' ? 'DIAGRAM' : LABEL[ed.mode]);
  // a drawing's keys, from the same table as its menu
  const styleHint = $derived(
    ed.mode === 'style' && ed.styling
      ? [
          ...(ed.drawings.stylingMark ? [] : ['↑↓←→ bend']),
          // (what the menu shows; the step-by-step keys are in the menu's tooltips and F1)
          ...ed.drawings.drawingActions(ed.styling).filter((a) => a.menu !== false && !a.keyOnly).map((a) => `${ed.keyShown(a.keys[0], 'style')} ${a.name}`),
          'enter done',
          'shift+f10 more',
        ].join(' · ')
      : '',
  );
  const hint = $derived(
    // (the command palette's keys, over a label being typed too)
    ed.mode === 'palette' && ed.palette?.ctx === 'note' && !ed.palette.open && ed.input !== 'mouse' ? 'enter links the note · ] links the name as typed · esc keeps the text as typed'
    : ed.mode === 'palette' ? (ed.input === 'mouse' ? pointerHint('palette', ed.pointer) : HINTS.palette)
    : ed.noteEd.note?.plot ? HINTS.plot
    : ed.noteEd.note && ed.mode === 'text' ? HINTS[ed.noteEd.note.shape ? 'shape' : 'label']
    : ed.mode === 'sketch' && ed.sketch.sel.length === 1 && ed.sketch.selected[0]?.k === 'plot' && ed.sketch.selected[0].label?.trim() ? (isPlot3d(ed.sketch.selected[0].label) ? TURN : PAN)
    : ed.mode === 'text' && !ed.config.allow.typing ? `typing is turned off for this note${ed.config.allow.drawing ? ' · draw with the pen or ctrl+shift+d' : ''} · \\pagesetup changes it`
    : ed.mode === 'text' && ed.sheets.canvas && ed.input === 'mouse' ? forPointer('infinite canvas · draw anywhere · middle-drag or shift+wheel to move about · right-click for more', ed.pointer)
    // (no alt+drag to tell of in a note without annotations)
    : ed.input === 'mouse' && ed.mode === 'text' && !ed.config.allow.annotations ? forPointer('right-click for more', ed.pointer)
    : ed.input === 'mouse' && MOUSE[ed.mode] ? pointerHint(ed.mode, ed.pointer)
    : ed.mode === 'style' ? styleHint
    : ed.mode === 'pick' && ed.pick?.loc.k === 'cells' ? PICK_CELLS
    : ed.mode === 'pick' && ed.pick && ed.drawings.cellOf(ed.pick.loc) ? PICK_GRID
    : ed.mode === 'sketch' && ed.sketch.sel.length === 1 && ed.sketch.selected[0]?.k === 'line' ? SKETCH_LINE
    : ed.mode === 'sketch' && ed.sketch.sel.length ? SKETCH_SEL
    : HINTS[ed.mode],
  );
  // (said with the keys you set, see keymap.ts)
  const keys = $derived(ed.keysSaid(hint ?? '', ed.keyCtx, 'hint'));
  // Counts don't need to follow every keystroke: refresh them when typing pauses.
  let counts = $state({ words: 0, maths: 0, drawings: 0 });
  let countTimer: ReturnType<typeof setTimeout>;
  $effect(() => {
    ed.version;
    clearTimeout(countTimer);
    // (read without following it: the count it sets would start another)
    const some = untrack(() => counts.words || counts.maths);
    countTimer = setTimeout(() => (counts = ed.counts()), some ? 300 : 0);
    return () => clearTimeout(countTimer);
  });
</script>

<footer class="status">
  {#key name}
    <span class="mode m-{ed.noteEd.note ? 'label' : ed.mode}" in:fly={{ y: 6, duration: 160 }}>{name}</span>
  {/key}
  {#if ed.message}
    <span class="msg" in:fly={{ x: -8, duration: 160 }}>{ed.message}</span>
  {:else if vault.trouble}
    <span class="msg trouble" title={vault.trouble}>{ed.keysSaid(vault.trouble, 'all')}</span>
  {:else if ed.tips.text}
    <span class="tip" in:fade={{ duration: 300 }}><span class="tag">tip</span>{ed.tips.text}</span>
  {:else}
    <!-- (cut off in a narrow window: the whole of it on hover) -->
    <span class="keys" title={keys}>{keys}</span>
  {/if}
  <span class="spacer"></span>
  <!-- (the toolbar shows the note's name) -->
  {#if !ed.config.ui.toolbar}
    <span class="file" data-tip={ed.files.savedWhere} data-tip-key="ctrl+s">
      {ed.shownName}{#if ed.dirty}<span class="dot" class:warn={!ed.file.path} in:fly={{ y: -4, duration: 150 }}>●</span>{/if}
    </span>
  {/if}
  <span class="stat">{counts.words}w · {counts.maths}∑ · {counts.drawings}↗</span>
  <!-- (on paper: the page the caret is on) -->
  {#if ed.sheets.paged && ed.caret && ed.sheets.pitch}
    <span class="pg" data-tip="the page the caret is on" data-tip-key="\pagesetup">p. {Math.min(ed.sheets.count, Math.floor(ed.caret.r.y / ed.sheets.pitch) + 1)}/{ed.sheets.count}</span>
  {/if}
  <span class="pos">{ed.b + 1}:{ed.o + 1}</span>
</footer>

<style>
  .status {
    display: flex;
    align-items: center;
    gap: 12px;
    height: 26px;
    padding-right: 12px;
    font-family: var(--mono);
    font-size: 12px;
    background: var(--panel);
    border-top: 1px solid var(--border);
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
  }
  .mode {
    align-self: stretch;
    display: flex;
    align-items: center;
    padding: 0 12px;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: var(--bg);
    background: var(--mode-text);
    transition: background-color 200ms ease;
  }
  .m-math, .m-palette { background: var(--mode-math); }
  .m-pick, .m-style, .m-hint, .m-label, .m-sketch { background: var(--mode-arrow); }
  .keys { overflow: hidden; text-overflow: ellipsis; }
  .msg { color: var(--fg); }
  .trouble { color: var(--danger); overflow: hidden; text-overflow: ellipsis; }
  .tip { color: var(--muted); }
  .tip .tag { margin-right: 8px; padding: 0 5px; border: 1px solid var(--border); border-radius: 3px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; }
  .spacer { flex: 1; }
  .pos { color: var(--fg); }
  .file { color: var(--fg); }
  .dot { margin-left: 6px; font-size: 9px; color: var(--muted); vertical-align: 1px; }
  .dot.warn { color: var(--arrow); }
</style>
