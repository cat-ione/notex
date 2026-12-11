<script lang="ts">
  // A table of contents ([toc] on a line of its own), in the note's page: the headings after it
  // (all of them, with none after), each with its page on paper; a click goes there.
  import type { Editor } from '$lib/editor.svelte';
  import { pageNumber } from '$lib/page';

  let { ed, b }: { ed: Editor; b: number } = $props();

  const rows = $derived.by(() => {
    const hs = ed.sections.outline.filter((it) => !it.box);
    const after = hs.filter((it) => it.b > b);
    return (after.length ? after : hs).map((it) => {
      const k = ed.sheets.paged ? ed.sheets.pageOf[ed.doc.blocks[it.b]?.id] : undefined;
      return { ...it, page: k === undefined ? '' : pageNumber(k, ed.config.page) };
    });
  });
  function go(e: MouseEvent, to: number) {
    e.preventDefault();
    e.stopPropagation();
    ed.sections.goToBlock(to);
  }
</script>

<span class="tocbody" aria-label="contents"><span class="tochead">Contents</span>{#each rows as it (it.b)}<!-- svelte-ignore a11y_no_static_element_interactions --><span class="tocrow" style:--lv={it.level} onmousedown={(e) => go(e, it.b)}><span class="tt">{it.text}</span>{#if it.page}<span class="pg">{it.page}</span>{/if}</span>{/each}</span>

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
  .tocrow .pg {
    order: 2;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
</style>
