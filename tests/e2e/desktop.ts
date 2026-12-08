// The desktop app, stood in for in the browser tests: the page finds Tauri's `invoke`, answered
// here by a disk kept in the test (so it outlives a reload), which treats names as Windows does:
// capitals don't matter, a folder's last dots are dropped, and \ is a separator.
import type { Page } from '@playwright/test';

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

  invoke(cmd: string, a: Args): unknown {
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
      case 'plugin:dialog|open':
        this.makeDirs(this.pick);
        return this.pick;
      case 'plugin:dialog|save':
        return this.pick;
      case 'plugin:dialog|ask':
      case 'plugin:dialog|confirm':
        return true;
      case 'plugin:dialog|message':
        return a.buttons?.OkCancelCustom?.[0] ?? a.okLabel ?? 'Ok';
      default:
        return null;
    }
  }
}

/** The desktop app opened on an empty note (`root`: its notes folder, chosen before). */
export async function openDesktop(page: Page, disk: Disk, root?: string) {
  await page.exposeFunction('__invoke', (cmd: string, args: Args) => {
    try {
      return { ok: disk.invoke(cmd, args ?? {}) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  });
  await page.addInitScript((root) => {
    if (!location.protocol.startsWith('http')) return;
    const w = window as any;
    w.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      invoke: async (cmd: string, args: unknown) => {
        const r = await w.__invoke(cmd, args);
        if (r.error) throw r.error;
        return r.ok;
      },
    };
    localStorage.setItem('notex.onboarded', '1');
    if (root && !localStorage.getItem('notex.root')) localStorage.setItem('notex.root', root);
  }, root);
  if (root) disk.makeDirs(root);
  await page.goto('/?lab&blank');
  await ready(page);
}

export async function ready(page: Page) {
  await page.waitForFunction(() => (window as any).__nx);
  await page.waitForTimeout(200);
}

/** A note file's text, with these lines. */
export const noteFile = (...lines: string[]) => JSON.stringify({ format: 'notex', version: 3, blocks: lines.map((l) => ({ kind: 'p', content: [l] })), arrows: [] });
