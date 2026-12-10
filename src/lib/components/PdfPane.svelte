<script lang="ts">
  // A pane of a PDF's pages (a problem set, a paper), one under another, as wide as the pane,
  // to read beside a note. Another PDF dropped on it takes its place.
  import type { Page } from '$lib/slides';
  import type { Workspace } from '$lib/workspace.svelte';

  let { ws, id, pages, failed }: { ws: Workspace; id: string; pages: Page[]; failed?: string } = $props();

  function drop(e: DragEvent) {
    const f = [...(e.dataTransfer?.files ?? [])].find((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
    if (!f) return;
    e.preventDefault();
    e.stopPropagation();
    void ws.openPdfFile(f).then((ok) => ok && ws.close(id));
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="pdf" ondragover={(e) => e.dataTransfer?.types.includes('Files') && e.preventDefault()} ondrop={drop}>
  {#if failed}<p>Couldn’t open this PDF: {failed}. Reload notex to try again, or close this pane and open the file again.</p>{/if}
  {#each pages as p, k (k)}<img src={p.src} alt="page {k + 1}" style:aspect-ratio="{p.w} / {p.h}" draggable="false" />{/each}
</div>

<style>
  .pdf {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 12px;
    /* (and room the toolbar gave as it went: see Toolbar's keepPlace) */
    padding-top: calc(12px + var(--bar-room, 0px));
    display: flex;
    flex-direction: column;
    gap: 12px;
    background: var(--bg);
  }
  p {
    margin: auto;
    max-width: 28rem;
    font-family: var(--mono);
    font-size: 13px;
    line-height: 1.5;
  }
  img {
    width: 100%;
    height: auto;
    display: block;
    border-radius: 2px;
    box-shadow: 0 1px 4px rgb(0 0 0 / 0.3);
    user-select: none;
  }
</style>
