import { defineConfig } from "@vscode/test-cli";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

// Runs the bundled host tests inside a downloaded VS Code, against the extension as built in
// dist-extension/unpacked. `bun run test:host` builds both first.
// VSCODE_TEST_VERSION picks the VS Code to download into .vscode-test/: `insiders`, `stable`, a
// version number or a commit. Unset, it is the latest stable release.
const version = process.env.VSCODE_TEST_VERSION || undefined;

export default defineConfig({
  label: "extensionHost",
  version,
  // A glob, relative to this file (an absolute Windows path is not one).
  files: "../dist-extension/test/*.host.cjs",
  extensionDevelopmentPath: at("../dist-extension/unpacked"),
  workspaceFolder: at("test/fixtures"),
  launchArgs: ["--disable-extensions", "--disable-workspace-trust"],
  mocha: { ui: "tdd", timeout: 30_000 },
});
