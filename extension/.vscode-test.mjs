import { defineConfig } from '@vscode/test-cli';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// Runs the bundled tests inside a downloaded VS Code (Extension Development Host).
// `bun run test:extension` builds the extension and the tests first and runs them in VS Code
// stable; `bun run test:extension:insiders` runs the same config against Insiders
// (`--code-version insiders`).
export default defineConfig({
  label: 'extensionHost',
  // Globs are resolved relative to this file.
  files: '../dist-extension/test/**/*.test.cjs',
  // Load the staged extension (package.json + dist/) produced by `bun run build:extension`.
  extensionDevelopmentPath: path.resolve(here, '../dist-extension/unpacked'),
  workspaceFolder: path.resolve(here, 'src/test/fixtures'),
  launchArgs: ['--disable-extensions'],
  mocha: {
    ui: 'tdd',
    timeout: 20000,
  },
});
