// Note files. In the desktop app these go through native dialogs and Rust
// commands; in a plain browser we fall back to download / file-picker.

import type { Doc } from './model';
import { deserialize, serialize, type FileParts } from './format';
import { markdownToDoc } from './mdfile';
import { readRecent } from './recent';

export const EXT = 'ntx';
const FILTERS = [{ name: 'notex note', extensions: [EXT] }];
/** Opening: a note, a markdown or a LaTeX file (read in as a note; saved as a note, not over it). */
const OPEN_FILTERS = [{ name: 'notex note, markdown or LaTeX', extensions: [EXT, 'md', 'markdown', 'tex'] }, ...FILTERS, { name: 'markdown', extensions: ['md', 'markdown'] }, { name: 'LaTeX', extensions: ['tex'] }];
export const isMarkdown = (name: string) => /\.(md|markdown)$/i.test(name);
export const isTex = (name: string) => /\.tex$/i.test(name);
/** A file read in as a note and never saved over (markdown, LaTeX): not a note file. */
export const isForeign = (name: string) => isMarkdown(name) || isTex(name);
/** A file's text as a note: markdown read as markdown, LaTeX as LaTeX (its reader loaded when one's opened). */
export async function readDoc(name: string, text: string): Promise<Doc> {
  if (isMarkdown(name)) return markdownToDoc(text);
  if (isTex(name)) return (await import('./teximport')).latexToDoc(text);
  return deserialize(text);
}

/** A file's text: UTF-8, or for a file that isn't (an old LaTeX file) as Windows wrote it. */
export async function textOf(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder(isForeign(file.name) ? 'windows-1252' : 'utf-8').decode(bytes);
  }
}

export const isDesktop = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/**
 * In a browser's own tab (not the desktop app, not installed as an app), where the browser keeps
 * ctrl+n (a new window) for itself and the page never hears it.
 */
export const inBrowserTab = () =>
  typeof window !== 'undefined' && !isDesktop() && !['standalone', 'window-controls-overlay', 'minimal-ui'].some((m) => window.matchMedia?.(`(display-mode: ${m})`).matches);

/** The keys for a new note, the one that works here first: alt+n in a browser's tab, else ctrl+n. */
export const newNoteKeys = () => (inBrowserTab() ? ['A-n', 'C-n'] : ['C-n', 'A-n']);

export const baseName = (path: string) => path.split(/[\\/]/).pop()!.replace(new RegExp(`\\.(${EXT}|md|markdown|tex)$`, 'i'), '');

async function core() {
  return await import('@tauri-apps/api/core');
}

/** Where the desktop app's notes folder is kept (see vault.svelte.ts). */
export const ROOT_KEY = 'notex.root';

/**
 * A command of the desktop app's (Rust). It lets the window use only the files and folders picked
 * in its own dialogs (see src-tauri/src/grants.rs), so the first command hands it, once, what an
 * older notex had open: the notes folder, the recent files and the notes open in panes.
 */
export async function desk<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await core();
  await (handedOver ??= invoke('grant_known', openBefore()).catch(() => {}));
  return invoke<T>(cmd, args);
}
let handedOver: Promise<unknown> | undefined;

/** The files and folders an older notex had open, as kept in the browser's storage. */
export function openBefore(): { files: string[]; dirs: string[] } {
  const files = new Set<string>(), dirs = new Set<string>();
  try {
    for (const r of readRecent()) if (r.path) files.add(r.path);
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) ?? '';
      if (k !== 'notex.file' && !(k.startsWith('notex.pane.') && k.endsWith('.file'))) continue;
      const path = JSON.parse(localStorage.getItem(k) ?? 'null')?.path;
      if (typeof path === 'string' && path) files.add(path);
    }
    const root = localStorage.getItem(ROOT_KEY);
    if (root) dirs.add(root);
  } catch {}
  return { files: [...files], dirs: [...dirs] };
}

/** A folder picked by the user (desktop), which the app then lets the window use; null if cancelled. */
export const pickFolder = (title: string) => desk<string | null>('pick_folder', { title });

/**
 * Ask for a file to open. Returns null when cancelled. A markdown or LaTeX file comes with no
 * path: it's read in as a note, and saving it asks where (a note isn't written over it).
 */
export async function openNote(): Promise<{ doc: Doc; file: { path: string | null; name: string; time?: number } } | null> {
  if (isDesktop()) {
    const path = await desk<string | null>('pick_file', { filters: OPEN_FILTERS });
    if (typeof path !== 'string') return null;
    if (isForeign(path)) return { file: { path: null, name: baseName(path) }, doc: await readDoc(path, await readText(path)) };
    return openPath(path);
  }
  const file = await pickBrowserFile();
  if (!file) return null;
  return { file: { path: null, name: baseName(file.name) }, doc: await readDoc(file.name, await textOf(file)) };
}

/** Save `text` as a markdown file named after the note (where the user says; the browser downloads it). */
export const saveMarkdown = (name: string, text: string) => saveTextFile(name, text, { ext: 'md', label: 'markdown', mime: 'text/markdown' });

/** A text file of another kind (markdown, LaTeX), saved where asked. Returns where (null: cancelled). */
export async function saveTextFile(name: string, text: string, kind: { ext: string; label: string; mime: string }): Promise<string | null> {
  const { ext, label, mime } = kind;
  if (isDesktop()) {
    // (the extension added if it has none of its kind's)
    const exts = ext === 'md' ? ['md', 'markdown'] : [ext];
    const path = await desk<string | null>('pick_save', { suggested: `${name}.${ext}`, filters: [{ name: label, extensions: [ext] }], exts });
    if (!path) return null;
    await writeText(path, text);
    return path;
  }
  return download(new Blob([text], { type: mime }), `${name}.${ext}`);
}

/** A file made here (a picture) saved: in the desktop app where its dialog says, in the browser as a download. Where it went (null: not saved). */
export async function saveBlobFile(name: string, b: Blob, kind: { ext: string; label: string }): Promise<string | null> {
  if (isDesktop()) {
    const path = await desk<string | null>('pick_save', { suggested: `${name}.${kind.ext}`, filters: [{ name: kind.label, extensions: [kind.ext] }], exts: [kind.ext] });
    if (!path) return null;
    await writeBytes(path, b);
    return path;
  }
  return download(b, `${name}.${kind.ext}`);
}

/** Browser: `b` downloaded as `name`. Returns the name. */
function download(b: Blob, name: string): string {
  const url = URL.createObjectURL(b);
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

export async function readNote(path: string): Promise<Doc> {
  return deserialize(await readText(path));
}

/** Ask where to save. Returns the chosen path (desktop) or null if cancelled / browser. */
export async function chooseSavePath(suggested: string): Promise<string | null> {
  if (!isDesktop()) return null;
  return desk<string | null>('pick_save', { suggested: `${suggested}.${EXT}`, filters: FILTERS, exts: [EXT] });
}

/** A note file opened by its path: the note, and its file (with when it last changed: see NoteFile). */
export async function openPath(path: string): Promise<{ doc: Doc; file: { path: string; name: string; time?: number } }> {
  // (its time first: changed in between, it's read again later rather than taken for unchanged)
  const time = await noteTime(path);
  return { doc: await readNote(path), file: { path, name: baseName(path), ...(time === null ? {} : { time }) } };
}

/** A note file's text, read and written as it is (desktop). */
export async function readText(path: string): Promise<string> {
  return desk<string>('read_note', { path });
}
export async function writeText(path: string, contents: string) {
  await desk('write_note', { path, contents });
}

/** The note file `beside` (in the same folder as the note file at `path`) may be opened and saved (a [[link]] between note files). Throws if it isn't there. */
export async function allowBeside(path: string, beside: string) {
  await desk('grant_beside', { path, beside });
}

/** When a file last changed, in ms (null: it isn't there). */
export async function noteTime(path: string): Promise<number | null> {
  return desk<number | null>('note_time', { path });
}

/** `contents` kept in a file beside the note file at `path` ("Name (changed elsewhere).ntx", then 2, 3…): where. */
export async function keepBeside(path: string, contents: string): Promise<string> {
  return desk<string>('keep_beside', { path, contents });
}

/** The Windows app writes PDFs itself; elsewhere a PDF comes from the print dialog. */
export const canSavePdf = () => isDesktop() && navigator.userAgent.includes('Windows');

/** Ask where to save a PDF, next to the note (a path) or named after it. Null if cancelled. */
export async function choosePdfPath(note: string): Promise<string | null> {
  const suggested = note.replace(new RegExp(`\\.${EXT}$`, 'i'), '') + '.pdf';
  return desk<string | null>('pick_save', { suggested, filters: [{ name: 'PDF', extensions: ['pdf'] }], exts: ['pdf'] });
}

/** Write a file's bytes (the desktop app). */
export async function writeBytes(path: string, b: Blob) {
  await desk('write_bytes', { path, contents: Array.from(new Uint8Array(await b.arrayBuffer())) });
}

/** Write the page as it would print to a PDF file (sizes in inches). */
export async function savePdf(path: string, paper: { w: number; h: number }, margin: number, scale = 1, side = margin) {
  await desk('save_pdf', { path, width: paper.w, height: paper.h, margin, side, scale });
}

/**
 * An image at a web address, fetched: by the desktop app (its window can't reach the web), which
 * sends its kind, a newline, then its bytes; in a browser, where the site allows it.
 */
export async function fetchImage(url: string): Promise<Blob> {
  if (!isDesktop()) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`the site answered ${r.status}`);
    return r.blob();
  }
  return imageReply(new Uint8Array(await desk<ArrayBuffer>('fetch_image', { url })));
}

/** The desktop app's reply to fetch_image as an image. */
export function imageReply(b: Uint8Array<ArrayBuffer>): Blob {
  const nl = b.indexOf(10);
  return new Blob([b.subarray(nl + 1)], { type: new TextDecoder().decode(b.subarray(0, nl)) });
}

/** Where a file made in the browser goes: a download, named `name.ext`. */
export async function browserSaveTarget(name: string, ext: string): Promise<((b: Blob) => Promise<string>) | null> {
  return async (b) => download(b, `${name}.${ext}`);
}

/** Browser: the note downloaded as a .ntx file. */
export function downloadNote(name: string, doc: Doc, parts?: FileParts) {
  download(new Blob([serialize(doc, parts)], { type: 'application/json' }), `${name}.${EXT}`);
}

/** Files the user picks (`accept`: as an input's), or none if cancelled. */
export function pickBrowserFiles(accept: string): Promise<File[]> {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept, multiple: true });
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.oncancel = () => resolve([]);
    input.click();
  });
}

function pickBrowserFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: `.${EXT},application/json,.md,.markdown,text/markdown,.tex,.pdf,application/pdf` });
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export async function setWindowTitle(title: string) {
  document.title = title;
  if (!isDesktop()) return;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().setTitle(title);
  } catch {}
}

/**
 * The desktop's window closing: `save` first, and if it couldn't (or takes too long), asked about.
 * Returns what stops listening.
 */
export async function onWindowClose(save: () => Promise<boolean>): Promise<() => void> {
  if (!isDesktop()) return () => {};
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    return await getCurrentWindow().onCloseRequested(async (e) => {
      // (heard: the app waits for this, and closes the window itself if a hung page never says so)
      void desk('closing_heard').catch(() => {});
      const slow = new Promise<boolean>((r) => setTimeout(() => r(false), 5000));
      if (await Promise.race([save().catch(() => false), slow])) return;
      const { ask } = await import('@tauri-apps/plugin-dialog');
      const close = await ask("A note couldn't be saved. Close notex anyway? What you changed since it was last saved is lost.", { title: 'notex', kind: 'warning', okLabel: 'Close', cancelLabel: 'Cancel' }).catch(() => true);
      if (!close) e.preventDefault();
    });
  } catch {
    return () => {};
  }
}

/** Open a web address: in the system's browser (desktop), else in a new tab. */
export async function openUrl(url: string) {
  if (!/^https?:\/\//i.test(url) && !/^mailto:/i.test(url)) url = 'https://' + url;
  if (isDesktop()) {
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      return await openUrl(url);
    } catch {}
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** A note file next to another (desktop): its path. */
export const siblingPath = (path: string, name: string) => path.replace(/[^\\/]*$/, '') + name + '.' + EXT;
