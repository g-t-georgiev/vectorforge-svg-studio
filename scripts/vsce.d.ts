// @vscode/vsce ships no type declarations. This covers the subset of its programmatic API
// (out/api.js) that scripts/build-extension.ts uses.
declare module "@vscode/vsce" {
  export interface CreateVSIXOptions {
    /** Directory containing the extension's package.json. */
    cwd?: string;
    /** Output path of the .vsix file. */
    packagePath?: string;
    /** False when everything is bundled and node_modules must not be packaged. */
    dependencies?: boolean;
    /** Mark the package as a pre-release (VS Code's pre-release channel). */
    preRelease?: boolean;
  }
  export function createVSIX(options?: CreateVSIXOptions): Promise<void>;
}
