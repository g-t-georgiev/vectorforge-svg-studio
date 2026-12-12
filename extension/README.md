# VectorForge SVG Studio

Edit `.svg` files visually and as code, side by side. Select, move, resize and rotate shapes on a live canvas, draw new ones, edit points, text and gradients, combine shapes, and organize everything in Layers. Every change is written straight into the XML as a small edit, so VS Code's undo, save and diff keep working. A built-in optimizer shrinks the file and shows a before/after diff. The studio follows your VS Code color theme.

Also available as a [web app](https://g-t-georgiev.github.io/vectorforge-svg-studio/b/main/) that runs in your browser and installs as a desktop app.

![Canvas editing: a selected shape with its handles, its source line highlighted in the code](https://raw.githubusercontent.com/g-t-georgiev/vectorforge-svg-studio/dev/extension/media/listing-canvas.png)

## Features

### Canvas

- **Select**: click a shape (double-click enters groups, `Ctrl`/`Cmd`-click picks the innermost element). `Shift`-click, drag a box across empty space or press `Ctrl`/`Cmd`+`A` to select several.
- **Transform**: drag to move with smart guides, drag the handles to resize (`Shift` keeps the proportions) or rotate (`Shift` snaps to 15°). Arrow keys nudge (`Shift`: 10 units), `Delete` removes, `Esc` deselects. Several selected elements move, resize, reorder and delete together.
- **Draw**: Rectangle (`R`), Ellipse (`E`), Line (`L`) and Pen (`P`); `V` returns to Select.
- **Text** (`T`): click and type to place text; double-click existing text to edit it in place. Font family, size and weight are in Properties.
- **Gradients** (`G`): drag across a shape to give it a linear gradient, then drag the end points (or a radial gradient's center, radius and focal point). Stops, colors and the gradient type are in Properties, and any shape can use a gradient already in the file.
- **Point editing**: double-click a path, polygon, polyline or line (or press `Enter`) to drag its anchors and curve handles. Double-click the outline to add a point, double-click a point to switch between line and curve. Only the numbers that change are rewritten.
- **Combine shapes**: with two or more shapes selected, **Union** (`Alt+Shift+U`), **Subtract** (`Alt+Shift+S`), **Intersect** (`Alt+Shift+I`) and **Exclude** (`Alt+Shift+X`) turn them into one path.
- **View**: scroll zooms toward the cursor; drag empty space, middle-drag or `Space`+drag pans. Checker, light, dark or grid backgrounds.

Each gesture is one small edit to the file, so `Ctrl+Z` undoes it in one step.

### Layers and Properties

![Layers: the element tree, with a path inside a group selected](https://raw.githubusercontent.com/g-t-georgiev/vectorforge-svg-studio/dev/extension/media/listing-layers.png)

- **Layers**: the document's element tree. Drag rows to reorder or move elements into groups (also `Ctrl`/`Cmd`+`[` and `]`), group with `Ctrl`/`Cmd`+`G` and ungroup with `Ctrl`/`Cmd`+`Shift`+`G`.
- **Lock and hide**: lock an element or hide it on the canvas without touching the file. VS Code remembers both for each file in the workspace, so they are back when you reopen it.
- **Properties**: fill, stroke, opacity, geometry, text, gradients, file visibility (`display="none"`) and any attribute; each change is one undo step.

![Properties of the selected path: fill, stroke, opacity and its attributes](https://raw.githubusercontent.com/g-t-georgiev/vectorforge-svg-studio/dev/extension/media/listing-properties.png)

### Code

- **Real text edits**: changes from the canvas, the panels and the XML pane are written to the document as small range edits, so undo/redo, save, dirty state and the rest of the file stay intact.
- **XML editor**: syntax highlighting in your theme's colors, folding, search (`Ctrl+F`) and tag matching. Moving the cursor selects the element on the canvas, and selecting on the canvas or in Layers selects its source.

### Optimizer

![The optimizer: presets, passes and the bytes each one saves](https://raw.githubusercontent.com/g-t-georgiev/vectorforge-svg-studio/dev/extension/media/listing-optimizer.png)

- Strips comments, editor metadata (Inkscape, Sketch, Illustrator), hidden and empty nodes, rounds coordinates, compacts path data and removes redundant default attributes.
- Safe, Balanced and Aggressive presets, or pick passes yourself and see the bytes each one saves.
- The **Diff** layout shows the original and optimized renders side by side, with a line-by-line diff of the source, before you apply.

### Everything else

- **Layouts**: `split`, `code`, `preview` and `diff`. In narrow editor groups the split stacks vertically and the inspector opens as an overlay.
- **Export**: save a PNG (2x) render or an SVG copy next to the file.
- **Manual**: the book button opens a chaptered manual inside the studio, with a contents tree that follows your reading; it reopens where you left off.
- **Default editor prompt**: VS Code's built-in Image Preview also opens `.svg` files. The first time the studio opens, it offers to become the default for `.svg` (this writes `workbench.editorAssociations` in your user settings). You can always switch with **Reopen Editor With…** or the title-bar buttons, which toggle between the studio and VS Code's text editor.

## Pre-release versions

Builds from the development branch are published to the pre-release channel. On the extension's page, choose **Switch to Pre-Release Version** (or the **Install** dropdown's **Install Pre-Release Version**) to try new features early, and **Switch to Release Version** to go back.

## Commands

| Command                                | Description                                                                                                                                                                        |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SVG Studio: Open Split Preview & XML` | Open the active SVG in the studio.                                                                                                                                                 |
| `SVG Studio: Toggle XML Source View`   | Reopen the active SVG in the built-in text editor.                                                                                                                                 |
| `SVG Studio: Optimize Active SVG`      | Optimize the active SVG in place (works in either view).                                                                                                                           |
| `SVG Studio: Optimize SVG`             | In the Explorer's context menu: optimize the selected `.svg` files without opening them. Files that aren't open are saved; open ones are left modified for you to review and save. |

## Settings

| Setting                                   | Default | Description                                                         |
| ----------------------------------------- | ------- | ------------------------------------------------------------------- |
| `vectorforge.defaultLayout`               | `split` | Layout used when an SVG opens (`split`, `code`, `preview`, `diff`). |
| `vectorforge.optimization.floatPrecision` | `2`     | Decimal places kept when rounding coordinates (0–5).                |

## Notes

- Scripts in SVG files never run. The canvas rebuilds the drawing from an allowlist of SVG elements and attributes, leaving out scripts, event handlers, embedded HTML, animation and external references; thumbnails and exports render it as an image.
- Malformed XML is never rewritten by the optimizer; the error position is shown instead.

## Feedback

Report bugs and request features on [GitHub](https://github.com/g-t-georgiev/vectorforge-svg-studio/issues).
