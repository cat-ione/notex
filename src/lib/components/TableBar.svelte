<script lang="ts">
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { innerWidth } from 'svelte/reactivity/window';
  import type { Editor } from '$lib/editor.svelte';
  import { EDGE_NAME, SHADES, type TableWhat } from '$lib/editor/tables.svelte';
  import { TABLE_ACTIONS, TABLE_LINES } from '$lib/editor/shared';
  import type { Sides } from '$lib/tablegrid';
  import type { Edge } from '$lib/model';

  // A table's bar, over it, as a word processor's table tools: lines round and between the
  // cells (which lines, drawn in the style chosen; a style picked then draws those again in it,
  // as Google Docs does), shading, merging and splitting, rows and columns. It shows
  // when cells are selected (see the table bar setting), or when its handle at the table's
  // corner is clicked (or \celllines); each button's tooltip names its command, for the keys.
  let { ed }: { ed: Editor } = $props();

  const row = $derived(ed.mode === 'text' && !ed.noteEd.note ? ed.tables.tableRow() : null);
  const cells = $derived(!!row && !!ed.tables.cellSelection);
  const open = $derived(!!row && (ed.tables.barOpen || (cells && ed.config.ui.tableBar)));
  // (the lines last drawn round these cells: a style picked draws them again in it)
  const drawn = $derived(open ? ed.tables.drawnLines : null);
  // where the text of the caret's cell sits, across (its column's) and up and down (its own;
  // as a table's cells have it, in the middle)
  const place = $derived.by(() => {
    const r = open ? ed.tables.rect() : null;
    if (!r) return null;
    return { h: ed.doc.blocks[r.head].aligns?.[r.c0] ?? 'left', v: ed.doc.blocks[r.g.rows[r.i0]].cells?.[r.c0]?.v ?? 'middle' };
  });
  // (the page scrolled: where the bar goes again, as the table is somewhere else in view)
  let scrolls = $state(0);
  $effect(() => {
    const sc = open ? ed.page?.parentElement : null;
    if (!sc) return;
    const moved = () => scrolls++;
    sc.addEventListener('scroll', moved, { passive: true });
    return () => sc.removeEventListener('scroll', moved);
  });
  // where the table is on the page (measured again after each layout: see caret), and the part
  // of the page in view
  const at = $derived.by(() => {
    void ed.caret, innerWidth.current, ed.doc.blocks.length, scrolls;
    if (!row || !ed.page) return null;
    const head = ed.doc.blocks[row.table];
    const t = head && ed.page.querySelector(`.ntable[data-table="${head.id}"]`);
    if (!t) return null;
    const p = ed.page.getBoundingClientRect(), r = t.getBoundingClientRect(), v = ed.page.parentElement?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
    return { x: r.left - p.left, y: r.top - p.top, h: r.height, pageLeft: p.left, viewTop: v.top - p.top, viewBottom: v.bottom - p.top };
  });
  // (kept in the window by its own width)
  let width = $state(0), height = $state(0);
  // above the table; with no room for it there in view, under it; with none there either (a
  // long table), at the top of the view, over the rows there
  const pos = $derived.by(() => {
    if (!at) return { top: 0, below: false };
    if (at.y - 6 - height >= at.viewTop + 4) return { top: at.y - 6, below: false };
    if (at.y + at.h + 6 + height <= at.viewBottom - 4) return { top: at.y + at.h + 6, below: true };
    return { top: Math.max(at.y, at.viewTop + 4), below: true };
  });
  const left = $derived(at ? Math.max(8 - at.pageLeft, Math.min((innerWidth.current ?? window.innerWidth) - 8 - width - at.pageLeft, at.x)) : 0);

  const act = (what: TableWhat) => TABLE_ACTIONS.find((a) => a[0] === what)!;
  const tipOf = (name: string, desc: string) => ({ 'data-tip': desc, 'data-tip-key': `\\${name}`, 'aria-label': desc });
  const tip = (what: TableWhat) => tipOf(act(what)[1], act(what)[2]);
  const lineTip = (which: Sides) => {
    const l = TABLE_LINES.find((x) => x[0] === which)!;
    return tipOf(l[1], l[2]);
  };
  // (used, it stays open: a merge, say, leaves no cells selected, which opened it)
  const run = (f: () => void) => {
    ed.tables.barOpen = true;
    f();
    ed.touch();
  };
  const down = (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };
  // each kind of line button's lines: the grid's, the ones it draws solid
  const SEGS = { t: 'M2,2H14', b: 'M2,14H14', l: 'M2,2V14', r: 'M14,2V14', h: 'M2,8H14', v: 'M8,2V14' } as const;
  const DRAWS: Record<Sides, (keyof typeof SEGS)[]> = {
    all: ['t', 'b', 'l', 'r', 'h', 'v'], outside: ['t', 'b', 'l', 'r'], inside: ['h', 'v'], insideh: ['h'], insidev: ['v'],
    top: ['t'], bottom: ['b'], left: ['l'], right: ['r'], none: [],
  };
  const SIDES: Sides[] = ['all', 'outside', 'inside', 'insideh', 'insidev', 'top', 'bottom', 'left', 'right', 'none'];
  const STYLES: Edge[] = ['thin', 'thick', 'double', 'dashed', 'dotted', 'none'];
  // the rows and columns buttons: a grid, the strip added (or taken away) filled
  const STRIPS: Partial<Record<TableWhat, string>> = { 'row^': 'M2,2H14V6H2Z', 'row+': 'M2,10H14V14H2Z', 'col<': 'M2,2H6V14H2Z', 'col+': 'M10,2H14V14H10Z', 'row-': 'M2,6H14V10H2Z', 'col-': 'M6,2H10V14H6Z' };
</script>

{#snippet lineIcon(which: Sides)}
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    {#each Object.entries(SEGS) as [k, d] (k)}<path class:faint={!DRAWS[which].includes(k as keyof typeof SEGS)} {d} />{/each}
  </svg>
{/snippet}
{#snippet styleIcon(s: Edge)}
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    {#if s === 'double'}<path d="M2,6.5H14M2,9.5H14" />
    {:else if s === 'none'}<path class="faint dashed" d="M2,8H14" /><path d="M4,12L12,4" />
    {:else}<path class={s} d="M2,8H14" />{/if}
  </svg>
{/snippet}
{#snippet stripIcon(what: TableWhat)}
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path class="fill" class:del={what.endsWith('-')} d={STRIPS[what]} />
    <path class="faint" d="M2,2H14V14H2ZM2,6H14M2,10H14M6,2V14M10,2V14" />
  </svg>
{/snippet}
{#snippet alignIcon(h: 'left' | 'center' | 'right')}
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path d={h === 'left' ? 'M3,4H13M3,8H9M3,12H11' : h === 'center' ? 'M3,4H13M5,8H11M4,12H12' : 'M3,4H13M7,8H13M5,12H13'} />
  </svg>
{/snippet}
{#snippet placeIcon(v: 'top' | 'middle' | 'bottom')}
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path class="faint" d="M2,2H14V14H2Z" />
    <path d={v === 'top' ? 'M5,5H11' : v === 'middle' ? 'M5,8H11' : 'M5,11H11'} />
  </svg>
{/snippet}

{#if row && at && !open}
  <!-- the table's handle: its bar -->
  <button class="thandle" style="left: {at.x - 20}px; top: {at.y}px;" data-tip="the table bar: lines, shading, rows and columns" data-tip-key="\celllines" aria-label="table bar" onmousedown={down} onclick={() => run(() => ((ed.tables.barOpen = true), ed.learned('table-bar')))}>
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M2,2H14V14H2ZM2,6H14M8,6V14" /></svg>
  </button>
{/if}
{#if open && at}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="tbar" role="toolbar" aria-label="table" tabindex="-1" bind:offsetWidth={width} bind:offsetHeight={height} class:below={pos.below} style="left: {left}px; top: {pos.top}px;" onmousedown={down} transition:fly={{ y: 4, duration: 120, easing: cubicOut }}>
    <div class="line">
      <div class="group">
        {#each SIDES as s (s)}<button class:on={drawn === s} {...lineTip(s)} onclick={() => run(() => ed.tables.lines(s))}>{@render lineIcon(s)}</button>{/each}
      </div>
      <div class="group">
        {#each STYLES as s (s)}
          <button class:on={ed.tables.lineStyle === s} aria-pressed={ed.tables.lineStyle === s} data-tip={s === 'none' ? 'take lines away' : s === 'thin' ? 'draw lines thin, as lines usually are' : `draw lines ${EDGE_NAME[s]}`} data-tip-key="\linestyle" aria-label={s === 'none' ? 'no line' : `${EDGE_NAME[s]} lines`} onclick={() => run(() => ed.tables.setLineStyle(s))}>{@render styleIcon(s)}</button>
        {/each}
      </div>
      <div class="group">
        <button class="txt" data-tip="not shaded" data-tip-key="\shading" aria-label="not shaded" onclick={() => run(() => ed.tables.shade(undefined))}>⊘</button>
        {#each SHADES as [c, name] (c)}
          <button class="shade" data-tip="shade the cells {name}" data-tip-key="\shading" aria-label="{name} shading" onclick={() => run(() => ed.tables.shade(c))}><span style="background: {c}"></span></button>
        {/each}
      </div>
    </div>
    <div class="line">
      <div class="group">
        <button class="txt" disabled={!cells} {...tip('merge')} onclick={() => run(() => ed.tables.tableCommand('merge'))}>merge</button>
        <button class="txt" {...tip('split')} onclick={() => run(() => ed.tables.tableCommand('split'))}>split</button>
      </div>
      <div class="group">
        {#each ['left', 'center', 'right'] as const as h (h)}<button class:on={place?.h === h} {...tip(h)} onclick={() => run(() => ed.tables.tableCommand(h))}>{@render alignIcon(h)}</button>{/each}
        {#each ['top', 'middle', 'bottom'] as const as v (v)}<button class:on={place?.v === v} {...tip(`v-${v}`)} onclick={() => run(() => ed.tables.tableCommand(`v-${v}`))}>{@render placeIcon(v)}</button>{/each}
      </div>
      <div class="group">
        {#each ['row^', 'row+', 'col<', 'col+', 'row-', 'col-'] as const as w (w)}<button class:danger={w.endsWith('-')} {...tip(w)} onclick={() => run(() => ed.tables.tableCommand(w))}>{@render stripIcon(w)}</button>{/each}
      </div>
      <div class="group">
        <button class="txt" {...tip('even')} onclick={() => run(() => ed.tables.tableCommand('even'))}>even</button>
        <button class="txt" {...tip('fit')} onclick={() => run(() => ed.tables.tableCommand('fit'))}>fit</button>
        <button class="txt danger" {...tip('table-')} onclick={() => run(() => ed.tables.tableCommand('table-'))}>delete</button>
        <button class="txt" data-tip="close the table bar" data-tip-key="esc" aria-label="close the table bar" onclick={() => run(() => (ed.tables.barOpen = false, ed.anchor = null))}>✕</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .tbar {
    position: absolute;
    z-index: 7;
    transform: translateY(-100%);
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 2px;
    font-family: var(--mono);
    font-size: 11px;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 6px;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
    white-space: nowrap;
    user-select: none;
    width: max-content;
    max-width: calc(100vw - 16px);
  }
  .tbar.below {
    transform: none;
  }
  .line,
  .group {
    display: flex;
    flex-wrap: wrap;
    gap: 1px;
  }
  .line + .line {
    border-top: 1px solid var(--border);
    padding-top: 2px;
  }
  .group + .group {
    border-left: 1px solid var(--border);
    padding-left: 2px;
    margin-left: 1px;
  }
  button {
    display: grid;
    place-items: center;
    min-width: 22px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: none;
    color: var(--muted);
    font: inherit;
    cursor: pointer;
    transition: background-color 80ms ease, color 80ms ease;
  }
  button.txt {
    padding: 0 5px;
  }
  button:hover:not(:disabled) {
    background: var(--sel-bg);
    color: var(--fg);
  }
  button:disabled {
    opacity: 0.4;
    cursor: default;
  }
  button.on {
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }
  button.danger:hover {
    color: var(--ink-red);
  }
  .shade span {
    width: 11px;
    height: 11px;
    border-radius: 2px;
    border: 1px solid var(--border);
  }
  svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.4;
  }
  svg .faint {
    opacity: 0.3;
    stroke-width: 1;
  }
  svg .thick {
    stroke-width: 2.6;
  }
  svg .dashed {
    stroke-dasharray: 3 2;
  }
  svg .dotted {
    stroke-dasharray: 1 2;
    stroke-linecap: round;
  }
  svg .fill {
    fill: var(--accent);
    opacity: 0.5;
    stroke: none;
  }
  svg .fill.del {
    fill: var(--ink-red);
  }
  .thandle {
    position: absolute;
    z-index: 6;
    width: 16px;
    min-width: 16px;
    height: 16px;
    border: 1px solid var(--border);
    background: var(--panel);
    opacity: 0.7;
  }
  .thandle:hover {
    opacity: 1;
  }
  @media print {
    .tbar,
    .thandle {
      display: none;
    }
  }
  :global(html.nx-print) .tbar,
  :global(html.nx-print) .thandle {
    display: none;
  }
</style>
