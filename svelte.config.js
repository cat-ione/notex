// Tauri doesn't have a Node.js server to do proper SSR
// so we use adapter-static with a fallback to index.html to put the site in SPA mode
// See: https://svelte.dev/docs/kit/single-page-apps
// See: https://v2.tauri.app/start/frontend/sveltekit/ for more info
import adapter from "@sveltejs/adapter-static";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";

const out = process.env.KIT_OUT;
// (the desktop app has a policy of its own, in src-tauri/tauri.conf.json; Tauri says it's building)
const desktop = !!process.env.TAURI_ENV_PLATFORM;

/** @type {import('@sveltejs/kit').Config} */
const config = {
  preprocess: vitePreprocess(),
  kit: {
    // (notex local builds in a folder of its own: see tools/local-app.mjs)
    ...(out ? { outDir: out } : {}),
    adapter: adapter({
      ...(out ? { pages: `${out}/site` } : {}),
      fallback: "index.html",
    }),
    // GitHub Pages serves the site from /<repo>; the desktop app and `pnpm dev` from /
    paths: { base: process.env.BASE_PATH ?? "" },
    // registered by the page, and only in the browser (not in the desktop app)
    serviceWorker: { register: false },
    // The web version's security policy, as a tag in the page (GitHub Pages can't send one): scripts
    // only its own (SvelteKit adds the hash of the one it writes into the page), so a script that
    // got into a note couldn't load another. Images and fetches may go anywhere: a note shows
    // images from links, and keeps them.
    ...(desktop
      ? {}
      : {
          csp: {
            mode: "hash",
            directives: {
              "default-src": ["self"],
              "script-src": ["self"],
              "style-src": ["self", "unsafe-inline"],
              "img-src": ["self", "data:", "blob:", "https:", "http:"],
              "font-src": ["self", "data:"],
              "connect-src": ["self", "data:", "blob:", "https:", "http:"],
              "worker-src": ["self", "blob:"],
              "object-src": ["none"],
              "base-uri": ["self"],
            },
          },
        }),
  },
};

export default config;
