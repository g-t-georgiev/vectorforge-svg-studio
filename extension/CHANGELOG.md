# Changelog

All notable changes to VectorForge SVG Studio. New entries are added automatically on each release, from the Conventional Commit messages merged since the previous one.

## [1.6.0](https://github.com/g-t-georgiev/vectorforge-svg-studio/compare/v1.5.0...v1.6.0) (2026-12-29)


### Features

* **web:** keep the open view in the URL ([#61](https://github.com/g-t-georgiev/vectorforge-svg-studio/issues/61)) ([9cd5958](https://github.com/g-t-georgiev/vectorforge-svg-studio/commit/9cd5958b3fd948c19018c6bf318bc51954f6f50f))


### Bug Fixes

* **studio:** make layers, properties and canvas labels easier to use ([#63](https://github.com/g-t-georgiev/vectorforge-svg-studio/issues/63)) ([09e4aec](https://github.com/g-t-georgiev/vectorforge-svg-studio/commit/09e4aec8e51318d050227ea1c156db7a0f4b30f5))
* **studio:** show what the optimizer changes, with one way to apply it ([#62](https://github.com/g-t-georgiev/vectorforge-svg-studio/issues/62)) ([89b63ea](https://github.com/g-t-georgiev/vectorforge-svg-studio/commit/89b63ea12e176b1fc2cb6075574a5270e7ca2c9b))

## [1.5.0](https://github.com/g-t-georgiev/vectorforge-svg-studio/compare/v1.4.1...v1.5.0) (2026-12-12)


### Features

* **extension:** optimize SVG files from the Explorer ([#44](https://github.com/g-t-georgiev/vectorforge-svg-studio/issues/44)) ([ef5e283](https://github.com/g-t-georgiev/vectorforge-svg-studio/commit/ef5e28352d8ce8a46935e12e0980eda391a6e203))
* **studio:** choose the PNG export scale ([#46](https://github.com/g-t-georgiev/vectorforge-svg-studio/issues/46)) ([b6d4fdc](https://github.com/g-t-georgiev/vectorforge-svg-studio/commit/b6d4fdc99fb68eece2cf56aff3cca426b3c0bf73))
* **studio:** copy the SVG as a data URI ([#45](https://github.com/g-t-georgiev/vectorforge-svg-studio/issues/45)) ([76cf1be](https://github.com/g-t-georgiev/vectorforge-svg-studio/commit/76cf1bee5c4999972ac2fd3f7979fc79eca6d4a8))

## [1.4.1](https://github.com/g-t-georgiev/vectorforge-svg-studio/compare/v1.4.0...v1.4.1) (2026-12-12)


### Bug Fixes

* keep CRLF line endings and offsets when editing in the studio ([#37](https://github.com/g-t-georgiev/vectorforge-svg-studio/issues/37)) ([6801a35](https://github.com/g-t-georgiev/vectorforge-svg-studio/commit/6801a3555a29ac96b1088668c079db96b472cfe6))
* **pwa:** keep service worker cache writes alive and the offline index intact ([#36](https://github.com/g-t-georgiev/vectorforge-svg-studio/issues/36)) ([7a500bb](https://github.com/g-t-georgiev/vectorforge-svg-studio/commit/7a500bbce7cf6c9e3b0683de567988ea984b597d))

## [1.4.0](https://github.com/g-t-georgiev/vectorforge-svg-studio/compare/v1.3.0...v1.4.0) (2026-12-07)


### Features

* **canvas:** combine selected shapes with union, subtract, intersect and exclude ([#22](https://github.com/g-t-georgiev/vectorforge-svg-studio/issues/22)) ([fe3950e](https://github.com/g-t-georgiev/vectorforge-svg-studio/commit/fe3950e985df7774832f4bf8b49f37e4658013de))

## [1.3.0](https://github.com/g-t-georgiev/vectorforge-svg-studio/compare/v1.2.0...v1.3.0) (2026-12-06)


### Features

* **extension:** remember lock and hide per file in workspace storage ([#20](https://github.com/g-t-georgiev/vectorforge-svg-studio/issues/20)) ([b521562](https://github.com/g-t-georgiev/vectorforge-svg-studio/commit/b521562f77ee8e71c1a78aaa3ada3e9cce911793))

## [1.2.0](https://github.com/g-t-georgiev/vectorforge-svg-studio/compare/v1.1.0...v1.2.0) (2026-12-05)


### Features

* **canvas:** add a text tool with in-place editing ([#17](https://github.com/g-t-georgiev/vectorforge-svg-studio/issues/17)) ([c610504](https://github.com/g-t-georgiev/vectorforge-svg-studio/commit/c610504e9ccab66431c586fdb79b7bad4cd87c01))
* **canvas:** edit gradients on the canvas and in Properties ([#19](https://github.com/g-t-georgiev/vectorforge-svg-studio/issues/19)) ([03d5637](https://github.com/g-t-georgiev/vectorforge-svg-studio/commit/03d5637bc853090351ad63422799bb2918aebb40))

## [1.1.0](https://github.com/g-t-georgiev/vectorforge-svg-studio/compare/v1.0.0...v1.1.0) (2026-12-05)


### Features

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
