<!--
  The box pinned to the top of the screen (alt+p, see Lists.togglePin): a copy of it, as the
  page draws it, kept over the top of the pane while the note scrolls, to read a problem while
  writing its solution further down. It shows only while the box itself is out of view (some of
  it at least) and the caret isn't in it. A click on it goes to the box; × unpins it.
-->
<script lang="ts">
  import type { Editor } from '$lib/editor.svelte';
  import { BOX_NAME } from '$lib/model';

  let { ed, scroller }: { ed: Editor; scroller: HTMLElement | undefined } = $props();

  let host: HTMLDivElement | undefined = $state();
  /** Where it goes in the pane, over the scroller's view (null: not shown). */
  let at = $state<{ left: number; top: number; width: number; x: number } | null>(null);
  const range = $derived(ed.paper.printing ? null : ed.lists.pinned);
  const name = $derived(range ? (ed.labels.get(ed.doc.blocks[range[0]].box!.id) ?? BOX_NAME[ed.doc.blocks[range[0]].box!.k]) || 'quote' : '');

  // (what each block's copy may not keep: what finds the page's own elements, and the buttons in it)
  const IDS = ['data-nx', 'data-bid', 'data-eol', 'data-pt', 'data-pb', 'data-sp', 'data-tick', 'data-fold', 'data-reveal', 'data-dgrip', 'data-diagram', 'id'];
  function scrub(el: Element) {
    for (const x of [el, ...el.querySelectorAll('*')]) {
      for (const a of IDS) x.removeAttribute(a);
      x.classList.remove('current');
    }
    el.querySelectorAll('.foldbtn, .reveal, .dgrip, .dhint, .nx-sp').forEach((x) => x.remove());
    (el as HTMLElement).style.transform = '';
  }

  /** The box's blocks on the page now. */
  function blockEls(): HTMLElement[] {
    const page = ed.page;
    if (!range || !page) return [];
    const out: HTMLElement[] = [];
    for (let b = range[0]; b <= range[1]; b++) {
      const el = page.querySelector<HTMLElement>(`:scope > .block[data-bid="${ed.doc.blocks[b].id}"]`);
      if (el) out.push(el);
    }
    return out;
  }

  /** Shown or not, and where: the box out of view and the caret not in it. */
  function place() {
    const els = blockEls();
    const view = scroller?.getBoundingClientRect(), pane = scroller?.parentElement?.getBoundingClientRect();
    if (!range || !els.length || !view || !pane || !scroller) return (at = null);
    const inBox = ed.b >= range[0] && ed.b <= range[1] && (ed.mode === 'text' || ed.mode === 'math');
    const top = view.top + (parseFloat(getComputedStyle(scroller).paddingTop) || 0);
    const first = els[0].getBoundingClientRect(), last = els[els.length - 1].getBoundingClientRect();
    const seen = first.top >= top - 1 && last.bottom <= view.bottom + 1;
    at = inBox || seen ? null : { left: view.left - pane.left, top: top - pane.top, width: scroller.clientWidth, x: scroller.scrollLeft };
  }

  /** The copy made again from the page as it is drawn now. */
  function copy() {
    const page = ed.page;
    if (!host || !page) return;
    const els = blockEls();
    const sheet = page.cloneNode(false) as HTMLElement;
    // (the page's own room above and below, and its height, aren't the copy's; nor is focus
    // mode's fading of the lines the caret isn't on)
    sheet.classList.remove('focusing');
    Object.assign(sheet.style, { transform: '', transformOrigin: '', paddingTop: '6px', paddingBottom: '6px', minHeight: '0', height: 'auto', marginTop: '0', marginBottom: '0', boxShadow: 'none' });
    for (const el of els) {
      const c = el.cloneNode(true) as HTMLElement;
      scrub(c);
      sheet.append(c);
    }
    host.replaceChildren(sheet);
  }

  // after each layout (an edit, a resize, a zoom): placed and copied again
  $effect(() => {
    void ed.pageLayout.laid;
    void range;
    void ed.b;
    void ed.mode;
    place();
  });
  const showing = $derived(!!at);
  $effect(() => {
    void ed.pageLayout.laid;
    void host;
    if (showing) copy();
  });
  $effect(() => {
    const s = scroller;
    if (!s) return;
    let queued = false;
    const scrolled = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => ((queued = false), place()));
    };
    // (the pane's view grows and shrinks as the toolbar fades and comes back: see Toolbar's under)
    const ro = new ResizeObserver(scrolled);
    ro.observe(s);
    s.addEventListener('scroll', scrolled, { passive: true });
    return () => (s.removeEventListener('scroll', scrolled), ro.disconnect());
  });

  /** A press on it is its own (not the page's under it, nor a click on the page). */
  function own(e: Event) {
    e.preventDefault();
    e.stopPropagation();
  }
  /**
   * To the box itself, at the top of the view (the caret left where it is).
   */
  function go(e: MouseEvent) {
    own(e);
    const el = blockEls()[0];
    if (!el || !scroller) return;
    // (the caret, far below, not followed back into view)
    ed.pageLayout.stay();
    scroller.scrollBy({ top: el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 24 });
  }
  /** The wheel over it scrolls the note (unless the copy, a long box, scrolls itself). */
  function wheel(e: WheelEvent) {
    const el = e.currentTarget as HTMLElement;
    if (e.ctrlKey || !scroller || el.scrollHeight > el.clientHeight + 1) return;
    e.preventDefault();
    scroller.scrollBy({ top: e.deltaY, left: e.deltaX });
  }
  function unpin(e: MouseEvent) {
    own(e);
    if (range) ed.pageLayout.inPlace(() => ed.lists.togglePin(range[0]));
  }
</script>

{#if at}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div
    class="pinned"
    style:left="{at.left}px"
    style:top="{at.top}px"
    style:width="{at.width}px"
    aria-label="pinned {name}"
    data-tip="go to the {name.toLowerCase()}"
    onpointerdown={(e) => e.stopPropagation()}
    onmousedown={own}
    onclick={go}
    onwheel={wheel}
  >
    <!-- (a page wider than the pane, on paper: as far across as the page is scrolled) -->
    <div class="copy" bind:this={host} style:transform={at.x ? `translateX(${-at.x}px)` : undefined}></div>
    <span class="unpin" role="button" tabindex="-1" aria-label="unpin" data-tip="unpin" data-tip-key="alt+p" onclick={unpin}>×</span>
  </div>
{/if}

<style>
  .pinned {
    position: absolute;
    z-index: 5;
    max-height: 40%;
    overflow: hidden auto;
    background: var(--bg);
    border-bottom: 1px solid var(--border);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.18);
    cursor: pointer;
  }
  /* (the copy's text as the page's, not to be edited or selected) */
  .copy {
    pointer-events: none;
    user-select: none;
  }
  .copy :global(.block) {
    content-visibility: visible;
  }
  .unpin {
    position: absolute;
    top: 4px;
    right: 8px;
    padding: 0 6px;
    font: 14px var(--mono);
    color: var(--muted);
    border-radius: 3px;
    cursor: pointer;
  }
  .unpin:hover {
    color: var(--fg);
    background: color-mix(in srgb, var(--fg) 8%, transparent);
  }
</style>
