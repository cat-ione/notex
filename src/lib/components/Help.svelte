<script lang="ts">
  import type { Editor } from '$lib/editor.svelte';

  let { ed }: { ed: Editor } = $props();

  const sections: [string, [string, string][]][] = [
    ['writing', [
      ['$', 'inline math ($$ for display math)'], ['\\  or  ctrl+k', 'command palette (↑ ↓ choose; ← → home end, shift, ctrl and the mouse move and select in what you typed)'],
      ['# ␣   ## ␣   - ␣', 'heading, subheading, bullet list'], ['1. ␣   tab  shift+tab', 'numbered list, indent / outdent'], ['a) ␣  (a) ␣  a. ␣  i. ␣  (i) ␣', 'lettered or Roman-numeral list; enter continues with b), (ii)'],
      ['ctrl+b  ctrl+i', 'bold, italic (or **bold**, *italic*)'], ['ctrl+shift+x  h', 'strikethrough, highlight (or ~~struck~~, ==highlighted==)'], ['x^2  a_n', 'converted to math automatically'],
      ['`code`  ctrl+e', 'inline code'], ['```py  enter', 'code block (the closing ``` is added for you)'],
      ['\\table   | a | b |', 'table: tab next cell, enter new row, ↓ on the last row leaves the table'],
      ['in a table', 'home / end go to the start / end of the cell, press again for the row; \\deletetable, or select all its cells and delete'],
      ['paste / drop / \\image', 'insert an image (type under it for a caption)'], ['alt+← →', 'image: resize (or drag its corner)'],
      ['ctrl+f  F3  ctrl+h', 'find, find next, find and replace'], ['ctrl+= ctrl+- ctrl+0', 'zoom (or ctrl+wheel, a pinch)'], ['alt+↑ ↓', 'move paragraph up / down'], ['ctrl+z  ctrl+y', 'undo, redo (shows what changed when it’s off-screen, folded or a setting)'], ['ctrl+s  o  n', 'save, open, new'], ['\\newlecture  \\savetemplate', 'a new note from a template with today’s date filled in (\\newproblemset too), or this note saved as one; \\config changes them'], ['\\savepdf  ctrl+p', 'save as a PDF file (esc cancels)'], ['ctrl+,', 'settings, including this note’s own'], ['\\toolbar  \\statusbar', 'show / hide the bars'], ['ctrl+shift+f  \\focus', 'focus mode: the bars hidden and the other paragraphs faded (again to leave it)'], ['F1', 'keyboard shortcuts'],
    ]],
    ['structure', [
      ['[ ] ␣   [x] ␣', 'checkbox (also after -); ctrl+enter ticks it'],
      ['\\theorem  \\definition  \\proof …', 'put the line in a numbered box (run it again to remove the box); enter adds a line to it, enter twice leaves it'],
      ['\\problem  \\exercise', 'a box with its own numbering (Problem 1, 2…); type (4.12) at its start to give it that number'],
      ['> ␣', 'a quote'],
      ['[^1]   [^1]: …', 'a footnote, and on a line of its own what it says; ctrl+click goes between them'],
      ['[@rudin]   [@rudin]: …', 'a citation, shown as [1] in the order cited, and on a line of its own the source; LaTeX export makes a bibliography'],
      ['---', 'a horizontal line (alone on a line; *** and ___ too)'],
      ['\\pagebreak', 'start a new page in the PDF (the line says \\newpage, as in LaTeX)'],
      ['\\number', 'number the display formula (1), (2)…'],
      ['\\ref', 'refer to a formula or theorem, like (3) or Theorem 2 (it gets a number if it has none)'],
      ['\\numberheadings', 'number this note’s headings 1, 1.1, 1.1.1 (add {-} to a heading to skip it)'],
      ['\\numberwithin','restart numbering at each # heading, like (2.5) and Theorem 2.3 (run it again to number through the whole note)'],
      ['[[a note]]  https://…', 'links: ctrl+click or tap to open one; [[a note]] creates the note if it doesn’t exist'],
      ['[[', 'pick a note to link to (type to filter, enter links it, ] links the name exactly as typed); [[a note#a heading]] links to that heading'],
      ['\\backlinks', 'the notes that link here'],
      ['ctrl+\\  \\pane', 'a note in a pane beside this one, to edit both (shift+ctrl+click a [[link]] opens it there too); a note already open goes to its pane'],
      ['\\pdfpane', 'a PDF in a pane beside the note, a problem set say (or drop a PDF on the page)'],
      ['ctrl+shift+\\  \\duplicate', 'this note again in a pane beside it: what you type in either shows in both, to see one part while writing another'],
      ['ctrl+alt+← →  \\closepane', 'the pane to the left or right; close this pane (drag the bar between two to resize them)'],
      ['#tag', 'a tag: ctrl+click it to list the notes with that tag; in ctrl+o, type #tag to filter'],
      ['ctrl+.  \\foldall', 'fold the section under a heading (the ▾ in the margin too)'],
      ['ctrl+shift+o', 'the outline: headings and theorems; click to go there'],
      ['ctrl+o, then type', 'search notes by name or content'], ['ctrl+o, recently deleted', 'a deleted note is kept 30 days: enter restores it'],
      ['\\loadpdf  (or open a PDF)', 'a PDF’s pages to write on (lecture slides, a paper, a worksheet): draw and highlight on each page, a line for notes after it'],
      ['\\history', 'this note’s versions, kept every few minutes as you edit it: look back at one and restore it (ctrl+z undoes that)'],
      ['\\importnotes', 'in the browser: bring notes in from files, a zip of them or .ntx and .md files (also at the end of ctrl+o)'],
      ['\\markdown  \\copymarkdown', 'save / copy as markdown (.md files open too)'],
      ['ctrl+o  or drop a .tex', 'open a LaTeX file as a note: sections, lists, theorems, numbered equations, \\ref'],
    ]],
    ['math', [
      ['/', 'fraction'], ['^  _', 'superscript / subscript: x^2, x^10, e^-x'], ['^(…)  _(…)', 'longer scripts: e^(-x^2/2), \\int_0^(2\\pi)'],
      ['( [ {', 'brackets (typing ( before an unmatched ) pairs them; backspace or delete removes one bracket at a time)'], ['"', 'text inside math'], ['\\alpha  ;a', 'greek letters'],
      ['\\name', 'LaTeX command: \\sqrt, \\in, \\sin, \\int_0^1'],
      ['\\int  \\sum  \\lim', 'inserted with empty limits: space moves from the lower limit to the upper, then out (\\intop and \\sumop have no limits)'], ['-> => <= != +-', '→ ⇒ ≤ ≠ ±'],
      ['space / tab', 'leave the slot / next slot'],
      ['backspace right after', 'undoes an automatic conversion, so a/ stays a slash and xx stays xx (ctrl+z works too, and in text it undoes -> and - as well)'], ['\\slash  \\dollar', 'a literal / or $ (in text: \\dollar, \\backslash)'],
      ['ctrl+← →', 'move by word (with shift, select)'], ['& enter', 'matrix: new column / row'], ['$$\aligned   & enter', 'equations in columns: each & starts a new column (two & for a third), enter a new line; a column left empty shows nothing'], ['\array   \alignleft \aligncenter \alignright', 'columns each lined up as you choose (left to start with); in a column, line it up another way'], ['\\dsum \\dint \\dlim …', 'a full-size operator in a sentence, limits above and below (like \\dfrac)'], ['\\pmatrix2x3', 'a matrix of any size (bmatrix, vmatrix, Bmatrix, Vmatrix, matrix too)'], ['\\transpose  \\brackets  \\parens …', 'in a matrix: swap its rows and columns, change its brackets'], ['ctrl+enter  \\eval', 'calculate the formula’s value, using values defined earlier in the note (a = 2, f(x) = x^2, matrices); press again to update it'], ['\\union  \\integral …', 'the palette also finds symbols by meaning: \\union finds ∪'], ['\\addrow \\deleterow \\addcolumn \\deletecolumn', 'in a matrix (or right-click it); backspace in an empty row or column removes it'], ['shift+← → / ctrl+a', 'select'], ['/  (  \\cmd', 'wrap the selection'], ['$  →  esc', 'exit math'],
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
      ['c', 'colour'], ['l', 'add a note'], ['s  e', 'move the start / end (e for a shape)'], ['shift+s  shift+e', 'choose which side the start / end attaches to'], ['r', 'reverse'], ['del', 'delete'],
      ['shift+← →', 'resize a shape (ctrl+shift resizes from the start)'], ['alt+arrows', 'move a note (shift moves by 1px)'], ['alt+0', 'reset note position'],
      ['shift+f10', 'all actions'], ['\\', 'search actions'],
    ]],
    ['mouse', [
      ['click / right-click', 'select / context menu'], ['right-click the page', 'copy, paste, draw, undo'], ['double-click', 'edit note'],
      ['drag a shape', 'move it'], ['drag an arrow', 'bend it'], ['drag an end handle', 'move it; drop on a side to anchor'],
      ['scroll over it', 'next shape or bend (with shift, colour)'], ['middle-click', 'delete'],
      ['drag a note', 'move it (alt+0 resets)'], ["drag a shape's ends", 'resize'],
    ]],
    ['diagrams and the pen  (\\diagram  \\sketch)', [
      ['ctrl+shift+d', 'draw in the diagram at the caret, or on the note; press again to stop'],
      ['v p h l a r o d t g e', 'select, pen, highlighter, line, arrow, box, ellipse, diamond, text, graph, eraser'],
      ['\\graph', 'insert a graph and type its formulas, one per row (y = sin x); double-click a graph, or select it and press enter, to edit it'],
      ['in a graph’s window', 'enter adds a row, ↑ ↓ move between rows, backspace in an empty row removes it, esc closes; click a row’s coloured dot to change its curve’s colour or hide it; sliders and ranges are under the rows, and a slider’s value can be typed beside it'],
      ['+ add a table (graph window)', 'a table of points, drawn as dots; a row like y₁ ~ a x₁ + b fits a formula to them, showing the values it finds and R²'],
      ['point at a curve in its window', 'shows the point on it and its coordinates; the dots are where curves cross the axes and each other and turn: click one to keep its coordinates showing'],
      ['drag the graph in its window', 'pans a 2D graph (with any mouse button) and turns a 3D one (left or middle button; right-drag pans it); scroll to zoom, or use the zoom slider under the rows for finer steps'],
      ['x = y^2   x^2 + y^2 = 1', 'equations work too: x = y^2 is drawn directly, and others, like x^2 + y^2 = 1, are traced (a circle, or a sphere in 3D)'],
      ['y < x^2   x^2 + y^2 ≤ 1', 'an inequality is shaded (with a dashed edge for < and >); in 3D it’s a solid'],
      ['(\\cos t, \\sin t)   r = 1 + \\cos\\theta', 'a parametric curve in t, or a polar curve in θ (set their ranges in the graph’s window); (\\cos t, \\sin t, t) is a curve in 3D'],
      ['\\sum  \\int  \\frac{d}{dx}', 'graphs understand sums, integrals, derivatives, floor and ceiling, logs with a base, factorials and binomials'],
      ['z = x^2 + y^2', 'a graph with z in it, or an expression in x and y, is drawn in 3D, its surfaces see-through (how much: in its window); select it, then drag inside it or press alt+arrows to turn it, and scroll to zoom'],
      ['(\\cos u \\sin v, \\sin u \\sin v, \\cos v)', 'a surface by u and v (u: 0..pi sets how much is drawn); in the graph’s window, switch contour lines on, or where surfaces meet off'],
      ['y = a \\sin(bx)', 'an unknown letter gets a slider (click its value to type one; set its range in the graph’s window); writing a = 2 in the note or as a row of the graph gives it a fixed value instead'],
      ['(1, 2)   (y, -x)   \\begin{cases}', 'a point, a vector field (arrows), and a piecewise function'],
      ['select a 2D graph', 'it marks where its curves cross the axes and where they turn; drag inside it to pan, and scroll to zoom'],
      ['hold the pen still', 'at the end of a rough line, box, circle or diamond to straighten it'],
      ['drag  /  tap', 'drag to draw, or tap for a box of the default size (hold alt, or turn on snap to the grid, to snap to a grid)'], ['enter', 'label the selected box or arrow, or a new box'],
      ['ctrl+← → ↑ ↓', 'add a box beside this one, connected by an arrow (works while typing a label too)'],
      ['a line’s end near another’s, a line or a box', 'snaps to it and stays attached when it moves; a box you move snaps to the corners of other boxes'],
      ['drag the point where lines meet', 'all the lines move with it; moving one line drags the ends joined to it'],
      ['hold ctrl while dragging  /  s', 'no snapping: it goes exactly where you drop it and comes away from anything it was joined to (s or the ring menu turns snapping off and on)'], ['drag a handle of the selection', 'resize it (works with any tool)'], ['$…$ in a label', 'math, which works just as on the page (shift+enter starts a new line)'],
      ['c  w  -  f', 'colour, width, dashes, fill'], ['← → ↑ ↓', 'move (shift moves by 10)'], ['tab', 'next shape'],
      ['ctrl+d  del', 'copy, delete'], [']  [', 'to the front / back'], ['ctrl+a', 'select all'], ['right-click', 'more actions'], ['esc', 'deselect, then go back to the text'],
      ['pen', 'draws on the note any time (pressure sets the width; the eraser end erases); start typing to go back to text'],
      ['finger', 'draws until you use a pen; then it scrolls and ignores your palm'],
      ['pen’s side button', 'drag to lasso a selection (or to move a shape); tap to open the ring menu'],
      ['finger held still, a long press', 'opens the ring menu with tools, colours and undo (on a selection, actions for it)'],
      ['two / three fingers tapped', 'undo / redo'],
      ['tap the text', '(finger or pen) opens the touch keyboard'],
      ['⋯ beside a selection', '(with a pen or finger) more actions'],
    ]],
  ];
</script>

<div class="help" role="dialog" aria-label="keyboard shortcuts">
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
