---
name: vscode-extension-architect
description: Rules and patterns for building, bundling, testing, packaging and publishing VS Code extensions cleanly.
---

# VS Code Extension Development Rules

## 1. Manifest (`package.json`) & Activation

- Keep `contributes` in `package.json` strictly synchronized with every command, view, custom editor, configuration key, and menu registered in TypeScript.
- Do NOT add `"activationEvents": ["*"]`; it activates on every startup.
- Since VS Code 1.74, activation events are generated automatically from contributions (`commands`, `views`, `customEditors`, `languages`, `authentication`, and others). Omit those from `activationEvents`; declare only events no contribution implies (e.g. `onStartupFinished`, `workspaceContains:...`). This only applies when `engines.vscode` is `^1.74.0` or newer.
- Keep `engines.vscode` and `@types/vscode` in step: `@types/vscode` must not be newer than the minimum engine, or code can compile against APIs the declared engine lacks. `vsce package` rejects that combination.
- Proposed APIs (`enabledApiProposals`, `vscode.proposed.*.d.ts`) only work in Insiders or with special flags, and extensions using them cannot be published to the Marketplace. Use them only when explicitly requested.

## 2. Lifecycle & Disposables

- Push every command registration, event listener (`onDidChange*`), file watcher, and status bar item into `context.subscriptions` to prevent memory leaks.
- Dispose per-editor subscriptions in `webviewPanel.onDidDispose`.
- Keep `activate(context)` fast and lightweight; defer heavy initialization until a command or view is actually invoked.
- `vscode.window.activeTextEditor` is `undefined` while a custom editor or webview has focus. Commands that act on "the active file" should read `vscode.window.tabGroups.activeTabGroup.activeTab?.input` (`TabInputText` / `TabInputCustom`).

## 3. Webviews & Security

- Webview scripts are disabled by default. Set `enableScripts: true` only when the webview needs JavaScript, and always restrict `localResourceRoots` to the specific asset folders.
- Every webview HTML document MUST include a Content Security Policy `<meta http-equiv="Content-Security-Policy">` tag (webviews have no response headers). Start from `default-src 'none'`, allow scripts only via a fresh per-render cryptographic `nonce`, and use `webview.cspSource` for local styles, images and fonts.
- Convert all local disk paths using `webview.asWebviewUri(vscode.Uri.joinPath(...))`—never hardcode `file://` or `vscode-resource:` paths.
- Never inject untrusted document content into the webview DOM with `innerHTML`; render it as text, or isolate it (e.g. SVG via `<img src="data:...">`).
- Use typed message unions (`type ExtensionMessage = ...` / `type WebviewMessage = ...`) for `webview.postMessage` and `acquireVsCodeApi().postMessage`.
- `retainContextWhenHidden` keeps hidden webviews alive at a significant memory cost; prefer restoring state with `getState`/`setState` unless keeping state is essential.

## 4. Custom Text Editors

- For `CustomTextEditorProvider`, the `TextDocument` is the source of truth: apply webview edits with `WorkspaceEdit` so undo/redo, dirty state and save keep working.
- Apply webview edits in order (queue them; coalesce to the latest text) and recognise your own echo in `onDidChangeTextDocument` by comparing content, not with a shared boolean flag that overlapping edits can clear early.

## 5. Bundling & Dependencies

- Bundle the extension entry point into a single CommonJS file (esbuild, tsdown or Vite+ `pack`) with `vscode` external; the `vscode` module is provided by the host at runtime.
- Ensure `.vscodeignore` excludes `src/**`, `node_modules/**` (when bundled), and test files so the `.vsix` package stays small and loads fast.

## 6. Packaging, Installing & Publishing

- Package with Microsoft's `@vscode/vsce` (`vsce package`, or its `createVSIX` API). It validates the manifest, applies `.vscodeignore`, and writes the VSIX metadata; do not hand-assemble `.vsix` archives. Use `--no-dependencies` (`dependencies: false`) when everything is bundled.
- `vsce` warns or stops when `repository` or a `LICENSE` file is missing, and rejects relative links in the README it cannot resolve without a repository URL.
- Install a local build with `code --install-extension <file>.vsix` or **Extensions view → ... → Install from VSIX...**.
- Publish to the Visual Studio Marketplace with `vsce publish` after creating a publisher at `https://marketplace.visualstudio.com/manage` and logging in (`vsce login <publisher>`) with an Azure DevOps Personal Access Token scoped to **Marketplace → Manage** for **All accessible organizations**.
- VSCodium, Cursor and other non-Microsoft builds use Open VSX: create a namespace once (`ovsx create-namespace <publisher>`), then `ovsx publish <file>.vsix -p <token>`.

## 7. Testing

- Do NOT write Jest or Vitest unit tests for files that import the `vscode` runtime module; it only exists inside the extension host. Pure modules (no `vscode` import) can be unit-tested with Vitest.
- Use `@vscode/test-cli` and `@vscode/test-electron` (Mocha) for integration tests. `vscode-test` downloads a VS Code build and runs the compiled tests inside the Extension Development Host against the built extension (`extensionDevelopmentPath`).
- Tests must run against compiled JavaScript; build the extension and tests first. Activate the extension explicitly (`vscode.extensions.getExtension(id).activate()`) before asserting on registered commands.

## 8. This Repository

- Build and package: `bun run build:extension` → `dist-extension/unpacked/` and `dist-extension/<name>-<version>.vsix`.
- Extension host tests: `bun run test:extension` (builds, then runs `vscode-test --config extension/.vscode-test.mjs`).
- Debug: open the repository root in VS Code and press `F5` ("Run VectorForge Extension").
- The extension imports the shared optimizer from `src/shared/`, so it can only be built from the repository root.
