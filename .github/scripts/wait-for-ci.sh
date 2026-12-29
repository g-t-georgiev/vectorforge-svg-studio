#!/usr/bin/env bash
# Waits for CI (.github/workflows/ci.yml) to finish on one commit and reads its "CI result"
# check, so that the Release workflow publishes a pre-release only from a commit that passed.
#
#   passed                    -> writes publish=true to $GITHUB_OUTPUT and exits 0
#   cancelled, or the branch  -> a ::notice::, no output, exits 0 (the newer commit gets its
#   has a newer commit           own CI run and, when it is a feat/fix, its own pre-release)
#   failed, never ran, or     -> an ::error::, exits 1
#   still running at timeout
#
# Read-only; needs a token with checks:read, actions:read and contents:read (GH_TOKEN).
# Try it locally: SHA=<commit> BRANCH=dev bash .github/scripts/wait-for-ci.sh
set -euo pipefail

REPO=${GITHUB_REPOSITORY:-$(gh repo view --json nameWithOwner -q .nameWithOwner)}
SHA=${SHA:?SHA is required}
BRANCH=${BRANCH:?BRANCH is required}
CHECK_NAME=${CHECK_NAME:-CI result}
TIMEOUT_MINUTES=${TIMEOUT_MINUTES:-40}
# CI starts within seconds of the push; give it this long to show up at all.
GRACE_MINUTES=${GRACE_MINUTES:-5}
INTERVAL_SECONDS=${INTERVAL_SECONDS:-30}
OUTPUT=${GITHUB_OUTPUT:-/dev/null}
CI_URL="https://github.com/$REPO/actions/workflows/ci.yml"

start=$(date +%s)
minutes_waited() { echo $((($(date +%s) - start) / 60)); }

# A failed API call reads as "nothing yet" and is retried at the next poll. gh prints an
# error's response body to stdout, so the output is kept only when the call succeeded.
api() {
  local out
  if out=$(gh api "$@" 2>/dev/null); then
    printf '%s\n' "$out"
  fi
}

# The latest "CI result" check run on the commit (re-runs add new ones): "status conclusion".
latest_check() {
  api "repos/$REPO/commits/$SHA/check-runs?filter=all&per_page=100" --jq \
    "[.check_runs[] | select(.name == \"$CHECK_NAME\")] | max_by(.id) // empty
      | \"\(.status) \(.conclusion // \"none\")\""
}

# The latest CI workflow run on the commit: "status conclusion".
latest_run() {
  api "repos/$REPO/actions/workflows/ci.yml/runs?head_sha=$SHA&per_page=100" --jq \
    '.workflow_runs | max_by(.id) // empty | "\(.status) \(.conclusion // "none")"'
}

branch_head() { api "repos/$REPO/commits/$BRANCH" --jq .sha; }

skip() {
  echo "::notice::$1 No pre-release published."
  exit 0
}

fail() {
  echo "::error::$1"
  exit 1
}

echo "Waiting for \"$CHECK_NAME\" on $SHA ($CI_URL)"
while true; do
  check_status="" check_conclusion="" run_status="" run_conclusion=""
  read -r check_status check_conclusion <<<"$(latest_check)" || true
  read -r run_status run_conclusion <<<"$(latest_run)" || true

  # ci-ok runs even when its run is cancelled (and then fails), so a cancelled run wins.
  if [ "$run_status" = completed ] && [ "$run_conclusion" = cancelled ]; then
    skip "CI was cancelled on $SHA (usually because a newer commit superseded it)."
  fi

  if [ "$check_status" = completed ]; then
    case "$check_conclusion" in
      success)
        echo "CI passed on $SHA."
        echo "publish=true" >>"$OUTPUT"
        exit 0
        ;;
      cancelled | skipped | stale | neutral)
        skip "\"$CHECK_NAME\" on $SHA ended as $check_conclusion."
        ;;
      *)
        # A re-run of failed jobs keeps the old check until ci-ok runs again; the run is
        # then in progress again, so keep waiting.
        if [ "$run_status" = completed ]; then
          fail "CI failed on $SHA (\"$CHECK_NAME\": $check_conclusion). Fix it with a new commit, or re-run CI and then this workflow: $CI_URL"
        fi
        ;;
    esac
  elif [ -z "$check_status" ]; then
    if [ "$run_status" = completed ]; then
      fail "CI finished on $SHA ($run_conclusion) without a \"$CHECK_NAME\" check. See $CI_URL"
    fi
    if [ -z "$run_status" ] && [ "$(minutes_waited)" -ge "$GRACE_MINUTES" ]; then
      fail "CI never ran on $SHA, so it cannot be published. CI runs on pushes to dev and main and on pull requests: merge a PR into dev and let that publish, or run this workflow again on a dev commit that CI ran on."
    fi
  fi

  head=$(branch_head)
  if [ -n "$head" ] && [ "$head" != "$SHA" ]; then
    skip "$BRANCH has moved on to $head before CI finished on $SHA; the newer commit gets its own run."
  fi

  if [ "$(minutes_waited)" -ge "$TIMEOUT_MINUTES" ]; then
    fail "CI did not finish on $SHA within $TIMEOUT_MINUTES minutes (check: ${check_status:-none}, run: ${run_status:-none}). Run this workflow again once it has passed: $CI_URL"
  fi

  echo "  $(minutes_waited) min: check ${check_status:-not yet} ${check_conclusion}, run ${run_status:-not yet}"
  sleep "$INTERVAL_SECONDS"
done
