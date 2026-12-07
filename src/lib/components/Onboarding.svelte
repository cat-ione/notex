<script lang="ts">
  // The first start, of the desktop app or on the site (see onboarding.ts): where the notes go, a theme, and the
  // offer of a tour, one step at a time. Enter goes on; esc skips the rest.
  import type { Workspace } from '$lib/workspace.svelte';
  import { vault } from '$lib/vault.svelte';
  import { onboarded } from '$lib/onboarding';

  let { ws }: { ws: Workspace } = $props();

  /** The steps there are here: the notes folder only where one can be picked (the desktop). */
  const steps = vault.canPick() ? (['folder', 'theme', 'tour'] as const) : (['theme', 'tour'] as const);
  let at = $state(0);
  const step = $derived(steps[at]);
  let choosing = $state(false);

  const THEMES = [
    { name: 'midnight', desc: 'dark, blue' },
    { name: 'phosphor', desc: 'dark, green, a terminal' },
    { name: 'paper', desc: 'light, as on paper' },
  ];

  async function chooseFolder() {
    choosing = true;
    try {
      if (await ws.ed.files.chooseFolder()) next();
    } finally {
      choosing = false;
    }
  }
  function next() {
    if (at < steps.length - 1) at++;
  }
  function finish(tour: boolean) {
    onboarded();
    ws.onboarding = false;
    if (tour) void ws.startTour();
  }
  function key(e: KeyboardEvent) {
    if (e.key === 'Escape') finish(false);
    else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) step === 'tour' ? finish(true) : step === 'theme' || vault.on ? next() : void chooseFolder();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
</script>

<svelte:window onkeydown={key} />

<div class="scrim">
  <div class="panel" role="dialog" aria-modal="true" aria-label="welcome to notex">
    <header>
      <span class="title">welcome to notex</span>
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
        <p>You can change this, the fonts and the text size any time in the settings (ctrl+,).</p>
        <div class="themes" role="radiogroup" aria-label="theme">
          {#each THEMES as t (t.name)}
            <button role="radio" aria-checked={ws.globalConfig.theme === t.name} class="theme t-{t.name}" class:on={ws.globalConfig.theme === t.name} onclick={() => ws.ed.updateConfig({ theme: t.name })}>
              <span class="name">{t.name}</span><span class="desc">{t.desc}</span>
            </button>
          {/each}
        </div>
        <div class="actions"><button class="main" onclick={next}>next</button></div>
      </section>
    {:else}
      <section>
        <h2>The one thing to remember</h2>
        <p class="big">Whatever you want to do, press <kbd>\</kbd> or <kbd>ctrl+k</kbd> and type what you want.</p>
        <p>Every command in notex is in that list: tables, formulas, drawing, exporting, settings. You never need to know where something is, only roughly what it's called. The tour shows this and a few more basics, in a note of its own, in about a minute.</p>
        <div class="actions">
          <button class="main" onclick={() => finish(true)}>take the tour</button>
          <button onclick={() => finish(false)}>start writing</button>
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
  .chosen {
    color: var(--fg);
  }
  kbd {
    padding: 1px 6px;
    border: 1px solid var(--border);
    border-radius: 4px;
    color: var(--accent);
    font-family: inherit;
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
  }
</style>
