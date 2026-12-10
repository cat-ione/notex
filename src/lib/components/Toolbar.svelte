<script lang="ts">
  // The toolbar: the things otherwise behind keys, each showing its keys when hovered. At its
  // left, the notes explorer shown or hidden, and the file menu: new, open, recent notes,
  // save… It fades while you type and comes back when
  // the mouse moves; it can be hidden (▴, the settings, or \toolbar).
  import { onMount, tick } from 'svelte';
  import type { Editor } from '$lib/editor.svelte';
  import { keepsNotes } from '$lib/vault.svelte';
  import type { AllowKey } from '$lib/config';
  import { touchFirst } from '$lib/onboarding';

  let { ed }: { ed: Editor } = $props();

  /** Faded while typing (until the mouse moves): the explorer too (ws.quiet). */
  const quiet = $derived(ed.ws.quiet);
  let bar: HTMLElement | undefined = $state();

  /**
   * Faded out, the bar lets the note show where it was, instead of an empty strip: each pane's
   * page reaches up under it (and under the pane's name, faded with it), the bar still there,
   * unseen, till the mouse moves and brings it back. Either way what the panes show stays where
   * it is on the screen (see under).
   */
  let gone = false;
  $effect(() => {
    if (!(quiet && ed.config.ui.fadeToolbar)) {
      if (gone) under(false);
      return;
    }
    // (once it has faded: see .toolbar.quiet)
    const t = setTimeout(() => under(true), 900);
    return () => clearTimeout(t);
  });
  /**
   * Each pane's page reaching up to the top of the bar (`away`), or back below it and the pane's
   * name, scrolled by as much as it moved, or given room at its top for what can't be scrolled
   * (at the top of a note), so nothing on it moves; the room is taken away again as it goes back.
   */
  function under(away: boolean) {
    gone = away;
    // (not under a message about the last start, which stays)
    const top = away && bar && !document.querySelector('.shell > .before') ? bar.getBoundingClientRect().top : null;
    for (const el of document.querySelectorAll<HTMLElement>('.work .scroller, .work .pdf')) {
      const was = el.getBoundingClientRect().top;
      // (from where it is without reaching up)
      const reach = top === null ? 0 : Math.max(0, was - (parseFloat(el.style.marginTop) || 0) - top);
      el.style.marginTop = reach ? `${-reach}px` : '';
      // (what's covered at its top, when the bar and the pane's name come back: see PageLayout's caret)
      if (reach) el.dataset.under = String(reach);
      else delete el.dataset.under;
      const moved = el.getBoundingClientRect().top - was;
      if (!moved) continue;
      const to = el.scrollTop - (parseFloat(el.style.getPropertyValue('--bar-room')) || 0) + moved;
      el.style.setProperty('--bar-room', to < 0 ? `${-to}px` : '');
      el.scrollTop = Math.max(0, to);
    }
  }

  /**
   * The buttons' words shown only while they all fit beside the note's name (else just their
   * symbols): measured with the words in, at once taken out again if they don't fit, before
   * anything is drawn. On a touch screen, where a tooltip needs a hover no finger gives, the
   * words go small under the symbols instead (`stacked`).
   */
  const touch = touchFirst();
  function fit() {
    if (!bar) return;
    bar.classList.remove('compact', 'stacked');
    const kids = [...bar.children] as HTMLElement[];
    const style = getComputedStyle(bar);
    const gap = parseFloat(style.columnGap) || 0;
    const need = kids.reduce((w, k) => w + (k.classList.contains('spacer') ? 0 : k.getBoundingClientRect().width + parseFloat(getComputedStyle(k).marginLeft) + parseFloat(getComputedStyle(k).marginRight)), 0) + gap * (kids.length - 1) + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const over = need > bar.clientWidth + 0.5;
    bar.classList.toggle('compact', over);
    bar.classList.toggle('stacked', over && touch);
  }
  /** `short`: a word for a button that's only a symbol, under it when stacked. */
  type Button = { id: string; glyph: string; label?: string; short?: string; tip: string; keys?: string; run: (at: DOMRect) => unknown };
  const insert: Button[] = [
    { id: 'math', glyph: '$', label: 'math', tip: 'a formula ($$ for a centred one)', keys: '$', run: () => ed.mode === 'text' && ed.insertMath(false) },
    { id: 'draw', glyph: '✎', label: 'draw', tip: 'draw: arrows, boxes, circles… (alt+drag draws an arrow)', keys: 'ctrl+d', run: (at) => ed.openDrawMenu(at) },
    // (in a table: that table's rows, columns and alignment)
    { id: 'table', glyph: '▦', label: 'table', tip: 'a table (tab: next cell, enter: new row)', run: (at) => ed.menus.openTableMenu(at) || ed.tables.insertTable() },
    { id: 'image', glyph: '▣', label: 'image', tip: 'an image: from a file, a link, or in the line (or paste / drop one)', run: (at) => ed.menus.openImageMenu(at) },
    { id: 'diagram', glyph: '◇', label: 'diagram', tip: 'a diagram: boxes, arrows, the pen', run: () => ed.sketch.insertDiagram() },
    // (on: drawing on the note; a pen draws on it anyway)
    { id: 'pen', glyph: '✐', label: 'pen', tip: 'draw on the note (a pen draws on it anyway)', keys: 'ctrl+shift+d', run: () => ed.sketch.toggleFree() },
  ];
  // (what the note turns off isn't offered: the pen without drawing on the note, draw without annotations)
  const NEEDS: Record<string, AllowKey> = { pen: 'drawing', draw: 'annotations' };
  const shown = $derived(insert.filter((b) => !NEEDS[b.id] || ed.config.allow[NEEDS[b.id]]));
  // (again when the name or the buttons change: a table's button says ▾ in a table)
  const fits = $derived([ed.file.name, !!ed.menus.inTable, !!ed.sketch.on, shown.length].join('|'));
  $effect(() => {
    void fits;
    tick().then(fit);
  });
  // (every command: the palette, as \ and ctrl+k open it, there to be seen)
  const commands: Button = { id: 'commands', glyph: '\\', label: 'commands', tip: 'every command: type what you want (or press \\)', keys: 'ctrl+k', run: () => ed.openCommands() };
  const right: Button[] = [
    { id: 'find', glyph: '/', label: 'find', tip: 'find', keys: 'ctrl+f', run: () => ed.finder.openFind() },
    { id: 'pdf', glyph: '⎙', label: 'pdf', tip: 'save as a PDF file', keys: 'ctrl+p', run: () => ed.paper.askPdf() },
    { id: 'settings', glyph: '⚙', short: 'settings', tip: 'settings', keys: 'ctrl+,', run: () => (ed.showSettings = true) },
    { id: 'help', glyph: '?', short: 'help', tip: 'keyboard shortcuts', keys: 'F1', run: () => (ed.showHelp = !ed.showHelp) },
    { id: 'hide', glyph: '▴', short: 'hide', tip: 'hide the toolbar (settings or \\toolbar bring it back)', run: () => ed.toggleBar('toolbar') },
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
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) && !ed.ws.explorerFocused) ed.ws.quiet = true;
    };
    const moved = () => (ed.ws.quiet = false);
    window.addEventListener('keydown', typed, true);
    window.addEventListener('mousemove', moved, true);
    // (a wider or narrower window: the words fit, or don't)
    const resized = new ResizeObserver(() => fit());
    if (bar) resized.observe(bar);
    return () => {
      window.removeEventListener('keydown', typed, true);
      window.removeEventListener('mousemove', moved, true);
      resized.disconnect();
      // (hidden while away: the pages back where they go without it)
      if (gone) under(false);
    };
  });
</script>

{#snippet button(b: Button)}
  {@const here = (b.id === 'table' && ed.menus.inTable) || (b.id === 'pen' && ed.sketch.on?.kind === 'free') || (b.id === 'commands' && ed.openByToolbar === 'commands')}
  <button class="b b-{b.id}" class:glyph={!b.label} class:here onmousedown={(e) => press(e, b)} onclick={(e) => e.preventDefault()} data-tip={here ? (b.id === 'pen' ? 'stop drawing on the note' : 'this table: rows, columns, alignment') : b.tip} data-tip-key={here ? (b.id === 'pen' ? 'esc' : 'right-click a cell') : b.keys} aria-label={here ? (b.id === 'pen' ? 'stop drawing' : 'this table') : b.tip}>
    <span class="g">{b.glyph}</span>{#if b.label}<span class="l">{b.label}</span>{:else if b.short}<span class="l short">{b.short}</span>{/if}{#if here && b.id === 'table'}<span class="caret">▾</span>{/if}
  </button>
{/snippet}

<header class="toolbar" class:quiet={quiet && ed.config.ui.fadeToolbar} bind:this={bar}>
  {#if keepsNotes()}
    <!-- (the notes explorer, a tree of the folders and notes at the left) -->
    <button
      class="b glyph b-explorer"
      class:here={ed.ws.showExplorer}
      onmousedown={(e) => press(e, { id: 'explorer', glyph: '☰', tip: '', run: () => ed.ws.toggleExplorer(false) })}
      onclick={(e) => e.preventDefault()}
      data-tip="notes"
      data-tip-key="ctrl+shift+e"
      aria-label="notes explorer"
      aria-pressed={ed.ws.showExplorer}
    ><span class="g">☰</span><span class="l short">notes</span></button>
  {/if}
  <button class="b b-files" class:here={ed.openByToolbar === 'files'} onmousedown={(e) => press(e, { id: 'files', glyph: '', tip: '', run: (at) => ed.menus.openFilesMenu(at) })} onclick={(e) => e.preventDefault()} aria-label="file" aria-haspopup="menu">
    <span class="word">file</span>
  </button>
  <button class="b b-format" class:here={ed.openByToolbar === 'format'} onmousedown={(e) => press(e, { id: 'format', glyph: '', tip: '', run: (at) => ed.menus.openFormatMenu(at) })} onclick={(e) => e.preventDefault()} data-tip="bold, italic, alignment…" aria-label="format" aria-haspopup="menu">
    <span class="word">format</span>
  </button>
  {@render button(commands)}
  <span class="sep"></span>
  {#each shown as b (b.id)}{@render button(b)}{/each}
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
  .caret { font-size: 9px; margin-left: -2px; }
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
  .toolbar:global(.compact) {
    overflow-x: auto;
    scrollbar-width: none;
  }
  .toolbar:global(.compact) > :global(*) {
    flex-shrink: 0;
  }
  /* (a symbol's word: only under it, when stacked) */
  .l.short { display: none; }
  /* a touch screen's narrow bar: each word small under its symbol, to read without a hover */
  .toolbar:global(.stacked) {
    height: 40px;
  }
  .toolbar:global(.stacked) .b {
    flex-direction: column;
    justify-content: center;
    gap: 1px;
    height: 36px;
    padding: 0 6px;
  }
  .toolbar:global(.stacked) .g {
    font-size: 14px;
    line-height: 1.1;
  }
  .toolbar:global(.stacked) .l,
  .toolbar:global(.stacked) .l.short {
    display: block;
    font-size: 9px;
    line-height: 1.1;
  }
</style>
