<script lang="ts">
  import katex from 'katex';
  import type { MathItem } from '$lib/model';
  import { toLatex, type MCursor, type MSelRange } from '$lib/math/latex';
  import { speak } from '$lib/math/speech';
  import { trust } from '$lib/math/preview';
  import { escapeHtml } from '$lib/escape';
  import { cdDiagonals, type CdLines } from '$lib/math/cdview';

  let {
    item,
    cursor = null,
    sel = null,
    selected = false,
    pad,
    eqn,
    tags,
  }: { item: MathItem; cursor?: MCursor | null; sel?: MSelRange | null; selected?: boolean; pad?: { above?: number; below?: number }; eqn?: string; tags?: string[] } = $props();

  // a reference: its label as text in the page's own font (no formula to typeset)
  // (or the words it has of its own instead)
  const ref = $derived(item.root.length === 1 && item.root[0].k === 'sym' && item.root[0].ref ? (item.root[0].say ?? item.root[0].v) : null);
  const html = $derived.by(() => {
    if (ref !== null) return '';
    try {
      // (numbered row by row: each row's number in it, `tags`)
      return katex.renderToString(toLatex(item.root, true, cursor, sel, tags), {
        displayMode: item.display,
        throwOnError: false,
        trust,
        strict: 'ignore',
        output: 'html',
      });
    } catch (e) {
      return `<span class="nx-err">${escapeHtml(String(e))}</span>`;
    }
  });
  // a commutative diagram's arrows that KaTeX can't draw (diagonal, bent, longer, loops…), drawn over it once it's laid out (and again when its size changes)
  let el: HTMLSpanElement | undefined = $state();
  let lines: CdLines | null = $state(null);
  $effect(() => {
    if (!el || !/data-nx(from|loop)/.test(html)) return void (lines = null);
    const at = el;
    const draw = () => (lines = cdDiagonals(at));
    draw();
    const seen = new ResizeObserver(draw);
    seen.observe(at);
    return () => seen.disconnect();
  });
  // (for a screen reader: the formula in words, as KaTeX's boxes say nothing)
  const said = $derived(ref !== null ? ref : speak(toLatex(item.root)) + (eqn ? `, equation ${eqn}` : ''));
</script>

<span
  bind:this={el}
  class="math"
  class:display={item.display}
  class:diagram={!!lines}
  class:editing={!!cursor}
  class:selected
  class:ref={ref !== null}
  data-nx={item.id}
  role="img"
  aria-label={said}
  style={pad ? `padding-top: ${pad.above ?? 0}px; padding-bottom: ${pad.below ?? 0}px` : undefined}
>{#if ref !== null}<span class="nx-ref">{ref}</span>{:else}{@html html}{/if}{#if lines}<svg class="cdarrows" aria-hidden="true">{#each lines.paths as p}<path d={p.d} fill="none" stroke="currentColor" stroke-width={lines.width} stroke-linecap="round" stroke-linejoin="round" stroke-dasharray={p.dash ? `${lines.width * 4} ${lines.width * 3}` : undefined} opacity={p.faint ? 0.4 : undefined} />{/each}</svg>{/if}{#if eqn}<span class="eqn">{eqn}</span>{/if}</span>

<style>
  .math {
    display: inline-block;
    padding: 0 2px;
    border-radius: 4px;
    transition: background-color 160ms ease, box-shadow 160ms ease;
    /* (a block of its own inside the line: the line's first-line indent, inherited, would move
       the formula inside its box, a heading's #s hanging in the margin pulling it back over the
       words before it, or a paragraph's indent pushing it on) */
    text-indent: 0;
  }
  /* (centred, or at the left and indented: the setting "display formulas") */
  .math.display {
    display: block;
    position: relative;
    text-align: var(--display-align, center);
    margin: 0.4em 0;
    padding-left: var(--display-indent, 2px);
  }
  .math.diagram {
    position: relative;
  }
  /* (over the formula, in its own pixels: see cdDiagonals) */
  .cdarrows {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }
  /* a numbered formula's number, at the right as in a book (or the left: "formula numbers") */
  .eqn {
    position: absolute;
    left: var(--eqn-left, auto);
    right: var(--eqn-right, 0);
    top: 50%;
    transform: translateY(-50%);
    font-family: var(--prose);
    font-size: 0.95em;
    color: var(--muted);
    pointer-events: none;
    user-select: none;
  }
  /* a reference: its label as a link (ctrl+click goes there) */
  .math.ref {
    padding: 0;
    cursor: pointer;
  }
  .nx-ref {
    color: var(--link, var(--accent));
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, var(--link, var(--accent)) 40%, transparent);
    text-underline-offset: 0.18em;
  }
  .math.selected {
    background: var(--text-sel);
  }
  /* (the frame of the formula being edited is drawn by the editor: see .mathframe) */
  .math :global(.katex) {
    font-size: 1.12em;
  }
  .math :global(.katex-display) {
    margin: 0.2em 0;
  }
  .math :global(.katex-display > .katex) {
    text-align: var(--display-align, center);
  }
  /* (a formula numbered row by row: its numbers at the right as a formula's number is, however
     deep in the formula's own wrappers KaTeX's column of them is) */
  .math.display :global(.katex-tag) {
    position: absolute;
    left: var(--eqn-left, auto);
    right: var(--eqn-right, 0);
    color: var(--muted);
  }
  /* (placed in the whole formula's width, not in the wrapper round it) */
  .math.display :global(.enclosing:has(> .katex-tag)),
  .math.display :global(.katex-base:has(.katex-tag)) {
    position: static;
  }
  .math :global(.nx-empty) {
    color: var(--muted);
    opacity: 0.7;
  }
  /* (the selection is drawn by the editor as a box over the selected part's full height) */
  .math :global(.nx-active-row) {
    background: var(--active-row);
    border-radius: 2px;
  }
  .math :global(.nx-err) {
    color: var(--danger);
    font-family: var(--mono);
    font-size: 0.8em;
  }
</style>
