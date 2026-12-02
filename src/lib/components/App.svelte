<script lang="ts">
  // The window: the toolbar, the panes side by side (see NotePane.svelte), the status bar, and
  // the panels (the notes, settings, help, a note's history). The bars and the panels are for
  // the active pane's note (ws.ed); keys go to it, the pointer to the pane it's pressed in.
  import { onMount } from 'svelte';
  import { fade } from 'svelte/transition';
  import { Workspace } from '$lib/workspace.svelte';
  import * as C from '$lib/config';
  import { isDesktop, setWindowTitle } from '$lib/files';
  import { base } from '$app/paths';
  import NotePane from './NotePane.svelte';
  import Tooltip from './Tooltip.svelte';
  import StatusLine from './StatusLine.svelte';
  import Toolbar from './Toolbar.svelte';
  import PdfProgress from './PdfProgress.svelte';
  import Help from './Help.svelte';
  import Settings from './Settings.svelte';
  import NotesPanel from './NotesPanel.svelte';

  const ws = new Workspace();
  const ed = $derived(ws.ed);

  /** Shown only when asked for (a note's history): loaded then, and once the page is idle. */
  const HistoryPanel = () => import('./HistoryPanel.svelte');

  onMount(() => {
    // layout experiments: window.__nx (see $lib/dev)
    if (import.meta.env.DEV || location.search.includes('lab')) import('$lib/dev').then((d) => d.install(ws));
    const on = <K extends keyof WindowEventMap>(type: K, f: (e: WindowEventMap[K]) => void) => {
      window.addEventListener(type, f, { passive: false });
      return () => window.removeEventListener(type, f);
    };
    const offs = [
      // keys or the mouse, whichever was used last (bare modifiers, as for alt+drag, aren't typing)
      on('keydown', (e) => {
        if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) ws.input = 'keys';
        ws.ed.key(e);
      }),
      on('pointerdown', (e) => {
        ws.input = 'mouse';
        ws.pointer = e.pointerType === 'pen' || e.pointerType === 'touch' ? e.pointerType : 'mouse';
      }),
      on('copy', (e) => ws.ed.clipboard.copy(e, false)),
      on('cut', (e) => ws.ed.clipboard.copy(e, true)),
      on('paste', (e) => ws.ed.clipboard.paste(e)),
      // no browser menu (Back, Reload, Inspect…): the page and drawings have their own;
      // text fields keep theirs, for spelling and the like
      on('contextmenu', (e) => {
        if (!(e.target as Element | null)?.closest?.('input, textarea, [contenteditable="true"]')) e.preventDefault();
      }),
      // Pick up config edits made in an external editor.
      on('focus', () => isDesktop() && ws.loadConfig()),
    ];
    // put away (another tab, the window closed): every note saved, and a version kept for its history
    const away = () => document.visibilityState === 'hidden' && ws.editors.forEach((e) => void e.files.persist().then(() => e.history.keep(false)));
    document.addEventListener('visibilitychange', away);
    offs.push(() => document.removeEventListener('visibilitychange', away));
    void ws.loadConfig();
    ws.ed.files.initLibrary();
    // offline (see src/service-worker.ts): the built site in a browser, not the desktop app
    if (!import.meta.env.DEV && !isDesktop() && 'serviceWorker' in navigator) navigator.serviceWorker.register(`${base}/service-worker.js`).catch(() => {});
    setTimeout(() => ('requestIdleCallback' in window ? requestIdleCallback(() => void HistoryPanel(), { timeout: 5000 }) : HistoryPanel()), 3000);
    return () => offs.forEach((off) => off());
  });

  // the window's look (the bars, the panels): the active note's settings
  $effect(() => {
    if (!ed.paper.printing) C.applyConfig(ed.config);
  });

  $effect(() => {
    setWindowTitle(`${ed.dirty ? '● ' : ''}${ed.file.name} — notex`);
  });
</script>

<div class="shell">
  <Tooltip {ed} />
  {#if ed.config.ui.toolbar}
    <Toolbar {ed} />
  {/if}
  <div class="work">
    {#each ws.panes as p (p.id)}
      {#if p.kind === 'note'}
        <NotePane ed={p.ed} />
      {/if}
    {/each}
  </div>

  <!-- (what the status bar says, said to a screen reader as it changes) -->
  <div class="sr-only" aria-live="polite" role="status">{ed.message}</div>
  {#if ed.config.ui.statusBar}
    <StatusLine {ed} />
  {:else if ed.message}
    <!-- (no status bar: what it would say, for a moment) -->
    <div class="toast" transition:fade={{ duration: 150 }}>{ed.message}</div>
  {/if}

  {#if ws.showNotes}
    <NotesPanel {ed} />
  {/if}

  {#if ws.showSettings}
    <Settings {ed} />
  {/if}

  {#if ed.history.open}
    {#await HistoryPanel() then P}<P.default {ed} />{/await}
  {/if}

  {#if ed.paper.pdfMaking}
    <PdfProgress {ed} />
  {:else if ed.paper.printing}
    <div class="veil"><span>saving PDF…</span></div>
  {/if}

  {#if ws.showHelp}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="help-wrap" transition:fade={{ duration: 120 }} onmousedown={(e) => e.target === e.currentTarget && (ws.showHelp = false)}>
      <Help {ed} />
    </div>
  {/if}
</div>

<style>
  .shell {
    height: 100vh;
    display: flex;
    flex-direction: column;
    background: var(--bg);
    color: var(--fg);
  }
  .work {
    flex: 1;
    display: flex;
    min-height: 0;
  }
  .help-wrap {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    background: var(--scrim);
    z-index: 20;
  }
  /* there for a screen reader only */
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .toast {
    position: fixed;
    right: 14px;
    bottom: 12px;
    z-index: 20;
    max-width: min(60ch, 80vw);
    padding: 5px 10px;
    border: 1px solid var(--border);
    border-radius: 5px;
    background: var(--panel);
    color: var(--fg);
    font-family: var(--mono);
    font-size: 12px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
    pointer-events: none;
  }
  .veil {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: grid;
    place-items: center;
    background: var(--bg);
    color: var(--muted);
    font-family: var(--mono);
  }
  @media print {
    .shell {
      display: block;
      height: auto;
    }
    .shell > :global(:not(.work)) {
      display: none !important;
    }
    .work {
      display: block;
    }
  }
</style>
