# VectorForge SVG Studio

Open `.svg` files in a split view: an XML source editor next to a live preview, with a built-in optimizer and a before/after diff. The studio follows your VS Code color theme.

## Features

- **Manual**: the book button in the toolbar opens a chaptered manual inside the studio, with a contents tree that follows your reading; it reopens where you left off.
- **Default editor prompt**: VS Code's built-in Image Preview also opens `.svg` files. The first time the studio opens, it offers to become the default for `.svg` (this writes `workbench.editorAssociations` in your user settings); you can always switch with **Reopen Editor With…** or the title-bar buttons.
- **Custom editor for `*.svg`**: edits in the XML pane are written to the underlying document as small range edits, so undo/redo (`Ctrl+Z` is VS Code's), save, dirty state and the rest of the file stay intact.
- **XML editor**: syntax highlighting in your theme's colors, folding, search (`Ctrl+F`), tag matching. Moving the cursor selects the element in the inspector, and picking an element there selects its source.
- **Live canvas editing**: click to select (double-click enters groups, `Ctrl`/`Cmd`-click picks the innermost element), drag to move with smart guides, drag the handles to resize (`Shift` keeps the aspect ratio) or rotate (`Shift` snaps to 15°), arrow keys nudge (`Shift`: 10 units), `Delete` removes, `Esc` deselects.
- **Drawing tools**: Rectangle (`R`), Ellipse (`E`), Line (`L`) and Pen (`P`) on the canvas tool rail; `V` returns to Select.
- **Layers and Properties**: lock or hide elements on the canvas (editor-only; the file is unchanged), drag rows to reorder or move elements into groups (also `Ctrl`/`Cmd`+`[` and `]`), and edit fill, stroke, opacity, geometry, file visibility (`display="none"`) and any attribute; each change is one undo step.
- **Point editing**: double-click a path, polygon, polyline or line (or press `Enter`) to drag its anchors and curve handles; double-click the outline to add a point, double-click a point to switch line/curve, `Delete` removes the selected point, `Esc` leaves point editing. Only the numbers that change are rewritten. Each gesture is a single small edit to the file, so `Ctrl+Z` undoes it in one step. Scroll zooms toward the cursor; drag empty space, middle-drag or `Space`+drag pans.
- **Layouts**: `split`, `code`, `preview` and `diff`. In narrow editor groups the split stacks vertically and the inspector opens as an overlay.
- **Inspector**: optimizer presets and passes with per-pass byte savings, plus an element tree that jumps to the element's line.
- **Export**: save a PNG (2x) render or an SVG copy next to the file.
- **Optimizer**: strips comments, editor metadata (Inkscape, Sketch, Illustrator), rounds coordinates, compacts path data and removes redundant default attributes. Preview the diff and byte savings before applying.
- **Quick switch**: title-bar buttons toggle between the studio and VS Code's built-in text editor.

## Pre-release versions

Builds from the development branch are published to the pre-release channel. On the extension's page, choose **Switch to Pre-Release Version** (or the **Install** dropdown's **Install Pre-Release Version**) to try new features early, and **Switch to Release Version** to go back.

## Commands

| Command                                | Description                                              |
| -------------------------------------- | -------------------------------------------------------- |
| `SVG Studio: Open Split Preview & XML` | Open the active SVG in the studio.                       |
| `SVG Studio: Toggle XML Source View`   | Reopen the active SVG in the built-in text editor.       |
| `SVG Studio: Optimize Active SVG`      | Optimize the active SVG in place (works in either view). |

## Settings

| Setting                                   | Default | Description                                                         |
| ----------------------------------------- | ------- | ------------------------------------------------------------------- |
| `vectorforge.defaultLayout`               | `split` | Layout used when an SVG opens (`split`, `code`, `preview`, `diff`). |
| `vectorforge.optimization.floatPrecision` | `2`     | Decimal places kept when rounding coordinates (0–5).                |

## Notes

- The preview renders the SVG as an image, so scripts inside SVG files never run.
- Malformed XML is never rewritten by the optimizer; the error position is shown instead.
