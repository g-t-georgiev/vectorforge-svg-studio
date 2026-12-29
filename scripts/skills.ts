/**
 * Agent skills: `.agents/skills/` is the canonical copy (the cross-tool convention), and
 * `.claude/skills/` mirrors it for Claude Code. Plain copies, not symlinks, which Windows
 * checkouts don't keep. `skills.test.ts` fails when the two differ.
 *
 *   bun run skills:sync     make .claude/skills/ an exact copy of .agents/skills/
 */
import { cpSync, existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const CANONICAL = ".agents/skills";
export const MIRROR = ".claude/skills";

/** Every file under `dir`, as `/`-separated paths relative to it, sorted. */
export function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
    .sort();
}

/** Text with LF line endings, so a CRLF checkout doesn't count as a difference. */
function text(path: string): string {
  return readFileSync(path, "utf8").replace(/\r\n/g, "\n");
}

/** How `mirror` differs from `canonical`: one line per missing, extra or changed file. */
export function mirrorDifferences(canonical: string, mirror: string): string[] {
  const want = listFiles(canonical);
  const have = listFiles(mirror);
  return [
    ...want.filter((f) => !have.includes(f)).map((f) => `missing from the mirror: ${f}`),
    ...have.filter((f) => !want.includes(f)).map((f) => `only in the mirror: ${f}`),
    ...want
      .filter((f) => have.includes(f) && text(join(canonical, f)) !== text(join(mirror, f)))
      .map((f) => `differs: ${f}`),
  ];
}

/** Replace `mirror` with a copy of `canonical`. */
export function syncMirror(canonical: string, mirror: string): void {
  rmSync(mirror, { recursive: true, force: true });
  cpSync(canonical, mirror, { recursive: true });
}

if (import.meta.main) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  syncMirror(join(root, CANONICAL), join(root, MIRROR));
  console.log(`Copied ${listFiles(join(root, CANONICAL)).length} file(s) to ${MIRROR}/.`);
}
