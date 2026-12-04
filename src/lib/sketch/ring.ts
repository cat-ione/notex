// What the ring menu (round the pen or finger) can hold when nothing is selected: every tool,
// and the style and the rest of drawing. Which of them it holds, in what order, is a setting
// (sketch.ring); on a graph, zoom and pan come too, whatever it's set to.

import type { IconName } from '../icons';

export type RingId =
  | 'pen' | 'marker' | 'eraser' | 'select' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'diamond' | 'text' | 'plot'
  | 'colour' | 'width' | 'dash' | 'fill' | 'snap' | 'grid' | 'undo' | 'redo' | 'done';

export const RING_ITEMS: { id: RingId; label: string; icon: IconName; desc: string }[] = [
  { id: 'pen', label: 'pen', icon: 'pen', desc: 'the pen tool' },
  { id: 'marker', label: 'highlighter', icon: 'marker', desc: 'the highlighter' },
  { id: 'eraser', label: 'eraser', icon: 'eraser', desc: 'the eraser' },
  { id: 'select', label: 'select', icon: 'select', desc: 'select (a pen draws round what to select)' },
  { id: 'line', label: 'line', icon: 'line', desc: 'the line tool' },
  { id: 'arrow', label: 'arrow', icon: 'arrow', desc: 'the arrow tool' },
  { id: 'rect', label: 'box', icon: 'rect', desc: 'the box tool' },
  { id: 'ellipse', label: 'ellipse', icon: 'ellipse', desc: 'the ellipse tool' },
  { id: 'diamond', label: 'diamond', icon: 'diamond', desc: 'the diamond tool' },
  { id: 'text', label: 'text', icon: 'text', desc: 'the text tool' },
  { id: 'plot', label: 'graph', icon: 'plot', desc: 'the graph tool' },
  { id: 'colour', label: 'colour', icon: 'colour', desc: 'a ring of colours to pick from' },
  { id: 'width', label: 'line width', icon: 'width', desc: 'a ring of line widths: thin, normal, bold' },
  { id: 'dash', label: 'dashed', icon: 'dash', desc: 'dashed lines on or off' },
  { id: 'fill', label: 'filled', icon: 'fill', desc: 'filled boxes, ellipses and diamonds on or off' },
  { id: 'snap', label: 'snap to shapes', icon: 'snap', desc: 'snapping to other shapes on or off (a pen has no ctrl to hold)' },
  { id: 'grid', label: 'snap to the grid', icon: 'grid', desc: 'snapping to the grid on or off' },
  { id: 'undo', label: 'undo', icon: 'undo', desc: 'undo' },
  { id: 'redo', label: 'redo', icon: 'redo', desc: 'redo' },
  { id: 'done', label: 'done', icon: 'done', desc: 'stop drawing, back to the text (only shown while drawing)' },
];

export const DEFAULT_RING: RingId[] = ['pen', 'marker', 'arrow', 'rect', 'ellipse', 'plot', 'eraser', 'colour'];

/** The ring's items as set (unknown ones left out; none at all: the default). */
export function ringOf(ids: readonly string[] | undefined): RingId[] {
  const known = new Set(RING_ITEMS.map((r) => r.id as string));
  const out = [...new Set((ids ?? []).filter((id) => known.has(id)))] as RingId[];
  return out.length ? out : DEFAULT_RING;
}
