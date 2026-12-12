<script lang="ts">
  // Setting up a note: a new one (what kind, from a preset, each part changeable), this note's
  // page setup (\pagesetup), or a copy of it set up another way (\copyas). The presets on the
  // left; what they set on the right, the common things first and the rest behind "more".
  // ↑ ↓ choose a preset, typing finds one, Enter makes the note, Esc cancels.
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { onMount, tick, untrack } from 'svelte';
  import type { Editor } from '$lib/editor.svelte';
  import * as C from '$lib/config';
  import { allPresets, copySettings, describeSetup, GROUP_NAMES, presetOf, withDetails } from '$lib/presets';
  import { FIELD_NAMES, isPaged, sheetGeo } from '$lib/page';
  import { longDate } from '$lib/starttext';
  import { pressesFocused } from './keys';

  let { ed }: { ed: Editor } = $props();

  const mode = untrack(() => ed.setup?.mode ?? 'new');
  const folder = untrack(() => ed.setup?.folder);
  const G = $derived(ed.globalConfig);

  // ── the presets ──
  let query = $state('');
  const all = $derived(allPresets(G));
  const shown = $derived.by(() => {
    const ws = query.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((p) => ws.every((w) => `${p.label} ${p.desc} ${GROUP_NAMES[p.group]}`.toLowerCase().includes(w)));
  });
  /** The preset chosen (null: none, the note's own setup as it was). */
  let chosen = $state<string | null>(untrack(() => (mode === 'new' ? (presetOf(ed.globalConfig, ed.globalConfig.newNote.preset) ? ed.globalConfig.newNote.preset : 'blank') : null)));

  // ── what's being set up: the note's own settings, over those for all notes ──
  let draft = $state<Record<string, unknown>>(untrack(() => (mode === 'new' ? {} : copySettings(ed.doc.settings ?? {}))));
  /** The preset's text to start with (a new note only). */
  let text = $state<string | undefined>(undefined);
  let title = $state('');
  const eff = $derived(C.forNote(G, draft));
  const get = (k: C.NoteKey) => C.getPath(eff, k);
  /** Set one (as all notes have it: not the note's own). */
  function set(k: C.NoteKey, v: unknown) {
    draft = C.setPath(draft, k, v === C.getPath(G, k) ? undefined : v);
    chosenChanged = true;
  }
  /** Whether what the preset set has been changed since (it's then "preset, changed"). */
  let chosenChanged = $state(false);

  /** The details asked for: only those the title block, header or footer shows. */
  const usedDetails = $derived(C.detailsUsed(eff.page));
  const underTitle = $derived(C.titleDetailsOf(eff.page));
  /** A detail shown under the title or not (one turned on goes last). */
  function toggleUnder(k: C.DetailKey, on: boolean) {
    const rest = eff.page.titleDetails.split(/[\s,]+/).filter((x) => x && x !== k);
    set('page.titleDetails', (on ? [...rest, k] : rest).join(' '));
  }

  function choose(name: string | null) {
    chosen = name;
    chosenChanged = false;
    const p = name ? presetOf(G, name) : null;
    if (!p) return;
    // (the details kept: the note's, or those last filled in for this preset and today's date)
    const kept = mode === 'new' ? null : ((draft.details as object) ?? {});
    const s = copySettings(p.settings) as Record<string, unknown>;
    text = p.text;
    if (!kept) draft = withDetails(G, name!, s, longDate(new Date()));
    else draft = Object.keys(kept).length ? { ...s, details: { ...kept } } : s;
  }
  onMount(() => {
    if (mode === 'new' && chosen) choose(chosen);
    searchEl?.focus();
  });

  // ── the page: what it's on ──
  const kind = $derived(eff.page.size === 'screen' ? 'screen' : eff.page.size === 'canvas' ? 'canvas' : 'paper');
  function setKind(k: 'screen' | 'canvas' | 'paper') {
    if (k === 'paper') set('page.size', isPaged(eff.page) ? eff.page.size : lastPaper);
    else {
      if (isPaged(eff.page)) lastPaper = eff.page.size as C.Paper;
      set('page.size', k);
    }
  }
  let lastPaper = $state<C.Paper>(untrack(() => (ed.globalConfig.pdf.paper as C.Paper) ?? 'A4'));
  const paged = $derived(kind === 'paper');

  let more = $state(false);
  let noteOpts = $state(false);

  // ── a preset of your own ──
  let naming = $state(false);
  let presetName = $state('');
  let nameEl: HTMLInputElement | undefined = $state();
  let searchEl: HTMLInputElement | undefined = $state();
  let listEl: HTMLDivElement | undefined = $state();
  let deleting = $state<string | null>(null);

  async function startNaming() {
    naming = true;
    presetName = chosen && !presetOf(G, chosen)?.builtin ? chosen : '';
    await tick();
    nameEl?.focus();
    nameEl?.select();
  }
  function savePreset() {
    const name = presetName.trim();
    if (!name) return nameEl?.focus();
    const had = name in G.presets;
    const p: C.NotePreset = { desc: describeSetup(eff), settings: copySettings(draft), ...(text ? { text } : {}) };
    // (details are each note's own: not kept in a preset, but the title block that shows them is)
    delete (p.settings as Record<string, unknown>).details;
    ed.updateConfig({ presets: { ...G.presets, [name]: p } });
    naming = false;
    chosen = name;
    chosenChanged = false;
    ed.flash(`${had ? 'updated' : 'saved'} the preset “${name}”`);
  }
  function deletePreset(name: string) {
    if (deleting !== name) return void (deleting = name);
    const rest = { ...G.presets };
    delete rest[name];
    ed.updateConfig({ presets: rest, ...(G.newNote.preset === name ? { newNote: { ...G.newNote, preset: 'blank' } } : {}) });
    deleting = null;
    if (chosen === name) chosen = null;
    ed.flash(`deleted the preset “${name}”`);
  }

  // ── done ──
  function close() {
    ed.setup = null;
  }
  async function done() {
    const settings = Object.keys(draft).length ? copySettings(draft) : undefined;
    close();
    if (mode === 'edit') {
      if (JSON.stringify(settings ?? {}) !== JSON.stringify(ed.doc.settings ?? {})) {
        ed.setNoteSettings(settings);
        ed.flash('page setup updated (ctrl+z to undo)');
      }
      return;
    }
    if (mode === 'copy') return void (await ed.files.copyAs(settings));
    // a new note: what was chosen remembered for the next one
    // (the details typed kept for this preset's next note, the date aside)
    const d = (draft.details ?? {}) as Partial<Record<C.DetailKey, string>>;
    const detailsBy = { ...(G.newNote.detailsBy ?? {}) };
    if (chosen) {
      const mine = { ...(detailsBy[chosen] ?? {}) };
      for (const k of usedDetails) if (k !== 'date' && d[k] !== undefined) mine[k] = d[k];
      detailsBy[chosen] = mine;
    }
    ed.updateConfig({ newNote: { preset: chosen ?? G.newNote.preset, detailsBy } });
    // (only the details something shows)
    let s = settings;
    for (const k of C.DETAIL_KEYS) if (s && !usedDetails.includes(k) && C.getPath(s, `details.${k}`) !== undefined) s = C.setPath(s, `details.${k}`, undefined);
    if (s?.details && !Object.keys(s.details).length) delete s.details;
    await ed.files.createNote({ settings: s && Object.keys(s).length ? s : undefined, text, title, folder, kind: chosen ? presetOf(G, chosen)?.label : undefined });
  }

  // ── keys ──
  function key(e: KeyboardEvent) {
    // (closed: what's typed straight after goes to the note)
    if (!ed.setup) return;
    const t = e.target as HTMLElement;
    const field = t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
    const inSearch = t === searchEl;
    if (e.key === 'Escape') {
      if (naming) naming = false;
      else if (field && !inSearch) t.blur();
      else if (query) query = '';
      else close();
    } else if (e.key === 'Enter' && !e.shiftKey && !(t instanceof HTMLButtonElement)) {
      if (t === nameEl) savePreset();
      else if (inSearch && shown.length && !shown.some((p) => p.name === chosen)) choose(shown[0].name);
      else if (!(t instanceof HTMLSelectElement)) void done();
      else return;
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && (!field || inSearch)) {
      if (!shown.length) return;
      const i = shown.findIndex((p) => p.name === chosen);
      const j = i < 0 ? (e.key === 'ArrowDown' ? 0 : shown.length - 1) : (i + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length;
      choose(shown[j].name);
      tick().then(() => listEl?.querySelector('.preset.on')?.scrollIntoView({ block: 'nearest' }));
    } else if (!field && !pressesFocused(e) && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // (a letter finds a preset)
      searchEl?.focus();
      return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }

  // ── the preview: the page in small ──
  const preview = $derived.by(() => {
    const p = eff.page;
    const g = sheetGeo(p, 1);
    if (!g) return null;
    const k = 120 / Math.max(g.w, g.h);
    // (how much room the title block takes at the top: a whole page of its own, or a line or two)
    const th = p.titleBlock === 'none' ? 0 : p.titleBlock === 'page' ? g.h * k : 12;
    return { th, w: g.w * k, h: g.h * k, top: g.top * k, left: g.left * k, right: g.right * k, bottom: g.bottom * k, cols: g.columns, colW: g.colW * k, gap: g.colGap * k };
  });
  const lines = (n: number) => Array.from({ length: n }, (_, i) => i);

  const verb = mode === 'new' ? 'create' : mode === 'edit' ? 'apply' : 'create copy';
  const heading = mode === 'new' ? 'new note' : mode === 'edit' ? 'page setup' : 'copy as…';
  const presetsShownOnce = $derived(
    shown.reduce<{ group: string; items: typeof shown }[]>((out, p) => {
      const g = GROUP_NAMES[p.group];
      if (out.at(-1)?.group === g) out.at(-1)!.items.push(p);
      else out.push({ group: g, items: [p] });
      return out;
    }, []),
  );
  /** What turning each tool off does, shown when hovered. */
  const ALLOW_TIPS: Record<C.AllowKey, string> = {
    typing: 'When this is off, the text can’t be changed. For a note that’s only for drawing.',
    drawing: 'When this is off, the pen and touch don’t draw on the note. Diagrams and graphs can still be drawn in.',
    annotations: 'Arrows, circles, boxes and labels on the text.',
    links: 'Links to other notes with [[ ]], and the list of notes that link here.',
    checklists: 'Checkboxes that you can tick, made by typing [ ].',
    pdfpages: 'PDF pages, such as lecture slides, put into the note to write on.',
  };
  const parts = ['left', 'center', 'right'] as const;
  const PART_NAME = { left: 'left', center: 'centre', right: 'right' };
  /** The header or footer field last typed in, for a field's chip to go into: what it holds, and how to change it. */
  let lastHead: { value: () => string; put: (v: string) => void; el: HTMLInputElement } | null = null;
  const headOf = (k: C.NoteKey, el: HTMLInputElement) => ({ value: () => String(get(k) ?? ''), put: (v: string) => set(k, v), el });
  function addField(f: string) {
    if (!lastHead) return;
    const { value, put, el } = lastHead;
    const v = value();
    const at = el.selectionStart ?? v.length;
    put(v.slice(0, at) + `{${f}}` + v.slice(el.selectionEnd ?? at));
    tick().then(() => (el.focus(), el.setSelectionRange(at + f.length + 2, at + f.length + 2)));
  }

  // ── runs of pages with a header and footer of their own ──
  const runs = $derived(Array.isArray(eff.page.ranges) ? eff.page.ranges : []);
  const setRuns = (list: C.PageRange[]) => set('page.ranges', list.length ? list : undefined);
  /** Run `i` changed (a part of its header or footer, or where it starts and ends). */
  const setRun = (i: number, change: Partial<C.PageRange>) => setRuns(runs.map((r, j) => (j === i ? { ...r, ...change } : r)));
  /** A new run, after the last one, starting with the usual header and footer. */
  function addRun() {
    const from = Math.max(2, ...runs.map((r) => (r.to || r.from) + 1));
    setRuns([...runs, { from, to: 0, header: { ...eff.page.header }, footer: { ...eff.page.footer } }]);
  }
  const runHead = (i: number, hf: 'header' | 'footer', part: (typeof parts)[number], el: HTMLInputElement) => ({
    value: () => runs[i]?.[hf][part] ?? '',
    put: (v: string) => setRun(i, { [hf]: { ...runs[i][hf], [part]: v } }),
    el,
  });
  const num = (v: string, lo: number, hi: number, fb: number) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fb;
  };
  const fontsWith = (list: string[], v: string) => (list.includes(v) ? list : [...list, v]);
</script>

<svelte:window onkeydown={key} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="scrim" onmousedown={(e) => e.target === e.currentTarget && close()}>
  <div class="panel" role="dialog" aria-modal="true" aria-label={heading} in:fly={{ y: 8, duration: 180, easing: cubicOut }}>
    <header>
      <span class="title">{heading}</span>
      {#if mode === 'copy'}<span class="sub">A new note with the same text and drawings and a different setup.</span>{/if}
    </header>
    <div class="body">
      <!-- the presets -->
      <div class="presets">
        <input class="search" bind:this={searchEl} bind:value={query} placeholder="search presets" aria-label="search presets" spellcheck="false" />
        <div class="list" bind:this={listEl} role="listbox" aria-label="presets">
          {#if mode !== 'new'}
            <button class="preset" class:on={chosen === null} role="option" aria-selected={chosen === null} onclick={() => ((chosen = null), (draft = copySettings(ed.doc.settings ?? {})))}>
              <span class="label">current setup</span>
            </button>
          {/if}
          {#each presetsShownOnce as grp (grp.group)}
            <div class="group">{grp.group}</div>
            {#each grp.items as p (p.name)}
              <div class="preset" class:on={chosen === p.name} role="option" tabindex="-1" aria-selected={chosen === p.name} data-preset={p.name} title={p.desc} onclick={() => choose(p.name)}>
                <span class="label">{p.label}{#if chosen === p.name && chosenChanged}<span class="changed"> (modified)</span>{/if}</span>
                {#if !p.builtin}
                  <button class="del" class:sure={deleting === p.name} aria-label="delete the preset {p.label}" onclick={(e) => (e.stopPropagation(), deletePreset(p.name))}>{deleting === p.name ? 'delete?' : '×'}</button>
                {/if}
              </div>
            {/each}
          {/each}
          {#if !shown.length}<div class="none">no presets match “{query}”</div>{/if}
        </div>
      </div>

      <!-- what's set up -->
      <div class="setup">
        {#if chosen}<p class="desc">{presetOf(G, chosen)?.desc ?? ''}</p>{/if}
        <div class="top">
          <div class="fields">
            {#if mode === 'new'}
              <label class="row"><span class="name">title</span><input bind:value={title} placeholder="optional" title="Becomes the note’s first heading." spellcheck="false" /></label>
            {/if}
            <div class="row">
              <span class="name">layout</span>
              <div class="seg" role="radiogroup" aria-label="layout">
                <button role="radio" aria-checked={kind === 'screen'} class:on={kind === 'screen'} onclick={() => setKind('screen')} title="No page breaks. The text fills the window and scrolls down, and a PDF scales it to fit the page.">pageless</button>
                <button role="radio" aria-checked={kind === 'paper'} class:on={kind === 'paper'} onclick={() => setKind('paper')} title="Laid out on pages as it will print, with margins, a header and footer, and page numbers.">pages</button>
                <button role="radio" aria-checked={kind === 'canvas'} class:on={kind === 'canvas'} onclick={() => setKind('canvas')} title="A canvas with no edges. Draw anywhere around the text.">infinite canvas</button>
              </div>
            </div>
            {#if paged}
              <div class="row">
                <span class="name">page size</span>
                <select aria-label="page size" value={eff.page.size} onchange={(e) => set('page.size', e.currentTarget.value)}>
                  {#each C.PAPER_NAMES as s (s)}<option value={s}>{s} ({C.PAPERS[s].w} × {C.PAPERS[s].h} in)</option>{/each}
                </select>
                <div class="seg small" role="radiogroup" aria-label="orientation">
                  <button role="radio" aria-checked={!eff.page.landscape} class:on={!eff.page.landscape} onclick={() => set('page.landscape', false)}>portrait</button>
                  <button role="radio" aria-checked={eff.page.landscape} class:on={eff.page.landscape} onclick={() => set('page.landscape', true)}>landscape</button>
                </div>
              </div>
              <div class="row">
                <span class="name">view</span>
                <div class="seg" role="radiogroup" aria-label="view">
                  <button role="radio" aria-checked={eff.page.view === 'pages'} class:on={eff.page.view === 'pages'} onclick={() => set('page.view', 'pages')} title="Each page shown separately, with its header and footer.">separate pages</button>
                  <button role="radio" aria-checked={eff.page.view === 'continuous'} class:on={eff.page.view === 'continuous'} onclick={() => set('page.view', 'continuous')} title="One continuous page, with a line at each page break. Columns are always shown as separate pages.">continuous</button>
                </div>
              </div>
            {/if}
            <div class="row">
              <span class="name">tools</span>
              <div class="checks">
                {#each C.ALLOW_KEYS as a (a.key)}
                  <label class="check" title={ALLOW_TIPS[a.key]}><input type="checkbox" checked={!!get(`allow.${a.key}`)} onchange={(e) => set(`allow.${a.key}`, e.currentTarget.checked)} />{a.label}</label>
                {/each}
              </div>
            </div>
            {#if usedDetails.length}
              {@render details()}
            {/if}
          </div>

          <!-- the page in small -->
          <div class="preview" aria-hidden="true">
            {#if kind === 'canvas'}
              <svg viewBox="0 0 120 120" width="120" height="120">
                <defs><pattern id="nx-dots" width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="0.7" class="dot" /></pattern></defs>
                <rect width="120" height="120" fill="url(#nx-dots)" />
                {#if eff.allow.typing}
                  {#each lines(4) as i (i)}<rect x="40" y={46 + i * 7} width={i === 3 ? 22 : 40} height="2.2" class="txt" />{/each}
                  <path d="M12 30 q 10 -14 22 0 t 20 4" class="ink" /><path d="M86 84 l 18 -10 m -18 10 l 6 -12" class="ink" />
                {:else}
                  {@render sketch(10, 14, 100, 92)}
                {/if}
              </svg>
            {:else if preview}
              {@const pv = preview}
              <svg viewBox="-4 -4 {pv.w + 12} {pv.h + 12}" width={pv.w + 12} height={pv.h + 12}>
                {#if eff.page.view === 'pages' || eff.page.columns > 1}<rect x="5" y="5" width={pv.w} height={pv.h} class="sheet back" />{/if}
                <rect width={pv.w} height={pv.h} class="sheet" />
                <rect x={pv.left} y={pv.top} width={pv.w - pv.left - pv.right} height={pv.h - pv.top - pv.bottom} class="margin" />
                {#if Object.values(eff.page.header).some(Boolean)}<rect x={pv.left} y={pv.top / 2 - 0.8} width={pv.w - pv.left - pv.right} height="1.6" class="head" />{/if}
                {#if Object.values(eff.page.footer).some(Boolean)}<rect x={pv.w / 2 - 4} y={pv.h - pv.bottom / 2 - 0.8} width="8" height="1.6" class="head" />{/if}
                {#if !eff.allow.typing}
                  {@render sketch(pv.left, pv.top, pv.w - pv.left - pv.right, pv.h - pv.top - pv.bottom)}
                {:else if eff.page.titleBlock === 'page'}
                  <rect x={pv.w * 0.3} y={pv.h * 0.32} width={pv.w * 0.4} height="3" class="txt strong" />
                  <rect x={pv.w * 0.38} y={pv.h * 0.32 + 6} width={pv.w * 0.24} height="1.8" class="txt" />
                {:else}
                  {#if pv.th}
                    {@const cx = eff.page.titleBlock === 'left' ? pv.left : pv.w / 2 - pv.w * 0.18}
                    <rect x={cx} y={pv.top + 1} width={pv.w * 0.36} height="3" class="txt strong" />
                    <rect x={eff.page.titleBlock === 'left' ? pv.left : pv.w / 2 - pv.w * 0.12} y={pv.top + 6} width={pv.w * 0.24} height="1.8" class="txt" />
                  {/if}
                  {#each lines(pv.cols) as c (c)}
                    {@const x = pv.left + c * (pv.colW + pv.gap)}
                    {#each lines(Math.max(0, Math.floor((pv.h - pv.top - pv.bottom - pv.th - 2) / 4.2))) as i (i)}
                      <rect x={x + (eff.page.indent && i % 5 === 0 ? 2 : 0)} y={pv.top + pv.th + 2 + i * 4.2} width={Math.max(2, (i % 5 === 4 ? 0.6 : 1) * pv.colW - (eff.page.indent && i % 5 === 0 ? 2 : 0))} height="1.4" class="txt" />
                    {/each}
                  {/each}
                {/if}
              </svg>
            {:else}
              <svg viewBox="0 0 120 120" width="120" height="120">
                <rect x="22" y="4" width="76" height="116" class="sheet open" />
                {#if eff.allow.typing}
                  {#each lines(12) as i (i)}<rect x="30" y={14 + i * 8} width={i % 4 === 3 ? 34 : 60} height="2" class="txt" />{/each}
                {:else}
                  {@render sketch(30, 14, 60, 96)}
                {/if}
              </svg>
            {/if}
            <span class="sum">{describeSetup(eff)}</span>
          </div>
        </div>

        <!-- more: the rest of the page's options -->
        <button class="more" aria-expanded={more} onclick={() => (more = !more)}><span class="chev" class:open={more}>▸</span> more page settings <span class="hint">title, margins, header and footer, columns, numbering</span></button>
        {#if more}
          <div class="fields sub">
            <div class="row">
              <span class="name">title</span>
              <div class="seg" role="radiogroup" aria-label="title placement">
                {#each [['none', 'none'], ['left', 'top left'], ['center', 'centred'], ['page', 'title page']] as const as [v, l] (v)}
                  <button role="radio" aria-checked={eff.page.titleBlock === v} class:on={eff.page.titleBlock === v} disabled={v === 'page' && !paged} onclick={() => set('page.titleBlock', v)}>{l}</button>
                {/each}
              </div>
            </div>
            {#if eff.page.titleBlock !== 'none'}
              <div class="row">
                <span class="name">under the title</span>
                <div class="checks">
                  {#each C.DETAIL_KEYS as k (k)}
                    <label class="check"><input type="checkbox" checked={underTitle.includes(k)} onchange={(e) => toggleUnder(k, e.currentTarget.checked)} />{k}</label>
                  {/each}
                </div>
              </div>
            {/if}
            {#if paged}
              <div class="row">
                <span class="name">margins</span>
                <div class="margins">
                  {#each ['top', 'right', 'bottom', 'left'] as const as m (m)}
                    <label class="mini">{m}<input type="number" step="0.1" min="0" max="3" value={eff.page.margins[m]} onchange={(e) => set(`page.margins.${m}`, num(e.currentTarget.value, 0, 3, eff.page.margins[m]))} /></label>
                  {/each}
                  <span class="unit">in</span>
                </div>
              </div>
              {#each ['header', 'footer'] as const as hf (hf)}
                <div class="row">
                  <span class="name">{hf}</span>
                  <div class="heads">
                    {#each parts as part (part)}
                      {@const k = `page.${hf}.${part}` as C.NoteKey}
                      <input aria-label="{hf} {PART_NAME[part]}" placeholder={PART_NAME[part]} value={String(get(k) ?? '')} spellcheck="false" oninput={(e) => set(k, e.currentTarget.value)} onfocus={(e) => (lastHead = headOf(k, e.currentTarget))} />
                    {/each}
                  </div>
                </div>
              {/each}
              {#each runs as r, i (i)}
                <div class="row run">
                  <span class="name">pages</span>
                  <label class="mini">from<input type="number" step="1" min="1" max="999" aria-label="run {i + 1} from page" value={r.from} onchange={(e) => setRun(i, { from: Math.round(num(e.currentTarget.value, 1, 999, r.from)) })} /></label>
                  <label class="mini">to<input type="number" step="1" min="0" max="999" aria-label="run {i + 1} to page" placeholder="end" value={r.to || ''} onchange={(e) => setRun(i, { to: e.currentTarget.value ? Math.round(num(e.currentTarget.value, 0, 999, r.to)) : 0 })} /></label>
                  <span class="unit">have their own header and footer</span>
                  <button class="chip" onclick={() => setRuns(runs.filter((_, j) => j !== i))} title="Pages {r.from} to {r.to || 'the end'} get the usual header and footer again.">remove</button>
                </div>
                {#each ['header', 'footer'] as const as hf (hf)}
                  <div class="row">
                    <span class="name sub">{hf}</span>
                    <div class="heads">
                      {#each parts as part (part)}
                        <input aria-label="run {i + 1} {hf} {PART_NAME[part]}" placeholder={PART_NAME[part]} value={r[hf][part] ?? ''} spellcheck="false" oninput={(e) => setRun(i, { [hf]: { ...r[hf], [part]: e.currentTarget.value } })} onfocus={(e) => (lastHead = runHead(i, hf, part, e.currentTarget))} />
                      {/each}
                    </div>
                  </div>
                {/each}
              {/each}
              <div class="row">
                <span class="name"></span>
                <button class="chip" onclick={addRun} title="Some pages, such as an appendix, with a header and footer other than the rest.">+ another header and footer for some pages</button>
              </div>
              <div class="row">
                <span class="name">insert</span>
                <div class="chips" aria-label="fields">
                  {#each FIELD_NAMES as f (f)}<button class="chip" onmousedown={(e) => e.preventDefault()} onclick={() => addField(f)} title="Insert {'{'}{f}{'}'} into the header or footer you last typed in.">{'{'}{f}{'}'}</button>{/each}
                </div>
              </div>
              <div class="row">
                <span class="name">page numbers</span>
                <div class="seg small" role="radiogroup" aria-label="page numbers">
                  <button role="radio" aria-checked={eff.page.numberStyle === 'arabic'} class:on={eff.page.numberStyle === 'arabic'} onclick={() => set('page.numberStyle', 'arabic')}>1, 2, 3</button>
                  <button role="radio" aria-checked={eff.page.numberStyle === 'roman'} class:on={eff.page.numberStyle === 'roman'} onclick={() => set('page.numberStyle', 'roman')}>i, ii, iii</button>
                </div>
                <label class="mini">start at<input type="number" step="1" min="0" max="999" value={eff.page.numberFrom} onchange={(e) => set('page.numberFrom', Math.round(num(e.currentTarget.value, 0, 999, 1)))} /></label>
                <label class="check"><input type="checkbox" checked={eff.page.firstHeader} onchange={(e) => set('page.firstHeader', e.currentTarget.checked)} />header and footer on first page</label>
              </div>
              <div class="row">
                <span class="name">columns</span>
                <div class="seg small" role="radiogroup" aria-label="columns">
                  {#each [1, 2, 3, 4] as n (n)}<button role="radio" aria-checked={eff.page.columns === n} class:on={eff.page.columns === n} onclick={() => set('page.columns', n)}>{n}</button>{/each}
                </div>
              </div>
            {/if}
            <div class="row">
              <span class="name">formatting</span>
              <div class="checks">
                <label class="check"><input type="checkbox" checked={eff.page.indent} onchange={(e) => set('page.indent', e.currentTarget.checked)} />first-line indent</label>
                {#if paged}<label class="check" title="Each top-level (#) heading starts on a new page, like a chapter."><input type="checkbox" checked={eff.page.breakHeadings} onchange={(e) => set('page.breakHeadings', e.currentTarget.checked)} />chapters start a new page</label>{/if}
                <label class="check"><input type="checkbox" checked={eff.page.figureNumbers} onchange={(e) => set('page.figureNumbers', e.currentTarget.checked)} />number figures</label>
                <label class="check"><input type="checkbox" checked={eff.headings} onchange={(e) => set('headings', e.currentTarget.checked)} />number headings</label>
              </div>
            </div>
            <div class="row">
              <span class="name">citations</span>
              <div class="seg small" role="radiogroup" aria-label="citations">
                <button role="radio" aria-checked={eff.cites === 'numbers'} class:on={eff.cites === 'numbers'} onclick={() => set('cites', 'numbers')}>numbered [1]</button>
                <button role="radio" aria-checked={eff.cites === 'author-year'} class:on={eff.cites === 'author-year'} onclick={() => set('cites', 'author-year')}>author–year (Rudin 1976)</button>
              </div>
              <span class="name inline">LaTeX class</span>
              <select aria-label="LaTeX class" value={eff.latexClass} onchange={(e) => set('latexClass', e.currentTarget.value)}>
                {#each C.LATEX_CLASSES as l (l)}<option value={l}>{l}</option>{/each}
              </select>
            </div>
          </div>
        {/if}

        <!-- the note's other settings, just for it -->
        <button class="more" aria-expanded={noteOpts} onclick={() => (noteOpts = !noteOpts)}><span class="chev" class:open={noteOpts}>▸</span> note settings <span class="hint">theme, text, equations and typing for this note only</span></button>
        {#if noteOpts}
          <div class="fields sub">
            <div class="row">
              <span class="name">theme</span>
              <select aria-label="theme" value={eff.theme} onchange={(e) => set('theme', e.currentTarget.value)}>{#each C.allThemes(G) as t (t)}<option value={t}>{t}</option>{/each}</select>
              <label class="mini">text size<input type="number" min="9" max="32" value={eff.fontSize} onchange={(e) => set('fontSize', Math.round(num(e.currentTarget.value, 9, 32, eff.fontSize)))} /></label>
              <label class="mini">line spacing<input type="number" step="0.1" min="1" max="3" value={eff.lineHeight} onchange={(e) => set('lineHeight', num(e.currentTarget.value, 1, 3, eff.lineHeight))} /></label>
              {#if kind !== 'paper'}<label class="mini">page width<input type="number" step="20" min="400" max="2000" value={eff.pageWidth} onchange={(e) => set('pageWidth', Math.round(num(e.currentTarget.value, 400, 2000, eff.pageWidth)))} /></label>{/if}
            </div>
            <div class="row">
              <span class="name">fonts</span>
              <label class="mini">body<select aria-label="text font" value={eff.fonts.prose} onchange={(e) => set('fonts.prose', e.currentTarget.value)}>{#each fontsWith(C.FONTS.prose, eff.fonts.prose) as f (f)}<option value={f}>{C.fontName(f)}</option>{/each}</select></label>
              <label class="mini">code<select aria-label="code font" value={eff.fonts.mono} onchange={(e) => set('fonts.mono', e.currentTarget.value)}>{#each fontsWith(C.FONTS.mono, eff.fonts.mono) as f (f)}<option value={f}>{C.fontName(f)}</option>{/each}</select></label>
              <label class="mini">headings<select aria-label="heading font" value={eff.fonts.heading} onchange={(e) => set('fonts.heading', e.currentTarget.value)}>{#each fontsWith(C.FONTS.heading, eff.fonts.heading) as f (f)}<option value={f}>{C.headingFontName(f)}</option>{/each}</select></label>
            </div>
            <div class="row">
              <span class="name">equations</span>
              <div class="seg small" role="radiogroup" aria-label="display equations">
                <button role="radio" aria-checked={eff.formulas.align === 'center'} class:on={eff.formulas.align === 'center'} onclick={() => set('formulas.align', 'center')}>centred</button>
                <button role="radio" aria-checked={eff.formulas.align === 'left'} class:on={eff.formulas.align === 'left'} onclick={() => set('formulas.align', 'left')}>left-aligned</button>
              </div>
              <div class="seg small" role="radiogroup" aria-label="equation numbers">
                <button role="radio" aria-checked={eff.formulas.numbers === 'right'} class:on={eff.formulas.numbers === 'right'} onclick={() => set('formulas.numbers', 'right')}>numbers on the right</button>
                <button role="radio" aria-checked={eff.formulas.numbers === 'left'} class:on={eff.formulas.numbers === 'left'} onclick={() => set('formulas.numbers', 'left')}>numbers on the left</button>
              </div>
            </div>
            <div class="row">
              <span class="name">numbering</span>
              <div class="seg small" role="radiogroup" aria-label="numbering">
                <button role="radio" aria-checked={eff.numbering === 'through'} class:on={eff.numbering === 'through'} onclick={() => set('numbering', 'through')}>continuous (1, 2, 3)</button>
                <button role="radio" aria-checked={eff.numbering === 'heading'} class:on={eff.numbering === 'heading'} onclick={() => set('numbering', 'heading')}>by section (1.1, 1.2)</button>
              </div>
            </div>
            <div class="row">
              <span class="name">typing</span>
              <div class="checks">
                {#each [['typing.autoMath', 'detect math automatically'], ['typing.pairBrackets', 'close brackets automatically'], ['typing.pairMarkdown', 'close markdown automatically'], ['typing.listShortcuts', 'automatic lists'], ['typing.boxShortcuts', 'automatic boxes'], ['typing.latexScripts', 'LaTeX-style ^ and _'], ['highlightCode', 'syntax highlighting'], ['sketch.snap', 'snap to grid'], ['sketch.join', 'snap to shapes']] as const as [k, l] (k)}
                  <label class="check"><input type="checkbox" checked={!!get(k)} onchange={(e) => set(k, e.currentTarget.checked)} />{l}</label>
                {/each}
              </div>
            </div>
          </div>
        {/if}
      </div>
    </div>

    <div class="actions">
      {#if naming}
        <input class="pname" bind:this={nameEl} bind:value={presetName} placeholder="preset name" aria-label="preset name" spellcheck="false" />
        <button onclick={savePreset}>save preset</button>
        <button onclick={() => (naming = false)}>cancel</button>
      {:else}
        <button onclick={startNaming} title="Save these settings as your own preset for new notes.">save as preset…</button>
      {/if}
      <span class="spacer"></span>
      {#if ed.input === 'keys'}<span class="keys">↑ ↓ choose preset</span>{/if}
      <button onclick={close}>cancel{#if ed.input === 'keys'} <kbd>esc</kbd>{/if}</button>
      <button class="primary" onclick={() => void done()}>{verb}{#if ed.input === 'keys'} <kbd>⏎</kbd>{/if}</button>
    </div>
  </div>
</div>

<!-- (a page to draw on, without text: a few strokes filling the box) -->
{#snippet sketch(x: number, y: number, w: number, h: number)}
  <g transform="translate({x} {y}) scale({w / 100} {h / 100})">
    <path d="M6 22 q 14 -20 28 0 t 28 2" class="ink" vector-effect="non-scaling-stroke" />
    <ellipse cx="72" cy="56" rx="18" ry="13" class="ink" vector-effect="non-scaling-stroke" />
    <path d="M10 84 l 34 -26 m -34 26 l 10 -2 m -10 2 l 2 -10" class="ink" vector-effect="non-scaling-stroke" />
    <path d="M58 90 q 10 -8 18 0 t 18 0" class="ink" vector-effect="non-scaling-stroke" />
  </g>
{/snippet}

{#snippet details()}
  <div class="row">
    <span class="name">details</span>
    <div class="details">
      {#each usedDetails as l (l)}
        <input aria-label={l} placeholder={l} value={String(get(`details.${l}`) ?? '')} spellcheck="false" oninput={(e) => set(`details.${l}`, e.currentTarget.value)} />
      {/each}
    </div>
  </div>
{/snippet}

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 30;
    display: grid;
    place-items: center;
    padding: 16px;
    background: var(--scrim);
    font-family: var(--mono);
    font-size: 12.5px;
  }
  .panel {
    width: min(920px, 100%);
    /* (a fixed height: opening a section scrolls inside it rather than growing the window) */
    height: min(700px, calc(100vh - 32px));
    display: flex;
    flex-direction: column;
    background: var(--panel);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: 8px;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: baseline;
    gap: 12px;
    padding: 10px 16px;
    border-bottom: 1px solid var(--border);
  }
  .title {
    color: var(--accent);
    font-weight: 700;
    font-size: 14px;
  }
  .sub {
    color: var(--muted);
    font-size: 11.5px;
  }
  .body {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 230px 1fr;
    grid-template-rows: minmax(0, 1fr);
  }
  .presets {
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-right: 1px solid var(--border);
  }
  .search {
    margin: 10px 10px 6px;
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    scrollbar-gutter: stable;
    padding-bottom: 8px;
  }
  .group {
    padding: 8px 14px 3px;
    color: var(--muted);
    font-size: 10.5px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .preset {
    display: flex;
    align-items: center;
    width: 100%;
    gap: 6px;
    padding: 5px 14px;
    border: 0;
    border-left: 2px solid transparent;
    border-radius: 0;
    text-align: left;
    cursor: pointer;
    background: none;
    color: var(--fg);
    font: inherit;
  }
  .preset:hover {
    background: color-mix(in srgb, var(--sel-bg) 50%, transparent);
  }
  .preset.on {
    background: var(--sel-bg);
    border-left-color: var(--accent);
  }
  .preset .label {
    flex: 1;
  }
  .changed {
    color: var(--muted);
  }
  .del {
    border: 0;
    padding: 0 4px;
    color: var(--muted);
  }
  .del.sure {
    color: var(--accent);
  }
  .none {
    padding: 10px 14px;
    color: var(--muted);
  }
  .setup {
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    scrollbar-gutter: stable;
    padding: 10px 16px 14px;
  }
  .desc {
    margin: 0 0 10px;
    color: var(--muted);
    font-size: 11.5px;
    line-height: 1.5;
  }
  .top {
    display: flex;
    gap: 16px;
    align-items: flex-start;
  }
  .fields {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .fields.sub {
    padding: 6px 0 4px 14px;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
  }
  .name {
    width: 96px;
    flex: none;
    color: var(--muted);
  }
  .name.inline {
    width: auto;
    margin-left: 10px;
  }
  .row > input:not([type]) {
    flex: 1;
    min-width: 160px;
  }
  input:not([type='checkbox']),
  select {
    font: inherit;
    color: var(--fg);
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 5px;
    padding: 4px 7px;
    min-height: 28px;
  }
  input:focus,
  select:focus {
    outline: none;
    border-color: var(--accent);
  }
  input[type='number'] {
    width: 72px;
  }
  .seg {
    display: inline-flex;
    flex-wrap: wrap;
    border: 1px solid var(--border);
    border-radius: 5px;
    overflow: hidden;
  }
  .seg button {
    border: 0;
    border-radius: 0;
    border-right: 1px solid var(--border);
    padding: 4px 10px;
    min-height: 28px;
    color: var(--muted);
  }
  .seg button:last-child {
    border-right: 0;
  }
  .seg button.on {
    background: var(--sel-bg);
    color: var(--accent);
  }
  .seg button:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .checks {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
  }
  .check {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    min-height: 28px;
  }
  .check input {
    accent-color: var(--accent);
    width: 15px;
    height: 15px;
  }
  .mini {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--muted);
  }
  .margins,
  .heads,
  .details {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  .heads input {
    flex: 1;
    min-width: 110px;
  }
  .mini input[type='number'] {
    width: 4.5em;
  }
  .name.sub {
    padding-left: 1em;
  }
  .details input {
    flex: 1 1 140px;
    min-width: 0;
  }
  .unit {
    color: var(--muted);
  }
  .chips {
    flex: 1;
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .chip {
    padding: 1px 6px;
    font-size: 11px;
    color: var(--muted);
  }
  .preview {
    flex: none;
    width: 150px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding-top: 2px;
  }
  .preview svg {
    max-width: 150px;
    max-height: 170px;
    overflow: visible;
  }
  .preview .sheet {
    fill: var(--bg);
    stroke: var(--border);
    stroke-width: 0.8;
  }
  .preview .sheet.back {
    opacity: 0.6;
  }
  .preview .sheet.open {
    stroke-dasharray: 2 2;
  }
  .preview .margin {
    fill: none;
    stroke: color-mix(in srgb, var(--accent) 35%, transparent);
    stroke-width: 0.5;
    stroke-dasharray: 1.5 1.5;
  }
  .preview .txt {
    fill: color-mix(in srgb, var(--fg) 30%, transparent);
  }
  .preview .txt.strong {
    fill: color-mix(in srgb, var(--fg) 65%, transparent);
  }
  .preview .head {
    fill: color-mix(in srgb, var(--accent) 55%, transparent);
  }
  .preview .dot {
    fill: color-mix(in srgb, var(--fg) 25%, transparent);
  }
  .preview .ink {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.6;
    stroke-linecap: round;
  }
  .sum {
    color: var(--muted);
    font-size: 11px;
    line-height: 1.4;
    text-align: center;
  }
  .more {
    display: flex;
    align-items: baseline;
    gap: 6px;
    width: 100%;
    margin-top: 12px;
    padding: 6px 0;
    border: 0;
    border-top: 1px solid var(--border);
    border-radius: 0;
    text-align: left;
    color: var(--fg);
  }
  .more .hint {
    color: var(--muted);
    font-size: 11px;
  }
  .chev {
    display: inline-block;
    color: var(--accent);
    transition: transform 140ms ease;
  }
  .chev.open {
    transform: rotate(90deg);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 10px 16px;
    border-top: 1px solid var(--border);
  }
  .spacer {
    flex: 1;
  }
  .pname {
    width: 200px;
  }
  .keys {
    color: var(--muted);
    font-size: 11px;
  }
  button {
    font: inherit;
    color: var(--fg);
    background: none;
    border: 1px solid var(--border);
    border-radius: 5px;
    padding: 4px 10px;
    min-height: 28px;
    cursor: pointer;
  }
  button:hover:not(:disabled) {
    border-color: var(--accent);
  }
  .seg button:hover:not(:disabled) {
    color: var(--fg);
    border-color: var(--border);
    background: color-mix(in srgb, var(--sel-bg) 50%, transparent);
  }
  .seg button.on:hover:not(:disabled) {
    color: var(--accent);
    background: var(--sel-bg);
  }
  .primary {
    color: var(--accent);
    border-color: var(--accent);
  }
  kbd {
    margin-left: 6px;
    font: inherit;
    color: var(--muted);
    font-size: 11px;
  }
  /* a narrow window: the presets above what they set */
  @media (max-width: 680px) {
    .body {
      grid-template-columns: 1fr;
      grid-template-rows: auto auto;
      overflow-y: auto;
    }
    .presets {
      border-right: 0;
      border-bottom: 1px solid var(--border);
    }
    .list {
      max-height: 180px;
    }
    .setup {
      max-height: none;
    }
    .top {
      flex-direction: column-reverse;
      align-items: stretch;
    }
    .preview {
      width: auto;
    }
    .name {
      width: 100%;
    }
  }
</style>
