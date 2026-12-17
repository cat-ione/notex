<!--
  The box pinned to the screen (alt+p, see Lists.togglePin): a copy of it, as the page draws it,
  kept over the top of the pane while the note scrolls, to read a problem while writing its
  solution further down; and over the bottom while it's below the view. It takes over from the
  box as the box gets to the edge, just where the box is, so the box seems to stop there, and
  wherever the caret is (the caret, kept in view, stays clear of it). A click on it goes to the
  box; × or its right-click menu unpins it.
-->
<script lang="ts">
  import type { Editor } from '$lib/editor.svelte';
  import { BOX_NAME } from '$lib/model';

  let { ed, scroller }: { ed: Editor; scroller: HTMLElement | undefined } = $props();

  /** The room above and below the box in the copy (CSS px). */
  const PAD = 6;
  /** Its border, on the side towards the note (CSS px). */
  const EDGE = 1;

  let host: HTMLDivElement | undefined = $state();
  /**
   * Where it goes in the pane, over the scroller's view (null: not shown): at its top, or at its
   * bottom (`low`); where the page is across it and how wide, for the copy to be drawn just where
   * the page draws the box; and how tall it can be (a long box scrolls in it).
   */
  let at = $state<{ left: number; top: number; bottom: number; low: boolean; width: number; x: number; w: number; max: number } | null>(null);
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

  /** Shown or not, and where: the box gone up past the copy's place at the top, or down past its place at the bottom. */
  function place() {
    const els = blockEls();
    const page = ed.page;
    const view = scroller?.getBoundingClientRect(), pane = scroller?.parentElement?.getBoundingClientRect();
    if (!range || !els.length || !view || !pane || !scroller || !page) return (at = null);
    // (the view: under the toolbar's room, over a scrollbar across it on paper)
    const top = view.top + (parseFloat(getComputedStyle(scroller).paddingTop) || 0), bottom = view.top + scroller.clientHeight;
    const first = els[0].getBoundingClientRect().top, last = els[els.length - 1].getBoundingClientRect().bottom;
    const max = Math.round(pane.height * 0.4);
    // The copy's box is PAD in from the edge: from the moment the box itself gets there, the copy
    // stands in for it, in the same place, and stays as the box goes on out of view. (At the
    // bottom, its top is where the box's would be with the copy as tall as it: a long box's
    // copy, cut short, shows its start there, as the box does then.)
    const high = first < top + PAD;
    const low = !high && first > bottom - Math.min(last - first + 2 * PAD + EDGE, max) + EDGE + PAD;
    // (the page as it sits across the view: in the middle, beside the outline, scrolled across on paper)
    const pr = page.getBoundingClientRect();
    at = high || low ? { left: view.left - pane.left, top: top - pane.top, bottom: pane.bottom - bottom, low, width: scroller.clientWidth, x: pr.left - view.left, w: pr.width, max } : null;
  }

  /** The copy made again from the page as it is drawn now. */
  function copy() {
    const page = ed.page;
    if (!host || !page) return;
    const els = blockEls();
    const sheet = page.cloneNode(false) as HTMLElement;
    // (the page's own room above and below, its height and its place across aren't the copy's,
    // which is as wide as the page and put where it is; nor is focus mode's fading of the lines
    // the caret isn't on)
    sheet.classList.remove('focusing');
    Object.assign(sheet.style, {
      transform: '', transformOrigin: '', paddingTop: `${PAD}px`, paddingBottom: `${PAD}px`, minHeight: '0', height: 'auto',
      margin: '0', width: '100%', maxWidth: 'none', boxSizing: 'border-box', boxShadow: 'none',
    });
    els.forEach((el, i) => {
      const c = el.cloneNode(true) as HTMLElement;
      scrub(c);
      // (the box's room above and below it on the page is the copy's PAD)
      if (i === 0) c.style.marginTop = '0';
      if (i === els.length - 1) c.style.marginBottom = '0';
      sheet.append(c);
    });
    host.replaceChildren(sheet);
  }

  // after each layout (an edit, a resize, a zoom): placed and copied again
  $effect(() => {
    void ed.pageLayout.laid;
    void range;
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

  /** A press on it is its own (not the page's under it, nor a click on the page), and closes a menu open. */
  function own(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (e.button !== 2) ed.menus.closeMenu();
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
    class:low={at.low}
    style:left="{at.left}px"
    style:top={at.low ? undefined : `${at.top}px`}
    style:bottom={at.low ? `${at.bottom}px` : undefined}
    style:width="{at.width}px"
    style:max-height="{at.max}px"
    style:--edge="{EDGE}px"
    aria-label="pinned {name}"
    data-tip="go to the {name.toLowerCase()}"
    onpointerdown={(e) => e.stopPropagation()}
    onmousedown={own}
    onclick={(e) => (own(e), ed.lists.goToPinned())}
    oncontextmenu={(e) => (own(e), ed.menus.openPinMenu(e.clientX, e.clientY))}
    onwheel={wheel}
  >
    <!-- (just where the page is across the view, as wide) -->
    <div class="copy" bind:this={host} style:width="{at.w}px" style:transform="translateX({at.x}px)"></div>
    <span class="unpin" role="button" tabindex="-1" aria-label="unpin" data-tip="unpin" data-tip-key="alt+p" onclick={unpin}>×</span>
  </div>
{/if}

<style>
  .pinned {
    position: absolute;
    z-index: 5;
    overflow: hidden auto;
    background: var(--bg);
    border-bottom: var(--edge) solid var(--border);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.18);
    cursor: pointer;
  }
  .pinned.low {
    border-bottom: none;
    border-top: var(--edge) solid var(--border);
    box-shadow: 0 -4px 12px rgba(0, 0, 0, 0.18);
  }
  /* (the copy's text as the page's, not to be edited or selected) */
  .copy {
    pointer-events: none;
    user-select: none;
  }
  /* (each line drawn; and what's in it with room of its own above and below, as a display
     formula, keeps that room inside the line, not between lines, where it would leave a gap in
     the box's band. On the page the line's containment keeps it in, but contained lines are
     rounded to whole pixels each on its own and can overlap by one, the band tinted twice
     there: so flow-root here. Low, so a folded line or a table row keeps its own display.) */
  .copy :global(.block) {
    content-visibility: visible;
  }
  .copy :global(:where(.block)) {
    display: flow-root;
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
