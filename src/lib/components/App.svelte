<script lang="ts">
  // The window: the toolbar, the panes side by side (see NotePane.svelte), the status bar, and
  // the panels (the notes, the notes explorer, settings, help, a note's history). The bars and
  // the panels are for the active pane's note (ws.ed); keys go to it, the pointer to the pane
  // it's pressed in.
  import { onMount } from 'svelte';
  import { fade } from 'svelte/transition';
  import { NOTE_DRAG, startTries, Workspace } from '$lib/workspace.svelte';
  import { keyName } from '$lib/editor.svelte';
  import { resolve } from '$lib/keymap';
  import { keepTabIn } from './keys';
  import * as C from '$lib/config';
  import { isDesktop, onWindowClose, setWindowTitle } from '$lib/files';
  import { keepsNotes, vault } from '$lib/vault.svelte';
  import { onSavedElsewhere } from '$lib/library';
  import { watchForUpdates } from '$lib/updates';
  import { APP_NAME } from '$lib/channel';
  import { base } from '$app/paths';
  import NotePane from './NotePane.svelte';
  import PdfPane from './PdfPane.svelte';
  import Tooltip from './Tooltip.svelte';
  import StatusLine from './StatusLine.svelte';
  import Toolbar from './Toolbar.svelte';
  import PdfProgress from './PdfProgress.svelte';
  import PdfDialog from './PdfDialog.svelte';
  import NoteSetup from './NoteSetup.svelte';
  import Onboarding from './Onboarding.svelte';
  import UpdateNotice from './UpdateNotice.svelte';
  import ResetDialog from './ResetDialog.svelte';
  import Scratchpad from './Scratchpad.svelte';
  import { needsOnboarding } from '$lib/onboarding';
  import Help from './Help.svelte';
  import Settings from './Settings.svelte';
  import NotesPanel from './NotesPanel.svelte';
  import Explorer from './Explorer.svelte';

  const ws = new Workspace();
  const ed = $derived(ws.ed);

  /** The bar between panes `k` and `k + 1` dragged: the two of them share their room differently. */
  function barDown(e: PointerEvent, k: number) {
    if (e.button !== 0) return;
    e.preventDefault();
    const bar = e.currentTarget as HTMLElement;
    bar.setPointerCapture(e.pointerId);
    const a = bar.previousElementSibling!.getBoundingClientRect(), b = bar.nextElementSibling!.getBoundingClientRect();
    const total = a.width + b.width, x0 = e.clientX;
    let last = 0;
    const move = (m: PointerEvent) => {
      ws.resize(k, m.clientX - x0 - last, total);
      last = m.clientX - x0;
    };
    // (let go, or taken away: either way the bar has lost the pointer)
    const up = () => (bar.removeEventListener('pointermove', move), bar.removeEventListener('lostpointercapture', up));
    bar.addEventListener('pointermove', move);
    bar.addEventListener('lostpointercapture', up);
  }

  /** The bars faded while typing (the toolbar, the explorer, the panes' names: see Toolbar). */
  const faded = $derived(ws.quiet && ed.config.ui.fadeToolbar && ed.config.ui.toolbar);
  /**
   * A finger or a pen on a faded bar brings it back, rather than pressing a button no one can
   * see (a mouse brings it back as it moves there anyway).
   */
  let swallow = false;
  function fadedDown(e: PointerEvent) {
    if (!faded || e.pointerType === 'mouse' || !(e.target as Element).closest?.('.toolbar, .phead, .explorer')) return;
    // (no mousedown after it, which is what presses the toolbar's buttons; and no click)
    e.preventDefault();
    e.stopPropagation();
    swallow = true;
    setTimeout(() => (swallow = false), 800);
    ws.quiet = false;
  }
  function fadedClick(e: MouseEvent) {
    if (!swallow) return;
    swallow = false;
    e.preventDefault();
    e.stopPropagation();
  }

  /**
   * A note dragged from the explorer over a pane: where it would open, by the pane's third it's
   * over (the left or right one: a new pane on that side; the middle: in that pane; a PDF's
   * pane: beside it, on the nearer side).
   */
  let dropAt = $state<{ pane: string; side: 'left' | 'right' | 'here' } | null>(null);
  function noteOver(e: DragEvent, p: { id: string; kind: string }) {
    if (!e.dataTransfer?.types.includes(NOTE_DRAG)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), x = (e.clientX - r.left) / r.width;
    const side = x < 1 / 3 || (p.kind !== 'note' && x < 0.5) ? 'left' : x > 2 / 3 || p.kind !== 'note' ? 'right' : 'here';
    if (dropAt?.pane !== p.id || dropAt.side !== side) dropAt = { pane: p.id, side };
  }
  function noteDrop(e: DragEvent, id: string) {
    const note = e.dataTransfer?.getData(NOTE_DRAG), at = dropAt;
    dropAt = null;
    if (!note || at?.pane !== id) return;
    e.preventDefault();
    e.stopPropagation();
    // (the keys to the note, not the explorer row the drag started on)
    ws.leaveExplorer();
    void ws.openKeptBy(note, id, at.side);
  }

  /** Shown only when asked for (a note's history): loaded then, and once the page is idle. */
  const HistoryPanel = () => import('./HistoryPanel.svelte');

  onMount(() => {
    // layout experiments: window.__nx (see $lib/dev)
    if (import.meta.env.DEV || location.search.includes('lab')) import('$lib/dev').then((d) => d.install(ws));
    const on = <K extends keyof WindowEventMap>(type: K, f: (e: WindowEventMap[K]) => void) => {
      window.addEventListener(type, f, { passive: false });
      return () => window.removeEventListener(type, f);
    };
    // ctrl+s saves the note wherever the keys are (a text field, the explorer, a dialog), before
    // anything else hears it; the browser's own save, print and open never come up (the page as
    // HTML is no use), while ctrl+p and ctrl+o still go on to whatever has the keys
    const first = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && !ws.capturingKey && keepTabIn(e)) return;
      // (as the key you set for saving, if you did; none while settings › keys waits for one)
      const pressed = keyName(e);
      if (!pressed || ws.capturingKey) return;
      const k = resolve(pressed, 'any', ws.globalConfig.keys.bound);
      if (k === 'C-s' || k === 'C-S-s') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) void (k === 'C-s' ? ws.ed.files.saveNote() : ws.ed.files.saveNoteAs());
      } else if (k === 'C-p' || k === 'C-o') e.preventDefault();
    };
    window.addEventListener('keydown', first, { capture: true });
    const offs = [
      () => window.removeEventListener('keydown', first, { capture: true }),
      // (the desktop app: a newer build of its channel looked for now and then, see updates.ts)
      watchForUpdates(ws),
      // keys or the mouse, whichever was used last (bare modifiers, as for alt+drag, aren't typing)
      on('keydown', (e) => {
        if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) ws.input = 'keys';
        // (a PDF's pane active: no typing into the note beside it; but its keys (ctrl+o and the
        // like) still go, and typing into what they open, the palette say)
        if (ws.activePane?.kind === 'pdf' && (ws.ed.mode === 'text' || ws.ed.mode === 'math') && !e.ctrlKey && !e.metaKey && !e.altKey && !/^F\d/.test(e.key)) return;
        // (the scratchpad open: keys to it, and esc closes it once there's nothing else for esc to close)
        if (ws.keysTo !== ws.ed && e.key === 'Escape' && ws.scratchIdle()) return ws.closeScratch();
        const ed = ws.keysTo;
        ed.reader.before();
        ed.key(e);
        ed.reader.after(keyName(e));
      }),
      on('pointerdown', (e) => {
        ws.input = 'mouse';
        ws.pointer = e.pointerType === 'pen' || e.pointerType === 'touch' ? e.pointerType : 'mouse';
        // (a press away from a graph's slider: the keys are no longer its own)
        const a = document.activeElement;
        if (a instanceof SVGElement && a.matches('.pslider') && !a.contains(e.target as Node)) a.blur();
      }),
      // (a button focused by a click, not by tab: enter and space type into the note, see Editor.key)
      on('focusin', (e) => {
        if (e.target instanceof HTMLButtonElement) e.target.dataset.clicked = ws.input === 'mouse' ? '1' : '';
      }),
      // (a drag over: no pane shown as where it would land)
      on('dragend', () => (dropAt = null)),
      on('copy', (e) => ws.keysTo.clipboard.copy(e, false)),
      on('cut', (e) => ws.keysTo.clipboard.copy(e, true)),
      on('paste', (e) => ws.keysTo.clipboard.paste(e)),
      // no browser menu (Back, Reload, Inspect…): the page and drawings have their own;
      // text fields keep theirs, for spelling and the like
      on('contextmenu', (e) => {
        if (!(e.target as Element | null)?.closest?.('input, textarea, [contenteditable="true"]')) e.preventDefault();
      }),
      // Pick up config edits made in an external editor.
      on('focus', () => isDesktop() && ws.loadConfig()),
      // (back in the window: the notes folder looked at again, for what changed there meanwhile)
      on('focus', () => void vault.scan()),
    ];
    // put away (another tab, the window closed): every note saved, and a version kept for its history
    const away = () => document.visibilityState === 'hidden' && ws.editors.forEach((e) => void e.files.persist().then(() => e.history.keep(false)));
    document.addEventListener('visibilitychange', away);
    offs.push(() => document.removeEventListener('visibilitychange', away));
    // (the first start, of the desktop app or on the site: its setup, once the settings are in, see onboarding.ts)
    void ws.loadConfig().then(() => (ws.onboarding = needsOnboarding(isDesktop()) ? 'first' : null));
    // the desktop's window closed: every note saved first
    let closed = false, unlisten = () => {};
    void onWindowClose(() => ws.saveAll()).then((off) => (closed ? off() : (unlisten = off)));
    offs.push(() => ((closed = true), unlisten()));
    // (started, and still answering a moment later: see startTries)
    const going = () => startTries(0);
    setTimeout(going, 3000);
    window.addEventListener('pagehide', going);
    offs.push(() => window.removeEventListener('pagehide', going));
    // the notes open last time, looked up where they're saved; then the notes folder: read back, and
    // looked at every little while (a note changed there by another program shows)
    void ws.readBack().finally(() => vault.load());
    const looking = setInterval(() => document.visibilityState === 'visible' && void vault.scan(), 15_000);
    offs.push(() => clearInterval(looking));
    // (notes changed there: open ones shown as they are now)
    offs.push(vault.onOutside((ids, texts, moved) => void ws.reloadChanged(ids, texts, moved)));
    // (saved in another window of notex: shown here as it is there)
    offs.push(onSavedElsewhere((id) => void ws.reloadChanged([id], undefined, undefined, true)));
    // (changed elsewhere while edited here: both versions kept)
    offs.push(vault.onConflict((name, copy) => ws.ed.flash(`“${name}” was also changed outside notex, so both versions are kept: the other one is “${copy}”`)));
    // offline (see src/service-worker.ts): the built site in a browser, not the desktop app
    if (!import.meta.env.DEV && !isDesktop() && 'serviceWorker' in navigator) navigator.serviceWorker.register(`${base}/service-worker.js`).catch(() => {});
    setTimeout(() => ('requestIdleCallback' in window ? requestIdleCallback(() => void HistoryPanel(), { timeout: 5000 }) : HistoryPanel()), 3000);
    // a press in a pane makes it the active one (heard on the way down: what it's on may stop it)
    const press = (e: Event) => {
      const id = (e.target as Element | null)?.closest?.('[data-pane]')?.getAttribute('data-pane');
      if (id) ws.activate(id);
    };
    window.addEventListener('pointerdown', press, true);
    offs.push(() => window.removeEventListener('pointerdown', press, true));
    // a press outside an open menu closes it: in the explorer, another pane, the status bar (in
    // its own note, the note closes it, and the press does nothing else; the toolbar's buttons
    // close it themselves, or open another)
    const outside = (e: Event) => {
      const at = e.target as Element | null;
      if (at?.closest?.('.dmenu, .toolbar')) return;
      for (const ed of ws.editors) if (ed.menus.menu && !at?.closest?.(`[data-pane="${ws.paneOf(ed)?.id}"]`)) ed.menus.closeMenu();
    };
    window.addEventListener('pointerdown', outside, true);
    offs.push(() => window.removeEventListener('pointerdown', outside, true));
    return () => offs.forEach((off) => off());
  });

  // the window's look (the bars, the panels): the active note's settings
  $effect(() => {
    if (!ed.paper.printing) C.applyConfig(ed.config);
  });

  $effect(() => {
    setWindowTitle(`${ed.dirty ? '● ' : ''}${ed.shownName} · ${APP_NAME}`);
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div class="shell" class:faded onpointerdowncapture={fadedDown} onclickcapture={fadedClick}>
  <!-- (the first thing tab reaches, shown only then: how a screen reader user finds the setting) -->
  {#if !ed.config.ui.screenReader}
    <button class="skip" onclick={() => ed.toggleScreenReader()}>turn on screen reader support (alt+shift+z)</button>
  {/if}
  <Tooltip {ed} />
  {#if ed.config.ui.toolbar}
    <Toolbar {ed} />
  {/if}
  {#if ws.before}
    <!-- (the notes open before a start that gave up: see Workspace.reopenBefore) -->
    <div class="before" role="status">
      <span>notex didn’t get going the last two times it started, so it opened an empty note. The {ws.before === 1 ? 'note' : `${ws.before} notes`} open before {ws.before === 1 ? 'is' : 'are'} kept.</span>
      <button onclick={() => ws.reopenBefore()}>open {ws.before === 1 ? 'it' : 'them'} again</button>
      <button onclick={() => ws.forgetBefore()}>forget {ws.before === 1 ? 'it' : 'them'}</button>
    </div>
  {/if}
  <div class="work">
    <!-- (the notes explorer at the left: the notes kept in the browser) -->
    {#if ws.showExplorer && keepsNotes()}
      <Explorer {ws} />
    {/if}
    {#each ws.panes as p, k (p.id)}
      {#if k}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="bar" onpointerdown={(e) => barDown(e, k - 1)} data-tip="drag to share the room differently"></div>
      {/if}
      <section
        class="pane"
        class:active={p.id === ws.activeId}
        class:printing={p.kind === 'note' && p.ed.paper.printing}
        data-pane={p.id}
        style:flex-grow={p.width}
        aria-label={p.kind === 'note' ? p.ed.shownName : p.name}
        ondragover={(e) => noteOver(e, p)}
        ondragleave={(e) => dropAt?.pane === p.id && !(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null) && (dropAt = null)}
        ondrop={(e) => noteDrop(e, p.id)}
      >
        {#if dropAt?.pane === p.id}
          <!-- (where the note dragged from the explorer would open) -->
          <div class="dropzone {dropAt.side}"></div>
        {/if}
        {#if ws.panes.length > 1}
          <div class="phead">
            <span class="sigil">{p.kind === 'pdf' ? '▤' : '≡'}</span>
            <span class="name">{p.kind === 'note' ? p.ed.shownName : p.name}</span>
            {#if p.kind === 'note' && p.ed.dirty}<span class="dot">●</span>{/if}
            {#if p.kind === 'note' && ws.panes.findIndex((q) => q.kind === 'note' && q.ed.note === p.ed.note) < k}<span class="twin">· another view</span>{/if}
            <span class="what">{p.kind === 'pdf' ? (p.pages.length ? `· ${p.pages.length} page${p.pages.length === 1 ? '' : 's'}` : p.failed ? '' : '· reading…') : ''}</span>
            {#if p.kind === 'pdf' || ws.editors.length > 1}
              <button class="close" data-tip="close this pane" aria-label="close this pane" onclick={() => ws.close(p.id)}>✕</button>
            {/if}
          </div>
        {/if}
        {#if p.kind === 'note'}
          <!-- (a note that can't be drawn: said in its pane, and the rest of notex goes on) -->
          <svelte:boundary onerror={(e) => console.error(e)}>
            <NotePane ed={p.ed} />
            {#snippet failed(error, again)}
              <div class="failed" role="alert">
                <p>“{p.ed.shownName}” can’t be shown: {error instanceof Error ? error.message : String(error)}</p>
                {#if p.ed.files.savedNowhere}
                  <p>It isn’t saved anywhere yet. Save it as a file to keep it.</p>
                  <button onclick={() => p.ed.files.saveNoteAs()}>save it as a file</button>
                {:else}
                  <p>It’s still saved where it was.</p>
                {/if}
                <button onclick={async () => (await p.ed.files.startOver()) && again()}>start an empty note here</button>
              </div>
            {/snippet}
          </svelte:boundary>
        {:else}
          <PdfPane {ws} id={p.id} pages={p.pages} failed={p.failed} />
        {/if}
      </section>
    {/each}
  </div>

  <!-- (what the status bar says, said to a screen reader as it changes) -->
  <div class="sr-only" aria-live="polite" role="status">{ed.message}</div>
  <!-- (screen reader support: what a key did, see ScreenReader; two regions in turn, so the same words twice are said twice) -->
  {#if ed.config.ui.screenReader}
    {#each ed.reader.said as said}<div class="sr-only reader" aria-live="assertive">{said}</div>{/each}
  {/if}
  {#if ed.config.ui.statusBar}
    <StatusLine {ed} />
  {:else if ed.message || vault.trouble}
    <!-- (no status bar: what it would say, for a moment) -->
    <div class="toast" transition:fade={{ duration: 150 }}>{ed.message || ed.keysSaid(vault.trouble, 'all')}</div>
  {/if}

  <!-- (a fresh list each time it opens, even while the last one is still fading out) -->
  {#key ws.showNotes}
    {#if ws.showNotes}
      <NotesPanel {ed} />
    {/if}
  {/key}

  {#if ws.showSettings}
    <Settings {ed} />
  {/if}

  {#if ed.history.open}
    {#await HistoryPanel() then P}<P.default {ed} />{/await}
  {/if}

  {#if ed.paper.asking}
    <PdfDialog {ed} />
  {/if}
  {#if ed.setup}
    <NoteSetup {ed} />
  {/if}
  {#if ed.paper.pdfMaking}
    <PdfProgress {ed} />
  {:else if ed.paper.printing}
    <div class="veil"><span>saving PDF…</span></div>
  {/if}

  {#if ws.onboarding}
    <Onboarding {ws} />
  {/if}
  {#if ws.update}
    {#key ws.update}<UpdateNotice {ws} />{/key}
  {/if}
  {#if ws.resetting}
    <ResetDialog {ws} />
  {/if}
  {#if ws.showScratch && ws.scratch}
    <Scratchpad {ws} ed={ws.scratch} />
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
    position: relative;
    flex: 1;
    display: flex;
    min-height: 0;
  }
  .pane {
    position: relative;
    flex: 1 1 0;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  /* where a note dragged from the explorer would open: a half of the pane, or all of it */
  .dropzone {
    position: absolute;
    z-index: 30;
    top: 0;
    bottom: 0;
    pointer-events: none;
    background: color-mix(in srgb, var(--accent) 16%, transparent);
    border: 2px solid color-mix(in srgb, var(--accent) 60%, transparent);
    border-radius: 4px;
  }
  .dropzone.left { left: 0; width: 50%; }
  .dropzone.right { right: 0; width: 50%; }
  .dropzone.here { left: 0; right: 0; }
  .bar {
    flex: none;
    width: 5px;
    margin: 0 -2px;
    z-index: 3;
    cursor: col-resize;
    background: linear-gradient(to right, transparent 2px, var(--border) 2px, var(--border) 3px, transparent 3px);
    touch-action: none;
  }
  .bar:hover {
    background: color-mix(in srgb, var(--accent) 40%, transparent);
  }
  /* a pane's name over it, when there's more than one: the active one's in the accent */
  .failed {
    margin: auto;
    max-width: 32rem;
    padding: 24px;
    font-family: var(--mono);
    font-size: 13px;
    line-height: 1.5;
  }
  .before {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
    padding: 6px 12px;
    border-bottom: 1px solid var(--border);
    background: var(--panel);
    font-family: var(--mono);
    font-size: 12px;
  }
  .before span {
    flex: 1 1 20rem;
  }
  .failed button,
  .before button {
    padding: 4px 10px;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--panel);
    color: var(--fg);
    font: inherit;
    cursor: pointer;
  }
  .phead {
    flex: none;
    /* (over the page, which reaches up under it while it's faded: see Toolbar) */
    position: relative;
    z-index: 1;
    transition: opacity 400ms ease;
    display: flex;
    align-items: center;
    gap: 7px;
    height: 24px;
    padding: 0 6px 0 12px;
    border-bottom: 1px solid var(--border);
    font-family: var(--mono);
    font-size: 11.5px;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
  }
  /* faded with the toolbar while typing */
  .shell.faded .phead {
    opacity: 0;
    transition-duration: 900ms;
  }
  .pane.active .phead {
    color: var(--fg);
    box-shadow: inset 0 2px 0 var(--accent);
  }
  .pane.active .sigil {
    color: var(--accent);
  }
  .phead .name {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .phead .dot {
    font-size: 8px;
  }
  .phead .what {
    flex: 1;
  }
  .phead .close {
    font: inherit;
    color: var(--muted);
    background: none;
    border: none;
    border-radius: 4px;
    padding: 1px 6px;
    cursor: pointer;
  }
  .phead .close:hover {
    color: var(--fg);
    background: var(--sel-bg);
  }
  /* on paper: the note being saved alone */
  :global(html.nx-print) .work > :not(.printing) {
    display: none !important;
  }
  :global(html.nx-print) .phead {
    display: none;
  }
  .help-wrap {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    background: var(--scrim);
    z-index: 20;
  }
  .skip {
    position: absolute;
    left: 8px;
    top: 8px;
    z-index: 50;
    opacity: 0;
    pointer-events: none;
    padding: 6px 10px;
    font: inherit;
    font-size: 0.85em;
    color: var(--fg);
    background: var(--panel);
    border: 1px solid var(--accent);
    border-radius: 4px;
  }
  .skip:focus-visible {
    opacity: 1;
    pointer-events: auto;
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
    .work > :not(.printing),
    .phead {
      display: none !important;
    }
  }
</style>
