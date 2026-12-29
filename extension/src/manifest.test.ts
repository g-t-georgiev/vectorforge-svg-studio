// The extension manifest's internal references: a renamed command must not leave a menu entry
// (or a status bar or keybinding reference) pointing at nothing.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";

interface Manifest {
  contributes?: {
    commands?: { command: string }[];
    menus?: Record<string, { command?: string; submenu?: string }[]>;
    keybindings?: { command: string }[];
  };
}

const manifest = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as Manifest;
const declared = new Set(manifest.contributes?.commands?.map((c) => c.command));

describe("the manifest", () => {
  it("declares every command its menus refer to", () => {
    const menus = Object.entries(manifest.contributes?.menus ?? {});
    const missing = menus.flatMap(([menu, items]) =>
      items
        .filter((i) => i.command && !declared.has(i.command))
        .map((i) => `${menu}: ${i.command}`),
    );
    expect(missing).toEqual([]);
  });

  it("declares every command its keybindings refer to", () => {
    const missing = (manifest.contributes?.keybindings ?? [])
      .map((k) => k.command.replace(/^-/, ""))
      .filter((command) => !declared.has(command));
    expect(missing).toEqual([]);
  });
});
