// Whether the system asks for less motion, kept up to date (it can be switched while notex is
// open): "animations" then counts as none, whatever it's set to (see config.ts).

const query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

export const system = $state({ lessMotion: query?.matches ?? false });

/** Called when it changes, after `system` has (config.ts puts the level in effect again). */
let heard: (() => void) | undefined;
export const onMotionChange = (f: () => void) => void (heard = f);

query?.addEventListener('change', (e) => {
  system.lessMotion = e.matches;
  heard?.();
});
