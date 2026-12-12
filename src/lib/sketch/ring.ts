// What the ring menu (round the pen or finger) can hold, in each of the places it opens: with
// nothing selected, on a graph (nothing selected), and on a selection. Which items each holds,
// in what order, is a setting (sketch.ring); an item that can't be used where the ring opens
// (zoom off a graph, done when not drawing) isn't shown, and the ring turns to put delete at its
// bottom.

import type { IconName } from '../icons';

export type RingContext = 'tools' | 'graph' | 'selection';
export const RING_CONTEXTS: { id: RingContext; label: string; desc: string }[] = [
  { id: 'tools', label: 'empty', desc: 'the ring with nothing selected' },
  { id: 'selection', label: 'selection', desc: 'the ring on what’s selected' },
  { id: 'graph', label: 'graph', desc: 'the ring opened on a graph, nothing selected' },
];

export type RingId =
  | 'pen' | 'marker' | 'eraser' | 'select' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'diamond' | 'polygon' | 'arc' | 'brace' | 'spiral' | 'point' | 'text' | 'plot'
  | 'colour' | 'width' | 'dash' | 'fill' | 'snap' | 'grid' | 'undo' | 'redo' | 'done'
  | 'zoom' | 'pan' | 'label' | 'duplicate' | 'front' | 'back' | 'group' | 'delete';

const ALL: RingContext[] = ['tools', 'graph', 'selection'];
const SEL: RingContext[] = ['selection'];
const GRAPH: RingContext[] = ['graph', 'selection'];

/** Each item: its name and icon, where it can go (`in`), and what it does (for settings). */
export const RING_ITEMS: { id: RingId; label: string; icon: IconName; desc: string; in: RingContext[] }[] = [
  { id: 'pen', label: 'pen', icon: 'pen', desc: 'the pen tool', in: ALL },
  { id: 'marker', label: 'highlighter', icon: 'marker', desc: 'the highlighter', in: ALL },
  { id: 'eraser', label: 'eraser', icon: 'eraser', desc: 'the eraser', in: ALL },
  { id: 'select', label: 'select', icon: 'select', desc: 'select (a pen draws round what to select)', in: ALL },
  { id: 'line', label: 'line', icon: 'line', desc: 'the line tool', in: ALL },
  { id: 'arrow', label: 'arrow', icon: 'arrow', desc: 'the arrow tool', in: ALL },
  { id: 'rect', label: 'box', icon: 'rect', desc: 'the box tool', in: ALL },
  { id: 'ellipse', label: 'ellipse', icon: 'ellipse', desc: 'the ellipse tool', in: ALL },
  { id: 'diamond', label: 'diamond', icon: 'diamond', desc: 'the diamond tool', in: ALL },
  { id: 'polygon', label: 'polygon', icon: 'polygon', desc: 'the triangle and polygon tool', in: ALL },
  { id: 'arc', label: 'arc', icon: 'arc', desc: 'the arc tool, as for an angle', in: ALL },
  { id: 'brace', label: 'brace', icon: 'brace', desc: 'the curly brace tool', in: ALL },
  { id: 'spiral', label: 'spiral', icon: 'spiral', desc: 'the spiral tool', in: ALL },
  { id: 'point', label: 'point', icon: 'point', desc: 'the point tool, to mark a point with a cross or another sign', in: ALL },
  { id: 'text', label: 'text', icon: 'text', desc: 'the text tool', in: ALL },
  { id: 'plot', label: 'graph', icon: 'plot', desc: 'the graph tool', in: ALL },
  { id: 'label', label: 'edit', icon: 'label', desc: 'edit a box’s label, a text or a graph (one of them selected, or the graph the ring is on)', in: GRAPH },
  { id: 'duplicate', label: 'duplicate', icon: 'duplicate', desc: 'a copy of what’s selected', in: SEL },
  { id: 'front', label: 'to front', icon: 'front', desc: 'bring what’s selected to the front', in: SEL },
  { id: 'back', label: 'to back', icon: 'back', desc: 'send what’s selected to the back', in: SEL },
  { id: 'group', label: 'group', icon: 'group', desc: 'group what’s selected, or ungroup it if it’s one group', in: SEL },
  { id: 'delete', label: 'delete', icon: 'delete', desc: 'delete what’s selected', in: SEL },
  { id: 'zoom', label: 'zoom', icon: 'zoom', desc: 'zoom the graph with a dial (only on a graph)', in: GRAPH },
  { id: 'pan', label: 'pan', icon: 'pan', desc: 'pan the graph by dragging (only on a graph)', in: GRAPH },
  { id: 'colour', label: 'colour', icon: 'colour', desc: 'a ring of colours to pick from', in: ALL },
  { id: 'width', label: 'line width', icon: 'width', desc: 'a ring of line widths: thin, normal, bold', in: ALL },
  { id: 'dash', label: 'dashed', icon: 'dash', desc: 'dashed lines on or off', in: ALL },
  { id: 'fill', label: 'filled', icon: 'fill', desc: 'filled boxes, ellipses and diamonds on or off', in: ALL },
  { id: 'snap', label: 'snap to shapes', icon: 'snap', desc: 'snapping to other shapes on or off (a pen has no ctrl to hold)', in: ALL },
  { id: 'grid', label: 'snap to the grid', icon: 'grid', desc: 'snapping to the grid on or off', in: ALL },
  { id: 'undo', label: 'undo', icon: 'undo', desc: 'undo', in: ALL },
  { id: 'redo', label: 'redo', icon: 'redo', desc: 'redo', in: ALL },
  { id: 'done', label: 'done', icon: 'done', desc: 'stop drawing, back to the text (only shown while drawing)', in: ALL },
];

export const DEFAULT_RINGS: Record<RingContext, RingId[]> = {
  tools: ['pen', 'marker', 'arrow', 'rect', 'ellipse', 'plot', 'eraser', 'colour'],
  graph: ['zoom', 'pan', 'label', 'pen', 'marker', 'arrow', 'eraser', 'colour'],
  selection: ['label', 'zoom', 'pan', 'duplicate', 'front', 'back', 'group', 'delete', 'colour', 'snap'],
};

/** The items that can go in a context's ring. */
export const ringOptions = (ctx: RingContext) => RING_ITEMS.filter((r) => r.in.includes(ctx));

/**
 * A context's ring as set (`rings`: the setting, a list per context; a lone list is the ring
 * with nothing selected, as it was first kept), unknown items and repeats left out; none at
 * all: the default.
 */
export function ringOf(rings: unknown, ctx: RingContext): RingId[] {
  const set = Array.isArray(rings) ? (ctx === 'tools' ? rings : undefined) : (rings as Record<string, unknown> | undefined)?.[ctx];
  const can = new Set(ringOptions(ctx).map((r) => r.id as string));
  const out = [...new Set((Array.isArray(set) ? set : []).filter((id): id is RingId => typeof id === 'string' && can.has(id)))];
  return out.length ? out : DEFAULT_RINGS[ctx];
}
