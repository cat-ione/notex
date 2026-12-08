// An Obsidian vault read in (the desktop app's \importobsidian): every markdown note in it kept
// as a note here, in a folder named after the vault with the vault's folders inside it.
//
// Most of an Obsidian note is markdown notex reads already (mdfile.ts: headings, formulas,
// callouts, tasks, [[links]]). What's Obsidian's own is turned into that first: the front
// matter (its tags kept as a line of #tags), %%comments%% and ^block ids taken out, embeds
// (![[a picture.png]], ![[a note]]) as the picture itself or a link, links by path or as
// [text](a note.md) as [[links]] that find the note here. Pictures are kept in the note, as
// a picture pasted in is; other attachments (PDFs, canvases) aren't read.

import { markdownToDoc } from './mdfile';
import { serialize } from './format';
import { cleanPath, titleOf, type NoteRow } from './library';
import type { Doc } from './model';

/** A file in the vault: its path from the vault ('/' between) and when it last changed (ms). */
export type VaultEntry = { path: string; time: number };

/** A vault on disk, read through the app's commands (or, in the browser tests, a directory handle). */
export interface VaultSource {
  /** The vault's own name (its folder's): the folder its notes go in. */
  name: string;
  list(): Promise<VaultEntry[]>;
  text(path: string): Promise<string>;
  bytes(path: string): Promise<Blob>;
}

export const IMAGE = /\.(png|jpe?g|gif|svg|webp|bmp|avif)$/i;
const NOTE = /\.md$/i;
const MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml' };
/** An image file's type, by its extension. */
export const imageType = (path: string) => {
  const ext = path.replace(/^.*\./, '').toLowerCase();
  return MIME[ext] ?? `image/${ext}`;
};

const dirOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
const baseOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
/** A path with ./ and ../ worked out. */
function normal(path: string): string {
  const out: string[] = [];
  for (const p of path.split('/')) {
    if (!p || p === '.') continue;
    if (p === '..') out.pop();
    else out.push(p);
  }
  return out.join('/');
}
const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** The vault's files, found as Obsidian finds a link's: by its path, from the note or the vault, else by its name alone. */
export class VaultFiles {
  private paths = new Map<string, string>();
  private byName = new Map<string, string[]>();
  constructor(paths: string[]) {
    for (const p of paths) {
      this.paths.set(p.toLowerCase(), p);
      const k = baseOf(p).toLowerCase();
      this.byName.set(k, [...(this.byName.get(k) ?? []), p]);
    }
  }

  /** The file a link in note `from` goes to (a note's without its .md too), or null. */
  find(target: string, from: string): string | null {
    const t = normal(decode(target.trim()).replace(/\\/g, '/'));
    if (!t) return null;
    const tries = NOTE.test(t) || /\.\w{1,5}$/.test(t) ? [t] : [`${t}.md`, t];
    for (const want of tries) {
      for (const p of [normal(`${dirOf(from)}/${want}`), want]) {
        const hit = this.paths.get(p.toLowerCase());
        if (hit) return hit;
      }
      // (by name: the one whose path ends as the link's does, the nearest the top if there are several)
      const named = (this.byName.get(baseOf(want).toLowerCase()) ?? []).filter((p) => p.toLowerCase().endsWith(want.toLowerCase()));
      if (named.length) return named.sort((a, b) => a.split('/').length - b.split('/').length || a.length - b.length)[0];
    }
    return null;
  }

  /** Whether another note in the vault has this one's name (a link to it then needs its folders). */
  shared(path: string): boolean {
    return (this.byName.get(baseOf(path).toLowerCase()) ?? []).filter((p) => NOTE.test(p)).length > 1;
  }
}

/** What a note needs to be read in: the vault's files, the folder its notes go in, and a picture's src by its path (undefined: couldn't be read). */
export type VaultContext = { files: VaultFiles; folder: string; image: (path: string) => string | undefined };

/** A note's link target here, for a note at `path` in the vault: its name, or its folders too when another note has the same name. */
export function noteTarget(path: string, ctx: Pick<VaultContext, 'files' | 'folder'>): string {
  const stem = path.replace(NOTE, '');
  return ctx.files.shared(path) ? cleanPath(`${ctx.folder}/${stem}`) : baseOf(stem);
}

/** The front matter (--- at the top, to the next ---) taken off, and the tags it gives. */
export function frontMatter(text: string): { body: string; tags: string[] } {
  const m = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  if (!m) return { body: text, tags: [] };
  const tags: string[] = [];
  const lines = m[1].split('\n');
  for (let i = 0; i < lines.length; i++) {
    const t = /^(?:tags|tag)\s*:\s*(.*)$/i.exec(lines[i]);
    if (!t) continue;
    const inline = t[1].replace(/^\[|\]$/g, '').trim();
    if (inline) tags.push(...inline.split(/[,\s]+/));
    // (a list under it: - a)
    else for (let j = i + 1; j < lines.length && /^\s*-\s/.test(lines[j]); j++) tags.push(lines[j].replace(/^\s*-\s*/, ''));
  }
  const clean = tags.map((t) => t.trim().replace(/^["']|["']$/g, '').replace(/^#/, '')).filter(Boolean);
  return { body: text.slice(m[0].length), tags: clean };
}

/** A note's text from the vault as markdown notex reads (see the top). `from`: its path in the vault. */
export function obsidianToMarkdown(text: string, from: string, ctx: VaultContext): string {
  const { body, tags } = frontMatter(text.replace(/^﻿/, '').replace(/\r\n?/g, '\n'));
  const out: string[] = tags.length ? [tags.map((t) => `#${t.replace(/\s+/g, '-')}`).join(' '), ''] : [];
  // code blocks as they are (~~~ as ```, which notex reads); the rest converted
  const lines = body.split('\n');
  let prose: string[] = [];
  const flush = () => {
    if (prose.length) out.push(...convertProse(prose.join('\n'), from, ctx).split('\n'));
    prose = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const open = /^([ \t]*(?:>[ \t]?)*)(`{3,}|~{3,})(.*)$/.exec(lines[i]);
    if (!open) {
      prose.push(lines[i]);
      continue;
    }
    flush();
    const [, pre, fence, rest] = open;
    out.push(`${pre}\`\`\`${rest}`);
    let j = i + 1;
    const close = new RegExp(`^[ \\t]*(?:>[ \\t]?)*${fence[0] === '`' ? '`' : '~'}{${fence.length},}\\s*$`);
    for (; j < lines.length && !close.test(lines[j]); j++) out.push(lines[j]);
    if (j < lines.length) out.push(`${pre}\`\`\``);
    i = j;
  }
  flush();
  return out.join('\n');
}

/** (a picture, put on a line of its own once the links are done: its caption, then its src) */
const PIC = /\u0001([^\u0002\u0001]*)\u0002([^\u0001]*)\u0001/g;

function convertProse(s: string, from: string, ctx: VaultContext): string {
  // (inline code and formulas left as they are: kept aside while the rest is converted)
  const code: string[] = [];
  s = s.replace(/(`+)[^`\n]*?\1|\$\$(?:[^$]|\\\$)*\$\$|(?<![\\$])\$(?![\s$])[^$\n]*\$/g, (c) => `\u0003${code.push(c) - 1}\u0003`);
  s = s
    // (a %% never closed is text)
    .replace(/%%[\s\S]*?%%/g, '')
    // ^block ids, at a line's end or on their own line (x ^2 isn't one)
    .replace(/[ \t]+\^(?!\d{1,2}[ \t]*$)[\w-]+[ \t]*$/gm, '')
    .replace(/^[ \t]*\^[\w-]+[ \t]*$/gm, '');
  // [[links]] (not embeds)
  s = s.replace(/(?<!!)\[\[([^\]\n]+?)\]\]/g, (all, inner: string) => wikiLink(inner, from, ctx) ?? all);
  // embeds: a picture as itself, a note as a link to it
  s = s.replace(/!\[\[([^\]\n]+?)\]\]/g, (all, inner: string) => {
    const [target, ...rest] = inner.split('|');
    const name = target.replace(/#.*$/, '').replace(/\\$/, '');
    if (IMAGE.test(name)) {
      const path = ctx.files.find(name, from);
      const src = path && ctx.image(path);
      // (its size, |300, or a caption)
      const caption = rest.filter((r) => !/^\d+(x\d+)?$/.test(r.trim())).join(' ').trim();
      return src ? `\u0001${caption}\u0002${src}\u0001` : all;
    }
    return wikiLink(inner, from, ctx) ?? all;
  });
  // ![a picture](its file), and [text](a note.md)
  s = s.replace(/(!?)\[([^\]\n]*)\]\(<?([^)\n>]+?)>?(?:\s+"[^"]*")?\)/g, (all, bang: string, text: string, url: string) => {
    if (/^[a-z][\w+.-]*:/i.test(url) || url.startsWith('#')) return bang ? `\u0001${text}\u0002${url}\u0001` : all;
    const [file, hash] = url.split('#');
    const path = ctx.files.find(file, from);
    if (!path) return all;
    if (bang) {
      const src = IMAGE.test(path) && ctx.image(path);
      return src ? `\u0001${text.replace(/\|\d+(x\d+)?$/, '')}\u0002${src}\u0001` : all;
    }
    if (!NOTE.test(path)) return all;
    const to = noteTarget(path, ctx) + (hash && !hash.startsWith('^') ? `#${decode(hash)}` : '');
    return `[[${to}${text && text !== to ? `|${text}` : ''}]]`;
  });
  s = s.split('\n').map(pictureLines).join('\n');
  return s.replace(/\u0003(\d+)\u0003/g, (_, i: string) => code[+i]);
}

/**
 * A [[link]]'s inside (`a note#a heading|what shows`) as notex's: to the note here by its name
 * (with its folders when the vault has another note of that name), a block's ^id left off.
 * Null: nothing to link to.
 */
function wikiLink(inner: string, from: string, ctx: VaultContext): string | null {
  // (in a table, the bar before what shows is written \|)
  const bar = inner.search(/\\?\|/);
  const target = bar < 0 ? inner : inner.slice(0, bar);
  const shown = bar < 0 ? '' : inner.slice(bar);
  const hash = target.indexOf('#');
  const name = (hash < 0 ? target : target.slice(0, hash)).trim();
  let heading = hash < 0 ? '' : target.slice(hash + 1).trim();
  if (heading.startsWith('^')) heading = '';
  // (a heading's heading: Obsidian's [[a note#part#sub]]; notex finds the last)
  heading = heading.split('#').pop()!.trim();
  if (!name && !heading) return shown ? shown.replace(/^\\?\|/, '') : null;
  let to = '';
  if (name) {
    const path = ctx.files.find(name, from);
    if (path && NOTE.test(path)) to = noteTarget(path, ctx);
    // (a note not written yet: by its name, in the vault's folder if it has folders; an attachment: as it's written)
    else if (path) return null;
    else to = name.includes('/') ? cleanPath(`${ctx.folder}/${name.replace(NOTE, '')}`) : name.replace(NOTE, '');
  }
  return `[[${to}${heading ? `#${heading}` : ''}${shown}]]`;
}

/** A line with pictures in it: each picture on a line of its own (in the same quote or callout), the text round them on theirs. */
function pictureLines(line: string): string {
  if (!line.includes('\u0001')) return line;
  const pre = /^[ \t]*(?:>[ \t]?)*/.exec(line)![0];
  const out: string[] = [];
  let at = pre.length;
  const text = (t: string, first: boolean) => {
    // (only a list's marker left: no line for it)
    if (!/^\s*(?:[-*+]|\d+[.)])?\s*$/.test(t)) out.push(pre + (first ? t : t.trimStart()));
  };
  for (const m of line.matchAll(PIC)) {
    text(line.slice(at, m.index), at === pre.length);
    out.push(`${pre}![${m[1].replace(/[[\]]/g, '')}](${m[2].replace(/ /g, '%20')})`);
    at = m.index! + m[0].length;
  }
  text(line.slice(at), false);
  return out.join('\n');
}

/** The pictures a note shows (their paths in the vault), to be read before it's converted. */
export function picturesIn(text: string, from: string, files: VaultFiles): Set<string> {
  const got = new Set<string>();
  obsidianToMarkdown(text, from, {
    files,
    folder: '',
    image: (p) => (got.add(p), 'x'),
  });
  return got;
}

/** A note from the vault, as it's kept here. */
export type ImportedNote = Pick<NoteRow, 'name' | 'folder' | 'updated'> & { doc: Doc };

/**
 * The vault's notes read in, each with its name, folder and when it last changed; those
 * `skip` says are here already (by folder and name) left out. `picture`: an image file's
 * src (a data URL, made smaller if it's large); `said`: told how far it's got.
 */
export async function readVault(
  src: VaultSource,
  opts: { folder: string; skip?: (folder: string, name: string) => boolean; picture: (b: Blob) => Promise<string>; said?: (done: number, of: number) => void },
): Promise<{ notes: ImportedNote[]; same: number; pictures: number; missing: number; bad: string[]; other: number }> {
  const entries = await src.list();
  const files = new VaultFiles(entries.map((e) => e.path));
  const notes = entries.filter((e) => NOTE.test(e.path));
  const out = { notes: [] as ImportedNote[], same: 0, pictures: 0, missing: 0, bad: [] as string[], other: 0 };
  // (attachments that aren't notes or pictures: PDFs, canvases…; not read)
  const shown = new Set<string>();
  const srcs = new Map<string, string | undefined>();
  for (const [k, e] of notes.entries()) {
    opts.said?.(k, notes.length);
    const name = baseOf(e.path).replace(NOTE, '');
    const folder = cleanPath(`${opts.folder}/${dirOf(e.path)}`);
    if (opts.skip?.(folder, name)) {
      out.same++;
      continue;
    }
    try {
      const text = await src.text(e.path);
      for (const p of picturesIn(text, e.path, files)) {
        shown.add(p);
        if (srcs.has(p)) continue;
        try {
          srcs.set(p, await opts.picture(new Blob([await src.bytes(p)], { type: imageType(p) })));
          out.pictures++;
        } catch {
          srcs.set(p, undefined);
          out.missing++;
        }
      }
      const md = obsidianToMarkdown(text, e.path, { files, folder: opts.folder, image: (p) => srcs.get(p) });
      out.notes.push({ name, folder, updated: e.time, doc: markdownToDoc(md) });
    } catch {
      out.bad.push(e.path);
    }
  }
  out.other = entries.filter((e) => !NOTE.test(e.path) && !shown.has(e.path) && !IMAGE.test(e.path)).length;
  return out;
}

/** A note read in, as a row to keep (a new id; named by its file, as Obsidian names it). */
export function noteRow(n: ImportedNote): NoteRow {
  return { id: crypto.randomUUID(), name: n.name, title: titleOf(n.doc), updated: n.updated, doc: serialize(n.doc), folder: n.folder };
}

// ── the vault on disk ──

/** A vault on the desktop: a folder's path, read through the app's commands. */
export class DesktopVault implements VaultSource {
  constructor(readonly root: string) {}
  get name() {
    return this.root.split(/[\\/]/).filter(Boolean).pop() ?? 'Obsidian';
  }
  private at = (path: string) => `${this.root.replace(/[\\/]+$/, '')}/${path}`;
  private async invoke<T>(cmd: string, args: Record<string, unknown>) {
    return (await import('@tauri-apps/api/core')).invoke<T>(cmd, args);
  }
  async list() {
    return (await this.invoke<[string, number][]>('list_tree', { root: this.root })).map(([path, time]) => ({ path, time }));
  }
  text(path: string) {
    return this.invoke<string>('read_note', { path: this.at(path) });
  }
  async bytes(path: string) {
    return new Blob([await this.invoke<ArrayBuffer>('read_bytes', { path: this.at(path) })], { type: imageType(path) });
  }
}

type Handle = FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> };

/** A vault in the browser (only for the tests, which stand in for the desktop with `?notesfolder`): a directory handle. */
export class BrowserVault implements VaultSource {
  constructor(readonly handle: FileSystemDirectoryHandle) {}
  get name() {
    return this.handle.name;
  }
  async list() {
    const out: VaultEntry[] = [];
    const walk = async (d: FileSystemDirectoryHandle, rel: string) => {
      for await (const e of (d as Handle).values()) {
        if (e.name.startsWith('.')) continue;
        const path = rel ? `${rel}/${e.name}` : e.name;
        if (e.kind === 'directory') await walk(e as FileSystemDirectoryHandle, path);
        else out.push({ path, time: (await (e as FileSystemFileHandle).getFile()).lastModified });
      }
    };
    await walk(this.handle, '');
    return out;
  }
  private async file(path: string) {
    const ps = path.split('/');
    let d = this.handle;
    for (const p of ps.slice(0, -1)) d = await d.getDirectoryHandle(p);
    return (await d.getFileHandle(ps.at(-1)!)).getFile();
  }
  async text(path: string) {
    return (await this.file(path)).text();
  }
  async bytes(path: string) {
    return new Blob([await (await this.file(path)).arrayBuffer()], { type: imageType(path) });
  }
}
