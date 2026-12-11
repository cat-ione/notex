// Images in a note: a block of their own (a figure with a caption under it), or small ones in
// a line of text; from a file, a link, or markdown typed as ![caption](address); placed across
// the page, or with the text wrapping round them. Part of the Editor (see editor.svelte.ts).

import { imageSrc, pickImageFiles, isImageSrc } from '../images';
import { fetchImage, isDesktop } from '../files';
import { OBJ } from '../markdown';
import { block, ch, chars, isFigure, type Char, type Id, spliceItems, setItem, charWith, itemList } from '../model';
import type { Editor } from '../editor.svelte';
import { plainText } from './shared';

/** ![caption](address) at the end of what's typed (1: the caption, 2: the address). */
const MD_IMAGE = /!\[([^\]\n]*)\]\(([^)\s]+)\)$/;

export class NoteImages {
  constructor(private ed: Editor) {}

  /**
   * Images put in at the caret, each a block of its own (an empty line becomes them; a line
   * with text is split around them), and typing goes on after them. Their blocks.
   */
  place(got: { src: string; w?: number; caption?: string }[]) {
    if (!got.length || this.ed.noteEd.note || !this.ed.allowed('typing')) return [];
    const imgs = got.map(({ src, w, caption }) => Object.assign(block(chars(caption ?? ''), 'img'), { src }, w ? { w } : {}));
    this.ed.withFrame(() => {
      if (this.ed.mode === 'math') this.ed.exitMath(true);
      if (this.ed.mode !== 'text') this.ed.setMode('text');
      this.ed.checkpoint();
      this.ed.deleteSelection();
      const blk = this.ed.blk;
      const blocks = this.ed.doc.blocks;
      if (!blk.items.length && !isFigure(blk.kind)) {
        // an empty line: the images, then the line to go on typing on
        blocks.splice(this.ed.b, 0, ...imgs);
        this.ed.b += imgs.length;
      } else if (this.ed.o === 0 && !isFigure(blk.kind)) {
        blocks.splice(this.ed.b, 0, ...imgs);
        this.ed.b += imgs.length;
      } else {
        const rest = spliceItems(blk, this.ed.o, Infinity);
        blocks.splice(this.ed.b + 1, 0, ...imgs, block(rest));
        this.ed.b += imgs.length + 1;
      }
      this.ed.o = 0;
      this.ed.anchor = null;
      this.ed.touch();
    });
    return imgs;
  }

  /** Image files read, each as something to put in (one that can't be read: said so, left out). */
  private async read(files: Blob[]) {
    const got: { src: string; w: number }[] = [];
    for (const f of files) {
      try {
        got.push(await imageSrc(f));
      } catch {
        this.ed.flash("couldn't read that image");
      }
    }
    return got;
  }

  /** Image files put in at the caret, each a block of its own. */
  async insert(files: Blob[]) {
    this.place(await this.read(files));
  }

  // ── in a line of text ──

  /** \inlineimage: image files to put in the line at the caret, each the height of the text. */
  async chooseInline() {
    const files = await pickImageFiles();
    if (files.length) this.inline((await this.read(files)).map((g) => g.src));
  }

  /** A character for an image in a line (its `src`; shown the height of the text). */
  private imageChar(src: string): Char {
    return Object.assign(ch(OBJ), { src });
  }

  /** Images put in the line at the caret, each a character of it. */
  inline(srcs: string[]) {
    if (!srcs.length || this.ed.noteEd.note || !this.ed.allowed('typing')) return;
    this.ed.withFrame(() => {
      if (this.ed.mode === 'math') this.ed.exitMath(true);
      if (this.ed.mode !== 'text') this.ed.setMode('text');
      if (isFigure(this.ed.blk.kind)) return this.ed.flash('put the caret in a line of text first');
      this.ed.checkpoint();
      this.ed.deleteSelection();
      spliceItems(this.ed.blk, this.ed.o, 0, srcs.map((s) => this.imageChar(s)));
      this.ed.o += srcs.length;
      this.ed.touch();
    });
  }

  // ── from a link, or from markdown ──

  /** \imagelink: the field asking for an image's address, under the caret (or where it's opened from). */
  askLink(at?: { x: number; y: number }) {
    const c = this.ed.caret?.r, page = this.ed.page?.getBoundingClientRect();
    const where = at ?? (c && page ? { x: page.left + c.x, y: page.top + c.y + c.h + 6 } : { x: 120, y: 120 });
    this.ed.menus.ask = { ...where, label: 'image address', placeholder: 'https://… an image’s address', hint: 'enter puts it in · esc closes', url: true, done: (v) => this.fromLink(v) };
  }

  /** An image from its address, put in at the caret as a block (kept in the note if it can be fetched). */
  fromLink(address: string) {
    const url = address.trim();
    if (!isImageSrc(url)) return this.ed.flash('that isn’t a link to an image (it starts https://)');
    const [img] = this.place([{ src: url }]);
    if (img) void this.keep(img.id, url);
  }

  /**
   * An image at a web address fetched and kept in the note, so it shows offline and in a PDF;
   * where the site doesn't allow that, it stays a link (and says so).
   */
  private async keep(at: Id, url: string) {
    if (!/^https?:/i.test(url)) return;
    let got: { src: string; w: number } | null = null;
    try {
      got = await imageSrc(await fetchImage(url));
    } catch {}
    // (the desktop app can't show an image from a link: there it only shows once it's kept)
    if (!got) return this.ed.flash(isDesktop() ? 'couldn’t fetch that image: check the address, or save it and paste it in' : 'that site doesn’t let notex keep its image: it shows from the link while you’re online');
    const { src, w } = got;
    this.ed.withFrame(() => {
      for (const blk of this.ed.doc.blocks) {
        if (blk.id === at && blk.src === url) {
          blk.src = src;
          blk.w ??= w;
          this.ed.forgetBlock(blk);
        }
        blk.items.forEach((it, o) => {
          if (it.id === at && it.t === 'c' && it.src === url) {
            setItem(blk, o, charWith(it, { src }));
            this.ed.forgetBlock(blk);
          }
        });
      }
      this.ed.touch();
    });
  }

  /**
   * ![caption](address) just typed (the caret after it): an image. Alone on its line, the line
   * becomes the image, the caption under it; in a line of text, an image in the line.
   */
  markdownAt(b: number, o: number): boolean {
    const blk = this.ed.doc.blocks[b];
    if (!blk || blk.kind !== 'p' || this.ed.noteEd.note) return false;
    const before = plainText(blk.items.slice(0, o));
    const m = MD_IMAGE.exec(before);
    if (!m || !isImageSrc(m[2])) return false;
    const start = o - m[0].length, url = m[2];
    if (start === 0 && o === blk.items.length) {
      // (its line: the image, the caption the line's text, the line to go on typing on after it)
      const caption = blk.items.slice(2, 2 + m[1].length);
      blk.kind = 'img';
      blk.src = url;
      blk.items = itemList(caption);
      this.ed.doc.blocks.splice(b + 1, 0, block());
      this.ed.b = b + 1;
      this.ed.o = 0;
      this.ed.forgetBlock(blk);
      void this.keep(blk.id, url);
    } else {
      const c = this.imageChar(url);
      spliceItems(blk, start, m[0].length, [c]);
      if (this.ed.b === b) this.ed.o = start + 1;
      this.ed.forgetBlock(blk);
      void this.keep(c.id, url);
    }
    return true;
  }

  /** Markdown images pasted in (blocks from `a` to `z`): each one's an image. */
  markdownIn(a: number, z: number) {
    for (let b = Math.max(0, a); b <= z && b < this.ed.doc.blocks.length; b++) {
      const blk = this.ed.doc.blocks[b];
      if (blk.kind !== 'p') continue;
      // (from the end back, so what's turned into an image doesn't move what's before it)
      const text = plainText(blk.items);
      const all = [...text.matchAll(/!\[([^\]\n]*)\]\(([^)\s]+)\)/g)].reverse();
      for (const m of all) this.markdownAt(b, m.index! + m[0].length);
    }
  }

  // ── wrapping ──

  /** The image at the caret with the text wrapping round it, at the left or the right (null: on a line of its own). */
  wrap(side: 'left' | 'right' | null) {
    const blk = this.ed.blk;
    if (blk.kind !== 'img') return this.ed.flash('put the caret on an image first');
    this.ed.checkpoint();
    if (side) blk.float = side;
    else delete blk.float;
    this.ed.forgetBlock(blk);
  }
}
