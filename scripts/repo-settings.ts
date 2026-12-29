/**
 * The GitHub settings every repo made from the template shares, and how to compare them with a
 * repo's live settings. Pure, so it is unit tested; scripts/setup-repo.ts reads and writes
 * GitHub with `gh api`.
 */

/** The template's own repository: the only one marked as a template repo. */
export const TEMPLATE_REPO = "g-t-georgiev/vscode-extension-template";

/** The one required check: ci.yml's `ci-ok` job. */
export const CI_CHECK = "CI result";

/** GitHub Actions' app id, so the required check can only come from a workflow. */
export const GITHUB_ACTIONS_APP_ID = 15368;

/** Switches for the release workflow's store jobs, created as "false" when missing. */
export const PUBLISH_VARIABLES = ["PUBLISH_MARKETPLACE", "PUBLISH_OPENVSX", "PUBLISH_PRERELEASE"];

/** One difference between the live setting and the wanted one. */
export interface Change {
  /** What it is about, e.g. `repo.allow_rebase_merge` or `ruleset "protect-main"`. */
  what: string;
  from: unknown;
  to: unknown;
}

/** The repository's merge settings (and, for the template repo only, `is_template`). */
export function repoSettings(repo: string): Record<string, unknown> {
  return {
    allow_squash_merge: true,
    squash_merge_commit_title: "PR_TITLE",
    squash_merge_commit_message: "BLANK",
    allow_merge_commit: true,
    merge_commit_title: "PR_TITLE",
    merge_commit_message: "BLANK",
    allow_rebase_merge: false,
    delete_branch_on_merge: true,
    ...(repo.toLowerCase() === TEMPLATE_REPO ? { is_template: true } : {}),
  };
}

/** Workflow permissions: a read-only token by default; workflows may open and approve PRs. */
export const WORKFLOW_PERMISSIONS = {
  default_workflow_permissions: "read",
  can_approve_pull_request_reviews: true,
};

/** The wanted fields that differ in `live` (fields `wanted` does not name are left alone). */
export function fieldChanges(
  area: string,
  live: Record<string, unknown>,
  wanted: Record<string, unknown>,
): Change[] {
  return Object.entries(wanted)
    .filter(([key, value]) => !sameJson(live[key], value))
    .map(([key, value]) => ({ what: `${area}.${key}`, from: live[key], to: value }));
}

export interface Ruleset {
  name: string;
  target: "branch";
  enforcement: "active" | "evaluate" | "disabled";
  bypass_actors: unknown[];
  conditions: { ref_name: { include: string[]; exclude: string[] } };
  rules: { type: string; parameters?: Record<string, unknown> }[];
}

/** The deploy key the release workflow's `sync-dev` job pushes dev with, and its secret. */
export const DEV_SYNC_KEY_TITLE = "sync-dev";
export const DEV_SYNC_SECRET = "SYNC_DEV_KEY";

/** Deploy keys may bypass the branch rulesets: `sync-dev` pushes dev with one. */
const DEPLOY_KEY_BYPASS = { actor_id: null, actor_type: "DeployKey", bypass_mode: "always" };

/** Rulesets of earlier template versions, deleted by `setup:repo --apply`. */
export const RETIRED_RULESETS = ["Protected branches", "Require CI"];

/**
 * The two rulesets, one per permanent branch, both active:
 * - Neither branch can be deleted or force-pushed.
 * - Each changes only through a pull request whose "CI result" passed, merged the one way its
 *   branch allows: squash into dev (one commit per work PR), a merge commit into main (dev →
 *   main, release-please's release PR, a hotfix). So the wrong merge button can't be pressed.
 * - Deploy keys bypass both: `sync-dev` brings dev up to date with main by pushing with one
 *   (GITHUB_TOKEN can't bypass a ruleset, and a squashed main → dev PR would lose main's
 *   history).
 */
export function rulesets(): Ruleset[] {
  const protect = (branch: string, method: "squash" | "merge"): Ruleset => ({
    name: `protect-${branch}`,
    target: "branch",
    enforcement: "active",
    bypass_actors: [DEPLOY_KEY_BYPASS],
    conditions: { ref_name: { include: [`refs/heads/${branch}`], exclude: [] } },
    rules: [
      { type: "deletion" },
      { type: "non_fast_forward" },
      {
        type: "pull_request",
        parameters: {
          allowed_merge_methods: [method],
          dismiss_stale_reviews_on_push: false,
          require_code_owner_review: false,
          require_last_push_approval: false,
          required_approving_review_count: 0,
          required_review_thread_resolution: true,
        },
      },
      {
        type: "required_status_checks",
        parameters: {
          do_not_enforce_on_create: true,
          required_status_checks: [{ context: CI_CHECK, integration_id: GITHUB_ACTIONS_APP_ID }],
          strict_required_status_checks_policy: false,
        },
      },
    ],
  });
  return [protect("dev", "squash"), protect("main", "merge")];
}

/** A ruleset reduced to the fields this script owns, in a stable order, for comparing. */
export function comparableRuleset(ruleset: Ruleset): Ruleset {
  const sorted = (list: string[] = []) => [...list].sort();
  return {
    name: ruleset.name,
    target: ruleset.target,
    enforcement: ruleset.enforcement,
    bypass_actors: ruleset.bypass_actors ?? [],
    conditions: {
      ref_name: {
        include: sorted(ruleset.conditions?.ref_name?.include),
        exclude: sorted(ruleset.conditions?.ref_name?.exclude),
      },
    },
    rules: [...(ruleset.rules ?? [])]
      .map((rule) => (rule.parameters ? rule : { type: rule.type }))
      .sort((a, b) => a.type.localeCompare(b.type)),
  };
}

/**
 * `live` with each rule's parameters cut down to the ones `wanted` sets for that rule: GitHub adds
 * parameters over time (and returns their defaults), which this script leaves alone.
 */
function ownedParameters(live: Ruleset, wanted: Ruleset): Ruleset {
  return {
    ...live,
    rules: (live.rules ?? []).map((rule) => {
      const own = wanted.rules.find((w) => w.type === rule.type)?.parameters;
      if (!rule.parameters || !own) return rule;
      return {
        ...rule,
        parameters: Object.fromEntries(
          Object.entries(rule.parameters).filter(([key]) => key in own),
        ),
      };
    }),
  };
}

/** What differs between a live ruleset (undefined when missing) and the wanted one. */
export function rulesetChange(live: Ruleset | undefined, wanted: Ruleset): Change | null {
  if (!live) return { what: `ruleset "${wanted.name}"`, from: "missing", to: "created" };
  const a = comparableRuleset(ownedParameters(live, wanted));
  const b = comparableRuleset(wanted);
  if (sameJson(a, b)) return null;
  const fields = (Object.keys(b) as (keyof Ruleset)[]).filter((key) => !sameJson(a[key], b[key]));
  return {
    what: `ruleset "${wanted.name}" (${fields.join(", ")})`,
    from: Object.fromEntries(fields.map((key) => [key, a[key]])),
    to: Object.fromEntries(fields.map((key) => [key, b[key]])),
  };
}

/** The publish switches that don't exist yet. Existing ones are never changed. */
export function missingVariables(liveNames: string[]): string[] {
  return PUBLISH_VARIABLES.filter((name) => !liveNames.includes(name));
}

/** The github-pages environment deploys from main only. */
export const PAGES_BRANCH_POLICY = { protected_branches: false, custom_branch_policies: true };
export const PAGES_BRANCHES = ["main"];

/** Order-insensitive for object keys, so `{a, b}` equals `{b, a}`. */
export function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, canonical(item)]),
    );
  return value;
}

/** The steps a person has to do in a browser or on a store, in order. */
export function manualSteps(): string[] {
  return [
    "Visual Studio Marketplace: the publisher exists, and a trusted publisher is registered for this repository's .github/workflows/release.yml.",
    "Open VSX: the namespace exists. For the first publish add the OVSX_PAT secret, release once, then register trusted publishing for release.yml and delete the secret.",
    "Set PUBLISH_MARKETPLACE, PUBLISH_OPENVSX (and PUBLISH_PRERELEASE for pre-releases) to true once the stores trust the workflow.",
    "In each clone: bun run hooks:install.",
    "The rulesets allow one merge method per branch (squash into dev, a merge commit into main), so the merge button offers only the right one.",
  ];
}
