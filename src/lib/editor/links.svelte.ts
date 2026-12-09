// Links in the text: a web address opened in the browser, [[a note]] opened (made if there's
// none yet). Part of the Editor (see editor.svelte.ts).

import * as F from '../files';
import * as L from '../library';
import { oneNote, usesLibrary } from '../vault.svelte';
import { headingText, parseInline, type Link } from '../markdown';
import { block, chars, isRefItem, noteId } from '../model';
import type { Editor } from '../editor.svelte';
import { type Pos, plainText } from './shared';

export class Links {
  constructor(private ed: Editor) {}

  /** The link at a caret position, if any. */
  linkAt(pos: Pos): Link | null {
    const blk = this.ed.doc.blocks[pos.b];
    if (!blk || blk.kind === 'code' || blk.kind === 'fence') return null;
    return parseInline(plainText(blk.items)).links.find((l) => l.start <= pos.o && pos.o <= l.end) ?? null;
  }

  /** Open the link at `pos`: a web address in the browser, [[a note]] by its name. False: none there. */
  openLinkAt(pos: Pos): boolean {
    const l = this.linkAt(pos);
    if (!l) return this.followNoteAt(pos);
    // (links between notes off in this note: said so; [[#a heading]] stays in it, so still goes)
    if (l.note) void (this.toNote(l.to) || this.openNoteNamed(l.to));
    else void F.openUrl(l.to);
    return true;
  }

  /** What's at the caret opened, as ctrl+click does: a link, a footnote, a citation or a reference to a formula. */
  openAtCaret() {
    const { b, o } = this.ed, items = this.ed.doc.blocks[b]?.items ?? [];
    const ref = [items[o], items[o - 1]].find(isRefItem);
    if (ref) this.ed.refs.followRef(ref.root[0].ref!);
    else if (!this.openLinkAt({ b, o })) this.ed.flash('no link here: put the caret in one first');
  }

  /**
   * A footnote or a citation at `pos` ([^1], [@rudin]): to where it's written out, or from
   * there back to where it's first used. False: none there.
   */
  followNoteAt(pos: Pos): boolean {
    const blk = this.ed.doc.blocks[pos.b];
    if (!blk || blk.kind === 'code' || blk.kind === 'fence') return false;
    const r = parseInline(plainText(blk.items)).refs.find((r) => r.start <= pos.o && pos.o <= r.end);
    if (!r) return false;
    const blocks = this.ed.doc.blocks;
    for (let b = 0; b < blocks.length; b++) {
      const k = blocks[b].kind;
      if (k === 'code' || k === 'fence' || !blocks[b].items.some((it) => it.t === 'c' && (it.fn || it.cn))) continue;
      const at = parseInline(plainText(blocks[b].items)).refs.find((x) => x.kind === r.kind && x.key === r.key && x.def !== r.def);
      if (at) {
        this.ed.sections.goToBlock(b);
        // (after it: past the reference, or at the start of what's written out)
        this.ed.o = at.end;
        return true;
      }
    }
    this.ed.flash(r.def ? 'it isn’t used anywhere' : r.kind === 'foot' ? `no footnote written out for [^${r.key}]: add a line starting [^${r.key}]:` : `no source written out for [@${r.key}]: add a line starting [@${r.key}]:`);
    return true;
  }

  /** A [[link]] at `pos` opened in a pane beside this one (shift+ctrl+click). False: no link to a note there. */
  openLinkInPane(pos: Pos): boolean {
    const l = this.linkAt(pos);
    if (!l?.note) return false;
    if (!this.toNote(l.to)) void this.ed.ws.openNoteInPane(l.to);
    return true;
  }

  /** Whether a [[link]] goes to another note while this note has links between notes off (said so). */
  private toNote(link: string): boolean {
    return !link.startsWith('#') && !this.ed.allowed('links');
  }

  /**
   * [[a note]]: the note of that name (in the browser, one kept here, made if there's none
   * yet; on the desktop, its file next to this note's).
   */
  async openNoteNamed(link: string) {
    // [[a note#a heading]]: that heading in it; [[#a heading]]: in this note
    const hash = link.indexOf('#'), name = hash < 0 ? link : link.slice(0, hash), heading = hash < 0 ? '' : link.slice(hash + 1).trim();
    if (!name.trim()) return void (heading && this.goToHeading(heading));
    const before = this.ed.doc;
    await this.openNote(name);
    if (heading && this.ed.doc !== before) this.goToHeading(heading);
  }

  /** Go to the heading called `name` (its words, without its #s), else say there's none. */
  goToHeading(name: string) {
    const want = name.trim().toLowerCase();
    const b = this.ed.doc.blocks.findIndex((blk) => /^h[1-3]$/.test(blk.kind) && headingText(blk.items).toLowerCase() === want);
    if (b < 0) return this.ed.flash(`no heading called “${name.trim()}” here`);
    this.ed.sections.goToBlock(b);
  }

  private async openNote(name: string) {
    const want = name.trim().toLowerCase();
    if (oneNote()) return this.ed.flash('the web version holds one note at a time: links between notes open in the desktop app');
    if (!usesLibrary()) {
      if (!this.ed.file.path) return this.ed.flash('save this note first, since [[links]] open notes in the same folder');
      const path = F.siblingPath(this.ed.file.path, name.trim());
      let opened: Awaited<ReturnType<typeof F.openPath>>;
      try {
        // (the desktop app lets the window use only files picked, and ones beside them it's linked to)
        await F.allowBeside(this.ed.file.path, path);
        opened = await F.openPath(path);
      } catch {
        return this.ed.flash(`no note called “${name}” next to this one`);
      }
      if (!(await this.ed.files.okToReplace())) return;
      this.ed.load(opened.doc, opened.file);
      return;
    }
    // ([[a folder/a note]]: the one in that folder; a name alone, the one nearest this note's folder)
    const slash = want.lastIndexOf('/'), folder = slash < 0 ? null : want.slice(0, slash), bare = want.slice(slash + 1).trim();
    const here = this.ed.file.folder ?? '';
    const notes = (await L.listNotes())
      .filter((n) => folder === null || n.folder.toLowerCase() === folder)
      .sort((a, b) => Number(b.folder === here) - Number(a.folder === here));
    const hit = notes.find((n) => n.name.toLowerCase() === bare) ?? notes.find((n) => L.shownName(n).toLowerCase() === bare || n.title.toLowerCase() === bare);
    if (hit) return void (await this.ed.files.openKept(hit.id));
    if (!(await this.ed.files.leave())) return;
    const named = name.trim().slice(slash + 1).trim();
    const into = folder === null ? here : (await L.listFolders()).find((f) => f.toLowerCase() === folder) ?? L.cleanPath(name.trim().slice(0, slash));
    this.ed.load({ blocks: [block(chars('# ' + named)), block()], arrows: [], marks: [] }, { path: null, name: named, id: noteId(), folder: into });
    this.ed.b = 1;
    this.ed.o = 0;
    this.ed.touch();
    await this.ed.files.keepInBrowser();
    this.ed.flash(`new note “${named}”${into ? ` in ${into}` : ''}`);
  }
}
