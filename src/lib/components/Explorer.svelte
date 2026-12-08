<script lang="ts">
  // The notes explorer (ctrl+shift+e, \explorer; in the browser): the folders and notes kept
  // here as a tree down the left of the window. A click on a folder opens or closes it, on a
  // note opens it in the active pane (ctrl+click: in a pane beside). Drag a note or folder onto
  // a folder (or the empty space below, for the top) to move it. ✎ renames, ✕ then "delete"
  // deletes (a folder with its notes); a double click on its empty space makes a note, named
  // there first. It fades with the toolbar while typing. With the keys in it: ↑ ↓ move, →
  // opens a folder, ← closes it or goes to the one it's in, enter opens, F2 renames, del twice
  // deletes, esc goes back to the note. Which folders are open is kept for next time.
  import { onMount, tick, untrack } from 'svelte';
  import type { Workspace } from '$lib/workspace.svelte';
  import { folderName, folderPath, listFolders, listNotes, onNotesChange, parentOf, shownName, titleOf, within, type NoteMeta } from '$lib/library';
  import { vault } from '$lib/vault.svelte';
  import { newNoteKeys } from '$lib/files';
  import { keyLabel, keyName } from '$lib/editor.svelte';
  import { resolve } from '$lib/keymap';
  import { pressesFocused } from './keys';
  import { NOTE_DRAG } from '$lib/workspace.svelte';

  let { ws }: { ws: Workspace } = $props();
  const ed = $derived(ws.ed);

  let notes = $state<NoteMeta[]>([]);
  let folders = $state<string[]>([]);
  /** The folders open, by path. */
  let open = $state(new Set<string>(readOpen()));
  /** The row picked: a note's id, or a folder's path after `folder:`. */
  let sel = $state('');
  /** What's being named: a note or folder renamed, or a new folder in a folder; and the name typed. */
  let renaming = $state<{ kind: 'note'; id: string } | { kind: 'folder'; path: string } | { kind: 'newfolder'; parent: string } | null>(null);
  let newName = $state('');
  /** The row waiting for its delete to be confirmed (a second del, or a click on "delete"). */
  let deleting = $state('');
  /** A note or folder dragged with the mouse, and the folder it's over. */
  let dragging = $state<{ kind: 'note'; id: string } | { kind: 'folder'; path: string } | null>(null);
  let dropOn = $state<string | null>(null);
  let nav: HTMLElement | undefined = $state();
  let nameInput: HTMLInputElement | undefined = $state();

  function readOpen(): string[] {
    try {
      return JSON.parse(localStorage.getItem('notex.explorer.open') ?? '[]');
    } catch {
      return [];
    }
  }
  function setOpen(next: Set<string>) {
    open = next;
    try {
      localStorage.setItem('notex.explorer.open', JSON.stringify([...next]));
    } catch {}
  }
  function toggle(path: string, to = !open.has(path)) {
    const next = new Set(open);
    if (to) next.add(path);
    else next.delete(path);
    setOpen(next);
  }

  type Row = { kind: 'folder'; path: string; depth: number } | { kind: 'note'; note: NoteMeta; depth: number } | { kind: 'naming'; parent: string; depth: number };
  const keyOf = (r: Row) => (r.kind === 'note' ? r.note.id : r.kind === 'folder' ? `folder:${r.path}` : 'naming');
  const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  const named = (n: NoteMeta) => shownName(n) || 'untitled';
  /** The tree as rows, top to bottom: in each folder, its folders and then its notes, by name. */
  const rows = $derived.by(() => {
    const out: Row[] = [];
    const walk = (f: string, depth: number) => {
      if (renaming?.kind === 'newfolder' && renaming.parent === f) out.push({ kind: 'naming', parent: f, depth });
      for (const path of folders.filter((g) => parentOf(g) === f)) {
        out.push({ kind: 'folder', path, depth });
        if (open.has(path)) walk(path, depth + 1);
      }
      for (const note of notes.filter((n) => n.folder === f).sort((a, b) => byName(named(a), named(b)))) out.push({ kind: 'note', note, depth });
    };
    walk('', 0);
    return out;
  });
  /** How many notes a folder has, in its own folders too. */
  const count = (f: string) => notes.filter((n) => n.folder && within(n.folder, f)).length;

  async function refresh() {
    const [ns, fs] = await Promise.all([listNotes(), listFolders()]);
    // the open notes may not be saved yet (an empty new one): listed anyway
    for (const e of ws.editors)
      if (e.file.id && !e.file.path && !ns.some((n) => n.id === e.file.id)) ns.push({ id: e.file.id, name: e.file.name, title: titleOf(e.doc), updated: Date.now(), folder: e.file.folder ?? '' });
    for (const n of ns) for (let f = n.folder; f && !fs.includes(f); f = parentOf(f)) fs.push(f);
    notes = ns;
    folders = fs.sort(byName);
  }

  // (the notes saved as they're typed: listed again a moment after)
  let later: ReturnType<typeof setTimeout> | undefined;
  onMount(() => {
    void refresh();
    const off = onNotesChange(() => {
      clearTimeout(later);
      later = setTimeout(() => void refresh(), 150);
    });
    // a press anywhere else (the note): the keys go there, not on to the explorer (the note
    // keeps the browser's focus where it was, so the explorer would go on hearing them)
    const away = (e: PointerEvent) => !nav?.contains(e.target as Node) && ws.explorerFocused && leave();
    window.addEventListener('pointerdown', away, true);
    return () => (off(), clearTimeout(later), window.removeEventListener('pointerdown', away, true), (ws.explorerFocused = false));
  });

  // the open note's folders opened, so it's in sight, and it picked
  $effect(() => {
    const id = ed.file.id, f = ed.file.folder ?? '';
    if (!id) return;
    // (only as the note opened changes, or moves: not as the list is read again)
    untrack(() => {
      const missing: string[] = [];
      for (let g = f; g; g = parentOf(g)) if (!open.has(g)) missing.push(g);
      if (missing.length) setOpen(new Set([...open, ...missing]));
      sel = id;
      // (a new note, not listed yet)
      if (!notes.some((n) => n.id === id)) void refresh();
    });
  });

  // the files menu's "new folder": named here, in the folder picked
  $effect(() => {
    if (!ws.explorerNewFolder) return;
    ws.explorerNewFolder = false;
    untrack(() => void startRename({ kind: 'newfolder', parent: folderAt(sel) }));
  });

  // ctrl+shift+e: the keys in the explorer, on the open note
  $effect(() => {
    if (!ws.explorerFocus) return;
    // (asked for once: opened later by its button, the keys stay in the note)
    ws.explorerFocus = 0;
    void tick().then(() => nav?.focus());
  });

  /** The folder a row is in, or is: where a new note or folder goes from it. */
  function folderAt(key: string): string {
    if (key.startsWith('folder:')) return key.slice(7);
    return notes.find((n) => n.id === key)?.folder ?? ed.file.folder ?? '';
  }

  /** Back to the note: the keys go to it again. */
  const leave = () => ws.leaveExplorer();

  async function openNote(n: NoteMeta, beside = false) {
    sel = n.id;
    if (beside) await ws.openNoteInPane(n.folder ? `${n.folder}/${named(n)}` : named(n));
    else await ed.files.openKept(n.id);
  }

  function pick(r: Row, e?: MouseEvent) {
    sel = keyOf(r);
    deleting = '';
    if (r.kind === 'folder') toggle(r.path);
    // (a note opened: the keys go to it, to write)
    else if (r.kind === 'note') void openNote(r.note, !!(e && (e.ctrlKey || e.metaKey))).then(leave);
  }

  async function startRename(what: NonNullable<typeof renaming>) {
    if (what.kind === 'newfolder') toggle(what.parent, true);
    renaming = what;
    newName = what.kind === 'note' ? (() => { const n = notes.find((n) => n.id === what.id)!; return n.name === 'untitled' ? n.title || '' : n.name; })() : what.kind === 'folder' ? folderName(what.path) : '';
    deleting = '';
    await tick();
    nameInput?.select();
  }

  /** The name typed kept (`stay`: enter, the keys back in the explorer; else it was left, by a click elsewhere). */
  async function finishRename(stay = false) {
    const r = renaming;
    if (!r) return;
    renaming = null;
    if (stay) nav?.focus();
    if (r.kind === 'note') await ed.files.renameKept(r.id, newName);
    else if (r.kind === 'newfolder') {
      const path = folderPath(r.parent, newName);
      if (path) {
        await ed.files.makeFolder(path);
        sel = `folder:${path}`;
      }
    } else {
      const to = folderPath(parentOf(r.path), newName);
      if (!to || to === r.path) return;
      if (folders.includes(to)) return ed.flash(`there's a folder called “${folderName(to)}” there already`);
      await ed.files.moveFolder(r.path, to);
      // (open folders in it stay open under the new name)
      setOpen(new Set([...open].map((f) => (within(f, r.path) ? to + f.slice(r.path.length) : f))));
      sel = `folder:${to}`;
    }
    await refresh();
  }

  async function remove(r: Row) {
    const key = keyOf(r);
    if (deleting !== key) return void (deleting = key);
    deleting = '';
    // (the row after it picked: the keys go on from there)
    const at = rows.findIndex((x) => keyOf(x) === key);
    if (r.kind === 'note') await ed.files.deleteKept(r.note.id);
    else if (r.kind === 'folder') await ed.files.deleteFolder(r.path);
    await refresh();
    const next = rows[Math.min(at, rows.length - 1)];
    if (next) sel = keyOf(next);
  }

  /** A new note in the folder picked (`ask`: what kind asked first, as for ctrl+n). */
  async function newNote(ask?: boolean) {
    await ed.files.newNote(folderAt(sel), ask);
    await refresh();
  }

  /** Once the new note's named: the keys to it, to write. */
  let afterNaming = false;
  /** The note just made by a double click, and the one open before it: left unnamed (esc, or a click elsewhere), it's dropped and that one opened again. */
  let unnamed: { id: string; back: string | undefined } | null = null;

  /** The new note dropped, nothing having been typed for its name: back to the note open before. */
  async function dropUnnamed() {
    const u = unnamed;
    unnamed = null;
    afterNaming = false;
    if (!u) return;
    renaming = null;
    if (u.back) await ed.files.openKept(u.back);
    await ed.files.forgetKept(u.id);
    sel = u.back ?? '';
    await refresh();
  }
  /** A double click on the explorer's empty space: a new note in the folder picked, named here first. */
  async function newNamedNote() {
    const back = ed.file.id;
    // (a quick note, named here: as the last one was made, not asked)
    await newNote(false);
    const id = ed.file.id;
    if (!id) return;
    sel = id;
    afterNaming = true;
    unnamed = { id, back };
    await startRename({ kind: 'note', id });
    // (named nothing: still untitled, its first line names it)
    newName = '';
  }

  // ── dragging a note or folder onto a folder ('' the top), or a note onto a pane ──
  function dragStart(e: DragEvent, r: Row) {
    if (r.kind === 'note') dragging = { kind: 'note', id: r.note.id };
    else if (r.kind === 'folder') dragging = { kind: 'folder', path: r.path };
    else return;
    e.dataTransfer?.setData('text/plain', r.kind === 'note' ? named(r.note) : r.path);
    // (a note: dropped on a pane, opened beside it, or in it: see App)
    if (r.kind === 'note') e.dataTransfer?.setData(NOTE_DRAG, r.note.id);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copyMove';
  }
  function takes(to: string) {
    const d = dragging;
    if (!d) return false;
    return d.kind === 'note' ? notes.find((n) => n.id === d.id)?.folder !== to : parentOf(d.path) !== to && !within(to, d.path);
  }
  function dragOver(e: DragEvent, to: string) {
    e.stopPropagation();
    if (!takes(to)) return;
    e.preventDefault();
    dropOn = to;
  }
  async function drop(e: DragEvent, to: string) {
    e.preventDefault();
    e.stopPropagation();
    const what = takes(to) ? dragging : null;
    dragging = dropOn = null;
    if (!what) return;
    if (what.kind === 'note') {
      await ed.files.moveKept(what.id, to);
      sel = what.id;
    } else {
      const path = folderPath(to, folderName(what.path));
      if (folders.includes(path)) return ed.flash(`there's a folder called “${folderName(path)}” there already`);
      await ed.files.moveFolder(what.path, path);
      setOpen(new Set([...open].map((f) => (within(f, what.path) ? path + f.slice(what.path.length) : f))));
      sel = `folder:${path}`;
    }
    if (to) toggle(to, true);
    await refresh();
  }
  /** The folder a row stands for, to drop on: a folder, or a note's. */
  const dropTarget = (r: Row) => (r.kind === 'folder' ? r.path : r.kind === 'note' ? r.note.folder : null);

  function onKey(e: KeyboardEvent) {
    if (pressesFocused(e)) return;
    if (renaming) return;
    const at = rows.findIndex((r) => keyOf(r) === sel), r = rows[at];
    const k = e.key;
    // (the explorer's and a new note's keys, as you set them)
    const as = resolve(keyName(e) ?? '', 'other', ws.globalConfig.keys.bound);
    if (as === 'C-S-e') {
      leave();
      ws.toggleExplorer();
    } else if (as === 'C-n' || as === 'A-n') void newNote().then(leave);
    else if (e.ctrlKey || e.metaKey || e.altKey) return;
    else if (k === 'ArrowDown' || k === 'ArrowUp') {
      if (rows.length) sel = keyOf(rows[at < 0 ? 0 : (at + (k === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]);
      deleting = '';
    } else if (k === 'ArrowRight' && r?.kind === 'folder') {
      if (!open.has(r.path)) toggle(r.path, true);
      else if ((rows[at + 1]?.depth ?? -1) > r.depth) sel = keyOf(rows[at + 1]);
    } else if (k === 'ArrowLeft' && r) {
      if (r.kind === 'folder' && open.has(r.path)) toggle(r.path, false);
      else {
        const up = r.kind === 'folder' ? parentOf(r.path) : r.kind === 'note' ? r.note.folder : '';
        if (up) sel = `folder:${up}`;
      }
    } else if (k === 'Enter' && r) {
      if (r.kind === 'note') void openNote(r.note).then(leave);
      else pick(r);
    } else if (k === 'F2' && r && r.kind !== 'naming') startRename(r.kind === 'note' ? { kind: 'note', id: r.note.id } : { kind: 'folder', path: r.path });
    else if (k === 'Delete' && r && r.kind !== 'naming') void remove(r);
    else if (k === 'Escape') deleting ? (deleting = '') : leave();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  /** A name box left (a click elsewhere): the name kept, or a new note left unnamed dropped. */
  function nameLeft() {
    if (unnamed && !newName.trim()) return void dropUnnamed();
    afterNaming = false;
    unnamed = null;
    void finishRename();
  }

  function onNameKey(e: KeyboardEvent) {
    e.stopPropagation();
    if (e.key === 'Enter') (e.preventDefault(), (unnamed = null), void finishRename(!afterNaming).then(() => afterNaming && ((afterNaming = false), leave())));
    else if (e.key === 'Escape') {
      e.preventDefault();
      if (unnamed) void dropUnnamed().then(() => nav?.focus());
      else (renaming = null), nav?.focus();
    }
  }

  // the picked row kept in sight
  $effect(() => {
    void sel;
    void tick().then(() => nav?.querySelector('.row.sel')?.scrollIntoView({ block: 'nearest' }));
  });
  const plural = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`;
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<nav
  class="explorer"
  aria-label="notes explorer"
  tabindex="0"
  bind:this={nav}
  onfocusin={() => (ws.explorerFocused = true)}
  onfocusout={(e) => !nav?.contains(e.relatedTarget as Node | null) && (ws.explorerFocused = false)}
  onkeydown={onKey}
  class:keys={ws.explorerFocused}
  class:quiet={ws.quiet && ed.config.ui.fadeToolbar && ed.config.ui.toolbar}
  ondblclick={(e) => !(e.target as Element).closest('.row, button, input') && void newNamedNote()}
>
  <div class="top">
    <!-- (the notes folder on disk, once there is one: its name) -->
    <span class="sigil">▸</span>
    {#if vault.on}<span class="root">{vault.name}</span>{:else}notes{/if}
    <button class="close" data-tip="hide the explorer" data-tip-key="ctrl+shift+e" aria-label="hide the explorer" onclick={() => (leave(), ws.toggleExplorer())}>✕</button>
  </div>
  {#if vault.needsAllow}
    <!-- (browser, after a reload: asked again before notex may write there) -->
    <div class="warn">
      notex needs your leave to save to “{vault.name}” again
      <button class="allow" onclick={() => void vault.allow()}>allow</button>
    </div>
  {:else if vault.error}
    <div class="warn">{vault.error}</div>
  {:else if vault.missing.length}
    <!-- (most of the notes at once: asked, as the disk may just not be there) -->
    <div class="warn">
      {vault.missing.length} notes are gone from “{vault.name}”
      <button class="allow" onclick={() => void vault.putBack()}>put them back</button>
      <button class="allow" onclick={() => void vault.letGo()}>delete them here too</button>
    </div>
  {/if}
  {#if vault.unreadable.length}
    <div class="warn">couldn’t read {vault.unreadable.slice(0, 3).join(', ')}{vault.unreadable.length > 3 ? ` and ${vault.unreadable.length - 3} more` : ''}</div>
  {/if}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="list" role="tree" tabindex="-1" class:drop={dropOn === ''} ondragover={(e) => dragOver(e, '')} ondragleave={() => dropOn === '' && (dropOn = null)} ondrop={(e) => drop(e, '')}>
    {#each rows as r (keyOf(r))}
      {@const key = keyOf(r)}
      {@const target = dropTarget(r)}
      {#if r.kind === 'naming'}
        <div class="row naming" style:--depth={r.depth}>
          <span class="twisty">▸</span>
          <input class="rename" bind:this={nameInput} bind:value={newName} onblur={nameLeft} onkeydown={onNameKey} placeholder="folder name" aria-label="folder name" />
        </div>
      {:else}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <div
          class="row {r.kind}"
          role="treeitem"
          tabindex="-1"
          aria-selected={sel === key}
          aria-expanded={r.kind === 'folder' ? open.has(r.path) : undefined}
          class:sel={sel === key}
          class:current={r.kind === 'note' && r.note.id === ed.file.id}
          class:drop={r.kind === 'folder' && dropOn === r.path}
          style:--depth={r.depth}
          draggable={!renaming}
          ondragstart={(e) => dragStart(e, r)}
          ondragend={() => (dragging = dropOn = null)}
          ondragover={(e) => target !== null && dragOver(e, target)}
          ondrop={(e) => target !== null && drop(e, target)}
          onclick={(e) => !renaming && pick(r, e)}
          onmouseleave={() => deleting === key && (deleting = '')}
        >
          {#if (r.kind === 'note' && renaming?.kind === 'note' && renaming.id === r.note.id) || (r.kind === 'folder' && renaming?.kind === 'folder' && renaming.path === r.path)}
            <span class="twisty">{r.kind === 'folder' ? '▸' : ''}</span>
            <input class="rename" bind:this={nameInput} bind:value={newName} onblur={nameLeft} onkeydown={onNameKey} onclick={(e) => e.stopPropagation()} aria-label="new name" />
          {:else}
            {@const k = r.kind === 'folder' ? count(r.path) : 0}
            <span class="twisty">{r.kind === 'folder' ? (open.has(r.path) ? '▾' : '▸') : ''}</span>
            <span class="name">{r.kind === 'folder' ? folderName(r.path) : named(r.note)}</span>
            {#if deleting === key}
              <button class="confirm" aria-label="delete" onclick={(e) => (e.stopPropagation(), remove(r))}>{r.kind === 'folder' && k ? `delete with ${plural(k, 'note')}` : 'delete'}</button>
            {:else}
              {#if r.kind === 'folder'}<span class="count">{k || ''}</span>{/if}
              <button class="icon" data-tip="rename" data-tip-key="F2" aria-label="rename" onclick={(e) => (e.stopPropagation(), startRename(r.kind === 'note' ? { kind: 'note', id: r.note.id } : { kind: 'folder', path: r.path }))}>✎</button>
              <button class="icon danger" data-tip="delete" data-tip-key="del twice" aria-label="delete" onclick={(e) => (e.stopPropagation(), remove(r))}>✕</button>
            {/if}
          {/if}
        </div>
      {/if}
    {:else}
      <div class="empty">no notes kept yet: they show here as you write</div>
    {/each}
  </div>
  <div class="foot">
    <button data-tip-key={keyLabel(newNoteKeys()[0])} onclick={() => void newNote()}>+ note</button>
    <button onclick={() => startRename({ kind: 'newfolder', parent: folderAt(sel) })}>+ folder</button>
  </div>
</nav>

<style>
  .explorer {
    flex: none;
    width: 236px;
    /* (no words picked by a double click: that makes a note) */
    user-select: none;
    transition: opacity 400ms ease;
    display: flex;
    flex-direction: column;
    min-height: 0;
    font-family: var(--mono);
    font-size: 12px;
    background: var(--panel);
    border-right: 1px solid var(--border);
    outline: none;
  }
  /* faded with the toolbar while typing */
  .explorer.quiet {
    opacity: 0;
    transition-duration: 900ms;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 24px;
    padding: 0 6px 0 10px;
    color: var(--muted);
    border-bottom: 1px solid var(--border);
  }
  .sigil {
    color: var(--accent);
  }
  .root {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--fg);
  }
  .warn {
    padding: 6px 10px;
    color: var(--danger);
    border-bottom: 1px solid var(--border);
    line-height: 1.45;
  }
  .allow {
    margin-left: 4px;
    background: var(--accent);
    border: none;
    border-radius: 3px;
    padding: 0 7px;
    color: var(--bg);
    font: inherit;
    cursor: pointer;
  }
  .close {
    margin-left: auto;
    width: 20px;
    height: 20px;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: none;
    color: var(--muted);
    font: inherit;
    cursor: pointer;
  }
  .close:hover {
    background: var(--sel-bg);
    color: var(--fg);
  }
  .list {
    flex: 1;
    overflow-y: auto;
    padding: 4px 0 24px;
    scrollbar-width: thin;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    padding: 0 6px 0 calc(6px + var(--depth) * 12px);
    color: var(--fg);
    cursor: pointer;
    border-left: 2px solid transparent;
    white-space: nowrap;
  }
  .row:hover {
    background: color-mix(in srgb, var(--sel-bg) 60%, transparent);
  }
  /* the row picked: marked when the keys are in the explorer */
  .row.sel {
    background: color-mix(in srgb, var(--sel-bg) 60%, transparent);
  }
  .keys .row.sel {
    background: var(--sel-bg);
    border-left-color: var(--accent);
  }
  /* the note open in the active pane */
  .row.current .name {
    color: var(--accent);
  }
  .row.current .name::after {
    content: ' ●';
    font-size: 0.8em;
  }
  .row.folder .name {
    color: var(--heading);
  }
  .twisty {
    flex: none;
    width: 14px;
    text-align: center;
    font-size: 13px;
    line-height: 1;
    color: var(--fg);
    opacity: 0.75;
  }
  .row.folder:hover .twisty {
    color: var(--accent);
    opacity: 1;
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .count {
    color: var(--muted);
    font-size: 10.5px;
  }
  .icon {
    display: none;
    background: none;
    border: none;
    color: var(--muted);
    font: inherit;
    cursor: pointer;
    padding: 0 2px;
  }
  .row:hover .icon,
  .keys .row.sel .icon {
    display: inline;
  }
  .row:hover .count {
    display: none;
  }
  .icon:hover {
    color: var(--accent);
  }
  .icon.danger:hover {
    color: var(--danger);
  }
  .confirm {
    background: var(--danger);
    border: none;
    border-radius: 3px;
    padding: 0 6px;
    color: var(--bg);
    font: inherit;
    font-size: 11px;
    cursor: pointer;
  }
  .rename {
    flex: 1;
    min-width: 0;
    background: none;
    border: none;
    border-bottom: 1px solid var(--accent);
    outline: none;
    color: var(--fg);
    font: inherit;
    padding: 1px 0;
  }
  /* a folder (or the top) a note or folder is dragged over */
  .row.drop,
  .list.drop {
    background: color-mix(in srgb, var(--accent) 18%, transparent);
  }
  .empty {
    padding: 8px 10px;
    color: var(--muted);
    line-height: 1.5;
    white-space: normal;
  }
  .foot {
    display: flex;
    gap: 4px;
    padding: 4px 6px;
    border-top: 1px solid var(--border);
  }
  .foot button {
    flex: 1;
    background: none;
    border: 1px solid transparent;
    border-radius: 4px;
    color: var(--muted);
    font: inherit;
    padding: 2px 4px;
    cursor: pointer;
  }
  .foot button:hover {
    border-color: var(--border);
    color: var(--accent);
  }
  /* a narrow window: over the note, not beside it */
  @media (max-width: 700px) {
    .explorer {
      position: absolute;
      z-index: 25;
      top: 0;
      bottom: 0;
      left: 0;
      width: min(236px, calc(100vw - 48px));
      box-shadow: 8px 0 24px rgba(0, 0, 0, 0.3);
    }
  }
</style>
