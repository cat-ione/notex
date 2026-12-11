<script lang="ts">
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { keepInside } from '$lib/geom';
  import { parseHex } from '$lib/textcolour';
  import type { Editor } from '$lib/editor.svelte';

  // The colour picker: a colour for the selected text, or for its highlight. None, the inks
  // (which follow the theme), more colours, those you chose lately, a colour typed as #rrggbb,
  // or any colour from the system's dialog. Arrows choose and enter takes one; a click or a tap
  // takes it at once.
  let { ed }: { ed: Editor } = $props();

  const p = $derived(ed.formatting.picker);
  const colours = $derived(p ? ed.formatting.pickerColours(p.mode) : []);
  let sel = $state(0);
  let typed = $state('');
  let el = $state<HTMLDivElement>();
  let field = $state<HTMLInputElement>();
  const COLS = 5;

  // (each time it opens: the colour chosen first, nothing typed; the field ready for keys, not on a touch screen, where it would bring up the keyboard)
  $effect(() => {
    if (!p) return;
    sel = 0;
    typed = '';
    if (ed.pointer !== 'touch') queueMicrotask(() => field?.focus());
  });

  const pos = $derived.by(() => {
    if (!p) return { x: 0, y: 0 };
    const w = el?.offsetWidth ?? 220, h = el?.offsetHeight ?? 160;
    return { x: keepInside(p.x, w, innerWidth), y: keepInside(p.y, h, innerHeight) };
  });

  const swatch = (c: string | null) => (c === null ? 'transparent' : c.startsWith('#') ? c : `var(--ink-${c})`);
  const named = (c: string | null) => (c === null ? (p?.mode === 'text' ? 'no colour' : 'usual highlight') : c);
  const hex = $derived(parseHex(typed));

  function close() {
    ed.formatting.picker = null;
    // (back to the note, keys and all)
    field?.blur();
    ed.touch();
  }

  // (keys typed here are the field's, never the note's)
  function onkey(e: KeyboardEvent) {
    e.stopPropagation();
    const n = colours.length;
    const k = e.key;
    if (k === 'Escape') close();
    else if (k === 'Enter') ed.formatting.pick(hex ?? colours[sel] ?? null);
    else if (k === 'ArrowRight' && !typed) sel = (sel + 1) % n;
    else if (k === 'ArrowLeft' && !typed) sel = (sel - 1 + n) % n;
    else if (k === 'ArrowDown') sel = Math.min(n - 1, sel + COLS);
    else if (k === 'ArrowUp') sel = Math.max(0, sel - COLS);
    else return;
    e.preventDefault();
  }

  // a press outside closes it (one on it doesn't reach the note: the selection stays as it is;
  // and the press that opened it, from the ring, doesn't count)
  function outside(e: PointerEvent) {
    if (p && el && e.timeStamp > p.since && !el.contains(e.target as Node)) close();
  }
</script>

<svelte:window onpointerdown={outside} />

{#if p}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="cpick"
    bind:this={el}
    role="dialog"
    tabindex="-1"
    aria-label={p.mode === 'text' ? 'text colour' : 'highlight colour'}
    style="left: {pos.x}px; top: {pos.y}px;"
    onmousedown={(e) => { if (e.target !== field) { e.stopPropagation(); e.preventDefault(); } }}
    transition:fly={{ y: -4, duration: 120, easing: cubicOut }}
  >
    <div class="title">{p.mode === 'text' ? 'text colour' : 'highlight colour'}</div>
    <div class="grid">
      {#each colours as c, i (c ?? 'none')}
        <button
          class="sw"
          class:sel={i === sel && !hex}
          class:none={c === null}
          class:hl={p.mode === 'highlight'}
          style="--c: {swatch(c)}"
          aria-label={named(c)}
          data-tip={named(c)}
          onclick={() => ed.formatting.pick(c)}
        >{#if p.mode === 'highlight' && c !== null}<span>ab</span>{:else if c === null}<span>×</span>{/if}</button>
      {/each}
    </div>
    <div class="row">
      <span class="sigil">#</span>
      <input bind:this={field} bind:value={typed} onkeydown={onkey} placeholder="rrggbb" spellcheck="false" aria-label="colour as #rrggbb" onpaste={(e) => e.stopPropagation()} />
      {#if hex}<span class="preview" style="--c: {hex}"></span>{/if}
      <!-- (any colour, from the system's own dialog) -->
      <label class="other" data-tip="any colour">
        other…
        <input type="color" onchange={(e) => ed.formatting.pick((e.currentTarget as HTMLInputElement).value.toLowerCase())} />
      </label>
    </div>
  </div>
{/if}

<style>
  .cpick {
    position: fixed;
    z-index: 41;
    padding: 8px 10px 10px;
    font-family: var(--mono);
    font-size: 12px;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 6px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.4);
    user-select: none;
  }
  .title {
    color: var(--muted);
    margin-bottom: 6px;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(5, 30px);
    gap: 6px;
  }
  .sw {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    border: 1px solid var(--border);
    background: var(--c);
    cursor: pointer;
    padding: 0;
    color: var(--fg);
    font: inherit;
  }
  /* a highlight: the colour behind some text, as it will look */
  .sw.hl {
    border-radius: 4px;
    background: color-mix(in srgb, var(--c) 45%, transparent);
  }
  .sw.none {
    background: none;
    color: var(--muted);
  }
  .sw.sel,
  .sw:hover {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 8px;
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 2px 6px;
  }
  .row:focus-within {
    border-color: var(--accent);
  }
  .sigil {
    color: var(--accent);
  }
  .row input:not([type='color']) {
    width: 7ch;
    flex: 1;
    min-width: 0;
    background: none;
    border: 0;
    outline: none;
    color: var(--fg);
    font: inherit;
    padding: 0;
  }
  .preview {
    width: 14px;
    height: 14px;
    border-radius: 3px;
    background: var(--c);
  }
  .other {
    color: var(--muted);
    cursor: pointer;
    white-space: nowrap;
  }
  .other:hover {
    color: var(--accent);
  }
  .other input {
    width: 0;
    height: 0;
    opacity: 0;
    border: 0;
    padding: 0;
  }
  /* (an input under 16px makes a phone zoom in on it) */
  @media (pointer: coarse) {
    .row input:not([type='color']) {
      font-size: 16px;
    }
  }
</style>
