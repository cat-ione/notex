<script lang="ts">
  // The first start, of the desktop app or on the site (see onboarding.ts): where the notes go, a
  // theme, then the basics a slide at a time, each with a small animation (TourDemo.svelte), and
  // then the welcome note. \tour shows the slides alone again. Enter (or →) goes on, ← goes back,
  // esc skips the rest.
  import { untrack } from 'svelte';
  import type { Workspace } from '$lib/workspace.svelte';
  import { vault } from '$lib/vault.svelte';
  import { onboarded, SLIDES, touchFirst, type Slide } from '$lib/onboarding';
  import TourDemo from './TourDemo.svelte';

  let { ws }: { ws: Workspace } = $props();

  // (as it was opened: the first start, or \tour)
  const first = untrack(() => ws.onboarding === 'first');
  type Step = 'folder' | 'theme' | Slide;
  /** The steps there are here: the notes folder only where one can be picked (the desktop), the setup only at the first start. */
  const steps: Step[] = [...(first ? [...(vault.canPick() ? (['folder'] as const) : []), 'theme' as const] : []), ...SLIDES];
  let at = $state(0);
  const step = $derived(steps[at]);
  const last = $derived(at === steps.length - 1);
  const slide = $derived((SLIDES as readonly string[]).includes(step));
  let choosing = $state(false);
  const touch = touchFirst();
  /** The welcome note comes next (someone new); a note of your own stays where it is. */
  const toWelcome = untrack(() => ws.ed.file.name === 'welcome' || (!ws.ed.dirty && ws.ed.files.isEmpty()));

  const THEMES = [
    { name: 'midnight', desc: 'dark, blue' },
    { name: 'phosphor', desc: 'dark, green, a terminal' },
    { name: 'paper', desc: 'light, as on paper' },
  ];

  /** What each slide says: a line to take in at a glance, then a little more (a finger's way, on a touch screen). */
  const SAY: Record<Slide, { title: string; big: string; more: string }> = {
    palette: touch
      ? { title: 'The one thing to remember', big: 'Tap \\ commands in the toolbar and type what you want.', more: 'Every command is in that list: tables, graphs, drawing, exporting, settings. Type a few letters of what you want, like “table”, “bold” or “pdf”, and tap it.' }
      : { title: 'The one thing to remember', big: 'Press \\ or ctrl+k and type what you want.', more: 'Every command is in that list: tables, graphs, drawing, exporting, settings. Type a few letters of what you want, like “table”, “bold” or “pdf”, and press enter.' },
    shapes: touch
      ? { title: 'Draw on your notes', big: 'Hold a finger still on the note for the ring menu, and choose what to draw.', more: 'Arrows, boxes, circles and the highlighter are all in it. Each drawing stays with the line beside it as you edit.' }
      : { title: 'Draw on your notes', big: 'Hold alt and drag from one word to another for an arrow.', more: 'Alt+shift+drag draws a box or a circle around something. Drawings stay attached to what they point at, so they move with the text as you edit.' },
    pen: touch
      ? { title: 'Pen and touch', big: 'With a pen, just write on the note.', more: 'Tap the pen’s side button, or hold a finger still, for the ring menu of tools. The eraser end erases, and two fingers tapped together undo.' }
      : { title: 'Pen and touch', big: 'With a pen, just write on the note.', more: 'Tap the pen’s side button, or hold a finger still, for the ring menu of tools. The eraser end erases. With a mouse, ctrl+shift+d draws on the note.' },
    hints: touch
      ? { title: 'Look at the bottom of the screen', big: 'The bar at the bottom shows what you can do right now.', more: 'It changes as you go: in text, in a formula, while drawing, after a tap.' }
      : { title: 'Look at the bottom of the screen', big: 'The bar at the bottom shows the keys for what you’re doing right now.', more: 'It changes as you go: in text, in a formula, while drawing, after a click. F1 lists every shortcut.' },
  };

  async function chooseFolder() {
    choosing = true;
    try {
      if (await ws.ed.files.chooseFolder()) next();
    } finally {
      choosing = false;
    }
  }
  function next() {
    if (last) finish();
    else at++;
  }
  function back() {
    if (at > 0) at--;
  }
  function finish() {
    if (first) onboarded();
    ws.onboarding = null;
    if (first) void ws.toWelcome();
  }
  function key(e: KeyboardEvent) {
    if (e.key === 'Escape') finish();
    else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) step === 'folder' && !vault.on ? void chooseFolder() : next();
    else if (e.key === 'ArrowRight' && step !== 'folder') next();
    else if (e.key === 'ArrowLeft') back();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
</script>

<svelte:window onkeydown={key} />

<div class="scrim">
  <div class="panel" role="dialog" aria-modal="true" aria-label={first ? 'welcome to notex' : 'the basics'}>
    <header>
      <span class="title">{first ? 'welcome to notex' : 'the basics'}</span>
      <span class="dots" aria-label="step {at + 1} of {steps.length}">
        {#each steps as s, i (s)}<span class="dot" class:on={i === at}></span>{/each}
      </span>
    </header>

    {#if step === 'folder'}
      <section>
        <h2>Where should your notes go?</h2>
        <p>notex saves every note as a file in one folder on your computer, in folders of their own as you sort them. Choose that folder now, so saving never has to ask later. A folder you sync (Dropbox, iCloud, OneDrive) keeps them on your other computers too.</p>
        {#if vault.on}
          <p class="chosen">your notes go in <b>{vault.name}</b></p>
        {/if}
        <div class="actions">
          <button class="main" disabled={choosing} onclick={chooseFolder}>{vault.on ? 'choose another folder…' : 'choose a folder…'}</button>
          {#if vault.on}<button onclick={next}>next</button>{:else}<button class="quiet" onclick={next} title="The first time you save (ctrl+s), notex asks for the folder.">later</button>{/if}
        </div>
      </section>
    {:else if step === 'theme'}
      <section>
        <h2>How should it look?</h2>
        <p>You can change this, the fonts and the text size any time in the settings ({touch ? '⚙ in the toolbar' : 'ctrl+,'}).</p>
        <div class="themes" role="radiogroup" aria-label="theme">
          {#each THEMES as t (t.name)}
            <button role="radio" aria-checked={ws.globalConfig.theme === t.name} class="theme t-{t.name}" class:on={ws.globalConfig.theme === t.name} onclick={() => ws.ed.updateConfig({ theme: t.name })}>
              <span class="name">{t.name}</span><span class="desc">{t.desc}</span>
            </button>
          {/each}
        </div>
        <div class="actions"><button class="main" onclick={next}>next</button></div>
      </section>
    {:else if slide}
      {@const say = SAY[step as Slide]}
      <section class="slide">
        <h2>{say.title}</h2>
        <p class="big">{say.big}</p>
        {#key step}<TourDemo kind={step as Slide} {touch} />{/key}
        <p class="more">{say.more}</p>
        {#if last && first}
          <p class="then">{#if toWelcome}Next is the welcome note: a tour of everything notex can do. It’s an ordinary note, so try things in it as you read.{:else}\welcome opens the welcome note: a tour of everything notex can do.{/if}</p>
        {/if}
        <div class="actions">
          <button class="main" onclick={next}>{last ? (first && toWelcome ? 'start' : 'done') : 'next'}</button>
          {#if at > 0}<button onclick={back}>back</button>{/if}
          {#if !last}<span class="sp"></span><button class="quiet" onclick={finish} title="esc">skip</button>{/if}
        </div>
      </section>
    {/if}
  </div>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 40;
    display: grid;
    place-items: center;
    padding: 16px;
    background: var(--scrim);
    font-family: var(--mono);
    font-size: 12.5px;
  }
  .panel {
    width: min(560px, 100%);
    max-height: calc(100vh - 32px);
    overflow-y: auto;
    background: var(--panel);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: 8px;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 16px;
    border-bottom: 1px solid var(--border);
  }
  .title {
    color: var(--accent);
    font-weight: 700;
    font-size: 14px;
  }
  .dots {
    display: flex;
    gap: 6px;
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--border);
  }
  .dot.on {
    background: var(--accent);
  }
  section {
    padding: 18px 20px 20px;
  }
  h2 {
    margin: 0 0 10px;
    font-size: 15px;
    font-weight: 700;
  }
  p {
    margin: 0 0 12px;
    line-height: 1.55;
    color: var(--muted);
  }
  p.big {
    color: var(--fg);
    font-size: 14px;
  }
  .slide p.big {
    margin-bottom: 14px;
  }
  .slide p.more {
    margin: 14px 0 0;
  }
  .slide p.then {
    margin: 10px 0 0;
    color: var(--fg);
  }
  .sp {
    flex: 1;
  }
  .chosen {
    color: var(--fg);
  }
  .actions {
    display: flex;
    gap: 8px;
    margin-top: 16px;
  }
  button {
    padding: 6px 14px;
    font: inherit;
    color: var(--fg);
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 5px;
    cursor: pointer;
  }
  button:hover {
    border-color: var(--accent);
  }
  button.main {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--bg);
    font-weight: 700;
  }
  button.quiet {
    border-color: transparent;
    color: var(--muted);
  }
  button:disabled {
    opacity: 0.6;
    cursor: default;
  }
  .themes {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
  }
  .theme {
    display: flex;
    flex-direction: column;
    gap: 4px;
    align-items: flex-start;
    padding: 10px;
    text-align: left;
  }
  .theme.on {
    border-color: var(--accent);
    box-shadow: 0 0 0 1px var(--accent);
  }
  .theme .name {
    font-weight: 700;
  }
  .theme .desc {
    color: var(--muted);
    font-size: 11px;
  }
  @media (max-width: 520px) {
    .themes {
      grid-template-columns: 1fr;
    }
    section {
      padding: 14px 14px 16px;
    }
  }
</style>
