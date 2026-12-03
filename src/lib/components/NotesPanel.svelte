<script lang="ts">
  // The notes kept in the browser (ctrl+o in the web version), in folders: open, rename, move,
  // delete, new folders, files from disk, and the welcome note. It opens in the open note's
  // folder; enter or → goes into a folder, backspace or ← back up. Type to filter (every
  // folder, by name and by what the notes say: the line it's in shows, and opening the note
  // finds it there); ↑ ↓ and Enter open; F2 renames; ctrl+m moves to another folder; del twice
  // deletes (a folder with its notes). With the mouse: click to open, drag a note or folder
  // onto a folder to move it, ✎ renames, ⇢ moves, ✕ then "delete" deletes. At the end,
  // importing notes, and the notes deleted lately (kept 30 days): enter restores one, del
  // twice deletes it for good.
  import { onMount, tick } from 'svelte';
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import type { Editor } from '$lib/editor.svelte';
  import { deletedNotes, folderName, folderPath, keptForGood, listFolders, listNotes, parentOf, searchNotes, shownName, within, type NoteMeta } from '$lib/library';
  import { canUseFiles } from '$lib/files';

  let { ed }: { ed: Editor } = $props();

  let notes = $state<NoteMeta[]>([]);
  /** Every folder, sorted. */
  let folders = $state<string[]>([]);
  /** The folder shown ('' for the top): at first, the open note's. */
  let folder = $state('');
  /** The notes deleted lately, with when. */
  let deleted = $state<(NoteMeta & { deleted: number })[]>([]);
  /** The list shown: the notes, or those deleted lately. */
  let view = $state<'notes' | 'deleted'>('notes');
  let query = $state('');
  let sel = $state(0);
  /** The notes read (the list as it will be); till then, the arrows pressed, to move from where it starts, and whether enter was. */
  let loaded = false, early = 0, enterEarly = false;
  /** What's being named: a note or a folder renamed, or a new folder; and the name typed. */
  let renaming = $state<{ kind: 'note'; id: string } | { kind: 'folder'; path: string } | { kind: 'newfolder' } | null>(null);
  let newName = $state('');
  /** The note or folder waiting for its delete to be confirmed: a second del (keys), or a click on "delete" (mouse). */
  let deleting = $state<{ id: string; by: 'keys' | 'mouse' } | null>(null);
  /** A note or folder being moved: the list shows folders, to pick where it goes (`thenClose`: opened for it, by \move). */
  let moving = $state<{ kind: 'note'; id: string; name: string; from: string; thenClose: boolean } | { kind: 'folder'; path: string; thenClose: boolean } | null>(null);
  /** A note or folder dragged with the mouse, and the folder it's over. */
  let dragging = $state<{ kind: 'note'; id: string } | { kind: 'folder'; path: string } | null>(null);
  let dropOn = $state<string | null>(null);
  let input: HTMLInputElement | undefined = $state();
  let nameInput: HTMLInputElement | undefined = $state();

  type Row =
    | { kind: 'note'; note: NoteMeta }
    | { kind: 'folder'; path: string }
    | { kind: 'up' }
    | { kind: 'here' }
    | { kind: 'new' }
    | { kind: 'newfolder' }
    | { kind: 'file' }
    | { kind: 'welcome' }
    | { kind: 'history' }
    | { kind: 'import' }
    | { kind: 'deleted' }
    | { kind: 'gone'; note: NoteMeta & { deleted: number } }
    | { kind: 'back' };
  const rowKey = (r: Row) => (r.kind === 'note' || r.kind === 'gone' ? r.note.id : r.kind === 'folder' ? `folder:${r.path}` : r.kind);
  /** Whether the browser keeps the notes for good (else it may clear them when the disk runs low). */
  let safe = $state<boolean | null>(null);
  /** The notes whose text has what's typed, with the line it's in. */
  let hits = $state(new Map<string, string>());
  const text = $derived(query.trim().toLowerCase());
  const byName = (n: NoteMeta) => `${shownName(n)} ${n.title} ${n.file ?? ''}`.toLowerCase().includes(text);
  /** The folders right in a folder. */
  const inside = (f: string) => folders.filter((g) => parentOf(g) === f);
  /** How many notes a folder has, in its own folders too. */
  const count = (f: string) => notes.filter((n) => within(n.folder, f) && n.folder).length;
  /** Where a folder being moved can go: not into itself. */
  const canTake = (f: string) => moving?.kind !== 'folder' || !within(f, moving.path);
  // filtered: every folder and note with what's typed, found by name first, then by what they say
  const shownFolders = $derived(text ? folders.filter((f) => f.toLowerCase().includes(text)) : inside(folder));
  const shown = $derived.by(() => {
    if (!text) return notes.filter((n) => n.folder === folder);
    return [...notes.filter(byName), ...notes.filter((n) => !byName(n) && hits.has(n.id))];
  });
  let searching = 0;
  $effect(() => {
    const q = text;
    const n = ++searching;
    if (moving || q.length < 2) return void (hits = new Map());
    const t = setTimeout(async () => {
      const found = await searchNotes(q);
      if (n === searching) hits = found;
    }, 120);
    return () => clearTimeout(t);
  });
  /** The line a note was found by, marked where what's typed is in it. */
  function snippet(line: string): [string, boolean][] {
    const q = text, at = line.toLowerCase().indexOf(q);
    return at < 0 ? [[line, false]] : [[line.slice(0, at), false], [line.slice(at, at + q.length), true], [line.slice(at + q.length), false]];
  }
  const up: Row[] = $derived(folder && !text ? [{ kind: 'up' }] : []);
  const rows = $derived.by<Row[]>(() => {
    if (view === 'deleted') return [...deleted.map((note) => ({ kind: 'gone' as const, note })), { kind: 'back' }];
    const fs = shownFolders.map((path) => ({ kind: 'folder' as const, path }));
    if (moving) {
      // (no "move here" where it is already)
      const from = moving.kind === 'note' ? moving.from : parentOf(moving.path);
      return [...up, ...fs.filter((r) => canTake(r.path)), ...(text || folder === from ? [] : [{ kind: 'here' as const }]), { kind: 'newfolder' }];
    }
    return [
      ...up,
      ...fs,
      ...shown.map((note) => ({ kind: 'note' as const, note })),
      { kind: 'new' },
      { kind: 'newfolder' },
      { kind: 'file' },
      { kind: 'welcome' },
      { kind: 'history' },
      { kind: 'import' },
      ...(deleted.length ? [{ kind: 'deleted' as const }] : []),
    ];
  });

  async function refresh() {
    notes = await listNotes();
    folders = await listFolders();
    deleted = await deletedNotes();
    if (!deleted.length) view = 'notes';
    // the open note may not be saved yet (an empty new one): list it anyway
    const here = ed.file.folder ?? '';
    if (ed.file.id && !notes.some((n) => n.id === ed.file.id)) notes.unshift({ id: ed.file.id, name: ed.file.name, title: '', updated: Date.now(), folder: here });
    if (here && !folders.includes(here)) folders = [...folders, ...[here, parentOf(here)].filter((f) => f && !folders.includes(f))].sort((a, b) => a.localeCompare(b));
    // (a folder gone, renamed or deleted elsewhere: the nearest one still here)
    while (folder && !folders.includes(folder)) folder = parentOf(folder);
    sel = Math.max(0, Math.min(sel, rows.length - 1));
  }

  const close = () => (ed.showNotes = false);

  /** Into a folder (or up out of one), from its first row. */
  function go(f: string) {
    const was = folder;
    folder = f;
    query = '';
    deleting = null;
    // (up: on the folder come out of)
    void tick().then(() => (sel = Math.max(0, rows.findIndex((r) => r.kind === 'folder' && r.path === was))));
    input?.focus();
  }

  async function act(r: Row) {
    // (found by what it says: there, found)
    if (r.kind === 'note') {
      const found = text && !byName(r.note) && hits.has(r.note.id) ? text : '';
      await ed.files.openKept(r.note.id);
      if (found) ed.finder.findText(found);
    }
    else if (r.kind === 'folder') go(r.path);
    else if (r.kind === 'up') go(parentOf(folder));
    else if (r.kind === 'here') await moveTo(folder);
    else if (r.kind === 'new') (close(), await ed.files.newNote(folder));
    else if (r.kind === 'newfolder') await startRename({ kind: 'newfolder' });
    else if (r.kind === 'welcome') await ed.openWelcome();
    else if (r.kind === 'history') (close(), await ed.history.show());
    else if (r.kind === 'import') await ed.files.importNotes();
    else if (r.kind === 'deleted' || r.kind === 'back') showView(r.kind === 'deleted' ? 'deleted' : 'notes');
    else if (r.kind === 'gone') await ed.files.restoreKept(r.note.id);
    else await ed.files.openFromDisk(folder);
  }

  function showView(v: 'notes' | 'deleted') {
    view = v;
    sel = 0;
    deleting = null;
    input?.focus();
  }

  async function startRename(what: NonNullable<typeof renaming>) {
    renaming = what;
    if (what.kind === 'note') {
      const n = notes.find((n) => n.id === what.id)!;
      newName = n.name === 'untitled' ? n.title || '' : n.name;
    } else newName = what.kind === 'folder' ? folderName(what.path) : '';
    deleting = null;
    await tick();
    nameInput?.select();
  }

  async function finishRename() {
    // (once: enter, then the field's blur as it goes)
    const r = renaming;
    if (!r) return;
    renaming = null;
    // (the keys back to the filter at once: the field named in is going)
    input?.focus();
    let select: string | null = null;
    if (r.kind === 'note') await ed.files.renameKept(r.id, newName);
    else if (r.kind === 'newfolder') {
      const path = folderPath(folder, newName);
      if (path) {
        await ed.files.makeFolder(path);
        select = `folder:${path}`;
      }
    } else {
      const to = folderPath(parentOf(r.path), newName);
      if (to && to !== r.path) {
        if (folders.includes(to)) ed.flash(`there's a folder called “${folderName(to)}” there already`);
        else {
          await ed.files.moveFolder(r.path, to);
          if (within(folder, r.path)) folder = to + folder.slice(r.path.length);
          select = `folder:${to}`;
        }
      }
    }
    await refresh();
    if (select) sel = Math.max(0, rows.findIndex((row) => rowKey(row) === select));
    input?.focus();
  }

  /** The key a note or folder is deleted by: a note's id, or its folder's. */
  const delKey = (r: Row) => (r.kind === 'note' || r.kind === 'gone' ? r.note.id : r.kind === 'folder' ? `folder:${r.path}` : '');

  async function remove(r: Row, by: 'keys' | 'mouse') {
    const key = delKey(r);
    if (deleting?.id !== key) return void (deleting = { id: key, by });
    deleting = null;
    if (r.kind === 'gone') await ed.files.forgetKept(r.note.id);
    else if (r.kind === 'note') await ed.files.deleteKept(r.note.id);
    else if (r.kind === 'folder') await ed.files.deleteFolder(r.path);
    await refresh();
    input?.focus();
  }

  function startMove(r: Row) {
    if (r.kind === 'note') moving = { kind: 'note', id: r.note.id, name: shownName(r.note) || 'untitled', from: r.note.folder, thenClose: false };
    else if (r.kind === 'folder') moving = { kind: 'folder', path: r.path, thenClose: false };
    else return;
    query = '';
    deleting = null;
    sel = 0;
    input?.focus();
  }

  /**
   * What's being moved put in folder `to`; the list then shows it there. (`what` dropped there
   * instead: the list stays where it is.)
   */
  async function moveTo(to: string, dropped?: { kind: 'note'; id: string } | { kind: 'folder'; path: string }) {
    const what = dropped ?? moving;
    if (!what) return;
    const thenClose = moving?.thenClose ?? false;
    moving = null;
    let select = '';
    if (what.kind === 'note') {
      if (notes.find((n) => n.id === what.id)?.folder !== to) await ed.files.moveKept(what.id, to);
      select = what.id;
    } else {
      const path = folderPath(to, folderName(what.path));
      if (within(to, what.path)) return;
      if (path !== what.path) {
        if (folders.includes(path)) return ed.flash(`there's a folder called “${folderName(path)}” there already`);
        await ed.files.moveFolder(what.path, path);
        ed.flash(`moved to ${to || 'the top folder'}`);
      }
      select = `folder:${path}`;
    }
    if (thenClose) return close();
    if (dropped) return void (await refresh());
    folder = to;
    query = '';
    await refresh();
    sel = Math.max(0, rows.findIndex((r) => rowKey(r) === select));
    input?.focus();
  }

  function cancelMove() {
    if (moving?.thenClose) return close();
    moving = null;
    sel = 0;
  }

  // ── dragging a note or folder onto a folder (with the mouse) ──
  function dragStart(e: DragEvent, r: Row) {
    if (r.kind === 'note') dragging = { kind: 'note', id: r.note.id };
    else if (r.kind === 'folder') dragging = { kind: 'folder', path: r.path };
    else return;
    e.dataTransfer?.setData('text/plain', r.kind === 'note' ? shownName(r.note) : r.path);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
  }
  /** Whether what's dragged can go in folder `to`. */
  function takes(to: string) {
    const d = dragging;
    if (!d) return false;
    return d.kind === 'note' ? notes.find((n) => n.id === d.id)?.folder !== to : parentOf(d.path) !== to && !within(to, d.path);
  }
  function dragOver(e: DragEvent, to: string) {
    if (!takes(to)) return;
    e.preventDefault();
    dropOn = to;
  }
  function drop(e: DragEvent, to: string) {
    e.preventDefault();
    const what = takes(to) ? dragging : null;
    dragging = dropOn = null;
    if (what) void moveTo(to, what);
  }
  /** The folder a row stands for, to drop on: a folder, or the one up. */
  const dropTarget = (r: Row) => (r.kind === 'folder' ? r.path : r.kind === 'up' ? parentOf(folder) : null);

  function onKey(e: KeyboardEvent) {
    const r = rows[sel];
    if (renaming) {
      if (e.key === 'Enter') finishRename();
      else if (e.key === 'Escape') (renaming = null), input?.focus();
      else return;
      e.preventDefault();
      return;
    }
    // (in the filter, with nothing typed: the arrows across, and backspace, go into and out of folders)
    const empty = !query && view === 'notes';
    switch (e.key) {
      case 'Escape': deleting ? (deleting = null) : moving ? cancelMove() : view === 'deleted' ? showView('notes') : close(); break;
      case 'ArrowDown': loaded ? (sel = (sel + 1) % rows.length) : early++; deleting = null; break;
      case 'ArrowUp': loaded ? (sel = (sel - 1 + rows.length) % rows.length) : early--; deleting = null; break;
      case 'Enter': if (!loaded) enterEarly = true; else if (r) act(r); break;
      case 'ArrowRight': if (empty && r?.kind === 'folder') go(r.path); else return; break;
      case 'ArrowLeft': case 'Backspace': if (empty && folder) go(parentOf(folder)); else return; break;
      case 'F2': if (r?.kind === 'note' && !moving) startRename({ kind: 'note', id: r.note.id }); else if (r?.kind === 'folder') startRename({ kind: 'folder', path: r.path }); break;
      case 'Delete': {
        // (in the filter, del first deletes what's after its caret)
        const t = e.target as HTMLInputElement;
        const atEnd = t !== input || (t.selectionStart === t.value.length && t.selectionEnd === t.value.length);
        if ((r?.kind === 'note' || r?.kind === 'gone' || (r?.kind === 'folder' && !moving)) && atEnd) remove(r, 'keys');
        else return;
        break;
      }
      default:
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') (close(), ed.files.newNote(folder));
        else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') close();
        else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'm' && r && !moving && view === 'notes') startMove(r);
        else return;
    }
    e.preventDefault();
  }

  const ago = (t: number) => {
    const s = (Date.now() - t) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    const d = Math.floor(s / 86400);
    return d < 30 ? `${d} d ago` : new Date(t).toLocaleDateString();
  };
  const plural = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`;
  /** The folders a path goes through, to show at the top and go back to: [name, path]. */
  const crumbs = $derived(folder ? folder.split('/').map((name, i, all) => [name, all.slice(0, i + 1).join('/')] as const) : []);

  onMount(() => {
    // the latest other note in this folder first: ctrl+o, enter goes back and forth between two
    // notes (and the arrows pressed meanwhile, from there)
    folder = ed.file.folder ?? '';
    refresh().then(() => {
      loaded = true;
      const other = rows.findIndex((r) => r.kind === 'note' && r.note.id !== ed.file.id);
      const from = query || moving ? 0 : Math.max(0, other < 0 ? rows.findIndex((r) => r.kind === 'note') : other);
      sel = (((from + early) % rows.length) + rows.length) % rows.length;
      if (enterEarly && rows[sel]) void act(rows[sel]);
    });
    keptForGood().then((k) => (safe = k));
    input?.focus();
  });
  // opened by \move (or asked again as the list closes, so it stays): the open note's folder to pick
  $effect(() => {
    const id = ed.notesMove;
    if (!id) return;
    ed.notesMove = null;
    void refresh().then(() => {
      const n = notes.find((n) => n.id === id);
      if (!n) return;
      moving = { kind: 'note', id, name: shownName(n) || 'untitled', from: n.folder, thenClose: true };
      folder = n.folder;
      query = '';
      sel = 0;
    });
  });
  // notes restored: listed
  $effect(() => {
    if (ed.files.notesChanged) void refresh();
  });
  // filtering starts from the top
  $effect(() => {
    void query;
    sel = 0;
    deleting = null;
  });
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="scrim" onmousedown={(e) => e.target === e.currentTarget && close()}>
  <div class="panel" role="dialog" aria-modal="true" aria-label="notes" tabindex="-1" transition:fly={{ y: 8, duration: 180, easing: cubicOut }} onkeydown={onKey}>
    {#if view === 'deleted'}
      <div class="title">recently deleted <span>· deleted for good after 30 days</span></div>
    {:else}
      <div class="title">
        {#if moving}move {moving.kind === 'note' ? `“${moving.name}”` : `the folder “${folderName(moving.path)}”`} to{:else}<!-- (the top: dropped on, a note goes there) --><button class="crumb" class:drop={dropOn === ''} onclick={() => go('')} ondragover={(e) => dragOver(e, '')} ondragleave={() => dropOn === '' && (dropOn = null)} ondrop={(e) => drop(e, '')}>notes</button>{/if}
        {#each crumbs as [name, path] (path)}<span class="sep">/</span><button class="crumb" class:drop={dropOn === path} onclick={() => go(path)} ondragover={(e) => dragOver(e, path)} ondragleave={() => dropOn === path && (dropOn = null)} ondrop={(e) => drop(e, path)}>{name}</button>{/each}
        {#if moving && !folder}<span class="sep">/</span><span class="crumb">the top folder</span>{/if}
        {#if !moving}<span>· saved in this browser{#if safe === false}, which may clear them, so back them up{/if}</span>{/if}
      </div>
    {/if}
    <div class="search"><span class="sigil">/</span><input bind:this={input} bind:value={query} placeholder={moving ? 'find a folder' : 'filter, in every folder'} spellcheck="false" aria-label="filter notes" /></div>
    <div class="list" role="listbox" aria-label="notes">
      {#each rows as r, i (rowKey(r))}
        {@const target = view === 'notes' ? dropTarget(r) : null}
        <div
          class="row"
          role="option"
          tabindex="-1"
          aria-selected={i === sel}
          class:sel={i === sel}
          class:action={r.kind !== 'note' && r.kind !== 'folder'}
          class:drop={target !== null && dropOn === target}
          draggable={(r.kind === 'note' || r.kind === 'folder') && !renaming && !moving && view === 'notes'}
          ondragstart={(e) => dragStart(e, r)}
          ondragend={() => (dragging = dropOn = null)}
          ondragover={(e) => target !== null && dragOver(e, target)}
          ondragleave={() => target !== null && dropOn === target && (dropOn = null)}
          ondrop={(e) => target !== null && drop(e, target)}
          onmousemove={() => (sel = i)}
          onmouseleave={() => deleting?.by === 'mouse' && deleting.id === delKey(r) && (deleting = null)}
          onclick={() => !renaming && act(r)}
        >
          {#if r.kind === 'note'}
            {@const n = r.note}
            {#if renaming?.kind === 'note' && renaming.id === n.id}
              <input class="rename" bind:this={nameInput} bind:value={newName} onblur={finishRename} onclick={(e) => e.stopPropagation()} aria-label="new name" />
            {:else}
              <span class="name" class:current={n.id === ed.file.id}>{shownName(n) || 'untitled'}</span>
              {#if deleting?.id === n.id && deleting.by === 'keys'}
                <span class="warn">del again to delete</span>
              {:else}
                {#if text && n.folder}<span class="where" title="the folder it's in">{n.folder}</span>{/if}
                {#if n.file}<span class="file" title="also saved to this file">↔ {n.file}</span>{/if}
                <span class="when">{n.id === ed.file.id ? 'open' : ago(n.updated)}</span>
              {/if}
              <button class="icon" title="rename (F2)" aria-label="rename" onclick={(e) => (e.stopPropagation(), startRename({ kind: 'note', id: n.id }))}>✎</button>
              <button class="icon" title="move to a folder (ctrl+m)" aria-label="move" onclick={(e) => (e.stopPropagation(), startMove(r))}>⇢</button>
              {#if deleting?.id === n.id && deleting.by === 'mouse'}
                <button class="confirm" aria-label="delete this note" onclick={(e) => (e.stopPropagation(), remove(r, 'mouse'))}>delete</button>
              {:else}
                <button class="icon danger" title="delete (del twice)" aria-label="delete" onclick={(e) => (e.stopPropagation(), remove(r, 'mouse'))}>✕</button>
              {/if}
              {#if text && hits.has(n.id) && !byName(n)}
                <span class="snippet">{#each snippet(hits.get(n.id)!) as [part, hit], k (k)}<span class:hit>{part}</span>{/each}</span>
              {/if}
            {/if}
          {:else if r.kind === 'folder'}
            {@const k = count(r.path)}
            {#if renaming?.kind === 'folder' && renaming.path === r.path}
              <input class="rename" bind:this={nameInput} bind:value={newName} onblur={finishRename} onclick={(e) => e.stopPropagation()} aria-label="new folder name" />
            {:else}
              <span class="name folder">{text ? r.path : folderName(r.path)}</span>
              {#if deleting?.id === `folder:${r.path}` && deleting.by === 'keys'}
                <span class="warn">del again to delete it{k ? ` and its ${plural(k, 'note')}` : ''}</span>
              {:else}
                <span class="when">{k ? plural(k, 'note') : 'empty'}</span>
              {/if}
              {#if !moving}
                <button class="icon" title="rename (F2)" aria-label="rename folder" onclick={(e) => (e.stopPropagation(), startRename({ kind: 'folder', path: r.path }))}>✎</button>
                <button class="icon" title="move to a folder (ctrl+m)" aria-label="move folder" onclick={(e) => (e.stopPropagation(), startMove(r))}>⇢</button>
                {#if deleting?.id === `folder:${r.path}` && deleting.by === 'mouse'}
                  <button class="confirm" aria-label="delete this folder" onclick={(e) => (e.stopPropagation(), remove(r, 'mouse'))}>delete{k ? ` with ${plural(k, 'note')}` : ''}</button>
                {:else}
                  <button class="icon danger" title="delete with its notes (del twice)" aria-label="delete folder" onclick={(e) => (e.stopPropagation(), remove(r, 'mouse'))}>✕</button>
                {/if}
              {/if}
            {/if}
          {:else if r.kind === 'up'}
            <span class="name">‹ {folderName(parentOf(folder)) || 'notes'}</span><span class="when">up a folder</span>{#if ed.input === 'keys'}<kbd>backspace</kbd>{/if}
          {:else if r.kind === 'here'}
            <span class="name">move here</span><span class="when">into {folder || 'the top folder'}</span>
          {:else if r.kind === 'newfolder'}
            {#if renaming?.kind === 'newfolder'}
              <input class="rename" bind:this={nameInput} bind:value={newName} onblur={finishRename} onclick={(e) => e.stopPropagation()} placeholder="folder name" aria-label="folder name" />
            {:else}
              <span class="name">+ new folder</span><span class="when">{folder ? `in ${folder}` : ''}</span>
            {/if}
          {:else if r.kind === 'new'}
            <span class="name">+ new note</span>{#if ed.input === 'keys'}<kbd>ctrl+n</kbd>{/if}
          {:else if r.kind === 'file'}
            <span class="name">open a file…</span><span class="when">{canUseFiles() ? 'a note, markdown or LaTeX file' : '.ntx, .md or .tex'}</span>
          {:else if r.kind === 'welcome'}
            <span class="name">the welcome note</span><span class="when">a tour of every feature</span>
          {:else if r.kind === 'history'}
            <span class="name">note history…</span><span class="when">past versions of this note</span>
          {:else if r.kind === 'import'}
            <span class="name">import notes…</span><span class="when">from a zip, .ntx or .md files</span>
          {:else if r.kind === 'deleted'}
            <span class="name">recently deleted…</span><span class="when">{plural(deleted.length, 'note')}</span>
          {:else if r.kind === 'back'}
            <span class="name">‹ back to the notes</span>
          {:else}
            {@const n = r.note}
            <span class="name">{shownName(n) || 'untitled'}</span>
            {#if deleting?.id === n.id && deleting.by === 'keys'}
              <span class="warn">del again to delete for good</span>
            {:else}
              {#if n.folder}<span class="where" title="the folder it goes back to">{n.folder}</span>{/if}
              <span class="when">deleted {ago(n.deleted)}</span>
            {/if}
            <button class="icon" title="restore (enter)" aria-label="restore" onclick={(e) => (e.stopPropagation(), act(r))}>↺</button>
            {#if deleting?.id === n.id && deleting.by === 'mouse'}
              <button class="confirm" aria-label="delete this note for good" onclick={(e) => (e.stopPropagation(), remove(r, 'mouse'))}>delete for good</button>
            {:else}
              <button class="icon danger" title="delete for good (del twice)" aria-label="delete for good" onclick={(e) => (e.stopPropagation(), remove(r, 'mouse'))}>✕</button>
            {/if}
          {/if}
        </div>
      {/each}
    </div>
    {#if ed.input === 'keys'}
      <div class="foot">
        {view === 'deleted' ? '⏎ restore · del twice to delete for good · esc back' : moving ? '⏎ open a folder, or move here · ← up · esc cancel' : '⏎ open · F2 rename · ctrl+m move · del twice to delete · ← up · esc close'}
      </div>
    {/if}
  </div>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 30;
    display: grid;
    place-items: start center;
    padding-top: 12vh;
    background: var(--scrim);
    font-family: var(--mono);
    font-size: 12.5px;
    font-variant-ligatures: none;
  }
  .panel {
    width: min(560px, 92vw);
    max-height: 72vh;
    display: flex;
    flex-direction: column;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 16px 0 8px;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
  }
  .title {
    color: var(--accent);
    font-weight: 700;
    font-size: 14px;
    padding: 0 18px 10px;
  }
  .title span { color: var(--muted); font-weight: 400; font-size: 11.5px; }
  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 18px 8px;
    padding: 6px 10px;
    border: 1px solid var(--border);
    border-radius: 5px;
  }
  .sigil { color: var(--accent); }
  input {
    flex: 1;
    min-width: 0;
    background: none;
    border: none;
    outline: none;
    color: var(--fg);
    font: inherit;
  }
  .list { overflow-y: auto; }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 10px;
    padding: 6px 18px;
    cursor: pointer;
    color: var(--fg);
    border-left: 2px solid transparent;
  }
  .row.sel {
    background: var(--sel-bg);
    border-left-color: var(--accent);
  }
  .row.sel .name { color: var(--accent); }
  .row.action .name { color: var(--muted); }
  .row.action.sel .name { color: var(--accent); }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name.current::after { content: ' ●'; color: var(--accent); font-size: 0.8em; }
  .file, .when, kbd { color: var(--muted); font-size: 11px; white-space: nowrap; font-family: inherit; }
  .file { max-width: 30%; overflow: hidden; text-overflow: ellipsis; }
  .warn { color: var(--danger); font-size: 11px; }
  /* the folders the list is in, at the top: a click goes back to one */
  .crumb {
    background: none;
    border: none;
    border-radius: 3px;
    padding: 0 2px;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  button.crumb:hover { text-decoration: underline; }
  .title .sep { color: var(--muted); font-weight: 400; font-size: inherit; padding: 0 2px; }
  .name.folder::before { content: '▸ '; color: var(--accent); }
  .where { color: var(--muted); font-size: 11px; white-space: nowrap; max-width: 30%; overflow: hidden; text-overflow: ellipsis; }
  .where::before { content: '▸ '; }
  /* a folder a note or folder is dragged over */
  .row.drop, .crumb.drop { background: color-mix(in srgb, var(--accent) 22%, transparent); }
  /* the line a note was found by */
  .snippet {
    flex-basis: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--muted);
    font-family: var(--prose);
    font-size: 12px;
  }
  .snippet .hit {
    color: var(--fg);
    background: color-mix(in srgb, var(--accent) 22%, transparent);
    border-radius: 2px;
  }
  .confirm {
    background: var(--danger);
    border: none;
    border-radius: 3px;
    padding: 1px 7px;
    color: var(--bg);
    font: inherit;
    font-size: 11px;
    cursor: pointer;
  }
  .rename {
    border-bottom: 1px solid var(--accent);
    padding: 1px 0;
  }
  .icon {
    background: none;
    border: none;
    color: var(--muted);
    font: inherit;
    cursor: pointer;
    padding: 0 2px;
    opacity: 0;
  }
  .row:hover .icon, .row.sel .icon { opacity: 1; }
  .icon:hover { color: var(--accent); }
  .icon.danger:hover { color: var(--danger); }
  .foot {
    color: var(--muted);
    font-size: 11px;
    padding: 8px 18px 2px;
    border-top: 1px solid var(--border);
    margin-top: 6px;
  }
</style>
