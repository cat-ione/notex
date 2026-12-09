<script lang="ts">
  // The palette (\ or ctrl+k): the commands for where it opened, filtered by what's typed, by
  // the caret (see Commands in editor/palette.svelte.ts for what it lists and does).
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import type { Editor } from '$lib/editor.svelte';
  import { marked } from '$lib/match';
  import { previewHtml } from '$lib/math/preview';
  import { mouseMoved } from '$lib/geom';

  /** `pane`: the note's pane, which the palette's list fits inside. */
  let { ed, pane }: { ed: Editor; pane?: HTMLElement } = $props();
  /** A command's description, its keys said as you set them (in the place the palette opened from). */
  const said = (desc: string) => ed.keysSaid(desc, ed.palette?.ctx === 'math' ? 'math' : ed.palette?.ctx === 'style' ? 'style' : 'text');

  /** A name in runs of matched and unmatched letters, for the palette to mark what was typed. */
  function matched(name: string, q: string): [string, boolean][] {
    const hit = new Set(marked(name, q));
    const out: [string, boolean][] = [];
    [...name].forEach((ch, i) => {
      const last = out.at(-1);
      if (last && last[1] === hit.has(i)) last[0] += ch;
      else out.push([ch, hit.has(i)]);
    });
    return out;
  }

  // The palette lists every command; the highlighted one is kept in view as the arrows move it.
  let paletteList = $state<HTMLDivElement>();
  // (as wide as it needs; near the page's right edge it moves left rather than being squeezed)
  let paletteBox = $state<HTMLDivElement>();
  let paletteShift = $state(0);
  $effect(() => {
    void ed.drawings.paletteAnchor?.x, void ed.commands.paletteItems.length, void ed.palette?.query;
    const page = ed.page;
    if (!paletteBox || !page) return;
    const w = paletteBox.offsetWidth, x = ed.drawings.paletteAnchor?.x ?? 0;
    paletteShift = Math.max(0, Math.min(x, page.clientWidth - 8 - w)) - x;
  });
  $effect(() => {
    void ed.palette?.sel, void ed.palette?.query;
    paletteList?.querySelector('.opt.sel')?.scrollIntoView({ block: 'nearest' });
  });

  /** Where in the palette's query a point is: before the first letter whose middle is past it. */
  function queryAt(el: HTMLElement, x: number): number {
    const chs = [...el.querySelectorAll<HTMLElement>('.qch')];
    const i = chs.findIndex((c) => {
      const r = c.getBoundingClientRect();
      return x < r.left + r.width / 2;
    });
    return i < 0 ? chs.length : i;
  }
  /** A press on the palette's query: the caret there (shift: the selection to it), a drag selects. */
  function queryDown(e: MouseEvent) {
    if (e.button !== 0 || !ed.palette) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    if (e.detail === 2) return ed.commands.queryWordAtCaret();
    if (e.detail >= 3) return void ed.commands.paletteKey('C-a');
    ed.commands.queryTo(queryAt(el, e.clientX), e.shiftKey);
    const move = (m: MouseEvent) => ed.palette && ed.commands.queryTo(queryAt(el, m.clientX), true);
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }
  const SIGIL = { math: 'ƒ', text: '❯', draw: '✎', style: '✎', ref: '↗', note: '[[', cite: '[@', folder: '▸' };
  /** What the palette is for, shown before anything is typed (with the mouse), and before what's typed. */
  const WHAT: Record<string, [string, string]> = { draw: ['draw', ''], ref: ['refer to', 'refer to '], note: ['a note', ''], cite: ['a source', ''], folder: ['move to a folder', 'move to '] };
</script>

{#if ed.palette && ed.drawings.paletteAnchor}
  {@const at = ed.drawings.paletteAnchor}
  {@const qs = ed.commands.querySel}
  <!-- (below the caret, or above when there's more room there; its list shrinks to fit between the bars) -->
  {@const y = (ed.page?.getBoundingClientRect().top ?? 0) + at.y}
  {@const box = pane?.getBoundingClientRect()}
  {@const below = (box?.bottom ?? window.innerHeight) - 8 - (y + at.h + 6)}
  {@const above = y - 6 - (box?.top ?? 0) - 8}
  {@const up = below < 300 && above > below}
  {@const room = Math.max(44, Math.min(264, (up ? above : below) - 40))}
  <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
  <div
    class="palette"
    bind:this={paletteBox}
    style="left: {at.x + paletteShift}px; top: {up ? at.y - 6 : at.y + at.h + 6}px; {up ? 'transform: translateY(-100%);' : ''}"
    transition:fly={{ y: up ? 6 : -6, duration: 140, easing: cubicOut }}
    onmousedown={(e) => (e.stopPropagation(), e.preventDefault())}
  >
    <!-- (typing filters it; opened by a click, it says what it is until something is typed) -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="prompt" onmousedown={queryDown}><span class="sigil">{SIGIL[ed.palette.ctx]}</span> {#if ed.input === 'mouse' && !ed.palette.query}<span class="what">{ed.palette.ctx === 'note' && ed.palette.open === 'pane' ? 'a note in a new pane' : ed.palette.ctx === 'note' && ed.palette.open ? 'open a note' : (WHAT[ed.palette.ctx]?.[0] ?? 'commands')}</span>{:else}{WHAT[ed.palette.ctx]?.[1] ?? '\\'}{#each [...ed.palette.query] as c, i (i)}{#if i === ed.palette.at}<span class="blink">▏</span>{/if}<span class="qch" class:qsel={qs && i >= qs[0] && i < qs[1]}>{c}</span>{/each}{#if ed.palette.at >= ed.palette.query.length}<span class="blink">▏</span>{/if}{/if}</div>
    <div class="opts" bind:this={paletteList} style:max-height="{room}px" role="listbox" aria-label={ed.palette.ctx === 'note' ? 'notes' : ed.palette.ctx === 'cite' ? 'sources' : 'commands'}>
    {#each ed.commands.paletteItems as item, i (item.name)}
      {#if item.rule}<div class="rule"></div>{/if}
      <div class="opt" class:sel={i === ed.palette.sel} role="option" tabindex="-1" aria-selected={i === ed.palette.sel} aria-label="{item.name}: {said(item.desc)}" onmousemove={(e) => mouseMoved(e) && ed.palette && ed.palette.sel !== i && (ed.palette.sel = i)} onclick={() => ed.commands.pickPalette(i)}>
        <span class="name">{#if item.draw && ed.palette.ctx !== 'draw'}<span class="pen">✎</span>{/if}{#each matched(item.name, ed.palette.query) as [part, hit], k (k)}<span class:hit>{part}</span>{/each}</span><span class="desc" title={said(item.desc)}>{said(item.desc)}</span>{#if item.tex}<span class="glyph" aria-hidden="true">{@html previewHtml(item.tex)}</span>{/if}
      </div>
    {:else}
      <div class="opt empty">{ed.palette.ctx === 'math' ? `insert \\${ed.palette.query}` : ed.palette.ctx === 'note' && !ed.palette.open ? (ed.palette.query ? `link to a new note: ${ed.palette.query}` : 'type a note’s name') : ed.palette.ctx === 'folder' ? (ed.palette.query ? `a new folder: ${ed.palette.query}` : 'no other folders yet: type a name for one') : 'no match'}</div>
    {/each}
    </div>
  </div>
{/if}

<style>
  .palette {
    position: absolute;
    z-index: 6;
    /* (one width, whatever's listed: it doesn't jump about as you type) */
    width: min(380px, calc(100vw - 24px));
    font-family: var(--mono);
    font-size: 12.5px;
    line-height: 1.5;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 6px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.4);
    overflow: hidden;
  }
  .prompt {
    padding: 6px 10px;
    border-bottom: 1px solid var(--border);
    color: var(--fg);
  }
  .sigil {
    color: var(--accent);
    margin-right: 4px;
  }
  .blink {
    color: var(--accent);
    animation: blink 1s steps(1) infinite;
  }
  /* (the caret in what's typed takes no room: the letters don't move as it does) */
  .prompt .blink {
    display: inline-block;
    width: 0;
  }
  .prompt {
    cursor: text;
    user-select: none;
  }
  .qsel {
    background: var(--text-sel);
  }
  .opts {
    max-height: 264px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  /* a thin thumb, no track; brighter under the mouse */
  .opts::-webkit-scrollbar {
    width: 7px;
  }
  .opts::-webkit-scrollbar-track {
    background: transparent;
  }
  .opts::-webkit-scrollbar-thumb {
    background: var(--border);
    background-clip: padding-box;
    border: 2px solid transparent;
    border-radius: 4px;
  }
  .opts:hover::-webkit-scrollbar-thumb {
    background-color: var(--muted);
  }
  @supports (-moz-appearance: none) {
    .opts {
      scrollbar-width: thin;
      scrollbar-color: var(--border) transparent;
    }
  }
  .opt {
    display: flex;
    justify-content: space-between;
    gap: 24px;
    padding: 2px 10px;
    color: var(--muted);
    cursor: pointer;
    transition: background-color 80ms ease;
  }
  .prompt .what {
    color: var(--muted);
  }
  .opt .name {
    flex: none;
    white-space: nowrap;
    color: var(--fg);
  }
  /* what it does: on the one line, cut short (all of it on hover) */
  .opt .desc {
    min-width: 0;
    margin-left: auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* what a math command makes, typeset small at the end of its line */
  .opt .glyph {
    flex: none;
    width: 3.6em;
    margin-left: -12px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--fg);
    font-size: 12px;
  }
  .opt.sel {
    background: var(--sel-bg);
  }
  .opt.sel .name {
    color: var(--accent);
  }
  /* the letters typed */
  .opt .name .hit {
    color: var(--accent);
    font-weight: 700;
  }
  .opt.sel .name::before {
    content: '› ';
  }
  .opt .pen {
    color: var(--arrow);
    margin-right: 4px;
  }
  .opt.empty {
    font-style: italic;
  }
  /* (between what fits where the caret is and the rest) */
  .palette .rule {
    height: 1px;
    margin: 3px 0;
    background: var(--border);
  }
  @keyframes blink {
    50% {
      opacity: 0;
    }
  }
  :global(html.nx-print) .palette {
    display: none;
  }
</style>
