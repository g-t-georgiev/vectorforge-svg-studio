#!/usr/bin/env bash
# Decides whether a CI run touches anything besides documentation, for ci.yml's `changes` job.
# Writes code=true or code=false to $GITHUB_OUTPUT.
#
# Docs-only (ci.yml then runs only the format check and the skill-mirror test): Markdown files, docs/, LICENSE, .claude/ and .agents/. Everything under extension/
# (its README.md and CHANGELOG.md ship in the .vsix) and src/ is code, and so is anything else,
# workflow edits included. A dispatched run (no diff range), a push without a usable `before`
# commit (a new branch, or a force push that dropped it) and an empty diff count as code too.
#
# Needs the full history (actions/checkout with fetch-depth: 0). Try it locally:
#   EVENT=pull_request PR_BASE=origin/dev PR_HEAD=HEAD bash .github/scripts/detect-changes.sh
set -euo pipefail

EVENT=${EVENT:?EVENT is required}
PR_BASE=${PR_BASE:-}
PR_HEAD=${PR_HEAD:-}
PUSH_BEFORE=${PUSH_BEFORE:-}
SHA=${GITHUB_SHA:-HEAD}
OUTPUT=${GITHUB_OUTPUT:-/dev/null}

range=""
if [ "$EVENT" = workflow_dispatch ]; then
  : # Run everything.
elif [ "$EVENT" = pull_request ]; then
  range="$PR_BASE...$PR_HEAD"
elif [ -n "$PUSH_BEFORE" ] && [ "$PUSH_BEFORE" != 0000000000000000000000000000000000000000 ] \
  && git cat-file -e "$PUSH_BEFORE^{commit}" 2>/dev/null; then
  range="$PUSH_BEFORE..$SHA"
fi

files=""
if [ -n "$range" ]; then
  files=$(git diff --name-only --no-renames "$range")
fi

code=false
if [ -z "$files" ]; then
  code=true
fi
while IFS= read -r file; do
  case "$file" in
    "") ;;
    extension/* | src/*) code=true ;;
    *.md | docs/* | LICENSE | .claude/* | .agents/*) ;;
    *) code=true ;;
  esac
done <<<"$files"

echo "Range: ${range:-none}"
printf 'Changed files:\n%s\n' "${files:-(none)}"
echo "code=$code"
echo "code=$code" >>"$OUTPUT"
