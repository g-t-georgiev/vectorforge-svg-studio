# VectorForge SVG Studio

Open `.svg` files in a split view: an XML source editor next to a live preview, with a built-in optimizer and a before/after diff. The studio follows your VS Code color theme.

## Features

- **Custom editor for `*.svg`**: edits in the XML pane are written to the underlying document as small range edits, so undo/redo (`Ctrl+Z` is VS Code's), save, dirty state and the rest of the file stay intact.
- **XML editor**: syntax highlighting in your theme's colors, folding, search (`Ctrl+F`), tag matching. Moving the cursor selects the element in the inspector, and picking an element there selects its source.
- **Live canvas**: click an element in the preview to select it (its source and tree row follow), scroll to zoom toward the cursor, drag or middle-drag to pan, `Esc` to deselect. The pointer position is shown in document units.
- **Layouts**: `split`, `code`, `preview` and `diff`. In narrow editor groups the split stacks vertically and the inspector opens as an overlay.
- **Inspector**: optimizer presets and passes with per-pass byte savings, plus an element tree that jumps to the element's line.
- **Export**: save a PNG (2x) render or an SVG copy next to the file.
- **Optimizer**: strips comments, editor metadata (Inkscape, Sketch, Illustrator), rounds coordinates, compacts path data and removes redundant default attributes. Preview the diff and byte savings before applying.
- **Quick switch**: title-bar buttons toggle between the studio and VS Code's built-in text editor.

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
