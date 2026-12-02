// The PDFs open in panes, kept in the browser (the desktop app's window has the same storage)
// so they come back after a reload: each file as it was, by an id of its own. A database of its
// own, apart from the notes' (see library.ts).

const STORE = 'pdfs';
let opened: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  return (opened ??= new Promise((ok, fail) => {
    const r = indexedDB.open('notex-pdfs', 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => {
      opened = null;
      fail(r.error);
    };
  }));
}

const done = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, fail) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });

async function store(mode: IDBTransactionMode) {
  return (await db()).transaction(STORE, mode).objectStore(STORE);
}

/** A PDF kept: its id. */
export async function keepPdf(name: string, bytes: ArrayBuffer): Promise<string> {
  const id = `pdf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  await done((await store('readwrite')).put({ id, name, bytes }));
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
