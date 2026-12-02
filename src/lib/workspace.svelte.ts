// The window: panes side by side, each a note being edited (an Editor of its own) or a PDF's
// pages to read, one of them active; and what all of them share: the settings for all notes,
// the panels (settings, the notes, help), the toolbar and status bar (for the active pane),
// and which way things were last done (keys or the mouse; a mouse, pen or finger).

import * as C from './config';
import { Editor } from './editor.svelte';
import type { Page } from './slides';

/** A pane: a note's editor, or a PDF's pages (`pdf`: where they're kept, see pdfstore.ts). */
export type Pane = { id: string; width: number } & ({ kind: 'note'; ed: Editor } | { kind: 'pdf'; name: string; pages: Page[]; pdf?: string });

let n = 0;
export const paneId = () => `p${Date.now().toString(36)}${(n++).toString(36)}`;

export class Workspace {
  /** The panes, left to right. */
  panes = $state<Pane[]>([]);
  /** The pane keys go to. */
  activeId = $state('');
  /** The note pane last active: what the toolbar and status bar are for while a PDF is. */
  private noteId = $state('');

  /** The settings for all notes (what's saved in the config). */
  globalConfig = $state<C.Config>(C.DEFAULT_CONFIG);
  showHelp = $state(false);
  showSettings = $state(false);
  settingsEditing = $state(false);
  /** Which page of the settings panel: the main list, or the substitutions. */
  settingsView = $state<'main' | 'subs'>('main');
  /** Which settings the panel shows: the app's, those for all notes, or this note's own. */
  settingsTab = $state<'app' | 'all' | 'note'>('all');
  /** Browser: the list of notes is open (ctrl+o). */
  showNotes = $state(false);
  /** What the list of notes opens filtered by (a tag clicked: #calculus), once. */
  notesQuery = $state('');
  /** Focus mode (ctrl+shift+f, \focus): the bars hidden, and (ui.focusFade) all but the caret's paragraph faded. */
  focus = $state(false);
  /** What was used last, keys or the mouse: hints show the way that fits (keys, or what to click). */
  input = $state<'keys' | 'mouse'>('keys');
  /** What the last press was made with: a mouse, a pen, a finger (a pen or finger gets bigger handles, the ⋯ on a selection). */
  pointer = $state<'mouse' | 'pen' | 'touch'>('mouse');

  constructor() {
    const ed = new Editor(this, { restore: true });
    const id = paneId();
    this.panes = [{ id, width: 1, kind: 'note', ed }];
    this.activeId = this.noteId = id;
  }

  get activePane(): Pane | undefined {
    return this.panes.find((p) => p.id === this.activeId);
  }

  /** The note being edited: the active pane's, or (a PDF active) the note pane last active. */
  get ed(): Editor {
    const p = this.activePane;
    if (p?.kind === 'note') return p.ed;
    const last = this.panes.find((q) => q.id === this.noteId);
    return last?.kind === 'note' ? last.ed : (this.panes.find((q) => q.kind === 'note') as Extract<Pane, { kind: 'note' }>).ed;
  }

  /** Every note pane's editor. */
  get editors(): Editor[] {
    return this.panes.flatMap((p) => (p.kind === 'note' ? [p.ed] : []));
  }

  /** The pane an editor is in. */
  paneOf(ed: Editor): Pane | undefined {
    return this.panes.find((p) => p.kind === 'note' && p.ed === ed);
  }

  /** Keys to this pane from now on (its typing settings in effect: they're the math editor's, shared). */
  activate(id: string) {
    const p = this.panes.find((q) => q.id === id);
    if (!p || id === this.activeId) return;
    this.activeId = id;
    if (p.kind === 'note') {
      this.noteId = id;
      p.ed.applyTyping();
    }
  }

  async loadConfig() {
    const { config, error } = await C.loadConfig();
    this.globalConfig = config;
    for (const ed of this.editors) ed.configChanged();
    if (error) this.ed.flash(error);
  }
}
