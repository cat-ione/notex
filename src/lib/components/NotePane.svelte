<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { fly, scale, fade } from 'svelte/transition';
  import { cubicOut, backOut } from 'svelte/easing';
  import { type Editor, plainText } from '$lib/editor.svelte';
  import { diagramWords } from '$lib/editor/reader.svelte';
  import { isLink, shown } from '$lib/linked.svelte';
  import * as C from '$lib/config';
  import { marked } from '$lib/match';
  import { previewHtml } from '$lib/math/preview';
  import { mouseMoved } from '$lib/geom';
  import { contentsBlock, headingOf, pageBreakBlock, refDefBlock, ruleBlock } from '$lib/markdown';
  import { pageNumber } from '$lib/page';
  import MathView from './MathView.svelte';
  import ArrowLayer from './ArrowLayer.svelte';
  import MarkLayer from './MarkLayer.svelte';
  import LabelLayer from './LabelLayer.svelte';
  import DrawingMenu from './DrawingMenu.svelte';
  import ImageLink from './ImageLink.svelte';
  import DrawingBar from './DrawingBar.svelte';
  import FindBar from './FindBar.svelte';
  import Outline from './Outline.svelte';
  import SketchShapes from './SketchShapes.svelte';
  import NoteInk from './NoteInk.svelte';
  import SketchBar from './SketchBar.svelte';
  import LabelEditor from './LabelEditor.svelte';
  import RadialMenu from './RadialMenu.svelte';
  import GraphDial from './GraphDial.svelte';
  import { BOX_NAME, isFigure, itemAt, type Block, type Char, type Item } from '$lib/model';
  import { listLabels } from '$lib/numbering';
  import { highlight, preload, whenReady, type Tk } from '$lib/highlight';
  import { cellSpans, findTables } from '$lib/tables';
  import { touchFirst } from '$lib/onboarding';

  // One pane's note (see App.svelte for the window round the panes): its page, what's drawn on
  // it and its menus. The pointer's gestures that start in it are its own; keys come from the
  // window (to the active pane: see App.svelte).
  let { ed }: { ed: Editor } = $props();
  /** A command's description, its keys said as you set them (in the place the palette opened from). */
  const said = (desc: string) => ed.keysSaid(desc, ed.palette?.ctx === 'math' ? 'math' : ed.palette?.ctx === 'style' ? 'style' : 'text');
  let page: HTMLElement;
  /** The pane's element: its own look (its note's theme, text size, zoom) is set on it. */
  let root = $state<HTMLElement>();
  /** A gesture (a press, then moves, then letting go) started in this pane: the moves are its too. */
  let mine = false;
  const inPane = (e: Event) => mine || (e.target instanceof Node && root?.contains(e.target));

  /** A name in runs of matched and unmatched letters, for the palette to mark what was typed. */
  function matched(name: string, q: string): [string, boolean][] {
    const hit = new Set(marked(name, q));
    const out: [string, boolean][] = [];
    [...name].forEach((ch, i) => {
      const last = out.at(-1);
      if (last && last[1] === hit.has(i)) last[0] += ch;
      else out.push([ch, hit.has(i)]);
    });
    return out;
  }

  // A touch screen's keyboard: it only comes up for a text field, so a hidden one takes the
  // focus when the text is tapped with a finger or a pen. What it's given goes to the page as
  // keys: its text after each change, compared with what it was, is Backspaces and characters
  // (a keyboard's suggestions and corrections rewrite words: that's Backspaces, then the new
  // word). Keys it sends as keys (Enter, arrows, a keyboard plugged in) go to the page as
  // ever. It starts with a filler, so a Backspace on nothing still changes it.
  const FILL = '\u200b\u200b';
  let sink = $state<HTMLTextAreaElement>();
  let sinkWas = FILL, composing = false;
  const sendKey = (key: string) => ed.key(new KeyboardEvent('keydown', { key }));
  function sinkInput() {
    if (!sink) return;
    const now = sink.value, was = sinkWas;
    let same = 0;
    while (same < now.length && same < was.length && now[same] === was[same]) same++;
    for (let i = same; i < was.length; i++) sendKey('Backspace');
    for (const c of now.slice(same)) sendKey(c === '\n' ? 'Enter' : c);
    sinkWas = now;
    // (between words, not mid-word for the keyboard: back to the filler)
    if (!composing && (now.length > 40 || !now.startsWith(FILL) || /\s$/.test(now))) resetSink();
  }
  function resetSink() {
    if (!sink) return;
    sink.value = sinkWas = FILL;
    sink.setSelectionRange(FILL.length, FILL.length);
  }
  /**
   * Is it time for the keyboard: a finger or pen on the text (or a screen reader, which needs a
   * text field to send keys to rather than read the page), nothing else asking for typing?
   */
  const wantKeys = () =>
    (ed.pointer !== 'mouse' || ed.config.ui.screenReader) && (ed.mode === 'text' || ed.mode === 'math' || ed.mode === 'palette') && !ed.showNotes && !ed.showSettings && !ed.ring.menu;
  function keyboardAfterTap(e: PointerEvent) {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    const a = document.activeElement;
    // (another text field has it: the find bar, a label being typed…)
    if (a && a !== sink && (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement)) return;
    if (!wantKeys() || !sink) return;
    // (just under the caret: the keyboard and the browser think that's where typing goes)
    if (a !== sink) (resetSink(), sink.focus({ preventScroll: true }));
  }
  // (the toolbar's \ commands, on a touch screen: the keyboard, to type in the palette)
  $effect(() => {
    ed.keyboard = () => {
      if (!sink || (ed.pointer === 'mouse' && !touchFirst())) return;
      resetSink();
      sink.focus({ preventScroll: true });
    };
  });
  // drawing, a panel open: the keyboard goes
  $effect(() => {
    if (!wantKeys() && document.activeElement === sink) sink?.blur();
  });
  // a screen reader: typing goes to the field whenever nothing else has the focus
  $effect(() => {
    if (!ed.config.ui.screenReader || !wantKeys() || !sink || ed.ws.ed !== ed) return;
    const a = document.activeElement;
    if (a === sink || (a && a !== document.body && a.closest('input, textarea, select, button, [role="dialog"]'))) return;
    resetSink();
    sink.focus({ preventScroll: true });
  });

  // Fingers tapped together, as in drawing apps: two undo, three redo (quick, and not moved:
  // a pinch or a scroll isn't a tap; "finger taps undo" in settings turns it off).
  const taps = new Map<number, { x: number; y: number }>();
  let tapMost = 0, tapFrom = 0, tapMoved = false;
  function fingerTaps(e: PointerEvent) {
    if (e.pointerType !== 'touch') return;
    if (e.type === 'pointerdown') {
      if (!taps.size) (tapMost = 0), (tapFrom = e.timeStamp), (tapMoved = false);
      taps.set(e.pointerId, { x: e.clientX, y: e.clientY });
      tapMost = Math.max(tapMost, taps.size);
    } else if (e.type === 'pointermove') {
      const t = taps.get(e.pointerId);
      if (t && Math.hypot(e.clientX - t.x, e.clientY - t.y) > 14) tapMoved = true;
    } else if (taps.delete(e.pointerId) && !taps.size) {
      if (e.type === 'pointerup' && tapMost >= 2 && !tapMoved && e.timeStamp - tapFrom < 400 && !ed.ring.menu && ed.config.sketch.fingerTaps) {
        if (tapMost === 2) ed.undo();
        else ed.redo();
        ed.touch();
      }
    }
  }

  // The palette lists every command; the highlighted one is kept in view as the arrows move it.
  let paletteList = $state<HTMLDivElement>();
  // (as wide as it needs; near the page's right edge it moves left rather than being squeezed)
  let paletteBox = $state<HTMLDivElement>();
  let paletteShift = $state(0);
  $effect(() => {
    void ed.drawings.paletteAnchor?.x, void ed.commands.paletteItems.length, void ed.palette?.query;
    if (!paletteBox || !page) return;
    const w = paletteBox.offsetWidth, x = ed.drawings.paletteAnchor?.x ?? 0;
    paletteShift = Math.max(0, Math.min(x, page.clientWidth - 8 - w)) - x;
  });
  $effect(() => {
    void ed.palette?.sel, void ed.palette?.query;
    paletteList?.querySelector('.opt.sel')?.scrollIntoView({ block: 'nearest' });
  });
  // the settings in use put into effect when they change: another note open (its own settings),
  // one of them changed or undone (only the settings themselves are what it follows)
  let applied: string | undefined;
  $effect(() => {
    const now = JSON.stringify(ed.config);
    if (applied !== undefined && now !== applied) untrack(() => ed.configChanged());
    applied = now;
  });
  // its note's look on the pane (on paper: the window's, which the paper's layout sets)
  $effect(() => {
    if (root) C.applyPaneConfig(root, ed.paper.printing ? null : ed.config);
  });

  // The caret stays solid while it moves (typing, arrows, clicks) and blinks once it rests (unless
  // "caret blinks" is off: then it stays solid).
  let caretResting = $state(true);
  let restTimer: ReturnType<typeof setTimeout> | undefined;
  // (a relayout that leaves it where it was is not a move)
  const caretAt = $derived(ed.caret ? `${ed.caret.r.x} ${ed.caret.r.y} ${ed.caret.r.h} ${ed.caret.shape}` : '');
  $effect(() => {
    void caretAt;
    caretResting = false;
    clearTimeout(restTimer);
    restTimer = setTimeout(() => (caretResting = true), 600);
    return () => clearTimeout(restTimer);
  });

  /**
   * What's shown only when asked for (a graph's window, a note's history), loaded then: not part
   * of what the page loads first. Once the page is idle they're loaded anyway, so they open at
   * once. (Not the panels the keys go to as they open, settings and the notes: keys typed before
   * one had loaded would be lost.)
   */
  const panels = {
    GraphEditor: () => import('./GraphEditor.svelte'),
  };
  onMount(() => {
    // (a few seconds in, and then once nothing else is happening: loading them takes the page a
    // moment, which shouldn't be the moment something's being opened or drawn)
    const idle = (f: () => void) => setTimeout(() => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 5000 }) : f()), 3000);
    idle(() => {
      for (const load of Object.values(panels)) void load();
      // (and the highlighter, if the note has code to colour: it's asked for as it's drawn)
      if (ed.doc.blocks.some((b) => b.kind === 'fence')) preload();
    });
  });

  onMount(() => {
    ed.page = page;
    // (not passive: the wheel over a selected drawing changes it instead of scrolling)
    const on = <K extends keyof WindowEventMap>(type: K, f: (e: WindowEventMap[K]) => void) => {
      window.addEventListener(type, f, { passive: false });
      return () => window.removeEventListener(type, f);
    };
    // (a gesture's end: after this pane has had it)
    const ended = () => setTimeout(() => (mine = false));
    // a press in the pane: the gesture is its, and the pane the active one (heard first, on the
    // way down: drawing stops a press it takes before it reaches the window)
    const press = (e: Event) => {
      if (!(e.target instanceof Node && root?.contains(e.target))) return;
      mine = true;
      ed.ws.activate(ed.ws.paneOf(ed)?.id ?? '');
    };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('mousedown', press, true);
    const offs = [
      () => (window.removeEventListener('pointerdown', press, true), window.removeEventListener('mousedown', press, true)),
      on('pointerdown', (e) => e.target instanceof Node && root?.contains(e.target) && fingerTaps(e)),
      on('pointerup', (e) => {
        if (!inPane(e)) return;
        fingerTaps(e);
        // (after the tap has put the caret: the keyboard for typing there)
        setTimeout(() => keyboardAfterTap(e));
      }),
      on('pointercancel', (e) => inPane(e) && fingerTaps(e)),
      // drawing: the pointer's way across the page, and a pen hovering near it
      on('pointermove', (e) => {
        if (!inPane(e)) return;
        if (e.pointerType === 'touch') fingerTaps(e);
        if (e.pointerType === 'pen' && !e.buttons) ed.sketch.penHover(e, true);
        ed.sketch.pointerMove(e);
      }),
      on('pointerup', (e) => {
        if (inPane(e)) ed.sketch.pointerUp(e);
        ended();
      }),
      on('pointercancel', (e) => {
        if (inPane(e)) ed.sketch.pointerCancel(e);
        ended();
      }),
      // (a pen gone from the screen: gone from every pane)
      on('pointerout', (e) => e.pointerType === 'pen' && !e.relatedTarget && ed.sketch.penHover(e, false)),
      // (a pen coming or going, held still: its eraser button can be that, see eraserButton)
      on('pointerover', (e) => e.pointerType === 'pen' && inPane(e) && ed.sketch.eraserButton(e)),
      on('pointerout', (e) => e.pointerType === 'pen' && inPane(e) && ed.sketch.eraserButton(e)),
      on('mousemove', (e) => inPane(e) && ed.mouse.mouseMove(e)),
      on('mouseup', (e) => {
        if (inPane(e)) ed.mouse.mouseUp();
        ended();
      }),
      on('wheel', (e) => e.target instanceof Node && root?.contains(e.target) && ed.mouse.wheel(e)),
    ];
    // A change of width (window, settings) needs everything laid out afresh. Height changes
    // mostly come from edits, which lay out after rendering anyway; but a paragraph drawn only
    // once it nears the screen (content-visibility) stands in at a guessed height until then,
    // and when it's drawn (scrolled to, after a long paste) what's under it moves: the caret,
    // the selection and the drawings follow it.
    let width = page.clientWidth;
    ed.paper.measure(page);
    const ro = new ResizeObserver(() => {
      ed.paper.measure(page);
      if (page.clientWidth !== width) {
        width = page.clientWidth;
        ed.pageLayout.relayoutAll();
      } else if (page.offsetHeight !== ed.pageLayout.laidHeight) ed.pageLayout.layout();
    });
    ro.observe(page);
    document.fonts?.ready.then(() => ed.pageLayout.relayoutAll());
    // KaTeX loads some fonts (big delimiters, scripts) only when first used, which moves glyphs
    const relayout = () => (ed.fontEpoch++, ed.pageLayout.relayoutAll());
    document.fonts?.addEventListener('loadingdone', relayout);
    return () => {
      document.fonts?.removeEventListener('loadingdone', relayout);
      offs.forEach((off) => off());
      ro.disconnect();
    };
  });

  // The zoom: the page's sizes times it (see .page), laid out again once it's in.
  let zoomed = 1, relayout = false;
  $effect(() => {
    const z = ed.zoom;
    root?.style.setProperty('--zoom', String(z));
    if (z === zoomed) return;
    zoomed = z;
    // (once a frame, however many steps a pinch on a trackpad takes)
    if (relayout) return;
    relayout = true;
    requestAnimationFrame(() => ((relayout = false), ed.pageLayout.relayoutAll()));
  });

  // formulas numbered another way (a setting for all notes changed): references follow
  $effect(() => {
    void ed.config.numbering;
    untrack(() => ed.refs.relabelRefs());
  });

  // the note edited in another view of it: this one follows
  $effect(() => {
    void ed.note.changed;
    untrack(() => ed.followTwin());
  });

  // Re-measure overlays after every state change has hit the DOM.
  $effect(() => {
    ed.version;
    ed.afterRender();
  });

  // Autosave: once there's a pause, and every few seconds while there's none (typing, a long drag).
  let saveTimer: ReturnType<typeof setTimeout>, unsavedSince = 0;
  $effect(() => {
    ed.version;
    clearTimeout(saveTimer);
    const now = performance.now();
    unsavedSince ||= now;
    const paused = now - unsavedSince < 5000;
    saveTimer = setTimeout(() => {
      unsavedSince = 0;
      if (paused) ed.pruneDrawings();
      void ed.files.persist();
    }, paused ? 600 : 0);
  });

  const editingMath = (b: number, o: number) => ed.drawings.inFormula && ed.b === b && ed.o === o;
  // the markdown shown at the caret: markers of the spans it's at, a heading's #s, code fences
  const reveal = $derived(ed.reveal);
  // inline code's text (not its backticks): its first / last character has the rounded end
  const codeText = (it: Item | undefined) => it?.t === 'c' && !!it.c && !it.m;
  // A character's classes, as one string: a long note has a great many characters, and one
  // class string costs the page far less to set up and keep than a class: for each style.
  const chClass = (items: Item[], it: Char, o: number) => {
    let c = 'ch';
    if (it.m) c += ' mk';
    else {
      if (it.b) c += ' b';
      if (it.i) c += ' i';
      if (it.s) c += ' s';
      if (it.h) c += ' hl';
      if (it.l) c += ' ln';
      if (it.fn) c += ' fn';
      if (it.u) c += ' u';
      if (it.sup) c += ' sup';
      else if (it.sub) c += ' sub';
    }
    if (it.k) c += ` k-${it.k}`;
    if (it.cn) c += ' cn';
    if (it.c) c += ' c';
    if (codeText(it)) {
      if (!codeText(items[o - 1])) c += ' cs';
      if (!codeText(items[o + 1])) c += ' ce';
    }
    return c;
  };

  // The markers that show (Editor.reveal) get a class of their own, set here on just
  // them: no other character depends on where the caret is.
  let showing: Element[] = [];
  $effect(() => {
    const rv = reveal;
    // (and again when room is made after a character or taken away: it's drawn afresh)
    void ed.roomKeys;
    const items = rv ? ed.doc.blocks[rv.b]?.items : undefined;
    for (const e of showing) e.classList.remove('show');
    showing = [];
    if (!rv || !items || !page) return;
    for (const o of rv.shown) {
      const id: string | undefined = items[o]?.id;
      const e: Element | null = id ? page.querySelector(`.ch[data-nx="${id}"]`) : null;
      if (e) e.classList.add('show'), showing.push(e);
    }
  });
  // a code block's box, from its opening fence (or first line) to its closing fence (or last line)
  const boxed = (b: number) => ['code', 'fence'].includes(ed.doc.blocks[b]?.kind);
  const codeTop = (b: number) => {
    const blk = ed.doc.blocks[b];
    return blk.kind === 'fence' ? blk.lang !== undefined : blk.kind === 'code' && !boxed(b - 1);
  };
  const codeBottom = (b: number) => {
    const blk = ed.doc.blocks[b];
    return blk.kind === 'fence' ? blk.lang === undefined : blk.kind === 'code' && !boxed(b + 1);
  };
  /** A fence of a code block the caret isn't in: its line shows nothing (but the language). */
  const veiled = (b: number) => ed.doc.blocks[b].kind === 'fence' && !(reveal?.code && b >= reveal.code.first && b <= reveal.code.last);

  // Tables: their rows, by block index, and the cells a selection covers (whole cells, as
  // in a word processor)
  const tableRows = $derived(findTables(ed.doc.blocks));
  const cellSel = $derived(ed.tables.cellSelection);
  const selectedCell = (b: number, c: number) =>
    !!cellSel && b >= cellSel.rows[0] && b <= cellSel.rows[1] && c >= cellSel.cols[0] && c <= cellSel.cols[1];

  // Code blocks' colours: each line's characters' kinds of token, by line. A block is read
  // whole (a string or comment can run over lines), in the language its opening fence names.
  // (a plain object, not a map: read in every code character's template, a lookup there
  // without a call needs nothing set up to remember it)
  /** (the highlighter loaded: code shown plain till then, coloured) */
  let highlighter = $state(0);
  onMount(() => whenReady(() => highlighter++));
  const codeTokens = $derived.by(() => {
    const out: Record<string, (Tk | undefined)[]> = {};
    if (!ed.config.highlightCode) return out;
    void highlighter;
    const blocks = ed.doc.blocks;
    for (let b = 0; b < blocks.length; b++) {
      const open = blocks[b];
      if (open.kind !== 'fence' || !open.lang) continue;
      let e = b + 1;
      while (blocks[e]?.kind === 'code') e++;
      const lines = blocks.slice(b + 1, e);
      // (a character per item; a code point may take two places in the string)
      const texts = lines.map((l) => l.items.map((i) => (i.t === 'c' ? i.ch : ' ')));
      const kinds = highlight(texts.map((t) => t.join('')).join('\n'), open.lang);
      let at = 0;
      lines.forEach((l, k) => {
        out[l.id] = texts[k].map((ch) => ((at += ch.length), kinds[at - ch.length]));
        at++;
      });
      b = e - 1;
    }
    return out;
  });

  /**
   * A pointer down on the page, before anything else sees it: drawing may take it (a pen, a
   * finger while drawing, anything on a diagram), else it goes on to the text as usual.
   */
  function pointerDown(e: PointerEvent) {
    const t = e.target as Element;
    // an endless canvas: the middle button held drags it about
    if (ed.sheets.canvas && e.button === 1 && e.pointerType === 'mouse') return pan(e);
    // (what it was made with: drawing may stop it before the window hears of it)
    ed.pointer = e.pointerType === 'pen' || e.pointerType === 'touch' ? e.pointerType : 'mouse';
    // while drawing, a press outside an open menu just closes it
    if (ed.menus.menu && ed.sketch.active && e.button !== 2) {
      e.preventDefault();
      e.stopPropagation();
      ed.menus.closeMenu();
      return;
    }
    const grip = t.closest?.('[data-dgrip]') as HTMLElement | null;
    if (grip && e.button === 0) {
      e.preventDefault();
      e.stopPropagation();
      ed.sketch.resizeDown(e, grip.dataset.dgrip!);
      return;
    }
    if (t.closest?.('.dbar, .lbl-edit, .palette, .selmore, .pslider')) return;
    // (a drawing on the text, or its handle, takes a pen or finger itself: see MarkLayer)
    if (!ed.sketch.active && t.closest?.('.marks .hit, .marks .handle, .arrows .handle')) return;
    if (!ed.sketch.active && e.pointerType === 'pen' && t.closest?.('.arrows .hit, .dlabel')) return;
    // (an image's corner too: see resizeImage)
    if (t.closest?.('.grip')) return;
    const svg = t.closest?.('svg.canvas');
    const canvas = svg ? ((svg.closest('[data-diagram]') as HTMLElement | null)?.dataset.diagram ?? null) : null;
    if (ed.sketch.pointerDown(e, canvas)) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  /** The view dragged about with the pointer (an endless canvas, the middle button). */
  function pan(e: PointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    const sc = page.parentElement!;
    let x = e.clientX, y = e.clientY;
    const move = (m: PointerEvent) => {
      sc.scrollLeft -= m.clientX - x;
      sc.scrollTop -= m.clientY - y;
      (x = m.clientX), (y = m.clientY);
    };
    const up = () => {
      removeEventListener('pointermove', move);
      for (const end of ['pointerup', 'pointercancel']) removeEventListener(end, up);
      sc.style.cursor = '';
    };
    sc.style.cursor = 'grabbing';
    addEventListener('pointermove', move);
    for (const end of ['pointerup', 'pointercancel']) addEventListener(end, up);
  }

  // An endless canvas growing to the left or upwards: the view moved as much, so what's shown
  // stays put (and opening one, the text in sight).
  let reached = { left: 0, top: 0 };
  $effect(() => {
    const r = ed.sheets.reach;
    const dl = r.left - reached.left, dt = r.top - reached.top;
    reached = { left: r.left, top: r.top };
    const sc = page?.parentElement;
    if (!sc || (!dl && !dt)) return;
    // (opened: the text in the middle of the view)
    if (dl === r.left && r.left) sc.scrollLeft = r.left - Math.max(0, (sc.clientWidth - (page.offsetWidth - r.left - r.right)) / 2);
    else sc.scrollLeft += dl;
    sc.scrollTop += dt;
  });

  /** Dragging an image's corner: it grows on both sides (it's centred), one undo step. */
  function resizeImage(e: PointerEvent, b: number) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const img = (e.currentTarget as HTMLElement).parentElement!.querySelector('img')!;
    const x0 = e.clientX, w0 = img.getBoundingClientRect().width;
    ed.clipboard.beginImageResize(b);
    // (its width kept as at no zoom)
    const id = e.pointerId;
    const move = (m: PointerEvent) => m.pointerId === id && ed.clipboard.setImageWidth(b, (w0 + (m.clientX - x0) * 2) / ed.zoom);
    const up = (u: Event) => {
      if ((u as PointerEvent).pointerId !== id) return;
      window.removeEventListener('pointermove', move);
      for (const end of ['pointerup', 'pointercancel']) window.removeEventListener(end, up);
    };
    window.addEventListener('pointermove', move);
    for (const end of ['pointerup', 'pointercancel']) window.addEventListener(end, up);
  }
  /** Where in the palette's query a point is: before the first letter whose middle is past it. */
  function queryAt(el: HTMLElement, x: number): number {
    const chs = [...el.querySelectorAll<HTMLElement>('.qch')];
    const i = chs.findIndex((c) => {
      const r = c.getBoundingClientRect();
      return x < r.left + r.width / 2;
    });
    return i < 0 ? chs.length : i;
  }
  /** A press on the palette's query: the caret there (shift: the selection to it), a drag selects. */
  function queryDown(e: MouseEvent) {
    if (e.button !== 0 || !ed.palette) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    if (e.detail === 2) return ed.commands.queryWordAtCaret();
    if (e.detail >= 3) return void ed.commands.paletteKey('C-a');
    ed.commands.queryTo(queryAt(el, e.clientX), e.shiftKey);
    const move = (m: MouseEvent) => ed.palette && ed.commands.queryTo(queryAt(el, m.clientX), true);
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }
  const SIGIL = { math: 'ƒ', text: '❯', draw: '✎', style: '✎', ref: '↗', note: '[[', cite: '[@', folder: '▸' };
  /** What the palette is for, shown before anything is typed (with the mouse), and before what's typed. */
  const WHAT: Record<string, [string, string]> = { draw: ['draw', ''], ref: ['refer to', 'refer to '], note: ['a note', ''], cite: ['a source', ''], folder: ['move to a folder', 'move to '] };

  /** A heading's level (0: not a heading). */
  const level = (blk: Block) => (blk.kind === 'h1' ? 1 : blk.kind === 'h2' ? 2 : blk.kind === 'h3' ? 3 : 0);
  /** A click on a box to tick: ticks it (the caret stays where it was). */
  function tick(e: MouseEvent, b: number) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    ed.lists.toggleCheck(b);
    ed.touch();
  }
  /** A click on a heading's fold mark: folds or unfolds its section. */
  function fold(e: MouseEvent, b: number) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    ed.sections.toggleFold(b);
    ed.touch();
  }

  // numbered headings: the number, after the #s (which hang in the margin while shown), by block id
  const secnums = $derived.by(() => {
    const out = new Map<string, { at: number; n: string }>();
    for (const blk of ed.doc.blocks) {
      const n = ed.headingNums.get(blk.id);
      if (n) out.set(blk.id, { at: (headingOf(plainText(blk.items))?.prefix ?? 1) - 1, n });
    }
    return out;
  });

  // numbered list items: 3., b), (ii)… (see listLabels)
  const ticked = (blk: Block) => blk.kind === 'li' && blk.check === true;
  const listNums = $derived(listLabels(ed.doc.blocks));

  // on paper: the sheet's sizes, and the page laid out on it (see Sheets)
  const geo = $derived(ed.sheets.geo);
  const sheeted = $derived(!!geo && ed.sheets.asSheets);
  const pageStyle = $derived.by(() => {
    const g = geo;
    if (ed.sheets.canvas) {
      // an endless canvas: room round the text to draw in (see Sheets.reach)
      const r = ed.sheets.reachNow, print = ed.paper.printing;
      const pad = print ? `${r.top}px ${r.right}px 0 ${r.left}px` : `${48 + r.top}px ${32 + r.right}px ${r.bottom}px ${32 + r.left}px`;
      return { style: `max-width: none; width: calc(var(--page-width, 820px) * var(--zoom, 1) + ${r.left + r.right}px); padding: ${pad}; margin: 0;`, minHeight: undefined };
    }
    if (!g) return undefined;
    // (in columns: the page's text is one column wide, the others beside it in its right margin)
    const extra = sheeted && g.columns > 1 ? (g.columns - 1) * (g.colW + g.colGap) : 0;
    const pitch = ed.sheets.pitch;
    const h = ed.sheets.count * pitch - (pitch - (ed.paper.printing ? pitch : g.h));
    const pad = sheeted ? `0 ${g.right + extra}px 0 ${g.left}px` : `${g.top}px ${g.right}px ${g.bottom}px ${g.left}px`;
    return { style: `width: ${g.w}px; padding: ${pad}; --text-w: ${g.textW}px;${sheeted && g.columns > 1 ? ` height: ${h}px;` : ''}`, minHeight: sheeted ? `${h}px` : undefined };
  });
  /** How tall the page is at least: its sheets, or room to scroll on past what's drawn. */
  const minHeight = $derived(pageStyle && !ed.sheets.canvas ? pageStyle.minHeight : ed.sketch.inkBottom && !ed.paper.printing ? `calc(${Math.ceil(ed.sketch.inkBottom * ed.zoom)}px + 100vh)` : undefined);
  /** Where the title's details go: before the first block (at the top left, or with no title heading), after it, or nowhere. */
  const detailsAt = $derived.by(() => {
    const t = ed.sheets.titleStyle;
    if (t === 'none' || !ed.sheets.detailLines.length) return null;
    return t === 'left' || !ed.sheets.titleIsFirst ? 'before' : 'after';
  });
  const titled = $derived(ed.sheets.titleStyle !== 'none' && ed.sheets.titleIsFirst);

  /** Pictures and diagrams with a caption, numbered (when the note numbers figures): Figure 1. */
  const figNums = $derived.by(() => {
    const out = new Map<string, number>();
    if (!ed.config.page.figureNumbers) return out;
    for (const blk of ed.doc.blocks) if ((blk.kind === 'img' || blk.kind === 'diagram') && blk.items.length) out.set(blk.id, out.size + 1);
    return out;
  });

  /** A table of contents at block `b`: the headings after it (all of them, with none after), each with its page on paper. */
  function contentsAt(b: number) {
    const hs = ed.sections.outline.filter((it) => !it.box);
    const after = hs.filter((it) => it.b > b);
    return (after.length ? after : hs).map((it) => {
      const k = ed.sheets.paged ? ed.sheets.pageOf[ed.doc.blocks[it.b]?.id] : undefined;
      return { ...it, page: k === undefined ? '' : pageNumber(k, ed.config.page) };
    });
  }
  function goToHeading(e: MouseEvent, b: number) {
    e.preventDefault();
    e.stopPropagation();
    ed.sections.goToBlock(b);
  }
</script>

<!-- Invisible line spacers that make room for drawings, and probes marking the
     line's top and bottom (see Editor.makeRoom).
     A word joiner, so they never add a line break opportunity.
     (Kept on one line: whitespace here would show up in the pre-wrap text.) -->
{#snippet spacer(id: string)}<span class="nx-sp nx-probe" data-pt={id} style="vertical-align: top">&#8288;</span><span class="nx-sp nx-probe" data-pb={id} style="vertical-align: bottom">&#8288;</span>{#if ed.spacers[id]?.below !== undefined}<span class="nx-sp below" data-sp="{id}-below" style="vertical-align: -{ed.spacers[id].below}px">&#8288;</span>{/if}{#if ed.spacers[id]?.above !== undefined}<span class="nx-sp above" data-sp="{id}-above" style="vertical-align: {ed.spacers[id].above}px">&#8288;</span>{/if}{/snippet}

<!-- A character. -->
{#snippet ch(blk: Block, it: Char, o: number)}<span
      class={chClass(blk.items, it, o)}
      data-tk={blk.kind === 'code' ? codeTokens[blk.id]?.[o] : undefined}
      title={it.l && !it.m ? 'ctrl+click to open' : it.cn ? ed.cites.tip(blk.items, o) : it.fn ? 'ctrl+click: where it’s written out, and back' : undefined}
      data-n={it.cn ? ed.cites.label(blk.items, o) : undefined}
      data-nx={it.id}>{#if it.src}<img class="iimg" src={shown(it.src, ed.config.linkImages)} alt={isLink(it.src) ? 'image from a link' : ''} draggable="false" />{:else}{it.ch}{/if}</span>{/snippet}

<!-- One item of a block: a character, or a formula (with what makes room for drawings).
     (Whether a character has room made after it is part of the one choice each item makes:
     a choice of its own would cost every character of a long note.) -->
{#snippet item(blk: Block, b: number, it: Item, o: number)}{#if it.t === 'c' && !ed.spacers[it.id]}{@render ch(blk, it, o)}{:else if it.t === 'c'}{@render ch(blk, it, o)}{@render spacer(it.id)}{:else}<MathView item={it} cursor={editingMath(b, o) ? ed.mc : null} sel={editingMath(b, o) ? ed.mathSelRange : null} pad={it.display ? ed.spacers[it.id] : undefined} eqn={it.display && it.num ? ed.labels.get(it.id) : undefined} />{#if !it.display && ed.spacers[it.id]}{@render spacer(it.id)}{/if}{/if}{/snippet}

<!-- The title block's details (author, course, instructor, date), from the note's settings. -->
{#snippet details()}{#if ed.sheets.push.details}<div class="push" style:height="{ed.sheets.push.details}px"></div>{/if}<div class="tdetails {ed.sheets.titleStyle}" style:transform={ed.sheets.transformOf('details')} aria-label="details">{#each ed.sheets.detailLines as line, i (i)}<div>{line}</div>{/each}</div>{/snippet}

<!-- A table of contents ([toc] on a line of its own): the headings, each with its page on paper; a click goes there. -->
{#snippet contents(b: number)}<span class="tocbody" aria-label="contents"><span class="tochead">Contents</span>{#each contentsAt(b) as it (it.b)}<!-- svelte-ignore a11y_no_static_element_interactions --><span class="tocrow" style:--lv={it.level} onmousedown={(e) => goToHeading(e, it.b)}><span class="tt">{it.text}</span>{#if it.page}<span class="pg">{it.page}</span>{/if}</span>{/each}</span>{/snippet}

<!-- A cell wall: no width, nothing to see (the cell's border is the wall), but a place for the caret. -->
{#snippet cellWall(w: Item)}<span class="ch wall" data-nx={w.id}>|</span>{/snippet}

<!-- What comes before a block's text: an image, a box to tick, a box's name, a heading's fold. -->
{#snippet blockHead(blk: Block, b: number)}{#if blk.kind === 'li' && blk.check !== undefined && itemAt(ed.doc.blocks, b) === b}<span class="tick" class:on={blk.check} data-tick={b} role="checkbox" aria-checked={blk.check} tabindex="-1" onmousedown={(e) => tick(e, b)}></span>{/if}{#if level(blk) && (blk.fold || ed.sections.sectionEnd(b) > b + 1)}<span class="foldbtn" class:folded={blk.fold} data-fold={b} role="button" tabindex="-1" data-tip={blk.fold ? 'unfold' : 'fold'} data-tip-key="ctrl+." onmousedown={(e) => fold(e, b)}></span>{/if}{#if blk.box && blk.box.k !== 'quote' && ed.boxStarts(b)}<span class="boxhead">{ed.labels.get(blk.box.id) ?? BOX_NAME[blk.box.k]}.</span>{/if}{#if blk.kind === 'img'}<div class="figure">
      <!-- (an image's id is on the picture: drawings on it are on the picture, not its caption) -->
      <img src={shown(blk.src, ed.config.linkImages)} alt={isLink(blk.src) ? 'image from a link, not loaded' : ''} title={isLink(blk.src) && !ed.config.linkImages ? 'images from links are off (settings › notes & files)' : undefined} draggable="false" data-nx={blk.id} onload={() => blk.float && ed.pageLayout.relayoutAll()} style:width={blk.w ? `calc(${blk.w}px * var(--zoom, 1))` : undefined} />
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <span class="grip" onpointerdown={(e) => resizeImage(e, b)} data-tip="drag to resize" data-tip-key="alt+← →"></span>
    </div>{:else if blk.kind === 'diagram'}{@const on = ed.sketch.isOn(blk.id)}<div class="figure diagram" class:on data-diagram={blk.id}>
      <!-- (its own coordinates, scaled down to fit a narrower page; a drawing on it is on the diagram) -->
      <svg class="canvas" class:tool-select={on && ed.sketch.tool === 'select'} style:cursor={on ? ed.sketch.cursor : null} viewBox="0 0 {blk.w ?? 720} {blk.h ?? 280}" style:width="min(100%, calc({blk.w ?? 720}px * var(--zoom, 1)))" data-nx={blk.id} role="img" aria-label={diagramWords(blk)}>
        <!-- (a slide: its page behind what's drawn on it, as it is however tall the diagram's made) -->
        {#if blk.src}<image class="slide" href={blk.src} x="0" y="0" width={blk.w ?? 720} height={blk.h ?? 280} preserveAspectRatio="xMidYMin meet" />{/if}
        {#if on}
          <SketchShapes shapes={blk.shapes ?? []} defs={ed.mathEd.plotDefs} onslide={(id, n, v, first) => ed.sketch.slide(id, n, v, first)} ontype={(id, n, v, r) => ed.sketch.typeSlider(id, n, v, r)} sel={ed.sketch.sel} draft={ed.sketch.draft} marquee={ed.sketch.marquee} lasso={ed.sketch.lasso} snapAt={ed.sketch.snapAt} handles={ed.sketch.handles()} selBox={ed.sketch.selBox} editing={ed.sketch.editing} live={ed.sketch.editing && ed.noteEd.liveLabel(ed.sketch.editing)} turning={ed.sketch.turning} big={ed.pointer !== 'mouse'} />
        {:else}
          <SketchShapes shapes={blk.shapes ?? []} defs={ed.mathEd.plotDefs} onslide={(id, n, v, first) => ed.sketch.slide(id, n, v, first)} ontype={(id, n, v, r) => ed.sketch.typeSlider(id, n, v, r)} />
        {/if}
      </svg>
      {#if !blk.shapes?.length && !on && !blk.src}<span class="dhint">{ed.input === 'mouse' ? 'an empty diagram: click it to draw' : 'an empty diagram: ctrl+shift+d to draw'}</span>{/if}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <span class="dgrip" data-dgrip={blk.id} data-tip="drag to make it taller or shorter"></span>
    </div>{/if}{#if figNums.has(blk.id)}<span class="fignum">Figure {figNums.get(blk.id)}.</span>{/if}{/snippet}

{#snippet paletteBox_()}
      {#if ed.palette && ed.drawings.paletteAnchor}
        {@const at = ed.drawings.paletteAnchor}
        {@const qs = ed.commands.querySel}
        <!-- (below the caret, or above when there's more room there; its list shrinks to fit between the bars) -->
        {@const y = (ed.page?.getBoundingClientRect().top ?? 0) + at.y}
        {@const pane = root?.getBoundingClientRect()}
        {@const below = (pane?.bottom ?? window.innerHeight) - 8 - (y + at.h + 6)}
        {@const above = y - 6 - (pane?.top ?? 0) - 8}
        {@const up = below < 300 && above > below}
        {@const room = Math.max(44, Math.min(264, (up ? above : below) - 40))}
        <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
        <div
          class="palette"
          bind:this={paletteBox}
          style="left: {at.x + paletteShift}px; top: {up ? at.y - 6 : at.y + at.h + 6}px; {up ? 'transform: translateY(-100%);' : ''}"
          transition:fly={{ y: up ? 6 : -6, duration: 140, easing: cubicOut }}
          onmousedown={(e) => (e.stopPropagation(), e.preventDefault())}
        >
          <!-- (typing filters it; opened by a click, it says what it is until something is typed) -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="prompt" onmousedown={queryDown}><span class="sigil">{SIGIL[ed.palette.ctx]}</span> {#if ed.input === 'mouse' && !ed.palette.query}<span class="what">{ed.palette.ctx === 'note' && ed.palette.open === 'pane' ? 'a note in a new pane' : ed.palette.ctx === 'note' && ed.palette.open ? 'open a note' : (WHAT[ed.palette.ctx]?.[0] ?? 'commands')}</span>{:else}{WHAT[ed.palette.ctx]?.[1] ?? '\\'}{#each [...ed.palette.query] as c, i (i)}{#if i === ed.palette.at}<span class="blink">▏</span>{/if}<span class="qch" class:qsel={qs && i >= qs[0] && i < qs[1]}>{c}</span>{/each}{#if ed.palette.at >= ed.palette.query.length}<span class="blink">▏</span>{/if}{/if}</div>
          <div class="opts" bind:this={paletteList} style:max-height="{room}px" role="listbox" aria-label={ed.palette.ctx === 'note' ? 'notes' : ed.palette.ctx === 'cite' ? 'sources' : 'commands'}>
          {#each ed.commands.paletteItems as item, i (item.name)}
            {#if item.rule}<div class="rule"></div>{/if}
            <div class="opt" class:sel={i === ed.palette.sel} role="option" tabindex="-1" aria-selected={i === ed.palette.sel} aria-label="{item.name}: {said(item.desc)}" onmousemove={(e) => mouseMoved(e) && ed.palette && ed.palette.sel !== i && (ed.palette.sel = i)} onclick={() => ed.commands.pickPalette(i)}>
              <span class="name">{#if item.draw && ed.palette.ctx !== 'draw'}<span class="pen">✎</span>{/if}{#each matched(item.name, ed.palette.query) as [part, hit], k (k)}<span class:hit>{part}</span>{/each}</span><span class="desc" title={said(item.desc)}>{said(item.desc)}</span>{#if item.tex}<span class="glyph" aria-hidden="true">{@html previewHtml(item.tex)}</span>{/if}
            </div>
          {:else}
            <div class="opt empty">{ed.palette.ctx === 'math' ? `insert \\${ed.palette.query}` : ed.palette.ctx === 'note' && !ed.palette.open ? (ed.palette.query ? `link to a new note: ${ed.palette.query}` : 'type a note’s name') : ed.palette.ctx === 'folder' ? (ed.palette.query ? `a new folder: ${ed.palette.query}` : 'no other folders yet: type a name for one') : 'no match'}</div>
          {/each}
          </div>
        </div>
      {/if}
{/snippet}

<div class="pane-note" class:active={ed.ws.ed === ed} bind:this={root}>
  <DrawingMenu {ed} />
  {#if ed.images.asking}<ImageLink {ed} />{/if}
  <FindBar {ed} />
  {#if ed.ring.menu}
    <RadialMenu {ed} />
  {/if}
  {#if ed.ring.dial}
    <GraphDial {ed} />
  {/if}
  <!-- (a touch screen's keyboard types into this, for the page: see sinkInput) -->
  <textarea
    class="kbd-sink"
    bind:this={sink}
    data-sink="1"
    aria-hidden={!ed.config.ui.screenReader}
    aria-label="note"
    tabindex="-1"
    autocapitalize="off"
    autocomplete="off"
    spellcheck="false"
    style:left="{ed.caret ? Math.min(window.innerWidth - 4, (ed.page?.getBoundingClientRect().left ?? 0) + ed.caret.r.x) : 0}px"
    style:top="{ed.caret ? Math.min(window.innerHeight - 4, (ed.page?.getBoundingClientRect().top ?? 0) + ed.caret.r.y) : 0}px"
    oninput={sinkInput}
    oncompositionstart={() => (composing = true)}
    oncompositionend={() => ((composing = false), sinkInput())}
    onblur={resetSink}
  ></textarea>
  {#if ed.sections.showOutline}
    <Outline {ed} />
  {/if}
  {#if ed.sketch.active}
    <SketchBar {ed} />
  {/if}
  {#if ed.graphEd.id}
    <!-- (a graph being edited: in a window of its own, see GraphEditing) -->
    {#await panels.GraphEditor() then P}<P.default {ed} />{/await}
    <!-- (the commands for its formulas: over it, where the page's would be) -->
    {@const pr = ed.page?.getBoundingClientRect()}
    <div class="over-win" style:left="{pr?.left ?? 0}px" style:top="{pr?.top ?? 0}px">{@render paletteBox_()}</div>
  {/if}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="scroller"
    class:paged={!!geo}
    class:endless={ed.sheets.canvas}
    class:sheeted={sheeted && !ed.paper.printing}
    class:outlined={ed.sections.showOutline}
    class:pen-ready={!ed.sketch.active && ed.config.sketch.penDraws && (ed.sketch.penNear || ed.sketch.penSeen)}
    onpointerdowncapture={pointerDown}
    onmousedown={(e) => ed.mouse.mouseDown(e)}
    oncontextmenu={(e) => ed.menus.openPageMenu(e)}
    onscroll={() => ed.pageLayout.scrolled()}
    ondragover={(e) => e.dataTransfer?.types.includes('Files') && e.preventDefault()}
    ondrop={(e) => ed.clipboard.dropFiles(e)}
  >
    <!-- (room to scroll on past what's drawn, a screen below the lowest of it, and below the text once a pen's been used: to draw on under it) -->
    <div
      class="page"
      class:focusing={ed.focus && ed.config.ui.focusFade && !ed.paper.printing}
      class:roomy={ed.sketch.penSeen && !ed.paper.printing}
      class:paged={!!geo}
      class:cols={sheeted && (geo?.columns ?? 1) > 1}
      class:indent={ed.config.page.indent}
      class:ay={ed.config.cites === 'author-year'}
      style={pageStyle?.style}
      style:min-height={minHeight}
      bind:this={page}
    >
      {#if geo && sheeted}
        <!-- the sheets, and each one's header and footer -->
        {#each { length: ed.sheets.count } as _, k (k)}
          <div class="sheet-bg" style="top: {k * ed.sheets.pitch}px; height: {geo.h}px"></div>
        {/each}
        {#each ed.sheets.heads as hd, k (k)}
          {#if hd.header.some(Boolean)}<div class="pagehead" data-head={k} style="top: {k * ed.sheets.pitch + geo.top / 2}px; left: {geo.left}px; width: {geo.textW}px">{#each hd.header as t, i (i)}<span>{t}</span>{/each}</div>{/if}
          {#if hd.footer.some(Boolean)}<div class="pagehead foot" data-foot={k} style="top: {k * ed.sheets.pitch + geo.h - geo.bottom / 2}px; left: {geo.left}px; width: {geo.textW}px">{#each hd.footer as t, i (i)}<span>{t}</span>{/each}</div>{/if}
        {/each}
      {:else if geo}
        <!-- one long page: where each page starts -->
        {#each ed.sheets.breaks as y, k (k)}
          <div class="pageline" style="top: {y}px" data-page={k + 2}></div>
        {/each}
      {/if}
      <MarkLayer {ed} under />
      {#if ed.mathFrame}
        {@const r = ed.mathFrame}
        <div class="mathframe" style="transform: translate({r.x}px, {r.y}px); width: {r.w}px; height: {r.h}px;"></div>
      {/if}
      {#each ed.selRects as r, i (i)}
        <div class="selrect" style="transform: translate({r.x}px, {r.y}px); width: {r.w}px; height: {r.h}px;"></div>
      {/each}
      {#each ed.findRects as f, i (i)}
        <div class="findhit" class:cur={f.cur} style="transform: translate({f.r.x - 1}px, {f.r.y}px); width: {f.r.w + 2}px; height: {f.r.h}px;"></div>
      {/each}
      <!-- (only a table row reads its table, only a numbered heading its number and only a
           numbered item its label: what's worked out from every block is read by few, as a line
           put in changes every block after it and wakes all that read it) -->
      {#each ed.doc.blocks as blk, b (blk.id)}
        {@const row = blk.kind === 'tr' ? tableRows.get(b) : undefined}
        {#if b === 0 && detailsAt === 'before'}{@render details()}{/if}
        {#if ed.sheets.push[blk.id]}<div class="push" style:height="{ed.sheets.push[blk.id]}px"></div>{/if}
        <div
          class="block {blk.kind}"
          class:tr={!!row}
          class:thead={row?.role === 'head'}
          class:tlast={row?.last}
          class:current={ed.b === b}
          class:cfirst={codeTop(b)}
          class:clast={codeBottom(b)}
          class:veiled={veiled(b)}
          class:empty={!blk.items.length}
          class:rule={ruleBlock(blk)}
          class:pagebreak={pageBreakBlock(blk)}
          class:refdef={refDefBlock(blk)}
          class:task={blk.kind === 'li' && blk.check !== undefined}
          class:more={itemAt(ed.doc.blocks, b) !== b}
          class:done={blk.more ? ticked(ed.doc.blocks[itemAt(ed.doc.blocks, b)]) : ticked(blk)}
          class:boxed={!!blk.box}
          class:bfirst={ed.boxStarts(b)}
          class:blast={ed.boxEnds(b)}
          class:folded={ed.sections.folded[b]}
          data-box={blk.box?.k}
          class:hang={reveal?.b === b && !!reveal.hang}
          data-nx={isFigure(blk.kind) ? undefined : blk.id}
          data-bid={blk.id}
          data-depth={blk.indent || undefined}
          data-n={blk.kind === 'ol' ? listNums[b] : undefined}
          data-lang={blk.kind === 'fence' ? blk.lang : undefined}
          style:--indent={blk.indent || undefined}
          style:--hang={reveal?.b === b && reveal.hang ? reveal.hang : undefined}
          class:title={b === 0 && titled}
          data-align={blk.align && blk.kind !== 'tr' ? blk.align : undefined}
          data-float={blk.kind === 'img' ? blk.float : undefined}
          data-before={blk.before}
          data-after={blk.after}
          style:--before={blk.before}
          style:--after={blk.after}
          style:text-align={blk.align && blk.kind !== 'tr' ? blk.align : undefined}
          style:translate={ed.formatting.shift[blk.id] ? `${ed.formatting.shift[blk.id]}px 0` : undefined}
          style:transform={ed.sheets.transformOf(blk.id)}
        >
          <!-- (no whitespace between these: in the pre-wrap text it would show) -->
          {#if row}{@const cells = cellSpans(blk.items)}{#each cells as [s, e], c (c)}<span class="td" class:csel={selectedCell(b, c)} data-c={c} style:text-align={row.aligns[c] ?? undefined}>{@render cellWall(blk.items[s - 1])}{#each blk.items.slice(s, e) as it, k (it.id)}{@render item(blk, b, it, s + k)}{/each}{#if c === cells.length - 1}{@render cellWall(blk.items[e])}<span class="eol" data-eol={blk.id}>&#8203;</span>{/if}</span>{/each}{:else}{@render blockHead(blk, b)}{@const sec = blk.kind === 'h1' || blk.kind === 'h2' || blk.kind === 'h3' ? secnums.get(blk.id) : undefined}{#if sec}{#each blk.items as it, o (it.id)}{@render item(blk, b, it, o)}{#if sec.at === o}<span class="secnum">{sec.n}</span>{/if}{/each}{:else}{#each blk.items as it, o (it.id)}{@render item(blk, b, it, o)}{/each}{/if}<span class="eol" data-eol={blk.id}>&#8203;</span>{#if contentsBlock(blk)}{@render contents(b)}{/if}{#if blk.box?.k === 'proof' && ed.boxEnds(b)}<span class="qed">∎</span>{/if}{#if blk.fold && ed.sections.foldedCount(b)}<span class="foldinfo">⋯ {ed.sections.foldedCount(b)} {ed.sections.foldedCount(b) === 1 ? 'line' : 'lines'}</span>{/if}{/if}
        </div>
        {#if b === 0 && detailsAt === 'after'}{@render details()}{/if}
      {/each}

      <MarkLayer {ed} />
      <ArrowLayer {ed} />
      <LabelLayer {ed} />
      <DrawingBar {ed} />
      <NoteInk {ed} />
      {#if ed.sketch.active && ed.pointer !== 'mouse' && ed.sketch.sel.length && ed.sketch.selBox && !ed.sketch.editing && !ed.ring.menu}
        <!-- a pen's or finger's way to what can be done to the selection: the ring, from beside it -->
        {@const b = ed.sketch.pageBox(ed.sketch.selBox)}
        <button
          class="selmore"
          style="left: {b.x + b.w + 6}px; top: {b.y - 34}px"
          aria-label="more actions"
          onpointerdown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            // (the pen's side button: its right-click, when it's let go, is no menu)
            if (e.pointerType === 'pen' && (e.button === 2 || (e.buttons & 2) !== 0)) ed.sketch.barrelPressed();
            // (this press opened it: slid to an item, the side button held or not, and let go there, it chooses it)
            ed.ring.open(r.left + r.width / 2, r.top + r.height / 2, e.pointerId);
            ed.touch();
          }}>⋯</button>
      {/if}
      {#if ed.sketch.editing && !ed.graphEd.id}
        <!-- (one per shape: going on to the next box is a new editor) -->
        {#key ed.sketch.editing}
          <LabelEditor {ed} />
        {/key}
      {/if}

      {#if ed.caret && ed.mode !== 'sketch' && !ed.graphEd.id}
        <div
          class="caret {ed.caret.shape}"
          class:resting={caretResting && ed.config.ui.caretBlink}
          class:over={ed.noteEd.note?.shape}
          style="transform: translate({ed.caret.r.x}px, {ed.caret.r.y}px); width: {ed.caret.r.w}px; height: {ed.caret.r.h}px;"
        ></div>
      {/if}

      {#if ed.pickRects.from}
        {@const r = ed.pickRects.from}
        <div class="pick from" style="transform: translate({r.x - 3}px, {r.y - 3}px); width: {r.w + 6}px; height: {r.h + 6}px;"></div>
      {/if}
      {#if ed.pickRects.cur}
        {@const r = ed.pickRects.cur}
        <div class="pick cur" style="transform: translate({r.x - 3}px, {r.y - 3}px); width: {r.w + 6}px; height: {r.h + 6}px;"></div>
      {/if}

      {#if ed.hints}
        {#each ed.hints.list as h (h.label)}
          {#if h.label.startsWith(ed.hints.typed)}
            <div class="hint" style="left: {h.rect.x - 4}px; top: {h.rect.y - 12}px;" transition:scale={{ duration: 140, start: 0.4, easing: backOut }}>
              <span class="typed">{ed.hints.typed}</span>{h.label.slice(ed.hints.typed.length)}
            </div>
          {/if}
        {/each}
      {/if}

      {#if !ed.graphEd.id}{@render paletteBox_()}{/if}
    </div>
  </div>

  <!-- what an undo or redo just did, when it may not show on the page -->
  {#if ed.undoNote}
    <div class="undonote-at">
      {#key ed.undoNote.n}
        <div class="undonote" role="status" in:fly={{ y: 6, duration: 160 }} out:fade={{ duration: 150 }}>
          <span class="did">{ed.undoNote.redo ? '↷ redone' : '↶ undone'}</span>
          <span class="what">{ed.undoNote.text}</span>
          <span class="back">{ed.undoNote.redo ? 'ctrl+z undo' : 'ctrl+y redo'}</span>
        </div>
      {/key}
    </div>
  {/if}

</div>

<style>
  .pane-note {
    container: pane / inline-size;
    position: relative;
    flex: 1;
    min-width: 0;
    /* (no taller than its pane: the page scrolls inside it) */
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg);
    color: var(--fg);
  }
  .scroller {
    flex: 1;
    min-width: 0;
    min-height: 0;
    cursor: text;
    overflow-y: auto;
    overflow-x: hidden;
    /* (its width, to the page's insides: how far a heading's #s can hang out) */
    container-type: inline-size;
  }
  /* the outline open in a wide pane: the page beside it, not under it */
  @container pane (min-width: 980px) {
    .scroller.outlined {
      padding-left: 256px;
    }
  }
  .page {
    position: relative;
    max-width: calc(var(--page-width, 820px) * var(--zoom, 1));
    margin: 0 auto;
    padding: 48px 32px 40vh;
    font-family: var(--prose);
    font-size: calc(var(--font-size, 16px) * var(--zoom, 1));
    line-height: var(--line-height, 2.1);
    /* own stacking context so highlights (z-index -1) sit behind the text, not behind the page */
    isolation: isolate;
  }
  .page.roomy {
    padding-bottom: 100vh;
  }
  .block {
    white-space: pre-wrap;
    word-wrap: break-word;
    min-height: calc(var(--line-height, 2.1) * 1em);
    position: relative;
    padding-left: 0;
    transition: background-color 200ms ease;
    /* off-screen blocks skip rendering (long notes: every character is an element);
       their last size is remembered so the page doesn't jump */
    content-visibility: auto;
    contain-intrinsic-size: auto calc(var(--line-height, 2.1) * 1em);
    /* (what's in the margin, as a heading's fold mark, must stay within this) */
    overflow-clip-margin: 40px;
  }
  .block::before {
    content: '';
    position: absolute;
    left: -18px;
    top: 0.55em;
    bottom: 0.55em;
    width: 2px;
    border-radius: 2px;
    background: var(--accent);
    opacity: 0;
    transform: scaleY(0.3);
    transition: opacity 180ms ease, transform 220ms cubic-bezier(0.2, 0.9, 0.3, 1.2);
  }
  .block.current::before {
    opacity: 0.55;
    transform: scaleY(1);
  }
  /* (a heading with a fold mark: the mark shows where the caret is, in the bar's place) */
  .block.current:has(> .foldbtn)::before {
    opacity: 0;
  }
  .block.h1 {
    font-family: var(--heading-font, var(--mono));
    font-size: 1.7em;
    font-weight: 700;
    line-height: 1.6;
    margin-top: 0.4em;
    color: var(--heading);
  }
  .block.h1::after {
    content: '';
    display: block;
    height: 1px;
    background: linear-gradient(90deg, var(--border), transparent);
  }
  .block.h2 {
    font-family: var(--heading-font, var(--mono));
    font-size: 1.25em;
    font-weight: 600;
    margin-top: 0.6em;
    color: var(--heading);
  }
  .block.h3 {
    font-family: var(--heading-font, var(--mono));
    font-size: 1.05em;
    font-weight: 600;
    color: var(--heading);
  }
  .block.h1::before, .block.h2::before, .block.h3::before { top: 0.4em; bottom: 0.4em; }
  .block.li,
  .block.ol {
    padding-left: calc(var(--bx, 0px) + 1.4em + var(--indent, 0) * 1.4em);
  }
  /* (a display formula in an item: as much room at its right as the marker takes, so it's centred on the page) */
  .block:is(.li, .ol) :global(.math.display) {
    padding-right: calc(2px + 1.4em + var(--indent, 0) * 1.4em);
  }
  /* markers: the text's own size and line height (so they sit on its line), drawn smaller */
  .block.li::after {
    content: '▸';
    position: absolute;
    left: calc(var(--bx, 0px) + 0.2em + var(--indent, 0) * 1.4em);
    top: 0;
    color: var(--accent);
    transform: scale(0.85);
  }
  .block.li[data-depth='1']::after,
  .block.li[data-depth='3']::after {
    content: '◦';
  }
  .block.li[data-depth='2']::after,
  .block.li[data-depth='4']::after {
    content: '▹';
  }
  /* numbered: the number (counted in Editor: listNums), right-aligned against the text */
  .block.ol::after {
    content: attr(data-n);
    position: absolute;
    /* (its right edge where the text starts: a long one, (viii), reaches further left) */
    right: calc(100% - var(--bx, 0px) - var(--indent, 0) * 1.4em - 1.2em);
    top: 0;
    white-space: nowrap;
    font-family: var(--mono);
    color: var(--accent);
    transform: scale(0.82);
    transform-origin: right center;
  }
  /* a list item with a box to tick: the box where the bullet would be; ticked, the text done */
  .block.li.task::after,
  /* (a line going on in the item above: no marker) */
  .block.li.more::after {
    content: none;
  }
  .tick {
    position: absolute;
    left: calc(var(--bx, 0px) + 0.15em + var(--indent, 0) * 1.4em);
    top: calc(1.05em - 0.5em);
    width: 0.92em;
    height: 0.92em;
    box-sizing: border-box;
    border: 1.5px solid var(--accent);
    border-radius: 3px;
    cursor: pointer;
    transition: background-color 120ms ease;
  }
  .tick:hover {
    background: var(--sel-bg);
  }
  .tick.on {
    background: var(--accent);
  }
  .tick.on::after {
    content: '';
    position: absolute;
    left: 0.27em;
    top: 0.08em;
    width: 0.22em;
    height: 0.46em;
    border: solid var(--bg);
    border-width: 0 2px 2px 0;
    transform: rotate(45deg);
  }
  .block.done .ch:not(.mk) {
    color: var(--muted);
    text-decoration: line-through;
    text-decoration-color: color-mix(in srgb, var(--muted) 60%, transparent);
  }
  /* a box: a theorem, a definition, a proof, a quote… its blocks on one tinted band with a
     line down its left, its name before its first line (and a proof's ∎ after its last) */
  .block.boxed {
    --bx: 14px;
    --box-c: var(--accent);
    /* (the same at both sides: a display formula in it is in the middle of the page) */
    padding-left: var(--bx);
    padding-right: var(--bx);
    background: color-mix(in srgb, var(--box-c) 6%, transparent);
    box-shadow: inset 2px 0 0 var(--box-c);
  }
  /* (a list in a box: its own room for its markers, past the box's line) */
  .block.boxed.li,
  .block.boxed.ol {
    padding-left: calc(var(--bx) + 1.4em + var(--indent, 0) * 1.4em);
  }
  .block.boxed[data-box='definition'] {
    --box-c: var(--ink-green);
  }
  .block.boxed[data-box='example'] {
    --box-c: var(--ink-blue);
  }
  .block.boxed[data-box='problem'],
  .block.boxed[data-box='exercise'] {
    --box-c: var(--ink-purple);
  }
  .block.boxed[data-box='remark'],
  .block.boxed[data-box='proof'],
  .block.boxed[data-box='quote'] {
    --box-c: var(--muted);
    background: none;
  }
  .block.boxed[data-box='quote'] {
    color: color-mix(in srgb, var(--fg) 78%, var(--muted));
    font-style: italic;
  }
  .block.boxed.bfirst {
    margin-top: 0.45em;
    border-top-right-radius: 4px;
  }
  .block.boxed.blast {
    margin-bottom: 0.45em;
    border-bottom-right-radius: 4px;
  }
  .boxhead {
    margin-right: 0.55em;
    font-family: var(--mono);
    font-size: 0.86em;
    font-weight: 700;
    letter-spacing: 0.01em;
    color: var(--box-c);
    user-select: none;
  }
  /* an abstract: set in from both sides, a little smaller, no band */
  .block.boxed[data-box='abstract'] {
    --box-c: var(--muted);
    background: none;
    box-shadow: none;
    padding-left: 2em;
    padding-right: 2em;
    font-size: 0.94em;
  }
  :global(html.nx-print) .block.boxed[data-box='abstract'] {
    background: none;
  }
  .block.boxed[data-box='proof'] .boxhead,
  .block.boxed[data-box='remark'] .boxhead {
    font-weight: 600;
    font-style: italic;
  }
  /* a numbered heading's number: before its words, quieter than them */
  .secnum {
    margin-right: 0.6em;
    color: var(--muted);
    font-weight: 600;
    user-select: none;
  }
  .qed {
    float: right;
    color: var(--muted);
    user-select: none;
  }
  /* a heading's fold mark, in the margin: shown on hover, always when folded. As tall as the
     heading's first line (its line height, in the heading's own size) so the mark sits in its
     middle at every level, and wide enough to hit; only the mark itself is drawn small. (Inside
     the block's overflow-clip-margin: past it, the mark can't be seen or clicked.) */
  .foldbtn {
    position: absolute;
    /* (in a narrow window, no further out than its edge) */
    left: max(-40px, (100% - 100cqw) / 2);
    top: 0;
    width: 24px;
    height: 1lh;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--muted);
    cursor: pointer;
    opacity: 0;
    transition: opacity 140ms ease;
    user-select: none;
  }
  /* the caret on the heading: its #s hang where the mark was, so it goes to their left, the
     clip margin reaching it there (a length: one in ch isn't taken). In a window too narrow for
     both, the #s don't hang (see .block.hang) and it stays where it was. */
  .block.hang > .foldbtn {
    left: clamp(calc(var(--hang) * -1ch - 28px), calc(max(-40px, (100% - 100cqw) / 2) - var(--room)), max(-40px, (100% - 100cqw) / 2));
    z-index: 1;
    /* (not the heading's indent, which would move the mark out of its box) */
    text-indent: 0;
  }
  .block.hang:has(> .foldbtn) {
    overflow-clip-margin: 120px;
  }
  .foldbtn::after {
    content: '▾';
    font-size: max(0.7em, 13px);
    line-height: 1;
  }
  .foldbtn.folded::after {
    content: '▸';
  }
  .block:hover > .foldbtn,
  .block.current > .foldbtn,
  .foldbtn.folded {
    opacity: 1;
  }
  .foldbtn:hover {
    color: var(--accent);
  }
  .foldinfo {
    margin-left: 0.7em;
    padding: 0 0.45em;
    font-family: var(--mono);
    font-size: 0.55em;
    font-weight: 400;
    vertical-align: middle;
    color: var(--muted);
    border: 1px solid var(--border);
    border-radius: 3px;
    user-select: none;
  }
  /* what a folded heading hides */
  .block.folded {
    display: none;
  }
  /* the touch keyboard's field: there, but not to be seen (big enough text for no zooming in) */
  .kbd-sink {
    position: fixed;
    z-index: -1;
    width: 2px;
    height: 2px;
    padding: 0;
    border: 0;
    margin: 0;
    opacity: 0;
    resize: none;
    overflow: hidden;
    font-size: 16px;
    caret-color: transparent;
    pointer-events: none;
  }
  /* beside a selection, for a pen or finger: the ring of what can be done to it */
  .selmore {
    position: absolute;
    z-index: 8;
    width: 32px;
    height: 32px;
    padding: 0;
    border-radius: 50%;
    border: 1px solid var(--accent);
    background: var(--panel);
    color: var(--accent);
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
    touch-action: none;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.3);
  }
  /* the text selection, drawn behind the text (see Editor.selectionRects) */
  .selrect {
    position: absolute;
    left: 0;
    top: 0;
    z-index: -1;
    background: var(--text-sel);
    border-radius: 2px;
    pointer-events: none;
  }
  /* the formula being edited (drawn here rather than on the formula: its own box is
     only as tall as the line, not its fractions and limits) */
  .mathframe {
    position: absolute;
    left: 0;
    top: 0;
    z-index: -1;
    background: var(--math-edit-bg);
    box-shadow: 0 0 0 1px var(--math-edit-ring);
    border-radius: 4px;
    pointer-events: none;
  }
  /* no transition: makeRoom measures these right after they change */
  .nx-sp {
    display: inline;
    line-height: 0;
  }
  .eol {
    display: inline-block;
    width: 0;
  }
  /* find matches, behind the text (the current one stronger) */
  .findhit {
    position: absolute;
    left: 0;
    top: 0;
    z-index: -1;
    border-radius: 2px;
    background: color-mix(in srgb, var(--ink-purple, var(--accent)) 22%, transparent);
    pointer-events: none;
  }
  .findhit.cur {
    background: color-mix(in srgb, var(--ink-purple, var(--accent)) 45%, transparent);
    box-shadow: 0 0 0 1px var(--ink-purple, var(--accent));
  }
  .ch.b {
    font-weight: 700;
  }
  .ch.i {
    font-style: italic;
  }
  .ch.s {
    text-decoration: line-through;
    text-decoration-color: color-mix(in srgb, var(--fg) 70%, transparent);
  }
  /* ++underlined++ (with a strike or a link's line, both) */
  .ch.u {
    text-decoration-line: underline;
    text-underline-offset: 0.15em;
  }
  .ch.u.s {
    text-decoration-line: underline line-through;
  }
  /* ^superscript^ and ~subscript~: smaller, raised or lowered */
  .ch.sup,
  .ch.sub {
    font-size: 0.75em;
    line-height: 0;
  }
  .ch.sup {
    vertical-align: super;
  }
  .ch.sub {
    vertical-align: sub;
  }
  /* coloured text: the theme's inks, as drawings have */
  .ch.k-red { color: var(--ink-red); }
  .ch.k-green { color: var(--ink-green); }
  .ch.k-blue { color: var(--ink-blue); }
  .ch.k-purple { color: var(--ink-purple); }
  /* ==highlighted==: a marker pen's colour behind the text (see-through, so a selection shows) */
  .ch.hl {
    background: color-mix(in srgb, var(--arrow) 30%, transparent);
    padding: 0.12em 0;
  }
  /* a link's text: the accent, underlined (ctrl+click follows it) */
  .ch.ln {
    color: var(--link, var(--accent));
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, var(--link, var(--accent)) 45%, transparent);
    text-underline-offset: 0.18em;
    cursor: pointer;
  }
  .ch.ln.s {
    text-decoration: underline line-through;
  }
  /* a footnote's label ([^1]): raised and small, in the accent */
  .ch.fn {
    vertical-align: super;
    font-size: 0.7em;
    line-height: 0;
    color: var(--accent);
    cursor: pointer;
  }
  /* a citation ([@rudin]): its first bracket draws its number, [1], the rest hidden; all of
     it shows while the caret is in it */
  .ch.mk.cn:not(:global(.show)) {
    display: inline;
    font-size: 0;
  }
  .page.ay .ch.mk.cn:not(:global(.show))::after {
    content: '(' attr(data-n) ')';
  }
  .ch.mk.cn:not(:global(.show))::after {
    content: '[' attr(data-n) ']';
    font-size: calc(var(--font-size, 16px) * var(--zoom, 1));
    color: var(--accent);
    cursor: pointer;
  }
  /* where a footnote or a source is written out ([^1]: …, [@rudin]: …): smaller, quieter */
  .block.refdef {
    font-size: 0.88em;
    color: color-mix(in srgb, var(--fg) 80%, var(--muted));
  }
  /* inline code: a tinted run in the mono font (see-through, so selections show under it) */
  .ch.c {
    font-family: var(--mono);
    font-size: 0.88em;
    /* code shows what was typed: -> stays two characters */
    font-variant-ligatures: none;
    color: var(--code-fg, var(--fg));
    background: color-mix(in srgb, var(--fg) 9%, transparent);
    padding: 0.12em 0;
  }
  .ch.c.cs {
    padding-left: 0.3em;
    border-radius: 3px 0 0 3px;
  }
  .ch.c.ce {
    padding-right: 0.3em;
    border-radius: 0 3px 3px 0;
  }
  .ch.c.cs.ce {
    border-radius: 3px;
  }
  /* an image, centred, its caption under it */
  .block.img,
  .block.diagram {
    text-align: center;
    padding: 0.5em 0 0.3em;
    font-size: 0.9em;
    color: var(--muted);
    contain-intrinsic-size: auto 200px;
  }
  .figure {
    white-space: normal;
    position: relative;
    width: fit-content;
    max-width: 100%;
    margin: 0 auto 0.2em;
    line-height: 0;
  }
  .figure img {
    display: block;
    max-width: 100%;
    height: auto;
    border-radius: 4px;
    outline: 2px solid transparent;
    outline-offset: 3px;
    transition: outline-color 120ms ease;
  }
  /* a paragraph indented (Tab, or the format menu): a step at a time, past a box's line */
  .block.p[data-depth] {
    padding-left: calc(var(--bx, 0px) + var(--indent, 0) * 2em);
  }
  /* room above and below a paragraph, in its lines, in place of its kind's own (padding, which
     stays where it is on paper, as margins at a page break don't) */
  .page .block.block[data-before] {
    padding-top: calc(var(--before) * 1lh);
  }
  .page .block.block[data-after] {
    padding-bottom: calc(var(--after) * 1lh);
  }
  /* an image in a line of text: the text's height, sitting on its line */
  .iimg {
    height: 1.2em;
    width: auto;
    vertical-align: -0.25em;
    border-radius: 2px;
  }
  /* an image the text after it wraps round, at the left or the right (at most half the page
     wide); the blocks after it drawn whole (an off-screen block that skips drawing makes a box
     of its own, which can't wrap round anything), and a heading starts below it */
  .block.img[data-float] {
    width: fit-content;
    max-width: 50%;
    padding-top: 0.2em;
    padding-bottom: 0.4em;
  }
  .block.img[data-float='left'] {
    float: left;
    padding-right: 1.2em;
  }
  .block.img[data-float='right'] {
    float: right;
    padding-left: 1.2em;
  }
  .block.img[data-float] + .block,
  .block.img[data-float] + .block + .block,
  .block.img[data-float] + .block + .block + .block {
    content-visibility: visible;
  }
  .block.h1,
  .block.h2,
  .block.h3 {
    clear: both;
  }
  /* an image or a diagram placed at the left or right (its caption with it) */
  .block[data-align='left'] > .figure {
    margin-left: 0;
    margin-right: auto;
  }
  .block[data-align='right'] > .figure {
    margin-left: auto;
    margin-right: 0;
  }
  .block.img.current .figure img {
    outline-color: color-mix(in srgb, var(--accent) 70%, transparent);
  }
  .grip {
    touch-action: none;
    position: absolute;
    right: -7px;
    bottom: -7px;
    width: 11px;
    height: 11px;
    border-radius: 3px;
    background: var(--accent);
    border: 2px solid var(--bg);
    cursor: nwse-resize;
    opacity: 0;
    transition: opacity 120ms ease;
  }
  .figure:hover .grip,
  .block.img.current .grip {
    opacity: 1;
  }
  /* a diagram: its canvas the page's width (or less), a faint frame where the caret is and
     dots to draw on while drawing in it */
  .figure.diagram {
    width: 100%;
    display: flex;
    justify-content: center;
  }
  .canvas {
    display: block;
    height: auto;
    overflow: hidden;
    border-radius: 6px;
    outline: 1px solid transparent;
    outline-offset: 2px;
    transition: outline-color 120ms ease, background-color 120ms ease;
  }
  .figure.diagram:hover .canvas,
  .block.diagram.current .canvas {
    outline-color: var(--border);
  }
  .figure.diagram.on .canvas {
    outline: 1px dashed color-mix(in srgb, var(--accent) 60%, transparent);
    background-image: radial-gradient(circle, color-mix(in srgb, var(--muted) 40%, transparent) 0.8px, transparent 1.2px);
    background-size: 16px 16px;
    cursor: crosshair;
    touch-action: none;
  }
  .figure.diagram.on .canvas.tool-select {
    cursor: default;
  }
  .dhint {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-family: var(--mono);
    font-size: 12px;
    line-height: 1.4;
    color: var(--muted);
    pointer-events: none;
  }
  .dgrip {
    position: absolute;
    left: 50%;
    bottom: -6px;
    width: 36px;
    height: 7px;
    transform: translateX(-50%);
    border-radius: 4px;
    background: var(--accent);
    border: 2px solid var(--bg);
    cursor: ns-resize;
    touch-action: none;
    opacity: 0;
    transition: opacity 120ms ease;
  }
  .figure.diagram:hover .dgrip,
  .figure.diagram.on .dgrip {
    opacity: 1;
  }
  /* a pen near the screen: the page doesn't pan under it (a finger scrolls it, see Sketcher) */
  .scroller.pen-ready {
    touch-action: none;
  }
  /* the caption, when there's none yet and the caret is on it */
  .block.diagram.empty.current .eol::after,
  .block.img.empty.current .eol::after {
    content: 'caption';
    position: absolute;
    transform: translateX(-50%);
    opacity: 0.5;
    pointer-events: none;
  }
  /* markdown's markers (** ` # …): quiet, and only where the caret is (see Editor.reveal) */
  .ch.mk {
    color: var(--muted);
    opacity: 0.8;
  }
  /* focus mode: the paragraph being typed in, the rest faded */
  .page.focusing .block {
    transition: opacity 0.25s;
  }
  .page.focusing .block:not(.current) {
    opacity: 0.3;
  }
  /* a horizontal line (--- alone on a line): its dashes hidden but where the caret is */
  .block.rule::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    top: 50%;
    border-top: 1px solid var(--border);
    pointer-events: none;
  }
  .block.rule.current::after {
    left: 3.5em;
    opacity: 0.6;
  }
  /* a page break (\newpage alone on a line): a dashed line saying so, its text where the caret is */
  /* (the line and its words both in ::after: ::before is the current line's mark) */
  .block.pagebreak::after {
    content: 'page break';
    position: absolute;
    left: 0;
    right: 0;
    top: 50%;
    transform: translateY(-50%);
    text-align: right;
    font-family: var(--mono);
    font-size: 0.75em;
    line-height: 1;
    color: var(--muted);
    background: repeating-linear-gradient(90deg, var(--border) 0 4px, transparent 4px 8px) left center / calc(100% - 9em) 1px no-repeat;
    pointer-events: none;
  }
  .block.pagebreak.current::after {
    left: 9em;
    opacity: 0.6;
  }
  /* a figure's number, before its caption */
  .fignum {
    margin-right: 0.5em;
    font-weight: 600;
    user-select: none;
  }
  /* a table of contents: its headings indented by level, a dotted line to each page number */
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
  /* (on paper the next page is the break: nothing of it drawn) */
  :global(html.nx-print) .block.pagebreak {
    visibility: hidden;
  }
  .ch.mk:not(:global(.show)) {
    display: none;
  }
  /* (a code span's backticks sit outside its box) */
  .ch.c.mk {
    background: none;
    padding: 0;
  }
  /* a heading's #s hang in the margin, the heading where it always is, when the margin has room
     for them and the fold mark left of them. In a narrower window they don't hang: the heading
     makes room for them while they show, and nothing overlaps. (`--room`: that room, much
     magnified, so it picks one or the other: positive, the #s hang; negative, they don't.) */
  .block.hang {
    --room: calc(((100cqw - 100%) / 2 - var(--hang) * 1ch - 32px) * 1000);
    text-indent: clamp(calc(var(--hang) * -1ch), calc(var(--hang) * -1ch - var(--room)), 0px);
  }
  .block.hang::before {
    opacity: 0;
  }
  /* a code block: its lines in the mono font on one tinted box, fences included */
  .block.code,
  .block.fence {
    font-family: var(--mono);
    font-size: 0.88em;
    font-variant-ligatures: none;
    /* whole pixels: a fraction leaves a seam between the lines' backgrounds */
    line-height: round(1.6em, 1px);
    min-height: round(1.6em, 1px);
    contain-intrinsic-size: auto 1.6em;
    padding: 0 1em;
    background: color-mix(in srgb, var(--fg) 6%, transparent);
    tab-size: 2;
  }
  .block.fence .ch {
    color: var(--muted);
  }
  /* a fence of a block the caret isn't in: an empty line of the box (nothing moves when it shows) */
  .block.fence.veiled .ch {
    visibility: hidden;
  }
  .block.fence.veiled[data-lang]::after {
    content: attr(data-lang);
    position: absolute;
    right: 0.8em;
    top: 0.15em;
    font-size: 0.8em;
    color: var(--muted);
  }
  .block.cfirst {
    padding-top: 0.3em;
    margin-top: 0.3em;
    border-radius: 5px 5px 0 0;
  }
  .block.clast {
    padding-bottom: 0.3em;
    margin-bottom: 0.3em;
    border-radius: 0 0 5px 5px;
  }
  .block.cfirst.clast {
    border-radius: 5px;
  }
  .block.code::before,
  .block.fence::before {
    left: -18px;
    top: 0.3em;
    bottom: 0.3em;
  }
  /* after a display formula it would get a line of its own: an empty line under every one */
  :global(.block .math.display + .eol) {
    position: absolute;
  }

  .caret {
    position: absolute;
    z-index: 3; /* over notes too: one may be being typed */
    left: 0;
    top: 0;
    pointer-events: none;
    /* (its size changes at once: a transition of it lays the page out again on every frame) */
    transition:
      transform 90ms cubic-bezier(0.2, 0.8, 0.2, 1),
      background-color 150ms ease;
    border-radius: 1px;
    z-index: 3;
  }
  .caret.bar {
    background: var(--caret);
  }
  .caret.math {
    background: var(--accent);
  }
  /* in a label being typed in a diagram, over the label */
  .caret.over {
    z-index: 10;
  }
  .caret.resting {
    animation: blink 1.1s steps(1) infinite;
  }
  @keyframes blink {
    50% {
      opacity: 0;
    }
  }

  .pick {
    position: absolute;
    left: 0;
    top: 0;
    border-radius: 5px;
    pointer-events: none;
    transition:
      transform 140ms cubic-bezier(0.2, 0.9, 0.3, 1.15),
      width 140ms cubic-bezier(0.2, 0.9, 0.3, 1.15),
      height 140ms cubic-bezier(0.2, 0.9, 0.3, 1.15);
  }
  .pick.cur {
    border: 1.5px solid var(--accent);
    background: var(--pick-bg);
    box-shadow: 0 0 0 4px var(--pick-glow);
  }
  .pick.from {
    border: 1.5px dashed var(--muted);
  }

  .hint {
    position: absolute;
    z-index: 5;
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 700;
    line-height: 1;
    padding: 2px 4px;
    border-radius: 3px;
    background: var(--hint-bg);
    color: var(--hint-fg);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .hint .typed {
    opacity: 0.45;
  }

  /* the page's origin, over a graph's window */
  .over-win {
    position: fixed;
    z-index: 37;
    width: 0;
    height: 0;
  }
  .palette {
    position: absolute;
    z-index: 6;
    /* (one width, whatever's listed: it doesn't jump about as you type) */
    width: min(380px, calc(100vw - 24px));
    font-family: var(--mono);
    font-size: 12.5px;
    line-height: 1.5;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 6px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.4);
    overflow: hidden;
  }
  .prompt {
    padding: 6px 10px;
    border-bottom: 1px solid var(--border);
    color: var(--fg);
  }
  .sigil {
    color: var(--accent);
    margin-right: 4px;
  }
  .blink {
    color: var(--accent);
    animation: blink 1s steps(1) infinite;
  }
  /* (the caret in what's typed takes no room: the letters don't move as it does) */
  .prompt .blink {
    display: inline-block;
    width: 0;
  }
  .prompt {
    cursor: text;
    user-select: none;
  }
  .qsel {
    background: var(--text-sel);
  }
  .opts {
    max-height: 264px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  /* a thin thumb, no track; brighter under the mouse */
  .opts::-webkit-scrollbar {
    width: 7px;
  }
  .opts::-webkit-scrollbar-track {
    background: transparent;
  }
  .opts::-webkit-scrollbar-thumb {
    background: var(--border);
    background-clip: padding-box;
    border: 2px solid transparent;
    border-radius: 4px;
  }
  .opts:hover::-webkit-scrollbar-thumb {
    background-color: var(--muted);
  }
  @supports (-moz-appearance: none) {
    .opts {
      scrollbar-width: thin;
      scrollbar-color: var(--border) transparent;
    }
  }
  .opt {
    display: flex;
    justify-content: space-between;
    gap: 24px;
    padding: 2px 10px;
    color: var(--muted);
    cursor: pointer;
    transition: background-color 80ms ease;
  }
  .prompt .what {
    color: var(--muted);
  }
  .opt .name {
    flex: none;
    white-space: nowrap;
    color: var(--fg);
  }
  /* what it does: on the one line, cut short (all of it on hover) */
  .opt .desc {
    min-width: 0;
    margin-left: auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* what a math command makes, typeset small at the end of its line */
  .opt .glyph {
    flex: none;
    width: 3.6em;
    margin-left: -12px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--fg);
    font-size: 12px;
  }
  .opt.sel {
    background: var(--sel-bg);
  }
  .opt.sel .name {
    color: var(--accent);
  }
  /* the letters typed */
  .opt .name .hit {
    color: var(--accent);
    font-weight: 700;
  }
  .opt.sel .name::before {
    content: '› ';
  }
  .opt .pen {
    color: var(--arrow);
    margin-right: 4px;
  }
  .opt.empty {
    font-style: italic;
  }
  /* (between what fits where the caret is and the rest) */
  .palette .rule {
    height: 1px;
    margin: 3px 0;
    background: var(--border);
  }
  /* ── a note on paper (see Sheets): the page as wide as the paper, its margins its padding ── */
  .scroller.paged,
  .scroller.endless {
    overflow-x: auto;
  }
  .scroller.sheeted {
    background: color-mix(in srgb, var(--fg) 7%, var(--bg));
  }
  .page.paged {
    box-sizing: border-box;
    max-width: none;
    margin: 24px auto 40vh;
  }
  /* (every block drawn: where each goes on its sheet is measured from them all) */
  .page.paged .block {
    content-visibility: visible;
  }
  /* (in columns: the one long column they're laid out in is moved onto the sheets; what's left
     of it below them isn't there) */
  .page.cols {
    overflow-y: clip;
    overflow-clip-margin: 400px;
  }
  /* (the title goes across the columns) */
  .page.cols > .block.title,
  .page.cols > .tdetails {
    width: var(--text-w);
  }
  .push {
    pointer-events: none;
  }
  /* margins don't add up with a spacer between blocks as they do without: padding instead
     (as on paper, see below) */
  .page.paged .block.h1 {
    margin-top: 0;
    padding-top: 0.4em;
  }
  .page.paged .block.h2 {
    margin-top: 0;
    padding-top: 0.6em;
  }
  .sheet-bg {
    position: absolute;
    left: 0;
    right: 0;
    z-index: -2;
    background: var(--bg);
    box-shadow: 0 0 0 1px var(--border), 0 2px 10px rgba(0, 0, 0, 0.18);
    pointer-events: none;
  }
  .page.cols .sheet-bg {
    right: auto;
    width: 100%;
  }
  .pagehead {
    position: absolute;
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    gap: 1em;
    transform: translateY(-50%);
    font-size: 0.8em;
    line-height: 1.4;
    color: var(--muted);
    white-space: nowrap;
    pointer-events: none;
  }
  .pagehead > span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pagehead > span:nth-child(2) {
    text-align: center;
  }
  .pagehead > span:nth-child(3) {
    text-align: right;
  }
  /* (one long page: its edges, faintly) */
  .scroller.paged:not(.sheeted) .page.paged {
    box-shadow: -1px 0 0 var(--border), 1px 0 0 var(--border);
  }
  :global(html.nx-print) .page.paged {
    box-shadow: none;
  }
  .pageline {
    position: absolute;
    left: 0;
    right: 0;
    height: 0;
    border-top: 1px dashed var(--border);
    pointer-events: none;
  }
  .pageline::after {
    content: 'page ' attr(data-page);
    position: absolute;
    right: 8px;
    top: 2px;
    font-family: var(--mono);
    font-size: 11px;
    line-height: 1;
    color: var(--muted);
  }
  :global(html.nx-print) .pageline {
    display: none;
  }
  /* the title block: the title centred, the details under it (or at the top left) */
  .block.h1.title {
    text-align: center;
  }
  .block.h1.title::after {
    display: none;
  }
  .tdetails {
    font-family: var(--prose);
    line-height: 1.6;
    padding-bottom: 1em;
    pointer-events: none;
  }
  .tdetails.center,
  .tdetails.page {
    text-align: center;
  }
  .tdetails.left {
    padding-bottom: 0.5em;
  }
  /* paragraphs after paragraphs start indented */
  .page.indent .block.p:not(.empty) + .block.p:not(.empty),
  .page.indent .block.p:not(.empty) + .push + .block.p:not(.empty) {
    text-indent: 1.5em;
  }
  /* laid out for paper (Editor.beginPrint): the page alone, nothing of the editing */
  :global(html.nx-print) .page {
    padding: 0;
    /* (at the paper's left margin, as the text is on screen: not centred, when narrower than the paper;
       in from it by what braces in the margin need: see Paper.beginPrint) */
    margin: 0 calc(-1 * var(--bleed, 0px)) 0 var(--bleed, 0px) !important;
    display: flow-root;
  }
  :global(html.nx-print) .block {
    content-visibility: visible;
  }
  /* everything where it ends up at once (notes glide to new places on screen), and no glow:
     a shadow on every letter turns a PDF into pictures */
  :global(html.nx-print *:not(.making, .making *)),
  :global(html.nx-print *:not(.making *)::before),
  :global(html.nx-print *:not(.making *)::after) {
    transition: none !important;
    animation: none !important;
    text-shadow: none !important;
  }
  /* margins at a page break are dropped in print, which would move the text from where it
     was measured: padding and borders instead, which stay */
  :global(html.nx-print) .block.h1 {
    margin-top: 0;
    padding-top: 0.4em;
  }
  :global(html.nx-print) .block.h2 {
    margin-top: 0;
    padding-top: 0.6em;
  }
  :global(html.nx-print) .block.cfirst {
    margin-top: 0;
    border-top: 0.3em solid transparent;
    background-clip: padding-box;
  }
  :global(html.nx-print) .block.clast {
    margin-bottom: 0;
    border-bottom: 0.3em solid transparent;
    background-clip: padding-box;
  }
  /* (and a display formula's margins would reach out through its block's, which the PDF's
     copy of the page, every box its height fixed, doesn't do: the text after it would rise) */
  :global(html.nx-print) .block :global(.math.display) {
    margin: 0;
    border-block: 0.4em solid transparent;
    background-clip: padding-box;
  }
  /* a box's line down its side as a background (an inset shadow, drawn into the PDF's
     pictures, can leave a hairline of it along the box's top edge) */
  :global(html.nx-print) .block.boxed {
    box-shadow: none;
    background:
      linear-gradient(var(--box-c), var(--box-c)) 0 0 / 2px 100% no-repeat,
      color-mix(in srgb, var(--box-c) 6%, transparent);
  }
  :global(html.nx-print) .block.boxed:is([data-box='remark'], [data-box='proof'], [data-box='quote']) {
    background: linear-gradient(var(--box-c), var(--box-c)) 0 0 / 2px 100% no-repeat;
  }
  :global(html.nx-print) .block::before,
  :global(html.nx-print) :is(.caret, .selrect, .findhit, .mathframe, .pick, .hint, .palette, .grip),
  :global(html.nx-print) .foldbtn,
  :global(html.nx-print) .foldinfo,
  :global(html.nx-print) .ch.mk:global(.show),
  :global(html.nx-print .handle),
  :global(html.nx-print .dbar),
  :global(html.nx-print .nx-caret) {
    display: none;
  }
  :global(html.nx-print .nx-active-row) {
    background: none;
  }
  /* (folded sections print: folding is how the note is looked at, not what's in it) */
  :global(html.nx-print) .block.folded {
    display: block;
  }
  :global(html.nx-print) .block.hang {
    text-indent: 0;
  }
  /* a table: its rows line up as a grid (consecutive table rows make one table); the walls
     between cells are borders, not characters to see or reach */
  .block.tr {
    display: table-row;
    content-visibility: visible;
  }
  /* (folded away as any line is; on paper, where everything shows, still a row) */
  .block.tr.folded {
    display: none;
  }
  :global(html.nx-print) .block.tr.folded {
    display: table-row;
  }
  .block.tr > .td {
    display: table-cell;
    padding: 0 0.7em;
    min-width: 3em;
    /* (each line once: a cell draws its right and bottom, the first column its left) */
    border-right: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
  }
  .block.tr > .td:first-child {
    border-left: 1px solid var(--border);
  }
  .block.tr.thead > .td {
    border-top: 1px solid var(--border);
    font-weight: 600;
    color: var(--heading);
    background: color-mix(in srgb, var(--fg) 4%, transparent);
  }
  .block.tr > .td.csel {
    background: var(--text-sel);
  }
  .ch.wall {
    display: inline-block;
    width: 0;
    overflow: hidden;
    color: transparent;
    vertical-align: top;
  }
  /* code blocks' colours, by kind of token (a theme can set --code-kw and the rest) */
  .ch[data-tk='kw'] { color: var(--code-kw, var(--ink-purple)); }
  .ch[data-tk='str'] { color: var(--code-str, var(--ink-green)); }
  .ch[data-tk='com'] { color: var(--code-com, var(--muted)); font-style: italic; }
  .ch[data-tk='num'] { color: var(--code-num, var(--arrow)); }
  .ch[data-tk='fn'] { color: var(--code-fn, var(--ink-blue)); }
  .ch[data-tk='type'] { color: var(--code-type, var(--accent)); }
  .ch[data-tk='op'] { color: var(--code-op, var(--fg)); }
  .ch[data-tk='pun'] { color: var(--code-pun, var(--muted)); }
  /* an undo's or a redo's note: in the middle at the bottom, over the page */
  /* (one cell: a note still fading out stays where it was, under the new one, not beside it) */
  /* (at the bottom of its pane) */
  .undonote-at {
    position: absolute;
    bottom: 12px;
    left: 0;
    right: 0;
    z-index: 21;
    display: grid;
    justify-items: center;
    pointer-events: none;
  }
  .undonote-at > :global(*) {
    grid-area: 1 / 1;
  }
  .undonote-at > :global(:not([inert])) {
    z-index: 1;
  }
  /* (set off from the page: tinted with the accent, an accent edge, the key that reverses it) */
  .undonote {
    display: flex;
    align-items: baseline;
    gap: 12px;
    max-width: min(80ch, 90vw);
    padding: 7px 14px 7px 11px;
    border: 1px solid color-mix(in srgb, var(--accent) 40%, var(--border));
    border-left: 3px solid var(--accent);
    border-radius: 4px;
    background: color-mix(in srgb, var(--accent) 12%, var(--panel));
    color: var(--fg);
    font-family: var(--mono);
    font-size: 12.5px;
    box-shadow: 0 10px 32px rgba(0, 0, 0, 0.45);
  }
  .undonote .did {
    color: var(--accent);
    font-weight: 700;
    font-size: 11px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .undonote .what {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .undonote .back {
    color: var(--muted);
    font-size: 11px;
    white-space: nowrap;
  }
  @media print {
    :global(html),
    :global(body) {
      height: auto;
      overflow: visible;
      print-color-adjust: exact;
      -webkit-print-color-adjust: exact;
    }
    .pane-note {
      display: block;
    }
    .scroller {
      overflow: visible;
    }
    .block {
      orphans: 1;
      widows: 1;
    }
  }
</style>
