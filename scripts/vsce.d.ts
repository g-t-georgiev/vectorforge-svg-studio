// @vscode/vsce ships no type declarations. This covers the subset of its programmatic
// API (out/api.js) used by scripts/build.ts.
declare module '@vscode/vsce' {
  export interface CreateVSIXOptions {
    /** Directory containing the extension's package.json. */
    cwd?: string;
    /** Output path of the .vsix file. */
    packagePath?: string;
    /** Set to false when everything is bundled and node_modules must not be packaged. */
    dependencies?: boolean;
    /** Package without a LICENSE file instead of prompting. */
    skipLicense?: boolean;
    /** Package without a `repository` field instead of prompting. */
    allowMissingRepository?: boolean;
    /** Mark the package as a pre-release (VS Code's pre-release channel). */
    preRelease?: boolean;
  }
  export function createVSIX(options?: CreateVSIXOptions): Promise<void>;
}
