// The first start: a short setup (the notes folder on the desktop, a theme) and the offer of a
// tour (Onboarding.svelte, Tour.svelte), in the desktop app and on a first visit to the site.
// Shown once; resetting notex shows it again. The browser tests see it only with `?onboarding`.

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

/**
 * The tour's steps: what to try, and when it's been done (the editor's state, read again as it
 * changes; none: a next button). The first is the one thing worth remembering: the palette.
 */
export type TourStep = { title: string; text: string; keys?: string[]; done?: (s: TourState) => boolean; hint?: string };
export type TourState = { palette: string | null; paletteWasOpen: boolean; formulas: number; inMath: boolean; arrows: number };

/** The tour's steps; `many`: notes kept in folders (the desktop), else the web version's one note. */
export const tourSteps = (many: boolean): TourStep[] => (many ? TOUR : TOUR.map((t) => (t.title === 'Your notes' ? WEB_NOTES : t.title === 'That’s it' ? WEB_END : t)));

const WEB_NOTES: TourStep = {
  title: 'Your note',
  text: 'Your note saves in this browser as you type. Ctrl+s downloads it as a file, and ctrl+o opens a file in its place. The desktop app keeps as many notes as you like, in folders.',
  keys: ['ctrl+s', 'ctrl+o'],
};

const WEB_END: TourStep = {
  title: 'That’s it',
  text: 'When you don’t know how to do something, press \\ and type it. F1 lists every shortcut, and the welcome note (\\welcome) shows every feature. Done takes you back to the note you had.',
  keys: ['\\', 'F1'],
};

const TOUR: TourStep[] = [
  {
    title: 'The one thing to remember',
    text: 'Whatever you want to do, press \\ or ctrl+k and type what you want. Every command is in there, so you never need to know where anything is. Try it: open it and type “math”.',
    keys: ['\\', 'ctrl+k'],
    done: (s) => (s.palette ?? '').trim().length >= 2,
    hint: 'press ctrl+k, then type',
  },
  {
    title: 'Run it with enter',
    text: 'Enter runs the one chosen (↑ ↓ choose another), and esc closes it. Not sure what something is called? Type what it does, “align”, “draw”, “bold”, and see what comes up.',
    keys: ['enter', 'esc'],
    done: (s) => s.paletteWasOpen && s.palette === null,
    hint: 'press enter or esc',
  },
  {
    title: 'Math as you type',
    text: 'In a formula, write it as you would say it: x^2, a/b, sqrt. Esc goes back to text. Next time skip the palette: $ starts a formula, and $$ starts one on a line of its own.',
    keys: ['$', 'esc'],
    done: (s) => s.formulas > 0 && !s.inMath,
    hint: 'type x^2, then esc',
  },
  {
    title: 'Arrows and marks',
    text: 'Hold alt and drag from one word to another to draw an arrow between them; it stays with them as you edit. Alt+shift+drag draws a shape. With a pen, just draw.',
    keys: ['alt+drag'],
    done: (s) => s.arrows > 0,
    hint: 'hold alt and drag between two words',
  },
  {
    title: 'Your notes',
    text: 'Notes save as you type. Ctrl+n starts a new one, ctrl+o finds one by name, and ctrl+shift+e shows them all in their folders.',
    keys: ['ctrl+n', 'ctrl+o', 'ctrl+shift+e'],
  },
  {
    title: 'That’s it',
    text: 'When you don’t know how to do something, press \\ and type it. F1 lists every shortcut, and the welcome note (\\welcome) shows every feature.',
    keys: ['\\', 'F1'],
  },
];
