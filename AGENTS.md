# Agent Workspace Instructions

This repository houses both the **VectorForge Web Companion App** (`src/` + `server.ts`) and the **VS Code Extension** (`extension/`), orchestrated with **Bun** and **Vite+** (`vp`).

## Required Workflow Skill

Before editing files inside `extension/` or changing extension manifest/webview/CSP/build logic, read:

- `.agents/skills/vscode-extension-architect/SKILL.md` (mirrored at `.claude/skills/vscode-extension-architect/SKILL.md`)

## Standard Commands

- `bun run dev` — Run the Express + Vite companion studio on `127.0.0.1:3000`.
- `bun run check` — Run Vite+ unified formatting, linting, and type-aware checks (`vp check`).
- `bun run typecheck` — Run strict TypeScript checking (`tsc --noEmit`).
- `bun run lint` — Run Vite+ Oxlint (`vp lint`).
- `bun run fmt` / `bun run fmt:check` — Format or check formatting with Vite+ Oxfmt (`vp fmt`).
- `bun run test:integration` — Run Vitest integration tests via Vite+ (`vp test`).
- `bun run test:extension` — Build the extension, then run the Mocha suite inside a downloaded VS Code (`@vscode/test-cli`).
- `bun run test:smoke` — Build the extension, then drive it in a real VS Code window over the DevTools protocol (`tests/e2e/vscode-smoke.ts`): default-editor prompt, rendering under the webview CSP, canvas drag, undo/redo, save, exports, and dark/light/high-contrast themes. Needs a desktop session; screenshots go to `test-results/vscode-smoke/`.
- `bun run build:web` — Build the web companion app (`dist/`) using the Vite+ custom builder.
- `bun run pages:build` — Build the GitHub Pages site into `_site/`: a landing page plus one web build per branch under `b/<branch>/` (`PAGES_LOCAL=1` for local branches and the working tree).
- `bun run icons` — Re-render the PWA's PNG icons from `public/icons/icon.svg` and `icon-maskable.svg` (`@resvg/resvg-js`).
- `bun run build:extension` — Bundle the extension with Vite+ and package `dist-extension/*.vsix` with `@vscode/vsce`.
- `bun run hooks:install` — Install Git `pre-commit` and `pre-push` hooks via `vp hooks enable`.

## Notes

- The SVG optimizer in `src/shared/svgOptimizer.ts` is shared by the web app and the extension; change it once and both targets pick it up.
- The studio UI in `src/studio/` (`StudioShell` and its components) is rendered by both targets: `variant="full"` in the web app, `variant="compact"` in the extension webview. Style it only with the `vf-*` token utilities from `src/studio/theme.css` (no raw palette colors or `dark:` variants), and route target-specific side effects through `StudioHost` (`src/studio/host.ts`).
- Document changes are `TextChange[]` (`src/shared/textChanges.ts`) from start to finish: `StudioShell` emits them, the web app applies them to the tab, and the extension sends them with a `baseVersion` and writes minimal `WorkspaceEdit` ranges. Never replace the whole document; produce changes from the source offsets in `src/shared/svgSource.ts` (or `diffText` for whole-text producers such as Format). Canvas gestures go through `gestureChanges` in `src/shared/svgTransform.ts`: one gesture, one change list, one undo step. Structural and property edits (insert, move with re-indent, file-level hide, style-aware properties) live in `src/shared/svgDocumentEdits.ts`. Edits on several selected elements (delete, block reorder, group, ungroup) live in `src/shared/svgSelectionEdits.ts`; the selection is a list of ids (primary last), and a multi-element canvas gesture is one `onGesture` call with one gesture per element (`matrix` when an element's share is not a plain resize or rotation). Text content edits (new `<text>` markup, typing over plain text with escaping) live in `src/shared/svgText.ts`; a `<text>` with child elements is edited in the code only. Gradients (reading with `href` inheritance, stop and handle edits, creating one in `<defs>`) live in `src/shared/svgGradients.ts`; the canvas side (live lookup, gradient-space matrix, handles) is `src/studio/canvas/gradientHandles.ts`. Boolean operations (union, subtract, intersect, exclude with `path-bool`, shapes to path data, transforms applied or kept) live in `src/shared/svgBooleans.ts`; the result edits the bottom-most shape in place (tag, geometry attributes, `d`) and removes the others. Lock and canvas-only hiding are editor flags (`src/studio/useEditorFlags.ts`), never written to the file; they are kept by source offset, so route every edit through the shell's `onEdit` (or pass a relocation for moves) to keep them on their elements. The extension keeps them per document in `workspaceState` (`document:init.editorFlags`, `editorFlags:save`) as references from `src/shared/editorFlagRefs.ts` (offset, path, tag, `id`, opening-tag fingerprint) that are matched again when the file was changed elsewhere. Point editing (`src/shared/nodeEditing.ts`) produces new `d`/`points`/`x1..y2` values that keep untouched numbers as written (`patchPathData`).
- The in-app manual (`src/studio/manual/`) documents the studio for users. When you add or change a user-facing feature or shortcut, update `manualContent.tsx` in the same change (ids are anchors and remembered reading positions; keep them stable).
- Releases are automated with release-please (`.github/workflows/release.yml`, `release-please-config.json`, `.release-please-manifest.json`). Never bump versions or edit `extension/CHANGELOG.md` by hand: write Conventional Commit messages (`feat:` → minor, `fix:`/`perf:` → patch, `!`/`BREAKING CHANGE:` → major; `docs:`, `refactor:`, `test:`, `ci:`, `chore:`, `style:` do not release). Merging the bot's "chore: release x.y.z" PR tags `vX.Y.Z`, creates the GitHub Release and attaches the `.vsix`; Marketplace and Open VSX publishing (trusted publishing, OIDC) run only when the repository variables `PUBLISH_MARKETPLACE` / `PUBLISH_OPENVSX` are `true`. The studio shows `APP_VERSION` (`src/studio/version.ts`), stamped at build time by `scripts/appVersion.ts` with a `+<commit>` suffix outside releases.
- Never render SVG markup with `innerHTML` or `dangerouslySetInnerHTML`. Thumbnails and exports use `svgToDataUri` (`src/shared/svgPreview.ts`) with an `<img>`. The one live render is the editing canvas: `sanitizeSvgForCanvas` (`src/studio/canvas/sanitizeSvg.ts`) rebuilds the document node by node from an allowlist (no scripts, handlers, foreignObject, animation or external references) into a shadow root. Extend that allowlist deliberately and add a case to `tests/integration/canvasSanitizer.integration.test.ts` when you do.
