<script lang="ts">
  // The notes kept in the browser (ctrl+o in the web version): open, rename, delete, and
  // files from disk, and the welcome note. Type to filter (by name, and by what the notes
  // say: the line it's in shows, and opening the note finds it there; #tag: the notes with it); ↑ ↓ and Enter open;
  // F2 renames; del twice deletes. With the mouse: click to open, ✎ renames, ✕ then
  // "delete" deletes. At the end, backing them all up to a zip and restoring from one, and the
  // notes deleted lately (kept 30 days): enter restores one, del twice deletes it for good.
  import { onMount, tick } from 'svelte';
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import type { Editor } from '$lib/editor.svelte';
  import { deletedNotes, keptForGood, listNotes, searchNotes, shownName, type NoteMeta } from '$lib/library';
  import { canUseFiles } from '$lib/files';

  let { ed }: { ed: Editor } = $props();

  let notes = $state<NoteMeta[]>([]);
  /** The notes deleted lately, with when. */
  let deleted = $state<(NoteMeta & { deleted: number })[]>([]);
  /** The list shown: the notes, or those deleted lately. */
  let view = $state<'notes' | 'deleted'>('notes');
  let query = $state('');
  let sel = $state(0);
  /** The notes read (the list as it will be); till then, the arrows pressed, to move from where it starts. */
  let loaded = false, early = 0;
  /** The note being renamed, and its new name. */
  let renaming = $state<string | null>(null);
  let newName = $state('');
  /** The note waiting for its delete to be confirmed: a second del (keys), or a click on "delete" (mouse). */
  let deleting = $state<{ id: string; by: 'keys' | 'mouse' } | null>(null);
  let input: HTMLInputElement | undefined = $state();
  let nameInput: HTMLInputElement | undefined = $state();

  type Row = { kind: 'note'; note: NoteMeta } | { kind: 'new' } | { kind: 'file' } | { kind: 'welcome' } | { kind: 'history' } | { kind: 'import' } | { kind: 'deleted' } | { kind: 'gone'; note: NoteMeta & { deleted: number } } | { kind: 'back' };
  /** Whether the browser keeps the notes for good (else it may clear them when the disk runs low). */
  let safe = $state<boolean | null>(null);
  /** The notes whose text has what's typed, with the line it's in. */
  let hits = $state(new Map<string, string>());
  // what's typed: #tags (the notes with each, a tag's start enough), and words (by name, or by what the notes say)
  const words = $derived(query.trim().toLowerCase().split(/\s+/).filter(Boolean));
  const wantTags = $derived(words.filter((w) => w.length > 1 && w.startsWith('#')).map((w) => w.slice(1)));
  const text = $derived(words.filter((w) => !w.startsWith('#')).join(' '));
  /** Every tag, the most used first (# typed: shown, to pick one). */
  const allTags = $derived.by(() => {
    const count = new Map<string, number>();
    for (const n of notes) for (const t of n.tags ?? []) count.set(t, (count.get(t) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  });
  const tagged = (n: NoteMeta) => wantTags.every((t) => n.tags?.some((nt) => nt.startsWith(t)));
  const byName = (n: NoteMeta) => `${shownName(n)} ${n.title} ${n.file ?? ''}`.toLowerCase().includes(text);
  // (found by name first, then by what they say)
  const shown = $derived.by(() => {
    const ns = wantTags.length ? notes.filter(tagged) : notes;
    return !text ? ns : [...ns.filter(byName), ...ns.filter((n) => !byName(n) && hits.has(n.id))];
  });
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
  const rows = $derived<Row[]>(
    view === 'deleted'
      ? [...deleted.map((note) => ({ kind: 'gone' as const, note })), { kind: 'back' }]
      : [...shown.map((note) => ({ kind: 'note' as const, note })), { kind: 'new' }, { kind: 'file' }, { kind: 'welcome' }, { kind: 'history' }, { kind: 'import' }, ...(deleted.length ? [{ kind: 'deleted' as const }] : [])],
  );

  async function refresh() {
    notes = await listNotes();
    deleted = await deletedNotes();
    if (!deleted.length) view = 'notes';
    // the open note may not be saved yet (an empty new one): list it anyway
    if (ed.file.id && !notes.some((n) => n.id === ed.file.id)) notes.unshift({ id: ed.file.id, name: ed.file.name, title: '', updated: Date.now() });
    sel = Math.max(0, Math.min(sel, rows.length - 1));
  }

  const close = () => (ed.showNotes = false);

  async function act(r: Row) {
    // (found by what it says: there, found)
    if (r.kind === 'note') {
      const found = text && !byName(r.note) && hits.has(r.note.id) ? text : '';
      await ed.files.openKept(r.note.id);
      if (found) ed.finder.findText(found);
    }
    else if (r.kind === 'new') (close(), await ed.files.newNote());
    else if (r.kind === 'welcome') await ed.openWelcome();
    else if (r.kind === 'history') (close(), await ed.history.show());
    else if (r.kind === 'import') await ed.files.importNotes();
    else if (r.kind === 'deleted' || r.kind === 'back') showView(r.kind === 'deleted' ? 'deleted' : 'notes');
    else if (r.kind === 'gone') await ed.files.restoreKept(r.note.id);
    else await ed.files.openFromDisk();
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
      case 'Escape': deleting ? (deleting = null) : view === 'deleted' ? showView('notes') : close(); break;
      case 'ArrowDown': loaded ? (sel = (sel + 1) % rows.length) : early++; deleting = null; break;
      case 'ArrowUp': loaded ? (sel = (sel - 1 + rows.length) % rows.length) : early--; deleting = null; break;
      case 'Enter': if (r) act(r); break;
      case 'F2': if (r?.kind === 'note') startRename(r.note); break;
      case 'Delete': {
        // (in the filter, del first deletes what's after its caret)
        const t = e.target as HTMLInputElement;
        const atEnd = t !== input || (t.selectionStart === t.value.length && t.selectionEnd === t.value.length);
        if ((r?.kind === 'note' || r?.kind === 'gone') && atEnd) remove(r.note, 'keys');
        else return;
        break;
      }
      default:
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') (close(), ed.files.newNote());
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
    // the latest other note first: ctrl+o, enter goes back and forth between two notes
    // (and the arrows pressed meanwhile, from there)
    refresh().then(() => {
      loaded = true;
      const from = query ? 0 : Math.max(0, notes.findIndex((n) => n.id !== ed.file.id));
      sel = (((from + early) % rows.length) + rows.length) % rows.length;
    });
    keptForGood().then((k) => (safe = k));
    input?.focus();
  });
  // (opened by a tag clicked: filtered by it)
  $effect(() => {
    if (ed.notesQuery) (query = ed.notesQuery), (ed.notesQuery = ''), (sel = 0);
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
      <div class="title">recently deleted <span>· kept 30 days, then gone for good</span></div>
    {:else}
      <div class="title">notes <span>· kept in this browser{#if safe === false}, which may clear them: back them up{/if}</span></div>
    {/if}
    <div class="search"><span class="sigil">/</span><input bind:this={input} bind:value={query} placeholder="filter, or #tag" spellcheck="false" aria-label="filter notes" /></div>
    {#if words.at(-1)?.startsWith('#') && allTags.length}
      <!-- (the tags that go with what's typed: a click picks one) -->
      {@const start = words.at(-1)!.slice(1)}
      <div class="alltags">{#each allTags.filter(([t]) => t.startsWith(start) && t !== start).slice(0, 12) as [t, k] (t)}<button class="tag" onclick={() => ((query = [...words.slice(0, -1), `#${t}`].join(' ') + ' '), input?.focus())}>#{t} <span>{k}</span></button>{/each}</div>
    {/if}
    <div class="list" role="listbox" aria-label="notes">
      {#each rows as r, i (r.kind === 'note' || r.kind === 'gone' ? r.note.id : r.kind)}
        <div
          class="row"
          role="option"
          tabindex="-1"
          aria-selected={i === sel}
          class:sel={i === sel}
          class:action={r.kind !== 'note'}
          onmousemove={() => (sel = i)}
          onmouseleave={() => deleting?.by === 'mouse' && (r.kind === 'note' || r.kind === 'gone') && deleting.id === r.note.id && (deleting = null)}
          onclick={() => renaming !== (r.kind === 'note' ? r.note.id : '') && act(r)}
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
                {#if n.file}<span class="file" title="also saved to this file">↔ {n.file}</span>{/if}
                <span class="when">{n.id === ed.file.id ? 'open' : ago(n.updated)}</span>
              {/if}
              <button class="icon" title="rename (F2)" aria-label="rename" onclick={(e) => (e.stopPropagation(), startRename(n))}>✎</button>
              {#if deleting?.id === n.id && deleting.by === 'mouse'}
                <button class="confirm" aria-label="delete this note" onclick={(e) => (e.stopPropagation(), remove(n, 'mouse'))}>delete</button>
              {:else}
                <button class="icon danger" title="delete (del twice)" aria-label="delete" onclick={(e) => (e.stopPropagation(), remove(n, 'mouse'))}>✕</button>
              {/if}
              {#if n.tags?.length}
                <!-- (a click on one: the notes with it) -->
                <span class="tags">{#each n.tags.slice(0, 4) as t (t)}<button class="tag" title="the notes tagged #{t}" onclick={(e) => (e.stopPropagation(), (query = `#${t}`), input?.focus())}>#{t}</button>{/each}</span>
              {/if}
              {#if text && hits.has(n.id) && !byName(n)}
                <span class="snippet">{#each snippet(hits.get(n.id)!) as [part, hit], k (k)}<span class:hit>{part}</span>{/each}</span>
              {/if}
            {/if}
          {:else if r.kind === 'new'}
            <span class="name">+ new note</span>{#if ed.input === 'keys'}<kbd>ctrl+n</kbd>{/if}
          {:else if r.kind === 'file'}
            <span class="name">open a file…</span><span class="when">{canUseFiles() ? 'a note (saved back to it), markdown or LaTeX' : '.ntx, .md or .tex'}</span>
          {:else if r.kind === 'welcome'}
            <span class="name">the welcome note</span><span class="when">everything notex does</span>
          {:else if r.kind === 'history'}
            <span class="name">this note’s history…</span><span class="when">its versions, kept as you edit it</span>
          {:else if r.kind === 'import'}
            <span class="name">import notes…</span><span class="when">a zip, or .ntx and .md files</span>
          {:else if r.kind === 'deleted'}
            <span class="name">recently deleted…</span><span class="when">{deleted.length} {deleted.length === 1 ? 'note' : 'notes'}, to restore</span>
          {:else if r.kind === 'back'}
            <span class="name">‹ back to the notes</span>
          {:else}
            {@const n = r.note}
            <span class="name">{shownName(n) || 'untitled'}</span>
            {#if deleting?.id === n.id && deleting.by === 'keys'}
              <span class="warn">del again to delete for good</span>
            {:else}
              <span class="when">deleted {ago(n.deleted)}</span>
            {/if}
            <button class="icon" title="restore (enter)" aria-label="restore" onclick={(e) => (e.stopPropagation(), act(r))}>↺</button>
            {#if deleting?.id === n.id && deleting.by === 'mouse'}
              <button class="confirm" aria-label="delete this note for good" onclick={(e) => (e.stopPropagation(), remove(n, 'mouse'))}>delete for good</button>
            {:else}
              <button class="icon danger" title="delete for good (del twice)" aria-label="delete for good" onclick={(e) => (e.stopPropagation(), remove(n, 'mouse'))}>✕</button>
            {/if}
          {/if}
        </div>
      {/each}
    </div>
    {#if ed.input === 'keys'}<div class="foot">{view === 'deleted' ? '⏎ restore · del twice to delete for good · esc back' : '⏎ open · F2 rename · del twice to delete · esc close'}</div>{/if}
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
  .tags { display: flex; gap: 4px; }
  .alltags { display: flex; flex-wrap: wrap; gap: 4px; margin: 0 18px 8px; }
  .alltags .tag span { color: var(--muted); }
  .tag {
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    border: none;
    border-radius: 3px;
    padding: 0 4px;
    color: var(--accent);
    font: inherit;
    font-size: 11px;
    cursor: pointer;
  }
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
