// The status bar's hints: the keys for what you're doing (StatusLine.svelte), shown in the first
// start's slides too (TourDemo.svelte), so they say the same.

export const LABEL: Record<string, string> = {
  text: 'TEXT', math: 'MATH', pick: 'DRAW', style: 'DRAW', hint: 'JUMP', palette: 'CMD', label: 'LABEL', sketch: 'SKETCH',
};

export const HINTS: Record<string, string> = {
  text: '$ math · \\ commands · F1 help',
  math: '/ fraction · ^ _ scripts · \\ commands · tab next box · $ or esc exit math',
  pick: '←→↑↓ move · shift+↑↓ select more / less · shift+←→ extend · tab jump by letter · enter choose · esc cancel',
  hint: 'type a label to jump · esc cancel',
  palette: 'enter accept · ↑↓ choose · esc cancel',
  label: 'enter save · esc cancel',
  shape: '$ math · enter or esc done · shift+enter new line · ctrl+→ add a connected box',
  plot: 'enter new row · ↑↓ rows · backspace in an empty row removes it · esc done',
  sketch: 'v select · p pen · h highlighter · a arrow · r box · o ellipse · d diamond · n polygon · u arc · k brace · @ spiral · . point · t text · e eraser · s snapping · enter new box · esc done',
};
// choosing what to draw on: on a piece of a matrix, and on a block of its cells
export const PICK_GRID = '←→↑↓ move · shift+↑ its cell · c its column · r its row · shift+←→ extend · enter choose · esc cancel';
export const PICK_CELLS = '←→↑↓ move · shift+←→↑↓ take in more cells · c whole columns · r whole rows · alt+↑ all of it · enter choose · esc cancel';
// drawing, with something selected
export const SKETCH_SEL = 'enter label · ctrl+→ add a connected box · ←→↑↓ move · alt+←→ turn · ctrl+g group · del delete · c colour · w width · - dashes · f fill · ] [ bring forward / send back · ctrl+d copy · esc done';
// drawing, with one line selected
export const SKETCH_LINE = 'enter label · drag its middle to bend it · b square corner · shift+b curve · z wave · > < m , marks · - dashes · c colour · w width · del delete · esc done';
// drawing, with a 3D graph selected
export const TURN = 'drag inside to turn it · wheel to zoom · drag its edge to move it · alt+←→↑↓ turn · enter edit · del delete · esc done';
export const PAN = 'drag inside to pan · wheel or two fingers to zoom · drag its edge to move it · enter edit · esc done';

// after a click: what the mouse can do (the keys again after a key)
export const MOUSE: Record<string, string> = {
  text: 'right-click for more · alt+drag draws an arrow, alt+shift+drag the most recent shape',
  math: 'click outside the formula to leave it · right-click for more',
  pick: 'click where it starts, then where it ends · esc cancel',
  palette: 'click one to choose · type to filter',
  style: 'drag its dots to reshape it · scroll over it to change its shape · click elsewhere when done',
  sketch: 'drag to draw · ctrl+drag to skip snapping · tap with a shape tool to place one · double-click to label · right-click for more · esc done',
};

// after a finger or a pen: what they can do (no right-click, no alt)
const TOUCH: Record<string, string> = {
  text: 'hold a finger still for the ring menu · tap the text for the keyboard · \\ commands in the toolbar',
  math: 'tap outside the formula to leave it · hold a finger still for more',
  palette: 'tap one to choose · type to filter',
  sketch: 'drag to draw · tap with a shape tool to place one · hold a finger still for the ring menu',
};
const PEN: Record<string, string> = {
  text: 'write on the note · tap the side button for the ring menu · \\ commands in the toolbar',
  math: 'tap outside the formula to leave it · tap the side button for more',
  palette: 'tap one to choose · type to filter',
  sketch: 'draw · the eraser end erases · tap the side button for the ring menu',
};

/** The hint after a click, a tap or the pen, for a mode (none: the keys' hint stands). */
export const pointerHint = (mode: string, pointer: 'mouse' | 'pen' | 'touch'): string | undefined => (pointer === 'touch' ? TOUCH : pointer === 'pen' ? PEN : MOUSE)[mode] ?? (MOUSE[mode] && forPointer(MOUSE[mode], pointer));

/** A mouse's hint said for a finger or a pen (its right-click is a finger held, or the side button). */
export const forPointer = (s: string, pointer: 'mouse' | 'pen' | 'touch') =>
  pointer === 'mouse' ? s : s.replace(/right-click/g, pointer === 'pen' ? 'tap the side button' : 'hold a finger still').replace(/double-click/g, 'double-tap').replace(/ · ctrl\+drag[^·]*/g, '');
