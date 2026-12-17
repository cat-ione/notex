<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { scale, fade } from 'svelte/transition';
  import { backOut } from 'svelte/easing';
  import { type Editor, plainText } from '$lib/editor.svelte';
  import { diagramWords } from '$lib/editor/reader.svelte';
  import { isLink, shown } from '$lib/linked.svelte';
  import * as C from '$lib/config';
  import { contentsBlock, headingOf, linesBlock, pageBreakBlock, refDefBlock, ruleBlock } from '$lib/markdown';
  import MathView from './MathView.svelte';
  import ArrowLayer from './ArrowLayer.svelte';
  import MarkLayer from './MarkLayer.svelte';
  import SpellMarks from './SpellMarks.svelte';
  import { colourClass, highlightClass } from '$lib/textcolour';
  import LabelLayer from './LabelLayer.svelte';
  import DrawingMenu from './DrawingMenu.svelte';
  import ColourPicker from './ColourPicker.svelte';
  import AskField from './AskField.svelte';
  import Contents from './Contents.svelte';
  import DrawingBar from './DrawingBar.svelte';
  import TableBar from './TableBar.svelte';
  import FindBar from './FindBar.svelte';
  import Outline from './Outline.svelte';
  import SketchShapes from './SketchShapes.svelte';
  import NoteInk from './NoteInk.svelte';
  import SketchBar from './SketchBar.svelte';
  import LabelEditor from './LabelEditor.svelte';
  import RadialMenu from './RadialMenu.svelte';
  import UndoNotice from './UndoNotice.svelte';
  import CommandPalette from './CommandPalette.svelte';
  import GraphDial from './GraphDial.svelte';
  import PinnedBox from './PinnedBox.svelte';
  import { ANSWER_BOX, BOX_NAME, isFigure, itemAt, type Block, type Char, type Item } from '$lib/model';
  import { isTableCaption, listLabels, rowTags } from '$lib/numbering';
  import { highlight, preload, whenReady, type Tk } from '$lib/highlight';
  import { cellSpans, cellView, findTables, tableGrid, type Grid, type TableRow } from '$lib/tables';
  import { touchFirst } from '$lib/onboarding';

  // One pane's note (see App.svelte for the window round the panes): its page, what's drawn on
  // it and its menus. The pointer's gestures that start in it are its own; keys come from the
  // window (to the active pane: see App.svelte).
  let { ed }: { ed: Editor } = $props();
  let page: HTMLElement;
  /** The pane's element: its own look (its note's theme, text size, zoom) is set on it. */
  let root = $state<HTMLElement>(), scroller = $state<HTMLElement>();
  /** A gesture (a press, then moves, then letting go) started in this pane: the moves are its too. */
  let mine = false;
  const inPane = (e: Event) => mine || (e.target instanceof Node && root?.contains(e.target));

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
    if (!ed.config.ui.screenReader || !wantKeys() || !sink || ed.ws.keysTo !== ed) return;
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
  /**
   * A paragraph's items in runs: plain characters together, each drawn as a bare span with no
   * choice of its own to make (a choice, an {#if}, costs every character of a long note about a
   * kilobyte); the rest one at a time (a formula, an image in the text, a character with room
   * made after it for a drawing). `rev`: the block's ed.roomRev, read so the runs follow room
   * made or taken away.
   */
  type Run = { key: string; o: number; chars: Char[]; it?: undefined } | { key: string; o: number; it: Item; chars?: undefined };
  function runsOf(items: Item[], rev: number | undefined): Run[] {
    void rev;
    const room = ed.room, out: Run[] = [];
    let cur: Char[] | null = null;
    // Each run keyed so that a run split by room made in it leaves the ones after it as they are
    // (a formula after it isn't typeset again): one by itself by its id, characters by the one
    // before them, not their first (typing at the start of a line draws nothing afresh).
    let before = '';
    for (let o = 0; o < items.length; o++) {
      const it = items[o];
      if (it.t === 'c' && !it.src && !room[it.id]) {
        if (!cur) out.push({ key: `r${before}`, o, chars: (cur = []) });
        cur.push(it);
      } else {
        cur = null;
        out.push({ key: `i${it.id}`, o, it });
        before = String(it.id);
      }
    }
    return out;
  }
  /** A plain character's look: its class, its code token, what hovering it says, a citation's number. */
  const charView = (blk: Block, it: Char, o: number) => ({
    cls: chClass(blk.items, it, o),
    tk: blk.kind === 'code' ? codeTokens[blk.id]?.[o] : undefined,
    title: it.l && !it.m ? 'ctrl+click to open' : it.cn ? ed.cites.tip(blk.items, o) : it.fn ? 'ctrl+click: where it’s written out, and back' : undefined,
    n: it.cn ? ed.cites.label(blk.items, o) : undefined,
  });
  const chClass = (items: Item[], it: Char, o: number) => {
    let c = 'ch';
    if (it.m) c += ' mk';
    else {
      if (it.b) c += ' b';
      if (it.i) c += ' i';
      if (it.s) c += ' s';
      if (it.h) c += it.hk ? ` hl ${highlightClass(it.hk)}` : ' hl';
      if (it.l) c += ' ln';
      if (it.fn) c += ' fn';
      if (it.u) c += ' u';
      if (it.sup) c += ' sup';
      else if (it.sub) c += ' sub';
      if (it.bl) c += ' bl';
    }
    if (it.k) c += ` ${colourClass(it.k)}`;
    if (it.ff) c += ` ff-${it.ff}`;
    if (it.fz) c += ` fz-${it.fz}`;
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
    // (an image's corner too: see resizeImage; and a table's line, to a pen)
    if (t.closest?.('.grip')) return;
    if (e.pointerType === 'pen' && !ed.sketch.active && ed.mouse.penOnTableLine(e)) return void (e.preventDefault(), e.stopPropagation());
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
  const level = (blk: Block) => ed.sections.level(blk);
  /** A click on a box to tick, a heading's fold mark, a hidden solution's button: does it (the caret and the view stay where they were). */
  function press(e: MouseEvent, run: () => void) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    ed.pageLayout.inPlace(run);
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
{#snippet item(blk: Block, b: number, it: Item, o: number)}{#if it.t === 'c' && !ed.spacers[it.id]}{@render ch(blk, it, o)}{:else if it.t === 'c'}{@render ch(blk, it, o)}{@render spacer(it.id)}{:else}<MathView item={it} cursor={editingMath(b, o) ? ed.mc : null} sel={editingMath(b, o) ? ed.mathSelRange : null} pad={it.display ? ed.spacers[it.id] : undefined} eqn={it.display && (it.num || it.tag) && !rowTags(it, ed.labels) ? ed.labels.get(it.id) : undefined} tags={rowTags(it, ed.labels)} />{#if !it.display && ed.spacers[it.id]}{@render spacer(it.id)}{/if}{/if}{/snippet}

<!-- The title block's details (author, course, instructor, date), from the note's settings. -->
{#snippet details()}{#if ed.sheets.push.details}<div class="push" style:height="{ed.sheets.push.details}px"></div>{/if}<div class="tdetails {ed.sheets.titleStyle}" style:transform={ed.sheets.transformOf('details')} aria-label="details">{#each ed.sheets.detailLines as line, i (i)}<div>{line}</div>{/each}</div>{/snippet}

<!-- A block of the note: a line, or a table's row (its cells each ending in the wall after them,
     where the caret is at the cell's end, so a cell a merge hides holds no place the caret can be). -->
{#snippet blockView(blk: Block, b: number, row: TableRow | undefined, g: Grid | null)}<svelte:element
          this={row ? 'tr' : 'div'}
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
          class:answerlines={!!linesBlock(blk)}
          style:--lines={linesBlock(blk) || undefined}
          class:refdef={refDefBlock(blk)}
          class:tcap={blk.kind === 'p' && isTableCaption(ed.doc.blocks, b)}
          class:task={blk.kind === 'li' && blk.check !== undefined}
          class:more={itemAt(ed.doc.blocks, b) !== b}
          class:done={blk.more ? ticked(ed.doc.blocks[itemAt(ed.doc.blocks, b)]) : ticked(blk)}
          class:boxed={!!blk.box}
          class:bfirst={ed.boxStarts(b)}
          class:blast={ed.boxEnds(b)}
          class:folded={ed.sections.folded[b]}
          class:unseen={ed.study.hidden[b]}
          data-box={blk.box?.k}
          class:hang={reveal?.b === b && !!reveal.hang}
          data-nx={isFigure(blk.kind) ? undefined : blk.id}
          data-bid={blk.id}
          data-depth={blk.indent || undefined}
          data-bullet={blk.kind === 'li' ? blk.bullet : undefined}
          dir={ed.formatting.dirOf(b) === 'rtl' ? 'rtl' : undefined}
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
          style:transform={row ? undefined : ed.sheets.transformOf(blk.id)}
          style:height={row && blk.height ? `calc(${blk.height}px * var(--zoom, 1))` : undefined}
        >
          <!-- (no whitespace between these: in the pre-wrap text it would show) -->
          {#if row && g}{@const cells = cellSpans(blk.items)}{#each cells as [s, e], c (c)}{@const cv = cellView(ed.doc.blocks, b, c, row, g)}<td class="td" class:csel={selectedCell(b, c)} class:covered={cv.covered} colspan={cv.span > 1 ? cv.span : undefined} rowspan={cv.down > 1 ? cv.down : undefined} data-c={c} style={cv.style || undefined}>{#if c === 0}{@render cellWall(blk.items[s - 1])}{/if}{#each blk.items.slice(s, e) as it, k (it.id)}{@render item(blk, b, it, s + k)}{/each}{@render cellWall(blk.items[e])}{#if c === cells.length - 1}<span class="eol" data-eol={blk.id}>&#8203;</span>{/if}</td>{/each}{:else}{@render blockHead(blk, b)}{@const sec = blk.kind === 'h1' || blk.kind === 'h2' || blk.kind === 'h3' ? secnums.get(blk.id) : undefined}{#if sec}{#each blk.items as it, o (it.id)}{@render item(blk, b, it, o)}{#if sec.at === o}<span class="secnum">{sec.n}</span>{/if}{/each}{:else}{#each runsOf(blk.items, ed.roomRev[blk.id]) as run (run.key)}{#if run.chars}{#each run.chars as it, k (it.id)}{@const v = charView(blk, it, run.o + k)}<span class={v.cls} data-tk={v.tk} title={v.title} data-n={v.n} data-nx={it.id}>{it.ch}</span>{/each}{:else}{@render item(blk, b, run.it, run.o)}{/if}{/each}{/if}<span class="eol" data-eol={blk.id}>&#8203;</span>{#if contentsBlock(blk)}<Contents {ed} {b} />{/if}{#if linesBlock(blk)}<span class="linesbtns"><span role="button" tabindex="-1" aria-label="a line fewer" data-tip="a line fewer" onmousedown={(e) => press(e, () => ed.lists.setLines(b, linesBlock(blk) - 1))}>−</span><span role="button" tabindex="-1" aria-label="a line more" data-tip="a line more" onmousedown={(e) => press(e, () => ed.lists.setLines(b, linesBlock(blk) + 1))}>+</span></span>{/if}{#if blk.box?.k === 'proof' && ed.boxEnds(b)}<span class="qed">∎</span>{/if}{#if blk.fold && ed.sections.foldedCount(b)}<span class="foldinfo">⋯ {ed.sections.foldedCount(b)} {ed.sections.foldedCount(b) === 1 ? 'line' : 'lines'}</span>{/if}{/if}
        </svelte:element>{/snippet}
<!-- A cell wall: no width, nothing to see (the cell's border is the wall), but a place for the caret. -->
{#snippet cellWall(w: Item)}<span class="ch wall" data-nx={w.id}>|</span>{/snippet}

<!-- What comes before a block's text: an image, a box to tick, a box's name, a fold (a heading's, a box's, a list item's). -->
{#snippet blockHead(blk: Block, b: number)}{#if blk.kind === 'li' && blk.check !== undefined && itemAt(ed.doc.blocks, b) === b}<span class="tick" class:on={blk.check} data-tick={b} role="checkbox" aria-checked={blk.check} tabindex="-1" onmousedown={(e) => press(e, () => ed.lists.toggleCheck(b))}></span>{/if}{#if blk.fold || ed.sections.foldEnd(b) > b + 1}<span class="foldbtn" class:folded={blk.fold} data-fold={b} role="button" tabindex="-1" data-tip={blk.fold ? 'unfold' : 'fold'} data-tip-key="ctrl+." onmousedown={(e) => press(e, () => ed.sections.toggleFold(b))}></span>{/if}{#if blk.box && blk.box.k !== 'quote' && ed.boxStarts(b)}{@const id = blk.box.id}<span class="boxhead">{ed.labels.get(id) ?? BOX_NAME[blk.box.k]}.</span>{#if ed.config.study && ANSWER_BOX.has(blk.box.k)}<span class="reveal" data-reveal={b} role="button" tabindex="-1" onmousedown={(e) => press(e, () => ed.study.showOrHide(b))}>{ed.study.hidden[b] ? 'show' : 'hide'}</span>{/if}{/if}{#if blk.kind === 'img'}<div class="figure">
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
    </div>{/if}{#if !level(blk) && ed.labels.has(blk.id)}<span class="fignum">{ed.labels.get(blk.id)}.</span>{/if}{/snippet}

<div class="pane-note" class:active={ed.ws.keysTo === ed} bind:this={root}>
  <DrawingMenu {ed} />
  <ColourPicker {ed} />
  {#if ed.menus.ask}{#key ed.menus.ask}<AskField {ed} />{/key}{/if}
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
    <div class="over-win" style:left="{pr?.left ?? 0}px" style:top="{pr?.top ?? 0}px"><CommandPalette {ed} pane={root} /></div>
  {/if}
  <PinnedBox {ed} {scroller} />
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    bind:this={scroller}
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
      <SpellMarks rects={ed.spellRects} />
      {#each ed.findRects as f, i (i)}
        <div class="findhit" class:cur={f.cur} style="transform: translate({f.r.x - 1}px, {f.r.y}px); width: {f.r.w + 2}px; height: {f.r.h}px;"></div>
      {/each}
      <!-- (only a table row reads its table, only a numbered heading its number and only a
           numbered item its label: what's worked out from every block is read by few, as a line
           put in changes every block after it and wakes all that read it) -->
      {#each ed.doc.blocks as blk, b (blk.id)}
        {@const row = blk.kind === 'tr' ? tableRows.get(b) : undefined}
        {#if b === 0 && detailsAt === 'before'}{@render details()}{/if}
        {#if row?.role !== 'body'}
          {#if ed.sheets.push[blk.id]}<div class="push" style:height="{ed.sheets.push[blk.id]}px"></div>{/if}
          {#if row}{@const g = tableGrid(ed.doc.blocks, b)}<table class="ntable" data-table={blk.id} data-align={blk.align === 'center' || blk.align === 'right' ? blk.align : undefined} style:transform={ed.sheets.transformOf(blk.id)} class:sized={blk.widths?.some(Boolean)}><colgroup>{#each Array.from({ length: g.cols }, (_, c) => blk.widths?.[c]) as w, c (c)}<col style:width={w ? `calc(${w}px * var(--zoom, 1))` : undefined} />{/each}</colgroup><tbody>{#each g.rows as rb, i (ed.doc.blocks[rb].id)}{#if i && ed.sheets.push[ed.doc.blocks[rb].id]}<tr class="tpush" aria-hidden="true"><td colspan={g.cols} style:height="{ed.sheets.push[ed.doc.blocks[rb].id]}px"></td></tr>{/if}{@render blockView(ed.doc.blocks[rb], rb, tableRows.get(rb), g)}{/each}</tbody></table>{:else}{@render blockView(blk, b, undefined, null)}{/if}
        {/if}
        {#if b === 0 && detailsAt === 'after'}{@render details()}{/if}
      {/each}

      <MarkLayer {ed} />
      <ArrowLayer {ed} />
      <LabelLayer {ed} />
      <DrawingBar {ed} />
      <TableBar {ed} />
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

      {#if !ed.graphEd.id}<CommandPalette {ed} pane={root} />{/if}
    </div>
  </div>

  <!-- what an undo or redo just did, when it may not show on the page -->
  <UndoNotice {ed} />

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
    /* (room the toolbar gave as it went, where the note can't scroll to fill it: see Toolbar's keepPlace) */
    padding-top: var(--bar-room, 0px);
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
    margin-top: var(--h1-before, 0.4em);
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
    margin-top: var(--h2-before, 0.6em);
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
    padding-inline-start: calc(var(--bx, 0px) + 1.4em + var(--indent, 0) * 1.4em);
  }
  /* (a display formula in an item: as much room at its right as the marker takes, so it's centred on the page) */
  .block:is(.li, .ol) :global(.math.display) {
    padding-inline-end: calc(2px + 1.4em + var(--indent, 0) * 1.4em);
  }
  /* markers: the text's own size and line height (so they sit on its line), drawn smaller (at
     the text's start: the right, in a paragraph running right to left) */
  .block.li::after {
    content: '▸';
    position: absolute;
    inset-inline-start: calc(var(--bx, 0px) + 0.2em + var(--indent, 0) * 1.4em);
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
    inset-inline-end: calc(100% - var(--bx, 0px) - var(--indent, 0) * 1.4em - 1.2em);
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
    inset-inline-start: calc(var(--bx, 0px) + 0.15em + var(--indent, 0) * 1.4em);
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
    /* (always drawn: a line skipped off screen is contained, and contained lines are rounded to
       whole pixels each on its own, overlapping by one now and then, the band tinted twice there) */
    content-visibility: visible;
  }
  /* (what's in a line with room of its own above and below, as a display formula, keeps it in the
     line, not between lines, a gap in the band; not after a floated image, which the text goes
     round. Low, so a folded line or a table row keeps its own display.) */
  .block:where(.boxed:not(.img[data-float] + *, .img[data-float] + * + *, .img[data-float] + * + * + *)) {
    display: flow-root;
  }
  /* (a list in a box: its own room for its markers, past the box's line) */
  .block.boxed.li,
  .block.boxed.ol {
    padding-inline-start: calc(var(--bx) + 1.4em + var(--indent, 0) * 1.4em);
  }
  .block.boxed[data-box='definition'] {
    --box-c: var(--ink-green);
  }
  .block.boxed[data-box='example'] {
    --box-c: var(--ink-blue);
  }
  .block.boxed:is([data-box='problem'], [data-box='exercise'], [data-box='hint'], [data-box='solution']) {
    --box-c: var(--ink-purple);
  }
  .block.boxed:is([data-box='remark'], [data-box='proof'], [data-box='quote'], [data-box='hint'], [data-box='solution']) {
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
  .block.boxed:is([data-box='proof'], [data-box='remark'], [data-box='hint'], [data-box='solution']) .boxhead {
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
  /* what a folded heading hides; a hint or solution hidden in study mode (all but its name and
     button; global, so its formulas, which MathView draws, go too) */
  .block.folded,
  .block.unseen:not(.bfirst),
  .block.unseen > :global(:not(.boxhead, .reveal)) {
    display: none;
  }
  .reveal {
    padding: 0 0.6em;
    font: 0.8em var(--mono);
    color: var(--muted);
    border: 1px solid var(--border);
    border-radius: 3px;
    cursor: pointer;
    user-select: none;
  }
  .reveal:hover {
    color: var(--fg);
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
  /* a blank to fill in (____): a line as long as its underscores, which don't show */
  .ch.bl {
    color: transparent;
    border-bottom: 1.5px solid var(--fg);
  }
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
  /* a table's caption (Table: … right above or below it), as a figure's */
  .block.tcap {
    text-align: center;
    font-size: 0.9em;
    color: var(--muted);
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
    padding-inline-start: calc(var(--bx, 0px) + var(--indent, 0) * 2em);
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
  /* lines to write an answer on ([lines 4] alone on a line): ruled the height of each, its text where the caret is */
  .block.answerlines {
    min-height: calc(var(--lines, 3) * 2.2em);
  }
  .block.answerlines::after {
    content: '';
    position: absolute;
    inset: 0;
    background: repeating-linear-gradient(to bottom, transparent 0 calc(2.2em - 1px), var(--border) calc(2.2em - 1px) 2.2em);
    pointer-events: none;
  }
  .block.answerlines.current::after {
    opacity: 0.6;
  }
  /* (a line fewer or more: at the right, where the caret is or the pointer; never on paper) */
  .linesbtns {
    position: absolute;
    right: 0;
    top: 0.2em;
    z-index: 1;
    display: flex;
    gap: 2px;
    opacity: 0;
    font-family: var(--mono);
    user-select: none;
  }
  .linesbtns > span {
    padding: 0 0.45em;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: var(--muted);
    cursor: pointer;
  }
  .linesbtns > span:hover {
    color: var(--accent);
  }
  .block.answerlines:hover > .linesbtns,
  .block.answerlines.current > .linesbtns {
    opacity: 1;
  }
  :global(html.nx-print) .linesbtns {
    display: none;
  }
  /* a figure's number, before its caption */
  .fignum {
    margin-right: 0.5em;
    font-weight: 600;
    user-select: none;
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
    padding-top: var(--h1-before, 0.4em);
  }
  .page.paged .block.h2 {
    margin-top: 0;
    padding-top: var(--h2-before, 0.6em);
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
    padding-top: var(--h1-before, 0.4em);
  }
  :global(html.nx-print) .block.h2 {
    margin-top: 0;
    padding-top: var(--h2-before, 0.6em);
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
  :global(html.nx-print) :is(.caret, .selrect, .findhit, .mathframe, .pick, .hint, .grip),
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
  /* (folded sections print: folding is how the note is looked at, not what's in it; a hidden
     solution doesn't, a sheet to hand out) */
  :global(html.nx-print) .block.folded {
    display: block;
  }
  :global(html.nx-print) :is(.block.unseen, .reveal) {
    display: none;
  }
  :global(html.nx-print) .block.hang {
    text-indent: 0;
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
