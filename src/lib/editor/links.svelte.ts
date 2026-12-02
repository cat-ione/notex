// Links and tags in the text: a web address opened in the browser, [[a note]] opened (made if
// there's none yet), a #tag's notes listed. Part of the Editor (see editor.svelte.ts).

import * as F from '../files';
import * as L from '../library';
import { parseInline, type Link, type Tag } from '../markdown';
import { block, chars, uid, type Doc } from '../model';
import type { Editor, Pos } from '../editor.svelte';
import { plainText } from '../editor.svelte';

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
    if (!l) return this.openTagAt(pos);
    if (l.note) void this.openNoteNamed(l.to);
    else void F.openUrl(l.to);
    return true;
  }

  /** The tag at a caret position (#calculus), if any. */
  tagAt(pos: Pos): Tag | null {
    const blk = this.ed.doc.blocks[pos.b];
    if (!blk || blk.kind === 'code' || blk.kind === 'fence') return null;
    return parseInline(plainText(blk.items)).tags.find((t) => t.start <= pos.o && pos.o <= t.end) ?? null;
  }

  /**
   * A tag clicked: the notes with it (in the browser, the list of notes filtered by it; on the
   * desktop, where else it is in this note). False: no tag there.
   */
  openTagAt(pos: Pos): boolean {
    const t = this.tagAt(pos);
    if (!t) return false;
    this.showTag(t.name);
    return true;
  }

  /** The notes with a tag: the list of notes, filtered by it (on the desktop, finding it in this note). */
  showTag(name: string) {
    if (F.isDesktop()) return void this.ed.finder.findText(`#${name}`);
    this.ed.notesQuery = `#${name}`;
    this.ed.showNotes = true;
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
    const b = this.ed.doc.blocks.findIndex((blk) => /^h[1-3]$/.test(blk.kind) && plainText(blk.items).replace(/^#+\s*/, '').replace(/\s*\{(?:-|\.unnumbered)\}\s*$/, '').trim().toLowerCase() === want);
    if (b < 0) return this.ed.flash(`no heading called “${name.trim()}” here`);
    this.ed.sections.goToBlock(b);
  }

  private async openNote(name: string) {
    const want = name.trim().toLowerCase();
    if (F.isDesktop()) {
      if (!this.ed.file.path) return this.ed.flash('save this note first: [[links]] point to notes in the same folder');
      const path = F.siblingPath(this.ed.file.path, name.trim());
      let doc: Doc;
      try {
        doc = await F.readNote(path);
      } catch {
        return this.ed.flash(`no note called “${name}” next to this one`);
      }
      if (!(await this.ed.files.okToReplace())) return;
      this.ed.load(doc, { path, name: F.baseName(path) });
      return;
    }
    const notes = await L.listNotes();
    const hit = notes.find((n) => n.name.toLowerCase() === want) ?? notes.find((n) => L.shownName(n).toLowerCase() === want || n.title.toLowerCase() === want);
    if (hit) return void (await this.ed.files.openKept(hit.id));
    await this.ed.files.persist();
    this.ed.load({ blocks: [block(chars('# ' + name.trim())), block()], arrows: [], marks: [] }, { path: null, name: name.trim(), id: uid() });
    this.ed.b = 1;
    this.ed.o = 0;
    this.ed.touch();
    await this.ed.files.keepInBrowser();
    this.ed.flash(`a new note: ${name.trim()}`);
  }
}
