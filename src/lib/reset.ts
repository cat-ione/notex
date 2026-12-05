// Resetting notex to as it was newly installed (\resetnotex, or "reset notex…" in the settings'
// advanced category): the settings, the notes kept by the app, their history, the PDFs open in
// panes, the session backups, the offline copy, and on the desktop the config file and the
// notes folder chosen. Files on disk (a notes folder's notes) are left alone.
//
// It's done on the next start, before anything is read or opened: asked for, the page reloads
// with a mark in sessionStorage (`requestReset`), and the start sees it (`resetIfAsked`, from
// hooks.client.ts) and clears everything first.

import { base } from '$app/paths';
import { CHANNEL } from './channel';

const MARK = 'notex.reset';
/** Every IndexedDB database notex keeps (library.ts, history.ts, pdfstore.ts). */
const DATABASES = ['notex', 'notex-history', 'notex-pdfs'];
/** The nightly's own names for what it keeps (see hooks.client.ts). */
const NIGHTLY = 'nightly:';

/** Asked first (what goes, and what stays); yes resets on a restart. */
export async function askReset() {
  const desktop = '__TAURI_INTERNALS__' in window;
  const msg = desktop
    ? 'Reset notex to as it was newly installed? Your settings, the notes folder chosen, the copies of your notes notex keeps (and their history) and the PDFs open in panes are cleared, and notex starts again. The note files in your notes folder stay as they are: choose the folder again to see them.'
    : 'Reset notex to as it was newly installed? Your settings, the note kept in this browser (and its history) and the PDFs open in panes are cleared, and notex starts again. Download the note first (ctrl+s) to keep it.';
  const yes = desktop
    ? await (await import('@tauri-apps/plugin-dialog')).ask(msg, { title: 'reset notex', kind: 'warning', okLabel: 'Reset', cancelLabel: 'Cancel' })
    : confirm(msg);
  if (yes) requestReset();
}

/** Reset on a restart: the page reloads, and the start clears everything. */
export function requestReset() {
  try {
    sessionStorage.setItem(MARK, '1');
  } catch {}
  location.reload();
}

/**
 * Clear what notex keeps, if a reset was asked for. Called before storage is read (and before
 * the nightly's names are set up, so it sees the raw names): only this build's channel's part
 * of the origin's storage is cleared, the release's or the nightly's.
 */
export async function resetIfAsked() {
  let asked = false;
  try {
    asked = sessionStorage.getItem(MARK) === '1' || sessionStorage.getItem(NIGHTLY + MARK) === '1';
    sessionStorage.removeItem(MARK);
    sessionStorage.removeItem(NIGHTLY + MARK);
  } catch {}
  if (!asked) return;
  const mine = (k: string) => (CHANNEL === 'nightly' ? k.startsWith(NIGHTLY) : !k.startsWith(NIGHTLY));
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i)!);
    for (const k of keys.filter(mine)) localStorage.removeItem(k);
  } catch {}
  // (an open waits for a delete of the same database, so these are gone before notex opens them)
  for (const name of DATABASES) {
    try {
      indexedDB.deleteDatabase(CHANNEL === 'nightly' ? NIGHTLY + name : name);
    } catch {}
  }
  // the offline copy and its worker (the next visit keeps them afresh)
  try {
    const prefix = `notex${base}-`;
    for (const k of await caches.keys()) if (k.startsWith(prefix)) await caches.delete(k);
    for (const r of (await navigator.serviceWorker?.getRegistrations()) ?? []) if (new URL(r.scope).pathname === `${base}/`) await r.unregister();
  } catch {}
  // the desktop's config file
  if ('__TAURI_INTERNALS__' in window) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('reset_config');
    } catch {}
  }
}
