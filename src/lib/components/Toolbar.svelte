<script lang="ts">
  // The toolbar: the things otherwise behind keys, each showing its keys when hovered. At its
  // left, the notes explorer shown or hidden (in the browser), and the files menu under the
  // note's name: new, open, recent notes, save… It fades while you type and comes back when
  // the mouse moves; it can be hidden (▴, the settings, or \toolbar).
  import { onMount, tick } from 'svelte';
  import type { Editor } from '$lib/editor.svelte';
  import { usesLibrary } from '$lib/vault.svelte';
  import { shownName } from '$lib/library';

  let { ed }: { ed: Editor } = $props();

  /** Faded while typing (until the mouse moves). */
  let quiet = $state(false);
  let bar: HTMLElement | undefined = $state();

  /**
   * The buttons' words shown only while they all fit beside the note's name (else just their
   * symbols): measured with the words in, at once taken out again if they don't fit, before
   * anything is drawn.
   */
  function fit() {
    if (!bar) return;
    bar.classList.remove('compact');
    const kids = [...bar.children] as HTMLElement[];
    const style = getComputedStyle(bar);
    const gap = parseFloat(style.columnGap) || 0;
    const need = kids.reduce((w, k) => w + (k.classList.contains('spacer') ? 0 : k.getBoundingClientRect().width + parseFloat(getComputedStyle(k).marginLeft) + parseFloat(getComputedStyle(k).marginRight)), 0) + gap * (kids.length - 1) + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    bar.classList.toggle('compact', need > bar.clientWidth + 0.5);
  }
  // (again when the name or the buttons change: a table's button says ▾ in a table)
  $effect(() => {
    void ed.file.name;
    void ed.menus.inTable;
    void ed.sketch.on;
    tick().then(fit);
  });

  type Button = { id: string; glyph: string; label?: string; tip: string; keys?: string; run: (at: DOMRect) => unknown };
  const insert: Button[] = [
    { id: 'math', glyph: '$', label: 'math', tip: 'a formula ($$ for a centred one)', keys: '$', run: () => ed.mode === 'text' && ed.insertMath(false) },
    { id: 'draw', glyph: '✎', label: 'draw', tip: 'draw: arrows, boxes, circles… (alt+drag draws an arrow)', keys: 'ctrl+d', run: (at) => ed.openDrawMenu(at) },
    // (in a table: that table's rows, columns and alignment)
    { id: 'table', glyph: '▦', label: 'table', tip: 'a table (tab: next cell, enter: new row)', run: (at) => ed.menus.openTableMenu(at) || ed.tables.insertTable() },
    { id: 'image', glyph: '▣', label: 'image', tip: 'an image (or paste / drop one)', run: () => ed.clipboard.chooseImages() },
    { id: 'diagram', glyph: '◇', label: 'diagram', tip: 'a diagram: boxes, arrows, the pen', run: () => ed.sketch.insertDiagram() },
    // (on: drawing on the note; a pen draws on it anyway)
    { id: 'pen', glyph: '✐', label: 'pen', tip: 'draw on the note (a pen draws on it anyway)', keys: 'ctrl+shift+d', run: () => ed.sketch.toggleFree() },
  ];
  const right: Button[] = [
    { id: 'find', glyph: '/', label: 'find', tip: 'find', keys: 'ctrl+f', run: () => ed.finder.openFind() },
    { id: 'pdf', glyph: '⎙', label: 'pdf', tip: 'save as a PDF file', keys: 'ctrl+p', run: () => ed.paper.exportPdf() },
    { id: 'settings', glyph: '⚙', tip: 'settings', keys: 'ctrl+,', run: () => (ed.showSettings = true) },
    { id: 'help', glyph: '?', tip: 'keyboard shortcuts', keys: 'F1', run: () => (ed.showHelp = !ed.showHelp) },
    { id: 'hide', glyph: '▴', tip: 'hide the toolbar (settings or \\toolbar bring it back)', run: () => ed.toggleBar('toolbar') },
  ];

  // A button acts without taking the caret away from the page. It closes whatever menu or
  // panel is open first; its own (open) one it just closes.
  const press = (e: MouseEvent, b: Button) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.button !== 0) return;
    const open = ed.openByToolbar;
    ed.closeMenus();
    if (open === b.id) return;
    b.run((e.currentTarget as HTMLElement).getBoundingClientRect());
  };

  onMount(() => {
    const typed = (e: KeyboardEvent) => {
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) quiet = true;
    };
    const moved = () => (quiet = false);
    window.addEventListener('keydown', typed, true);
    window.addEventListener('mousemove', moved, true);
    // (a wider or narrower window: the words fit, or don't)
    const resized = new ResizeObserver(() => fit());
    if (bar) resized.observe(bar);
    return () => {
      window.removeEventListener('keydown', typed, true);
      window.removeEventListener('mousemove', moved, true);
      resized.disconnect();
    };
  });
</script>

{#snippet button(b: Button)}
  {@const here = (b.id === 'table' && ed.menus.inTable) || (b.id === 'pen' && ed.sketch.on?.kind === 'free')}
  <button class="b b-{b.id}" class:glyph={!b.label} class:here onmousedown={(e) => press(e, b)} onclick={(e) => e.preventDefault()} data-tip={here ? (b.id === 'pen' ? 'stop drawing on the note' : 'this table: rows, columns, alignment') : b.tip} data-tip-key={here ? (b.id === 'pen' ? 'esc' : 'right-click a cell') : b.keys} aria-label={here ? (b.id === 'pen' ? 'stop drawing' : 'this table') : b.tip}>
    <span class="g">{b.glyph}</span>{#if b.label}<span class="l">{b.label}</span>{/if}{#if here && b.id === 'table'}<span class="caret">▾</span>{/if}
  </button>
{/snippet}

<header class="toolbar" class:quiet={quiet && ed.config.ui.fadeToolbar} bind:this={bar}>
  {#if usesLibrary()}
    <!-- (the notes explorer, a tree of the folders and notes at the left) -->
    <button
      class="b glyph b-explorer"
      class:here={ed.ws.showExplorer}
      onmousedown={(e) => press(e, { id: 'explorer', glyph: '☰', tip: '', run: () => ed.ws.toggleExplorer(false) })}
      onclick={(e) => e.preventDefault()}
      data-tip={ed.ws.showExplorer ? 'hide the notes explorer' : 'show the notes explorer: your folders and notes'}
      data-tip-key="ctrl+shift+e"
      aria-label="notes explorer"
      aria-pressed={ed.ws.showExplorer}
    ><span class="g">☰</span></button>
  {/if}
  <!-- the files menu, under the note's name -->
  <button class="b note b-files" class:here={ed.openByToolbar === 'files'} onmousedown={(e) => press(e, { id: 'files', glyph: '≡', tip: '', run: (at) => ed.menus.openFilesMenu(at) })} onclick={(e) => e.preventDefault()} data-tip={`files: new, open, recent, save… · ${ed.files.savedWhere === 'not saved' ? 'this note is not saved yet' : `saved ${ed.files.savedWhere}`}`} aria-label="files" aria-haspopup="menu">
    <span class="name">{shownName({ name: ed.file.name, title: '' })}</span><span class="dot" class:off={!ed.dirty}>●</span><span class="chev">▾</span>
  </button>
  <span class="sep"></span>
  {#each insert as b (b.id)}{@render button(b)}{/each}
  <span class="spacer"></span>
  {#each right as b (b.id)}{@render button(b)}{/each}
</header>

<style>
  .toolbar {
    /* over the panels' backdrops: a button works while one is open (and closes it) */
    position: relative;
    z-index: 35;
    display: flex;
    align-items: center;
    gap: 2px;
    height: 30px;
    padding: 0 8px;
    font-family: var(--mono);
    font-size: 12px;
    font-variant-ligatures: none;
    background: var(--bg);
    border-bottom: 1px solid var(--border);
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    transition: opacity 400ms ease;
  }
  .toolbar.quiet {
    opacity: 0;
    transition-duration: 900ms;
  }
  .b {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 22px;
    padding: 0 8px;
    border: none;
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  .b:hover {
    background: var(--sel-bg);
    color: var(--fg);
  }
  .b:hover .g { color: var(--accent); }
  .g { color: var(--muted); }
  .b.glyph { padding: 0 7px; }
  /* a button that acts on where the caret is (the table button, in a table) */
  .b.here { color: var(--fg); }
  .b.here .g { color: var(--accent); }
  .caret, .chev { font-size: 9px; margin-left: -2px; }
  .note { color: var(--fg); max-width: 28ch; }
  .note .name { overflow: hidden; text-overflow: ellipsis; }
  /* (its place is kept when saved: the buttons after it don't move) */
  .dot { font-size: 8px; color: var(--muted); }
  .dot.off { visibility: hidden; }
  .sep {
    width: 1px;
    height: 14px;
    margin: 0 6px;
    background: var(--border);
  }
  .spacer { flex: 1; }
  /* the words don't all fit (see fit): the symbols only, and what still doesn't fit (a phone)
     a swipe along it away */
  .toolbar:global(.compact) .l { display: none; }
  .toolbar:global(.compact) .note { max-width: 16ch; }
  .toolbar:global(.compact) {
    overflow-x: auto;
    scrollbar-width: none;
  }
  .toolbar:global(.compact) > :global(*) {
    flex-shrink: 0;
  }
</style>
