<script lang="ts">
  // A slide's animation in the first start (Onboarding.svelte): a small window of notex playing
  // out what the slide says, over and over. Drawn here rather than recorded, so it's in the theme
  // just picked, sharp at any size, and its status bar says what the real one says (hints.ts).
  // `touch`: done with a finger and the toolbar rather than keys. With reduced motion, its last
  // frame, still.
  import { onMount, tick } from 'svelte';
  import { previewHtml } from '$lib/math/preview';
  import { HINTS, LABEL, MOUSE, pointerHint } from '$lib/hints';
  import type { Slide } from '$lib/onboarding';
  import type { IconName } from '$lib/icons';
  import Icon from './Icon.svelte';

  let { kind, touch = false }: { kind: Slide; touch?: boolean } = $props();

  /** The window's own size; it's scaled down to fit a narrower dialog. */
  const W = 520, H = 210;
  let wrapW = $state(W);
  const k = $derived(Math.min(1, wrapW / W));
  let stage = $state<HTMLElement>();

  // ── what's shown, as the script goes ──
  let mode = $state('text');
  let hint = $state(HINTS.text);
  let hintFlash = $state(0);
  /** The key (or the words typed) shown in the corner; `held`: still down (alt while dragging). */
  let chip = $state<{ text: string; held?: boolean; n: number } | null>(null);
  let ptr = $state({ x: W - 60, y: H - 70, show: false, down: false, hold: false });
  let ripples = $state<{ x: number; y: number; n: number }[]>([]);
  let pressing = $state<string | null>(null);

  // the palette
  let pal = $state<{ q: string; sel: number } | null>(null);
  let formula = $state<{ tex: string; editing: boolean } | null>(null);
  let textCaret = $state(true);
  // drawings
  let arrow = $state<{ d: string; p: number } | null>(null);
  let preview = $state<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  let circle = $state<{ cx: number; cy: number; rx: number; ry: number } | null>(null);
  let hot = $state<string | null>(null);
  let inserted = $state('');
  let ring = $state<{ x: number; y: number; hover: number | null; n: number } | null>(null);
  let inks = $state<{ pts: number[]; color: string; w: number; op: number; n: number }[]>([]);
  let barLook = $state(false);

  // (bound: what the drawings attach to)
  const el: Record<string, HTMLElement | undefined> = $state({});

  const PAL_ITEMS = [
    ['math', 'inline math'],
    ['table', 'insert a table'],
    ['graph', 'insert a graph, like y = sin x'],
    ['diagram', 'insert a diagram'],
    ['markdown', 'save a copy as markdown'],
  ];
  const palItems = $derived(pal ? PAL_ITEMS.filter(([n]) => n.startsWith(pal!.q)).slice(0, 4) : []);

  const RING: { icon: IconName; label: string }[] = [
    { icon: 'pen', label: 'pen' },
    { icon: 'marker', label: 'highlight' },
    { icon: 'arrow', label: 'arrow' },
    { icon: 'rect', label: 'box' },
    { icon: 'ellipse', label: 'ellipse' },
    { icon: 'plot', label: 'graph' },
    { icon: 'eraser', label: 'eraser' },
    { icon: 'colour', label: 'colour' },
  ];
  const RING_R = 52;
  const ringAt = (i: number) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / RING.length;
    return { x: RING_R * Math.cos(a), y: RING_R * Math.sin(a) };
  };

  // ── timing ──
  let alive = true;
  const STOP = Symbol('stop');
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const go = (): Promise<void> => (alive ? Promise.resolve() : Promise.reject(STOP));
  const wait = (ms: number): Promise<void> => (reduced ? go() : new Promise((ok, no) => setTimeout(() => (alive ? ok() : no(STOP)), ms)));
  const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
  /** `f` at each frame for `ms`, given how far along it is (eased, 0 to 1). */
  function tween(ms: number, f: (t: number) => void, curve = ease): Promise<void> {
    if (reduced) return f(1), go();
    return new Promise((ok, no) => {
      const t0 = performance.now();
      const step = (now: number) => {
        if (!alive) return no(STOP);
        const t = Math.min(1, (now - t0) / ms);
        f(curve(t));
        if (t < 1) requestAnimationFrame(step);
        else ok();
      };
      requestAnimationFrame(step);
    });
  }
  const linear = (t: number) => t;

  /** Where an element is in the window (unscaled). */
  function rel(e: HTMLElement | undefined) {
    if (!e || !stage) return { x: 0, y: 0, w: 0, h: 0 };
    const s = stage.getBoundingClientRect(), r = e.getBoundingClientRect();
    return { x: (r.left - s.left) / k, y: (r.top - s.top) / k, w: r.width / k, h: r.height / k };
  }
  const mid = (e: HTMLElement | undefined) => {
    const r = rel(e);
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  };

  async function moveTo(x: number, y: number, ms: number, during?: () => void) {
    const x0 = ptr.x, y0 = ptr.y;
    await tween(ms, (t) => {
      ptr.x = x0 + (x - x0) * t;
      ptr.y = y0 + (y - y0) * t;
      during?.();
    });
  }
  let chipN = 0;
  /** A key pressed (shown in the corner), and a moment for it to be seen. */
  async function key(text: string, ms = 420, held = false) {
    chip = { text, held, n: ++chipN };
    await wait(ms);
  }
  /** Words typed a letter at a time, each step shown (`each`: what the letters so far do). */
  async function typeOut(word: string, each: (sofar: string) => void, ms = 130) {
    for (let i = 1; i <= word.length; i++) {
      chip = { text: word.slice(0, i), n: chipN };
      each(word.slice(0, i));
      await wait(ms);
    }
    chipN++;
  }
  function setMode(m: string, h: string) {
    mode = m;
    if (h !== hint) (hint = h), hintFlash++;
  }
  let rippleN = 0;
  async function tap(x: number, y: number) {
    await moveTo(x, y, 0);
    ptr.down = true;
    ripples = [...ripples, { x, y, n: ++rippleN }];
    await wait(140);
    ptr.down = false;
  }

  function reset() {
    setMode('text', HINTS.text);
    chip = null;
    ptr = { x: W - 70, y: H - 70, show: false, down: false, hold: false };
    ripples = [];
    pressing = null;
    pal = null;
    formula = null;
    textCaret = kind === 'palette' || kind === 'hints';
    arrow = null;
    preview = null;
    circle = null;
    hot = null;
    inserted = '';
    ring = null;
    inks = [];
    barLook = false;
  }

  // ── the scripts ──

  /** \ (or the toolbar's button), “math”, enter: a formula, typed in, left. */
  async function palette() {
    reset();
    await tick();
    await wait(900);
    if (touch) {
      ptr.show = true;
      const b = mid(el.commands);
      await moveTo(b.x, b.y, 700);
      pressing = 'commands';
      await tap(b.x, b.y);
      pressing = null;
    } else await key('\\', 200);
    pal = { q: '', sel: 0 };
    setMode('palette', touch ? pointerHint('palette', 'touch')! : HINTS.palette);
    await wait(touch ? 700 : 900);
    await typeOut('math', (s) => pal && (pal.q = s), 170);
    await wait(500);
    if (touch) {
      const o = mid(el.opt0);
      await moveTo(o.x + 30, o.y, 500);
      await tap(o.x + 30, o.y);
      ptr.show = false;
    } else await key('enter', 160);
    pal = null;
    textCaret = false;
    formula = { tex: '', editing: true };
    setMode('math', touch ? pointerHint('math', 'touch')! : HINTS.math);
    await wait(600);
    const steps: Record<string, string> = { p: 'p', pi: '\\pi', 'pi ': '\\pi', 'pi r': '\\pi r', 'pi r^': '\\pi r^{\\square}', 'pi r^2': '\\pi r^{2}' };
    await typeOut('pi r^2', (s) => formula && (formula.tex = steps[s] ?? formula.tex), 170);
    await wait(700);
    if (touch) {
      ptr.show = true;
      await moveTo(W - 120, 120, 500);
      await tap(W - 120, 120);
      setMode('text', pointerHint('text', 'touch')!);
    } else {
      await key('esc', 160);
      setMode('text', HINTS.text);
    }
    formula.editing = false;
    textCaret = true;
    await wait(2600);
  }

  /** An arrow from words to a formula (alt+drag), a circle round part of it (alt+shift+drag), and the text edited: they follow. With a finger: the ring menu's arrow. */
  async function shapes() {
    reset();
    await tick();
    await wait(700);
    ptr.show = true;
    if (touch) {
      // (a finger held still: the ring menu, its arrow chosen)
      const at = { x: W - 120, y: 112 };
      await moveTo(at.x, at.y, 700);
      ptr.down = ptr.hold = true;
      await wait(600);
      ptr.hold = false;
      ring = { x: at.x, y: at.y, hover: null, n: ++rippleN };
      await wait(650);
      const a = ringAt(2);
      await moveTo(at.x + a.x, at.y + a.y, 450, () => ring && Math.hypot(ptr.x - at.x - a.x, ptr.y - at.y - a.y) < 22 && (ring.hover = 2));
      await wait(450);
      ptr.down = false;
      ring = null;
      setMode('sketch', pointerHint('sketch', 'touch')!);
      await wait(300);
    }
    const p = rel(el.phrase);
    await moveTo(p.x + 8, p.y + p.h / 2, 800);
    if (!touch) {
      setMode('text', MOUSE.text);
      await key('alt', 350, true);
    }
    ptr.down = true;
    hot = 'phrase';
    const from = { x: p.x + p.w / 2, y: p.y + p.h - 2 };
    const e = mid(el.e);
    await moveTo(e.x, e.y, 900, () => {
      preview = { x1: from.x, y1: from.y, x2: ptr.x, y2: ptr.y };
      if (Math.hypot(ptr.x - e.x, ptr.y - e.y) < 18) hot = 'e';
    });
    ptr.down = false;
    preview = null;
    hot = null;
    chip = null;
    arrow = { d: arrowPath(), p: 0 };
    await tween(380, (t) => arrow && (arrow.p = t));
    await wait(700);
    if (touch) {
      await moveTo(W - 50, H - 50, 600);
      ptr.show = false;
      await wait(2600);
      return;
    }
    // a circle round the 1
    const one = rel(el.one);
    const c0 = { x: one.x - 6, y: one.y - 3 }, c1 = { x: one.x + one.w + 6, y: one.y + one.h + 3 };
    await moveTo(c0.x, c0.y, 600);
    await key('alt+shift', 350, true);
    ptr.down = true;
    await moveTo(c1.x, c1.y, 600, () => {
      circle = { cx: (c0.x + ptr.x) / 2, cy: (c0.y + ptr.y) / 2, rx: Math.abs(ptr.x - c0.x) / 2, ry: Math.abs(ptr.y - c0.y) / 2 };
    });
    ptr.down = false;
    chip = null;
    await wait(500);
    // the text edited: the arrow goes with the words
    await moveTo(W - 40, H - 40, 500);
    ptr.show = false;
    await wait(300);
    await typeOut(' really', (s) => {
      inserted = s;
      void tick().then(() => arrow && (arrow.d = arrowPath()));
    }, 140);
    await wait(2600);
  }

  /** From the bottom of the words to the e, bowed out to the left, as notex draws one. */
  function arrowPath() {
    const a = rel(el.phrase), b = rel(el.e);
    const sx = a.x + a.w / 2, sy = a.y + a.h;
    const ex = b.x - 5, ey = b.y + b.h * 0.55;
    const cx = Math.min(sx, ex) - 70, cy = ey + 6;
    return `M${sx.toFixed(1)},${sy.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`;
  }

  /** A pen writes on the note: a circle, a squiggle; its side button, the ring menu; the highlighter. */
  async function pen() {
    reset();
    setMode('text', pointerHint('text', 'pen')!);
    await tick();
    await wait(600);
    ptr.show = true;
    // a circle round the 6, by hand
    const six = rel(el.six);
    const cx = six.x + six.w / 2, cy = six.y + six.h / 2, rx = six.w / 2 + 9, ry = six.h / 2 + 4;
    const loop: number[] = [];
    for (let i = 0; i <= 44; i++) {
      const a = -2.3 + (i / 44) * Math.PI * 2.15;
      const wob = 1 + 0.07 * Math.sin(a * 3 + 1) + i * 0.002;
      loop.push(cx + rx * wob * Math.cos(a), cy + ry * wob * Math.sin(a));
    }
    await draw(loop, 'var(--ink-red)', 2.2, 1, 950);
    await wait(300);
    // a squiggle under 2x
    const x2 = rel(el.twox);
    const wave: number[] = [];
    for (let i = 0; i <= 24; i++) wave.push(x2.x - 2 + (i / 24) * (x2.w + 6), x2.y + x2.h + 1 + Math.sin(i * 1.1) * 1.6);
    await draw(wave, 'var(--ink-blue)', 2, 1, 520);
    await wait(400);
    // the side button: the ring menu, the highlighter chosen
    const at = { x: W / 2 + 40, y: 128 };
    await moveTo(at.x, at.y, 600);
    await key('side button', 260);
    ring = { x: at.x, y: at.y, hover: null, n: ++rippleN };
    await wait(700);
    const m = ringAt(1);
    await moveTo(at.x + m.x, at.y + m.y, 450, () => ring && Math.hypot(ptr.x - at.x - m.x, ptr.y - at.y - m.y) < 22 && (ring.hover = 1));
    await wait(350);
    ptr.down = true;
    await wait(120);
    ptr.down = false;
    ring = null;
    chip = null;
    await wait(300);
    // highlighted
    const sl = rel(el.slope);
    const line: number[] = [];
    for (let i = 0; i <= 16; i++) line.push(sl.x - 3 + (i / 16) * (sl.w + 6), sl.y + sl.h * 0.58 - i * 0.12);
    await moveTo(line[0], line[1], 500);
    await draw(line, 'var(--arrow)', 12, 0.35, 520);
    await moveTo(W - 50, H - 60, 600);
    ptr.show = false;
    await wait(2600);
  }

  /** Ink along `pts`, the pen on it as it goes. */
  async function draw(pts: number[], color: string, w: number, op: number, ms: number) {
    await moveTo(pts[0], pts[1], 450);
    ptr.down = true;
    const ink = { pts: [pts[0], pts[1]], color, w, op, n: ++rippleN };
    inks = [...inks, ink];
    const i = inks.length - 1;
    const n = pts.length / 2;
    await tween(ms, (t) => {
      const upto = Math.max(1, Math.round(t * (n - 1)));
      inks[i].pts = pts.slice(0, (upto + 1) * 2);
      ptr.x = pts[upto * 2];
      ptr.y = pts[upto * 2 + 1];
    }, linear);
    ptr.down = false;
  }

  /** The status bar as you go: in text, $ (or the toolbar) for a formula, its keys, out of it, a click. */
  async function hints() {
    reset();
    barLook = true;
    await tick();
    await wait(1500);
    barLook = false;
    if (touch) {
      ptr.show = true;
      const b = mid(el.math);
      await moveTo(b.x, b.y, 700);
      pressing = 'math';
      await tap(b.x, b.y);
      pressing = null;
      ptr.show = false;
    } else await key('$', 200);
    textCaret = false;
    formula = { tex: '', editing: true };
    setMode('math', touch ? pointerHint('math', 'touch')! : HINTS.math);
    await wait(1300);
    const steps: Record<string, string> = { a: 'a', 'a/': '\\dfrac{a}{\\square}', 'a/b': '\\dfrac{a}{b}' };
    await typeOut('a/b', (s) => formula && (formula.tex = steps[s]), 300);
    await wait(900);
    if (touch) {
      ptr.show = true;
      await moveTo(W - 140, 110, 500);
      await tap(W - 140, 110);
    } else await key('esc', 200);
    formula.editing = false;
    textCaret = true;
    setMode('text', touch ? pointerHint('text', 'touch')! : HINTS.text);
    await wait(touch ? 2600 : 1400);
    if (!touch) {
      // a click: the mouse's hints
      ptr.show = true;
      const t = mid(el.word);
      await moveTo(t.x, t.y, 700);
      await tap(t.x, t.y);
      setMode('text', MOUSE.text);
      await wait(2600);
    }
  }

  const SCRIPTS: Record<Slide, () => Promise<void>> = { palette, shapes, pen, hints };

  onMount(() => {
    void (async () => {
      try {
        do await SCRIPTS[kind]();
        while (alive && !reduced);
      } catch (e) {
        if (e !== STOP) throw e;
      }
    })();
    return () => (alive = false);
  });

  /** A stroke's points (x, y, x, y…) as a path. */
  const inkPath = (p: number[]) => {
    let d = '';
    for (let i = 0; i + 1 < p.length; i += 2) d += `${i ? ' L' : 'M'}${p[i].toFixed(1)},${p[i + 1].toFixed(1)}`;
    return d;
  };
</script>

<div class="demo" class:touch bind:clientWidth={wrapW} style:height="{H * k}px" data-demo={kind} aria-hidden="true">
  <div class="stage" bind:this={stage} style:width="{W}px" style:height="{H}px" style:transform="scale({k})">
    <!-- the toolbar, small -->
    <div class="tb">
      <span>file</span><span>format</span>
      <span class="tb-cmd" class:pressing={pressing === 'commands'} bind:this={el.commands}><b>\</b> commands</span>
      <span class="sep"></span>
      <span class:pressing={pressing === 'math'} bind:this={el.math}><b>$</b> math</span>
      <span><b>✎</b> draw</span>
      <span><b>▦</b> table</span>
      <span><b>◇</b> diagram</span>
      <span class="sp"></span>
      <span><b>⚙</b></span><span><b>?</b></span>
    </div>

    <!-- the page -->
    <div class="page">
      {#if kind === 'palette'}
        <p class="line">The area of a circle is {#if formula}<span class="f" class:editing={formula.editing}>{@html previewHtml(formula.tex || '\\phantom{x}')}{#if formula.editing}<span class="caret in"></span>{/if}</span>{/if}<span class="caret" class:off={!textCaret} bind:this={el.caret}></span></p>
      {:else if kind === 'shapes'}
        <p class="line">Euler’s identity{inserted}{#if inserted}<span class="caret"></span>{/if} links <span class="w" class:hot={hot === 'phrase'} bind:this={el.phrase}>a half turn</span> to arithmetic:</p>
        <p class="display">
          <span class="w" class:hot={hot === 'e'} bind:this={el.e}>{@html previewHtml('e^{i\\pi}')}</span><span class="op">{@html previewHtml('+')}</span><span class="w" bind:this={el.one}>{@html previewHtml('1')}</span><span class="op">{@html previewHtml('=')}</span><span class="w">{@html previewHtml('0')}</span>
        </p>
      {:else if kind === 'pen'}
        <p class="line">The derivative of {@html previewHtml('x^2')} is <span bind:this={el.twox}>{@html previewHtml('2x')}</span>, so the <span bind:this={el.slope}>slope at {@html previewHtml('3')}</span> is <span bind:this={el.six}>{@html previewHtml('6')}</span>.</p>
        <p class="line muted">Each drawing stays with the line beside it.</p>
      {:else}
        <p class="line">The <span bind:this={el.word}>slope</span> is {#if formula}<span class="f" class:editing={formula.editing}>{@html previewHtml(formula.tex || '\\phantom{x}')}{#if formula.editing}<span class="caret in"></span>{/if}</span>{/if}<span class="caret" class:off={!textCaret}></span></p>
      {/if}
    </div>

    <!-- the palette, below the caret -->
    {#if pal && el.caret}
      {@const c = rel(el.caret)}
      <div class="pal" style:left="{c.x - 12}px" style:top="{c.y + c.h + 4}px">
        <div class="prompt"><span class="sigil">❯</span> {#if touch && !pal.q}<span class="what">commands</span>{:else}{'\\' + pal.q}<span class="blink">▏</span>{/if}</div>
        {#each palItems as [name, desc], i (name)}
          {#if i === 0}
            <div class="opt sel" bind:this={el.opt0}><span class="name">› <b>{name.slice(0, pal.q.length)}</b>{name.slice(pal.q.length)}</span><span class="desc">{desc}</span></div>
          {:else}
            <div class="opt"><span class="name"><b>{name.slice(0, pal.q.length)}</b>{name.slice(pal.q.length)}</span><span class="desc">{desc}</span></div>
          {/if}
        {/each}
      </div>
    {/if}

    <!-- drawings -->
    <svg class="draw" width={W} height={H} viewBox="0 0 {W} {H}">
      <defs>
        <marker id="demo-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M1,1 L9,5 L1,9 L3,5 Z" style="fill: var(--arrow)" />
        </marker>
        <marker id="demo-head-sel" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M1,1 L9,5 L1,9 L3,5 Z" style="fill: var(--accent)" />
        </marker>
      </defs>
      {#each inks as ink (ink.n)}
        <path class="ink" d={inkPath(ink.pts)} style:stroke={ink.color} style:stroke-width={ink.w} style:opacity={ink.op} />
      {/each}
      {#if preview}
        <path class="preview" d="M{preview.x1},{preview.y1} L{preview.x2},{preview.y2}" marker-end="url(#demo-head-sel)" />
      {/if}
      {#if arrow}
        <path class="arrow" d={arrow.d} pathLength="1" stroke-dasharray="1" stroke-dashoffset={1 - arrow.p} marker-end={arrow.p >= 1 ? 'url(#demo-head)' : undefined} />
      {/if}
      {#if circle}
        <ellipse class="mark" cx={circle.cx} cy={circle.cy} rx={circle.rx} ry={circle.ry} />
      {/if}
    </svg>

    <!-- the ring menu -->
    {#if ring}
      {#key ring.n}
        <div class="ring" style:left="{ring.x}px" style:top="{ring.y}px">
          <div class="halo"></div>
          <div class="track"></div>
          <div class="middle"><span>{ring.hover === null ? '' : RING[ring.hover].label}</span></div>
          {#each RING as it, i (it.label)}
            {@const p = ringAt(i)}
            <div class="item" class:hot={ring.hover === i} style="--x: {p.x}px; --y: {p.y}px; --i: {i}">
              {#if it.icon === 'colour'}<span class="dot"></span>{:else}<Icon name={it.icon} size={15} />{/if}
            </div>
          {/each}
        </div>
      {/key}
    {/if}

    <!-- taps -->
    {#each ripples as r (r.n)}
      <span class="ripple" style:left="{r.x}px" style:top="{r.y}px"></span>
    {/each}

    <!-- the pointer: a mouse, a finger or a pen -->
    {#if ptr.show}
      <div class="ptr" class:down={ptr.down} class:hold={ptr.hold} style:transform="translate({ptr.x}px, {ptr.y}px)">
        {#if kind === 'pen'}
          <svg class="pen" width="64" height="64" viewBox="0 0 64 64"><path class="body" d="M3,61 L8,47 L48,7 L57,16 L17,56 Z" /><path class="tip" d="M3,61 L8,47 L17,56 Z" /><path class="btn" d="M24,39 L31,32" /></svg>
        {:else if touch}
          <span class="finger"></span>
        {:else}
          <svg class="mouse" width="16" height="20" viewBox="0 0 16 20"><path d="M1,1 L1,16 L5,12.4 L8,18.6 L10.6,17.4 L7.7,11.4 L13,11.4 Z" /></svg>
        {/if}
      </div>
    {/if}

    <!-- the key pressed -->
    {#if chip}
      {#key chip.n}
        <span class="chip" class:held={chip.held}>{chip.text}</span>
      {/key}
    {/if}

    <!-- the status bar -->
    <div class="bar" class:look={barLook} class:big={kind === 'hints'}>
      {#key mode}<span class="mode m-{mode}">{LABEL[mode]}</span>{/key}
      {#key hintFlash}<span class="hint">{hint}</span>{/key}
    </div>
  </div>
</div>

<style>
  .demo {
    position: relative;
    width: 100%;
    overflow: hidden;
    border-radius: 6px;
    user-select: none;
    pointer-events: none;
  }
  .stage {
    position: absolute;
    left: 0;
    top: 0;
    transform-origin: 0 0;
    overflow: hidden;
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 6px;
    box-sizing: border-box;
    color: var(--fg);
  }

  /* the toolbar */
  .tb {
    display: flex;
    align-items: center;
    gap: 11px;
    height: 22px;
    padding: 0 10px;
    font-family: var(--mono);
    font-size: 9.5px;
    color: var(--muted);
    border-bottom: 1px solid var(--border);
    white-space: nowrap;
  }
  .tb b {
    font-weight: 400;
  }
  .tb .sep {
    width: 1px;
    height: 10px;
    background: var(--border);
  }
  .tb .sp {
    flex: 1;
  }
  .tb > span:not(.sep, .sp) {
    padding: 2px 4px;
    margin: 0 -4px;
    border-radius: 3px;
    transition: background-color 120ms ease, color 120ms ease;
  }
  .tb-cmd {
    color: var(--fg);
  }
  .tb-cmd b {
    color: var(--accent);
  }
  .tb .pressing {
    background: var(--sel-bg);
    color: var(--fg);
  }

  /* the page */
  .page {
    padding: 16px 26px 0;
    font-family: var(--prose);
    font-size: 15px;
    line-height: 1.75;
  }
  .page p {
    margin: 0 0 6px;
    white-space: nowrap;
  }
  .page .muted {
    color: var(--muted);
    font-size: 13px;
  }
  .page :global(.katex) {
    font-size: 1.08em;
  }
  .display {
    text-align: center;
    padding-top: 22px;
    font-size: 1.3em;
  }
  .display .op {
    margin: 0 0.15em;
  }
  .w {
    display: inline-block;
    border-radius: 3px;
    transition: background-color 120ms ease, box-shadow 120ms ease;
  }
  .w.hot {
    background: var(--pick-bg);
    box-shadow: 0 0 0 3px var(--pick-glow);
  }
  .f {
    position: relative;
    display: inline-block;
    min-width: 10px;
    padding: 0 2px;
    border-radius: 3px;
    transition: background-color 150ms ease, box-shadow 150ms ease;
  }
  .f.editing {
    background: var(--math-edit-bg);
    box-shadow: 0 0 0 1px var(--math-edit-ring);
  }
  .caret {
    display: inline-block;
    width: 2px;
    height: 1.15em;
    margin-left: 1px;
    vertical-align: -0.2em;
    background: var(--caret);
    animation: blink 1.05s steps(1) infinite;
  }
  .caret.off {
    visibility: hidden;
  }
  .caret.in {
    height: 1em;
    vertical-align: -0.1em;
  }

  /* the palette */
  .pal {
    position: absolute;
    z-index: 3;
    width: 300px;
    font-family: var(--mono);
    font-size: 10.5px;
    line-height: 1.5;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 5px;
    box-shadow: 0 10px 26px rgba(0, 0, 0, 0.35);
    overflow: hidden;
    animation: drop 140ms ease-out;
  }
  .prompt {
    padding: 4px 8px;
    border-bottom: 1px solid var(--border);
  }
  .sigil {
    color: var(--accent);
  }
  .what {
    color: var(--muted);
  }
  .blink {
    display: inline-block;
    width: 0;
    color: var(--accent);
    animation: blink 1s steps(1) infinite;
  }
  .opt {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    padding: 1px 8px;
    color: var(--muted);
  }
  .opt .name {
    color: var(--fg);
    white-space: nowrap;
  }
  .opt .name b {
    color: var(--accent);
  }
  .opt .desc {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .opt.sel {
    background: var(--sel-bg);
  }
  .opt.sel .name {
    color: var(--accent);
  }

  /* drawings */
  .draw {
    position: absolute;
    left: 0;
    top: 0;
    z-index: 2;
    overflow: visible;
  }
  .draw path,
  .draw ellipse {
    fill: none;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .arrow {
    stroke: var(--arrow);
    stroke-width: 1.6;
  }
  .preview {
    stroke: var(--accent);
    stroke-width: 1.4;
    stroke-dasharray: 4 3;
  }
  .mark {
    stroke: var(--ink-red);
    stroke-width: 1.6;
  }

  /* the ring menu, as RadialMenu.svelte draws it (smaller) */
  .ring {
    position: absolute;
    z-index: 4;
    width: 0;
    height: 0;
    font-family: var(--mono);
    --spring: cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  .halo {
    position: absolute;
    left: -84px;
    top: -84px;
    width: 168px;
    height: 168px;
    border-radius: 50%;
    background: radial-gradient(circle, color-mix(in srgb, var(--panel) 80%, transparent) 0 30%, color-mix(in srgb, var(--panel) 55%, transparent) 60%, transparent 72%);
    animation: grow 220ms ease-out backwards;
  }
  .track {
    position: absolute;
    left: -52px;
    top: -52px;
    width: 104px;
    height: 104px;
    box-sizing: border-box;
    border-radius: 50%;
    border: 1px dashed color-mix(in srgb, var(--border) 70%, transparent);
    animation: grow 260ms var(--spring) backwards;
  }
  .middle {
    position: absolute;
    left: -24px;
    top: -24px;
    width: 48px;
    height: 48px;
    box-sizing: border-box;
    border-radius: 50%;
    display: grid;
    place-items: center;
    font-size: 8.5px;
    color: var(--fg);
    background: var(--panel);
    border: 1px solid var(--border);
    animation: grow 200ms var(--spring) backwards;
  }
  .item {
    position: absolute;
    left: 0;
    top: 0;
    width: 30px;
    height: 30px;
    margin: -15px 0 0 -15px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    color: var(--fg);
    background: var(--bg);
    border: 1px solid var(--border);
    box-shadow: 0 3px 10px rgba(0, 0, 0, 0.22);
    transform: translate(var(--x), var(--y));
    transition: transform 200ms var(--spring), background-color 120ms ease, border-color 120ms ease;
    animation: fly 300ms var(--spring) calc(var(--i) * 14ms) backwards;
  }
  .item.hot {
    z-index: 1;
    background: var(--sel-bg);
    border-color: var(--accent);
    color: var(--accent);
    transform: translate(var(--x), var(--y)) scale(1.3);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3), 0 0 0 3px color-mix(in srgb, var(--accent) 22%, transparent);
  }
  .dot {
    width: 13px;
    height: 13px;
    border-radius: 50%;
    background: var(--ink-red);
  }

  /* taps */
  .ripple {
    position: absolute;
    z-index: 5;
    width: 34px;
    height: 34px;
    margin: -17px 0 0 -17px;
    border-radius: 50%;
    border: 2px solid var(--accent);
    opacity: 0;
    animation: ripple 520ms ease-out;
  }

  /* the pointer */
  .ptr {
    position: absolute;
    left: 0;
    top: 0;
    z-index: 6;
    width: 0;
    height: 0;
  }
  .mouse {
    position: absolute;
    left: -1px;
    top: -1px;
    filter: drop-shadow(0 1px 1.5px rgba(0, 0, 0, 0.45));
    transition: transform 90ms ease;
  }
  .mouse path {
    fill: #fff;
    stroke: #111;
    stroke-width: 1.1;
    stroke-linejoin: round;
  }
  .ptr.down .mouse {
    transform: scale(0.88);
  }
  .finger {
    position: absolute;
    left: -14px;
    top: -14px;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--fg) 22%, transparent);
    border: 1.5px solid color-mix(in srgb, var(--fg) 55%, transparent);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
    transition: transform 120ms ease, background-color 120ms ease;
  }
  .ptr.down .finger {
    transform: scale(0.82);
    background: color-mix(in srgb, var(--accent) 35%, transparent);
    border-color: var(--accent);
  }
  /* (held still: a ring fills round it) */
  .ptr.hold .finger::after {
    content: '';
    position: absolute;
    inset: -7px;
    border-radius: 50%;
    border: 2px solid var(--accent);
    animation: hold 600ms linear forwards;
  }
  .pen {
    position: absolute;
    left: -3px;
    top: -61px;
    filter: drop-shadow(1px 2px 2px rgba(0, 0, 0, 0.35));
    transition: transform 100ms ease;
    transform-origin: 3px 61px;
  }
  .pen .body {
    fill: var(--panel);
    stroke: var(--fg);
    stroke-width: 1.4;
    stroke-linejoin: round;
  }
  .pen .tip {
    fill: var(--fg);
  }
  .pen .btn {
    stroke: var(--accent);
    stroke-width: 3;
    stroke-linecap: round;
  }
  .ptr.down .pen {
    transform: translate(1px, 1px);
  }

  /* the key pressed */
  .chip {
    position: absolute;
    right: 12px;
    top: 32px;
    z-index: 7;
    padding: 3px 9px;
    font-family: var(--mono);
    font-size: 12px;
    font-weight: 700;
    color: var(--accent);
    background: var(--panel);
    border: 1px solid var(--border);
    border-bottom-width: 3px;
    border-radius: 5px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
    white-space: pre;
    animation: pop 160ms ease-out, out 300ms ease-in 1.5s forwards;
  }
  .chip.held {
    animation: pop 160ms ease-out;
    border-color: var(--accent);
    border-bottom-width: 1px;
    transform: translateY(2px);
  }

  /* the status bar */
  .bar {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    align-items: center;
    gap: 9px;
    height: 20px;
    padding-right: 10px;
    font-family: var(--mono);
    font-size: 9.5px;
    background: var(--panel);
    border-top: 1px solid var(--border);
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
  }
  .bar.big {
    height: 26px;
    font-size: 11px;
  }
  .bar.look {
    animation: look 750ms ease-in-out 2;
  }
  .mode {
    align-self: stretch;
    display: flex;
    align-items: center;
    padding: 0 9px;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: var(--bg);
    background: var(--mode-text);
    animation: rise 160ms ease-out;
  }
  .m-math,
  .m-palette {
    background: var(--mode-math);
  }
  .m-sketch {
    background: var(--mode-arrow);
  }
  .hint {
    overflow: hidden;
    text-overflow: ellipsis;
    border-radius: 3px;
    padding: 1px 4px;
    margin-left: -4px;
    animation: flash 900ms ease-out;
  }

  @keyframes blink {
    50% {
      opacity: 0;
    }
  }
  @keyframes drop {
    from {
      opacity: 0;
      transform: translateY(-4px);
    }
  }
  @keyframes pop {
    from {
      opacity: 0;
      transform: scale(0.8);
    }
  }
  @keyframes out {
    to {
      opacity: 0;
    }
  }
  @keyframes rise {
    from {
      transform: translateY(5px);
    }
  }
  @keyframes flash {
    from {
      background: color-mix(in srgb, var(--accent) 30%, transparent);
      color: var(--fg);
    }
  }
  @keyframes look {
    50% {
      box-shadow: 0 0 0 2px var(--accent);
      color: var(--fg);
    }
  }
  @keyframes ripple {
    from {
      opacity: 0.9;
      transform: scale(0.3);
    }
    to {
      opacity: 0;
      transform: scale(1.4);
    }
  }
  @keyframes hold {
    from {
      clip-path: polygon(50% 50%, 50% 0, 50% 0, 50% 0, 50% 0, 50% 0);
    }
    25% {
      clip-path: polygon(50% 50%, 50% 0, 100% 0, 100% 0, 100% 0, 100% 0);
    }
    50% {
      clip-path: polygon(50% 50%, 50% 0, 100% 0, 100% 100%, 100% 100%, 100% 100%);
    }
    75% {
      clip-path: polygon(50% 50%, 50% 0, 100% 0, 100% 100%, 0 100%, 0 100%);
    }
    to {
      clip-path: polygon(50% 50%, 50% 0, 100% 0, 100% 100%, 0 100%, 0 0);
    }
  }
  @keyframes grow {
    from {
      transform: scale(0.4);
      opacity: 0;
    }
  }
  @keyframes fly {
    from {
      transform: translate(0, 0) scale(0.2);
      opacity: 0;
    }
  }
</style>
