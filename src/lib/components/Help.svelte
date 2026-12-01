<script lang="ts">
  import type { Editor } from '$lib/editor.svelte';

  let { ed }: { ed: Editor } = $props();

  const sections: [string, [string, string][]][] = [
    ['writing', [
      ['$', 'inline math ($$ for display math)'], ['\\  or  ctrl+k', 'command palette'],
      ['# ␣   ## ␣   - ␣', 'heading, subheading, bullet list'], ['1. ␣   tab  shift+tab', 'numbered list, indent / outdent'], ['a) ␣  (a) ␣  a. ␣  i. ␣  (i) ␣', 'lettered or Roman-numeral list; enter continues with b), (ii)'],
      ['ctrl+b  ctrl+i', 'bold, italic (or **bold**, *italic*)'], ['ctrl+shift+x  h', 'strikethrough, highlight (or ~~struck~~, ==highlighted==)'], ['x^2  a_n', 'converted to math automatically'],
      ['`code`  ctrl+e', 'inline code'], ['```py  enter', 'code block (the closing ``` is added for you)'],
      ['\\table   | a | b |', 'table: tab next cell, enter new row, ↓ on the last row leaves the table'],
      ['in a table', 'home / end go to the start / end of the cell, press again for the row; \\deletetable, or select all its cells and delete'],
      ['paste / drop / \\image', 'insert an image (type under it for a caption)'], ['alt+← →', 'image: resize (or drag its corner)'],
      ['ctrl+f  F3  ctrl+h', 'find, find next, find and replace'], ['ctrl+= ctrl+- ctrl+0', 'zoom (or ctrl+wheel, a pinch)'], ['alt+↑ ↓', 'move paragraph up / down'], ['ctrl+z  ctrl+y', 'undo, redo (says what changed if it’s off-screen, folded or a setting)'], ['ctrl+s  o  n', 'save, open, new'], ['\\pdf  ctrl+p', 'save as a PDF file (esc cancels)'], ['ctrl+,', 'settings, including this note’s own'], ['\\toolbar  \\statusbar', 'show / hide the bars'], ['F1', 'keyboard shortcuts'],
    ]],
    ['structure', [
      ['[ ] ␣   [x] ␣', 'checkbox (also after -); ctrl+enter ticks it'],
      ['\\theorem  \\definition  \\proof …', 'put the line in a numbered box (again to remove it); enter continues it, enter twice leaves'],
      ['\\problem  \\exercise', 'a box with its own numbering: Problem 1, 2…; (4.12) at its start gives it that number'],
      ['> ␣', 'a quote'],
      ['---', 'a horizontal line (alone on a line; *** and ___ too)'],
      ['\\number', 'number the display formula (1), (2)…'],
      ['\\ref', 'refer to a formula or a theorem: (3), Theorem 2 (numbers it if needed)'],
      ['\\numberheadings', 'this note’s headings numbered 1, 1.1, 1.1.1; # Aside {-} leaves one out'],
      ['\\numberwithin','this note numbered within each # heading: (2.5), Theorem 2.3 (run again to number through the whole note)'],
      ['[[a note]]  https://…', 'links: ctrl+click (or tap) opens them; [[a note]] makes it if there is none'],
      ['[[', 'lists your notes to link to (type to narrow, enter links one, ] links the name as typed); [[a note#a heading]] opens at that heading'],
      ['\\backlinks', 'the notes that link here'],
      ['#tag', 'a tag: ctrl+click lists the notes with it; in ctrl+o, type #tag to filter by it'],
      ['ctrl+.  \\foldall', 'fold the section under a heading (the ▾ in the margin too)'],
      ['ctrl+shift+o', 'the outline: headings and theorems; click to go there'],
      ['ctrl+o, then type', 'search notes by name or content'],
      ['\\backup  \\restore', 'in the browser: back up all notes to a zip file, and restore them (also at the end of ctrl+o)'],
      ['\\markdown  \\copymarkdown', 'save / copy as markdown (.md files open too)'],
      ['ctrl+o  or drop a .tex', 'open a LaTeX file as a note: sections, lists, theorems, numbered equations, \\ref'],
    ]],
    ['math', [
      ['/', 'fraction'], ['^  _', 'superscript / subscript: x^2, x^10, e^-x'], ['^(…)  _(…)', 'longer scripts: e^(-x^2/2), \\int_0^(2\\pi)'],
      ['( [ {', 'brackets (a ( before a ) on its own pairs with it; backspace or delete takes away one bracket at a time)'], ['"', 'text inside math'], ['\\alpha  ;a', 'greek letters'],
      ['\\name', 'LaTeX command: \\sqrt, \\in, \\sin, \\int_0^1'],
      ['\\int  \\sum  \\lim', 'with empty limits: space moves from the lower limit to the upper, then out (\\intop, \\sumop: no limits)'], ['-> => <= != +-', '→ ⇒ ≤ ≠ ±'],
      ['space / tab', 'leave the slot / next slot'],
      ['backspace right after', 'undoes an automatic conversion: a/ stays a slash, xx stays xx (ctrl+z too; in text, -> and - as well)'], ['\\slash  \\dollar', 'a literal / or $ (in text: \\dollar, \\backslash)'],
      ['ctrl+← →', 'move by word (shift: select)'], ['& enter', 'matrix: new column / row'], ['\\dsum \\dint \\dlim …', 'a full-size operator in a sentence, limits above and below (like \\dfrac)'], ['\\pmatrix2x3', 'a matrix of any size (bmatrix, vmatrix, Bmatrix, Vmatrix, matrix too)'], ['\\transpose  \\brackets  \\parens …', 'in a matrix: swap its rows and columns, change its brackets'], ['ctrl+enter  \\eval', 'work the formula out: = its value, using what the note defines before it (a = 2, f(x) = x^2, matrices); again to update it'], ['\\union  \\integral …', 'the palette finds a command by what it means too: \\union finds ∪'], ['\\addrow \\deleterow \\addcolumn \\deletecolumn', 'in a matrix (or right-click it); backspace in an empty row or column removes it'], ['shift+← → / ctrl+a', 'select'], ['/  (  \\cmd', 'wrap the selection'], ['$  →  esc', 'exit math'],
    ]],
    ['drawing  (\\arrow  \\circle  \\box …)', [
      ['ctrl+d', 'draw menu'],
      ['select, then \\cmd', 'draw on the selection'],
      ['← → ↑ ↓  or click', 'choose a word or symbol'], ['shift+↑ / shift+↓', 'select parent / child expression'],
      ['shift+← →', 'extend selection'], ['home  end', 'first / last on the line'], ['tab', 'jump labels'], ['enter', 'confirm start, then end'],
      ['alt+drag', 'draw an arrow'], ['alt+shift+drag', 'draw the most recent shape'],
    ]],
    ['editing a drawing  (click it, or \\drawings)', [
      ['drag handles', "move an arrow's ends or reshape it"], ['↑ ↓  ← →', 'bend / shift the curve'], ['0', 'straighten'], ['t', 'arrowheads / next shape'], ['d', 'dashed'], ['b', 'draw boxes around the ends'],
      ['c', 'colour'], ['l', 'add a note'], ['s  e', 'move start / end (for a shape: e)'], ['shift+s  shift+e', 'side the start / end attaches to'], ['r', 'reverse'], ['del', 'delete'],
      ['shift+← →', 'resize shape (ctrl+shift: from the start)'], ['alt+arrows', 'move note (shift: by 1px)'], ['alt+0', 'reset note position'],
      ['shift+f10', 'all actions'], ['\\', 'search actions'],
    ]],
    ['mouse', [
      ['click / right-click', 'select / context menu'], ['right-click the page', 'copy, paste, draw, undo'], ['double-click', 'edit note'],
      ['drag a shape', 'move it'], ['drag an arrow', 'bend it'], ['drag an end handle', 'move it; drop on a side to anchor'],
      ['scroll over it', 'next shape / bend (shift: colour)'], ['middle-click', 'delete'],
      ['drag a note', 'move it (alt+0 resets)'], ["drag a shape's ends", 'resize'],
    ]],
    ['diagrams and the pen  (\\diagram  \\sketch)', [
      ['ctrl+shift+d', 'draw in the diagram at the caret, or on the note; press again to stop'],
      ['v p h l a r o d t g e', 'select, pen, highlighter, line, arrow, box, ellipse, diamond, text, graph, eraser'],
      ['\\graph', 'a graph: it opens in a window, a row for each thing to plot, typed as math (y = sin x); double-click a graph, or select it and press enter, to open it again'],
      ['in a graph’s window', 'enter a new row, ↑ ↓ between rows, backspace in an empty row removes it, esc done; drag the graph to move what it shows, the wheel zooms; its sliders and ranges are under the rows'],
      ['x = y^2   x^2 + y^2 = 1', 'equations too: one solved for x, y or z is drawn from it, any other is traced where it holds (a circle, a sphere)'],
      ['y < x^2   x^2 + y^2 ≤ 1', 'an inequality shades where it holds (its edge dashed for < and >); in 3D, a solid'],
      ['(\\cos t, \\sin t)   r = 1 + \\cos\\theta', 'a curve by t, or a polar one by θ (t: 0..pi and θ: 0..4pi set how much is drawn); (\\cos t, \\sin t, t) is a curve in 3D'],
      ['\\sum  \\int  \\frac{d}{dx}', 'a graph reads sums, integrals, derivatives, floor and ceiling, a log’s base, factorials and binomials as you type them'],
      ['z = x^2 + y^2', 'a graph with z in it, or an expression in x and y, is drawn in 3D (z: -1..1 sets the height); select it, then drag inside it or press alt+arrows to turn it'],
      ['y = a \\sin(bx)', 'a letter the graph doesn’t know gets a slider under it (a: 0..10 sets its range); a = 2 in the note, or as a line of the graph, gives it a value instead'],
      ['(1, 2)   (y, -x)   \\begin{cases}', 'a point, a vector field (arrows), and a piecewise function'],
      ['select a 2D graph', 'it marks where its curves cross the axes and turn; drag inside it to move what it shows, the wheel zooms'],
      ['hold the pen still', 'at the end of a rough line, box, circle or diamond to straighten it'],
      ['drag  /  tap', 'drag to draw, tap for a default-size box (alt or the snap setting: snap to a grid)'], ['enter', 'label the selected box or arrow, or a new box'],
      ['ctrl+← → ↑ ↓', 'a box beside this one, joined by an arrow (while typing a label too)'],
      ['a line’s end near another’s, a line or a box', 'snaps onto it (on a box: stays where you put it, and moves with it); a box moved near another snaps to its corners'],
      ['drag where lines meet', 'all their ends go with it; moving one of the lines takes the others’ ends along'],
      ['ctrl while dragging  /  s', 'no snapping: exactly where you put it, coming away from what it was joined to (s, or the ring menu, switches snapping off and on)'], ['a handle of what’s selected', 'resizes it, with any tool'], ['$…$ in a label', 'math, typed and clicked in as on the page (shift+enter: a new line)'],
      ['c  w  -  f', 'colour, width, dashes, fill'], ['← → ↑ ↓', 'move (shift: by 10)'], ['tab', 'next shape'],
      ['ctrl+d  del', 'copy, delete'], [']  [', 'to the front / back'], ['ctrl+a', 'select all'], ['right-click', 'more actions'], ['esc', 'deselect, then back to the text'],
      ['pen', 'draws on the note any time (pressure sets the width; the eraser end erases); start typing to go back to text'],
      ['finger', 'draws until you use a pen; then it scrolls and ignores your palm'],
      ['pen’s side button', 'drag: lasso to select (on a shape: moves it); tap: the ring menu there'],
      ['finger held still, a long press', 'the ring menu: the tools, colours, undo; on a selection, what can be done to it'],
      ['two / three fingers tapped', 'undo / redo'],
      ['tap the text', '(finger or pen) opens the touch keyboard'],
      ['⋯ beside a selection', '(with a pen or finger) more actions'],
    ]],
  ];
</script>

<div class="help">
  <div class="title">keyboard shortcuts</div>
  <div class="grid">
    {#each sections as [name, rows]}
      <section>
        <h3>{name}</h3>
        {#each rows as [k, d]}
          <div class="row"><kbd>{k}</kbd><span>{d}</span></div>
        {/each}
      </section>
    {/each}
  </div>
  <div class="foot">
    <button class="welcome" onclick={() => ed.openWelcome()}>open the welcome note</button>
    <span>{ed.input === 'mouse' ? 'click outside to close' : 'F1 or esc to close'}</span>
  </div>
</div>

<style>
  .help {
    font-family: var(--mono);
    font-size: 12px;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 18px 22px;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
    max-width: min(900px, 92vw);
    max-height: 86vh;
    overflow: auto;
    animation: pop 180ms cubic-bezier(0.2, 0.9, 0.3, 1.2);
  }
  @keyframes pop {
    from { transform: scale(0.96) translateY(6px); opacity: 0; }
  }
  .title { font-size: 15px; font-weight: 700; color: var(--accent); margin-bottom: 12px; }
  .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 32px; }
  h3 { margin: 0 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.12em; color: var(--muted); }
  .row { display: flex; gap: 12px; padding: 1px 0; }
  kbd { min-width: 150px; color: var(--accent); font-family: inherit; font-variant-ligatures: none; }
  span { color: var(--fg); }
  .foot { margin-top: 14px; color: var(--muted); display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  .welcome {
    background: none;
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 3px 8px;
    color: var(--fg);
    font: inherit;
    cursor: pointer;
  }
  .welcome:hover { border-color: var(--accent); color: var(--accent); }
  /* a narrow window: one column, each key over what it does */
  @media (max-width: 640px) {
    .help { padding: 14px 14px; }
    .grid { grid-template-columns: minmax(0, 1fr); }
    .row { flex-direction: column; gap: 0; padding: 3px 0; }
    kbd { min-width: 0; }
  }
</style>
