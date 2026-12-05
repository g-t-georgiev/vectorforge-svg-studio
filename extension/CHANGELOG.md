# Changelog

All notable changes to VectorForge SVG Studio. New entries are added automatically on each release, from the Conventional Commit messages merged since the previous one.

## [1.1.0](https://github.com/g-t-georgiev/vectorforge-svg-studio/compare/v1.0.0...v1.1.0) (2026-12-05)


### Features

* **canvas:** select several elements, group and ungroup ([6d5e801](https://github.com/g-t-georgiev/vectorforge-svg-studio/commit/6d5e801f327c3ab652e195ff8b6fcf5afb135e65))
* **canvas:** select several elements, group and ungroup ([#15](https://github.com/g-t-georgiev/vectorforge-svg-studio/issues/15)) ([0e0d0b5](https://github.com/g-t-georgiev/vectorforge-svg-studio/commit/0e0d0b5ffef215dbb29468ff3b8ded3245a2576f))

## 1.0.0 (2026-12-05)

The first versioned release.

### Features

- **Live canvas editing:** select, move, resize and rotate elements directly on the preview, with smart guides, snapping, nudging and delete. Every gesture is one minimal, undoable edit of the SVG source.
- **Point editing:** move, add and remove path and polygon points, and reshape curves with their handles.
- **Drawing tools:** rectangle, ellipse, line and pen.
- **Layers panel:** reorder by drag and drop, lock elements, and hide them on the canvas only or in the file.
- **Properties panel:** fill, stroke, opacity and geometry fields that write style-aware attributes.
- **Code editor:** CodeMirror 6 with XML highlighting, error markers and two-way selection sync with the canvas.
- **Optimizer:** the shared optimizer, with a diff view before applying.
- **Exports:** PNG at twice the size, and a copy of the SVG.
- **In-app manual:** chapter tree with scroll spy that reopens where you left off.
- **Themes:** follows the VS Code dark, light and high-contrast themes.
