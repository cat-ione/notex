<script lang="ts">
  // While drawing: the tools, the style (colour, width, dashes, fill) and done, in a bar at the
  // top of the page. Every button shows its key when hovered. Big enough for a finger on a
  // touch screen.
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import type { Editor } from '$lib/editor.svelte';
  import { INKS, inkVar } from '$lib/marks';
  import { TOOLS, type Tool } from '$lib/sketch/sketcher.svelte';
  import { WIDTHS, isBox, markPath, marksOf, nextDash, sidesOf, turnsOf, type BoxShape, type EndMark, type LineShape, type Marks } from '$lib/sketch/shapes';
  import Icon from './Icon.svelte';

  let { ed }: { ed: Editor } = $props();
  const sk = $derived(ed.sketch);

  // the style shown: the selected shape's, else what new shapes get
  const one = $derived(sk.selected.length === 1 ? sk.selected[0] : null);
  const color = $derived(one ? (one.color ?? '') : sk.color);
  const width = $derived(one ? (one.width ?? 2) : sk.width);
  const dash = $derived(one ? (one.dash ?? false) : sk.dash);
  // a selected line's marks, at its start, middle and end
  const line = $derived(sk.selected.find((s): s is LineShape => s.k === 'line'));
  const marks = $derived(line ? marksOf(line) : null);
  // (a polygon selected: its sides, a side fewer or more; corners of its own count as its sides; a spiral: its turns)
  const polygon = $derived(sk.selected.find((s): s is BoxShape => s.k === 'polygon') ?? sk.selected.find((s): s is BoxShape => s.k === 'spiral'));
  const spiral = $derived(polygon?.k === 'spiral');
  const sides = $derived(polygon ? (spiral ? turnsOf(polygon) : (polygon.pts?.length ?? sidesOf(polygon))) : 0);
  // what the right-click menu offers only for what's selected (a line bent or curved, an arc made a
  // pie slice, shapes grouped, turned, their crossings marked), here too, so it isn't only in the menu
  const CONTEXT = ['bend', 'curve', 'form', 'pie', 'round', 'sign', 'turn', 'crossings', 'group', 'ungroup'];
  const extra = $derived(sk.sel.length ? sk.actions().filter((a) => CONTEXT.includes(a.name)) : []);
  const ENDS: { at: keyof Marks; key: string; tip: string }[] = [
    { at: 'a', key: '<', tip: 'mark at the start' },
    { at: 'mid', key: 'm', tip: 'mark in the middle' },
    { at: 'b', key: '>', tip: 'mark at the end' },
    { at: 'bends', key: ',', tip: 'mark at each bend' },
  ];
  // (a mark at the bends only for a line that has some)
  const ends = $derived(line?.via?.length ? ENDS : ENDS.filter((e) => e.at !== 'bends'));
  /** A mark's look on its button: a short line with the mark where it goes. */
  const markIcon = (at: keyof Marks, m: EndMark | null | undefined) => {
    const a = { x: 3, y: 8 }, b = { x: 27, y: 8 };
    if (!m) return { line: `M${a.x},8L${b.x},8`, d: '', filled: false };
    // (at the bends: a line bent in the middle, the mark at its corner)
    if (at === 'bends') {
      const p = markPath(m, { x: 3, y: 13 }, { x: 15, y: 4 }, 1.25);
      return { line: 'M3,13L15,4L27,13', d: p.d, filled: p.filled };
    }
    const p = at === 'a' ? markPath(m, b, a, 1.25) : at === 'b' ? markPath(m, a, b, 1.25) : markPath(m, a, { x: 15, y: 8 }, 1.25, true);
    return { line: `M${at === 'a' ? a.x + p.back : a.x},8L${at === 'b' ? b.x - p.back : b.x},8`, d: p.d, filled: p.filled };
  };
  const fill = $derived(one ? isBox(one) && !!one.fill : sk.fill);

  const down = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const act = (f: () => void) => (e: Event) => {
    down(e);
    f();
    ed.touch();
  };
  const NAMES: Record<Tool, string> = { select: 'select', pen: 'pen', marker: 'highlighter', line: 'line', arrow: 'arrow', rect: 'box', ellipse: 'ellipse', diamond: 'diamond', polygon: 'polygon', arc: 'arc', brace: 'brace', spiral: 'spiral', point: 'point', text: 'text', plot: 'graph', eraser: 'eraser' };
  const fingers = $derived(ed.config.sketch.touch);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="sbar" onpointerdown={down} onmousedown={down} transition:fly={{ y: -6, duration: 140, easing: cubicOut }}>
  {#if sk.on?.kind === 'block'}<span class="where">diagram</span>{/if}
  <div class="group">
    {#each TOOLS as t (t.tool)}
      <button class:on={sk.tool === t.tool} aria-pressed={sk.tool === t.tool} data-tip={t.desc} data-tip-key={t.num ? `${t.key} / ${t.num}` : t.key} aria-label={NAMES[t.tool]} onpointerdown={act(() => ((sk.tool = t.tool), t.tool !== 'select' && (sk.sel = [])))}><Icon name={t.tool} /></button>
    {/each}
  </div>
  <div class="group">
    {#each INKS as c (c)}
      <button class="ink" class:on={color === c} aria-pressed={color === c} data-tip="{c || 'text'} colour" data-tip-key="c / shift+c" aria-label="{c || 'text'} colour" onpointerdown={act(() => sk.restyle({ color: c }))}>
        <span style="background: {c ? inkVar(c) : 'var(--fg)'}"></span>
      </button>
    {/each}
  </div>
  <div class="group">
    {#each WIDTHS as w (w)}
      <button class:on={width === w} aria-pressed={width === w} data-tip={['thin', 'normal', 'bold'][w - 1]} data-tip-key="w" aria-label="{['thin', 'normal', 'bold'][w - 1]} lines" onpointerdown={act(() => sk.restyle({ width: w }))}>
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><line x1="3" y1="8" x2="13" y2="8" style="stroke-width: {[1, 2, 3.5][w - 1]}" /></svg>
      </button>
    {/each}
    <!-- (solid, dashed, dotted and round again) -->
    <button class:on={!!dash} aria-pressed={!!dash} data-tip={dash === 'dot' ? 'dotted (press for solid)' : dash ? 'dashed (press for dotted)' : 'dashed'} data-tip-key="-" aria-label={dash === 'dot' ? 'dotted' : 'dashed'} onpointerdown={act(() => sk.restyle({ dash: nextDash(dash) }))}>
      {#if dash === 'dot'}<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><line class="dots" x1="3" y1="8" x2="13" y2="8" /></svg>{:else}<Icon name="dash" />{/if}
    </button>
    <button class:on={fill} aria-pressed={fill} data-tip="filled (boxes, ellipses, diamonds)" data-tip-key="f" aria-label="filled" onpointerdown={act(() => sk.restyle({ fill: !fill }))}><Icon name="fill" /></button>
  </div>
  {#if polygon}
    <div class="group sides">
      <button data-tip={spiral ? 'a turn fewer' : 'a side fewer'} data-tip-key="shift+n" aria-label={spiral ? 'a turn fewer' : 'a side fewer'} onpointerdown={act(() => sk.moreSides(-1))}>−</button>
      <span class="count" aria-label="{sides} {spiral ? 'turns' : 'sides'}">{sides}</span>
      <button data-tip={spiral ? 'a turn more' : 'a side more'} data-tip-key="n" aria-label={spiral ? 'a turn more' : 'a side more'} onpointerdown={act(() => sk.moreSides(1))}>+</button>
    </div>
  {/if}
  {#if extra.length}
    <div class="group context">
      {#each extra as a (a.name)}
        <button class="word" data-tip={a.desc} data-tip-key={ed.keyShown(a.keys[0], 'sketch')} aria-label={a.desc} onpointerdown={act(() => a.run())}>{a.name}</button>
      {/each}
    </div>
  {/if}
  {#if marks}
    <div class="group">
      {#each ends as e (e.at)}
        {@const ic = markIcon(e.at, marks[e.at])}
        <button class="mark" class:on={!!marks[e.at]} data-tip="{e.tip}: {marks[e.at] ?? 'none'} (press for the next)" data-tip-key={e.key} aria-label="{e.tip}: {marks[e.at] ?? 'none'}" onpointerdown={act(() => sk.cycleMark(e.at))}>
          <svg viewBox="0 0 30 16" width="24" height="13" aria-hidden="true"><path d={ic.line} />{#if ic.d}<path class:filled={ic.filled} d={ic.d} />{/if}</svg>
        </button>
      {/each}
    </div>
  {/if}
  <div class="group">
    <button data-tip="undo" data-tip-key="ctrl+z" aria-label="undo" onpointerdown={act(() => ed.undo())}><Icon name="undo" /></button>
    <button data-tip="redo" data-tip-key="ctrl+y" aria-label="redo" onpointerdown={act(() => ed.redo())}><Icon name="redo" /></button>
    <button class="danger" disabled={!sk.sel.length} data-tip="delete the selection" data-tip-key="del" aria-label="delete" onpointerdown={act(() => sk.removeSelected())}><Icon name="delete" /></button>
  </div>
  {#if sk.penSeen || matchMedia('(pointer: coarse)').matches}
    <div class="group">
      <!-- (fingers: draw, or scroll and leave the drawing to the pen) -->
      <button class:on={sk.touchDraws} aria-pressed={sk.touchDraws} data-tip={sk.touchDraws ? 'fingers draw (tap to make them scroll)' : 'fingers scroll (tap to make them draw)'} aria-label="fingers draw" onpointerdown={act(() => ed.setConfig('sketch.touch', sk.touchDraws ? 'scroll' : 'draw'))}>
        ☝{#if fingers === 'auto'}<span class="auto">a</span>{/if}
      </button>
    </div>
  {/if}
  <button class="done" data-tip="back to the text" data-tip-key="esc" onpointerdown={act(() => sk.exit())}>done</button>
</div>

<style>
  /* (centred; on a narrow window, on as many rows as it takes: none of it out of sight) */
  /* (at the top of its pane) */
  .sbar {
    position: absolute;
    top: 8px;
    left: 8px;
    right: 8px;
    margin: 0 auto;
    width: fit-content;
    z-index: 30;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 2px;
    padding: 3px;
    font-family: var(--mono);
    font-size: 12px;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 7px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
    white-space: nowrap;
    user-select: none;
    touch-action: none;
  }
  /* (drawing on the note: no label, the tools first) */
  .sbar > .group:first-child {
    padding-left: 0;
    border-left: 0;
  }
  .where {
    padding: 0 8px 0 6px;
    color: var(--mode-arrow);
    letter-spacing: 0.04em;
  }
  .group {
    display: flex;
    gap: 1px;
    padding-left: 3px;
    border-left: 1px solid var(--border);
  }
  button {
    display: grid;
    place-items: center;
    position: relative;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: 5px;
    background: none;
    color: var(--muted);
    font: inherit;
    cursor: pointer;
    transition: background-color 80ms ease, color 80ms ease;
  }
  button:hover:not(:disabled) {
    background: var(--sel-bg);
    color: var(--fg);
  }
  button.on {
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }
  button:disabled {
    opacity: 0.35;
    cursor: default;
  }
  button.danger:hover:not(:disabled) {
    color: var(--ink-red);
  }
  button.done {
    width: auto;
    margin-left: 4px;
    padding: 0 10px;
    color: var(--fg);
    border: 1px solid var(--border);
  }
  svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.3;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  svg .filled {
    fill: currentColor;
  }
  svg .dots {
    stroke-width: 1.8;
    stroke-dasharray: 0 3.3;
  }
  /* (a line's marks: wider buttons, the line across them) */
  .mark {
    width: auto;
    padding: 0 4px;
  }
  /* (what's done to the selection, by its name) */
  .word {
    width: auto;
    padding: 0 6px;
    font-family: var(--mono);
    font-size: 11.5px;
  }
  /* a polygon's sides: − 5 + (in the middle, as tall as the buttons beside it) */
  .sides .count {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 1.6em;
    font-family: var(--mono);
    font-size: 12px;
    color: var(--muted);
  }
  .ink span {
    width: 11px;
    height: 11px;
    border-radius: 50%;
  }
  .ink.on {
    background: var(--sel-bg);
  }
  .ink.on span {
    box-shadow: 0 0 0 2px var(--panel), 0 0 0 3px currentColor;
  }
  .auto {
    position: absolute;
    right: 2px;
    bottom: 1px;
    font-size: 8px;
  }
  /* a finger: bigger targets */
  @media (pointer: coarse) {
    button {
      width: 36px;
      height: 36px;
    }
    .sbar {
      top: 40px;
    }
  }
</style>
