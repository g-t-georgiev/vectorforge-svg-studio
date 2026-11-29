---
name: vscode-extension-architect
description: Rules and patterns for building, bundling, and testing VS Code extensions cleanly.
---

# VS Code Extension Development Rules

## 1. Manifest (`package.json`) & Activation

- Keep `contributes` in `package.json` strictly synchronized with every command, view, configuration key, and menu registered in TypeScript.
- Do NOT add `"activationEvents": ["*"]`. For VS Code 1.74+, omit `activationEvents` entirely when using standard `onCommand`, `onView`, or `onLanguage` contribution points—VS Code auto-generates them.
- Never use `vscode.proposed.*.d.ts` APIs unless explicitly requested, as they cannot be published to the VS Code Marketplace.

## 2. Lifecycle & Disposables

- Push every command registration, event listener (`onDidChange*`), file watcher, and status bar item into `context.subscriptions` to prevent memory leaks.
- Keep `activate(context)` fast and lightweight; defer heavy initialization until a command or view is actually invoked.

## 3. Webviews & Security

- Always set `enableScripts: true` explicitly and restrict `localResourceRoots` to specific asset folders.
- Every Webview HTML document MUST include a strict Content Security Policy (`Content-Security-Policy`) using a freshly generated cryptographic `nonce` for inline/local scripts.
- Convert all local disk paths using `webview.asWebviewUri(vscode.Uri.joinPath(...))`—never hardcode `file://` or `vscode-resource:` paths.
- Use typed message unions (`type ExtensionMessage = ...` / `type WebviewMessage = ...`) for `webview.postMessage` and `acquireVsCodeApi().postMessage`.

## 4. Bundling & Dependencies

- Always bundle the extension entry point into a single file (using `esbuild`, `tsdown`, or Vite+ `pack`) with `external: ['vscode']`.
- Ensure `.vscodeignore` excludes `src/**`, `node_modules/**` (when bundled), and test files so the `.vsix` package stays small and loads fast.

## 5. Testing

- Do NOT write Jest or Vitest unit tests for files that import the `vscode` runtime module.
- Use `@vscode/test-cli` and `@vscode/test-electron` (Mocha-based) for integration tests running inside the Extension Development Host.
