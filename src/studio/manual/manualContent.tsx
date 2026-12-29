/**
 * The in-app manual: chapters, each with sections, written for the host the studio runs
 * in (the web app or VS Code). Ids are stable: they are used as anchors and remembered as
 * the reading position.
 */
import type { ReactNode } from "react";

export interface ManualSection {
  id: string;
  title: string;
  body: ReactNode;
}

export interface ManualChapter {
  id: string;
  title: string;
  intro?: ReactNode;
  sections: ManualSection[];
}

export interface ManualContext {
  host: "web" | "vscode";
  /** "Ctrl" or "⌘". */
  mod: string;
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-block min-w-5 px-1.5 py-px text-[11px] font-mono font-medium text-center rounded border border-vf-control-border bg-vf-input text-vf-fg align-baseline">
      {children}
    </kbd>
  );
}

function P({ children }: { children: ReactNode }) {
  return <p className="leading-relaxed text-vf-fg">{children}</p>;
}

function Ul({ children }: { children: ReactNode }) {
  return <ul className="list-disc pl-5 space-y-1.5 leading-relaxed text-vf-fg">{children}</ul>;
}

function Tip({ children }: { children: ReactNode }) {
  return (
    <p className="px-3 py-2 rounded border border-vf-accent/30 bg-vf-accent/10 text-vf-fg leading-relaxed">
      {children}
    </p>
  );
}

function Shortcuts({ rows }: { rows: Array<[ReactNode, string]> }) {
  return (
    <table className="w-full text-left border-collapse">
      <tbody>
        {rows.map(([keys, action], i) => (
          <tr key={i} className="border-b border-vf-border last:border-b-0">
            <td className="py-1.5 pr-4 align-top whitespace-nowrap">{keys}</td>
            <td className="py-1.5 text-vf-fg">{action}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function manualChapters({ host, mod }: ManualContext): ManualChapter[] {
  const web = host === "web";
  return [
    {
      id: "start",
      title: "Getting started",
      intro: (
        <P>
          VectorForge edits SVG files two ways at once: as code, and directly on a live canvas.
          Every change you make on the canvas or in the panels is written back into the file as a
          small, precise edit, so your formatting and comments stay as they are.
        </P>
      ),
      sections: [
        {
          id: "start-layout",
          title: "Layout",
          body: (
            <>
              <P>The toolbar switches between four layouts:</P>
              <Ul>
                <li>
                  <strong>Split</strong>: code on one side, canvas on the other. Drag the divider to
                  resize; in a narrow window they stack.
                </li>
                <li>
                  <strong>Code</strong> or <strong>Preview</strong>: one of them, full size.
                </li>
                <li>
                  <strong>Diff</strong>: the optimizer's result next to the original.
                </li>
              </Ul>
              <P>
                <strong>Inspector</strong> opens the side panel with Layers, Properties and
                Optimize. In a narrow window it slides over the canvas; <Kbd>Esc</Kbd> closes it.
              </P>
              {web && (
                <P>
                  The address bar keeps the page, layout and inspector tab, so you can bookmark a
                  view or send it to someone. Your own files are not part of the link.
                </P>
              )}
            </>
          ),
        },
        {
          id: "start-files",
          title: web ? "Opening files" : "Opening SVG files in VS Code",
          body: web ? (
            <>
              <P>
                Use <strong>Open .svg</strong>, drop a file onto the window, or start from the
                <strong> New</strong> button. Each file gets its own tab; a tab shows{" "}
                <em>Modified</em> once you change it.
              </P>
              <P>
                With <strong>Install app</strong> in the top bar (Chrome, Edge), VectorForge runs as
                a desktop app, works offline, and can open <code>.svg</code> files from your file
                manager.
              </P>
            </>
          ) : (
            <>
              <P>
                VS Code also has a built-in Image Preview for SVG. The first time the studio opens,
                choose <strong>Make Default</strong> so <code>.svg</code> files always open here.
                You can switch any time with <strong>Reopen Editor With…</strong>, and{" "}
                <strong>Text Editor</strong> in the toolbar opens the plain text editor.
              </P>
              <P>
                Edits go straight into the document: save with <Kbd>{mod}+S</Kbd>, and undo and redo
                work as everywhere in VS Code.
              </P>
            </>
          ),
        },
        {
          id: "start-version",
          title: "Versions and what changed",
          body: (
            <>
              <P>
                The version you are running is shown{" "}
                {web ? "next to the name in the top bar and " : ""}
                at the top of this manual. A build that is not a release adds the commit it was
                built from, for example <code>1.2.0+f97b93f</code>.
              </P>
              <P>
                {web
                  ? "Every release is listed with its new features and fixes in the changelog on the project’s GitHub Releases page, which also has the VS Code extension (.vsix) to download."
                  : "The Changelog tab on the extension’s page in VS Code lists every release with its new features and fixes. Each release is also on the project’s GitHub Releases page, with the .vsix to install by hand."}
              </P>
            </>
          ),
        },
      ],
    },
    {
      id: "canvas",
      title: "The canvas",
      intro: <P>The canvas renders the file live. Select, move, resize and rotate here.</P>,
      sections: [
        {
          id: "canvas-select",
          title: "Selecting",
          body: (
            <>
              <Ul>
                <li>A click selects the top-level element under the pointer (often a group).</li>
                <li>Double-click to go one level deeper into a group.</li>
                <li>
                  <Kbd>{mod}</Kbd>+click selects the innermost element directly.
                </li>
                <li>
                  Click empty space or press <Kbd>Esc</Kbd> to deselect.
                </li>
              </Ul>
              <P>
                The selection is shared: the code editor highlights the element's tag, and Layers
                and Properties show it. Moving the code cursor into a tag selects that element on
                the canvas.
              </P>
            </>
          ),
        },
        {
          id: "canvas-multi",
          title: "Selecting several elements",
          body: (
            <>
              <Ul>
                <li>
                  <Kbd>Shift</Kbd>+click adds an element to the selection, or takes it out.
                </li>
                <li>
                  Drag across empty space on the drawing to select with a box: everything entirely
                  inside it is selected. <Kbd>Shift</Kbd> adds to the selection.
                </li>
                <li>
                  <Kbd>{mod}+A</Kbd> selects everything at the current level.
                </li>
                <li>
                  In Layers, <Kbd>Shift</Kbd>+click or <Kbd>{mod}</Kbd>+click a row to add or remove
                  it.
                </li>
              </Ul>
              <P>
                Box selection and <Kbd>{mod}+A</Kbd> work at the level you are in: after you
                double-click into a group, they pick elements inside that group; otherwise the
                top-level elements.
              </P>
              <P>
                Several selected elements share one box: drag them together, drag its handles to
                resize or rotate them all, nudge them with the arrow keys, or press{" "}
                <Kbd>Delete</Kbd>. Each of these is one undo step. Properties shows what they have
                in common and sets fill, stroke and stroke width on all of them at once.
              </P>
            </>
          ),
        },
        {
          id: "canvas-boolean",
          title: "Combining shapes",
          body: (
            <>
              <P>
                Select two or more shapes (paths, rectangles, circles, ellipses, polygons and
                polylines) in the same group, then use Combine in Properties or a shortcut:
              </P>
              <Ul>
                <li>
                  <strong>Union</strong> (<Kbd>Alt+Shift+U</Kbd>) merges them into one outline.
                </li>
                <li>
                  <strong>Subtract</strong> (<Kbd>Alt+Shift+S</Kbd>) cuts the shapes above out of
                  the bottom one.
                </li>
                <li>
                  <strong>Intersect</strong> (<Kbd>Alt+Shift+I</Kbd>) keeps only where all of them
                  overlap.
                </li>
                <li>
                  <strong>Exclude</strong> (<Kbd>Alt+Shift+X</Kbd>) keeps where an odd number of
                  them overlap, cutting out the rest.
                </li>
              </Ul>
              <P>
                The result is one <code>&lt;path&gt;</code> in place of the bottom-most shape (the
                first in the code). It keeps that shape's id, class, fill, stroke and style; the
                other shapes are removed. Lines, curves and arcs stay as they are. A result in
                several pieces, or with holes, gets <code>fill-rule="evenodd"</code>.
              </P>
              <Tip>
                Shapes with the same <code>transform</code> keep it on the result; otherwise the
                transforms are applied to the points. Undo restores the shapes in one step.
              </Tip>
            </>
          ),
        },
        {
          id: "canvas-view",
          title: "Zooming and panning",
          body: (
            <Ul>
              <li>Scroll to zoom toward the pointer; the percentage shows the real scale.</li>
              <li>
                Drag the empty area around the drawing, drag with the middle button, or hold{" "}
                <Kbd>Space</Kbd> and drag to pan. (Dragging across empty space on the drawing itself
                selects with a box.)
              </li>
              <li>Click the percentage (or the fit button) to fit the drawing again.</li>
            </Ul>
          ),
        },
        {
          id: "canvas-move",
          title: "Moving and smart guides",
          body: (
            <>
              <P>
                Drag the selection to move it. Edges and centers snap to other elements and to the
                canvas, shown by dashed red guides.
              </P>
              <Ul>
                <li>
                  <Kbd>Alt</Kbd> while dragging: no snapping.
                </li>
                <li>
                  <Kbd>Shift</Kbd> while dragging: move along one axis.
                </li>
                <li>
                  Arrow keys nudge by one unit, <Kbd>Shift</Kbd>+arrow by ten.
                </li>
              </Ul>
            </>
          ),
        },
        {
          id: "canvas-resize",
          title: "Resizing and rotating",
          body: (
            <>
              <Ul>
                <li>
                  Drag one of the eight square handles to resize; the opposite side stays put.{" "}
                  <Kbd>Shift</Kbd> keeps the proportions (circles always do).
                </li>
                <li>
                  Drag the round handle above the box to rotate; <Kbd>Shift</Kbd> snaps to 15°.
                </li>
              </Ul>
              <Tip>
                Shapes are resized through their own attributes (<code>width</code>, <code>r</code>,
                path data…) where possible, and through <code>transform</code> otherwise. Each
                gesture is one undo step.
              </Tip>
            </>
          ),
        },
        {
          id: "canvas-delete",
          title: "Deleting and undo",
          body: (
            <P>
              <Kbd>Delete</Kbd> removes the selected element. <Kbd>{mod}+Z</Kbd> undoes and{" "}
              <Kbd>{mod}+Shift+Z</Kbd> or <Kbd>{mod}+Y</Kbd> redoes, from the canvas or the code
              editor{web ? "" : ", through VS Code"}.
            </P>
          ),
        },
      ],
    },
    {
      id: "points",
      title: "Editing points",
      intro: (
        <P>
          Paths, polygons, polylines and lines can be edited point by point. Double-click the
          selected shape, or press <Kbd>Enter</Kbd>, to start; <Kbd>Esc</Kbd> stops.
        </P>
      ),
      sections: [
        {
          id: "points-move",
          title: "Moving points and handles",
          body: (
            <P>
              Squares are points and circles are curve handles. Drag either; moving a point brings
              its handles along. Click a point to select it, then use the arrow keys to nudge it.
            </P>
          ),
        },
        {
          id: "points-add",
          title: "Adding and removing points",
          body: (
            <Ul>
              <li>Double-click the outline to add a point there; curves keep their shape.</li>
              <li>
                <Kbd>Delete</Kbd> removes the selected point (never the whole shape).
              </li>
            </Ul>
          ),
        },
        {
          id: "points-curves",
          title: "Lines and curves",
          body: (
            <P>
              Double-click a point to switch the segment that ends there between a straight line and
              a curve. Only the numbers you change are rewritten; relative path data stays relative.
            </P>
          ),
        },
      ],
    },
    {
      id: "drawing",
      title: "Drawing",
      intro: (
        <P>
          The tool rail on the canvas creates new shapes and text, and edits gradients. New elements
          go into the selected group, or next to the selected element, and are selected afterwards.
        </P>
      ),
      sections: [
        {
          id: "drawing-shapes",
          title: "Rectangles, ellipses and lines",
          body: (
            <>
              <P>
                Pick Rectangle <Kbd>R</Kbd>, Ellipse <Kbd>E</Kbd> or Line <Kbd>L</Kbd> and drag on
                the canvas. <Kbd>V</Kbd> returns to Select.
              </P>
              <Ul>
                <li>
                  <Kbd>Shift</Kbd>: square, circle, or a line at 45° steps.
                </li>
                <li>
                  <Kbd>Alt</Kbd>: draw from the center.
                </li>
              </Ul>
            </>
          ),
        },
        {
          id: "drawing-pen",
          title: "Pen",
          body: (
            <Ul>
              <li>
                <Kbd>P</Kbd>, then click for corners and drag for smooth curves.
              </li>
              <li>Click the first point to close the shape.</li>
              <li>
                <Kbd>Enter</Kbd> or double-click finishes an open path; <Kbd>Esc</Kbd> cancels.
              </li>
            </Ul>
          ),
        },
        {
          id: "drawing-text",
          title: "Text",
          body: (
            <>
              <Ul>
                <li>
                  <Kbd>T</Kbd>, then click where the text should start and type. <Kbd>Enter</Kbd> or
                  a click elsewhere finishes; <Kbd>Esc</Kbd> cancels.
                </li>
                <li>
                  To change existing text, double-click it (or select it and press <Kbd>Enter</Kbd>
                  ), or click it with the Text tool. Clearing all of it deletes the element.
                </li>
                <li>
                  New text is about 24 pixels tall at the current zoom, in <code>sans-serif</code>.
                  Change the font, size, weight, alignment and italic in Properties.
                </li>
              </Ul>
              <P>
                Text made of several parts (<code>&lt;tspan&gt;</code>) moves and resizes like any
                element, but its words are edited in the code.
              </P>
            </>
          ),
        },
        {
          id: "drawing-gradient",
          title: "Gradients",
          body: (
            <>
              <P>
                The Gradient tool <Kbd>G</Kbd> edits the linear or radial gradient a shape is
                painted with (its fill, or its stroke when the fill is not a gradient).
              </P>
              <Ul>
                <li>
                  Click a shape to show its gradient: a line from start to end, or for a radial
                  gradient a circle with its center and radius.
                </li>
                <li>
                  Drag the end points (or the center, radius and focal point). <Kbd>Shift</Kbd>{" "}
                  keeps the line at 45° steps.
                </li>
                <li>
                  The colored dots beside the line are the stops: drag one along the line to move
                  it. A stop cannot pass its neighbors.
                </li>
                <li>
                  Drag across a shape to give its gradient a new direction. A shape without a
                  gradient gets a new one, from its color to white.
                </li>
                <li>
                  <Kbd>Esc</Kbd> cancels a drag. Each drag is one undo step.
                </li>
              </Ul>
              <P>
                A gradient can be shared: every shape that uses it changes. New gradients follow the
                shape when it moves or resizes.
              </P>
            </>
          ),
        },
      ],
    },
    {
      id: "layers",
      title: "Layers",
      intro: (
        <P>
          The Layers tab lists every element in file order: later elements are drawn on top.
          Selecting a row selects the element everywhere.
        </P>
      ),
      sections: [
        {
          id: "layers-order",
          title: "Order and groups",
          body: (
            <>
              <Ul>
                <li>The arrows on the selected row move it one step back or forward.</li>
                <li>
                  <Kbd>{mod}+[</Kbd> and <Kbd>{mod}+]</Kbd> do the same on the canvas.
                </li>
                <li>
                  Drag a row onto the top or bottom edge of another to place it before or after, or
                  onto a group to move it inside.
                </li>
                <li>
                  With several elements selected, <Kbd>{mod}+[</Kbd> and <Kbd>{mod}+]</Kbd> move
                  them as a block and keep their order.
                </li>
              </Ul>
            </>
          ),
        },
        {
          id: "layers-group",
          title: "Grouping and ungrouping",
          body: (
            <>
              <Ul>
                <li>
                  <Kbd>{mod}+G</Kbd> (or <strong>Group</strong> in Properties) wraps the selected
                  elements in a new <code>&lt;g&gt;</code>, placed where the frontmost of them was.
                  They must share the same parent.
                </li>
                <li>
                  <Kbd>{mod}+Shift+G</Kbd> (or <strong>Ungroup</strong>) replaces a group with its
                  contents and selects them.
                </li>
              </Ul>
              <Tip>
                Ungrouping keeps the drawing as it is: the group's <code>transform</code> is put in
                front of each child's, and its fill, stroke and font settings are written on the
                children that do not set their own. Groups whose look depends on being a group
                (opacity, filter, mask, clip-path, a class, or an id something refers to) cannot be
                ungrouped; the button says why.
              </Tip>
            </>
          ),
        },
        {
          id: "layers-lock-hide",
          title: "Lock and hide",
          body: (
            <>
              <P>
                The lock and eye buttons only affect the editor; the file does not change. A locked
                element cannot be picked or changed on the canvas, and clicks pass through to what
                is underneath. A hidden element is not drawn on the canvas.
              </P>
              <P>
                A row marked with the amber icon is hidden <em>in the file</em> (
                <code>display="none"</code>); click the icon to show it again. To hide it that way,
                check “Hidden in the file” in Properties, under Appearance.
              </P>
              <Tip>
                Lock and hide follow their elements while you edit. In VS Code they are also
                remembered for the file in this workspace, so they are back when you reopen it, even
                after the file changed elsewhere (an element that can no longer be found loses its
                flags). In the web app they last as long as the tab.
              </Tip>
            </>
          ),
        },
      ],
    },
    {
      id: "properties",
      title: "Properties",
      intro: <P>The Properties tab edits the selected element.</P>,
      sections: [
        {
          id: "properties-appearance",
          title: "Appearance",
          body: (
            <P>
              Fill and stroke take a color from the swatch, any CSS value in the text field, or{" "}
              <strong>none</strong>. Stroke width and opacity are below. When the element sets a
              value in its <code>style</code> attribute, it is changed there.
            </P>
          ),
        },
        {
          id: "properties-gradients",
          title: "Gradients",
          body: (
            <>
              <P>
                The menu beside Fill and Stroke switches between a color, none, any gradient in the
                document, or a new linear or radial gradient (added to <code>&lt;defs&gt;</code>,
                starting from the current color).
              </P>
              <P>
                When the paint is a gradient, its stops are listed below: change a color, its
                position or opacity (in %), remove a stop with ×, and add one with{" "}
                <strong>Add stop</strong> or by clicking the preview bar where it should go. A new
                stop takes the color the gradient already has there. The header says how many shapes
                share the gradient.
              </P>
            </>
          ),
        },
        {
          id: "properties-text",
          title: "Text",
          body: (
            <P>
              For text, the Text section edits the content, font family (pick a suggestion or type
              any CSS font list), size, weight, alignment (where the text starts, centers or ends on
              its x) and italic. Empty fields are inherited from the enclosing group.
            </P>
          ),
        },
        {
          id: "properties-fields",
          title: "Geometry and attributes",
          body: (
            <P>
              Geometry fields (x, y, width, r…) depend on the element. The attribute list shows
              everything on the element: edit a value, remove it with ×, or add a new one at the
              bottom. A field saves on <Kbd>Enter</Kbd> or when you leave it; <Kbd>Esc</Kbd>{" "}
              reverts.
            </P>
          ),
        },
      ],
    },
    {
      id: "code",
      title: "The code editor",
      sections: [
        {
          id: "code-editing",
          title: "Editing XML",
          body: (
            <>
              <P>
                The editor highlights XML, matches tags, and folds elements. <Kbd>{mod}+F</Kbd>{" "}
                searches. <strong>Format XML</strong> re-indents the file; <strong>Copy</strong>{" "}
                copies it. <strong>Data URI</strong> copies it as a{" "}
                <code>data:image/svg+xml;charset=utf-8,…</code> address to paste into CSS{" "}
                <code>background-image: url(…)</code> or an <code>&lt;img src&gt;</code>.
              </P>
              <P>
                While the XML has an error, a banner names the line and the canvas keeps showing the
                last valid drawing.
              </P>
            </>
          ),
        },
      ],
    },
    {
      id: "optimize",
      title: "Optimizing",
      sections: [
        {
          id: "optimize-passes",
          title: "Presets and passes",
          body: (
            <P>
              The Optimize tab shows the size after optimizing. Pick <strong>Safe</strong>,{" "}
              <strong>Balanced</strong> or <strong>Aggressive</strong>, or switch individual passes
              and set how many decimals numbers keep. Each pass shows what it saves; hover it to
              read what it does.
            </P>
          ),
        },
        {
          id: "optimize-apply",
          title: "Reviewing and applying",
          body: (
            <P>
              The <strong>Diff</strong> layout shows the original and optimized drawing and a
              line-by-line diff, with both sides formatted the same way.{" "}
              <strong>Apply optimization</strong> writes the result as one change; the revert button
              undoes it.
            </P>
          ),
        },
        ...(web
          ? []
          : [
              {
                id: "optimize-explorer",
                title: "Optimizing files from the Explorer",
                body: (
                  <P>
                    Without opening them: select one or more <code>.svg</code> files in VS Code's
                    Explorer, right-click and choose <strong>SVG Studio: Optimize SVG</strong>. It
                    uses the same passes as <strong>Optimize Active SVG</strong> and reports the
                    bytes saved. Files that aren't open are saved right away; an open file is left
                    modified, so you can review it, undo or save. Files with XML errors are left as
                    they are.
                  </P>
                ),
              },
            ]),
      ],
    },
    {
      id: "export",
      title: "Exporting",
      sections: [
        {
          id: "export-files",
          title: "PNG and SVG",
          body: web ? (
            <>
              <P>
                The download buttons in the canvas toolbar save a PNG or a copy of the SVG. Pick the
                PNG scale (1x, 2x or 4x of the drawing's width and height, or of its viewBox without
                them; 2x by default) in the list next to the PNG button: the file is named{" "}
                <code>name.png</code>, <code>name@2x.png</code> or <code>name@4x.png</code>.
              </P>
              <P>
                A PNG is limited to 16384 pixels per side and about 67 million pixels in all. When
                the chosen scale would go past that, the PNG is made as large as fits, named by its
                size (<code>name-16384x2048.png</code>), and a note above the canvas says so.
              </P>
            </>
          ) : (
            <>
              <P>
                The export buttons in the canvas toolbar save a PNG or a copy of the SVG through VS
                Code's save dialog. Pick the PNG scale (1x, 2x or 4x of the drawing's width and
                height, or of its viewBox without them; 2x by default) in the list next to the PNG
                button: the file is proposed as <code>name.png</code>, <code>name@2x.png</code> or{" "}
                <code>name@4x.png</code>. The SVG copy is proposed as <code>name-copy.svg</code> so
                it never replaces the file you are editing.
              </P>
              <P>
                A PNG is limited to 16384 pixels per side and about 67 million pixels in all. When
                the chosen scale would go past that, the PNG is made as large as fits, named by its
                size (<code>name-16384x2048.png</code>), and a note above the canvas says so.
              </P>
            </>
          ),
        },
      ],
    },
    {
      id: "shortcuts",
      title: "Keyboard shortcuts",
      sections: [
        {
          id: "shortcuts-all",
          title: "Canvas and tools",
          body: (
            <Shortcuts
              rows={[
                [<Kbd>V</Kbd>, "Select tool"],
                [
                  <>
                    <Kbd>R</Kbd> <Kbd>E</Kbd> <Kbd>L</Kbd> <Kbd>P</Kbd> <Kbd>T</Kbd> <Kbd>G</Kbd>
                  </>,
                  "Rectangle, ellipse, line, pen, text, gradient",
                ],
                [<Kbd>Esc</Kbd>, "Cancel, leave point editing, deselect"],
                [<Kbd>Shift</Kbd>, "Hold while clicking to add to the selection"],
                [<Kbd>{mod}+A</Kbd>, "Select everything at the current level"],
                [<Kbd>Delete</Kbd>, "Delete the selection (or point)"],
                [<Kbd>↑ ↓ ← →</Kbd>, "Nudge one unit (Shift: ten)"],
                [<Kbd>Enter</Kbd>, "Edit points or text / finish a pen path or text"],
                [
                  <>
                    <Kbd>{mod}+[</Kbd> <Kbd>{mod}+]</Kbd>
                  </>,
                  "Move back / forward",
                ],
                [<Kbd>{mod}+G</Kbd>, "Group"],
                [<Kbd>{mod}+Shift+G</Kbd>, "Ungroup"],
                [
                  <>
                    <Kbd>Alt+Shift+U</Kbd> <Kbd>S</Kbd> <Kbd>I</Kbd> <Kbd>X</Kbd>
                  </>,
                  "Union, subtract, intersect, exclude the selected shapes",
                ],
                [<Kbd>{mod}+Z</Kbd>, "Undo"],
                [
                  <>
                    <Kbd>{mod}+Shift+Z</Kbd> <Kbd>{mod}+Y</Kbd>
                  </>,
                  "Redo",
                ],
                [<Kbd>Space</Kbd>, "Hold and drag to pan"],
                [<Kbd>{mod}+F</Kbd>, "Search in the code editor"],
              ]}
            />
          ),
        },
      ],
    },
  ];
}
