import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { CANONICAL, listFiles, MIRROR, mirrorDifferences, syncMirror } from "./skills.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

describe("the skill mirror", () => {
  it("is an exact copy of .agents/skills (run `bun run skills:sync` after editing a skill)", () => {
    expect(listFiles(join(root, CANONICAL)).length).toBeGreaterThan(0);
    expect(mirrorDifferences(join(root, CANONICAL), join(root, MIRROR))).toEqual([]);
  });
});

describe("mirrorDifferences", () => {
  let dir = "";
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  };
  const differences = () => mirrorDifferences(join(dir, "a"), join(dir, "b"));

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function setUp() {
    dir = mkdtempSync(join(tmpdir(), "skills-"));
    write("a/one/SKILL.md", "# One\n");
    write("a/two/SKILL.md", "# Two\n");
    syncMirror(join(dir, "a"), join(dir, "b"));
  }

  it("finds nothing in a fresh copy, and ignores CRLF line endings", () => {
    setUp();
    write("b/one/SKILL.md", "# One\r\n");
    expect(differences()).toEqual([]);
  });

  it("catches a one-character edit to either copy", () => {
    setUp();
    write("b/one/SKILL.md", "# One!\n");
    expect(differences()).toEqual(["differs: one/SKILL.md"]);
    syncMirror(join(dir, "a"), join(dir, "b"));
    write("a/two/SKILL.md", "# Tw0\n");
    expect(differences()).toEqual(["differs: two/SKILL.md"]);
  });

  it("catches missing and extra files", () => {
    setUp();
    rmSync(join(dir, "b/two"), { recursive: true });
    write("b/three/SKILL.md", "# Three\n");
    expect(differences()).toEqual([
      "missing from the mirror: two/SKILL.md",
      "only in the mirror: three/SKILL.md",
    ]);
  });
});
