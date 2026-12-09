// The desktop app, stood in for in the browser tests: the page finds Tauri's `invoke`, answered
// here by a disk kept in the test (so it outlives a reload), which treats names as Windows does:
// capitals don't matter, a folder's last dots are dropped, and \ is a separator. As the app does
// (src-tauri/src/grants.rs), it lets the page use only files and folders picked in its dialogs, or
// handed over once on the first start (what an older notex had open).
import type { Page } from '@playwright/test';

import { until } from './helpers';
type Args = Record<string, any>;

export class Disk {
  files = new Map<string, { path: string; text: string; time: number }>();
  dirs = new Map<string, string>();
  /** Writing fails, with this said (a full disk, a file another program holds). */
  full = '';
  /** How many more files can be written before that (the disk filling up). */
  room = 0;
  /** The folder the next folder dialog picks, and the file the next file dialog does. */
  pick = 'C:/notes';
  /** Images at web addresses, as fetch_image fetches them (none here: it couldn't). */
  web = new Map<string, { type: string; bytes: number[] }>();
  /** The addresses fetch_image was asked for. */
  fetched: string[] = [];
  /** Commands answered only after this many milliseconds (a slow disk). */
  slow = new Map<string, number>();
  /** The window closed (by the page, as Tauri lets only it close it while it listens), and how often the page said it heard it being asked to. */
  closed = false;
  heard = 0;
  /** The questions asked (yes or no, in the system's dialog), and the answer to them. */
  asked: string[] = [];
  answer = true;
  /** The files and folders the page may use (see grants.rs), and whether none were handed over yet. */
  grantedFiles = new Set<string>();
  grantedDirs = new Set<string>();
  fresh = true;
  /** The paths the page was refused. */
  refused: string[] = [];
  private clock = 1_700_000_000_000;

  private norm(path: string): string {
    const out: string[] = [];
    for (const p of path.replace(/\\/g, '/').split('/')) {
      if (p === '..') out.pop();
      else if (p && p !== '.') out.push(p.replace(/[. ]+$/, ''));
    }
    return out.join('/');
  }
  private key = (path: string) => this.norm(path).toLowerCase();
  /** A path as the app's grants compare it (src-tauri/src/grants.rs): exactly, capitals and all; / and \ alike, and a . left out. */
  private exact = (path: string) => path.replace(/\\/g, '/').split('/').filter((p, k) => (p || !k) && p !== '.').join('/');
  makeDirs(path: string) {
    const ps = this.norm(path).split('/');
    for (let k = 1; k <= ps.length; k++) {
      const d = ps.slice(0, k).join('/');
      if (!this.dirs.has(d.toLowerCase())) this.dirs.set(d.toLowerCase(), d);
    }
  }
  /** A file written, as another program would. */
  put(path: string, text: string) {
    const p = this.norm(path);
    this.makeDirs(p.slice(0, p.lastIndexOf('/')));
    // (written to a file beside it and renamed over it: the name is the new one's)
    this.files.set(p.toLowerCase(), { path: p, text, time: (this.clock += 10) });
  }
  text = (path: string) => this.files.get(this.key(path))?.text;
  names = () => [...this.files.values()].map((f) => f.path).sort();
  /** A folder moved or renamed, as in the file manager. */
  moveDir(from: string, to: string) {
    const a = this.norm(from), b = this.norm(to), under = (p: string) => p.toLowerCase() === a.toLowerCase() || p.toLowerCase().startsWith(a.toLowerCase() + '/');
    for (const [k, f] of [...this.files]) if (under(f.path)) this.files.delete(k), this.files.set((b + f.path.slice(a.length)).toLowerCase(), { ...f, path: b + f.path.slice(a.length) });
    for (const [k, d] of [...this.dirs]) if (under(d)) this.dirs.delete(k), this.makeDirs(b + d.slice(a.length));
  }

  /** A path the page may use: a file picked, or in a folder picked (`dir`: a folder picked, or in one). */
  allowed(path: string, dir = false): boolean {
    const k = this.exact(path);
    const ok = !path.split(/[\\/]/).includes('..') && ((!dir && this.grantedFiles.has(k)) || [...this.grantedDirs].some((d) => k === d || k.startsWith(d + '/')));
    if (!ok) this.refused.push(path);
    return ok;
  }
  /** A file or folder the page may use from now on (picked in a dialog, or before). */
  grant(path: string, dir = false) {
    (dir ? this.grantedDirs : this.grantedFiles).add(this.exact(path));
  }

  invoke(cmd: string, a: Args): unknown {
    const refuse = (p: string) => new Error(`notex can't use ${p}: it isn't a file you opened or saved, or in a folder you picked`);
    if (['read_note', 'write_note', 'note_time', 'write_bytes', 'read_bytes', 'save_pdf', 'keep_beside'].includes(cmd) && !this.allowed(a.path)) throw refuse(a.path);
    if ((cmd.startsWith('vault_') || cmd === 'list_tree') && !this.allowed(a.root, true)) throw refuse(a.root);
    // (in the notes folder: it has to be there, and the path stay in it, as src-tauri checks)
    if (cmd.startsWith('vault_') && cmd !== 'vault_list') {
      if (!this.dirs.has(this.key(a.root))) throw new Error(`the folder ${a.root} isn't there`);
      const at = (p: string) => {
        if (!p || /^[\\/]/.test(p) || p.split(/[\\/]/).includes('..')) throw new Error(`${p} isn't a place in the notes folder`);
        return `${a.root}/${p}`;
      };
      a = cmd === 'vault_rename' ? { from: at(a.from), to: at(a.to) } : { ...a, path: at(a.path) };
    }
    switch (cmd) {
      case 'read_note':
      case 'vault_read': {
        const t = this.text(a.path);
        if (t === undefined) throw new Error(`could not read ${a.path}`);
        return t;
      }
      case 'write_note':
      case 'vault_write':
        if (this.full && this.room-- <= 0) throw new Error(this.full);
        this.put(a.path, a.contents);
        return cmd === 'vault_write' ? this.files.get(this.key(a.path))!.time : null;
      case 'note_time':
      case 'vault_time':
        return this.files.get(this.key(a.path))?.time ?? null;
      case 'vault_rename': {
        const f = this.files.get(this.key(a.from));
        if (!f) return this.moveDir(a.from, a.to);
        this.files.delete(this.key(a.from));
        this.files.set(this.key(a.to), { ...f, path: this.norm(a.to) });
        return null;
      }
      case 'vault_remove':
        this.files.delete(this.key(a.path));
        return null;
      case 'vault_make_dir':
        this.makeDirs(a.path);
        return null;
      case 'vault_remove_dir': {
        const k = this.key(a.path);
        if ([...this.files.keys(), ...this.dirs.keys()].some((f) => f.startsWith(k + '/'))) return false;
        return this.dirs.delete(k);
      }
      case 'vault_list': {
        const root = this.key(a.root);
        if (!this.dirs.has(root)) throw new Error(`could not read ${a.root}`);
        const inside = (p: string) => p.toLowerCase().startsWith(root + '/') && !/\/\./.test(p.slice(root.length));
        const rel = (p: string) => p.slice(root.length + 1);
        return { files: [...this.files.values()].filter((f) => inside(f.path) && /\.ntx$/i.test(f.path)).map((f) => [rel(f.path), f.time]), dirs: [...this.dirs.values()].filter(inside).map(rel) };
      }
      case 'closing_heard':
        this.heard++;
        return null;
      case 'plugin:window|destroy':
        this.closed = true;
        return null;
      case 'grant_beside': {
        // (a .ntx file there already, in the same folder as one the page may use)
        const dir = (p: string) => this.key(p).replace(/\/[^/]*$/, '');
        if (!this.allowed(a.path) || !/\.ntx$/i.test(a.beside) || a.beside.split(/[\\/]/).includes('..') || dir(a.beside) !== dir(a.path) || !this.files.has(this.key(a.beside))) throw refuse(a.beside);
        this.grant(a.beside);
        return null;
      }
      case 'grant_known': {
        if (!this.fresh) return false;
        this.fresh = false;
        for (const f of a.files) this.grantedFiles.add(this.exact(f));
        for (const d of a.dirs) this.grantedDirs.add(this.exact(d));
        return true;
      }
      case 'pick_folder':
        this.makeDirs(this.pick);
        this.grant(this.pick, true);
        return this.pick;
      case 'pick_file':
        this.grant(this.pick);
        return this.pick;
      case 'pick_save': {
        const exts: string[] = a.exts ?? [];
        const path = exts.length && !exts.some((e) => this.pick.toLowerCase().endsWith(`.${e}`)) ? `${this.pick}.${exts[0]}` : this.pick;
        this.grant(path);
        return path;
      }
      case 'keep_beside': {
        const stem = `${a.path.replace(/\.ntx$/i, '')} (changed elsewhere)`;
        let copy = `${stem}.ntx`;
        for (let k = 2; this.files.has(this.key(copy)); k++) copy = `${stem} ${k}.ntx`;
        this.put(copy, a.contents);
        this.grant(copy);
        return copy;
      }
      case 'fetch_image': {
        this.fetched.push(a.url);
        const got = this.web.get(a.url);
        if (!got) throw new Error('couldn’t reach it');
        return [...new TextEncoder().encode(`${got.type}\n`), ...got.bytes];
      }
      case 'plugin:dialog|ask':
      case 'plugin:dialog|confirm':
        this.asked.push(a.message);
        return this.answer;
      case 'plugin:dialog|message': {
        // (a question, as the dialog plugin asks one: its yes and no as the buttons)
        const both = a.buttons?.OkCancelCustom;
        if (!both) return a.okLabel ?? 'Ok';
        this.asked.push(a.message);
        return this.answer ? both[0] : both[1];
      }
      default:
        return null;
    }
  }
}

/** The desktop app opened on an empty note (`root`: its notes folder, chosen before). */
export async function openDesktop(page: Page, disk: Disk, root?: string) {
  await page.exposeFunction('__invoke', async (cmd: string, args: Args) => {
    const ms = disk.slow.get(cmd);
    if (ms) await new Promise((r) => setTimeout(r, ms));
    try {
      return { ok: disk.invoke(cmd, args ?? {}) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  });
  await page.addInitScript((root) => {
    if (!location.protocol.startsWith('http')) return;
    const w = window as any;
    // (events: the page's listeners, called as Tauri calls them, see emit)
    const callbacks = new Map<number, (e: unknown) => void>();
    w.__nxListeners = new Map<string, number>();
    w.__nxEmit = (event: string) => callbacks.get(w.__nxListeners.get(event))?.({ event, id: 1, payload: null });
    w.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      transformCallback: (cb: (e: unknown) => void) => {
        const id = callbacks.size + 1;
        callbacks.set(id, cb);
        return id;
      },
      invoke: async (cmd: string, args: any) => {
        if (cmd === 'plugin:event|listen') return w.__nxListeners.set(args.event, args.handler), args.handler;
        if (cmd === 'plugin:event|unlisten') return null;
        const r = await w.__invoke(cmd, args);
        if (r.error) throw r.error;
        // (bytes, as the app sends them)
        return cmd === 'fetch_image' || cmd === 'read_bytes' ? new Uint8Array(r.ok).buffer : r.ok;
      },
    };
    localStorage.setItem('notex.onboarded', '1');
    if (root && !localStorage.getItem('notex.root')) localStorage.setItem('notex.root', root);
  }, root);
  if (root) disk.makeDirs(root);
  await page.goto('/?lab&blank');
  await ready(page);
}

/** The window asked to close (its close button), as Tauri tells the page. */
export async function closeWindow(page: Page) {
  await page.evaluate(() => (window as any).__nxEmit('tauri://close-requested'));
}

export async function ready(page: Page) {
  await until(page, () => (window as any).__nx);
  await page.waitForTimeout(200);
}

/** A note file's text, with these lines. */
export const noteFile = (...lines: string[]) => JSON.stringify({ format: 'notex', version: 3, blocks: lines.map((l) => ({ kind: 'p', content: [l] })), arrows: [] });
