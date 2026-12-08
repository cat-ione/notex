/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />
// Offline: the whole app is kept on the device the first time it's opened, so it opens
// without a connection (lecture wifi). The page itself is asked of the network first (a new
// version shows on a plain reload), and the kept copy is used when that fails or is slow. Each
// version's copy is whole, its page with the files that page loads, and stays as it was kept.
import { base, build, files, version } from '$service-worker';

const sw = self as unknown as ServiceWorkerGlobalScope;
// (named by where the app is: the release at /notex/ and the nightly at /notex/nightly/ share an
// origin, and so the caches; each looks after its own, and the ones named as before, notex-…)
const PREFIX = `notex${base}-`;
const CACHE = `${PREFIX}${version}`;
/** The nightly's addresses, inside the release's: the nightly's own worker answers for them. */
const NIGHTLY = `${base}/nightly/`;
/** The page itself (every address in the app is this one page) and everything it loads. */
const SHELL = `${base}/`;
const ASSETS = [SHELL, ...build, ...files];
/** How long the network gets to answer for the page before the kept copy is used. */
const PATIENCE_MS = 2500;

sw.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(ASSETS))
      .then(() => sw.skipWaiting()),
  );
});

sw.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      // (the version before stays too: a tab still open on it loads the rest of itself from there)
      .then((keys) => keys.filter((k) => (k.startsWith(PREFIX) || /^notex-\d/.test(k)) && k !== CACHE))
      .then((old) => Promise.all(old.slice(0, -1).map((k) => caches.delete(k))))
      .then(() => sw.clients.claim()),
  );
});

sw.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith(NIGHTLY)) return;
  e.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      // any page of the app (with ?lab or not) is the one page: the network's, else the kept one
      if (req.mode === 'navigate') return (await fresh()) ?? (await cache.match(SHELL)) ?? fetch(req);
      // (everything else is named by its contents: a kept copy is never out of date)
      const hit = (await cache.match(req)) ?? (await before(req));
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    })(),
  );
});

/** A file of the version before this one, kept for tabs still open on it. */
async function before(req: Request): Promise<Response | undefined> {
  for (const k of await caches.keys()) {
    const hit = k.startsWith(PREFIX) && k !== CACHE ? await (await caches.open(k)).match(req) : undefined;
    if (hit) return hit;
  }
}

/** The page from the network, or null when it fails or takes too long. */
async function fresh(): Promise<Response | null> {
  const slow = new Promise<null>((r) => setTimeout(() => r(null), PATIENCE_MS));
  const got = fetch(SHELL, { cache: 'no-cache' })
    .then((res) => (res.ok ? res : null))
    .catch(() => null);
  return Promise.race([got, slow]);
}
