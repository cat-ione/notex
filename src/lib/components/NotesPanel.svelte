<script lang="ts">
  // Recent notes (ctrl+o, or the file menu): every note kept, the one opened last first, each
  // with its folder. Type to find one (by name, folder, or what it says: the line it's in
  // shows, and opening the note finds it there); ↑ ↓ and Enter open; F2 renames; del twice
  // deletes. With the mouse: click to open, ✎ renames, ✕ then "delete" deletes. The file
  // menu's "recently deleted" opens it on the notes deleted lately (kept 30 days): enter
  // restores one, del twice deletes it for good.
  import { onMount, tick } from 'svelte';
  import { glide } from '$lib/candy';
  import { animationsNow } from '$lib/config';
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import type { Editor } from '$lib/editor.svelte';
  import { deletedNotes, keptForGood, listNotes, searchNotes, shownName, type NoteMeta } from '$lib/library';
  import { readRecent } from '$lib/recent';
  import { vault } from '$lib/vault.svelte';

  let { ed }: { ed: Editor } = $props();
  const extra = $derived(animationsNow(ed.config.ui.animations) === 'extra');

  let notes = $state<NoteMeta[]>([]);
  /** The notes deleted lately, with when. */
  let deleted = $state<(NoteMeta & { deleted: number })[]>([]);
  /** The list shown: the notes, or those deleted lately. */
  let view = $state<'notes' | 'deleted'>('notes');
  let query = $state('');
  let sel = $state(0);
  /** The notes read (the list as it will be); till then, the arrows pressed, to move from where it starts, and whether enter was. */
  let loaded = false, early = 0, enterEarly = false;
  /** The note being renamed, and its new name. */
  let renaming = $state<string | null>(null);
  let newName = $state('');
  /** The note waiting for its delete to be confirmed: a second del (keys), or a click on "delete" (mouse). */
  let deleting = $state<{ id: string; by: 'keys' | 'mouse' } | null>(null);
  let input: HTMLInputElement | undefined = $state();
  let nameInput: HTMLInputElement | undefined = $state();

  type Row = { kind: 'note'; note: NoteMeta } | { kind: 'gone'; note: NoteMeta & { deleted: number } };
  /** Whether the browser keeps the notes for good (else it may clear them when the disk runs low). */
  let safe = $state<boolean | null>(null);
  /** The notes whose text has what's typed, with the line it's in. */
  let hits = $state(new Map<string, string>());
  // what's typed: words, found in a note's name, its folder, or what it says
  const text = $derived(query.trim().toLowerCase().split(/\s+/).filter(Boolean).join(' '));
  const byName = (n: NoteMeta) => `${shownName(n)} ${n.title} ${n.file ?? ''} ${n.folder}`.toLowerCase().includes(text);
  // (found by name first, then by what they say)
  const shown = $derived(!text ? notes : [...notes.filter(byName), ...notes.filter((n) => !byName(n) && hits.has(n.id))]);
  let searching = 0;
  $effect(() => {
    const q = text;
    const n = ++searching;
    if (q.trim().length < 2) return void (hits = new Map());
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
  const rows = $derived<Row[]>(view === 'deleted' ? deleted.map((note) => ({ kind: 'gone' as const, note })) : shown.map((note) => ({ kind: 'note' as const, note })));

  async function refresh() {
    // the one opened last first, then the rest as they were last saved
    const opened = readRecent().map((r) => r.id);
    const rank = (n: NoteMeta) => {
      const k = opened.indexOf(n.id);
      return k < 0 ? opened.length : k;
    };
    notes = (await listNotes()).sort((a, b) => rank(a) - rank(b) || b.updated - a.updated);
    deleted = await deletedNotes(Date.now(), ed.config.files.keepDeletedDays * 864e5);
    // the open note may not be saved yet (an empty new one): list it anyway
    if (ed.file.id && !notes.some((n) => n.id === ed.file.id)) notes.unshift({ id: ed.file.id, name: ed.file.name, title: '', updated: Date.now(), folder: ed.file.folder ?? '' });
    sel = Math.max(0, Math.min(sel, rows.length - 1));
  }

  const close = () => (ed.showNotes = false);

  async function act(r: Row) {
    // (found by what it says: there, found)
    if (r.kind === 'note') {
      const found = text && !byName(r.note) && hits.has(r.note.id) ? text : '';
      await ed.files.openKept(r.note.id);
      if (found) ed.finder.findText(found);
    } else await ed.files.restoreKept(r.note.id);
  }

  function showView(v: 'notes' | 'deleted') {
    view = v;
    sel = 0;
    deleting = null;
    input?.focus();
  }

  async function startRename(n: NoteMeta) {
    renaming = n.id;
    newName = n.name === 'untitled' ? n.title || '' : n.name;
    deleting = null;
    await tick();
    nameInput?.select();
  }

  async function finishRename() {
    if (renaming) await ed.files.renameKept(renaming, newName);
    renaming = null;
    await refresh();
    input?.focus();
  }

  async function remove(n: NoteMeta, by: 'keys' | 'mouse') {
    if (deleting?.id !== n.id) return void (deleting = { id: n.id, by });
    deleting = null;
    if (view === 'deleted') await ed.files.forgetKept(n.id);
    else await ed.files.deleteKept(n.id);
    await refresh();
    input?.focus();
  }

  function onKey(e: KeyboardEvent) {
    const r = rows[sel];
    if (renaming) {
      if (e.key === 'Enter') finishRename();
      else if (e.key === 'Escape') (renaming = null), input?.focus();
      else return;
      e.preventDefault();
      return;
    }
    switch (e.key) {
      case 'Escape': deleting ? (deleting = null) : close(); break;
      case 'ArrowDown': loaded ? rows.length && (sel = (sel + 1) % rows.length) : early++; deleting = null; break;
      case 'ArrowUp': loaded ? rows.length && (sel = (sel - 1 + rows.length) % rows.length) : early--; deleting = null; break;
      case 'Enter': if (!loaded) enterEarly = true; else if (r) act(r); break;
      case 'F2': if (r?.kind === 'note') startRename(r.note); break;
      case 'Delete': {
        // (in the filter, del first deletes what's after its caret)
        const t = e.target as HTMLInputElement;
        const atEnd = t !== input || (t.selectionStart === t.value.length && t.selectionEnd === t.value.length);
        if (r && atEnd) remove(r.note, 'keys');
        else return;
        break;
      }
      default:
        if ((e.ctrlKey || e.metaKey) !== e.altKey && e.key.toLowerCase() === 'n') (close(), ed.files.newNote());
        else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') close();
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

  onMount(() => {
    // the note opened before this one first: ctrl+o, enter goes back and forth between two
    // notes (and the arrows pressed meanwhile, from there)
    refresh().then(() => {
      loaded = true;
      if (!rows.length) return;
      const from = query ? 0 : Math.max(0, notes.findIndex((n) => n.id !== ed.file.id));
      sel = (((from + early) % rows.length) + rows.length) % rows.length;
      if (enterEarly && rows[sel]) void act(rows[sel]);
    });
    keptForGood().then((k) => (safe = k));
    input?.focus();
  });
  // (opened by the file menu's "recently deleted": those)
  $effect(() => {
    if (ed.ws.notesDeleted) (ed.ws.notesDeleted = false), void refresh().then(() => showView('deleted'));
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
  <div class="panel" role="dialog" aria-modal="true" aria-label={view === 'deleted' ? 'recently deleted' : 'recent notes'} tabindex="-1" transition:fly={{ y: 8, duration: 180, easing: cubicOut }} onkeydown={onKey}>
    {#if view === 'deleted'}
      <div class="title">recently deleted <span>· deleted for good after {ed.config.files.keepDeletedDays} days</span></div>
    {:else}
      <!-- (kept in the browser only: how to keep them for good, a folder on disk where the browser can pick one) -->
      <div class="title">recent notes{#if safe === false && !vault.on}{' '}<span>· this browser may clear them{#if vault.canPick()}, so <button class="keep" onclick={() => { close(); void ed.files.chooseFolder(); }}>keep them in a folder</button>{:else}; ctrl+s saves a note to a file{/if}</span>{/if}</div>
    {/if}
    <div class="search"><span class="sigil">/</span><input bind:this={input} bind:value={query} placeholder="find a note" spellcheck="false" aria-label="find a note" /></div>
    <div class="list" role="listbox" aria-label="notes" use:glide={extra}>
      {#each rows as r, i (r.note.id)}
        <div
          class="row"
          role="option"
          tabindex="-1"
          aria-selected={i === sel}
          class:sel={i === sel}
          onmousemove={() => (sel = i)}
          onmouseleave={() => deleting?.by === 'mouse' && deleting.id === r.note.id && (deleting = null)}
          onclick={() => renaming !== r.note.id && act(r)}
        >
          {#if r.kind === 'note'}
            {@const n = r.note}
            {#if renaming === n.id}
              <input class="rename" bind:this={nameInput} bind:value={newName} onblur={finishRename} onclick={(e) => e.stopPropagation()} aria-label="new name" />
            {:else}
              <span class="name" class:current={n.id === ed.file.id}>{shownName(n) || 'untitled'}</span>
              {#if deleting?.id === n.id && deleting.by === 'keys'}
                <span class="warn">del again to delete</span>
              {:else}
                {#if n.folder}<span class="where">{n.folder}</span>{/if}
                {#if n.file}<span class="file">↔ {n.file}</span>{/if}
                <span class="when">{n.id === ed.file.id ? 'open' : ago(n.updated)}</span>
              {/if}
              <button class="icon" title="rename" aria-label="rename" onclick={(e) => (e.stopPropagation(), startRename(n))}>✎</button>
              {#if deleting?.id === n.id && deleting.by === 'mouse'}
                <button class="confirm" aria-label="delete this note" onclick={(e) => (e.stopPropagation(), remove(n, 'mouse'))}>delete</button>
              {:else}
                <button class="icon danger" title="delete" aria-label="delete" onclick={(e) => (e.stopPropagation(), remove(n, 'mouse'))}>✕</button>
              {/if}
              {#if text && hits.has(n.id) && !byName(n)}
                <span class="snippet">{#each snippet(hits.get(n.id)!) as [part, hit], k (k)}<span class:hit>{part}</span>{/each}</span>
              {/if}
            {/if}
          {:else}
            {@const n = r.note}
            <span class="name">{shownName(n) || 'untitled'}</span>
            {#if deleting?.id === n.id && deleting.by === 'keys'}
              <span class="warn">del again to delete for good</span>
            {:else}
              {#if n.folder}<span class="where">{n.folder}</span>{/if}
              <span class="when">deleted {ago(n.deleted)}</span>
            {/if}
            <button class="icon" title="restore" aria-label="restore" onclick={(e) => (e.stopPropagation(), act(r))}>↺</button>
            {#if deleting?.id === n.id && deleting.by === 'mouse'}
              <button class="confirm" aria-label="delete this note for good" onclick={(e) => (e.stopPropagation(), remove(n, 'mouse'))}>delete for good</button>
            {:else}
              <button class="icon danger" title="delete for good" aria-label="delete for good" onclick={(e) => (e.stopPropagation(), remove(n, 'mouse'))}>✕</button>
            {/if}
          {/if}
        </div>
      {:else}
        <div class="empty">{view === 'deleted' ? 'nothing deleted lately' : text ? 'no note has that' : 'no notes yet'}</div>
      {/each}
    </div>
    {#if ed.input === 'keys'}<div class="foot">{view === 'deleted' ? '⏎ restore · del twice to delete for good · esc close' : '⏎ open · F2 rename · del twice to delete · esc close'}</div>{/if}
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
  .keep { background: none; border: 0; padding: 0; font: inherit; color: var(--accent); text-decoration: underline; cursor: pointer; }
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
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name.current::after { content: ' ●'; color: var(--accent); font-size: 0.8em; }
  .file, .when { color: var(--muted); font-size: 11px; white-space: nowrap; font-family: inherit; }
  .file { max-width: 30%; overflow: hidden; text-overflow: ellipsis; }
  .warn { color: var(--danger); font-size: 11px; }
  .empty { padding: 6px 18px; color: var(--muted); }
  /* the folder a note is in */
  .where { color: var(--muted); font-size: 11px; white-space: nowrap; max-width: 30%; overflow: hidden; text-overflow: ellipsis; }
  .where::before { content: '▸ '; }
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
