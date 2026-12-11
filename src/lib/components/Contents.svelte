<script lang="ts">
  // A list of contents on a line of its own, in the note's page: a table of contents ([toc]), the
  // headings after it (all of them, with none after); a list of figures ([lof]), the pictures and
  // diagrams with a caption; a list of tables ([lot]), the tables' captions. Each with its page on
  // paper; a click goes there.
  import type { Editor } from '$lib/editor.svelte';
  import { contentsKind, tableCaptionOf } from '$lib/markdown';
  import { isTableCaption, numberLabels } from '$lib/numbering';
  import { pageNumber } from '$lib/page';

  let { ed, b }: { ed: Editor; b: number } = $props();

  const kind = $derived(contentsKind(ed.doc.blocks[b] ?? { kind: '', items: [] }) ?? 'toc');
  const HEAD = { toc: 'Contents', lof: 'Figures', lot: 'Tables' };
  // (a caption's text, a formula in it shown as …)
  const text = (items: { t: string; ch?: string }[]) => items.map((i) => (i.t === 'c' ? i.ch : '…')).join('').trim();
  const rows = $derived.by(() => {
    const page = (at: number) => {
      const k = ed.sheets.paged ? ed.sheets.pageOf[ed.doc.blocks[at]?.id] : undefined;
      return k === undefined ? '' : pageNumber(k, ed.config.page);
    };
    if (kind !== 'toc') {
      const blocks = ed.doc.blocks, labels = numberLabels(blocks, false, { figures: true });
      return blocks.flatMap((blk, at) => {
        const figure = kind === 'lof' && (blk.kind === 'img' || blk.kind === 'diagram') && blk.items.length;
        const table = kind === 'lot' && isTableCaption(blocks, at);
        if (!figure && !table) return [];
        const t = text(blk.items);
        return [{ b: at, level: 1, text: `${labels.get(blk.id) ?? ''}  ${table ? t.slice(tableCaptionOf(t)).trim() : t}`, page: page(at) }];
      });
    }
    const hs = ed.sections.outline.filter((it) => !it.box);
    const after = hs.filter((it) => it.b > b);
    return (after.length ? after : hs).map((it) => ({ ...it, page: page(it.b) }));
  });
  function go(e: MouseEvent, to: number) {
    e.preventDefault();
    e.stopPropagation();
    ed.sections.goToBlock(to);
  }
</script>

<span class="tocbody" aria-label={HEAD[kind].toLowerCase()}><span class="tochead">{HEAD[kind]}</span>{#each rows as it (it.b)}<!-- svelte-ignore a11y_no_static_element_interactions --><span class="tocrow" style:--lv={it.level} onmousedown={(e) => go(e, it.b)}><span class="tt">{it.text}</span>{#if it.page}<span class="pg">{it.page}</span>{/if}</span>{:else}{#if kind !== 'toc'}<span class="none">{kind === 'lof' ? 'no pictures or diagrams with a caption yet' : 'no tables with a caption yet'}</span>{/if}{/each}</span>

<style>
  /* its headings indented by level, a dotted line to each page number */
  .tocbody {
    display: block;
    white-space: normal;
    padding: 0.2em 0 0.6em;
  }
  .tochead {
    display: block;
    font-family: var(--mono);
    font-weight: 700;
    color: var(--heading);
  }
  .tocrow {
    display: flex;
    align-items: baseline;
    gap: 0.4em;
    padding-left: calc((var(--lv, 1) - 1) * 1.4em);
    cursor: pointer;
    user-select: none;
  }
  .tocrow:hover .tt {
    color: var(--accent);
  }
  .tocrow .tt {
    flex: none;
    max-width: 85%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tocrow::after {
    content: '';
    order: 1;
    flex: 1;
    border-bottom: 1px dotted var(--border);
    transform: translateY(-0.3em);
  }
  .none {
    display: block;
    color: var(--muted);
  }
  .tocrow .pg {
    order: 2;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
</style>
