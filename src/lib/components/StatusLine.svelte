<script lang="ts">
  import { fade, fly } from 'svelte/transition';
  import { keyLabel, type Editor } from '$lib/editor.svelte';
  import { isPlot3d } from '$lib/sketch/plot';

  let { ed }: { ed: Editor } = $props();

  const LABEL: Record<string, string> = {
    text: 'TEXT', math: 'MATH', pick: 'DRAW', style: 'DRAW', hint: 'JUMP', palette: 'CMD', label: 'LABEL', sketch: 'SKETCH',
  };
  const HINTS: Record<string, string> = {
    text: '$ math · \\ commands · F1 help',
    math: '/ fraction · ^ _ scripts · \\ commands · tab next box · $ or esc exit math',
    pick: '←→↑↓ move · shift+↑↓ select more / less · shift+←→ extend · tab jump by letter · enter choose · esc cancel',
    hint: 'type a label to jump · esc cancel',
    palette: 'enter accept · ↑↓ choose · esc cancel',
    label: 'enter save · esc cancel',
    shape: '$ math · enter or esc done · shift+enter new line · ctrl+→ add a connected box',
    plot: 'enter new row · ↑↓ rows · backspace in an empty row removes it · esc done',
    sketch: 'v select · p pen · h highlighter · a arrow · r box · o ellipse · d diamond · t text · e eraser · s snapping · enter new box · esc done',
  };
  // drawing, with something selected
  const SKETCH_SEL = 'enter label · ctrl+→ add a connected box · ←→↑↓ move · del delete · c colour · w width · - dashes · f fill · ] [ bring forward / send back · ctrl+d copy · esc done';
  // drawing, with a 3D graph selected
  const TURN = 'drag inside to turn it · wheel to zoom · drag its edge to move it · alt+←→↑↓ turn · enter edit · del delete · esc done';
  const PAN = 'drag inside to pan · wheel or two fingers to zoom · drag its edge to move it · enter edit · esc done';
  // after a click: what the mouse can do (the keys again after a key)
  const MOUSE: Record<string, string> = {
    text: 'right-click for more · alt+drag draws an arrow, alt+shift+drag the most recent shape',
    math: 'click outside the formula to leave it · right-click for more',
    pick: 'click where it starts, then where it ends · esc cancel',
    palette: 'click one to choose · type to filter',
    style: 'drag its dots to reshape it · scroll over it to change its shape · click elsewhere when done',
    sketch: 'drag to draw · ctrl+drag to skip snapping · tap with a shape tool to place one · double-click to label · right-click for more · esc done',
  };
  // typing a note: NOTE, a label in a diagram: LABEL (in its math: MATH, as on the page)
  const name = $derived(ed.noteEd.note && ed.mode === 'text' ? (ed.noteEd.note.shape ? 'LABEL' : 'NOTE') : ed.mode === 'sketch' && ed.sketch.on?.kind === 'block' ? 'DIAGRAM' : LABEL[ed.mode]);
  // a drawing's keys, from the same table as its menu
  const styleHint = $derived(
    ed.mode === 'style' && ed.styling
      ? [
          ...(ed.drawings.stylingMark ? [] : ['↑↓←→ bend']),
          // (what the menu shows; the step-by-step keys are in the menu's tooltips and F1)
          ...ed.drawings.drawingActions(ed.styling).filter((a) => a.menu !== false && !a.keyOnly).map((a) => `${keyLabel(a.keys[0])} ${a.name}`),
          'enter done',
          'shift+f10 more',
        ].join(' · ')
      : '',
  );
  const keys = $derived(
    // (the command palette's keys, over a label being typed too)
    ed.mode === 'palette' && ed.palette?.ctx === 'note' && !ed.palette.open && ed.input !== 'mouse' ? 'enter links the note · ] links the name as typed · esc keeps the text as typed'
    : ed.mode === 'palette' ? (ed.input === 'mouse' ? MOUSE.palette : HINTS.palette)
    : ed.noteEd.note?.plot ? HINTS.plot
    : ed.noteEd.note && ed.mode === 'text' ? HINTS[ed.noteEd.note.shape ? 'shape' : 'label']
    : ed.mode === 'sketch' && ed.sketch.sel.length === 1 && ed.sketch.selected[0]?.k === 'plot' && ed.sketch.selected[0].label?.trim() ? (isPlot3d(ed.sketch.selected[0].label) ? TURN : PAN)
    : ed.mode === 'text' && !ed.config.allow.typing ? `typing is turned off for this note${ed.config.allow.drawing ? ' · draw with the pen or ctrl+shift+d' : ''} · \\pagesetup changes it`
    : ed.mode === 'text' && ed.sheets.canvas && ed.input === 'mouse' ? 'infinite canvas · draw anywhere · middle-drag or shift+wheel to move about · right-click for more'
    // (no alt+drag to tell of in a note without annotations)
    : ed.input === 'mouse' && ed.mode === 'text' && !ed.config.allow.annotations ? 'right-click for more'
    : ed.input === 'mouse' && MOUSE[ed.mode] ? MOUSE[ed.mode]
    : ed.mode === 'style' ? styleHint
    : ed.mode === 'sketch' && ed.sketch.sel.length ? SKETCH_SEL
    : HINTS[ed.mode],
  );
  // Counts don't need to follow every keystroke: refresh them when typing pauses.
  let counts = $state({ words: 0, maths: 0, drawings: 0 });
  let countTimer: ReturnType<typeof setTimeout>;
  $effect(() => {
    ed.version;
    clearTimeout(countTimer);
    countTimer = setTimeout(() => (counts = ed.counts()), counts.words || counts.maths ? 300 : 0);
    return () => clearTimeout(countTimer);
  });
</script>

<footer class="status">
  {#key name}
    <span class="mode m-{ed.noteEd.note ? 'label' : ed.mode}" in:fly={{ y: 6, duration: 160 }}>{name}</span>
  {/key}
  {#if ed.message}
    <span class="msg" in:fly={{ x: -8, duration: 160 }}>{ed.message}</span>
  {:else if ed.tipText}
    <span class="tip" in:fade={{ duration: 300 }}><span class="tag">tip</span>{ed.tipText}</span>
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
  .tip { color: var(--muted); }
  .tip .tag { margin-right: 8px; padding: 0 5px; border: 1px solid var(--border); border-radius: 3px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; }
  .spacer { flex: 1; }
  .pos { color: var(--fg); }
  .file { color: var(--fg); }
  .dot { margin-left: 6px; font-size: 9px; color: var(--muted); vertical-align: 1px; }
  .dot.warn { color: var(--arrow); }
</style>
