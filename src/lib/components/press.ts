// A pen or finger on a drawing, its note or a handle.

import type { Editor } from '$lib/editor.svelte';

/**
 * What a mouse press does there (`start`), for a pen or finger: its moves and lift followed till
 * it lifts (the page doesn't draw or scroll with it). A mouse has its own mouse events.
 */
export function press(ed: Editor, e: PointerEvent, start: () => void) {
  if (e.pointerType === 'mouse') return;
  e.preventDefault();
  e.stopPropagation();
  start();
  const id = e.pointerId;
  const move = (m: PointerEvent) => m.pointerId === id && ed.mouse.mouseMove(m);
  const up = (u: PointerEvent) => {
    if (u.pointerId !== id) return;
    ed.mouse.mouseUp();
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', up, true);
  };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
}
