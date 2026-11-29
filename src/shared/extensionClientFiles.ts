import vscodeTestRaw from '../../extension/.vscode-test.mjs?raw';
import vscodeIgnoreRaw from '../../extension/.vscodeignore?raw';
import packageJsonRaw from '../../extension/package.json?raw';
import extensionTsRaw from '../../extension/src/extension.ts?raw';
import optimizerTsRaw from '../../extension/src/optimizer.ts?raw';
import protocolTsRaw from '../../extension/src/shared/protocol.ts?raw';
import providerTsRaw from '../../extension/src/svgEditorProvider.ts?raw';
import extensionTestTsRaw from '../../extension/src/test/extension.test.ts?raw';
import webviewAppRaw from '../../extension/src/webview/App.tsx?raw';
import webviewCssRaw from '../../extension/src/webview/index.css?raw';
import webviewMainRaw from '../../extension/src/webview/main.tsx?raw';
import tsconfigRaw from '../../extension/tsconfig.json?raw';
import type { ExtensionFileEntry } from './types';

export const CLIENT_EXTENSION_FILES: ExtensionFileEntry[] = [
  {
    path: 'package.json',
    language: 'json',
    category: 'manifest',
    summary:
      'Extension manifest registering customEditors (*.svg), editor/title quick-switch, commands, and configuration (VS Code 1.85+).',
    content: packageJsonRaw,
  },
  {
    path: 'src/extension.ts',
    language: 'typescript',
    category: 'extension-host',
    summary:
      'Lightweight extension entrypoint registering SvgStudioEditorProvider and commands into context.subscriptions.',
    content: extensionTsRaw,
  },
  {
    path: 'src/svgEditorProvider.ts',
    language: 'typescript',
    category: 'extension-host',
    summary:
      'CustomTextEditorProvider with cryptographic nonce CSP, localResourceRoots, echo-loop guard, and WorkspaceEdit sync.',
    content: providerTsRaw,
  },
  {
    path: 'src/optimizer.ts',
    language: 'typescript',
    category: 'extension-host',
    summary: 'Pure TypeScript SVG optimizer with zero vscode or DOM dependencies.',
    content: optimizerTsRaw,
  },
  {
    path: 'src/shared/protocol.ts',
    language: 'typescript',
    category: 'extension-host',
    summary: 'Strongly typed discriminated unions for Extension Host <-> Webview IPC.',
    content: protocolTsRaw,
  },
  {
    path: 'src/webview/App.tsx',
    language: 'tsx',
    category: 'webview',
    summary: 'React Webview client wired to acquireVsCodeApi() and VS Code theme CSS variables.',
    content: webviewAppRaw,
  },
  {
    path: 'src/webview/main.tsx',
    language: 'tsx',
    category: 'webview',
    summary: 'React 19 Webview client entry point.',
    content: webviewMainRaw,
  },
  {
    path: 'src/webview/index.css',
    language: 'css',
    category: 'webview',
    summary: 'Tailwind CSS v4 stylesheet mapped to VS Code editor theme tokens.',
    content: webviewCssRaw,
  },
  {
    path: 'tsconfig.json',
    language: 'json',
    category: 'build',
    summary: 'TypeScript configuration for Extension Host and Webview sources.',
    content: tsconfigRaw,
  },
  {
    path: '.vscodeignore',
    language: 'text',
    category: 'build',
    summary: 'Excludes source TypeScript files, node_modules, and tests from the packaged .vsix.',
    content: vscodeIgnoreRaw,
  },
  {
    path: '.vscode-test.mjs',
    language: 'javascript',
    category: 'tests',
    summary: '@vscode/test-cli configuration for Extension Development Host Mocha tests.',
    content: vscodeTestRaw,
  },
  {
    path: 'src/test/extension.test.ts',
    language: 'typescript',
    category: 'tests',
    summary: 'Mocha integration suite executed inside VS Code Extension Development Host.',
    content: extensionTestTsRaw,
  },
];
