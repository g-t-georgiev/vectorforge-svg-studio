// Source files shown in the "Extension Source" browser, bundled at build time.
import vscodeTestRaw from '../../extension/.vscode-test.mjs?raw';
import vscodeIgnoreRaw from '../../extension/.vscodeignore?raw';
import packageJsonRaw from '../../extension/package.json?raw';
import readmeRaw from '../../extension/README.md?raw';
import extensionTsRaw from '../../extension/src/extension.ts?raw';
import documentSyncTsRaw from '../../extension/src/documentSync.ts?raw';
import optimizerTsRaw from '../../extension/src/optimizer.ts?raw';
import protocolTsRaw from '../../extension/src/shared/protocol.ts?raw';
import providerTsRaw from '../../extension/src/svgEditorProvider.ts?raw';
import extensionTestTsRaw from '../../extension/src/test/extension.test.ts?raw';
import webviewAppRaw from '../../extension/src/webview/App.tsx?raw';
import webviewCssRaw from '../../extension/src/webview/index.css?raw';
import webviewMainRaw from '../../extension/src/webview/main.tsx?raw';
import tsconfigRaw from '../../extension/tsconfig.json?raw';
import studioHostRaw from '../studio/host.ts?raw';
import studioShellRaw from '../studio/StudioShell.tsx?raw';
import studioThemeRaw from '../studio/theme.css?raw';
import studioVscodeThemeRaw from '../studio/themes/vscode.css?raw';
import svgOptimizerRaw from './svgOptimizer.ts?raw';
import textChangesRaw from './textChanges.ts?raw';
import svgPreviewRaw from './svgPreview.ts?raw';
import typesRaw from './types.ts?raw';
import type { ExtensionFileEntry } from './types';

export const CLIENT_EXTENSION_FILES: ExtensionFileEntry[] = [
  {
    path: 'package.json',
    language: 'json',
    category: 'manifest',
    summary:
      'Extension manifest: customEditors (*.svg), editor/title quick-switch, commands and settings (VS Code 1.85+).',
    content: packageJsonRaw,
  },
  {
    path: 'README.md',
    language: 'markdown',
    category: 'manifest',
    summary: 'Marketplace page packaged into the .vsix.',
    content: readmeRaw,
  },
  {
    path: 'src/extension.ts',
    language: 'typescript',
    category: 'extension-host',
    summary:
      'Entry point: registers SvgStudioEditorProvider and commands into context.subscriptions.',
    content: extensionTsRaw,
  },
  {
    path: 'src/svgEditorProvider.ts',
    language: 'typescript',
    category: 'extension-host',
    summary:
      'CustomTextEditorProvider with nonce CSP, localResourceRoots and typed webview messaging.',
    content: providerTsRaw,
  },
  {
    path: 'src/documentSync.ts',
    language: 'typescript',
    category: 'extension-host',
    summary:
      'Ordered WorkspaceEdit queue: webview TextChanges become minimal range edits on the TextDocument.',
    content: documentSyncTsRaw,
  },
  {
    path: 'src/optimizer.ts',
    language: 'typescript',
    category: 'extension-host',
    summary: 'Adapter mapping extension settings onto the shared AST optimizer.',
    content: optimizerTsRaw,
  },
  {
    path: 'src/shared/protocol.ts',
    language: 'typescript',
    category: 'extension-host',
    summary: 'Typed discriminated unions for Extension Host <-> Webview messages.',
    content: protocolTsRaw,
  },
  {
    path: '../src/shared/svgOptimizer.ts',
    language: 'typescript',
    category: 'shared',
    summary: 'AST parser, optimizer passes and formatter used by both the web app and extension.',
    content: svgOptimizerRaw,
  },
  {
    path: '../src/shared/svgPreview.ts',
    language: 'typescript',
    category: 'shared',
    summary: 'Isolated <img> preview helpers (data URI + namespace fix-up).',
    content: svgPreviewRaw,
  },
  {
    path: '../src/shared/types.ts',
    language: 'typescript',
    category: 'shared',
    summary: 'Optimizer option and result types.',
    content: typesRaw,
  },
  {
    path: '../src/shared/textChanges.ts',
    language: 'typescript',
    category: 'shared',
    summary: 'TextChange edit model: apply range edits and diff whole texts to one minimal change.',
    content: textChangesRaw,
  },
  {
    path: '../src/studio/StudioShell.tsx',
    language: 'tsx',
    category: 'shared',
    summary:
      'Studio UI shared with the web app: toolbar, split/code/preview/diff layouts, inspector; full and compact variants.',
    content: studioShellRaw,
  },
  {
    path: '../src/studio/host.ts',
    language: 'typescript',
    category: 'shared',
    summary: 'StudioHost interface: per-target side effects such as saving exported files.',
    content: studioHostRaw,
  },
  {
    path: '../src/studio/theme.css',
    language: 'css',
    category: 'shared',
    summary: 'Design tokens (--vf-*) exposed as Tailwind vf-* color utilities.',
    content: studioThemeRaw,
  },
  {
    path: '../src/studio/themes/vscode.css',
    language: 'css',
    category: 'shared',
    summary: 'Maps the studio tokens onto the active VS Code theme variables.',
    content: studioVscodeThemeRaw,
  },
  {
    path: 'src/webview/App.tsx',
    language: 'tsx',
    category: 'webview',
    summary:
      'Webview host: renders the shared StudioShell (compact) and bridges edits, exports and UI state to VS Code.',
    content: webviewAppRaw,
  },
  {
    path: 'src/webview/main.tsx',
    language: 'tsx',
    category: 'webview',
    summary: 'React 19 webview entry point.',
    content: webviewMainRaw,
  },
  {
    path: 'src/webview/index.css',
    language: 'css',
    category: 'webview',
    summary: 'Tailwind CSS v4 entry: shared studio tokens plus the VS Code theme mapping.',
    content: webviewCssRaw,
  },
  {
    path: 'tsconfig.json',
    language: 'json',
    category: 'build',
    summary: 'Strict TypeScript configuration for extension host and webview sources.',
    content: tsconfigRaw,
  },
  {
    path: '.vscodeignore',
    language: 'text',
    category: 'build',
    summary: 'Excludes sources and tests from the packaged .vsix.',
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
    summary: 'Mocha suite executed inside the Extension Development Host.',
    content: extensionTestTsRaw,
  },
];
