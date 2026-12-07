// The first start: a short setup (the notes folder on the desktop, a theme), then a few slides
// of the basics, each with a small animation (Onboarding.svelte, TourDemo.svelte), in the desktop
// app and on a first visit to the site; then the welcome note. Shown once; resetting notex shows
// it again, and \tour shows the slides again. The browser tests see it only with `?onboarding`.

const DONE = 'notex.onboarded';

/** Whether to show the first start's setup now. */
export function needsOnboarding(desktop: boolean): boolean {
  try {
    // (a browser driven by the tests: only when asked, or every test would start behind it)
    const asked = desktop || !navigator.webdriver || /[?&]onboarding\b/.test(location.search);
    return asked && !localStorage.getItem(DONE);
  } catch {
    return false;
  }
}

/** The setup done (or skipped): not shown again. */
export function onboarded() {
  try {
    localStorage.setItem(DONE, '1');
  } catch {}
}

/** The slides of the basics, in order, after the setup. */
export const SLIDES = ['palette', 'shapes', 'pen', 'hints'] as const;
export type Slide = (typeof SLIDES)[number];

/** A touch screen, more than a mouse: the slides tell of taps rather than keys (`?touch` pretends, for the tests). */
export function touchFirst(): boolean {
  try {
    return /[?&]touch\b/.test(location.search) || matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}
