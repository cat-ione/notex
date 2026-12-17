// Keys you can set yourself (settings › keys): every action with a shortcut, where it works,
// and its keys. The editor goes on listening for each action's own key; a key you set is
// read as that one before the editor hears it (`resolve`), and an action's own key, once you
// have given it another, does nothing. What the app shows of its keys (the help, hints,
// tooltips, menus, the palette) is said again with yours (`label`, `relabel`).

import { escapeRegex } from './escape';

/**
 * Where an action works: anywhere in a note, in its text, in a formula, while drawing, or on a
 * selected arrow or shape drawn on the text. (`other`: the palette, choosing an arrow's ends…,
 * where only the actions for anywhere apply.)
 */
export type KeyCtx = 'any' | 'text' | 'math' | 'sketch' | 'style' | 'other';

/** An action: what it's called, where it works, its own keys (the first the one the editor listens for). */
export type KeyAction = { id: string; label: string; ctx: KeyCtx[]; keys: string[]; group: string; select?: true };

/** Keys set for actions, by the action's id (an action not there has its own). */
export type Bound = Record<string, string[]>;

const any: KeyCtx[] = ['any'], text: KeyCtx[] = ['text'], math: KeyCtx[] = ['math'], sketch: KeyCtx[] = ['sketch'], style: KeyCtx[] = ['style'];
const a = (id: string, label: string, ctx: KeyCtx[], keys: string[], group: string, o: { select?: true } = {}): KeyAction => ({ id, label, ctx, keys, group, ...o });

export const KEY_GROUPS = [
  { id: 'app', where: 'anywhere' },
  { id: 'view', where: 'anywhere' },
  { id: 'text', where: 'in text' },
  { id: 'math', where: 'in a formula' },
  { id: 'sketch', where: 'while drawing' },
  { id: 'style', where: 'on a selected arrow or shape' },
] as const;

export const KEY_ACTIONS: KeyAction[] = [
  // notes, and what's open
  a('new', 'new note', any, ['C-n', 'A-n'], 'app'),
  a('open', 'open a note', any, ['C-o'], 'app'),
  a('save', 'save', any, ['C-s'], 'app'),
  a('saveas', 'save as', any, ['C-S-s'], 'app'),
  a('pdf', 'save as a PDF', any, ['C-p'], 'app'),
  a('settings', 'settings', any, ['C-,'], 'app'),
  a('help', 'keyboard shortcuts', any, ['F1', 'C-/'], 'app'),
  a('undo', 'undo', any, ['C-z'], 'app'),
  a('redo', 'redo', any, ['C-y', 'C-S-z'], 'app'),
  a('selectall', 'select all', any, ['C-a'], 'app'),
  a('drawnote', 'draw on the note', any, ['C-S-d'], 'app'),
  a('drawmenu', 'draw menu', ['text', 'math', 'style'], ['C-d'], 'app'),
  // finding, panes, and how it looks
  a('find', 'find', any, ['C-f'], 'view'),
  a('replace', 'find and replace', any, ['C-h'], 'view'),
  a('findnext', 'next match', any, ['F3'], 'view'),
  a('findprev', 'previous match', any, ['S-F3'], 'view'),
  a('spelling', 'next spelling mistake', any, ['F7'], 'view'),
  a('pane', 'a note in a new pane', any, ['C-\\'], 'view'),
  a('duplicate', 'the same note in a second pane', any, ['C-S-\\', 'C-S-|'], 'view'),
  a('paneleft', 'the pane to the left', any, ['C-A-Left'], 'view'),
  a('paneright', 'the pane to the right', any, ['C-A-Right'], 'view'),
  a('explorer', 'notes explorer', any, ['C-S-e'], 'view'),
  a('outline', 'outline', any, ['C-S-o'], 'view'),
  a('focus', 'focus mode', any, ['C-S-f'], 'view'),
  a('scratchpad', 'scratchpad', any, ['A-s'], 'view'),
  a('screenreader', 'screen reader', any, ['A-S-z'], 'view'),
  a('zoomin', 'zoom in', any, ['C-=', 'C-+', 'C-S-+'], 'view'),
  a('zoomout', 'zoom out', any, ['C--'], 'view'),
  a('zoomreset', 'zoom back to 100%', any, ['C-0'], 'view'),
  // text
  a('palette', 'command palette', text, ['C-k'], 'text'),
  a('formula', 'insert a formula', text, ['C-m'], 'text'),
  a('bold', 'bold', text, ['C-b'], 'text'),
  a('italic', 'italic', text, ['C-i'], 'text'),
  a('code', 'inline code', text, ['C-e'], 'text'),
  a('underline', 'underline', text, ['C-u'], 'text'),
  a('strike', 'strikethrough', text, ['C-S-x'], 'text'),
  a('highlight', 'highlight', text, ['C-S-h'], 'text'),
  a('tick', 'tick a checkbox', text, ['C-Enter'], 'text'),
  a('fold', 'fold a section', text, ['C-.'], 'text'),
  a('pin', 'pin a box to the top of the screen', text, ['A-p'], 'text'),
  a('openlink', 'open the link at the caret', text, ['A-Enter'], 'text'),
  a('indent', 'indent (in a table, the next cell)', text, ['Tab'], 'text'),
  a('outdent', 'indent less (in a table, the cell before)', text, ['S-Tab'], 'text'),
  a('moveup', 'move the paragraph up', text, ['A-Up'], 'text'),
  a('movedown', 'move the paragraph down', text, ['A-Down'], 'text'),
  a('imagewider', 'make an image wider', text, ['A-Right'], 'text'),
  a('imagenarrower', 'make an image narrower', text, ['A-Left'], 'text'),
  a('wordleft', 'a word left', ['text', 'math'], ['C-Left'], 'text', { select: true }),
  a('wordright', 'a word right', ['text', 'math'], ['C-Right'], 'text', { select: true }),
  a('notestart', 'the start of the note', text, ['C-Home'], 'text', { select: true }),
  a('noteend', 'the end of the note', text, ['C-End'], 'text', { select: true }),
  a('deleteword', 'delete the word before', ['text', 'math'], ['C-Backspace'], 'text'),
  a('deletewordafter', 'delete the word after', ['text', 'math'], ['C-Delete'], 'text'),
  // a formula
  a('nextbox', 'the next box', math, ['Tab'], 'math'),
  a('prevbox', 'the box before', math, ['S-Tab'], 'math'),
  a('mathleft', 'left (as ←)', math, ['A-h'], 'math'),
  a('mathright', 'right (as →)', math, ['A-l'], 'math'),
  a('mathup', 'up (as ↑)', math, ['A-k'], 'math'),
  a('mathdown', 'down (as ↓)', math, ['A-j'], 'math'),
  a('blanklonger', 'a blank longer', math, ['A-Right'], 'math'),
  a('blankshorter', 'a blank shorter', math, ['A-Left'], 'math'),
  // drawing
  a('toolselect', 'select tool', sketch, ['v', '1'], 'sketch'),
  a('toolpen', 'pen', sketch, ['p', '7'], 'sketch'),
  a('toolmarker', 'highlighter', sketch, ['h', '9'], 'sketch'),
  a('toolline', 'line', sketch, ['l', '6'], 'sketch'),
  a('toolarrow', 'arrow', sketch, ['a', '5'], 'sketch'),
  a('toolrect', 'box (round corners on one selected)', sketch, ['r', '2'], 'sketch'),
  a('toolellipse', 'ellipse', sketch, ['o', '4'], 'sketch'),
  a('tooldiamond', 'diamond', sketch, ['d', '3'], 'sketch'),
  a('toolpolygon', 'triangle or polygon (a side more on one selected)', sketch, ['n'], 'sketch'),
  a('fewersides', 'a side fewer on a selected polygon', sketch, ['S-n'], 'sketch'),
  a('toolarc', 'arc (a pie slice, on one selected)', sketch, ['u'], 'sketch'),
  a('toolbrace', 'curly brace', sketch, ['k'], 'sketch'),
  a('toolspiral', 'spiral (a turn more on one selected)', sketch, ['@'], 'sketch'),
  a('toolpoint', 'point (the next sign on one selected)', sketch, ['.'], 'sketch'),
  a('tooltext', 'text', sketch, ['t', '8'], 'sketch'),
  a('toolplot', 'graph', sketch, ['g'], 'sketch'),
  a('tooleraser', 'eraser', sketch, ['e', '0'], 'sketch'),
  a('colour', 'next colour', sketch, ['c'], 'sketch'),
  a('prevcolour', 'colour before', sketch, ['S-c'], 'sketch'),
  a('width', 'line width', sketch, ['w'], 'sketch'),
  a('dashes', 'dashed lines', sketch, ['-'], 'sketch'),
  a('fill', 'filled shapes', sketch, ['f'], 'sketch'),
  a('snapping', 'snapping to shapes', sketch, ['s'], 'sketch'),
  a('copyshape', 'a copy of the selection', sketch, ['C-d'], 'sketch'),
  a('forward', 'bring forward', sketch, [']'], 'sketch'),
  a('backward', 'send back', sketch, ['['], 'sketch'),
  a('marktip', 'a line’s mark at its end', sketch, ['>'], 'sketch'),
  a('marktail', 'a line’s mark at its start', sketch, ['<'], 'sketch'),
  a('markmid', 'a line’s mark in its middle', sketch, ['m'], 'sketch'),
  a('markbends', 'a line’s mark at each bend', sketch, [','], 'sketch'),
  a('lineform', 'a line drawn as a wave, zigzag, spring or ruler', sketch, ['z'], 'sketch'),
  a('bend', 'bend a line at a square corner', sketch, ['b'], 'sketch'),
  a('curve', 'a smooth curve through a line’s bends', sketch, ['S-b'], 'sketch'),
  a('turnright', 'turn by 15° clockwise', sketch, ['A-Right'], 'sketch'),
  a('turnleft', 'turn by 15° anticlockwise', sketch, ['A-Left'], 'sketch'),
  a('group', 'group', sketch, ['C-g'], 'sketch'),
  a('ungroup', 'ungroup', sketch, ['C-S-g'], 'sketch'),
  a('crossings', 'a dot where the selected shapes cross', sketch, ['x'], 'sketch'),
  // an arrow, a circle, a box… drawn on the text, selected
  a('stylecolour', 'colour', style, ['c'], 'style'),
  a('styledash', 'dashed line', style, ['d'], 'style'),
  a('stylenext', 'arrowheads, or the next shape', style, ['t'], 'style'),
  a('styleprev', 'the shape before', style, ['S-t', 'T'], 'style'),
  a('stylereverse', 'reverse an arrow', style, ['r'], 'style'),
  a('styleboxes', 'box an arrow’s ends', style, ['b'], 'style'),
  a('stylestraight', 'straighten an arrow', style, ['0', '='], 'style'),
  a('stylenote', 'add or edit the note', style, ['l', 'i', '"'], 'style'),
  a('styleroom', 'make room in the text for a note you moved, or lay it over the text', style, ['A-r'], 'style'),
  a('stylestart', 'move an arrow’s start', style, ['s'], 'style'),
  a('styleend', 'move an arrow’s end, or a shape', style, ['e', 'm'], 'style'),
  a('stylestartside', 'where the start is anchored', style, ['S'], 'style'),
  a('styleendside', 'where the end is anchored', style, ['E'], 'style'),
  a('styledelete', 'delete it', style, ['x'], 'style'),
];

const BY_ID = new Map(KEY_ACTIONS.map((x) => [x.id, x]));
export const keyAction = (id: string) => BY_ID.get(id);

/** An action's keys now: yours, or its own. */
export const keysOf = (id: string, bound: Bound): string[] => bound[id] ?? BY_ID.get(id)?.keys ?? [];

/** The two places overlap (an action for anywhere overlaps every other). */
const overlap = (x: KeyCtx[], y: KeyCtx[]) => x.includes('any') || y.includes('any') || x.some((c) => y.includes(c));
const live = (x: KeyAction, ctx: KeyCtx) => x.ctx.includes('any') || x.ctx.includes(ctx);

/**
 * The key the editor should hear for `k` pressed in `ctx`: the action's own key if `k` is a
 * key you set for it (one for this place before one for anywhere), nothing (null) if `k` is
 * an action's own key that you've given another, else `k` itself. A move that selects with
 * shift held (a word left) does so with your key and shift too.
 */
export function resolve(k: string, ctx: KeyCtx, bound: Bound): string | null {
  if (!Object.keys(bound).length) return k;
  const mine = (key: string) =>
    KEY_ACTIONS.find((x) => x.ctx.includes(ctx) && bound[x.id]?.includes(key)) ?? KEY_ACTIONS.find((x) => x.ctx.includes('any') && bound[x.id]?.includes(key));
  const hit = mine(k);
  if (hit) return hit.keys[0];
  // (shift held with your key for a move: the move, selecting)
  const plain = k.replace(/^((?:[CA]-)*)S-/, '$1');
  if (plain !== k) {
    const sel = mine(plain);
    if (sel?.select) return sel.keys[0].replace(/^((?:[CA]-)*)/, '$1S-');
  }
  if (KEY_ACTIONS.some((x) => live(x, ctx) && bound[x.id] && x.keys.includes(k))) return null;
  if (plain !== k && KEY_ACTIONS.some((x) => x.select && live(x, ctx) && bound[x.id] && x.keys.includes(plain))) return null;
  return k;
}

/** Keys the editor needs as they are: copy, cut and paste are the browser's, never a key's to change. */
const FIXED = new Set(['C-c', 'C-x', 'C-v']);

/**
 * Why `k` can't be a key for action `id` (empty: it can). Where typing goes on (text, a
 * formula, anywhere), a key needs ctrl or alt, or is a function key, so it never takes a
 * letter from what you type; while drawing and on a selected drawing, a letter is fine.
 */
export function cannotBind(id: string, k: string): string {
  const x = BY_ID.get(id);
  if (!x) return 'no such action';
  if (FIXED.has(k)) return `${keyLabel(k)} is the browser’s, for the clipboard`;
  if (x.keys.includes(k)) return '';
  if (/^(S-)?(Escape|Enter|Backspace|Delete|Left|Right|Up|Down|Home|End|PageUp|PageDown)$/.test(k)) return `${keyLabel(k)} is for moving and editing`;
  const typing = x.ctx.some((c) => c === 'any' || c === 'text' || c === 'math');
  const held = /^((?:[CAS]-)*)/.exec(k)![1];
  if (typing && !/[CA]-/.test(held) && !/F\d+$/.test(k)) return `${keyLabel(k)} types itself: use ctrl or alt with it`;
  return '';
}

/**
 * Your keys with `k` set as action `id`'s only key: taken from any other action where both
 * work (`took`: those), and an action back to its own keys left out of what's kept.
 */
export function bindKey(bound: Bound, id: string, k: string): { bound: Bound; took: KeyAction[] } {
  const x = BY_ID.get(id)!;
  const next: Bound = { ...bound, [id]: [k] };
  const took: KeyAction[] = [];
  for (const y of KEY_ACTIONS) {
    if (y.id === id || !overlap(x.ctx, y.ctx)) continue;
    const keys = keysOf(y.id, next);
    if (!keys.includes(k)) continue;
    took.push(y);
    next[y.id] = keys.filter((q) => q !== k);
  }
  return { bound: tidy(next), took };
}

/** An action back to its own keys. */
export function resetKey(bound: Bound, id: string): Bound {
  const { [id]: _, ...rest } = bound;
  return rest;
}

/** Without the actions set to their own keys again (what's kept is only what differs). */
function tidy(bound: Bound): Bound {
  const out: Bound = {};
  for (const [id, keys] of Object.entries(bound)) {
    const own = BY_ID.get(id)?.keys;
    if (own && (keys.length !== own.length || keys.some((k, i) => k !== own[i]))) out[id] = keys;
  }
  return out;
}

/** Your keys, as the config file has them, made safe: known actions, lists of key names. */
export function cleanBound(v: unknown): Bound {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: Bound = {};
  for (const [id, keys] of Object.entries(v as Record<string, unknown>))
    if (BY_ID.has(id) && Array.isArray(keys)) out[id] = keys.filter((k): k is string => typeof k === 'string' && !!k);
  return tidy(out);
}

/** A key as the app shows it: ctrl+shift+e, alt+←, F1, esc. */
export function keyLabel(k: string): string {
  const m = /^((?:[CAS]-)*)(.+)$/.exec(k);
  if (!m) return k;
  const mods: Record<string, string> = { C: 'ctrl', S: 'shift', A: 'alt' };
  const names: Record<string, string> = { Delete: 'del', Backspace: 'bksp', Escape: 'esc', Up: '↑', Down: '↓', Left: '←', Right: '→', ContextMenu: 'menu' };
  const key = m[2];
  const shown = names[key] ?? (/^F\d+$/.test(key) ? key : key.length > 1 ? key.toLowerCase() : key);
  return [...m[1].split('-').filter(Boolean).map((p) => mods[p]), shown].join('+');
}

/**
 * How one of the app's own keys is shown now, in `ctx`: as itself, or as the key you set for
 * its action (empty: you've taken every key from it).
 */
export function label(k: string, ctx: KeyCtx, bound: Bound): string {
  const x = Object.keys(bound).length ? KEY_ACTIONS.find((y) => bound[y.id] && live(y, ctx) && y.keys.includes(k)) : undefined;
  if (!x) return keyLabel(k);
  const now = bound[x.id];
  return now.length ? keyLabel(now[0]) : '';
}

/** The labels of the app's own keys that you've changed, in `ctx`, and how each shows now. */
function changed(ctx: KeyCtx | 'all', bound: Bound): Map<string, string> {
  const out = new Map<string, string>();
  for (const x of KEY_ACTIONS) {
    if (!bound[x.id] || (ctx !== 'all' && !live(x, ctx))) continue;
    const now = bound[x.id].length ? keyLabel(bound[x.id][0]) : '';
    for (const k of x.keys) out.set(keyLabel(k), now);
  }
  return out;
}

/** How text names keys: in sentences, as a hint (`c colour · w width`), or as a list of keys only. */
export type Said = 'prose' | 'hint' | 'list';

/**
 * Text that names the app's own keys (a tooltip, a hint, the help, a command's description)
 * with yours: keys with ctrl, alt or shift, function keys and named keys (tab) wherever they
 * are; a plain key too, as the first word of each part of a hint, or every word of a list of
 * keys (the help's keys, a tooltip's). `drag`: the modifier that draws an arrow, for alt+drag.
 */
export function relabel(text: string, ctx: KeyCtx | 'all', bound: Bound, drag: DragKey = 'alt', as: Said = 'prose'): string {
  let s = text;
  if (drag !== 'alt') s = s.replace(/(?<![\w+])alt\+(shift\+)?drag/gi, (_, sh) => `${dragLabel(drag)}+${sh ?? ''}drag`);
  const map = changed(ctx, bound);
  if (!map.size) return s;
  // (a key with ctrl, alt or shift, or a named one, whatever its case: Ctrl+K, F1)
  const long = new Map([...map].filter(([k]) => k.length > 1).map(([k, v]) => [k.toLowerCase(), v]));
  if (long.size) s = s.replace(new RegExp(`(?<![\\w+])(${[...long.keys()].sort((x, y) => y.length - x.length).map(escapeRegex).join('|')})(?![\\w+])`, 'gi'), (m) => long.get(m.toLowerCase()) ?? m);
  // a plain key (its case is the key: s, shift+s is S): every word of a list of keys, or the first of each part of a hint
  const one = (w: string) => (w.length === 1 && map.has(w) ? map.get(w)! : w);
  if (as === 'list') return s.split(/(\s+)/).map(one).join('');
  if (as === 'prose') return s;
  return s.replace(/(^|·\s*)(\S)(?=\s)/g, (_, pre, w) => pre + one(w));
}

/** The keys held to draw an arrow by dragging (with shift too: a shape): alt, or ctrl+alt where alt+drag moves the window (many Linux desktops). */
export type DragKey = 'alt' | 'ctrl+alt';
export const DRAG_KEYS: DragKey[] = ['alt', 'ctrl+alt'];
export const dragLabel = (d: DragKey) => d;

/** The drag modifier held now, as set. */
export const dragHeld = (e: { altKey: boolean; ctrlKey: boolean; metaKey?: boolean }, d: DragKey) => e.altKey && (d === 'alt' || e.ctrlKey || !!e.metaKey);
