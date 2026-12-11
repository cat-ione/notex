<script lang="ts">
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { innerWidth } from 'svelte/reactivity/window';
  import { MARK_NAME, type Editor } from '$lib/editor.svelte';
  import { INKS, MARK_KINDS, inkVar } from '$lib/marks';

  // A small toolbar over the selected drawing: one click for what its menu (and its keys)
  // can do. The tooltips name the key for each, and the wheel shortcuts.
  let { ed }: { ed: Editor } = $props();

  const at = $derived(ed.mouse.barAt);
  // its width, all on one row if the window has room (it wraps only when it hasn't), and its
  // middle moved in from the window's edges by half of it
  let width = $state(0);
  const left = $derived(at ? Math.max(8 + width / 2 - at.pageLeft, Math.min((innerWidth.current ?? window.innerWidth) - 8 - width / 2 - at.pageLeft, at.x)) : 0);
  // (above the drawing, its bottom there: wrapped onto more rows, it's taller than the room
  // made for it, and kept from going over the window's top)
  let height = $state(0);
  const top = $derived(at ? (at.below ? at.y : Math.max(at.y, 4 + height - at.pageTop)) : 0);
  const id = $derived(ed.styling);
  const mark = $derived(id ? ed.doc.marks.find((m) => m.id === id) : undefined);
  const arrow = $derived(id ? ed.doc.arrows.find((a) => a.id === id) : undefined);
  const acts = $derived(id && at ? ed.drawings.drawingActions(id) : []);
  // tooltip for an action (see Tooltip): what it does, its key, how else to do it
  const tip = (name: string, more = '') => {
    const a = acts.find((x) => x.name === name);
    // (the buttons show a symbol: what they do is their name, for a screen reader)
    return a ? { 'data-tip': a.desc, 'data-tip-key': ed.keyShown(a.keys[0], 'style'), 'data-tip-more': more, 'aria-label': a.desc } : { 'aria-label': name };
  };
  const down = (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };
  // the arrowheads button shows what it is now
  const HEADS = { end: '→', both: '↔', none: '—' } as const;
</script>

{#snippet kindIcon(k: string)}
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    {#if k === 'box'}<rect x="2" y="3.5" width="12" height="9" rx="1.5" />
    {:else if k === 'circle'}<ellipse cx="8" cy="8" rx="6" ry="4.6" />
    {:else if k === 'underline'}<text x="8" y="10" text-anchor="middle">a</text><line x1="2.5" y1="13" x2="13.5" y2="13" />
    {:else if k === 'highlight'}<rect class="fill" x="2" y="4" width="12" height="8" rx="1" /><text x="8" y="10.5" text-anchor="middle">a</text>
    {:else if k === 'brace'}<path d="M2,5 Q2,8 5,8 H6.5 Q8,8 8,11 Q8,8 9.5,8 H11 Q14,8 14,5" />
    {:else if k === 'leftbrace'}<path d="M11,2 Q8,2 8,5 V6.5 Q8,8 5,8 Q8,8 8,9.5 V11 Q8,14 11,14" />
    {:else if k === 'rightbrace'}<path d="M5,2 Q8,2 8,5 V6.5 Q8,8 11,8 Q8,8 8,9.5 V11 Q8,14 5,14" />
    {:else if k === 'note'}<text x="8" y="8" text-anchor="middle">a</text><line class="note" x1="3.5" y1="12.5" x2="12.5" y2="12.5" />
    {:else}<text x="8" y="11" text-anchor="middle">a</text><line x1="2.5" y1="8.5" x2="13.5" y2="8.5" />{/if}
  </svg>
{/snippet}

{#if at && id && (mark || arrow)}
  {@const d = mark ?? arrow!}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="dbar"
    class:below={at.below}
    bind:offsetWidth={width}
    bind:offsetHeight={height}
    style="left: {left}px; top: {top}px;"
    onmousedown={down}
    oncontextmenu={(e) => { e.preventDefault(); e.stopPropagation(); ed.menus.openDrawingMenu(id, e.clientX, e.clientY); }}
    transition:fly={{ y: at?.below ? -4 : 4, duration: 120, easing: cubicOut }}
  >
    {#if mark}
      <div class="group">
        {#each MARK_KINDS as k (k)}
          <button class:on={mark.kind === k} aria-pressed={mark.kind === k} data-tip={MARK_NAME[k]} aria-label={MARK_NAME[k]} data-tip-key="t / shift+t" data-tip-more="or scroll over it" onclick={() => ed.mouse.setMarkKind(id, k)}>{@render kindIcon(k)}</button>
        {/each}
      </div>
    {:else if arrow}
      <div class="group">
        <button class="txt" {...tip('heads')} onclick={() => ed.mouse.runAction(id, 'heads')}>{HEADS[arrow.head]}</button>
        <button class="txt" {...tip('reverse')} onclick={() => ed.mouse.runAction(id, 'reverse')}>⇄</button>
        <button class="txt" class:on={arrow.bend === 0 && !arrow.skew} {...tip('straight', 'scroll near it to bend it')} onclick={() => ed.mouse.runAction(id, 'straight')}>⌒</button>
        <button class="txt" class:on={arrow.boxed} aria-pressed={!!arrow.boxed} {...tip('boxes')} aria-label="boxed ends" onclick={() => ed.mouse.runAction(id, 'boxes')}>▢</button>
      </div>
    {/if}
    <div class="group">
      {#each INKS as c (c)}
        <button class="ink" class:on={(d.color ?? '') === c} aria-pressed={(d.color ?? '') === c} data-tip="{c || 'default'} colour" aria-label="{c || 'default'} colour" data-tip-key="c" data-tip-more="or shift+scroll over it" onclick={() => ed.mouse.setInk(id, c)}>
          <span style="background: {inkVar(c)}"></span>
        </button>
      {/each}
    </div>
    <div class="group">
      <button class="txt" class:on={d.dash} aria-pressed={!!d.dash} {...tip('dash')} aria-label="dashed line" onclick={() => ed.mouse.runAction(id, 'dash')}>┄</button>
      <button class="txt" {...tip('note', 'or double-click it')} onclick={() => ed.mouse.runAction(id, 'note')}>✎</button>
      {#if d.note}
        <!-- (a note moved by hand: over the text, or the lines make room for it) -->
        <button class="txt" class:on={!!d.note.room} aria-pressed={!!d.note.room} {...tip('room')} aria-label="room in the text for the note" onclick={() => ed.mouse.runAction(id, 'room')}>⇕</button>
      {/if}
      {#if mark}
        <button class="txt" {...tip('target', 'or drag the shape onto it')} onclick={() => ed.mouse.runAction(id, 'target')}>⌖</button>
      {:else}
        <button class="txt" {...tip('start', 'or drag its start dot')} onclick={() => ed.mouse.runAction(id, 'start')}>⇤</button>
        <button class="txt" {...tip('tip', 'or drag its tip dot')} onclick={() => ed.mouse.runAction(id, 'tip')}>⇥</button>
      {/if}
      <button class="txt danger" {...tip('delete', 'or middle-click it')} onclick={() => ed.mouse.deleteDrawing(id)}>✕</button>
    </div>
  </div>
{/if}

<style>
  .dbar {
    position: absolute;
    z-index: 7;
    transform: translate(-50%, -100%);
    display: flex;
    gap: 2px;
    padding: 2px;
    font-family: var(--mono);
    font-size: 12px;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 6px;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
    white-space: nowrap;
    user-select: none;
    /* as wide as it is (not narrowed by being near the page's edge: it's moved in instead);
       a narrow window: on two rows rather than past its edge */
    width: max-content;
    flex-wrap: wrap;
    justify-content: center;
    max-width: calc(100vw - 16px);
  }
  .dbar.below {
    transform: translate(-50%, 0);
  }
  .group {
    display: flex;
    gap: 1px;
  }
  .group + .group {
    border-left: 1px solid var(--border);
    padding-left: 2px;
  }
  button {
    display: grid;
    place-items: center;
    width: 22px;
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
  button:hover {
    background: var(--sel-bg);
    color: var(--fg);
  }
  button.on {
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }
  button.danger:hover {
    color: var(--ink-red);
  }
  svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.3;
  }
  svg text {
    fill: currentColor;
    stroke: none;
    font-size: 9px;
    font-family: var(--mono);
  }
  svg .fill {
    fill: currentColor;
    opacity: 0.3;
    stroke: none;
  }
  /* (a bare note's: a line of small writing under the letter) */
  svg .note {
    stroke-dasharray: 2 1.2;
  }
  .ink span {
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }
  .ink.on {
    background: var(--sel-bg);
  }
  .ink.on span {
    box-shadow: 0 0 0 2px var(--panel), 0 0 0 3px currentColor;
  }
</style>
