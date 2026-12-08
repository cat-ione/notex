// The browser's IndexedDB, as the notes (library.ts), their history (history.ts) and the PDFs in
// panes (pdfstore.ts) keep it: each a database of its own, opened once and kept open.

/**
 * A database's opener: `upgrade` makes its stores (at `version`); opened when first asked for,
 * and again after a failed try, or after another tab opened a newer version (this one lets go).
 */
export function opener(name: string, version: number, upgrade: (db: IDBDatabase) => void): () => Promise<IDBDatabase> {
  let opened: Promise<IDBDatabase> | null = null;
  return () =>
    (opened ??= new Promise((ok, fail) => {
      const r = indexedDB.open(name, version);
      r.onupgradeneeded = () => upgrade(r.result);
      r.onsuccess = () => {
        r.result.onversionchange = () => (r.result.close(), (opened = null));
        ok(r.result);
      };
      r.onerror = () => {
        opened = null;
        fail(r.error);
      };
    }));
}

/** A request's result, once it's there. */
export const done = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, fail) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });

/**
 * What was asked of `s` written for good: the browser can still drop all of it after each request
 * went through (out of room). Waited for straight after the last of them.
 */
export const written = (s: IDBObjectStore) =>
  new Promise<void>((ok, fail) => {
    const tx = s.transaction;
    tx.addEventListener('complete', () => ok());
    tx.addEventListener('abort', () => fail(tx.error ?? new Error('the browser couldn’t keep it')));
  });
