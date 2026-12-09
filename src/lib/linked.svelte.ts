// Images at a web address, as a note shows them. The desktop app's window can't load anything from
// the web (its security policy), so there the app fetches each one and the page shows it from
// memory; in a browser the page loads it itself. With the setting "images from links" off none are
// loaded, so a note someone sends you can't tell them you opened it (by its images being fetched).

import { SvelteMap } from 'svelte/reactivity';
import { fetchImage, isDesktop } from './files';
import { isImageSrc } from './images';

/** On the desktop: each link's image as fetched (a blob: URL), once it's here. */
const got = new SvelteMap<string, string>();
/** (asked for already, here or not: each is fetched once) */
const asked = new Set<string>();

export const isLink = (src: string | undefined): src is string => !!src && /^https?:/i.test(src);

/**
 * What an image's `src` shows: itself; for a link, nothing if `allow` is off, and on the desktop
 * the image the app fetched (nothing till it's here, or if it couldn't be); for an address that
 * isn't an image's (a file's, as a markdown import can have), nothing.
 */
export function shown(src: string | undefined, allow: boolean): string | undefined {
  if (!isImageSrc(src)) return undefined;
  if (!isLink(src)) return src;
  if (!allow) return undefined;
  if (!isDesktop()) return src;
  if (!asked.has(src)) {
    asked.add(src);
    // (set later, never while the page is drawn)
    void fetchImage(src).then((b) => got.set(src, URL.createObjectURL(b)), () => {});
  }
  return got.get(src);
}
