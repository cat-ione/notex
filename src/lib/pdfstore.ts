// The PDFs open in panes, kept in the browser (the desktop app's window has the same storage)
// so they come back after a reload: each file as it was, by an id of its own. A database of its
// own, apart from the notes' (see library.ts).

import { done, opener, written } from './idb';

const STORE = 'pdfs';
const db = opener('notex-pdfs', 1, (db) => db.createObjectStore(STORE, { keyPath: 'id' }));

async function store(mode: IDBTransactionMode) {
  return (await db()).transaction(STORE, mode).objectStore(STORE);
}

/** A PDF kept: its id. */
export async function keepPdf(name: string, bytes: ArrayBuffer): Promise<string> {
  const id = `pdf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const s = await store('readwrite');
  await done(s.put({ id, name, bytes }));
  await written(s);
  return id;
}

/** A kept PDF's file, or null if it's gone. */
export async function loadPdf(id: string): Promise<{ name: string; bytes: ArrayBuffer } | null> {
  const r = (await done((await store('readonly')).get(id))) as { name: string; bytes: ArrayBuffer } | undefined;
  return r ?? null;
}

/** A kept PDF no longer kept (its pane closed). */
export async function forgetPdf(id: string) {
  await done((await store('readwrite')).delete(id));
}
