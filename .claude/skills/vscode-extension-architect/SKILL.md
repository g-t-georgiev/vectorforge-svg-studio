---
name: vscode-extension-architect
description: Rules and patterns for building, bundling, testing, packaging and publishing VS Code extensions cleanly. Use before changing an extension's manifest, activation, webviews, custom editors, build or tests.
---

# VS Code extension rules

## 1. Manifest and activation

- Keep `contributes` in `extension/package.json` in step with every command, view, custom editor, configuration key and menu the code registers.
- Never use `"activationEvents": ["*"]`: it activates on every startup.
- Since VS Code 1.74, activation events are generated from contributions (`commands`, `views`, `customEditors`, `languages` and others). Declare only events no contribution implies (`onStartupFinished`, `workspaceContains:…`). This needs `engines.vscode` of `^1.74.0` or newer.
- Keep `engines.vscode` and `@types/vscode` in step: `@types/vscode` must not be newer than the minimum engine, or code compiles against APIs the declared engine lacks. vsce rejects that combination.
- Never change `publisher` or `name`: a new identity installs as a separate extension. The identity guard in `scripts/versions.ts` compares the manifest with `template/project.json`.
- The manifest stays at version `0.0.0`; packaging stamps the product version from the root `package.json`.
- Menus: a `when` clause such as `resourceExtname == .svg` is case-sensitive. For Explorer menus use a regex and exclude folders: `resourceExtname =~ /^\.svg$/i && !explorerResourceIsFolder`.
- A command that only makes sense with a URI argument (Explorer or editor-title menus) gets its own id and title, and is hidden from the Command Palette (`menus.commandPalette` with `"when": "false"`). Don't reuse an "active file" command whose label reads wrong in that menu.
- Every `menus.*` entry must point at a declared command; a unit test over the manifest catches renames.
- Proposed APIs (`enabledApiProposals`) only work in Insiders or with flags, and extensions using them cannot be published. Use them only when asked.

## 2. Lifecycle and disposables

- Push every command, event listener (`onDidChange*`), file watcher and status bar item into `context.subscriptions`.
- Dispose per-editor subscriptions in `webviewPanel.onDidDispose`.
- Keep `activate` fast; defer heavy work until a command or view needs it.
- `vscode.window.activeTextEditor` is `undefined` while a custom editor or webview has focus. Commands that act on "the active file" read `vscode.window.tabGroups.activeTabGroup.activeTab?.input` (`TabInputText` / `TabInputCustom`).
- Return a command's result (`registerCommand(id, () => result)`), so host tests can check what it did.

## 3. Webviews and security

- Webview scripts are off by default. Set `enableScripts: true` only when needed, and restrict `localResourceRoots` to the asset folders.
- Every webview document carries a Content Security Policy `<meta http-equiv="Content-Security-Policy">` (webviews have no response headers): start from `default-src 'none'`, allow scripts only through a fresh per-render `nonce`, and use `webview.cspSource` for local styles, images and fonts.
- Convert local paths with `webview.asWebviewUri(vscode.Uri.joinPath(…))`; never hardcode `file://` or `vscode-resource:` URLs.
- Never put untrusted document content into the webview DOM with `innerHTML`; render it as text, or isolate it.
- Type the messages both ways (`type ExtensionMessage = …`, `type WebviewMessage = …`) in `src/shared`, so the host and the webview share one protocol.
- `retainContextWhenHidden` keeps hidden webviews alive at a large memory cost; prefer restoring state with `getState`/`setState`.
- Follow the editor's theme: build the UI on a small token layer mapped to the `--vscode-*` variables and the body classes (`vscode-light`, `vscode-dark`, `vscode-high-contrast`, `vscode-high-contrast-light`), never raw colours or `prefers-color-scheme`. Check dark, light and both high-contrast themes; high contrast needs visible borders and focus outlines.
- CSP for images: showing `data:` images (thumbnails, previews) needs `img-src ${webview.cspSource} data:` (and `blob:` if used). Scripts stay nonce-only.
- `navigator.clipboard.writeText` works in VS Code webviews without a host round-trip, but other embedded browsers may block it: check clipboard features in a real VS Code window.
- Rendering SVG to a canvas: an SVG without `width`/`height` rasterises at 300×150 in Chromium. Take the size from `width`/`height` or the `viewBox` yourself, and clamp canvas exports (browsers limit each side and the total area).

## 4. Editing documents (custom editors, and commands that edit files)

- For a `CustomTextEditorProvider`, the `TextDocument` is the source of truth: apply webview edits with `WorkspaceEdit`, so undo/redo, dirty state and save keep working.
- Send minimal edits (ranges and replacement text), never the whole document: a replacement breaks undo granularity, cursors, markers and other extensions' decorations. Tag each edit with the document version the webview last saw (a `baseVersion`), apply them in order, and recognise your own echo in `onDidChangeTextDocument` by comparing content, not with a shared boolean flag that overlapping edits clear early.
- Keep the document's line endings. Offsets computed on LF-normalised text are wrong in a CRLF document: convert at the boundary (send `\n` text to the webview, map offsets back), and write new text with the document's EOL.
- Editing a file that isn't open in a tab: apply the edit, then save it, or the change sits in an invisible dirty document. Never save a hidden document that was already dirty before your edit. Leave visible documents dirty, so the user can review and undo.
- Editor-only state (lock, hide and similar flags) goes in `workspaceState`, keyed per document, never into the file. Store references that survive edits made elsewhere (an offset plus a path, tag, id or fingerprint) and match them again on load.

## 5. Bundling

- `bun run build:extension` (`scripts/build-extension.ts`) bundles the host entry into one CommonJS file with `vp pack`, `vscode` external, and assembles `dist-extension/unpacked/`. Nothing from `node_modules` ships: add a runtime dependency only if it bundles.
- `src/shared` code is bundled into both sides; keep it free of DOM, Node and `vscode` imports.

## 6. Packaging and publishing

- Packaging uses `@vscode/vsce`'s `createVSIX` (in `build-extension.ts`): it validates the manifest and applies `.vscodeignore`. Never hand-assemble a `.vsix`.
- `extension/README.md` is the store page. Its images are absolute https URLs (raw GitHub on `dev`, to `extension/store/`): relative paths only resolve when vsce can rewrite them from `repository`, break on Open VSX mirrors, and would ship the images in the `.vsix`.
- The icon must be a PNG (256 px; SVG icons are rejected). Set `galleryBanner`, `homepage`, `bugs` and `keywords` for the listing.
- The stores have no semver pre-release tags: a pre-release is a plain `x.y.z` flagged in the package (`createVSIX({ preRelease: true })`, `build:extension --pre-release`). VS Code offers the highest version, so pre-release numbers stay above every patch release: `<major>.<minor>.<1000 + run>`.
- Install a local build with `code --install-extension dist-extension/<file>.vsix`, or run it with F5 ("Run Extension", which uses `dist-extension/unpacked`).
- Publishing happens only in `.github/workflows/release.yml`, through trusted publishing: `vsce publish --oidc` (Marketplace) and `ovsx publish --trusted-publishing` (Open VSX), switched on by the `PUBLISH_*` repository variables. No stored tokens, except a one-time `OVSX_PAT` for the first Open VSX publish of a new namespace (claiming the namespace can take days and asks for proof of the Marketplace publisher); then register the trusted publisher and delete the token.
- A new version can take about 10 minutes to appear on the Marketplace. Checking with the extensionquery API, leave out the IncludeLatestVersionOnly flag (`0x200`; flags `951` include it and return only the highest version, which may be a pre-release): use flags `439`.

## 7. Testing

- Never write Vitest tests for files that import `vscode`: the module exists only in the extension host. Move logic into pure modules (`src/shared`, or host modules without the `vscode` import) and unit test those.
- Host tests are `extension/test/host/*.host.ts` (Mocha `suite`/`test`), run by `bun run test:host` against the built extension in a downloaded VS Code (`VSCODE_TEST_VERSION`: `stable`, `insiders` or a version). Activate the extension explicitly before asserting on its commands.
- Assert on what a command returns (a result or summary object), not on UI messages.
- Temporary files go into a scratch folder inside the test workspace that is git-ignored and deleted after each test.
- CI runs the host tests under `xvfb-run` on Linux; Insiders runs separately, with a cached download, and never blocks a merge.
- Smoke tests in a real window over the DevTools protocol: give each run its own ports (fixed ports collide when two runs drive each other's windows); handle the default-editor prompt (`workbench.editorAssociations`) up front; close the side bar and clear notifications before reading coordinates, and read them again after layout changes; put focus inside the webview before sending keys (the workbench takes shortcuts such as Ctrl+Shift+G); and list every key you send in the key map.
