// The icons the drawing bar and the ring menu share (drawn in Icon.svelte), so a tool looks the
// same wherever it's picked from. They're the usual ones, as other drawing apps have them.

export type IconName =
  | 'select' | 'pen' | 'marker' | 'eraser' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'diamond' | 'polygon' | 'arc' | 'brace' | 'spiral' | 'point' | 'text' | 'plot'
  | 'colour' | 'width' | 'dash' | 'fill' | 'snap' | 'grid' | 'undo' | 'redo' | 'delete' | 'done'
  | 'zoom' | 'pan' | 'duplicate' | 'front' | 'back' | 'label' | 'group';
