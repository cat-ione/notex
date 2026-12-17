<script lang="ts">
  import type { Editor } from '$lib/editor.svelte';
  import type { KeyCtx } from '$lib/keymap';

  let { ed }: { ed: Editor } = $props();

  const sections: [string, [string, string][]][] = [
    ['writing', [
      ['$', 'inline math ($$ for display math)'], ['\\  or  ctrl+k', 'command palette, also \\ commands in the toolbar (↑ ↓ choose; ← → home end, shift, ctrl and the mouse move and select in what you typed; words apart, like “new note”, find a command by what it does)'], ['\\frac  \\alpha …', 'in text, a math command starts a formula with it'],
      ['# ␣   ## ␣   - ␣', 'heading, subheading, bullet list'], ['\\bullets  \\numberlevels', 'in a list: another style of bullet (•, ◦, ▪, –, ★, ➤; again for the next), or a numbered list numbered with its levels together, 1., 1.1., 1.1.1. (also in the format menu)'], ['shift+enter', 'a new line in the same list item, without a new bullet or number; in a box, a new line that stays in the box even after an empty one'], ['1. ␣   tab  shift+tab', 'numbered list, indent / outdent (or two spaces before - or 1. for each level, as in markdown); start with another number, like 5., to count from it'], ['\\restart','in a numbered list: number this item 1 again; again, it counts on from the items above'], ['a) ␣  (a) ␣  a. ␣  i. ␣  (i) ␣', 'lettered or Roman-numeral list; enter continues with b), (ii)'],
      ['ctrl+b  ctrl+i', 'bold, italic (or **bold**, *italic*)'], ['ctrl+shift+x  h', 'strikethrough, highlight (or ~~struck~~, ==highlighted==)'], ['x^2  a_n', 'converted to math automatically, with the math around it: f(x) = x^2 + 1 is one formula'],
      ['`code`  ctrl+e', 'inline code'], ['```py  enter', 'code block (the closing ``` is added for you)'],
      ['\\table   | a | b |', 'table: tab next cell, enter new row, ↓ on the last row leaves the table'],
      ['in a table', 'home / end go to the start / end of the cell, press again for the row; alt+↑ / alt+↓ move the row (with the rows a merge joins it to); to delete a table, \\deletetable or select every cell and delete. On paper a long table goes on over the next pages, broken between its rows'],
      ['\\mergecells  \\splitcells', 'in a table: the cells selected merged into one cell (their text in it), or a cell split into columns and rows (a merged one back into its cells); \\celltop, \\cellmiddle and \\cellbottom set where a cell’s text sits'],
      ['\\addrow  \\addrowabove', 'rows and columns: \\addrow, \\addrowabove, \\addcolumn and \\addcolumnbefore add as many as are selected, \\deleterow and \\deletecolumn delete the ones selected; a merge they cut through grows or shrinks with them'],
      ['⊞ at a table’s corner', 'the table bar (or \\celllines, or select cells): lines round and between the cells, shading, where the text sits, merging and splitting, rows and columns. Pick which lines, then a style (thin, thick, double, dashed, dotted, or no line) to draw them in it; thin is how lines usually are'],
      ['\\linesall  \\linesoutside', 'lines from the keyboard: \\linesall, \\linesoutside, \\linesinside, \\linesbetweenrows, \\linesbetweencolumns, \\linestop, \\linesbottom, \\linesleft, \\linesright, \\linesnone; \\linestyle picks the next style (thin, thick, double, dashed, dotted, no line) and draws the lines just drawn in it, \\shading the cells’ colour'],
      ['drag a table’s lines', 'any line between columns sets their widths (the next column gives way; with shift the table grows, as wide as the page at most), a line under a row its height; double-click a line to fit the text again. alt+→ / alt+← make the column wider or narrower, alt+shift+↓ / ↑ the row taller or shorter, \\evencolumns and \\fitcolumns even them out or fit them again'],
      ['paste cells from a spreadsheet', 'cells copied in Excel, Google Sheets or LibreOffice paste as a table (its first row the header, numbers at the right), or as rows of the table the caret is in'],
      ['Table: …', 'a line starting with Table: right under a table (or above it) is the table’s caption, centred; numbered Table 1, 2… when figures are numbered'],
      ['ctrl+u', 'underline (or ++underlined++)'],
      ['^raised^  ~lowered~', 'superscript and subscript in text (or \\superscript, \\subscript), as 2^nd^ or H~2~O'],
      ['\\redtext  \\clearformatting', 'colour the selected text (red, green, blue, purple; \\nocolour takes it off), or take every style off it'],
      ['\\seriftext  \\textlarger', 'the selected text in a serif, sans serif or monospace typeface (\\sanstext, \\monotext; \\usualfont takes it off), or a size smaller or larger (\\textsmaller; \\usualsize); also in the format menu, and LaTeX keeps them'],
      ['Hebrew, Arabic', 'a paragraph that starts in a script written right to left runs right to left, and ← → go along it that way; text direction in settings sets a note to run one way throughout; LaTeX files keep it, with polyglossia (compile them with XeLaTeX)'],
      ['\\colours  \\highlightcolour', 'colour the selected text, or highlight it, in any colour: pick one or type #rrggbb (also in the format menu, and in the ring menu on a long press on selected text)'],
      ['format (toolbar)', 'the text styles, and alignment; right-click and choose format for the same menu'],
      ['\\center  \\justify', 'centre or justify the paragraph (\\flushleft, \\flushright for left and right); on an image, place it'],
      ['tab  shift+tab', 'in a paragraph, indent it a step more or less (in a list, nest the item)'],
      ['\\spacebefore  \\spaceafter', 'room above or below the paragraph: ½ line, 1, 2, then the usual (settings › look sets the room round each level of heading and between paragraphs for the whole note)'],
      ['\\tablecenter', 'in a table, put the table in the middle of the page (\\tableleft, \\tableright)'],
      ['paste / drop / \\image', 'insert an image (type under it for a caption)'],
      ['![caption](address)', 'an image from the web, kept in the note: alone on a line, a figure; in a line of text, an image in the line (\\imagelink asks for the address; settings › images from links stops images that aren’t kept from loading)'],
      ['\\inlineimage', 'an image from a file in the line of text, the height of the text'],
      ['\\wrapleft  \\wrapright', 'on an image: the text after it wraps round it (\\nowrap puts it on its own line again)'], ['alt+← →', 'resize an image (or drag a corner)'],
      ['ctrl+c  ctrl+x  ctrl+v', 'copy, cut, paste: pasted into Word or OneNote, formulas become real equations and bold, headings and lists stay (settings › math › copy as equations); plain-text apps get the LaTeX'], ['ctrl+f  F3  ctrl+h', 'find, find next, find and replace'], ['F7  right-click', 'spelling: the next word spelled wrong (underlined in red), with suggestions; add a word to the dictionary there. A long press on one with a pen or finger puts them in the ring menu. Settings › typing › spell check sets the language or turns it off'],['ctrl+= ctrl+- ctrl+0', 'zoom (or ctrl+wheel, a pinch)'], ['home  end', 'start / end of the line on the screen, press again for the paragraph'], ['alt+↑ ↓', 'move paragraph up / down'], ['ctrl+z  ctrl+y', 'undo, redo (shows what changed when it’s off-screen, folded or a setting)'], ['ctrl+s  o  n', 'save (the first time, pick a folder on disk for all your notes; in the browser, download the note), open, new'], ['changed elsewhere', 'a note a sync tool changed while you edited it here keeps both versions: the other one is a note of its own beside it'], ['alt+n', 'new note too (in a browser tab, ctrl+n opens a new window instead)'], ['\\savepreset', 'save this note’s setup and text as a preset: new notes can start from it (today’s date filled in where it says {{date}})'], ['\\savepdf  ctrl+p', 'save as a PDF file: pick the theme, paper and margins first (the last ones you used are filled in); lines break where the screen breaks them, shrunk to fit the paper (esc cancels)'], ['ctrl+,', 'settings, for the app or this note, in categories (type to find one; pgup and pgdn go between categories)'], ['settings › keys', 'your own key for any action here: choose it, press enter, then the key (del puts back its own); this list shows the keys you set. Alt+drag can be ctrl+alt+drag there, for Linux desktops that move the window on alt+drag'], ['\\toolbar  \\statusbar', 'show / hide the bars'], ['alt+s  \\scratchpad', 'the scratchpad, a note over the window for working something out on the side; kept as it is till you clear it, after a reload too (esc, alt+s or a click outside closes it)'], ['ctrl+shift+f  \\focus', 'focus mode, which hides the bars and fades other paragraphs (press again to leave)'], ['alt+shift+z  \\screenreader', 'screen reader support, which reads aloud the letter, word or line the caret reaches (formulas in words)'], ['F1', 'keyboard shortcuts (type to find one)'],
    ]],
    ['structure', [
      ['[ ] ␣   [x] ␣', 'checkbox (also after -); ctrl+enter ticks it'],
      ['\\theorem  \\definition  \\proof …', 'put the line in a numbered box (run it again to remove the box); enter adds a line to it, enter twice leaves it (shift+enter always stays in it); LaTeX’s short names work too (\\thm, \\defn, \\pf)'],
      ['\\problem  \\exercise', 'a problem or exercise box, numbered separately (Problem 1, 2…); start it with (4.12) to set the number'],
      ['Hint. ␣  Solution. ␣', 'a hint or a solution for the problem above (\\hint, \\solution); typed on a new line of the problem, it starts there'],
      ['[lines 4]  \\lines5', 'lines to write an answer on, alone on a line (three with [lines] or \\lines); the − and + at their right give a line fewer or more; they print, and a pen writes on them'],
      ['\\blank  \\blank20', 'a blank to fill in: click anywhere on it (or arrow into it) and type the answer, which sits in its middle; alt+← → beside or in it make it shorter or longer (or right-click it); \\blank20 for a long one'],
      ['____', 'three underscores or more show as a line, as long as they are'],
      ['alt+p  \\pin', 'pin the box at the caret (a problem, a theorem…) to the screen, so it stays in view while you write its solution further down: it stops at the top or bottom edge as you scroll it away. Click it to go back to it; × or right-click on it unpins it, and so does alt+p outside a box'],
      ['\\study', 'study mode: hints and solutions hidden, each behind a show button, so you can try a problem first; a PDF leaves the hidden ones out, and in LaTeX export \\solutionsfalse leaves the solutions out and \\hintsfalse the hints'],
      ['> ␣', 'a quote'], ['Theorem. ␣  Def: ␣  Proof. ␣', 'at the start of a line: a theorem, definition or proof box (Lemma, Example, Remark, Problem and the short forms Thm., Def., Pf. too); backspace right after takes it back'],
      ['[^1]   [^1]: …', 'a footnote, with its text on a separate line; ctrl+click or alt+enter jumps between them'],
      ['[@rudin]   [@rudin]: …', 'a citation, shown as [1] in the order cited, with the source on a separate line; LaTeX export makes a bibliography'], ['[@rudin, p. 12]   [@a; @b]', 'a citation with a page, or of several sources'], ['[@   \\importbib', 'typing [@ lists the sources to cite, from the note and from .bib files you read in (or drop on the page); picking one writes it out under References'], ['\\references', 'write out every source cited that isn’t yet'], ['\\addsource', 'cite a source by its DOI, ISBN or PubMed id: looked up at Crossref, Open Library or PubMed, kept in your sources and written out under References'], ['\\rewritesources', 'sources written short, in APA’s style or in Chicago’s (settings › page › sources written as); this writes those in the note the new way'], ['## Primary sources', 'several lists of sources: each heading over sources is a list of its own, a source cited goes in the list of its # section, and LaTeX files keep each list where it is'],
      ['---', 'a horizontal line (alone on a line; *** and ___ too)'],
      ['\\pagebreak', 'page break in the PDF (written \\newpage, as in LaTeX)'],
      ['[toc]', 'a table of contents of the headings after it (alone on a line), with page numbers on paper; click one to go there'],
      ['[lof]  [lot]', 'a list of figures (pictures and diagrams with a caption) or of tables (by their captions), numbered, alone on a line; \\listoffigures and \\listoftables work too'],
      ['\\abstract   > [!abstract]', 'an abstract, as at the top of a paper'],
      ['\\number', 'number the display formula (1), (2)…'],
      ['\\numberrows', 'number each row of equations lined up with \\aligned, (1), (2), (3) down the right (again numbers them as one); LaTeX gets an align'],
      ['\\tag', 'give the display formula a tag of its own, like (1a) or (*), in place of its number (typed in the formula too, as in LaTeX)'],
      ['\\picture  \\savepicture  \\savepng  \\savepicturepdf', 'in a formula: copy it as a picture, or save it as an SVG, a PNG or a PDF of its own, as it looks on the page (a diagram’s right-click menu does the same for it, and copies it as TikZ for a LaTeX file)'],
      ['\\ref', 'reference a formula, theorem, figure, table or heading, like (3), Theorem 2, Figure 1 or Section 2 (what isn’t numbered yet gets a number)'],
      ['\\numberheadings', 'number the headings 1, 1.1, 1.1.1 (add {-} to a heading to skip it)'],
      ['\\numberwithin','restart numbering at each # heading, like (2.5) and Theorem 2.3 (run it again to number through the whole note)'],
      ['\\theoremprefix  \\theoremsuffix', 'what goes before or after theorems’ numbers in this note, as Theorem A.1 in an appendix or Lemma 3′ (also in settings › page)'],
      ['\\reftext', 'beside a reference: words of its own shown instead of its number, as “the main lemma”; it still goes to what it refers to, and LaTeX files make it a link'],
      ['[[a note]]  https://…', 'links: ctrl+click, tap or alt+enter to open one; [[a note]] creates the note if it doesn’t exist'],
      ['[[', 'pick a note to link to (type to filter, enter links it, ] links the name exactly as typed); [[a note#a heading]] links to that heading'],
      ['\\backlinks', 'the desktop app: the notes that link here'],
      ['ctrl+\\  \\pane', 'open a note in a new pane, or shift+ctrl+click a [[link]]; a note that’s already open is switched to'],
      ['\\pdfpane', 'open a PDF in a new pane, like a problem set (or drop a PDF on the page)'],
      ['ctrl+shift+\\  \\duplicate', 'open this note in a second pane; typing in either shows in both'],
      ['ctrl+alt+← →  \\closepane', 'switch to the pane on the left or right; close this pane (drag the divider to resize)'],
      ['ctrl+.  \\foldall', 'fold the section under a heading, the rest of a box, or the items under a list item (the ▾ in the margin too)'],
      ['ctrl+shift+o', 'outline of headings and theorems; click one to go there'],
      ['file', 'the toolbar’s file menu: new note or folder, recent notes, open, save, import, note history, recently deleted'],
      ['ctrl+o', 'recent notes, the one opened last first; type to find any note by name, folder or what it says'],
      ['\\tour', 'the basics again, a slide at a time: the palette (press \\ or ctrl+k and type what you want), drawing, the pen and the hints at the bottom'],
      ['\\resetnotex', 'reset notex to a fresh install: settings, the notes kept and their history, open PDFs (asked first; note files on disk stay; also in the settings, advanced)'],
      ['\\checkupdates', 'the desktop app: look for a newer build now (it looks by itself now and then, and asks before updating; “check for updates” in the settings turns that off)'],
      ['\\notesfolder', 'the desktop app: the folder on disk your notes are saved in, every note a file, in folders as in the explorer; what another program changes there shows up; pick another to move your notes there (also in the file menu)'],
      ['ctrl+shift+e  ☰  \\explorer', 'the desktop app: the notes explorer, your folders and notes as a tree at the left; click to open, drag onto a folder to move or onto a pane’s side to open it beside, + folder makes one, a double click on its empty space makes a note, F2 renames, del twice deletes (a folder with its notes); ↑ ↓ → ← and enter with the keys, esc back to the note'],
      ['\\move', 'the desktop app: move this note to another folder (typing a new name makes one); [[a folder/a note]] links to a note in a folder'], ['recently deleted', 'in the file menu: deleted notes are kept for 30 days (change it in settings); enter restores one. In the web version, the notes you replaced wait there'],
      ['\\loadpdf  (or open a PDF)', 'insert PDF pages to write on, like lecture slides: draw and highlight on each page, with a line for notes under it'],
      ['\\history', 'note history: past versions of this note, saved every few minutes; restore one (ctrl+z undoes it)'],
      ['\\importnotes', 'the desktop app: import notes from a zip, .ntx or .md files (also in the file menu)'],
      ['\\importobsidian', 'in the desktop app, import a whole Obsidian vault (also in the file menu). Each note goes in a folder named after the vault, in its own folders, with its [[links]], callouts, formulas and pictures. Tags in the front matter become a line of #tags, and comments and block ids are left out. Importing it again adds only notes that aren’t here yet'],
      ['\\exportnotes', 'the desktop app: export every note to one zip file, in their folders, to keep as a backup (also in the file menu)'],
      ['\\markdown  \\copymarkdown', 'save / copy as markdown (.md files open too)'],
      ['ctrl+n', 'a new note: pick a preset (lecture notes, problem set, essay, report, cheat sheet, whiteboard…), change any part, enter makes it; type to find a preset, ↑ ↓ to choose one'],
      ['\\pagesetup', 'page setup for this note: pageless, pages (A4, Letter, A5… portrait or landscape, shown separately or as one continuous page) or an infinite canvas; margins, header and footer with {page} {pages} {title} {author} {section} {subsection} {subsubsection}…, and another header and footer for some pages (an appendix, say), title placement, columns, page numbers; which tools the note uses (typing, drawing, annotations, note links, checklists, PDF slides), where a tool that’s turned off is hidden from the palette, toolbar and menus, and essays, papers, reports and exams start with the notebook tools turned off; ctrl+z undoes it'],
      ['\\copyas', 'a copy of this note set up another way (a preset, or any part changed), or saved as a markdown, LaTeX or PDF file'],
      ['\\savepreset', 'keep this note’s setup as a preset for new notes (or “save as preset…” in the setup); × deletes one of yours there'],
      ['\\latex  \\copylatex', 'save as a LaTeX file that compiles as it is (Overleaf too), or copy the note as LaTeX to paste into a document of your own; the note’s class, paper, header and footer, title and columns are in its preamble'],
      ['ctrl+o  or drop a .tex', 'open a LaTeX file as a note: sections, lists, theorems, numbered equations, \\ref'],
    ]],
    ['math', [
      ['/', 'fraction'], ['^  _', 'superscript / subscript: x^2, x^10, e^-x'], ['^(…)  _(…)', 'longer scripts: e^(-x^2/2), \\int_0^(2\\pi)'],
      ['( [ {', 'brackets (typing ( before an unmatched ) pairs them; backspace or delete removes one bracket at a time)'], ['"', 'text inside math'], ['\\alpha  ;a', 'greek letters'], ['sin  log  max', 'function names, set upright as you type them (settings › substitutions has more: greek letters, roots, RR for ℝ…)'],
      ['\\name', 'LaTeX command: \\sqrt, \\in, \\sin, \\int_0^1'],
      ['\\int  \\sum  \\lim', 'inserted with empty limits: space moves from the lower limit to the upper, then out (\\intop and \\sumop have no limits)'], ['-> => <= != +-', '→ ⇒ ≤ ≠ ±'],
      ['space / tab', 'leave the slot / next slot'],
      ['backspace right after', 'undoes an automatic conversion, so a/ stays a slash and xx stays xx (ctrl+z works too, and in text it undoes -> and - as well)'], ['\\slash  \\dollar', 'a literal / or $ (in text: \\dollar, and \\\\ types a \\)'],
      ['ctrl+← →', 'move by word (with shift, select)'], ['& enter', 'matrix: new column / row'], ['$$\\aligned   & enter', 'equations in columns: each & starts a new column (two & for a third), enter a new line; a column left empty shows nothing'], ['\\array   \\alignleft \\aligncenter \\alignright', 'columns, each aligned left, center or right (left by default)'], ['\\dsum \\dint \\dlim …', 'a full-size operator in a sentence, limits above and below (like \\dfrac)'], ['\\cd', 'a commutative diagram: objects with & between them, and in the cells between, the label of each arrow across or down (leave it empty for an arrow without a label, or type \\quad for no arrow; start a cell with another arrow, such as <- or \\uparrow, to draw that one, or with a relation such as \\cong to show it there); a middle cell starting with \\searrow, \\nearrow, \\swarrow or \\nwarrow draws a diagonal arrow; \\addrow and \\addcolumn add objects with their arrows. LaTeX files get it as tikz-cd, or xymatrix (a setting), and both are read in'], ['\\rightleftarrows  \\circlearrowright', 'in a commutative diagram: two arrows between the same objects (or two arrows typed one after the other), labelled with ^ and _; a loop after an object, its label after it, on a side with room'], ['alt+arrows  alt+shift+arrows', 'in a commutative diagram: move an arrow’s head to another object (for a longer or slanted arrow), or a loop round its object; bend an arrow that way (\\bendarrow, \\longerarrow, \\dashedarrow and \\moveloop do the same from the palette or a right-click)'], ['\\pmatrix2x3', 'a matrix of any size (bmatrix, vmatrix, Bmatrix, Vmatrix, matrix too); the size can follow a misspelt name or the matrix the palette has highlighted, and any letter can go between: \\pmtrix3z4'], ['\\transpose  \\brackets  \\parens …', 'in a matrix: transpose it, change the brackets'], ['\\vline  \\hline', 'in a matrix or an array: a line after this column (or before the last), or under this row (or over the last), as in an augmented matrix; again takes it away'], ['\\union  \\integral …', 'the palette also finds symbols by meaning: \\union finds ∪'], ['settings › math font', 'formulas’ letters and digits in Latin Modern, STIX Two, Fira or Libertinus (or Cambria Math where it’s installed) instead of KaTeX’s own; LaTeX files get the package for it'], ['\\addrow \\deleterow \\addcolumn \\deletecolumn', 'in a matrix (or right-click it); backspace in an empty row or column removes it'], ['shift+← → / ctrl+a', 'select'], ['/  (  \\cmd', 'wrap the selection'], ['$  →  esc', 'exit math'],
    ]],
    ['drawing  (\\arrow  \\circle  \\box …)', [
      ['ctrl+d', 'draw menu'],
      ['select, then \\cmd', 'draw on the selection'],
      ['← → ↑ ↓  or click', 'choose a word or symbol'], ['shift+↑ / shift+↓', 'select parent / child expression'],
      ['shift+← →', 'extend selection'], ['home  end', 'first / last on the line'], ['tab', 'jump labels'], ['enter', 'confirm start, then end'],
      ['alt+drag', 'draw an arrow'], ['alt+shift+drag', 'draw the most recent shape'],
      ['\\rightbrace  \\leftbrace', 'a brace beside the selection, which can be several lines; shift+← → or its handles add and remove lines'],
      ['\\note', 'a note on the selection with no shape drawn, under it (one left empty goes away)'],
      ['in a matrix', 'alt+shift+drag from one entry to another takes in the cells between; choosing, c takes in the column, r the row, shift+arrows more cells, alt+↑ the whole matrix'],
    ]],
    ['editing a drawing  (click it, or \\drawings)', [
      ['drag handles', "move an arrow's ends or reshape it"], ['↑ ↓  ← →', 'bend / shift the curve'], ['0', 'straighten'], ['t', 'arrowheads / next shape'], ['d', 'dashed'], ['b', 'draw boxes around the ends'],
      ['c', 'colour'], ['l', 'add a note'], ['s  e', 'move the start / end (e for a shape)'], ['shift+s  shift+e', 'choose which side the start / end attaches to'], ['r', 'reverse'], ['del', 'delete'],
      ['shift+← →', 'resize a shape (ctrl+shift resizes from the start)'], ['alt+arrows', 'move a note (shift moves by 1px)'], ['alt+0', 'reset note position'], ['alt+r', 'make room in the text for a note you moved, or lay it over the text again'],
      ['shift+f10', 'all actions'], ['\\', 'search actions'],
    ]],
    ['mouse', [
      ['click / right-click', 'select / context menu'], ['right-click the page', 'copy, paste, draw, undo'], ['double-click', 'edit note'],
      ['drag a shape', 'move it'], ['drag an arrow', 'bend it'], ['drag an end handle', 'move it; drop on a side to anchor'],
      ['scroll over it', 'next shape or bend (with shift, colour)'], ['middle-click', 'delete'],
      ['drag a note', 'move it; it lies over the text, which stays where it is (alt+r makes room for it, alt+0 puts it back)'], ["drag a shape's ends", 'resize'],
    ]],
    ['diagrams and the pen  (\\diagram  \\sketch)', [
      ['ctrl+shift+d', 'draw in the diagram at the caret, or on the note; press again to stop'],
      ['v p h l a r o d n u k @ . t g e', 'select, pen, highlighter, line, arrow, box, ellipse, diamond, triangle or polygon (n again on one selected adds a side), arc (drag its ends round; u again on one selected makes it a pie slice), spiral, point (a small cross; . again on one selected for the next sign: plus, dot, circle, square, triangle, diamond, star), curly brace (its label under its point), text, graph, eraser'],
      ['\\graph', 'insert a graph and type formulas, one per row (y = sin x); double-click a graph, or select it and press enter, to edit it'],
      ['in a graph’s window', 'enter adds a row, ↑ ↓ move between rows, backspace in an empty row removes it, esc closes; click the coloured dot by a row to change the curve’s colour, make its line dashed, dotted, thin or thick, or hide it; sliders and ranges are under the rows, and you can type a slider’s value'],
      ['axes (graph window)', 'a 2D graph’s axes crossing where 0 is, as a frame, at the edges or none; with arrows at their ends, small ticks between, more or fewer ticks, smaller, larger or no numbers, and the grid on or off'],
      ['+ add a table (graph window)', 'a table of points, drawn as dots; a row like y₁ ~ a x₁ + b fits a formula to them, showing the values it finds and R²'],
      ['point at a curve (graph window)', 'shows the coordinates; the dots mark where curves cross the axes and each other, and turning points: click one to keep its coordinates showing'],
      ['drag the graph (graph window)', 'pans a 2D graph (with any mouse button) and turns a 3D one (left or middle button; right-drag pans it); scroll to zoom, or use the zoom slider under the rows for finer steps'],
      ['x = y^2   x^2 + y^2 = 1', 'equations work too: x = y^2 is drawn directly, and others, like x^2 + y^2 = 1, are traced (a circle, or a sphere in 3D)'],
      ['y < x^2   x^2 + y^2 ≤ 1', 'an inequality is shaded (with a dashed edge for < and >); in 3D it’s a solid'],
      ['y = x^2 \\{0 < x < 2\\}', 'a curve drawn only where what’s in braces after it holds (type { for the braces)'],
      ['(\\cos t, \\sin t)   r = 1 + \\cos\\theta', 'a parametric curve in t, or a polar curve in θ (set the ranges in the graph window); (\\cos t, \\sin t, t) is a curve in 3D'],
      ['\\sum  \\int  \\frac{d}{dx}', 'graphs understand sums, integrals, derivatives, floor and ceiling, logs with a base, factorials and binomials'],
      ['z = x^2 + y^2', 'a graph with z in it, or an expression in x and y, is drawn in 3D with see-through surfaces (set how see-through in the graph window); select it, then drag inside it or press alt+arrows to turn it, and scroll to zoom'],
      ['(\\cos u \\sin v, \\sin u \\sin v, \\cos v)', 'a surface in u and v (a range like u: 0..pi limits how much is drawn); in the graph window, turn on contour lines (on the surfaces or on the floor), colour it by height (with its key beside it), turn off where surfaces meet, look at it from the front, the side or above, or save it as a web page anyone can turn in a browser'],
      ['y = a \\sin(bx)', 'an unknown letter gets a slider (click the value to type one; set the range in the graph window); write a = 2 in the note or as a graph row to fix its value instead'],
      ['(1, 2)   (y, -x)   \\begin{cases}', 'a point, a vector field (arrows), and a piecewise function'],
      ['trajectories (graph window)', 'a vector field’s paths, as in a phase portrait: from points spread over the graph, or shift+click the graph to start one there (again on it takes it away)'],
      ['select a 2D graph', 'marks where curves cross the axes and their turning points; scroll to zoom'],
      ['drag in a graph', 'in its empty space, pans a 2D graph and turns a 3D one, selected or not (with the pen’s side button too); by its edge, moves it'],
      ['two fingers on a graph', 'pinch to zoom the graph and drag to pan it, drawing or not (the page stays as it is)'],
      ['zoom  pan (ring menu)', 'with only the pen: open the ring over a graph and pick zoom, then drag round the dial, clockwise to zoom in and the other way to zoom out; or pick pan and drag the graph; tap to finish'],
      ['draw on a graph', 'what you draw inside a graph (strokes, lines, arrows, and boxes or text that fit inside it) moves with it when you zoom, pan, move or resize it, and is cut off at its edge; the eraser erases it but never the graph (select the graph and press delete for that); after you type a graph’s formulas with the pen in hand, the pen is ready to draw on it'],
      ['hold the pen still', 'at the end of a rough line, box, circle or diamond to straighten it, with the highlighter too (hold to straighten in settings turns it off)'],
      ['scribble over a drawing', 'quickly back and forth, to erase what it covers (a slow scribble, or one over nothing, stays; turn it off in settings, drawing & pen, scratch out to erase)'],
      ['drag  /  tap', 'drag to draw, or tap for a box of the default size (hold alt, or turn on snap to the grid, to snap to a grid)'], ['enter', 'label the selected box or arrow, or a new box'],
      ['ctrl+← → ↑ ↓', 'add a box beside this one, connected by an arrow (works while typing a label too)'],
      ['a line’s end near another’s, a line or a box', 'snaps to it and stays attached when it moves; a box you move snaps to the corners of other boxes'],
      ['drag the point where lines meet', 'all the lines move with it; moving one line drags the ends joined to it'],
      ['hold ctrl while dragging  /  s', 'no snapping: it goes exactly where you drop it and comes away from anything it was joined to (s or the ring menu turns snapping off and on)'], ['drag a handle of the selection', 'resize it (works with any tool); a side’s handle moves only that side, and a side too short to show one is dragged anywhere along it; hold ctrl to resize from the middle, and shift on a corner to keep the proportions'], ['drag just outside the selection', 'move it (handy for a small shape)'], ['$…$ in a label', 'math, which works just as on the page (shift+enter starts a new line)'],
      ['c  w  -  f', 'colour, width, dashes (dashed, then dotted, then solid), fill'], ['← → ↑ ↓', 'move (shift moves by 10)'], ['tab', 'next shape'],
      ['>  <  m  ,', 'a selected line’s mark at its end, its start, its middle or each of its bends: an arrowhead, a filled one, a bar, two bars, a dot, a circle, a cross, then none (or use the buttons in the bar)'],
      ['z', 'draw a selected line as a wave, a zigzag, a spring or a ruler (its ticks numbered), then straight again'],
      ['r on a selected box', 'round corners (a flat box becomes a pill); r again for square ones'],
      ['drag the middle of a selected line', 'bends it there (each straight part of it shows a small dot in its middle to drag); drag a bend point to move it, back in line to take it out, or double-click it'],
      ['b', 'bend a selected line at a square corner, then the other way, then straight again'],
      ['shift+b', 'make a selected line a smooth curve through its bend points (a straight one bows out into a curved arrow); again for its corners back'],
      ['drag the handle above the selection  /  alt+← →', 'turn it round its middle (hold shift to turn by 15° at a time); alt+← → turns it by 15°; a graph moves round but stays upright'],
      ['x', 'a dot where the selected lines and shapes cross one another (not where they only meet at their ends)'],
      ['ctrl+g  ctrl+shift+g','group the selected shapes, so a click picks them all and they move and copy together; ungroup them'],
      ['ctrl+d  del', 'copy, delete'], [']  [', 'to the front / back'], ['ctrl+a', 'select all'], ['right-click', 'more actions'], ['esc', 'deselect, then go back to the text'],
      ['after drawing a shape', 'the tool stays, so the next shape is drawn at once (keep the tool, in settings, turns that off); the new shape stays selected, its handles to resize it. With a pen, its lines (or just inside or outside them) move it, and a press anywhere else lets it go first'],
      ['a polygon or spiral selected', '− and + in the bar (or shift+n and n) for a side or turn fewer or more; drag a corner to move it, the dot in the middle of a side to add one, and double-click a corner to take it away'],
      ['pen', 'draws on the note any time (pressure sets the width; the eraser end erases); start typing to go back to text'],
      ['page edges', 'while you draw on the note, dashed lines show the left and right edges of the text; a PDF cuts off ink past them, so it fades there (turn them off in settings, under drawing); you can’t start drawing beside the page, and a stroke that goes past its side is cut off there'],
      ['finger', 'draws until you use a pen; then it scrolls and ignores your palm'],
      ['pen’s side button', 'drag with the tip down to lasso a selection (or to move a shape); tap to open the ring menu; press it again over an item to choose that item, or anywhere else to close the menu'],
      ['ring menu', 'pen, highlighter, arrow, box, ellipse, graph, eraser and colour to start with; on a graph, zoom and pan too; on a selection, what can be done to it, delete always at the bottom. Choose what each holds, and in what order, in settings (drawing & pen, ring menu); colour and line width open a ring of their own where you chose them'],
      ['pen’s eraser button', 'tap it in the air to go back to the pen from another tool; tap it twice to undo, and each tap after that undoes once more'],
      ['finger held still, a long press', 'opens the ring menu with tools, colours and undo (on a selection, actions for it)'],
      ['two / three fingers tapped', 'undo / redo (finger taps undo in settings turns it off)'],
      ['tap the text', '(finger or pen) opens the touch keyboard'],
      ['⋯ beside a selection', '(with a pen or finger) more actions; press on it and slide to an action to choose it as you let go, with the pen’s side button too'],
    ]],
  ];

  // each section's keys and what they do, said with the keys you set (settings › keys), each
  // section where its keys work
  const WHERE: Record<string, KeyCtx> = { writing: 'text', structure: 'text', math: 'math', drawing: 'text', editing: 'style', mouse: 'style', diagrams: 'sketch' };
  const said = $derived(
    sections.map(([name, rows]) => {
      const ctx = WHERE[name.split(' ')[0]] ?? 'text';
      return [name, rows.map(([k, d]) => [ed.keysSaid(k, ctx, 'list'), ed.keysSaid(d, ctx)])] as [string, [string, string][]];
    }),
  );

  // Typing filters the rows: each word typed is somewhere in the key or what it does (or the
  // section's name, so "math" lists the math section)
  let query = $state('');
  const shown = $derived.by(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return said;
    return said
      .map(([name, rows]) => [name, rows.filter(([k, d]) => words.every((w) => `${name} ${k} ${d}`.toLowerCase().includes(w)))] as [string, [string, string][]])
      .filter(([, rows]) => rows.length);
  });
  // (not on a touch screen: focusing the field would bring up its keyboard over the list)
  const focus = (el: HTMLInputElement) => {
    if (ed.pointer !== 'touch') el.focus();
  };
  // (the field's own keys: editing what's typed in it)
  const EDITING = /^(a|c|v|x|z|y|Backspace|Delete|ArrowLeft|ArrowRight|Home|End|Control|Shift|Alt|Meta)$/i;
  function close(field: HTMLInputElement) {
    // (out of the field first: it stays a moment as the help fades, and keys typed into a
    // field don't reach the note)
    field.blur();
    ed.showHelp = false;
  }
  function onkey(e: KeyboardEvent) {
    const field = e.currentTarget as HTMLInputElement;
    // esc clears what's typed, then closes; F1 closes as it opened it
    if (e.key === 'Escape' && query) query = '';
    else if (e.key === 'Escape' || e.key === 'F1') close(field);
    else if ((e.ctrlKey || e.metaKey || e.altKey) && !EDITING.test(e.key)) {
      // the app's keys (ctrl+o, ctrl+n…): the help closes, and they go on as they would from the note
      close(field);
      window.dispatchEvent(new KeyboardEvent('keydown', e));
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }
</script>

<div class="help" role="dialog" aria-label="keyboard shortcuts">
  <div class="head">
    <div class="title">keyboard shortcuts</div>
    <div class="search"><span class="sigil">/</span><input use:focus bind:value={query} onkeydown={onkey} placeholder="find a key or action" spellcheck="false" aria-label="find a key or action" /></div>
  </div>
  <div class="grid">
    {#each shown as [name, rows] (name)}
      <section>
        <h3>{name}</h3>
        {#each rows as [k, d]}
          <div class="row"><kbd>{k}</kbd><span>{d}</span></div>
        {/each}
      </section>
    {:else}
      <div class="none">no key or action has “{query.trim()}”</div>
    {/each}
  </div>
  <div class="foot">
    <button class="welcome" onclick={() => ed.openWelcome()}>open the welcome note</button>
    <span>{ed.input === 'mouse' ? 'click outside to close' : 'type to find · esc to close'}</span>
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
  .head { display: flex; align-items: center; gap: 16px; margin-bottom: 12px; flex-wrap: wrap; }
  .title { font-size: 15px; font-weight: 700; color: var(--accent); }
  .search {
    flex: 1;
    min-width: 180px;
    display: flex;
    align-items: center;
    gap: 8px;
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 3px 8px;
  }
  .search:focus-within { border-color: var(--accent); }
  .sigil { color: var(--accent); }
  .search input { flex: 1; min-width: 0; background: none; border: 0; outline: none; color: var(--fg); font: inherit; padding: 0; }
  .none { color: var(--muted); }
  /* (help is 12px, but an input under 16px makes a phone zoom in on it) */
  @media (pointer: coarse) { .search input { font-size: 16px; } }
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
