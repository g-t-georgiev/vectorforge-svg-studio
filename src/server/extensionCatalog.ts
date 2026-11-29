import fs from 'node:fs';
import path from 'node:path';
import type { ExtensionFileEntry } from '../shared/types.ts';

interface ExtensionManifestEntry {
  relPath: string;
  language: ExtensionFileEntry['language'];
  category: ExtensionFileEntry['category'];
  summary: string;
}

const EXTENSION_FILE_MANIFEST: ExtensionManifestEntry[] = [
  {
    relPath: 'package.json',
    language: 'json',
    category: 'manifest',
    summary:
      'Extension manifest registering customEditors (*.svg), editor/title quick-switch, commands, and configuration (VS Code 1.85+).',
  },
  {
    relPath: 'src/extension.ts',
    language: 'typescript',
    category: 'extension-host',
    summary:
      'Lightweight extension entrypoint registering SvgStudioEditorProvider and commands into context.subscriptions.',
  },
  {
    relPath: 'src/svgEditorProvider.ts',
    language: 'typescript',
    category: 'extension-host',
    summary:
      'CustomTextEditorProvider with cryptographic nonce CSP, localResourceRoots, echo-loop guard, and WorkspaceEdit sync.',
  },
  {
    relPath: 'src/optimizer.ts',
    language: 'typescript',
    category: 'extension-host',
    summary: 'Pure TypeScript SVG optimizer with zero vscode or DOM dependencies.',
  },
  {
    relPath: 'src/shared/protocol.ts',
    language: 'typescript',
    category: 'extension-host',
    summary: 'Strongly typed discriminated unions for Extension Host <-> Webview IPC.',
  },
  {
    relPath: 'src/webview/App.tsx',
    language: 'tsx',
    category: 'webview',
    summary: 'React Webview client wired to acquireVsCodeApi() and VS Code theme CSS variables.',
  },
  {
    relPath: 'src/webview/main.tsx',
    language: 'tsx',
    category: 'webview',
    summary: 'React 19 Webview client entry point.',
  },
  {
    relPath: 'src/webview/index.css',
    language: 'css',
    category: 'webview',
    summary: 'Tailwind CSS v4 stylesheet mapped to VS Code editor theme tokens.',
  },
  {
    relPath: 'tsconfig.json',
    language: 'json',
    category: 'build',
    summary: 'TypeScript configuration for Extension Host and Webview sources.',
  },
  {
    relPath: '.vscodeignore',
    language: 'text',
    category: 'build',
    summary: 'Excludes source TypeScript files, node_modules, and tests from the packaged .vsix.',
  },
  {
    relPath: '.vscode-test.mjs',
    language: 'javascript',
    category: 'tests',
    summary: '@vscode/test-cli configuration for Extension Development Host Mocha tests.',
  },
  {
    relPath: 'src/test/extension.test.ts',
    language: 'typescript',
    category: 'tests',
    summary: 'Mocha integration suite executed inside VS Code Extension Development Host.',
  },
];

export function readVsCodeExtensionFiles(rootDir = process.cwd()): ExtensionFileEntry[] {
  const extDir = path.join(rootDir, 'extension');
  return EXTENSION_FILE_MANIFEST.filter((entry) =>
    fs.existsSync(path.join(extDir, entry.relPath)),
  ).map((entry) => ({
    path: entry.relPath,
    language: entry.language,
    category: entry.category,
    summary: entry.summary,
    content: fs.readFileSync(path.join(extDir, entry.relPath), 'utf8'),
  }));
}
