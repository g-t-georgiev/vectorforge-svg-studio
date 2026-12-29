import { describe, expect, it } from "vite-plus/test";
import {
  fieldChanges,
  missingVariables,
  repoSettings,
  type Ruleset,
  rulesetChange,
  rulesets,
  sameJson,
  TEMPLATE_REPO,
} from "./repo-settings.ts";

const [protectDev, protectMain] = rulesets();

/** A ruleset as GitHub returns it: extra fields, keys and branches in another order. */
function asLive(ruleset: Ruleset): Ruleset & Record<string, unknown> {
  return {
    id: 1,
    source_type: "Repository",
    ...ruleset,
    conditions: {
      ref_name: {
        exclude: [],
        include: [...ruleset.conditions.ref_name.include].reverse(),
      },
    },
    rules: [...ruleset.rules].reverse(),
  };
}

describe("repo settings", () => {
  it("mark only the template's own repo as a template", () => {
    expect(repoSettings(TEMPLATE_REPO).is_template).toBe(true);
    expect(repoSettings("g-t-georgiev/some-extension")).not.toHaveProperty("is_template");
  });

  it("report only the wanted fields that differ", () => {
    const live = { allow_rebase_merge: true, allow_squash_merge: true, has_wiki: true };
    const wanted = { allow_rebase_merge: false, allow_squash_merge: true };
    expect(fieldChanges("repo", live, wanted)).toEqual([
      { what: "repo.allow_rebase_merge", from: true, to: false },
    ]);
  });

  it("report a field GitHub did not return", () => {
    expect(fieldChanges("repo", {}, { merge_commit_title: "PR_TITLE" })).toEqual([
      { what: "repo.merge_commit_title", from: undefined, to: "PR_TITLE" },
    ]);
  });
});

describe("rulesets", () => {
  const rule = (ruleset: Ruleset, type: string) =>
    ruleset.rules.find((r) => r.type === type)?.parameters;

  it("protect dev and main, active, with deploy keys (sync-dev) as the only bypass", () => {
    expect(protectDev.conditions.ref_name.include).toEqual(["refs/heads/dev"]);
    expect(protectMain.conditions.ref_name.include).toEqual(["refs/heads/main"]);
    for (const ruleset of rulesets()) {
      expect(ruleset.enforcement).toBe("active");
      expect(ruleset.bypass_actors).toEqual([
        { actor_id: null, actor_type: "DeployKey", bypass_mode: "always" },
      ]);
      expect(ruleset.rules.map((r) => r.type)).toEqual(
        expect.arrayContaining(["deletion", "non_fast_forward"]),
      );
      expect(rule(ruleset, "required_status_checks")).toMatchObject({
        required_status_checks: [{ context: "CI result", integration_id: 15368 }],
        strict_required_status_checks_policy: false,
      });
    }
  });

  it("allow one merge method each: squash into dev, a merge commit into main", () => {
    expect(rule(protectDev, "pull_request")?.allowed_merge_methods).toEqual(["squash"]);
    expect(rule(protectMain, "pull_request")?.allowed_merge_methods).toEqual(["merge"]);
  });

  it("match a live copy with extra fields, parameters GitHub added and another order", () => {
    expect(rulesetChange(asLive(protectDev), protectDev)).toBeNull();
    const live = asLive(protectMain);
    live.rules = live.rules.map((r) =>
      r.type === "pull_request"
        ? { ...r, parameters: { ...r.parameters, required_reviewers: [], new_option: true } }
        : r,
    );
    expect(rulesetChange(live, protectMain)).toBeNull();
  });

  it("are created when missing", () => {
    expect(rulesetChange(undefined, protectMain)).toEqual({
      what: 'ruleset "protect-main"',
      from: "missing",
      to: "created",
    });
  });

  it("name the fields that drifted", () => {
    const disabled = { ...asLive(protectMain), enforcement: "disabled" as const };
    expect(rulesetChange(disabled, protectMain)).toEqual({
      what: 'ruleset "protect-main" (enforcement)',
      from: { enforcement: "disabled" },
      to: { enforcement: "active" },
    });
    const otherCheck = {
      ...protectDev,
      rules: protectDev.rules.map((r) =>
        r.type === "required_status_checks"
          ? {
              ...r,
              parameters: {
                ...r.parameters,
                required_status_checks: [
                  { context: "Check, test and build", integration_id: 15368 },
                ],
              },
            }
          : r,
      ),
    };
    expect(rulesetChange(otherCheck, protectDev)?.what).toBe('ruleset "protect-dev" (rules)');
  });
});

describe("publish variables", () => {
  it("are created only when missing, never overwritten", () => {
    expect(missingVariables([])).toEqual([
      "PUBLISH_MARKETPLACE",
      "PUBLISH_OPENVSX",
      "PUBLISH_PRERELEASE",
    ]);
    expect(missingVariables(["PUBLISH_OPENVSX", "OTHER"])).toEqual([
      "PUBLISH_MARKETPLACE",
      "PUBLISH_PRERELEASE",
    ]);
  });
});

describe("sameJson", () => {
  it("ignores key order but not array order", () => {
    expect(sameJson({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 })).toBe(true);
    expect(sameJson([1, 2], [2, 1])).toBe(false);
  });
});
