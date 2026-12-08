// Updates for the desktop app: a build of the nightly or the release looks at its own channel's
// release on GitHub (the updater's endpoint, set per channel by the build) for a newer build,
// and offers it in a corner of the window (UpdateNotice.svelte), never in the way of typing;
// update downloads and installs it, and notex restarts into it. Off with
// files.updates; a build made by hand never looks.

import { CHANNEL, APP_NAME } from './channel';
import { isDesktop } from './files';

/** How often a running app looks again (ms): every six hours. */
const EVERY = 6 * 3600e3;

/** The versions asked about while the app runs: one said no to isn't asked about again till it restarts. */
const asked = new Set<string>();

/** A newer build, offered: `install` saves every note, downloads it (`progress` 0..1 as it comes) and restarts into it. */
export type UpdateOffer = { version: string; current: string; install(progress: (done: number) => void): Promise<void> };

/** What it needs of the app: to say things, the settings, every open note saved (before restarting), and the offer shown. */
type Host = { flash(msg: string): void; globalConfig: { files: { updates: boolean } }; saveAll(): Promise<boolean>; offerUpdate(o: UpdateOffer): void };

export const canUpdate = () => isDesktop() && CHANNEL !== '';

/**
 * Look for a newer build, and offer it. `quiet`: as the app looks by itself
 * (nothing said when there's none, or when the network fails); otherwise asked for (\checkupdates).
 */
export async function checkForUpdate(ed: Host, quiet = true) {
  if (!canUpdate()) return void (quiet || ed.flash('this build of notex was made by hand, so it has no updates to look for'));
  if (quiet && !ed.globalConfig.files.updates) return;
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (!update) return void (quiet || ed.flash(`${APP_NAME} is up to date`));
    if (quiet && asked.has(update.version)) return;
    asked.add(update.version);
    ed.offerUpdate({
      version: update.version,
      current: update.currentVersion,
      async install(progress) {
        if (!(await ed.saveAll())) throw new Error('a note couldn’t be saved');
        let size = 0, got = 0;
        await update.downloadAndInstall((ev) => {
          if (ev.event === 'Started') size = ev.data.contentLength ?? 0;
          else if (ev.event === 'Progress') (got += ev.data.chunkLength), size && progress(Math.min(1, got / size));
          else progress(1);
        });
        const { relaunch } = await import('@tauri-apps/plugin-process');
        await relaunch();
      },
    });
  } catch (e) {
    if (!quiet) ed.flash(`couldn't look for updates: ${e}`);
  }
}

/** Looking now and then while the app runs (a little after it opens, and every six hours); stopped by the returned function. */
export function watchForUpdates(ed: Host): () => void {
  if (!canUpdate()) return () => {};
  const look = () => void checkForUpdate(ed);
  const first = setTimeout(look, 15e3);
  const every = setInterval(look, EVERY);
  return () => (clearTimeout(first), clearInterval(every));
}
