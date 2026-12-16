#!/usr/bin/env bash
set -euo pipefail
if [[ $# != 6 ]]; then
  echo 'Usage: squash-body.sh <repo> <pr-number|-> <out-file> "implementers" "reviewers" "merger"' >&2
  exit 2
fi
repo=$1; pr=$2; out=$3; shift 3
if [[ $pr == - ]]; then
  description=$(cat)
else
  description=$(gh pr view "$pr" --repo "$repo" --json body --jq .body)
fi
message=$(printf '%s' "$description" | node "$(dirname "$0")/credits.mjs" body "$@")
printf '%s\n' "$message" > "$out"
cat "$out"
