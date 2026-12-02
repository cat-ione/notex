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
    if (!l) return this.openTagAt(pos) || this.followNoteAt(pos);
    if (l.note) void this.openNoteNamed(l.to);
    else void F.openUrl(l.to);
    return true;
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
    void this.ed.ws.openNoteInPane(l.to);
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
      if (!this.ed.file.path) return this.ed.flash('save this note first, since [[links]] open notes in the same folder');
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
    this.ed.flash(`new note “${name.trim()}”`);
  }
}
