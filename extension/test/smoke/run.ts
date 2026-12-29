/**
 * Smoke tests in a real VS Code window: `bun run test:smoke`.
 *
 * Builds the extension into a temporary folder, then, for each theme, opens a window with a
 * fresh profile and workspace and runs every `*.smoke.ts` scenario in this folder. The first
 * theme runs each scenario in full; the others only what depends on the theme. At the end of each
 * window, every webview a scenario attached to must have had no CSP violation and no console
 * error. Screenshots go to test-results/smoke/<time>-<pid>/. Needs a desktop session (not run in CI).
 *
 *   SMOKE_THEMES=dark,light   only these themes (labels from harness.ts)
 *   VSCODE_TEST_VERSION       the VS Code to download (default: stable)
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeProfile, type Scenario, THEMES, VsCode } from "./harness.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = fileURLToPath(new URL("../../../", import.meta.url));
// One folder per run, so two runs at once don't overwrite each other's screenshots.
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
const OUT = join(root, "test-results", "smoke", `${stamp}-${process.pid}`);

const results: { name: string; ok: boolean }[] = [];
function check(name: string, ok: boolean, detail?: string): void {
  results.push({ name, ok });
  console.log(ok ? `PASS  ${name}` : `FAIL  ${name}${detail ? `  (${detail})` : ""}`);
}

// The extension, built for this run only, so parallel runs never share (or delete) a build.
const build = mkdtempSync(join(tmpdir(), "smoke-build-"));
execFileSync("bun", ["scripts/build-extension.ts", "--out", build], { cwd: root, stdio: "ignore" });
const extension = join(build, "unpacked");

const scenarios: Scenario[] = [];
for (const file of readdirSync(here)
  .filter((f) => f.endsWith(".smoke.ts"))
  .sort())
  scenarios.push((await import(join(here, file))).default as Scenario);

const wanted = process.env.SMOKE_THEMES?.split(",").map((t) => t.trim());
const themes = THEMES.filter((t) => !wanted || wanted.includes(t.label));
mkdirSync(OUT, { recursive: true });

for (const [i, theme] of themes.entries()) {
  const workspace = mkdtempSync(join(tmpdir(), "smoke-workspace-"));
  for (const [path, content] of scenarios.flatMap((s) => Object.entries(s.files ?? {}))) {
    mkdirSync(dirname(join(workspace, path)), { recursive: true });
    writeFileSync(join(workspace, path), content);
  }
  const settings = Object.assign({}, ...scenarios.map((s) => s.settings ?? {}));
  let vs: VsCode | null = null;
  try {
    vs = await VsCode.launch({
      extension,
      profile: makeProfile(theme, settings),
      workspace,
      screenshots: OUT,
    });
    await vs.tidy();
    const code = vs;
    for (const scenario of scenarios) {
      const prefix = `${theme.label}-${scenario.name}`;
      try {
        await scenario.run({
          vs: code,
          theme,
          full: i === 0,
          workspace,
          check: (name, ok, detail) => check(`[${theme.label}] ${name}`, ok, detail),
          screenshot: (step) => code.screenshot(`${prefix}-${step}`),
        });
      } catch (error) {
        check(`[${theme.label}] ${scenario.name} ran to the end`, false, String(error));
        await code.screenshot(`${prefix}-error`).catch(() => undefined);
      }
      await code.command("View: Close All Editors");
    }
    for (const webview of code.webviews) await webview.release();
    if (code.webviews.length) {
      const csp = code.webviews.flatMap((w) => [
        ...w.csp,
        ...w.logs.filter((l) => /Content Security Policy|Refused to/i.test(l)),
      ]);
      check(`[${theme.label}] no CSP violations in any webview`, csp.length === 0, csp.join(" | "));
      const errors = code.webviews.flatMap((w) => w.logs.filter((l) => l.startsWith("error")));
      check(
        `[${theme.label}] no errors in any webview's console`,
        errors.length === 0,
        errors.join(" | "),
      );
    }
  } catch (error) {
    check(`[${theme.label}] VS Code started`, false, String(error));
  } finally {
    await vs?.close();
  }
}

const failed = results.filter((r) => !r.ok);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed. Screenshots: ${OUT}`,
);
process.exit(failed.length || results.length === 0 ? 1 : 0);
