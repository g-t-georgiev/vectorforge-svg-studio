/**
 * Sets a repository's GitHub settings to the template's (scripts/repo-settings.ts), with `gh api`.
 *
 *   bun scripts/setup-repo.ts                      show what would change in this clone's repo
 *   bun scripts/setup-repo.ts --repo owner/name    ... in another repo
 *   bun scripts/setup-repo.ts --check              the same, read-only, and exit 1 on any drift
 *   bun scripts/setup-repo.ts --apply              make the changes
 *
 * Each step reads the live setting first and changes only what differs, so running --apply twice
 * changes nothing the second time. It never overwrites a PUBLISH_* variable that exists, and the
 * Pages step runs only in a repo that has .github/workflows/pages.yml. Needs `gh` signed in with
 * admin rights on the repo.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  type Change,
  DEV_SYNC_KEY_TITLE,
  DEV_SYNC_SECRET,
  fieldChanges,
  manualSteps,
  missingVariables,
  PAGES_BRANCH_POLICY,
  PAGES_BRANCHES,
  repoSettings,
  RETIRED_RULESETS,
  type Ruleset,
  rulesetChange,
  rulesets,
  sameJson,
  WORKFLOW_PERMISSIONS,
} from "./repo-settings.ts";

const { values: args } = parseArgs({
  options: {
    repo: { type: "string" },
    check: { type: "boolean", default: false },
    apply: { type: "boolean", default: false },
  },
});
if (args.check && args.apply) fail("--check and --apply can't be used together.");

const NOT_FOUND = Symbol("not found");

/** `gh api`: the parsed response, NOT_FOUND on a 404, and a thrown error on anything else. */
function api(path: string, method = "GET", body?: unknown): any {
  const run = spawnSync(
    "gh",
    ["api", "--method", method, path, ...(body === undefined ? [] : ["--input", "-"])],
    { encoding: "utf8", input: body === undefined ? undefined : JSON.stringify(body) },
  );
  if (run.error) fail(`Could not run gh: ${run.error.message}`);
  if (run.status !== 0) {
    if (/HTTP 404/.test(run.stderr)) return NOT_FOUND;
    throw new Error(`gh api --method ${method} ${path} failed:\n${run.stderr || run.stdout}`);
  }
  return run.stdout.trim() ? JSON.parse(run.stdout) : null;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const repo =
  args.repo ??
  (() => {
    const run = spawnSync(
      "gh",
      ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"],
      {
        encoding: "utf8",
      },
    );
    if (run.status !== 0) fail(`Can't tell which repo this is; pass --repo.\n${run.stderr}`);
    return run.stdout.trim();
  })();
const R = `repos/${repo}`;

interface Step {
  title: string;
  changes: Change[];
  apply: () => void;
}

function repoStep(live: Record<string, unknown>): Step {
  const changes = fieldChanges("repo", live, repoSettings(repo));
  return {
    title: "Merge settings",
    changes,
    apply: () =>
      api(R, "PATCH", Object.fromEntries(changes.map((c) => [c.what.slice("repo.".length), c.to]))),
  };
}

function branchStep(live: Record<string, unknown>): Step {
  const devMissing = api(`${R}/branches/dev`) === NOT_FOUND;
  const changes: Change[] = [];
  if (devMissing) changes.push({ what: "branch dev", from: "missing", to: "created from main" });
  if (live.default_branch !== "dev")
    changes.push({ what: "repo.default_branch", from: live.default_branch, to: "dev" });
  return {
    title: "Branches",
    changes,
    apply: () => {
      if (devMissing) {
        const main = api(`${R}/git/ref/heads/main`);
        if (main === NOT_FOUND) fail(`${repo} has no main branch to create dev from.`);
        api(`${R}/git/refs`, "POST", { ref: "refs/heads/dev", sha: main.object.sha });
      }
      if (live.default_branch !== "dev") api(R, "PATCH", { default_branch: "dev" });
    },
  };
}

function actionsStep(): Step {
  const live = api(`${R}/actions/permissions/workflow`);
  return {
    title: "Workflow permissions",
    changes: fieldChanges("actions", live, WORKFLOW_PERMISSIONS),
    apply: () => api(`${R}/actions/permissions/workflow`, "PUT", WORKFLOW_PERMISSIONS),
  };
}

function rulesetSteps(): Step[] {
  const list = api(`${R}/rulesets?includes_parents=false&per_page=100`) as {
    id: number;
    name: string;
  }[];
  const current = rulesets().map((wanted): Step => {
    const found = list.find((r) => r.name === wanted.name);
    const live = found ? (api(`${R}/rulesets/${found.id}`) as Ruleset) : undefined;
    const change = rulesetChange(live, wanted);
    return {
      title: `Ruleset "${wanted.name}"`,
      changes: change ? [change] : [],
      apply: () =>
        found
          ? api(`${R}/rulesets/${found.id}`, "PUT", wanted)
          : api(`${R}/rulesets`, "POST", wanted),
    };
  });
  // After the current ones, so the branches are never left unprotected in between.
  const retired = list.filter((r) => RETIRED_RULESETS.includes(r.name));
  const cleanup: Step = {
    title: "Retired rulesets",
    changes: retired.map((r) => ({ what: `ruleset "${r.name}"`, from: "active", to: "deleted" })),
    apply: () => {
      for (const r of retired) api(`${R}/rulesets/${r.id}`, "DELETE");
    },
  };
  return [...current, cleanup];
}

/**
 * The deploy key `sync-dev` pushes dev with (dev only takes pull requests; deploy keys bypass
 * that), and the secret holding its private half. --apply makes a new key pair with ssh-keygen,
 * adds the public half as a write deploy key and stores the private half as the secret; the key
 * never touches the disk outside a temporary folder. A key or secret on its own is replaced.
 */
function devSyncKeyStep(): Step {
  const keys = api(`${R}/keys?per_page=100`) as { id: number; title: string; read_only: boolean }[];
  const key = keys.find((k) => k.title === DEV_SYNC_KEY_TITLE);
  const secret = api(`${R}/actions/secrets/${DEV_SYNC_SECRET}`) !== NOT_FOUND;
  const changes: Change[] = [];
  if (!key || key.read_only || !secret)
    changes.push({
      what: `deploy key "${DEV_SYNC_KEY_TITLE}" and secret ${DEV_SYNC_SECRET}`,
      from: !key ? "missing" : key.read_only ? "read-only key" : "no secret",
      to: "write key, secret set",
    });
  return {
    title: "Dev sync key",
    changes,
    apply: () => {
      const dir = mkdtempSync(join(tmpdir(), "sync-dev-key-"));
      try {
        const file = join(dir, "key");
        const gen = spawnSync(
          "ssh-keygen",
          ["-t", "ed25519", "-N", "", "-C", `${DEV_SYNC_KEY_TITLE}@${repo}`, "-f", file, "-q"],
          { encoding: "utf8" },
        );
        if (gen.status !== 0) fail(`ssh-keygen failed:\n${gen.stderr || gen.error?.message}`);
        if (key) api(`${R}/keys/${key.id}`, "DELETE");
        api(`${R}/keys`, "POST", {
          title: DEV_SYNC_KEY_TITLE,
          key: readFileSync(`${file}.pub`, "utf8").trim(),
          read_only: false,
        });
        const set = spawnSync("gh", ["secret", "set", DEV_SYNC_SECRET, "--repo", repo], {
          encoding: "utf8",
          input: readFileSync(file, "utf8"),
        });
        if (set.status !== 0) fail(`gh secret set ${DEV_SYNC_SECRET} failed:\n${set.stderr}`);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}

function variablesStep(): Step {
  const live = api(`${R}/actions/variables?per_page=100`) as { variables: { name: string }[] };
  const missing = missingVariables(live.variables.map((v) => v.name));
  return {
    title: "Publish variables",
    changes: missing.map((name) => ({ what: `variable ${name}`, from: "missing", to: "false" })),
    apply: () => {
      for (const name of missing) api(`${R}/actions/variables`, "POST", { name, value: "false" });
    },
  };
}

/** Pages built by a workflow, and a github-pages environment that deploys from main only. */
function pagesStep(defaultBranch: string): Step | null {
  const workflow = api(`${R}/contents/.github/workflows/pages.yml?ref=${defaultBranch}`);
  if (workflow === NOT_FOUND) return null;

  const changes: Change[] = [];
  const pages = api(`${R}/pages`);
  if (pages === NOT_FOUND) changes.push({ what: "pages", from: "off", to: "build_type workflow" });
  else if (pages.build_type !== "workflow")
    changes.push({ what: "pages.build_type", from: pages.build_type, to: "workflow" });

  const env = api(`${R}/environments/github-pages`);
  const policy = env === NOT_FOUND ? undefined : env.deployment_branch_policy;
  if (!sameJson(policy, PAGES_BRANCH_POLICY))
    changes.push({
      what: "environment github-pages.deployment_branch_policy",
      from: policy ?? "missing",
      to: PAGES_BRANCH_POLICY,
    });
  const branches = (): { id: number; name: string; type: string }[] =>
    policy?.custom_branch_policies
      ? api(`${R}/environments/github-pages/deployment-branch-policies?per_page=100`)
          .branch_policies
      : [];
  const live = branches().map((b) => `${b.type}:${b.name}`);
  const wanted = PAGES_BRANCHES.map((name) => `branch:${name}`);
  if (!sameJson([...live].sort(), [...wanted].sort()))
    changes.push({ what: "environment github-pages branches", from: live, to: wanted });

  return {
    title: "Pages",
    changes,
    apply: () => {
      if (pages === NOT_FOUND) api(`${R}/pages`, "POST", { build_type: "workflow" });
      else if (pages.build_type !== "workflow")
        api(`${R}/pages`, "PUT", { build_type: "workflow" });
      api(`${R}/environments/github-pages`, "PUT", {
        deployment_branch_policy: PAGES_BRANCH_POLICY,
      });
      const path = `${R}/environments/github-pages/deployment-branch-policies`;
      const now = api(`${path}?per_page=100`).branch_policies as {
        id: number;
        name: string;
        type: string;
      }[];
      for (const b of now)
        if (b.type !== "branch" || !PAGES_BRANCHES.includes(b.name))
          api(`${path}/${b.id}`, "DELETE");
      for (const name of PAGES_BRANCHES)
        if (!now.some((b) => b.type === "branch" && b.name === name))
          api(path, "POST", { name, type: "branch" });
    },
  };
}

const live = api(R);
if (live === NOT_FOUND) fail(`${repo} was not found (or gh has no access to it).`);
const steps = [
  branchStep(live),
  repoStep(live),
  actionsStep(),
  ...rulesetSteps(),
  devSyncKeyStep(),
  variablesStep(),
  pagesStep(live.default_branch),
].filter((step): step is Step => step !== null);

const show = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value));
console.log(`${repo}${args.check ? " (check, read-only)" : args.apply ? "" : " (dry run)"}\n`);
for (const step of steps) {
  console.log(`${step.changes.length ? "✗" : "✓"} ${step.title}`);
  for (const c of step.changes) console.log(`    ${c.what}: ${show(c.from)} → ${show(c.to)}`);
}

const pending = steps.filter((step) => step.changes.length);
const count = pending.reduce((n, step) => n + step.changes.length, 0);
console.log();
if (!pending.length) console.log("No drift: every setting matches.");
else if (args.check) {
  console.log(`${count} setting(s) differ.`);
  process.exit(1);
} else if (!args.apply)
  console.log(`${count} setting(s) would change. Run with --apply to change them.`);
else {
  for (const step of pending) {
    step.apply();
    console.log(`Applied: ${step.title}`);
  }
  console.log(`\n${count} setting(s) changed. Run again to check: it should report no drift.`);
}

if (!args.check) {
  console.log("\nStill to do by hand:");
  manualSteps().forEach((text, i) => console.log(`  ${i + 1}. ${text}`));
}
